import Hostel from '../models/Hostel.js';
import Favorite from '../models/Favorite.js';
import SavedSearch from '../models/SavedSearch.js';
import User from '../models/User.js';
import ApiError from '../utils/apiError.js';
import { escapeRegex } from '../utils/regex.js';
import { recordAdminAudit } from '../utils/adminAudit.js';
import { getCache, setCache, invalidateCache } from '../utils/cache.js';
import { deleteStoredImage } from './storageService.js';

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
  const cached = getCache('hostels:featured');
  if (cached) return cached;

  const hostels = await Hostel.find({ isFeatured: true, status: 'active' })
    .populate('owner', 'name avatar')
    .sort('-rating')
    .limit(8)
    .lean({ virtuals: true });

  setCache('hostels:featured', hostels, 60000);
  return hostels;
};

export const getTrendingHostels = async () => {
  const cached = getCache('hostels:trending');
  if (cached) return cached;

  const hostels = await Hostel.find({ status: 'active' })
    .populate('owner', 'name avatar')
    .sort('-reviewCount -rating')
    .limit(8)
    .lean({ virtuals: true });

  setCache('hostels:trending', hostels, 60000);
  return hostels;
};

export const getRecommendedHostels = async (user = null, queryParams = {}) => {
  const limit = Math.min(Number(queryParams.limit) || 6, 20);
  let budget = queryParams.budget ? Number(queryParams.budget) : null;
  let preferredCity = queryParams.city ? String(queryParams.city).trim() : '';
  let preferredLocality = queryParams.locality ? String(queryParams.locality).trim() : '';
  let preferredType = queryParams.type || '';
  let preferredAmenities = queryParams.amenities
    ? String(queryParams.amenities)
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
    : [];

  // Infer missing preferences from logged-in student's saved searches, favorites, and recently viewed
  if (user?._id) {
    const [latestSaved, favorites, userDoc] = await Promise.all([
      SavedSearch.findOne({ user: user._id }).sort('-createdAt').lean(),
      Favorite.find({ user: user._id }).populate('hostel', 'address.city type amenities roomTypes').lean(),
      User.findById(user._id)
        .populate('recentlyViewed.hostel', 'address.city type amenities roomTypes')
        .select('recentlyViewed')
        .lean(),
    ]);

    if (latestSaved?.filters) {
      if (!budget && latestSaved.filters.maxPrice) budget = Number(latestSaved.filters.maxPrice);
      if (!preferredCity && latestSaved.filters.city) preferredCity = latestSaved.filters.city;
      if (!preferredLocality && latestSaved.filters.locality) {
        preferredLocality = latestSaved.filters.locality;
      }
      if (!preferredType && latestSaved.filters.type) preferredType = latestSaved.filters.type;
      if (preferredAmenities.length === 0 && latestSaved.filters.amenities?.length) {
        preferredAmenities = latestSaved.filters.amenities;
      }
    }

    const signalHostels = [
      ...(favorites || []).map((f) => f.hostel).filter(Boolean),
      ...(userDoc?.recentlyViewed || []).map((r) => r.hostel).filter(Boolean),
    ];

    if (signalHostels.length > 0) {
      if (!preferredCity && signalHostels[0]?.address?.city) {
        preferredCity = signalHostels[0].address.city;
      }
      if (!preferredType && signalHostels[0]?.type) {
        preferredType = signalHostels[0].type;
      }
      if (preferredAmenities.length === 0) {
        const freq = {};
        for (const h of signalHostels) {
          for (const a of h.amenities || []) {
            freq[a] = (freq[a] || 0) + 1;
          }
        }
        preferredAmenities = Object.entries(freq)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([key]) => key);
      }
      if (!budget) {
        const minPrices = signalHostels
          .map((h) =>
            h.roomTypes?.length ? Math.min(...h.roomTypes.map((r) => Number(r.price) || 0)) : 0
          )
          .filter((p) => p > 0);
        if (minPrices.length > 0) {
          budget = Math.round(minPrices.reduce((s, p) => s + p, 0) / minPrices.length);
        }
      }
    }
  }

  const candidates = await Hostel.find({ status: 'active' })
    .populate('owner', 'name avatar')
    .lean({ virtuals: true });

  const scored = candidates.map((hostel) => {
    const reasons = [];
    let score = 0;

    const minRoomPrice =
      hostel.roomTypes?.length > 0
        ? Math.min(...hostel.roomTypes.map((r) => Number(r.price) || 0))
        : Number(hostel.startingPrice) || 0;
    const openRooms = (hostel.roomTypes || []).reduce(
      (sum, r) => sum + (Number(r.available) || 0),
      0
    );

    // 1. Budget rule (25 pts)
    if (budget && budget > 0) {
      if (minRoomPrice <= budget) {
        score += 25;
        reasons.push(`Within ₹${budget.toLocaleString()} budget (from ₹${minRoomPrice.toLocaleString()}/mo)`);
      } else if (minRoomPrice <= budget * 1.15) {
        score += 12;
        reasons.push(`Close to ₹${budget.toLocaleString()} budget`);
      }
    } else {
      score += 12;
    }

    // 2. Location rule (25 pts)
    const cityNorm = (hostel.address?.city || '').toLowerCase();
    const streetNorm = (hostel.address?.street || '').toLowerCase();
    const collegesNorm = (hostel.nearbyColleges || []).map((c) => (c.name || '').toLowerCase()).join(' ');

    if (preferredCity || preferredLocality) {
      const cityMatched = preferredCity && cityNorm.includes(preferredCity.toLowerCase());
      const localityMatched =
        preferredLocality &&
        (streetNorm.includes(preferredLocality.toLowerCase()) ||
          collegesNorm.includes(preferredLocality.toLowerCase()));

      if (cityMatched && localityMatched) {
        score += 25;
        reasons.push(`Matches ${preferredLocality}, ${hostel.address?.city}`);
      } else if (cityMatched || localityMatched) {
        score += 20;
        reasons.push(`Located in ${hostel.address?.city}`);
      }
    } else {
      score += 12;
    }

    // 3. Amenities rule (20 pts)
    if (preferredAmenities.length > 0) {
      const matched = preferredAmenities.filter((a) => (hostel.amenities || []).includes(a));
      const ratio = matched.length / preferredAmenities.length;
      score += Math.round(ratio * 20);
      if (matched.length > 0) {
        reasons.push(`Includes ${matched.slice(0, 3).join(', ')}`);
      }
    } else {
      score += 10;
    }

    // 4. Rating & verification rule (15 pts)
    const ratingScore = Math.round(((hostel.rating || 0) / 5) * 12) + (hostel.isVerified ? 3 : 0);
    score += ratingScore;
    if ((hostel.rating || 0) >= 4) {
      reasons.push(`Highly rated (${hostel.rating.toFixed(1)}★)`);
    }

    // 5. Availability rule (15 pts)
    if (openRooms >= 3) {
      score += 15;
      reasons.push(`${openRooms} rooms available now`);
    } else if (openRooms > 0) {
      score += 10;
      reasons.push(`${openRooms} room(s) left`);
    }

    // Type bonus
    if (preferredType && hostel.type === preferredType) {
      score = Math.min(100, score + 3);
      reasons.push(`Matches ${preferredType === 'coed' ? 'Co-ed' : preferredType} preference`);
    }

    return {
      ...hostel,
      recommendationScore: Math.min(100, score),
      matchReasons: reasons.slice(0, 4),
    };
  });

  scored.sort((a, b) => {
    if (b.recommendationScore !== a.recommendationScore) {
      return b.recommendationScore - a.recommendationScore;
    }
    return (b.rating || 0) - (a.rating || 0);
  });

  return {
    preferences: {
      budget,
      city: preferredCity || null,
      locality: preferredLocality || null,
      type: preferredType || null,
      amenities: preferredAmenities,
    },
    recommendations: scored.slice(0, limit),
  };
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

  invalidateCache('hostels:');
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

  invalidateCache('hostels:');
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
  invalidateCache('hostels:');

  // Securely remove uploaded property images on deletion
  if (Array.isArray(hostel.images) && hostel.images.length > 0) {
    await Promise.all(hostel.images.map((url) => deleteStoredImage({ url }).catch(() => false)));
  }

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

  invalidateCache('hostels:');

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

