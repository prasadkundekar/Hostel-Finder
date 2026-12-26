import * as bookingService from '../services/bookingService.js';
import { sendSuccess } from '../utils/apiResponse.js';

export const createBooking = async (req, res, next) => {
  try {
    const idempotencyKey = req.get('Idempotency-Key') || req.body.idempotencyKey;
    const { booking, idempotentReplay } = await bookingService.createBooking(req.user._id, {
      ...req.body,
      idempotencyKey,
      userRole: req.user.role,
    });
    return sendSuccess(res, {
      statusCode: idempotentReplay ? 200 : 201,
      message: 'Booking confirmed',
      data: { booking },
    });
  } catch (error) {
    return next(error);
  }
};

export const getMyBookings = async (req, res, next) => {
  try {
    const bookings = await bookingService.getUserBookings(req.user._id);
    return sendSuccess(res, { data: { bookings } });
  } catch (error) {
    return next(error);
  }
};

export const getBooking = async (req, res, next) => {
  try {
    const { booking, auditLogs } = await bookingService.getBookingById(req.user, req.params.id);
    return sendSuccess(res, { data: { booking, auditLogs } });
  } catch (error) {
    return next(error);
  }
};

export const cancelBooking = async (req, res, next) => {
  try {
    const booking = await bookingService.cancelBooking(req.user, req.params.id, req.body?.reason);
    return sendSuccess(res, {
      message: 'Booking cancelled successfully',
      data: { booking },
    });
  } catch (error) {
    return next(error);
  }
};

export const updateBookingStatus = async (req, res, next) => {
  try {
    const booking = await bookingService.updateBookingStatus(req.user, req.params.id, req.body);
    return sendSuccess(res, {
      message: `Booking marked as ${booking.status}`,
      data: { booking },
    });
  } catch (error) {
    return next(error);
  }
};

export const getAllBookings = async (req, res, next) => {
  try {
    const result = await bookingService.adminGetAllBookings(req.query);
    return sendSuccess(res, { data: result });
  } catch (error) {
    return next(error);
  }
};

export const getBookingStats = async (req, res, next) => {
  try {
    const stats = await bookingService.getBookingStats();
    return sendSuccess(res, { data: { stats } });
  } catch (error) {
    return next(error);
  }
};
