import express from 'express';
import {
  getHostels,
  getNearbyHostels,
  getFeaturedHostels,
  getTrendingHostels,
  getRecommendations,
  getHostel,
  createHostel,
  updateHostel,
  deleteHostel,
  adminGetAllHostels,
  updateHostelStatus,
} from '../controllers/hostelController.js';
import protect, { optionalProtect } from '../middleware/auth.js';
import { authorize, requireApprovedOwner } from '../middleware/authorize.js';
import validate, { validateObjectId } from '../middleware/validate.js';
import {
  listHostelsValidator,
  nearbyHostelsValidator,
  recommendationsValidator,
  adminHostelsQueryValidator,
  createHostelValidator,
  updateHostelValidator,
  updateHostelStatusValidator,
} from '../validators/hostelValidator.js';

const router = express.Router();

// Public routes
router.get('/', listHostelsValidator, validate, getHostels);
router.get('/nearby', nearbyHostelsValidator, validate, getNearbyHostels);
router.get('/recommendations', optionalProtect, recommendationsValidator, validate, getRecommendations);
router.get('/featured', getFeaturedHostels);
router.get('/trending', getTrendingHostels);

// Admin routes (before /:id)
router.get('/admin/all', protect, authorize('admin'), adminHostelsQueryValidator, validate, adminGetAllHostels);
router.put(
  '/admin/:id/status',
  protect,
  authorize('admin'),
  validateObjectId('id'),
  updateHostelStatusValidator,
  validate,
  updateHostelStatus
);

// Parameterized & owner/admin routes
router.get('/:id', validateObjectId('id'), getHostel);
router.post('/', protect, requireApprovedOwner, createHostelValidator, validate, createHostel);
router.put('/:id', protect, requireApprovedOwner, validateObjectId('id'), updateHostelValidator, validate, updateHostel);
router.delete('/:id', protect, requireApprovedOwner, validateObjectId('id'), deleteHostel);

export default router;
