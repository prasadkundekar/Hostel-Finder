import { body, query } from 'express-validator';

const ALLOWED_ROOM_TYPES = ['single', 'double', 'triple', 'dormitory'];

export const ownerHostelsQueryValidator = [
  query('page').optional().isInt({ min: 1, max: 1000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(['active', 'pending', 'inactive']).withMessage('Invalid status'),
  query('search').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
];

export const ownerBookingsQueryValidator = [
  query('page').optional().isInt({ min: 1, max: 1000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt(),
  query('hostelId').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid hostelId'),
  query('status')
    .optional({ values: 'falsy' })
    .isIn(['pending', 'confirmed', 'cancelled', 'completed'])
    .withMessage('Invalid status'),
];

export const ownerReviewsQueryValidator = [
  query('page').optional().isInt({ min: 1, max: 1000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).toInt(),
  query('hostelId').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid hostelId'),
];

export const updateAvailabilityValidator = [
  body('roomTypes')
    .isArray({ min: 1, max: 10 })
    .withMessage('At least one room type entry is required'),
  body('roomTypes.*.type').isIn(ALLOWED_ROOM_TYPES).withMessage('Invalid room type'),
  body('roomTypes.*.price').isFloat({ min: 0, max: 1000000 }).withMessage('Room price must be >= 0').toFloat(),
  body('roomTypes.*.capacity').isInt({ min: 1, max: 20 }).withMessage('Room capacity must be >= 1').toInt(),
  body('roomTypes.*.available').isInt({ min: 0, max: 1000 }).withMessage('Room availability must be >= 0').toInt(),
  body('totalBeds').optional().isInt({ min: 0, max: 10000 }).toInt(),
];

export const ownerReviewReplyValidator = [
  body('comment')
    .trim()
    .isLength({ min: 2, max: 600 })
    .withMessage('Reply must be between 2 and 600 characters'),
];

export const deleteImageValidator = [
  body('url').trim().notEmpty().withMessage('Image URL is required').isLength({ max: 1000 }),
];

