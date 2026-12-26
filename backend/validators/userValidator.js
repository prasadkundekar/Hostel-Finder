import { body, query } from 'express-validator';

export const updateProfileValidator = [
  body('name').optional().trim().isLength({ min: 2, max: 50 }).withMessage('Name must be between 2 and 50 characters'),
  body('phone').optional({ values: 'falsy' }).trim().isLength({ min: 7, max: 20 }).withMessage('Phone must be 7-20 characters'),
  body('avatar').optional({ values: 'falsy' }).trim().isLength({ max: 500 }).withMessage('Avatar URL too long'),
];

export const applyOwnerValidator = [
  body('businessName').trim().isLength({ min: 2, max: 100 }).withMessage('Business/property name must be 2-100 characters'),
  body('phone').optional({ values: 'falsy' }).trim().isLength({ min: 7, max: 20 }).withMessage('Phone must be 7-20 characters'),
  body('notes').optional({ values: 'falsy' }).trim().isLength({ max: 500 }).withMessage('Notes cannot exceed 500 characters'),
];

export const reviewOwnerApplicationValidator = [
  body('status').isIn(['approved', 'rejected']).withMessage('Status must be approved or rejected'),
  body('rejectionReason').optional({ values: 'falsy' }).trim().isLength({ max: 300 }).withMessage('Rejection reason cannot exceed 300 characters'),
];

export const adminUsersQueryValidator = [
  query('page').optional().isInt({ min: 1, max: 1000 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('role').optional({ values: 'falsy' }).isIn(['student', 'owner', 'admin']).withMessage('Invalid role filter'),
  query('ownerStatus').optional({ values: 'falsy' }).isIn(['none', 'pending', 'approved', 'rejected']).withMessage('Invalid ownerStatus filter'),
  query('search').optional({ values: 'falsy' }).trim().isLength({ max: 100 }).withMessage('Search query cannot exceed 100 characters'),
];

export const saveSearchValidator = [
  body('name')
    .trim()
    .isLength({ min: 2, max: 80 })
    .withMessage('Saved search name must be between 2 and 80 characters'),
  body('filters').isObject().withMessage('filters object is required'),
  body('filters.search').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
  body('filters.city').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
  body('filters.locality').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
  body('filters.type').optional({ values: 'falsy' }).isIn(['boys', 'girls', 'coed']),
  body('filters.roomType').optional({ values: 'falsy' }).isIn(['single', 'double', 'triple', 'dormitory']),
  body('filters.minPrice').optional({ values: 'falsy' }).isFloat({ min: 0, max: 1000000 }).toFloat(),
  body('filters.maxPrice').optional({ values: 'falsy' }).isFloat({ min: 0, max: 1000000 }).toFloat(),
  body('filters.rating').optional({ values: 'falsy' }).isFloat({ min: 0, max: 5 }).toFloat(),
  body('filters.available').optional().isBoolean().toBoolean(),
  body('filters.amenities').optional().isArray({ max: 20 }),
  body('filters.lat').optional({ values: 'falsy' }).isFloat({ min: -90, max: 90 }).toFloat(),
  body('filters.lng').optional({ values: 'falsy' }).isFloat({ min: -180, max: 180 }).toFloat(),
  body('filters.radiusKm').optional({ values: 'falsy' }).isFloat({ min: 0.5, max: 200 }).toFloat(),
];

