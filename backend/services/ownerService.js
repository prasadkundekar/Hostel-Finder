import Hostel from '../models/Hostel.js';
import Booking from '../models/Booking.js';
import Review from '../models/Review.js';
import Notification from '../models/Notification.js';
import ApiError from '../utils/apiError.js';
import { escapeRegex } from '../utils/regex.js';
import { invalidateCache } from '../utils/cache.js';

const getOwnedHostelScope = async (user, requestedHostelId = null) => {
  const hostels = await Hostel.find({ owner: user._id }).select(
    'name address.city status rating reviewCount totalBeds occupiedBeds roomTypes'
  );
  const ownedIds = hostels.map((h) => h._id);

  if (requestedHostelId) {
    const ownsRequested = ownedIds.some((id) => id.toString() === requestedHostelId.toString());
    if (!ownsRequested && user.role !== 'admin') {
      throw new ApiError(403, 'Not authorized to access resources for this property');
    }
    const targetIds = ownsRequested ? [requestedHostelId] : [requestedHostelId];
    return { hostels, ownedIds: targetIds };
  }

  return { hostels, ownedIds };
};

export const listOwnerHostels = async (user, { page = 1, limit = 20, status, search }) => {
  const boundedLimit = Math.min(Number(limit) || 20, 50);
  const currentPage = Number(page) || 1;
  const query = { owner: user._id };

  if (status) query.status = status;
  if (search) {
    const safeRegex = new RegExp(escapeRegex(search), 'i');
    query.$or = [{ name: safeRegex }, { 'address.city': safeRegex }, { 'address.street': safeRegex }];
  }

  const skip = (currentPage - 1) * boundedLimit;
  const [total, hostels] = await Promise.all([
    Hostel.countDocuments(query),
    Hostel.find(query).sort('-createdAt').skip(skip).limit(boundedLimit),
  ]);

  return {
    count: hostels.length,
    total,
    totalPages: Math.ceil(total / boundedLimit),
    currentPage,
    hostels,
  };
};

export const updateHostelAvailability = async (user, hostelId, { roomTypes, totalBeds }) => {
  const hostel = await Hostel.findById(hostelId);
  if (!hostel) {
    throw new ApiError(404, 'Hostel not found');
  }

  const isOwner = hostel.owner.toString() === user._id.toString();
  if (!isOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized to manage room inventory for this hostel');
  }

  hostel.roomTypes = roomTypes;
  if (typeof totalBeds === 'number') {
    if (totalBeds < hostel.occupiedBeds) {
      throw new ApiError(
        400,
        `totalBeds (${totalBeds}) cannot be less than currently occupiedBeds (${hostel.occupiedBeds})`
      );
    }
    hostel.totalBeds = totalBeds;
  }

  await hostel.save();
  invalidateCache('hostels:');
  return hostel;
};

export const listOwnerBookings = async (
  user,
  { page = 1, limit = 20, status, hostelId }
) => {
  const boundedLimit = Math.min(Number(limit) || 20, 50);
  const currentPage = Number(page) || 1;
  const { ownedIds } = await getOwnedHostelScope(user, hostelId);

  if (ownedIds.length === 0) {
    return { count: 0, total: 0, totalPages: 0, currentPage, bookings: [] };
  }

  const query = { hostel: { $in: ownedIds } };
  if (status) query.status = status;

  const skip = (currentPage - 1) * boundedLimit;
  const [total, bookings] = await Promise.all([
    Booking.countDocuments(query),
    Booking.find(query)
      .populate('hostel', 'name address.city address.street')
      .populate('user', 'name email phone')
      .sort('-createdAt')
      .skip(skip)
      .limit(boundedLimit),
  ]);

  return {
    count: bookings.length,
    total,
    totalPages: Math.ceil(total / boundedLimit),
    currentPage,
    bookings,
  };
};

export const listOwnerReviews = async (user, { page = 1, limit = 20, hostelId }) => {
  const boundedLimit = Math.min(Number(limit) || 20, 50);
  const currentPage = Number(page) || 1;
  const { ownedIds } = await getOwnedHostelScope(user, hostelId);

  if (ownedIds.length === 0) {
    return { count: 0, total: 0, totalPages: 0, currentPage, reviews: [] };
  }

  const query = { hostel: { $in: ownedIds } };
  const skip = (currentPage - 1) * boundedLimit;

  const [total, reviews] = await Promise.all([
    Review.countDocuments(query),
    Review.find(query)
      .populate('hostel', 'name address.city')
      .populate('user', 'name avatar')
      .populate('ownerReply.repliedBy', 'name')
      .sort('-createdAt')
      .skip(skip)
      .limit(boundedLimit),
  ]);

  return {
    count: reviews.length,
    total,
    totalPages: Math.ceil(total / boundedLimit),
    currentPage,
    reviews,
  };
};

export const replyToHostelReview = async (user, reviewId, { comment }) => {
  const review = await Review.findById(reviewId).populate('hostel', 'name owner');
  if (!review) {
    throw new ApiError(404, 'Review not found');
  }

  const isHostelOwner = review.hostel?.owner?.toString() === user._id.toString();
  if (!isHostelOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized to reply to reviews for this property');
  }

  review.ownerReply = {
    comment,
    repliedBy: user._id,
    repliedAt: new Date(),
  };
  await review.save();

  await Notification.create({
    user: review.user,
    type: 'review_reply',
    title: 'Owner Replied to Your Review',
    message: `The owner of ${review.hostel.name} responded to your review.`,
    data: { hostelId: review.hostel._id, reviewId: review._id },
  });

  return Review.findById(review._id)
    .populate('hostel', 'name address.city')
    .populate('user', 'name avatar')
    .populate('ownerReply.repliedBy', 'name');
};

export const getOwnerAnalytics = async (user) => {
  const hostels = await Hostel.find({ owner: user._id });
  const ownedIds = hostels.map((h) => h._id);

  const totalBeds = hostels.reduce((sum, h) => sum + (Number(h.totalBeds) || 0), 0);
  const occupiedBeds = hostels.reduce((sum, h) => sum + (Number(h.occupiedBeds) || 0), 0);
  const availableRooms = hostels.reduce(
    (sum, h) =>
      sum + (h.roomTypes || []).reduce((rSum, r) => rSum + (Number(r.available) || 0), 0),
    0
  );
  const occupancyRate = totalBeds > 0 ? Math.min(100, Math.round((occupiedBeds / totalBeds) * 100)) : 0;

  const ratedHostels = hostels.filter((h) => (h.reviewCount || 0) > 0);
  const totalReviews = hostels.reduce((sum, h) => sum + (h.reviewCount || 0), 0);
  const weightedRatingSum = ratedHostels.reduce(
    (sum, h) => sum + (h.rating || 0) * (h.reviewCount || 0),
    0
  );
  const averageRating = totalReviews > 0 ? Math.round((weightedRatingSum / totalReviews) * 10) / 10 : 0;

  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

  const [bookingStatusAgg, revenueAgg, monthlyAgg, propertyBookingAgg] =
    ownedIds.length === 0
      ? [[], [], [], []]
      : await Promise.all([
          Booking.aggregate([
            { $match: { hostel: { $in: ownedIds } } },
            { $group: { _id: '$status', count: { $sum: 1 } } },
          ]),
          Booking.aggregate([
            { $match: { hostel: { $in: ownedIds } } },
            {
              $group: {
                _id: '$paymentStatus',
                amount: { $sum: '$totalPrice' },
              },
            },
          ]),
          Booking.aggregate([
            {
              $match: {
                hostel: { $in: ownedIds },
                createdAt: { $gte: sixMonthsAgo },
                status: { $ne: 'cancelled' },
              },
            },
            {
              $group: {
                _id: {
                  year: { $year: '$createdAt' },
                  month: { $month: '$createdAt' },
                },
                bookings: { $sum: 1 },
                revenue: {
                  $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$totalPrice', 0] },
                },
              },
            },
            { $sort: { '_id.year': 1, '_id.month': 1 } },
          ]),
          Booking.aggregate([
            { $match: { hostel: { $in: ownedIds } } },
            {
              $group: {
                _id: '$hostel',
                bookingsCount: { $sum: 1 },
                activeBookings: {
                  $sum: { $cond: [{ $in: ['$status', ['pending', 'confirmed']] }, 1, 0] },
                },
                revenue: {
                  $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$totalPrice', 0] },
                },
              },
            },
          ]),
        ]);

  const statusMap = Object.fromEntries(bookingStatusAgg.map((item) => [item._id, item.count]));
  const revenueMap = Object.fromEntries(revenueAgg.map((item) => [item._id, item.amount]));
  const propertyStatsMap = Object.fromEntries(
    propertyBookingAgg.map((item) => [item._id.toString(), item])
  );

  const propertyPerformance = hostels.map((h) => {
    const pStats = propertyStatsMap[h._id.toString()] || {};
    const propAvailableRooms = (h.roomTypes || []).reduce(
      (sum, r) => sum + (Number(r.available) || 0),
      0
    );
    const propOccupancy =
      h.totalBeds > 0 ? Math.min(100, Math.round(((h.occupiedBeds || 0) / h.totalBeds) * 100)) : 0;

    return {
      _id: h._id,
      name: h.name,
      city: h.address?.city || '',
      status: h.status,
      isVerified: Boolean(h.isVerified),
      rating: h.rating || 0,
      reviewCount: h.reviewCount || 0,
      totalBeds: h.totalBeds || 0,
      occupiedBeds: h.occupiedBeds || 0,
      availableRooms: propAvailableRooms,
      occupancyRate: propOccupancy,
      bookingsCount: pStats.bookingsCount || 0,
      activeBookings: pStats.activeBookings || 0,
      revenue: pStats.revenue || 0,
    };
  });

  const totalBookings = Object.values(statusMap).reduce((sum, n) => sum + n, 0);

  return {
    overview: {
      totalProperties: hostels.length,
      activeProperties: hostels.filter((h) => h.status === 'active').length,
      pendingProperties: hostels.filter((h) => h.status === 'pending').length,
      totalBeds,
      occupiedBeds,
      availableRooms,
      occupancyRate,
      totalBookings,
      confirmedBookings: statusMap.confirmed || 0,
      pendingBookings: statusMap.pending || 0,
      completedBookings: statusMap.completed || 0,
      cancelledBookings: statusMap.cancelled || 0,
      totalRevenue: revenueMap.paid || 0,
      pendingRevenue: revenueMap.pending || 0,
      averageRating,
      totalReviews,
    },
    monthlyRevenue: monthlyAgg.map((m) => ({
      year: m._id.year,
      month: m._id.month,
      bookings: m.bookings,
      revenue: m.revenue,
    })),
    propertyPerformance,
  };
};

