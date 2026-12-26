import Hostel from '../models/Hostel.js';
import ApiError from '../utils/apiError.js';
import { escapeRegex } from '../utils/regex.js';
import { recordAdminAudit } from '../utils/adminAudit.js';

const PERMITTED_HOSTEL_FIELDS = [
  'name',
  'description',
  'type',
  'address',
  'images',
  'amenities',
  'roomTypes',
  'rules',
  'nearbyColleges',
  'totalBeds',
  'contactPhone',
  'contactEmail',
];

const pickHostelPayload = (body) => {
  const payload = {};
  for (const field of PERMITTED_HOSTEL_FIELDS) {
    if (body[field] !== undefined) {
      payload[field] = body[field];
    }
  }
  return payload;
};

const SORT_MAP = {
  '-createdAt': { createdAt: -1, _id: 1 },
  newest: { createdAt: -1, _id: 1 },
  createdAt: { createdAt: 1, _id: 1 },
  '-rating': { rating: -1, reviewCount: -1, _id: 1 },
  rating_desc: { rating: -1, reviewCount: -1, _id: 1 },
  rating: { rating: 1, _id: 1 },
  '-reviewCount': { reviewCount: -1, rating: -1, _id: 1 },
  popularity: { reviewCount: -1, rating: -1, _id: 1 },
  'roomTypes.price': { startingPrice: 1, rating: -1, _id: 1 },
  startingPrice: { startingPrice: 1, rating: -1, _id: 1 },
  price_asc: { startingPrice: 1, rating: -1, _id: 1 },
  '-roomTypes.price': { startingPrice: -1, rating: -1, _id: 1 },
  '-startingPrice': { startingPrice: -1, rating: -1, _id: 1 },
  price_desc: { startingPrice: -1, rating: -1, _id: 1 },
  distance: { distanceMeters: 1, rating: -1, _id: 1 },
};

const syncMissingDiscoveryFields = async () => {
  const needsSync = await Hostel.exists({
    $or: [
      { location: { $exists: false }, 'address.coordinates.lat': { $type: 'number' } },
      { startingPrice: { $exists: false } },
    ],
  });
  if (!needsSync) return;

  const docs = await Hostel.find({
    $or: [
      { location: { $exists: false }, 'address.coordinates.lat': { $type: 'number' } },
      { startingPrice: { $exists: false } },
    ],
  });

  await Promise.all(docs.map((doc) => doc.save()));
};

const buildDiscoveryQuery = (queryParams) => {
  const {
    type,
    city,
    locality,
    minPrice,
    maxPrice,
    amenities,
    rating,
    search,
    available,
    roomType,
  } = queryParams;

  const query = { status: 'active' };
  const andConditions = [];

  if (type) query.type = type;
  if (city) query['address.city'] = new RegExp(escapeRegex(city), 'i');
  if (rating !== undefined && rating !== '') query.rating = { $gte: Number(rating) };

  if (locality) {
    const localityRegex = new RegExp(escapeRegex(locality), 'i');
    andConditions.push({
      $or: [
        { 'address.street': localityRegex },
        { 'address.city': localityRegex },
        { 'address.pincode': localityRegex },
        { 'nearbyColleges.name': localityRegex },
      ],
    });
  }

  if (amenities) {
    const amenityList = String(amenities)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);
    if (amenityList.length > 0) {
      query.amenities = { $all: amenityList };
    }
  }

  const roomElemMatch = {};
  if (roomType) {
    roomElemMatch.type = roomType;
  }
  if (available === true || available === 'true') {
    roomElemMatch.available = { $gt: 0 };
  }
  if (minPrice !== undefined && minPrice !== '') {
    roomElemMatch.price = { ...roomElemMatch.price, $gte: Number(minPrice) };
  }
  if (maxPrice !== undefined && maxPrice !== '') {
    roomElemMatch.price = { ...roomElemMatch.price, $lte: Number(maxPrice) };
  }

  if (Object.keys(roomElemMatch).length > 0) {
    andConditions.push({ roomTypes: { $elemMatch: roomElemMatch } });
  }

  if (search) {
    const safeRegex = new RegExp(escapeRegex(search), 'i');
    andConditions.push({
      $or: [
        { name: safeRegex },
        { description: safeRegex },
        { 'address.city': safeRegex },
        { 'address.street': safeRegex },
        { 'address.state': safeRegex },
        { 'address.pincode': safeRegex },
        { 'nearbyColleges.name': safeRegex },
      ],
    });
  }

  if (andConditions.length > 0) {
    query.$and = andConditions;
  }

  return query;
};

const runGeoDiscovery = async ({
  lat,
  lng,
  radiusKm = 10,
  page = 1,
  limit = 12,
  sortKey = 'distance',
  filterQuery,
}) => {
  await Hostel.init();
  await syncMissingDiscoveryFields();

  const skip = (page - 1) * limit;
  const sortSpec = SORT_MAP[sortKey] || SORT_MAP.distance;

  const [aggregated] = await Hostel.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [Number(lng), Number(lat)] },
        distanceField: 'distanceMeters',
        maxDistance: Number(radiusKm) * 1000,
        spherical: true,
        query: filterQuery,
      },
    },
    {
      $facet: {
        metadata: [{ $count: 'total' }],
        data: [
          ...(sortKey !== 'distance' ? [{ $sort: sortSpec }] : []),
          { $skip: skip },
          { $limit: limit },
        ],
      },
    },
  ]);

  const total = aggregated?.metadata?.[0]?.total || 0;
  const rawDocs = aggregated?.data || [];

  await Hostel.populate(rawDocs, { path: 'owner', select: 'name avatar' });

  const hostels = rawDocs.map((doc) => {
    const hydrated = new Hostel(doc).toJSON();
    return {
      ...hydrated,
      owner: doc.owner,
      distanceKm: Math.round((doc.distanceMeters / 1000) * 100) / 100,
    };
  });

  return {
    count: hostels.length,
    total,
    totalPages: Math.ceil(total / limit),
    currentPage: page,
    center: { lat: Number(lat), lng: Number(lng), radiusKm: Number(radiusKm) },
    hostels,
  };
};

export const listHostels = async (queryParams) => {
  const page = Number(queryParams.page) || 1;
  const limit = Math.min(Number(queryParams.limit) || 12, 50);
  const sortKey = queryParams.sort || '-createdAt';
  const hasCoordinates =
    queryParams.lat !== undefined &&
    queryParams.lat !== '' &&
    queryParams.lng !== undefined &&
    queryParams.lng !== '';

  await syncMissingDiscoveryFields();
  const query = buildDiscoveryQuery(queryParams);

  if (hasCoordinates) {
    return runGeoDiscovery({
      lat: queryParams.lat,
      lng: queryParams.lng,
      radiusKm: Number(queryParams.radiusKm) || 15,
      page,
      limit,
      sortKey: queryParams.sort ? sortKey : 'distance',
      filterQuery: query,
    });
  }

  const sortSpec = SORT_MAP[sortKey] || SORT_MAP['-createdAt'];
  const skip = (page - 1) * limit;

  const [total, hostels] = await Promise.all([
    Hostel.countDocuments(query),
    Hostel.find(query)
      .populate('owner', 'name avatar')
      .sort(sortSpec)
      .skip(skip)
      .limit(limit),
  ]);

  return {
    count: hostels.length,
    total,
    totalPages: Math.ceil(total / limit),
    currentPage: page,
    hostels,
  };
};

export const getNearbyHostels = async (queryParams) => {
  const page = Number(queryParams.page) || 1;
  const limit = Math.min(Number(queryParams.limit) || 12, 50);
  const radiusKm = Number(queryParams.radiusKm) || 10;
  const sortKey = queryParams.sort || 'distance';
  const query = buildDiscoveryQuery(queryParams);

  return runGeoDiscovery({
    lat: queryParams.lat,
    lng: queryParams.lng,
    radiusKm,
    page,
    limit,
    sortKey,
    filterQuery: query,
  });
};

export const getFeaturedHostels = async () => {
  return Hostel.find({ isFeatured: true, status: 'active' })
    .populate('owner', 'name avatar')
    .sort('-rating')
    .limit(8);
};

export const getTrendingHostels = async () => {
  return Hostel.find({ status: 'active' })
    .populate('owner', 'name avatar')
    .sort('-reviewCount -rating')
    .limit(8);
};

export const getHostelById = async (id) => {
  const hostel = await Hostel.findById(id).populate('owner', 'name avatar email phone');
  if (!hostel) {
    throw new ApiError(404, 'Hostel not found');
  }
  return hostel;
};

export const createHostel = async (user, body) => {
  const sanitized = pickHostelPayload(body);

  const hostel = await Hostel.create({
    ...sanitized,
    owner: user._id,
    status: user.role === 'admin' ? 'active' : 'pending',
    isVerified: false,
    isFeatured: false,
    rating: 0,
    reviewCount: 0,
    occupiedBeds: 0,
  });

  return hostel;
};

export const updateHostel = async (user, id, body) => {
  const hostel = await Hostel.findById(id);
  if (!hostel) {
    throw new ApiError(404, 'Hostel not found');
  }

  const isOwner = hostel.owner.toString() === user._id.toString();
  const isAdmin = user.role === 'admin';
  if (!isOwner && !isAdmin) {
    throw new ApiError(403, 'Not authorized to update this hostel');
  }

  const sanitized = pickHostelPayload(body);
  hostel.set(sanitized);
  await hostel.save();

  return hostel;
};

export const deleteHostel = async (user, id) => {
  const hostel = await Hostel.findById(id);
  if (!hostel) {
    throw new ApiError(404, 'Hostel not found');
  }

  const isOwner = hostel.owner.toString() === user._id.toString();
  const isAdmin = user.role === 'admin';
  if (!isOwner && !isAdmin) {
    throw new ApiError(403, 'Not authorized to delete this hostel');
  }

  await Hostel.findByIdAndDelete(id);

  if (isAdmin) {
    await recordAdminAudit({
      adminId: user._id,
      action: 'hostel_deleted',
      targetType: 'hostel',
      targetId: hostel._id,
      summary: `Deleted hostel "${hostel.name}" (${hostel.address?.city || ''})`,
      metadata: { name: hostel.name },
    });
  }
};

export const adminListHostels = async (queryParams) => {
  const page = Number(queryParams.page) || 1;
  const limit = Math.min(Number(queryParams.limit) || 20, 100);
  const { status, search } = queryParams;

  const query = {};
  if (status) query.status = status;
  if (search) {
    const safeRegex = new RegExp(escapeRegex(search), 'i');
    query.$or = [{ name: safeRegex }, { 'address.city': safeRegex }];
  }

  const skip = (page - 1) * limit;
  const [total, hostels] = await Promise.all([
    Hostel.countDocuments(query),
    Hostel.find(query)
      .populate('owner', 'name email')
      .sort('-createdAt')
      .skip(skip)
      .limit(limit),
  ]);

  return {
    count: hostels.length,
    total,
    totalPages: Math.ceil(total / limit),
    currentPage: page,
    hostels,
  };
};

export const adminUpdateHostelStatus = async (id, { status, isVerified, isFeatured }, adminId = null) => {
  const update = { status };
  if (typeof isVerified === 'boolean') update.isVerified = isVerified;
  if (typeof isFeatured === 'boolean') update.isFeatured = isFeatured;

  const hostel = await Hostel.findByIdAndUpdate(id, update, {
    new: true,
    runValidators: true,
  });

  if (!hostel) {
    throw new ApiError(404, 'Hostel not found');
  }

  if (adminId) {
    await recordAdminAudit({
      adminId,
      action: 'hostel_status_updated',
      targetType: 'hostel',
      targetId: hostel._id,
      summary: `Updated "${hostel.name}" status to ${hostel.status}`,
      metadata: { status: hostel.status, isVerified: hostel.isVerified, isFeatured: hostel.isFeatured },
    });
  }

  return hostel;
};

