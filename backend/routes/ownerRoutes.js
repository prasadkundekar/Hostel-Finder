import express from 'express';
import {
  getAnalytics,
  getMyHostels,
  updateAvailability,
  uploadImages,
  deleteUploadedImage,
  getMyBookings,
  getMyReviews,
  replyToReview,
} from '../controllers/ownerController.js';
import protect from '../middleware/auth.js';
import { requireApprovedOwner } from '../middleware/authorize.js';
import { uploadHostelImages } from '../middleware/upload.js';
import validate, { validateObjectId } from '../middleware/validate.js';
import {
  ownerHostelsQueryValidator,
  ownerBookingsQueryValidator,
  ownerReviewsQueryValidator,
  updateAvailabilityValidator,
  ownerReviewReplyValidator,
  deleteImageValidator,
} from '../validators/ownerValidator.js';

const router = express.Router();

router.use(protect, requireApprovedOwner);

router.get('/analytics', getAnalytics);
router.get('/hostels', ownerHostelsQueryValidator, validate, getMyHostels);
router.patch(
  '/hostels/:id/availability',
  validateObjectId('id'),
  updateAvailabilityValidator,
  validate,
  updateAvailability
);
router.post('/uploads', uploadHostelImages, uploadImages);
router.delete('/uploads', deleteImageValidator, validate, deleteUploadedImage);
router.get('/bookings', ownerBookingsQueryValidator, validate, getMyBookings);
router.get('/reviews', ownerReviewsQueryValidator, validate, getMyReviews);
router.post(
  '/reviews/:reviewId/reply',
  validateObjectId('reviewId'),
  ownerReviewReplyValidator,
  validate,
  replyToReview
);

export default router;

