import User from '../models/User.js';
import Hostel from '../models/Hostel.js';
import Booking from '../models/Booking.js';
import Review from '../models/Review.js';
import RefreshSession from '../models/RefreshSession.js';
import Notification from '../models/Notification.js';
import AdminAuditLog from '../models/AdminAuditLog.js';
import ApiError from '../utils/apiError.js';
import { escapeRegex } from '../utils/regex.js';
import { recordAdminAudit } from '../utils/adminAudit.js';
import { invalidateCache } from '../utils/cache.js';

export const getPlatformAnalytics = async () => {
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

  const [
    userRoleAgg,
    ownerStatusAgg,
    inactiveUsersCount,
    verifiedUsersCount,
    userGrowthAgg,
    hostelStatusAgg,
    verifiedHostelsCount,
    featuredHostelsCount,
    bookingStatusAgg,
    revenueAgg,
    monthlyBookingAgg,
    totalReviewsCount,
  ] = await Promise.all([
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    User.aggregate([{ $group: { _id: '$ownerStatus', count: { $sum: 1 } } }]),
    User.countDocuments({ isActive: false }),
    User.countDocuments({ isEmailVerified: true }),
    User.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo } } },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
          },
          users: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]),
    Hostel.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Hostel.countDocuments({ isVerified: true }),
    Hostel.countDocuments({ isFeatured: true }),
    Booking.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Booking.aggregate([
      {
        $group: {
          _id: '$paymentStatus',
          amount: { $sum: '$totalPrice' },
        },
      },
    ]),
    Booking.aggregate([
      { $match: { createdAt: { $gte: sixMonthsAgo } } },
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
    Review.countDocuments(),
  ]);

  const roleMap = Object.fromEntries(userRoleAgg.map((r) => [r._id, r.count]));
  const ownerStatusMap = Object.fromEntries(ownerStatusAgg.map((r) => [r._id, r.count]));
  const hostelStatusMap = Object.fromEntries(hostelStatusAgg.map((h) => [h._id, h.count]));
  const bookingStatusMap = Object.fromEntries(bookingStatusAgg.map((b) => [b._id, b.count]));
  const revenueMap = Object.fromEntries(revenueAgg.map((r) => [r._id, r.amount]));

  const totalUsers = Object.values(roleMap).reduce((s, n) => s + n, 0);
  const totalHostels = Object.values(hostelStatusMap).reduce((s, n) => s + n, 0);
  const totalBookings = Object.values(bookingStatusMap).reduce((s, n) => s + n, 0);

  return {
    users: {
      total: totalUsers,
      students: roleMap.student || 0,
      owners: roleMap.owner || 0,
      admins: roleMap.admin || 0,
      pendingOwners: ownerStatusMap.pending || 0,
      inactive: inactiveUsersCount,
      verifiedEmails: verifiedUsersCount,
    },
    hostels: {
      total: totalHostels,
      active: hostelStatusMap.active || 0,
      pending: hostelStatusMap.pending || 0,
      inactive: hostelStatusMap.inactive || 0,
      verified: verifiedHostelsCount,
      featured: featuredHostelsCount,
    },
    bookings: {
      total: totalBookings,
      confirmed: bookingStatusMap.confirmed || 0,
      pending: bookingStatusMap.pending || 0,
      completed: bookingStatusMap.completed || 0,
      cancelled: bookingStatusMap.cancelled || 0,
    },
    revenue: {
      totalPaid: revenueMap.paid || 0,
      pending: revenueMap.pending || 0,
      refunded: revenueMap.refunded || 0,
      failed: revenueMap.failed || 0,
    },
    reviews: {
      total: totalReviewsCount,
    },
    userGrowth: userGrowthAgg.map((item) => ({
      year: item._id.year,
      month: item._id.month,
      users: item.users,
    })),
    monthlyBookings: monthlyBookingAgg.map((item) => ({
      year: item._id.year,
      month: item._id.month,
      bookings: item.bookings,
      revenue: item.revenue,
    })),
  };
};

export const updateUserAccountStatus = async (adminUser, targetUserId, { isActive, reason }) => {
  if (adminUser._id.toString() === targetUserId.toString()) {
    throw new ApiError(400, 'Administrators cannot suspend or deactivate their own account');
  }

  const targetUser = await User.findById(targetUserId);
  if (!targetUser) {
    throw new ApiError(404, 'User not found');
  }
  if (targetUser.role === 'admin') {
    throw new ApiError(403, 'Cannot modify account status of another administrator');
  }

  targetUser.isActive = Boolean(isActive);
  if (!isActive) {
    targetUser.tokenVersion = (targetUser.tokenVersion || 0) + 1;
  }
  await targetUser.save({ validateBeforeSave: false });

  if (!isActive) {
    await RefreshSession.updateMany(
      { user: targetUser._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'account_suspended' } }
    );
  }

  await recordAdminAudit({
    adminId: adminUser._id,
    action: isActive ? 'user_activated' : 'user_suspended',
    targetType: 'user',
    targetId: targetUser._id,
    summary: `${isActive ? 'Activated' : 'Suspended'} user ${targetUser.email}`,
    metadata: {
      targetEmail: targetUser.email,
      isActive,
      ...(reason ? { reason } : {}),
    },
  });

  return targetUser.toSafeJSON();
};

export const moderateHostel = async (adminUser, hostelId, { status, isVerified, isFeatured, reason }) => {
  const hostel = await Hostel.findById(hostelId);
  if (!hostel) {
    throw new ApiError(404, 'Hostel not found');
  }

  const previousStatus = hostel.status;
  if (status !== undefined) hostel.status = status;
  if (typeof isVerified === 'boolean') hostel.isVerified = isVerified;
  if (typeof isFeatured === 'boolean') hostel.isFeatured = isFeatured;
  await hostel.save();
  invalidateCache('hostels:');

  if (status !== undefined && status !== previousStatus && hostel.owner) {
    await Notification.create({
      user: hostel.owner,
      type: 'system',
      title: `Property ${status === 'active' ? 'Approved' : 'Moderation Update'}`,
      message:
        status === 'active'
          ? `Your hostel "${hostel.name}" has been approved and is now live.`
          : `Your hostel "${hostel.name}" status was updated to ${status}.${reason ? ` Note: ${reason}` : ''}`,
      data: { hostelId: hostel._id, status },
    });
  }

  await recordAdminAudit({
    adminId: adminUser._id,
    action: 'hostel_status_updated',
    targetType: 'hostel',
    targetId: hostel._id,
    summary: `Updated "${hostel.name}" (status=${hostel.status}, verified=${hostel.isVerified}, featured=${hostel.isFeatured})`,
    metadata: {
      previousStatus,
      status: hostel.status,
      isVerified: hostel.isVerified,
      isFeatured: hostel.isFeatured,
      ...(reason ? { reason } : {}),
    },
  });

  return hostel;
};

export const listAllReviewsAdmin = async ({ page = 1, limit = 20, rating, search }) => {
  const boundedLimit = Math.min(Number(limit) || 20, 100);
  const currentPage = Number(page) || 1;
  const query = {};

  if (rating) query.rating = Number(rating);
  if (search) {
    const safeRegex = new RegExp(escapeRegex(search), 'i');
    query.$or = [{ title: safeRegex }, { comment: safeRegex }];
  }

  const skip = (currentPage - 1) * boundedLimit;
  const [total, reviews] = await Promise.all([
    Review.countDocuments(query),
    Review.find(query)
      .populate('hostel', 'name address.city')
      .populate('user', 'name email')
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

export const deleteReviewAdmin = async (adminUser, reviewId, reason = '') => {
  const review = await Review.findById(reviewId).populate('hostel', 'name');
  if (!review) {
    throw new ApiError(404, 'Review not found');
  }

  await Review.findByIdAndDelete(reviewId);

  await recordAdminAudit({
    adminId: adminUser._id,
    action: 'review_deleted',
    targetType: 'review',
    targetId: review._id,
    summary: `Removed ${review.rating}-star review on "${review.hostel?.name || 'Hostel'}"`,
    metadata: {
      hostelId: review.hostel?._id?.toString(),
      reviewerId: review.user?.toString(),
      rating: review.rating,
      ...(reason ? { reason } : {}),
    },
  });
};

export const listAdminAuditLogs = async ({ page = 1, limit = 30, action, targetType }) => {
  const boundedLimit = Math.min(Number(limit) || 30, 100);
  const currentPage = Number(page) || 1;
  const query = {};
  if (action) query.action = action;
  if (targetType) query.targetType = targetType;

  const skip = (currentPage - 1) * boundedLimit;
  const [total, logs] = await Promise.all([
    AdminAuditLog.countDocuments(query),
    AdminAuditLog.find(query)
      .populate('admin', 'name email')
      .sort('-createdAt')
      .skip(skip)
      .limit(boundedLimit),
  ]);

  return {
    count: logs.length,
    total,
    totalPages: Math.ceil(total / boundedLimit),
    currentPage,
    logs,
  };
};

export const getPlatformActivity = async () => {
  const [recentBookings, recentUsers, recentHostels, recentAuditLogs] = await Promise.all([
    Booking.find().populate('user', 'name').populate('hostel', 'name').sort('-createdAt').limit(5),
    User.find().select('name email role ownerStatus createdAt').sort('-createdAt').limit(5),
    Hostel.find().select('name address.city status createdAt').sort('-createdAt').limit(5),
    AdminAuditLog.find().populate('admin', 'name').sort('-createdAt').limit(10),
  ]);

  return {
    recentBookings,
    recentUsers,
    recentHostels,
    recentAuditLogs,
  };
};

