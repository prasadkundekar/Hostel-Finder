import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';

const { default: connectDB, closeDB } = await import('../config/db.js');
const { seedDatabase } = await import('../services/seedService.js');
const { default: app } = await import('../app.js');
const { default: Hostel } = await import('../models/Hostel.js');
const { default: Review } = await import('../models/Review.js');
const { HOSTEL_UPLOAD_DIR } = await import('../middleware/upload.js');

const login = async (email, password = 'test123') => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { token: res.body.accessToken, user: res.body.user };
};

describe('Phase 6 — Owner Dashboard, Inventory, Analytics, Uploads & Strict Ownership', () => {
  const uploadedFilesToClean = [];

  beforeAll(async () => {
    await connectDB();
  });

  afterAll(async () => {
    for (const filename of uploadedFilesToClean) {
      const fullPath = path.join(HOSTEL_UPLOAD_DIR, filename);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
    await closeDB();
  });

  beforeEach(async () => {
    await seedDatabase({ clearExisting: true });
  });

  it('blocks students and unapproved owners from /api/owner endpoints and lets approved owners create, update availability, and upload images', async () => {
    const { token: studentToken } = await login('rahul@test.com');
    const studentTry = await request(app)
      .get('/api/owner/analytics')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentTry.status).toBe(403);

    // Pending owner applicant is blocked until admin approves
    const pendingSignup = await request(app).post('/api/auth/signup').send({
      name: 'Pending Owner',
      email: 'pending-owner@test.com',
      password: 'Password123',
      role: 'owner',
      ownerApplication: { businessName: 'Pending Stay' },
    });
    expect(pendingSignup.status).toBe(201);
    const pendingTry = await request(app)
      .get('/api/owner/hostels')
      .set('Authorization', `Bearer ${pendingSignup.body.accessToken}`);
    expect(pendingTry.status).toBe(403);

    const { token: amitToken } = await login('amit@test.com');
    const { token: vikramToken } = await login('vikram@test.com');

    // Multiple image upload validation + valid image upload
    const badMime = await request(app)
      .post('/api/owner/uploads')
      .set('Authorization', `Bearer ${amitToken}`)
      .attach('images', Buffer.from('not an image'), {
        filename: 'script.txt',
        contentType: 'text/plain',
      });
    expect(badMime.status).toBe(400);

    const validUpload = await request(app)
      .post('/api/owner/uploads')
      .set('Authorization', `Bearer ${amitToken}`)
      .attach('images', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), {
        filename: 'room-1.png',
        contentType: 'image/png',
      })
      .attach('images', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), {
        filename: 'room-2.jpg',
        contentType: 'image/jpeg',
      });
    expect(validUpload.status).toBe(201);
    expect(validUpload.body.images).toHaveLength(2);
    for (const url of validUpload.body.images) {
      expect(url.startsWith('/uploads/hostels/')).toBe(true);
      uploadedFilesToClean.push(path.basename(url));
    }

    // Create new property (starts as pending) + listed in owner's properties
    const createdRes = await request(app)
      .post('/api/hostels')
      .set('Authorization', `Bearer ${amitToken}`)
      .send({
        name: 'Amit Test Residence',
        description: 'Modern student accommodation right near FC Road campus.',
        type: 'coed',
        address: {
          street: '101 FC Road',
          city: 'Pune',
          state: 'Maharashtra',
          pincode: '411004',
          coordinates: { lat: 18.525, lng: 73.841 },
        },
        images: validUpload.body.images,
        roomTypes: [{ type: 'double', price: 8500, capacity: 2, available: 6 }],
        totalBeds: 12,
      });
    expect(createdRes.status).toBe(201);
    expect(createdRes.body.hostel.status).toBe('pending');
    const amitPropertyId = createdRes.body.hostel._id;

    // Update room availability by owner works
    const availRes = await request(app)
      .patch(`/api/owner/hostels/${amitPropertyId}/availability`)
      .set('Authorization', `Bearer ${amitToken}`)
      .send({
        roomTypes: [
          { type: 'single', price: 11500, capacity: 1, available: 4 },
          { type: 'double', price: 8500, capacity: 2, available: 8 },
        ],
        totalBeds: 20,
      });
    expect(availRes.status).toBe(200);
    expect(availRes.body.hostel.startingPrice).toBe(8500);
    expect(availRes.body.hostel.totalBeds).toBe(20);

    // Another owner (Vikram) CANNOT update Amit's availability
    const crossOwnerAvail = await request(app)
      .patch(`/api/owner/hostels/${amitPropertyId}/availability`)
      .set('Authorization', `Bearer ${vikramToken}`)
      .send({
        roomTypes: [{ type: 'double', price: 100, capacity: 2, available: 1 }],
      });
    expect(crossOwnerAvail.status).toBe(403);
  });

  it('scopes analytics, bookings, and review replies strictly to owned properties', async () => {
    const { token: amitToken } = await login('amit@test.com');
    const { token: vikramToken } = await login('vikram@test.com');

    const analyticsRes = await request(app)
      .get('/api/owner/analytics')
      .set('Authorization', `Bearer ${amitToken}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.overview.totalProperties).toBe(4);
    expect(analyticsRes.body.overview.totalRevenue).toBe(110000); // Sunrise 40k + Bloom 70k
    expect(analyticsRes.body.propertyPerformance).toHaveLength(4);

    // Amit's bookings only contain properties Amit owns (not Vikram's Urban Nest / Metro Hub)
    const bookingsRes = await request(app)
      .get('/api/owner/bookings')
      .set('Authorization', `Bearer ${amitToken}`);
    expect(bookingsRes.status).toBe(200);
    expect(bookingsRes.body.total).toBe(2);

    const vikramHostel = await Hostel.findOne({ owner: (await login('vikram@test.com')).user._id });
    const crossBookings = await request(app)
      .get('/api/owner/bookings')
      .query({ hostelId: vikramHostel._id.toString() })
      .set('Authorization', `Bearer ${amitToken}`);
    expect(crossBookings.status).toBe(403);

    // Review reply allowed on Amit's hostel, forbidden on Vikram's hostel
    const amitHostel = await Hostel.findOne({ name: 'Sunrise Student Living' });
    const amitReview = await Review.findOne({ hostel: amitHostel._id });
    const vikramReview = await Review.findOne({ hostel: vikramHostel._id });

    const replyRes = await request(app)
      .post(`/api/owner/reviews/${amitReview._id}/reply`)
      .set('Authorization', `Bearer ${amitToken}`)
      .send({ comment: 'Thank you for staying with us! Glad you enjoyed the study room.' });
    expect(replyRes.status).toBe(200);
    expect(replyRes.body.review.ownerReply.comment).toContain('Thank you for staying');

    const crossReply = await request(app)
      .post(`/api/owner/reviews/${vikramReview._id}/reply`)
      .set('Authorization', `Bearer ${amitToken}`)
      .send({ comment: 'Unauthorized reply attempt' });
    expect(crossReply.status).toBe(403);

    // Confirm Vikram sees his own isolated revenue (20k completed at Urban Nest)
    const vikramAnalytics = await request(app)
      .get('/api/owner/analytics')
      .set('Authorization', `Bearer ${vikramToken}`);
    expect(vikramAnalytics.status).toBe(200);
    expect(vikramAnalytics.body.overview.totalRevenue).toBe(20000);
  });
});

