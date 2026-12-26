import { body } from 'express-validator';

export const createPaymentOrderValidator = [
  body('bookingId').isMongoId().withMessage('Valid bookingId is required'),
];

export const verifyPaymentValidator = [
  body('orderId').trim().notEmpty().withMessage('orderId is required').isLength({ max: 128 }),
  body('paymentId').trim().notEmpty().withMessage('paymentId is required').isLength({ max: 128 }),
  body('signature').trim().notEmpty().withMessage('signature is required').isLength({ max: 256 }),
];

export const devSimulatePaymentValidator = [
  body('orderId').trim().notEmpty().withMessage('orderId is required').isLength({ max: 128 }),
  body('outcome')
    .optional()
    .isIn(['success', 'failure'])
    .withMessage('outcome must be success or failure'),
  body('failureReason').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
];

export const failPaymentValidator = [
  body('orderId').trim().notEmpty().withMessage('orderId is required').isLength({ max: 128 }),
  body('code').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
  body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
];

export const refundPaymentValidator = [
  body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
];

