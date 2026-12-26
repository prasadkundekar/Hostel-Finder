import express from 'express';
import {
  getAnalytics,
  getActivity,
  getAuditLogs,
  updateUserStatus,
  moderateHostel,
  getReviews,
  deleteReview,
} from '../controllers/adminController.js';
import protect from '../middleware/auth.js';
import { authorize } from '../middleware/authorize.js';
import validate, { validateObjectId } from '../middleware/validate.js';
import {
  adminUserStatusValidator,
  adminHostelModerationValidator,
  adminReviewsQueryValidator,
  adminDeleteReviewValidator,
  adminAuditLogsQueryValidator,
} from '../validators/adminValidator.js';

const router = express.Router();

router.use(protect, authorize('admin'));

router.get('/analytics', getAnalytics);
router.get('/activity', getActivity);
router.get('/audit-logs', adminAuditLogsQueryValidator, validate, getAuditLogs);
router.patch(
  '/users/:id/status',
  validateObjectId('id'),
  adminUserStatusValidator,
  validate,
  updateUserStatus
);
router.patch(
  '/hostels/:id/moderate',
  validateObjectId('id'),
  adminHostelModerationValidator,
  validate,
  moderateHostel
);
router.get('/reviews', adminReviewsQueryValidator, validate, getReviews);
router.delete(
  '/reviews/:id',
  validateObjectId('id'),
  adminDeleteReviewValidator,
  validate,
  deleteReview
);

export default router;

