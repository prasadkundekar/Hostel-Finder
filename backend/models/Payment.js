import crypto from 'crypto';
import mongoose from 'mongoose';

const generatePaymentReference = () => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `PAY-${datePart}-${randomPart}`;
};

const paymentSchema = new mongoose.Schema(
  {
    paymentReference: {
      type: String,
      unique: true,
      default: generatePaymentReference,
    },
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    hostel: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hostel',
      required: true,
    },
    provider: {
      type: String,
      required: true,
      enum: ['razorpay', 'dev_simulation'],
    },
    isSimulated: {
      type: Boolean,
      default: false,
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    amountInPaise: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
      enum: ['INR'],
    },
    providerOrderId: {
      type: String,
      required: true,
      unique: true,
    },
    providerPaymentId: {
      type: String,
      default: undefined,
    },
    signatureVerified: {
      type: Boolean,
      default: false,
    },
    verifiedAmountInPaise: {
      type: Number,
      min: 0,
    },
    status: {
      type: String,
      enum: ['created', 'authorized', 'captured', 'failed', 'refund_pending', 'refunded'],
      default: 'created',
    },
    method: {
      type: String,
      maxlength: 50,
    },
    failureCode: {
      type: String,
      maxlength: 100,
    },
    failureReason: {
      type: String,
      maxlength: 300,
    },
    capturedAt: {
      type: Date,
    },
    refundId: {
      type: String,
      maxlength: 100,
    },
    refundAmount: {
      type: Number,
      min: 0,
    },
    refundReason: {
      type: String,
      maxlength: 300,
    },
    refundedAt: {
      type: Date,
    },
    processedWebhookEvents: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

paymentSchema.index({ booking: 1, createdAt: -1 });
paymentSchema.index({ user: 1, createdAt: -1 });
paymentSchema.index({ status: 1 });
// Prevent double-capturing two payments for the same booking
paymentSchema.index(
  { booking: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'captured' },
  }
);
// Prevent reusing the same providerPaymentId across payments
paymentSchema.index(
  { providerPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerPaymentId: { $type: 'string' } },
  }
);

const Payment = mongoose.model('Payment', paymentSchema);
export default Payment;

