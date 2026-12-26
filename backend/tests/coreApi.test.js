import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';

const { default: connectDB, closeDB } = await import('../config/db.js');
const { seedDatabase } = await import('../services/seedService.js');
const { default: app } = await import('../app.js');
const { default: Hostel } = await import('../models/Hostel.js');
const { default: Notification } = await import('../models/Notification.js');
const { default: Favorite } = await import('../models/Favorite.js');

const login = async (email, password = 'test123') => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { token: res.body.accessToken, user: res.body.user };
};

describe('Phase 10 — Core API Coverage: Notifications IDOR, Favorites, Users, Validation & Error Handling', () => {
  beforeAll(async () => {
    await connectDB();
  });

  afterAll(async () => {
    await closeDB();
  });

  beforeEach(async () => {
    await Promise.all([Notification.deleteMany({}), Favorite.deleteMany({})]);
    await seedDatabase({ clearExisting: true });
  });

  it('enforces notification ownership (prevents IDOR) and supports read/clear operations', async () => {
    const { token: rahulToken, user: rahulUser } = await login('rahul@test.com');
    const { token: priyaToken } = await login('priya@test.com');

    const rahulNote = await Notification.create({
      user: rahulUser._id,
      type: 'system',
      title: 'Private Alert',
      message: 'Only Rahul should read or modify this alert.',
    });

    // Priya cannot mark Rahul's notification read or delete it
    const crossRead = await request(app)
      .put(`/api/notifications/${rahulNote._id}/read`)
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(crossRead.status).toBe(403);

    const crossDelete = await request(app)
      .delete(`/api/notifications/${rahulNote._id}`)
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(crossDelete.status).toBe(403);

    const ownRead = await request(app)
      .put(`/api/notifications/${rahulNote._id}/read`)
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(ownRead.status).toBe(200);
    expect(ownRead.body.notification.read).toBe(true);

    const listRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.unreadCount).toBe(0);

    const clearRes = await request(app)
      .delete('/api/notifications')
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(clearRes.status).toBe(200);
  });

  it('supports favorites toggle, check, listing, and removal', async () => {
    const { token } = await login('rahul@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });

    const toggleOn = await request(app)
      .post(`/api/favorites/${hostel._id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(toggleOn.status).toBe(200);
    expect(toggleOn.body.isFavorited).toBe(true);

    const checkOn = await request(app)
      .get(`/api/favorites/check/${hostel._id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(checkOn.status).toBe(200);
    expect(checkOn.body.isFavorited).toBe(true);

    const myFavs = await request(app)
      .get('/api/favorites')
      .set('Authorization', `Bearer ${token}`);
    expect(myFavs.status).toBe(200);
    expect(myFavs.body.favorites).toHaveLength(1);

    const removeFav = await request(app)
      .delete(`/api/favorites/${hostel._id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removeFav.status).toBe(200);

    const badFavId = await request(app)
      .post('/api/favorites/not-a-valid-object-id')
      .set('Authorization', `Bearer ${token}`);
    expect(badFavId.status).toBe(400);
  });

  it('updates user profile, handles owner applications, and enforces consistent validation & error responses', async () => {
    const { token: studentToken } = await login('sneha@test.com');

    const profileRes = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ name: 'Sneha G.', phone: '9988776655' });
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.user.name).toBe('Sneha G.');

    const ownerApply = await request(app)
      .post('/api/users/apply-owner')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ businessName: 'Sneha Living Spaces', phone: '9988776655' });
    expect(ownerApply.status).toBe(200);
    expect(ownerApply.body.user.ownerStatus).toBe('pending');
    expect(ownerApply.body.user.role).toBe('student'); // Still student until admin approves

    // Health and readiness endpoints
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const ready = await request(app).get('/api/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.status).toBe('ready');

    // OpenAPI spec and Swagger UI endpoints
    const specRes = await request(app).get('/api/docs.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe('3.0.3');
    expect(specRes.body.paths['/api/bookings']).toBeDefined();

    const swaggerRes = await request(app).get('/api/docs/');
    expect(swaggerRes.status).toBe(200);
    expect(swaggerRes.text).toContain('HostelHub API Docs');

    // Malformed JSON payload -> 400
    const badJson = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken');
    expect(badJson.status).toBe(400);

    // Unknown route -> 404
    const notFound = await request(app).get('/api/does-not-exist');
    expect(notFound.status).toBe(404);
  });
});

