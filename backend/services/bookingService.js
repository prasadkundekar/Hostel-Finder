import Booking from '../models/Booking.js';
import BookingAudit from '../models/BookingAudit.js';
import Hostel from '../models/Hostel.js';
import Notification from '../models/Notification.js';
import env from '../config/env.js';
import ApiError from '../utils/apiError.js';
import { runWithOptionalTransaction } from '../utils/transaction.js';
import { refundPaymentForBooking } from './paymentService.js';
import { recordAdminAudit } from '../utils/adminAudit.js';

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MAX_STAY_DAYS = 365;
const MAX_ADVANCE_DAYS = 365;

export const VALID_BOOKING_TRANSITIONS = Object.freeze({
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  cancelled: [],
  completed: [],
});

let bookingIndexesReadyPromise = null;
const ensureBookingIndexes = async () => {
  if (!bookingIndexesReadyPromise) {
    bookingIndexesReadyPromise = Booking.init().catch((err) => {
      bookingIndexesReadyPromise = null;
      throw err;
    });
  }
  return bookingIndexesReadyPromise;
};

const normalizeUtcDate = (raw) => {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
};

const getUtcToday = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

export const calculateBookingPricing = ({ roomPrice, checkInDate, checkOutDate }) => {
  const durationDays = Math.round((checkOutDate - checkInDate) / MS_PER_DAY);
  if (durationDays < 1) {
    throw new ApiError(400, 'Check-out date must be after check-in date');
  }
  if (durationDays > MAX_STAY_DAYS) {
    throw new ApiError(400, `Stay duration cannot exceed ${MAX_STAY_DAYS} days per booking`);
  }

  const monthlyRate = Number(roomPrice);
  const months = Math.max(1, Math.ceil(durationDays / 30));
  const totalPrice = monthlyRate * months;

  return {
    monthlyRate,
    months,
    durationDays,
    totalPrice,
  };
};

const recordAudit = async (entry, session = null) => {
  const [created] = await BookingAudit.create([entry], session ? { session } : {});
  return created;
};

const restoreRoomInventory = async ({ hostelId, roomType, guests, session = null }) => {
  await Hostel.findOneAndUpdate(
    { _id: hostelId, 'roomTypes.type': roomType },
    {
      $inc: {
        'roomTypes.$.available': 1,
        occupiedBeds: -guests,
      },
    },
    session ? { session } : {}
  );
  await Hostel.updateOne(
    { _id: hostelId, occupiedBeds: { $lt: 0 } },
    { $set: { occupiedBeds: 0 } },
    session ? { session } : {}
  );
};

export const createBooking = async (
  userId,
  { hostelId, roomType, checkIn, checkOut, guests = 1, specialRequests, idempotencyKey, userRole = 'student' }
) => {
  await ensureBookingIndexes();

  const checkInDate = normalizeUtcDate(checkIn);
  const checkOutDate = normalizeUtcDate(checkOut);
  if (!checkInDate || !checkOutDate) {
    throw new ApiError(400, 'Invalid check-in or check-out date');
  }

  const today = getUtcToday();
  if (checkInDate < today) {
    throw new ApiError(400, 'Check-in date cannot be in the past');
  }
  const maxCheckIn = new Date(today.getTime() + MAX_ADVANCE_DAYS * MS_PER_DAY);
  if (checkInDate > maxCheckIn) {
    throw new ApiError(400, `Check-in date cannot be more than ${MAX_ADVANCE_DAYS} days in advance`);
  }

  const normalizedKey = idempotencyKey ? String(idempotencyKey).trim().slice(0, 128) : undefined;
  if (normalizedKey) {
    const existingByKey = await Booking.findOne({ user: userId, idempotencyKey: normalizedKey })
      .populate('hostel', 'name images address')
      .populate('user', 'name email');
    if (existingByKey) {
      return { booking: existingByKey, idempotentReplay: true };
    }
  }

  const hostel = await Hostel.findById(hostelId);
  if (!hostel) {
    throw new ApiError(404, 'Hostel not found');
  }
  if (hostel.status !== 'active') {
    throw new ApiError(400, 'This hostel is not currently accepting bookings');
  }
  if (hostel.owner?.toString() === userId.toString()) {
    throw new ApiError(403, 'Property owners cannot create a booking at their own hostel');
  }

  const room = hostel.roomTypes.find((r) => r.type === roomType);
  if (!room) {
    throw new ApiError(400, 'Room type not available');
  }
  if (guests < 1 || guests > room.capacity) {
    throw new ApiError(400, `Guests for ${roomType} room must be between 1 and ${room.capacity}`);
  }

  const pricing = calculateBookingPricing({
    roomPrice: room.price,
    checkInDate,
    checkOutDate,
  });

  const createdBookingId = await runWithOptionalTransaction(async (session) => {
    const sessionOpt = session ? { session } : {};

    // Check overlapping active bookings for this student at this hostel
    const overlapping = await Booking.findOne(
      {
        user: userId,
        hostel: hostelId,
        status: { $in: ['pending', 'confirmed'] },
        checkIn: { $lt: checkOutDate },
        checkOut: { $gt: checkInDate },
      },
      null,
      sessionOpt
    );
    if (overlapping) {
      throw new ApiError(409, 'You already have an active booking for overlapping dates at this hostel');
    }

    // Atomically reserve 1 room if and only if available >= 1
    const updatedHostel = await Hostel.findOneAndUpdate(
      {
        _id: hostelId,
        status: 'active',
        roomTypes: { $elemMatch: { type: roomType, available: { $gte: 1 } } },
      },
      {
        $inc: {
          'roomTypes.$.available': -1,
          occupiedBeds: guests,
        },
      },
      { new: true, ...sessionOpt }
    );

    if (!updatedHostel) {
      throw new ApiError(400, 'No rooms available for this type');
    }

    let createdBooking;
    try {
      const [bookingDoc] = await Booking.create(
        [
          {
            user: userId,
            hostel: hostelId,
            roomType,
            checkIn: checkInDate,
            checkOut: checkOutDate,
            guests,
            totalPrice: pricing.totalPrice,
            pricingBreakdown: {
              monthlyRate: pricing.monthlyRate,
              months: pricing.months,
              durationDays: pricing.durationDays,
            },
            specialRequests,
            idempotencyKey: normalizedKey,
            status: 'confirmed',
            // Payment remains pending until verified payment confirmation in Phase 5
            paymentStatus: 'pending',
          },
        ],
        sessionOpt
      );
      createdBooking = bookingDoc;

      await recordAudit(
        {
          booking: createdBooking._id,
          actor: userId,
          actorRole: userRole,
          action: 'booking_created',
          previousStatus: null,
          newStatus: 'confirmed',
          metadata: {
            hostelId: hostelId.toString(),
            roomType,
            guests,
            totalPrice: pricing.totalPrice,
            months: pricing.months,
          },
        },
        session
      );

      await recordAudit(
        {
          booking: createdBooking._id,
          actor: userId,
          actorRole: 'system',
          action: 'inventory_reserved',
          previousStatus: null,
          newStatus: 'confirmed',
          metadata: { hostelId: hostelId.toString(), roomType, deltaRooms: -1, deltaBeds: guests },
        },
        session
      );

      const bookingNotifications = [
        {
          user: userId,
          type: 'booking_confirmed',
          title: 'Booking Confirmed!',
          message: `Your booking (${createdBooking.bookingReference}) at ${hostel.name} has been confirmed.`,
          data: { bookingId: createdBooking._id, hostelId },
        },
      ];
      if (hostel.owner && hostel.owner.toString() !== userId.toString()) {
        bookingNotifications.push({
          user: hostel.owner,
          type: 'booking_confirmed',
          title: 'New Booking Received',
          message: `New ${roomType} room booking (${createdBooking.bookingReference}) for ${hostel.name}.`,
          data: { bookingId: createdBooking._id, hostelId },
        });
      }
      await Notification.create(bookingNotifications, session ? { session, ordered: true } : {});

      return createdBooking._id;
    } catch (error) {
      // Compensate booking & inventory if running outside an ACID transaction
      if (!session) {
        if (createdBooking?._id) {
          await Booking.deleteOne({ _id: createdBooking._id });
          await BookingAudit.deleteMany({ booking: createdBooking._id });
        }
        await restoreRoomInventory({ hostelId, roomType, guests, session: null });
      }

      if (error?.code === 11000) {
        if (normalizedKey) {
          const raceExisting = await Booking.findOne({ user: userId, idempotencyKey: normalizedKey });
          if (raceExisting) {
            return raceExisting._id;
          }
        }
        throw new ApiError(409, 'Duplicate active booking detected for these stay dates');
      }
      throw error;
    }
  });

  const populated = await Booking.findById(createdBookingId)
    .populate('hostel', 'name images address')
    .populate('user', 'name email');

  return { booking: populated, idempotentReplay: false };
};

export const getUserBookings = async (userId) => {
  return Booking.find({ user: userId })
    .populate('hostel', 'name images address rating')
    .sort('-createdAt');
};

export const getBookingById = async (user, bookingId) => {
  const booking = await Booking.findById(bookingId)
    .populate('hostel', 'name images address contactPhone contactEmail owner')
    .populate('user', 'name email phone');

  if (!booking) {
    throw new ApiError(404, 'Booking not found');
  }

  const isBookingUser = booking.user._id.toString() === user._id.toString();
  const isHostelOwner = booking.hostel?.owner?.toString() === user._id.toString();
  if (!isBookingUser && !isHostelOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized');
  }

  const auditLogs = await BookingAudit.find({ booking: bookingId })
    .populate('actor', 'name role')
    .sort('createdAt');

  return { booking, auditLogs };
};

export const cancelBooking = async (user, bookingId, reason = '') => {
  const existing = await Booking.findById(bookingId).populate('hostel', 'name owner');
  if (!existing) {
    throw new ApiError(404, 'Booking not found');
  }

  const isBookingUser = existing.user.toString() === user._id.toString();
  const isHostelOwner = existing.hostel?.owner?.toString() === user._id.toString();
  if (!isBookingUser && !isHostelOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized');
  }

  if (existing.status === 'cancelled') {
    throw new ApiError(400, 'Booking is already cancelled');
  }
  if (existing.status === 'completed') {
    throw new ApiError(400, 'Completed bookings cannot be cancelled');
  }
  if (!VALID_BOOKING_TRANSITIONS[existing.status]?.includes('cancelled')) {
    throw new ApiError(400, `Cannot cancel booking from status "${existing.status}"`);
  }

  const nextPaymentStatus = existing.paymentStatus === 'paid' ? 'refunded' : existing.paymentStatus;
  const trimmedReason = reason ? String(reason).trim().slice(0, 300) : undefined;

  const cancelled = await runWithOptionalTransaction(async (session) => {
    const sessionOpt = session ? { session } : {};

    // Atomic conditional transition prevents concurrent double cancellation & double inventory restore
    const updatedBooking = await Booking.findOneAndUpdate(
      {
        _id: bookingId,
        status: { $in: ['pending', 'confirmed'] },
        inventoryRestored: { $ne: true },
      },
      {
        $set: {
          status: 'cancelled',
          paymentStatus: nextPaymentStatus,
          cancelledAt: new Date(),
          cancelledBy: user._id,
          ...(trimmedReason ? { cancellationReason: trimmedReason } : {}),
          inventoryRestored: true,
        },
      },
      { new: true, ...sessionOpt }
    );

    if (!updatedBooking) {
      throw new ApiError(409, 'Booking was already cancelled or modified concurrently');
    }

    await restoreRoomInventory({
      hostelId: updatedBooking.hostel,
      roomType: updatedBooking.roomType,
      guests: updatedBooking.guests,
      session,
    });

    await recordAudit(
      {
        booking: updatedBooking._id,
        actor: user._id,
        actorRole: user.role || 'student',
        action: 'booking_cancelled',
        previousStatus: existing.status,
        newStatus: 'cancelled',
        metadata: {
          ...(trimmedReason ? { reason: trimmedReason } : {}),
          paymentStatus: nextPaymentStatus,
        },
      },
      session
    );

    await recordAudit(
      {
        booking: updatedBooking._id,
        actor: user._id,
        actorRole: 'system',
        action: 'inventory_restored',
        previousStatus: existing.status,
        newStatus: 'cancelled',
        metadata: {
          hostelId: updatedBooking.hostel.toString(),
          roomType: updatedBooking.roomType,
          deltaRooms: 1,
          deltaBeds: -updatedBooking.guests,
        },
      },
      session
    );

    const cancelNotifications = [
      {
        user: updatedBooking.user,
        type: 'booking_cancelled',
        title: 'Booking Cancelled',
        message:
          nextPaymentStatus === 'refunded'
            ? `Your booking (${updatedBooking.bookingReference}) has been cancelled. Refund will be processed.`
            : `Your booking (${updatedBooking.bookingReference}) has been cancelled.`,
        data: { bookingId: updatedBooking._id },
      },
    ];
    if (
      existing.hostel?.owner &&
      existing.hostel.owner.toString() !== updatedBooking.user.toString()
    ) {
      cancelNotifications.push({
        user: existing.hostel.owner,
        type: 'booking_cancelled',
        title: 'Property Booking Cancelled',
        message: `Booking ${updatedBooking.bookingReference} at ${existing.hostel.name || 'your property'} was cancelled.`,
        data: { bookingId: updatedBooking._id, hostelId: existing.hostel._id },
      });
    }
    await Notification.create(cancelNotifications, session ? { session, ordered: true } : {});

    return updatedBooking;
  });

  if (existing.paymentStatus === 'paid') {
    await refundPaymentForBooking({
      bookingId: cancelled._id,
      actor: user,
      reason: trimmedReason || 'Booking cancelled',
    });
  }

  if (user.role === 'admin') {
    await recordAdminAudit({
      adminId: user._id,
      action: 'booking_status_updated',
      targetType: 'booking',
      targetId: cancelled._id,
      summary: `Admin cancelled booking ${cancelled.bookingReference || cancelled._id}`,
      metadata: { previousStatus: existing.status, newStatus: 'cancelled' },
    });
  }

  return Booking.findById(cancelled._id)
    .populate('hostel', 'name images address')
    .populate('user', 'name email');
};

export const updateBookingStatus = async (user, bookingId, { status: targetStatus, reason }) => {
  if (targetStatus === 'cancelled') {
    return cancelBooking(user, bookingId, reason);
  }

  const existing = await Booking.findById(bookingId).populate('hostel', 'name owner');
  if (!existing) {
    throw new ApiError(404, 'Booking not found');
  }

  const isHostelOwner = existing.hostel?.owner?.toString() === user._id.toString();
  if (!isHostelOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized to update this booking status');
  }

  if (!VALID_BOOKING_TRANSITIONS[existing.status]?.includes(targetStatus)) {
    throw new ApiError(400, `Invalid booking status transition from "${existing.status}" to "${targetStatus}"`);
  }

  const updated = await runWithOptionalTransaction(async (session) => {
    const sessionOpt = session ? { session } : {};
    const shouldRestoreOnComplete = targetStatus === 'completed' && !existing.inventoryRestored;

    const updatedBooking = await Booking.findOneAndUpdate(
      { _id: bookingId, status: existing.status },
      {
        $set: {
          status: targetStatus,
          ...(shouldRestoreOnComplete ? { inventoryRestored: true } : {}),
        },
      },
      { new: true, ...sessionOpt }
    );

    if (!updatedBooking) {
      throw new ApiError(409, 'Booking status changed concurrently; please refresh');
    }

    if (shouldRestoreOnComplete) {
      await restoreRoomInventory({
        hostelId: updatedBooking.hostel,
        roomType: updatedBooking.roomType,
        guests: updatedBooking.guests,
        session,
      });

      await recordAudit(
        {
          booking: updatedBooking._id,
          actor: user._id,
          actorRole: 'system',
          action: 'inventory_restored',
          previousStatus: existing.status,
          newStatus: targetStatus,
          metadata: {
            hostelId: updatedBooking.hostel.toString(),
            roomType: updatedBooking.roomType,
            deltaRooms: 1,
            deltaBeds: -updatedBooking.guests,
          },
        },
        session
      );
    }

    await recordAudit(
      {
        booking: updatedBooking._id,
        actor: user._id,
        actorRole: user.role || 'owner',
        action: targetStatus === 'confirmed' ? 'booking_confirmed' : 'booking_completed',
        previousStatus: existing.status,
        newStatus: targetStatus,
      },
      session
    );

    return updatedBooking;
  });

  if (user.role === 'admin') {
    await recordAdminAudit({
      adminId: user._id,
      action: 'booking_status_updated',
      targetType: 'booking',
      targetId: updated._id,
      summary: `Admin updated booking ${updated.bookingReference || updated._id} to ${targetStatus}`,
      metadata: { previousStatus: existing.status, newStatus: targetStatus },
    });
  }

  return Booking.findById(updated._id)
    .populate('hostel', 'name images address')
    .populate('user', 'name email');
};

export const adminGetAllBookings = async ({ page = 1, limit = 20, status }) => {
  const boundedLimit = Math.min(Number(limit) || 20, 100);
  const currentPage = Number(page) || 1;
  const query = {};
  if (status) query.status = status;

  const skip = (currentPage - 1) * boundedLimit;
  const [total, bookings] = await Promise.all([
    Booking.countDocuments(query),
    Booking.find(query)
      .populate('hostel', 'name address')
      .populate('user', 'name email')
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

export const getBookingStats = async () => {
  const [totalBookings, confirmedBookings, cancelledBookings, totalRevenue] = await Promise.all([
    Booking.countDocuments(),
    Booking.countDocuments({ status: 'confirmed' }),
    Booking.countDocuments({ status: 'cancelled' }),
    Booking.aggregate([
      { $match: { paymentStatus: 'paid' } },
      { $group: { _id: null, total: { $sum: '$totalPrice' } } },
    ]),
  ]);

  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

  const monthlyRevenue = await Booking.aggregate([
    { $match: { createdAt: { $gte: sixMonthsAgo }, paymentStatus: 'paid' } },
    {
      $group: {
        _id: { $month: '$createdAt' },
        revenue: { $sum: '$totalPrice' },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  return {
    totalBookings,
    confirmedBookings,
    cancelledBookings,
    totalRevenue: totalRevenue[0]?.total || 0,
    monthlyRevenue,
  };
};

export const expireAbandonedPendingBookings = async ({
  maxAgeMinutes = env.pendingBookingTtlMinutes,
  now = new Date(),
} = {}) => {
  const safeMinutes = Math.max(1, Number(maxAgeMinutes) || 30);
  const cutoff = new Date(now.getTime() - safeMinutes * 60 * 1000);

  const staleCandidates = await Booking.find({
    status: { $in: ['pending', 'confirmed'] },
    paymentStatus: { $in: ['pending', 'failed'] },
    inventoryRestored: false,
    createdAt: { $lte: cutoff },
  })
    .select('_id status')
    .limit(100)
    .lean();

  const expiredIds = [];

  for (const candidate of staleCandidates) {
    const expiredBooking = await runWithOptionalTransaction(async (session) => {
      const claimed = await Booking.findOneAndUpdate(
        {
          _id: candidate._id,
          status: { $in: ['pending', 'confirmed'] },
          paymentStatus: { $in: ['pending', 'failed'] },
          inventoryRestored: false,
        },
        {
          $set: {
            status: 'cancelled',
            cancelledAt: now,
            cancellationReason: 'Payment window expired automatically',
            inventoryRestored: true,
          },
        },
        { new: true, ...(session ? { session } : {}) }
      );

      if (!claimed) {
        return null;
      }

      await restoreRoomInventory({
        hostelId: claimed.hostel,
        roomType: claimed.roomType,
        guests: claimed.guests,
        session,
      });

      const previousStatus = candidate.status || 'confirmed';

      await recordAudit(
        {
          booking: claimed._id,
          actor: null,
          actorRole: 'system',
          action: 'booking_cancelled',
          previousStatus,
          newStatus: 'cancelled',
          metadata: { reason: 'pending_ttl_expired', maxAgeMinutes: safeMinutes },
        },
        session
      );

      await recordAudit(
        {
          booking: claimed._id,
          actor: null,
          actorRole: 'system',
          action: 'inventory_restored',
          previousStatus,
          newStatus: 'cancelled',
          metadata: {
            hostelId: claimed.hostel.toString(),
            roomType: claimed.roomType,
            deltaRooms: 1,
            deltaBeds: -claimed.guests,
          },
        },
        session
      );

      await Notification.create(
        [
          {
            user: claimed.user,
            type: 'booking_cancelled',
            title: 'Booking Hold Expired',
            message: `Your unpaid booking (${claimed.bookingReference || claimed._id}) expired automatically and the room hold was released.`,
            data: { bookingId: claimed._id, hostelId: claimed.hostel },
          },
        ],
        session ? { session } : {}
      );

      return claimed;
    });

    if (expiredBooking) {
      expiredIds.push(expiredBooking._id.toString());
    }
  }

  return { expiredCount: expiredIds.length, expiredIds };
};
