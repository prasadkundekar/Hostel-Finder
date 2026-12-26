import mongoose from 'mongoose';

const bookingAuditSchema = new mongoose.Schema(
  {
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
      enum: ['student', 'owner', 'admin', 'system'],
      default: 'system',
    },
    action: {
      type: String,
      required: true,
      enum: [
        'booking_created',
        'booking_confirmed',
        'booking_cancelled',
        'booking_completed',
        'inventory_reserved',
        'inventory_restored',
        'inventory_rolled_back',
      ],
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

bookingAuditSchema.index({ booking: 1, createdAt: 1 });

const BookingAudit = mongoose.model('BookingAudit', bookingAuditSchema);
export default BookingAudit;

