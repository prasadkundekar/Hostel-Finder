import { body, query } from 'express-validator';

export const adminUserStatusValidator = [
  body('isActive').isBoolean().withMessage('isActive must be a boolean').toBoolean(),
  body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
];

export const adminHostelModerationValidator = [
  body('status').optional().isIn(['active', 'pending', 'inactive']).withMessage('Invalid status'),
  body('isVerified').optional().isBoolean().toBoolean(),
  body('isFeatured').optional().isBoolean().toBoolean(),
  body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
];

export const adminReviewsQueryValidator = [
  query('page').optional().isInt({ min: 1, max: 1000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('rating').optional({ values: 'falsy' }).isInt({ min: 1, max: 5 }).toInt(),
  query('search').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
];

export const adminDeleteReviewValidator = [
  body('reason').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
];

export const adminAuditLogsQueryValidator = [
  query('page').optional().isInt({ min: 1, max: 1000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('action').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
  query('targetType')
    .optional({ values: 'falsy' })
    .isIn(['user', 'hostel', 'review', 'booking'])
    .withMessage('Invalid targetType'),
];

