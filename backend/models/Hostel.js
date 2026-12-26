import mongoose from 'mongoose';
import slugify from 'slugify';

const roomTypeSchema = new mongoose.Schema({
  type: {
    type: String,
    required: true,
    enum: ['single', 'double', 'triple', 'dormitory'],
  },
  price: {
    type: Number,
    required: [true, 'Room price is required'],
    min: [0, 'Price cannot be negative'],
  },
  capacity: {
    type: Number,
    required: true,
    min: 1,
  },
  available: {
    type: Number,
    required: true,
    min: 0,
  },
});

const hostelSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Hostel name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    slug: {
      type: String,
      unique: true,
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
    },
    type: {
      type: String,
      required: [true, 'Hostel type is required'],
      enum: ['boys', 'girls', 'coed'],
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    address: {
      street: { type: String, required: true },
      city: { type: String, required: true },
      state: { type: String, required: true },
      pincode: { type: String, required: true },
      coordinates: {
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
      },
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number],
        default: undefined,
      },
    },
    startingPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    highestPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    images: [
      {
        type: String,
      },
    ],
    amenities: [
      {
        type: String,
        enum: [
          'wifi',
          'ac',
          'food',
          'laundry',
          'parking',
          'gym',
          'library',
          'cctv',
          'power_backup',
          'water_purifier',
          'tv',
          'refrigerator',
          'hot_water',
          'attached_bathroom',
          'study_room',
          'medical',
        ],
      },
    ],
    roomTypes: [roomTypeSchema],
    rules: [{ type: String }],
    nearbyColleges: [
      {
        name: { type: String },
        distance: { type: String },
      },
    ],
    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    reviewCount: {
      type: Number,
      default: 0,
    },
    totalBeds: {
      type: Number,
      default: 0,
    },
    occupiedBeds: {
      type: Number,
      default: 0,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['active', 'pending', 'inactive'],
      default: 'pending',
    },
    contactPhone: { type: String },
    contactEmail: { type: String },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Indexes
hostelSchema.index({ 'address.city': 1 });
hostelSchema.index({ type: 1 });
hostelSchema.index({ rating: -1 });
hostelSchema.index({ status: 1 });
hostelSchema.index({ isFeatured: 1 });
hostelSchema.index({ status: 1, 'address.city': 1, type: 1 });
hostelSchema.index({ status: 1, rating: -1, reviewCount: -1 });
hostelSchema.index({ status: 1, startingPrice: 1 });
hostelSchema.index({ status: 1, createdAt: -1 });
hostelSchema.index({ name: 'text', description: 'text', 'address.city': 'text' });
hostelSchema.index({ location: '2dsphere' }, { sparse: true });

// Virtual for availability percentage
hostelSchema.virtual('availabilityPercent').get(function () {
  if (this.totalBeds === 0) return 0;
  return Math.round(((this.totalBeds - this.occupiedBeds) / this.totalBeds) * 100);
});

// Virtual for minimum price
hostelSchema.virtual('minPrice').get(function () {
  if (!this.roomTypes || this.roomTypes.length === 0) return 0;
  return Math.min(...this.roomTypes.map((r) => r.price));
});

// Virtual for max price
hostelSchema.virtual('maxPrice').get(function () {
  if (!this.roomTypes || this.roomTypes.length === 0) return 0;
  return Math.max(...this.roomTypes.map((r) => r.price));
});

// Sync derived discovery fields and slug before saving
hostelSchema.pre('save', function (next) {
  if (this.isModified('name')) {
    this.slug = slugify(this.name, { lower: true, strict: true }) + '-' + Date.now();
  }

  if (Array.isArray(this.roomTypes) && this.roomTypes.length > 0) {
    const prices = this.roomTypes.map((room) => Number(room.price) || 0);
    this.startingPrice = Math.min(...prices);
    this.highestPrice = Math.max(...prices);
  } else {
    this.startingPrice = 0;
    this.highestPrice = 0;
  }

  const lat = Number(this.address?.coordinates?.lat);
  const lng = Number(this.address?.coordinates?.lng);
  if (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  ) {
    this.location = {
      type: 'Point',
      coordinates: [lng, lat],
    };
  }

  next();
});

const Hostel = mongoose.model('Hostel', hostelSchema);
export default Hostel;
