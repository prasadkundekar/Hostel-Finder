import crypto from 'crypto';
import mongoose from 'mongoose';

const generateBookingReference = () => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `HH-${datePart}-${randomPart}`;
};

const bookingSchema = new mongoose.Schema(
  {
    bookingReference: {
      type: String,
      unique: true,
      default: generateBookingReference,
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
    roomType: {
      type: String,
      required: [true, 'Room type is required'],
      enum: ['single', 'double', 'triple', 'dormitory'],
    },
    checkIn: {
      type: Date,
      required: [true, 'Check-in date is required'],
    },
    checkOut: {
      type: Date,
      required: [true, 'Check-out date is required'],
    },
    guests: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    totalPrice: {
      type: Number,
      required: [true, 'Total price is required'],
      min: 0,
    },
    pricingBreakdown: {
      monthlyRate: { type: Number, min: 0 },
      months: { type: Number, min: 1 },
      durationDays: { type: Number, min: 1 },
    },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'cancelled', 'completed'],
      default: 'pending',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'refunded', 'failed'],
      default: 'pending',
    },
    latestPayment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
    },
    paidAt: {
      type: Date,
    },
    specialRequests: {
      type: String,
      maxlength: 500,
    },
    idempotencyKey: {
      type: String,
      maxlength: 128,
      default: undefined,
    },
    cancelledAt: {
      type: Date,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    cancellationReason: {
      type: String,
      maxlength: 300,
    },
    inventoryRestored: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
bookingSchema.index({ user: 1, createdAt: -1 });
bookingSchema.index({ hostel: 1, status: 1 });
bookingSchema.index({ status: 1 });
// Prevent concurrent identical active bookings by the same user for the exact same stay
bookingSchema.index(
  { user: 1, hostel: 1, checkIn: 1, checkOut: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['pending', 'confirmed'] } },
  }
);
// Ensure client-supplied idempotency keys cannot create duplicate bookings
bookingSchema.index(
  { user: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

const Booking = mongoose.model('Booking', bookingSchema);
export default Booking;
