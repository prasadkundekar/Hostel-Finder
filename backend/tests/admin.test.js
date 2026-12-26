import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';

const { default: connectDB, closeDB } = await import('../config/db.js');
const { seedDatabase } = await import('../services/seedService.js');
const { default: app } = await import('../app.js');
const { default: Hostel } = await import('../models/Hostel.js');
const { default: Review } = await import('../models/Review.js');
const { default: User } = await import('../models/User.js');
const { default: AdminAuditLog } = await import('../models/AdminAuditLog.js');

const login = async (email, password = 'test123') => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { token: res.body.accessToken, user: res.body.user };
};

describe('Phase 7 — Advanced Admin Dashboard, Moderation, Analytics & Audit Logs', () => {
  beforeAll(async () => {
    await connectDB();
  });

  afterAll(async () => {
    await closeDB();
  });

  beforeEach(async () => {
    await AdminAuditLog.deleteMany({});
    await seedDatabase({ clearExisting: true });
  });

  it('enforces strict admin-only RBAC across /api/admin/* endpoints', async () => {
    const { token: studentToken } = await login('rahul@test.com');
    const { token: ownerToken } = await login('amit@test.com');
    const sampleHostel = await Hostel.findOne();
    const sampleReview = await Review.findOne();
    const sampleUser = await User.findOne({ email: 'priya@test.com' });

    const studentChecks = await Promise.all([
      request(app).get('/api/admin/analytics').set('Authorization', `Bearer ${studentToken}`),
      request(app).get('/api/admin/activity').set('Authorization', `Bearer ${studentToken}`),
      request(app).get('/api/admin/audit-logs').set('Authorization', `Bearer ${studentToken}`),
      request(app).get('/api/admin/reviews').set('Authorization', `Bearer ${studentToken}`),
      request(app)
        .patch(`/api/admin/users/${sampleUser._id}/status`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ isActive: false }),
      request(app)
        .patch(`/api/admin/hostels/${sampleHostel._id}/moderate`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ status: 'inactive' }),
      request(app)
        .delete(`/api/admin/reviews/${sampleReview._id}`)
        .set('Authorization', `Bearer ${studentToken}`),
    ]);

    for (const res of studentChecks) {
      expect(res.status).toBe(403);
    }

    const ownerTry = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerTry.status).toBe(403);
  });

  it('computes platform analytics, suspends/reactivates users, moderates listings & reviews, and writes audit logs', async () => {
    const { token: adminToken } = await login('admin@hostelfinder.com', 'admin123');
    const { token: priyaToken, user: priyaUser } = await login('priya@test.com');

    // Platform analytics aggregation
    const analyticsRes = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analyticsRes.status).toBe(200);
    const analytics = analyticsRes.body.analytics;
    expect(analytics.users.total).toBe(6);
    expect(analytics.hostels.total).toBe(8);
    expect(analytics.revenue.totalPaid).toBe(130000);
    expect(analytics.userGrowth.length).toBeGreaterThanOrEqual(1);

    // Suspend Priya -> returns 403 while deactivated, and even after reactivation her old token remains invalidated (401)
    const suspendRes = await request(app)
      .patch(`/api/admin/users/${priyaUser._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, reason: 'Suspicious activity check' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.user.isActive).toBe(false);

    const priyaBlocked = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(priyaBlocked.status).toBe(403);

    // Reactivate Priya
    const reactivateRes = await request(app)
      .patch(`/api/admin/users/${priyaUser._id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.user.isActive).toBe(true);

    const staleTokenAfterReactivate = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${priyaToken}`);
    expect(staleTokenAfterReactivate.status).toBe(401);

    // Moderate hostel listing
    const hostel = await Hostel.findOne({ name: 'Green Valley Hostel' });
    const modHostelRes = await request(app)
      .patch(`/api/admin/hostels/${hostel._id}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active', isVerified: true, isFeatured: true });
    expect(modHostelRes.status).toBe(200);
    expect(modHostelRes.body.hostel.isFeatured).toBe(true);

    // Moderate & delete review -> recalculates hostel rating
    const reviewListRes = await request(app)
      .get('/api/admin/reviews')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reviewListRes.status).toBe(200);
    expect(reviewListRes.body.total).toBe(10);

    const targetReview = reviewListRes.body.reviews[0];
    const delReviewRes = await request(app)
      .delete(`/api/admin/reviews/${targetReview._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Off-topic spam' });
    expect(delReviewRes.status).toBe(200);

    // Audit logs recorded all governance actions
    const logsRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logsRes.status).toBe(200);
    const actions = logsRes.body.logs.map((l) => l.action);
    expect(actions).toContain('user_suspended');
    expect(actions).toContain('user_activated');
    expect(actions).toContain('hostel_status_updated');
    expect(actions).toContain('review_deleted');

    // Activity stream returns recent bookings, users, hostels, audit logs
    const activityRes = await request(app)
      .get('/api/admin/activity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(activityRes.status).toBe(200);
    expect(activityRes.body.activity.recentAuditLogs.length).toBeGreaterThanOrEqual(4);
  });
});

