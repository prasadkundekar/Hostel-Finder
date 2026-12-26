import * as paymentService from '../services/paymentService.js';
import { sendSuccess } from '../utils/apiResponse.js';

export const createOrder = async (req, res, next) => {
  try {
    const result = await paymentService.createPaymentOrder(req.user, req.body);
    return sendSuccess(res, {
      statusCode: result.reusedOrder ? 200 : 201,
      message: result.reusedOrder ? 'Existing payment order ready' : 'Payment order created',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const verifyPayment = async (req, res, next) => {
  try {
    const result = await paymentService.verifyPayment(req.user, req.body);
    return sendSuccess(res, {
      message: result.idempotentReplay ? 'Payment already verified' : 'Payment verified successfully',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const devSimulatePayment = async (req, res, next) => {
  try {
    const result = await paymentService.simulateDevelopmentPayment(req.user, req.body);
    return sendSuccess(res, {
      message:
        req.body.outcome === 'failure'
          ? 'Simulated payment failure recorded'
          : 'Development simulated payment verified',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const failPayment = async (req, res, next) => {
  try {
    const result = await paymentService.recordFailedPayment(req.user, req.body);
    return sendSuccess(res, {
      message: 'Payment failure recorded',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};

export const webhook = async (req, res, next) => {
  try {
    const signature = req.get('X-Razorpay-Signature') || '';
    const eventId = req.get('x-razorpay-event-id') || '';
    const result = await paymentService.handlePaymentWebhook({
      rawBody: req.rawBody || JSON.stringify(req.body || {}),
      signature,
      eventId,
      payload: req.body,
    });
    return sendSuccess(res, { data: result });
  } catch (error) {
    return next(error);
  }
};

export const refundBookingPayment = async (req, res, next) => {
  try {
    const { payments } = await paymentService.getBookingPayments(req.user, req.params.bookingId);
    const refund = await paymentService.refundPaymentForBooking({
      bookingId: req.params.bookingId,
      actor: req.user,
      reason: req.body?.reason,
    });
    return sendSuccess(res, {
      message: refund ? 'Refund processed' : 'No captured payment to refund',
      data: { refund, paymentsCount: payments.length },
    });
  } catch (error) {
    return next(error);
  }
};

export const getBookingPayments = async (req, res, next) => {
  try {
    const result = await paymentService.getBookingPayments(req.user, req.params.bookingId);
    return sendSuccess(res, { data: result });
  } catch (error) {
    return next(error);
  }
};

export const getMyPayments = async (req, res, next) => {
  try {
    const payments = await paymentService.getUserPayments(req.user._id);
    return sendSuccess(res, { data: { payments } });
  } catch (error) {
    return next(error);
  }
};

