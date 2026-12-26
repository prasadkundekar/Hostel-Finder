import { body, query } from 'express-validator';

const ALLOWED_SORTS = [
  '-createdAt',
  'createdAt',
  'newest',
  '-rating',
  'rating',
  'rating_desc',
  '-reviewCount',
  'popularity',
  'roomTypes.price',
  '-roomTypes.price',
  'startingPrice',
  '-startingPrice',
  'price_asc',
  'price_desc',
  'distance',
];

const ALLOWED_TYPES = ['boys', 'girls', 'coed'];
const ALLOWED_ROOM_TYPES = ['single', 'double', 'triple', 'dormitory'];
const ALLOWED_AMENITIES = [
  'wifi', 'ac', 'food', 'laundry', 'parking', 'gym', 'library', 'cctv',
  'power_backup', 'water_purifier', 'tv', 'refrigerator', 'hot_water',
  'attached_bathroom', 'study_room', 'medical',
];

const COMMON_DISCOVERY_FILTERS = [
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('page must be between 1 and 1000').toInt(),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('limit must be between 1 and 50').toInt(),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(ALLOWED_SORTS)
    .withMessage('Invalid sort parameter')
    .custom((value, { req }) => {
      if (value === 'distance' && (req.query.lat === undefined || req.query.lng === undefined)) {
        throw new Error('Distance sorting requires both lat and lng parameters');
      }
      return true;
    }),
  query('type').optional({ values: 'falsy' }).isIn(ALLOWED_TYPES).withMessage('Invalid hostel type'),
  query('roomType').optional({ values: 'falsy' }).isIn(ALLOWED_ROOM_TYPES).withMessage('Invalid room type'),
  query('city').optional({ values: 'falsy' }).trim().isLength({ max: 100 }).withMessage('City filter too long'),
  query('locality').optional({ values: 'falsy' }).trim().isLength({ max: 100 }).withMessage('Locality filter too long'),
  query('search').optional({ values: 'falsy' }).trim().isLength({ max: 100 }).withMessage('Search query cannot exceed 100 characters'),
  query('minPrice').optional({ values: 'falsy' }).isFloat({ min: 0, max: 1000000 }).withMessage('Invalid minPrice').toFloat(),
  query('maxPrice')
    .optional({ values: 'falsy' })
    .isFloat({ min: 0, max: 1000000 })
    .withMessage('Invalid maxPrice')
    .toFloat()
    .custom((maxVal, { req }) => {
      const minVal = req.query.minPrice;
      if (minVal !== undefined && minVal !== '' && Number(minVal) > Number(maxVal)) {
        throw new Error('maxPrice must be greater than or equal to minPrice');
      }
      return true;
    }),
  query('rating').optional({ values: 'falsy' }).isFloat({ min: 0, max: 5 }).withMessage('Rating must be between 0 and 5').toFloat(),
  query('available').optional({ values: 'falsy' }).isBoolean().withMessage('available must be true or false').toBoolean(),
  query('amenities')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 300 })
    .withMessage('Amenities filter too long')
    .custom((value) => {
      const list = String(value)
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      const invalid = list.filter((item) => !ALLOWED_AMENITIES.includes(item));
      if (invalid.length > 0) {
        throw new Error(`Invalid amenities: ${invalid.join(', ')}`);
      }
      return true;
    }),
];

export const listHostelsValidator = [
  query('lat')
    .optional({ values: 'falsy' })
    .isFloat({ min: -90, max: 90 })
    .withMessage('lat must be between -90 and 90')
    .toFloat()
    .custom((_, { req }) => {
      if (req.query.lng === undefined || req.query.lng === '') {
        throw new Error('Both lat and lng are required for geospatial filtering');
      }
      return true;
    }),
  query('lng')
    .optional({ values: 'falsy' })
    .isFloat({ min: -180, max: 180 })
    .withMessage('lng must be between -180 and 180')
    .toFloat()
    .custom((_, { req }) => {
      if (req.query.lat === undefined || req.query.lat === '') {
        throw new Error('Both lat and lng are required for geospatial filtering');
      }
      return true;
    }),
  query('radiusKm')
    .optional({ values: 'falsy' })
    .isFloat({ min: 0.5, max: 200 })
    .withMessage('radiusKm must be between 0.5 and 200')
    .toFloat(),
  ...COMMON_DISCOVERY_FILTERS,
];

export const nearbyHostelsValidator = [
  query('lat')
    .notEmpty()
    .withMessage('lat is required')
    .isFloat({ min: -90, max: 90 })
    .withMessage('lat must be between -90 and 90')
    .toFloat(),
  query('lng')
    .notEmpty()
    .withMessage('lng is required')
    .isFloat({ min: -180, max: 180 })
    .withMessage('lng must be between -180 and 180')
    .toFloat(),
  query('radiusKm')
    .optional({ values: 'falsy' })
    .isFloat({ min: 0.5, max: 200 })
    .withMessage('radiusKm must be between 0.5 and 200')
    .toFloat(),
  ...COMMON_DISCOVERY_FILTERS,
];

export const recommendationsValidator = [
  query('budget').optional({ values: 'falsy' }).isFloat({ min: 0, max: 1000000 }).toFloat(),
  query('city').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
  query('locality').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
  query('type').optional({ values: 'falsy' }).isIn(ALLOWED_TYPES),
  query('amenities').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
  query('limit').optional().isInt({ min: 1, max: 20 }).toInt(),
];

export const adminHostelsQueryValidator = [
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('page must be between 1 and 1000').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100').toInt(),
  query('status').optional({ values: 'falsy' }).isIn(['active', 'pending', 'inactive']).withMessage('Invalid status'),
  query('search').optional({ values: 'falsy' }).trim().isLength({ max: 100 }).withMessage('Search query cannot exceed 100 characters'),
];

export const createHostelValidator = [
  body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Hostel name must be 2-100 characters'),
  body('description').trim().isLength({ min: 10, max: 2000 }).withMessage('Description must be 10-2000 characters'),
  body('type').isIn(ALLOWED_TYPES).withMessage('Type must be boys, girls, or coed'),
  body('address.street').trim().notEmpty().withMessage('Street address is required'),
  body('address.city').trim().notEmpty().withMessage('City is required'),
  body('address.state').trim().notEmpty().withMessage('State is required'),
  body('address.pincode').trim().notEmpty().withMessage('Pincode is required'),
  body('address.coordinates.lat').isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required').toFloat(),
  body('address.coordinates.lng').isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required').toFloat(),
  body('roomTypes').isArray({ min: 1, max: 10 }).withMessage('At least one room type is required'),
  body('roomTypes.*.type').isIn(ALLOWED_ROOM_TYPES).withMessage('Invalid room type'),
  body('roomTypes.*.price').isFloat({ min: 0, max: 1000000 }).withMessage('Room price must be >= 0').toFloat(),
  body('roomTypes.*.capacity').isInt({ min: 1, max: 20 }).withMessage('Room capacity must be >= 1').toInt(),
  body('roomTypes.*.available').isInt({ min: 0, max: 1000 }).withMessage('Room availability must be >= 0').toInt(),
  body('amenities').optional().isArray({ max: 20 }),
  body('amenities.*').optional().isIn(ALLOWED_AMENITIES).withMessage('Invalid amenity'),
  body('images').optional().isArray({ max: 15 }),
  body('images.*').optional().isString().trim().isLength({ max: 1000 }),
  body('rules').optional().isArray({ max: 20 }),
  body('rules.*').optional().isString().trim().isLength({ max: 200 }),
  body('totalBeds').optional().isInt({ min: 0, max: 10000 }).toInt(),
  body('contactPhone').optional({ values: 'falsy' }).trim().isLength({ max: 20 }),
  body('contactEmail').optional({ values: 'falsy' }).trim().isEmail().withMessage('Invalid contact email'),
];

export const updateHostelValidator = [
  body('name').optional().trim().isLength({ min: 2, max: 100 }).withMessage('Hostel name must be 2-100 characters'),
  body('description').optional().trim().isLength({ min: 10, max: 2000 }).withMessage('Description must be 10-2000 characters'),
  body('type').optional().isIn(ALLOWED_TYPES).withMessage('Type must be boys, girls, or coed'),
  body('address.street').optional().trim().notEmpty(),
  body('address.city').optional().trim().notEmpty(),
  body('address.state').optional().trim().notEmpty(),
  body('address.pincode').optional().trim().notEmpty(),
  body('address.coordinates.lat').optional().isFloat({ min: -90, max: 90 }).toFloat(),
  body('address.coordinates.lng').optional().isFloat({ min: -180, max: 180 }).toFloat(),
  body('roomTypes').optional().isArray({ min: 1, max: 10 }),
  body('roomTypes.*.type').optional().isIn(ALLOWED_ROOM_TYPES),
  body('roomTypes.*.price').optional().isFloat({ min: 0, max: 1000000 }).toFloat(),
  body('roomTypes.*.capacity').optional().isInt({ min: 1, max: 20 }).toInt(),
  body('roomTypes.*.available').optional().isInt({ min: 0, max: 1000 }).toInt(),
  body('amenities').optional().isArray({ max: 20 }),
  body('amenities.*').optional().isIn(ALLOWED_AMENITIES),
  body('images').optional().isArray({ max: 15 }),
  body('rules').optional().isArray({ max: 20 }),
  body('totalBeds').optional().isInt({ min: 0, max: 10000 }).toInt(),
  body('contactPhone').optional({ values: 'falsy' }).trim().isLength({ max: 20 }),
  body('contactEmail').optional({ values: 'falsy' }).trim().isEmail(),
];

export const updateHostelStatusValidator = [
  body('status').isIn(['active', 'pending', 'inactive']).withMessage('Status must be active, pending, or inactive'),
  body('isVerified').optional().isBoolean().toBoolean(),
  body('isFeatured').optional().isBoolean().toBoolean(),
];

