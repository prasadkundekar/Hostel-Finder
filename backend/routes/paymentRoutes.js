import express from 'express';
import {
  createOrder,
  verifyPayment,
  devSimulatePayment,
  failPayment,
  webhook,
  refundBookingPayment,
  getBookingPayments,
  getMyPayments,
} from '../controllers/paymentController.js';
import protect from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import validate, { validateObjectId } from '../middleware/validate.js';
import {
  createPaymentOrderValidator,
  verifyPaymentValidator,
  devSimulatePaymentValidator,
  failPaymentValidator,
  refundPaymentValidator,
} from '../validators/paymentValidator.js';

const router = express.Router();

// Server-to-server webhook verified via HMAC signature on raw JSON body
router.post('/webhook', webhook);

// Authenticated student/owner/admin payment endpoints
router.get('/my', protect, getMyPayments);
router.get('/booking/:bookingId', protect, validateObjectId('bookingId'), getBookingPayments);
router.post('/orders', protect, createPaymentOrderValidator, validate, createOrder);
router.post('/verify', protect, verifyPaymentValidator, validate, verifyPayment);
router.post('/fail', protect, failPaymentValidator, validate, failPayment);
router.post('/dev-simulate', protect, devSimulatePaymentValidator, validate, devSimulatePayment);
router.post(
  '/booking/:bookingId/refund',
  protect,
  authorize('owner', 'admin'),
  validateObjectId('bookingId'),
  refundPaymentValidator,
  validate,
  refundBookingPayment
);

export default router;

