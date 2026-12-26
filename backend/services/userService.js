import User from '../models/User.js';
import Hostel from '../models/Hostel.js';
import Booking from '../models/Booking.js';
import Favorite from '../models/Favorite.js';
import Notification from '../models/Notification.js';
import SavedSearch from '../models/SavedSearch.js';
import ApiError from '../utils/apiError.js';
import { escapeRegex } from '../utils/regex.js';
import { recordAdminAudit } from '../utils/adminAudit.js';

export const updateProfile = async (userId, { name, phone, avatar }) => {
  const updates = {};
  if (name !== undefined) updates.name = name;
  if (phone !== undefined) updates.phone = phone;
  if (avatar !== undefined) updates.avatar = avatar;

  const user = await User.findByIdAndUpdate(userId, updates, {
    new: true,
    runValidators: true,
  });

  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  return user.toSafeJSON();
};

export const deleteOwnAccount = async (userId) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  if (user.role === 'admin') {
    throw new ApiError(403, 'Administrator accounts cannot be self-deleted');
  }

  const hasActiveBookings = await Booking.exists({
    user: userId,
    status: { $in: ['pending', 'confirmed'] },
  });
  if (hasActiveBookings) {
    throw new ApiError(400, 'Please cancel active bookings before deleting your account');
  }

  await Promise.all([
    Favorite.deleteMany({ user: userId }),
    Notification.deleteMany({ user: userId }),
    User.findByIdAndDelete(userId),
  ]);
};

export const applyForOwner = async (userId, { businessName, phone, notes }) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  if (user.role === 'admin' || user.role === 'owner') {
    throw new ApiError(400, 'Your account already has elevated privileges');
  }

  if (user.ownerStatus === 'pending') {
    throw new ApiError(400, 'Your owner application is already pending review');
  }

  user.ownerStatus = 'pending';
  user.ownerApplication = {
    businessName,
    phone: phone || user.phone || '',
    notes: notes || '',
    appliedAt: new Date(),
  };

  await user.save();
  return user.toSafeJSON();
};

export const getOwnerApplications = async ({ page = 1, limit = 20, status = 'pending' }) => {
  const boundedLimit = Math.min(Number(limit) || 20, 100);
  const currentPage = Number(page) || 1;
  const query = {
    ownerStatus:
      !status || status === 'all' ? { $in: ['pending', 'approved', 'rejected'] } : status,
  };

  const skip = (currentPage - 1) * boundedLimit;
  const [total, users] = await Promise.all([
    User.countDocuments(query),
    User.find(query).sort('-ownerApplication.appliedAt -createdAt').skip(skip).limit(boundedLimit),
  ]);

  return {
    count: users.length,
    total,
    totalPages: Math.ceil(total / boundedLimit),
    currentPage,
    applications: users.map((u) => u.toSafeJSON()),
  };
};

export const reviewOwnerApplication = async (adminId, targetUserId, { status, rejectionReason }) => {
  const user = await User.findById(targetUserId);
  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  if (user.role === 'admin') {
    throw new ApiError(400, 'Cannot modify administrator role via owner review');
  }

  if (status === 'approved') {
    user.role = 'owner';
    user.ownerStatus = 'approved';
    user.ownerApplication = {
      ...user.ownerApplication,
      reviewedAt: new Date(),
      reviewedBy: adminId,
      rejectionReason: undefined,
    };
  } else {
    user.role = 'student';
    user.ownerStatus = 'rejected';
    user.ownerApplication = {
      ...user.ownerApplication,
      reviewedAt: new Date(),
      reviewedBy: adminId,
      rejectionReason: rejectionReason || 'Application did not meet verification criteria',
    };
  }

  await user.save();

  await Notification.create({
    user: user._id,
    type: 'system',
    title: status === 'approved' ? 'Owner Account Approved!' : 'Owner Application Update',
    message:
      status === 'approved'
        ? 'Congratulations! Your property owner account has been approved.'
        : `Your owner application was not approved.${rejectionReason ? ` Reason: ${rejectionReason}` : ''}`,
    data: { ownerStatus: user.ownerStatus },
  });

  await recordAdminAudit({
    adminId,
    action: status === 'approved' ? 'owner_application_approved' : 'owner_application_rejected',
    targetType: 'user',
    targetId: user._id,
    summary: `${status === 'approved' ? 'Approved' : 'Rejected'} owner application for ${user.email}`,
    metadata: {
      businessName: user.ownerApplication?.businessName,
      ...(rejectionReason ? { rejectionReason } : {}),
    },
  });

  return user.toSafeJSON();
};

export const addRecentlyViewed = async (userId, hostelId) => {
  const hostelExists = await Hostel.exists({ _id: hostelId });
  if (!hostelExists) {
    throw new ApiError(404, 'Hostel not found');
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  user.recentlyViewed = user.recentlyViewed.filter(
    (rv) => rv.hostel.toString() !== hostelId
  );
  user.recentlyViewed.unshift({ hostel: hostelId, viewedAt: new Date() });

  if (user.recentlyViewed.length > 20) {
    user.recentlyViewed = user.recentlyViewed.slice(0, 20);
  }

  await user.save();
};

export const getRecentlyViewed = async (userId) => {
  const user = await User.findById(userId).populate({
    path: 'recentlyViewed.hostel',
    select: 'name images address rating reviewCount roomTypes type',
  });

  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  return user.recentlyViewed.filter((rv) => rv.hostel).slice(0, 10);
};

export const clearRecentlyViewed = async (userId) => {
  await User.findByIdAndUpdate(userId, { $set: { recentlyViewed: [] } });
};

export const listSavedSearches = async (userId) => {
  return SavedSearch.find({ user: userId }).sort('-createdAt').limit(20);
};

export const createSavedSearch = async (userId, { name, filters = {} }) => {
  const count = await SavedSearch.countDocuments({ user: userId });
  if (count >= 20) {
    throw new ApiError(400, 'You can store at most 20 saved searches. Please remove one first.');
  }

  return SavedSearch.create({
    user: userId,
    name,
    filters: {
      search: filters.search || '',
      city: filters.city || '',
      locality: filters.locality || '',
      type: filters.type || '',
      roomType: filters.roomType || '',
      ...(filters.minPrice !== undefined && filters.minPrice !== '' ? { minPrice: Number(filters.minPrice) } : {}),
      ...(filters.maxPrice !== undefined && filters.maxPrice !== '' ? { maxPrice: Number(filters.maxPrice) } : {}),
      ...(filters.rating !== undefined && filters.rating !== '' ? { rating: Number(filters.rating) } : {}),
      amenities: Array.isArray(filters.amenities) ? filters.amenities.slice(0, 20) : [],
      available: Boolean(filters.available),
      ...(filters.lat !== undefined && filters.lat !== '' ? { lat: Number(filters.lat) } : {}),
      ...(filters.lng !== undefined && filters.lng !== '' ? { lng: Number(filters.lng) } : {}),
      ...(filters.radiusKm !== undefined && filters.radiusKm !== '' ? { radiusKm: Number(filters.radiusKm) } : {}),
    },
  });
};

export const deleteSavedSearch = async (userId, savedSearchId) => {
  const saved = await SavedSearch.findById(savedSearchId);
  if (!saved) {
    throw new ApiError(404, 'Saved search not found');
  }
  if (saved.user.toString() !== userId.toString()) {
    throw new ApiError(403, 'Not authorized to delete this saved search');
  }
  await SavedSearch.findByIdAndDelete(savedSearchId);
};

export const adminGetAllUsers = async ({ page = 1, limit = 20, role, ownerStatus, search }) => {
  const boundedLimit = Math.min(Number(limit) || 20, 100);
  const currentPage = Number(page) || 1;
  const query = {};

  if (role) query.role = role;
  if (ownerStatus) query.ownerStatus = ownerStatus;
  if (search) {
    const safeRegex = new RegExp(escapeRegex(search), 'i');
    query.$or = [{ name: safeRegex }, { email: safeRegex }];
  }

  const skip = (currentPage - 1) * boundedLimit;
  const [total, users] = await Promise.all([
    User.countDocuments(query),
    User.find(query).sort('-createdAt').skip(skip).limit(boundedLimit),
  ]);

  return {
    count: users.length,
    total,
    totalPages: Math.ceil(total / boundedLimit),
    currentPage,
    users: users.map((u) => u.toSafeJSON()),
  };
};

export const adminDeleteUser = async (adminId, targetUserId) => {
  if (adminId.toString() === targetUserId.toString()) {
    throw new ApiError(400, 'Administrators cannot delete their own account');
  }

  const user = await User.findById(targetUserId);
  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  if (user.role === 'admin') {
    throw new ApiError(403, 'Cannot delete another administrator account');
  }

  await User.findByIdAndDelete(targetUserId);

  await recordAdminAudit({
    adminId,
    action: 'user_deleted',
    targetType: 'user',
    targetId: user._id,
    summary: `Deleted ${user.role} account (${user.email})`,
    metadata: { role: user.role, email: user.email },
  });
};

