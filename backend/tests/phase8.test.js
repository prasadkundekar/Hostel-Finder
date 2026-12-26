import http from 'http';
import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { io as ioClient } from '../../frontend/node_modules/socket.io-client/build/esm/index.js';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';

const { default: connectDB, closeDB } = await import('../config/db.js');
const { seedDatabase } = await import('../services/seedService.js');
const { default: app } = await import('../app.js');
const { initSocketServer, closeSocketServer } = await import('../utils/socket.js');
const { default: Hostel } = await import('../models/Hostel.js');
const { default: Booking } = await import('../models/Booking.js');
const { default: Notification } = await import('../models/Notification.js');
const { HOSTEL_UPLOAD_DIR } = await import('../middleware/upload.js');

const login = async (email, password = 'test123') => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { token: res.body.accessToken, user: res.body.user };
};

describe('Phase 8 — Socket.IO, Storage Deletion, Saved Searches, Verified Reviews & Recommendations', () => {
  let httpServer;
  let serverPort;

  beforeAll(async () => {
    await connectDB();
    httpServer = http.createServer(app);
    initSocketServer(httpServer);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        serverPort = httpServer.address().port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await closeSocketServer();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await closeDB();
  });

  beforeEach(async () => {
    await seedDatabase({ clearExisting: true });
  });

  it('manages saved searches with ownership checks and tracks/clears recently viewed hostels', async () => {
    const { token: rahulToken } = await login('rahul@test.com');
    const { token: priyaToken } = await login('priya@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });

    const saveRes = await request(app)
      .post('/api/users/saved-searches')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({
        name: 'Pune Budget WiFi',
        filters: {
          city: 'Pune',
          maxPrice: 8500,
          amenities: ['wifi', 'food'],
          available: true,
        },
      });
    expect(saveRes.status).toBe(201);
    const savedId = saveRes.body.savedSearch._id;

    const listRes = await request(app)
      .get('/api/users/saved-searches')
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.savedSearches).toHaveLength(1);

    // Priya cannot delete Rahul's saved search
    const crossDelete = await request(app)
      .delete(`/api/users/saved-searches/${savedId}`)
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(crossDelete.status).toBe(403);

    const ownDelete = await request(app)
      .delete(`/api/users/saved-searches/${savedId}`)
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(ownDelete.status).toBe(200);

    // Recently viewed add -> list -> clear
    const rvAdd = await request(app)
      .post(`/api/users/recently-viewed/${hostel._id}`)
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(rvAdd.status).toBe(200);

    const rvGet = await request(app)
      .get('/api/users/recently-viewed')
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(rvGet.status).toBe(200);
    expect(rvGet.body.recentlyViewed.length).toBeGreaterThanOrEqual(1);

    const rvClear = await request(app)
      .delete('/api/users/recently-viewed')
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(rvClear.status).toBe(200);

    const rvAfter = await request(app)
      .get('/api/users/recently-viewed')
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(rvAfter.body.recentlyViewed).toHaveLength(0);
  });

  it('restricts verified reviews to eligible completed stays only', async () => {
    const { token: priyaToken, user: priyaUser } = await login('priya@test.com');
    const hostel = await Hostel.findOne({ name: 'Metro Hub Living' });

    // Priya has no booking at Metro Hub -> 403
    const noBookingReview = await request(app)
      .post(`/api/reviews/${hostel._id}`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ rating: 5, title: 'Great', comment: 'Should be rejected without stay.' });
    expect(noBookingReview.status).toBe(403);

    // Even with a 'confirmed' (not yet completed) booking -> still 403
    const futureBooking = await Booking.create({
      user: priyaUser._id,
      hostel: hostel._id,
      roomType: 'double',
      checkIn: new Date(Date.now() + 86400000),
      checkOut: new Date(Date.now() + 31 * 86400000),
      guests: 1,
      totalPrice: 10000,
      status: 'confirmed',
      paymentStatus: 'paid',
    });

    const incompleteReview = await request(app)
      .post(`/api/reviews/${hostel._id}`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ rating: 5, title: 'Early', comment: 'Stay is not completed yet.' });
    expect(incompleteReview.status).toBe(403);

    // Mark stay completed -> review succeeds with isVerifiedStay: true
    await Booking.updateOne({ _id: futureBooking._id }, { $set: { status: 'completed' } });
    const verifiedReview = await request(app)
      .post(`/api/reviews/${hostel._id}`)
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ rating: 5, title: 'Verified Stay Review', comment: 'Clean rooms and helpful staff.' });
    expect(verifiedReview.status).toBe(201);
    expect(verifiedReview.body.review.isVerifiedStay).toBe(true);
  });

  it('computes transparent rule-based hostel recommendations and supports secure image deletion', async () => {
    const { token: rahulToken } = await login('rahul@test.com');
    const { token: amitToken } = await login('amit@test.com');
    const { token: vikramToken } = await login('vikram@test.com');

    // Save preference search so logged-in inference works too
    await request(app)
      .post('/api/users/saved-searches')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({
        name: 'Affordable Pune',
        filters: { city: 'Pune', maxPrice: 7000, amenities: ['wifi', 'food'] },
      });

    const recRes = await request(app)
      .get('/api/hostels/recommendations')
      .set('Authorization', `Bearer ${rahulToken}`)
      .query({ limit: 4 });
    expect(recRes.status).toBe(200);
    expect(recRes.body.recommendations).toHaveLength(4);
    expect(recRes.body.recommendations[0].recommendationScore).toBeGreaterThan(0);
    expect(Array.isArray(recRes.body.recommendations[0].matchReasons)).toBe(true);
    expect(recRes.body.recommendations[0].matchReasons.length).toBeGreaterThan(0);

    // Upload image as Amit -> Vikram cannot delete if attached to Amit's hostel -> Amit can delete cleanly
    const uploadRes = await request(app)
      .post('/api/owner/uploads')
      .set('Authorization', `Bearer ${amitToken}`)
      .attach('images', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), {
        filename: 'delete-test.png',
        contentType: 'image/png',
      });
    const imageUrl = uploadRes.body.images[0];
    const filename = path.basename(imageUrl);
    expect(fs.existsSync(path.join(HOSTEL_UPLOAD_DIR, filename))).toBe(true);

    const amitHostel = await Hostel.findOne({ name: 'Sunrise Student Living' });
    await Hostel.updateOne({ _id: amitHostel._id }, { $push: { images: imageUrl } });

    const crossDelete = await request(app)
      .delete('/api/owner/uploads')
      .set('Authorization', `Bearer ${vikramToken}`)
      .send({ url: imageUrl });
    expect(crossDelete.status).toBe(403);

    const ownDelete = await request(app)
      .delete('/api/owner/uploads')
      .set('Authorization', `Bearer ${amitToken}`)
      .send({ url: imageUrl });
    expect(ownDelete.status).toBe(200);
    expect(ownDelete.body.deleted).toBe(true);
    expect(fs.existsSync(path.join(HOSTEL_UPLOAD_DIR, filename))).toBe(false);
  });

  it('authenticates Socket.IO clients and pushes real-time notifications to user rooms', async () => {
    const { token: rahulToken, user: rahulUser } = await login('rahul@test.com');

    // Unauthenticated socket rejected
    await expect(
      new Promise((resolve, reject) => {
        const badClient = ioClient(`http://127.0.0.1:${serverPort}`, {
          transports: ['websocket'],
          reconnection: false,
        });
        badClient.on('connect', () => {
          badClient.disconnect();
          resolve('connected');
        });
        badClient.on('connect_error', (err) => {
          badClient.disconnect();
          reject(err);
        });
      })
    ).rejects.toThrow(/Authentication token required/i);

    // Authenticated client receives live notification:new event
    const client = ioClient(`http://127.0.0.1:${serverPort}`, {
      auth: { token: rahulToken },
      transports: ['websocket'],
      reconnection: false,
    });

    await new Promise((resolve, reject) => {
      client.on('connect', resolve);
      client.on('connect_error', reject);
    });

    const receivedPromise = new Promise((resolve) => {
      client.once('notification:new', (payload) => resolve(payload));
    });

    await Notification.create({
      user: rahulUser._id,
      type: 'system',
      title: 'Live Socket Ping',
      message: 'Real-time Socket.IO notification verified.',
    });

    const received = await receivedPromise;
    client.disconnect();

    expect(received.title).toBe('Live Socket Ping');
    expect(received.user.toString()).toBe(rahulUser._id);
  });
});

