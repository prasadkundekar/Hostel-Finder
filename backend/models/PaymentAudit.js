import mongoose from 'mongoose';

const paymentAuditSchema = new mongoose.Schema(
  {
    payment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      required: true,
    },
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorRole: {
      type: String,
      enum: ['student', 'owner', 'admin', 'webhook', 'system'],
      default: 'system',
    },
    action: {
      type: String,
      required: true,
      enum: [
        'order_created',
        'signature_verified',
        'signature_failed',
        'amount_mismatch',
        'payment_captured',
        'payment_failed',
        'webhook_received',
        'webhook_rejected',
        'refund_initiated',
        'refund_completed',
      ],
    },
    provider: {
      type: String,
      enum: ['razorpay', 'dev_simulation'],
      required: true,
    },
    isSimulated: {
      type: Boolean,
      required: true,
      default: false,
    },
    previousStatus: {
      type: String,
      default: null,
    },
    newStatus: {
      type: String,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

paymentAuditSchema.index({ payment: 1, createdAt: 1 });
paymentAuditSchema.index({ booking: 1, createdAt: 1 });

const PaymentAudit = mongoose.model('PaymentAudit', paymentAuditSchema);
export default PaymentAudit;

