import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';

const { default: connectDB, closeDB } = await import('../config/db.js');
const { seedDatabase } = await import('../services/seedService.js');
const { default: app } = await import('../app.js');
const { default: Hostel } = await import('../models/Hostel.js');
const { default: User } = await import('../models/User.js');

describe('Phase 3 — Advanced Hostel Discovery & Geospatial Search', () => {
  beforeAll(async () => {
    await connectDB();
  });

  afterAll(async () => {
    await closeDB();
  });

  beforeEach(async () => {
    await seedDatabase({ clearExisting: true });
  });

  it('searches by name, city, and locality while keeping regex input safe', async () => {
    const byName = await request(app).get('/api/hostels').query({ search: 'Sunrise' });
    expect(byName.status).toBe(200);
    expect(byName.body.hostels.some((h) => h.name === 'Sunrise Student Living')).toBe(true);

    const byLocality = await request(app).get('/api/hostels').query({ locality: 'Koregaon Park' });
    expect(byLocality.status).toBe(200);
    expect(byLocality.body.total).toBe(1);
    expect(byLocality.body.hostels[0].name).toBe('Urban Nest Hostel');

    const byCollege = await request(app).get('/api/hostels').query({ search: 'COEP' });
    expect(byCollege.status).toBe(200);
    expect(byCollege.body.total).toBeGreaterThanOrEqual(2);

    const regexSpecial = await request(app).get('/api/hostels').query({ search: '([a+]+)+' });
    expect(regexSpecial.status).toBe(200);
    expect(regexSpecial.body.total).toBe(0);
  });

  it('filters by price range, type, roomType, amenities, rating, and availability', async () => {
    const owner = await User.findOne({ role: 'owner' });

    // Create a hostel whose rooms are completely full (available: 0) plus one pending hostel
    await Hostel.create({
      name: 'Full Occupancy Hostel',
      description: 'Every room type is sold out right now for testing availability filter.',
      type: 'boys',
      owner: owner._id,
      status: 'active',
      address: {
        street: '10 JM Road',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411004',
        coordinates: { lat: 18.523, lng: 73.847 },
      },
      amenities: ['wifi', 'food'],
      roomTypes: [{ type: 'single', price: 7000, capacity: 1, available: 0 }],
      totalBeds: 10,
      occupiedBeds: 10,
      rating: 4.9,
      reviewCount: 5,
    });

    const filtered = await request(app).get('/api/hostels').query({
      type: 'boys',
      minPrice: 3000,
      maxPrice: 7500,
      amenities: 'wifi,food',
      available: 'true',
      roomType: 'double',
    });

    expect(filtered.status).toBe(200);
    const names = filtered.body.hostels.map((h) => h.name);
    expect(names).toContain('Urban Nest Hostel');
    expect(names).toContain('Green Valley Hostel');
    expect(names).not.toContain('Full Occupancy Hostel');

    // Rating filter
    const rated = await request(app).get('/api/hostels').query({ rating: 5 });
    expect(rated.status).toBe(200);
    expect(rated.body.hostels.every((h) => h.rating >= 5)).toBe(true);
  });

  it('supports price, popularity, rating, newest sorting and pagination', async () => {
    await Hostel.updateOne({ name: 'Urban Nest Hostel' }, { $set: { reviewCount: 25, rating: 4.2 } });
    await Hostel.updateOne({ name: 'Skyline Premium PG' }, { $set: { reviewCount: 3, rating: 4.9 } });

    const priceAsc = await request(app).get('/api/hostels').query({ sort: 'price_asc', limit: 3, page: 1 });
    expect(priceAsc.status).toBe(200);
    expect(priceAsc.body.hostels.length).toBe(3);
    expect(priceAsc.body.currentPage).toBe(1);
    expect(priceAsc.body.totalPages).toBeGreaterThanOrEqual(2);
    const ascPrices = priceAsc.body.hostels.map((h) => h.startingPrice);
    expect(ascPrices[0]).toBeLessThanOrEqual(ascPrices[1]);
    expect(ascPrices[1]).toBeLessThanOrEqual(ascPrices[2]);

    const priceDesc = await request(app).get('/api/hostels').query({ sort: 'price_desc', limit: 3 });
    expect(priceDesc.status).toBe(200);
    const descPrices = priceDesc.body.hostels.map((h) => h.startingPrice);
    expect(descPrices[0]).toBeGreaterThanOrEqual(descPrices[1]);

    const popular = await request(app).get('/api/hostels').query({ sort: 'popularity', limit: 2 });
    expect(popular.status).toBe(200);
    expect(popular.body.hostels[0].name).toBe('Urban Nest Hostel');

    const newest = await request(app).get('/api/hostels').query({ sort: 'newest', limit: 2 });
    expect(newest.status).toBe(200);
    expect(newest.body.hostels).toHaveLength(2);
  });

  it('discovers nearby hostels using MongoDB 2dsphere GeoJSON index and distance ordering', async () => {
    // Coordinates right near Metro Hub Living (FC Road, Pune: 18.5281, 73.8418)
    const nearbyRes = await request(app).get('/api/hostels/nearby').query({
      lat: 18.5281,
      lng: 73.8418,
      radiusKm: 5,
    });

    expect(nearbyRes.status).toBe(200);
    expect(nearbyRes.body.total).toBeGreaterThanOrEqual(2);
    expect(nearbyRes.body.hostels[0].name).toBe('Metro Hub Living');
    expect(nearbyRes.body.hostels[0].distanceKm).toBe(0);

    // Distances should be sorted ascending and all within 5 km
    for (let i = 0; i < nearbyRes.body.hostels.length; i += 1) {
      expect(nearbyRes.body.hostels[i].distanceKm).toBeLessThanOrEqual(5);
      if (i > 0) {
        expect(nearbyRes.body.hostels[i].distanceKm).toBeGreaterThanOrEqual(
          nearbyRes.body.hostels[i - 1].distanceKm
        );
      }
    }

    // Combined geospatial + type filter on main /api/hostels endpoint
    const geoGirls = await request(app).get('/api/hostels').query({
      lat: 18.558,
      lng: 73.8073,
      radiusKm: 4,
      type: 'girls',
      sort: 'distance',
    });
    expect(geoGirls.status).toBe(200);
    expect(geoGirls.body.hostels.some((h) => h.name === 'Royal Residency Girls')).toBe(true);
    expect(geoGirls.body.hostels.every((h) => h.type === 'girls')).toBe(true);
  });

  it('validates invalid discovery, sorting, price range, amenity, and geospatial inputs', async () => {
    const badPriceRange = await request(app)
      .get('/api/hostels')
      .query({ minPrice: 12000, maxPrice: 5000 });
    expect(badPriceRange.status).toBe(400);

    const badAmenity = await request(app).get('/api/hostels').query({ amenities: 'wifi,helicopter_pad' });
    expect(badAmenity.status).toBe(400);

    const badSort = await request(app).get('/api/hostels').query({ sort: 'dropDatabase' });
    expect(badSort.status).toBe(400);

    const distanceWithoutCoords = await request(app).get('/api/hostels').query({ sort: 'distance' });
    expect(distanceWithoutCoords.status).toBe(400);

    const partialGeo = await request(app).get('/api/hostels').query({ lat: 18.52 });
    expect(partialGeo.status).toBe(400);

    const invalidNearby = await request(app).get('/api/hostels/nearby').query({ lat: 120, lng: 73.8 });
    expect(invalidNearby.status).toBe(400);

    const badLimit = await request(app).get('/api/hostels').query({ limit: 500 });
    expect(badLimit.status).toBe(400);
  });
});

