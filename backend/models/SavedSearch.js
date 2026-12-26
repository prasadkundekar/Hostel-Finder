import mongoose from 'mongoose';

const savedSearchSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: [true, 'Saved search name is required'],
      trim: true,
      maxlength: [80, 'Name cannot exceed 80 characters'],
    },
    filters: {
      search: { type: String, trim: true, maxlength: 100 },
      city: { type: String, trim: true, maxlength: 100 },
      locality: { type: String, trim: true, maxlength: 100 },
      type: { type: String, enum: ['', 'boys', 'girls', 'coed'], default: '' },
      roomType: { type: String, enum: ['', 'single', 'double', 'triple', 'dormitory'], default: '' },
      minPrice: { type: Number, min: 0 },
      maxPrice: { type: Number, min: 0 },
      rating: { type: Number, min: 0, max: 5 },
      amenities: [{ type: String }],
      available: { type: Boolean, default: false },
      lat: { type: Number, min: -90, max: 90 },
      lng: { type: Number, min: -180, max: 180 },
      radiusKm: { type: Number, min: 0.5, max: 200 },
    },
  },
  {
    timestamps: true,
  }
);

savedSearchSchema.index({ user: 1, createdAt: -1 });

const SavedSearch = mongoose.model('SavedSearch', savedSearchSchema);
export default SavedSearch;

