import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';

const { default: connectDB, closeDB } = await import('../config/db.js');
const { seedDatabase } = await import('../services/seedService.js');
const { default: app } = await import('../app.js');
const { default: Hostel } = await import('../models/Hostel.js');
const { default: Booking } = await import('../models/Booking.js');
const { default: BookingAudit } = await import('../models/BookingAudit.js');

const futureDate = (daysFromNow) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
};

const loginUser = async (email, password = 'test123') => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { token: res.body.accessToken, user: res.body.user };
};

describe('Phase 4 — Production-Minded Booking Engine', () => {
  beforeAll(async () => {
    await connectDB();
  });

  afterAll(async () => {
    await closeDB();
  });

  beforeEach(async () => {
    await Promise.all([Booking.deleteMany({}), BookingAudit.deleteMany({})]);
    await seedDatabase({ clearExisting: true });
  });

  it('calculates price server-side, rejects spoofed prices/paymentStatus, and writes audit records', async () => {
    const { token } = await loginUser('rahul@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });
    const doubleRoom = hostel.roomTypes.find((r) => r.type === 'double');
    const initialAvailable = doubleRoom.available;

    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'double',
        checkIn: futureDate(10),
        checkOut: futureDate(70), // 60 days -> 2 months
        guests: 2,
        totalPrice: 1, // attempted tamper
        paymentStatus: 'paid', // attempted bypass
        status: 'completed',
      });

    expect(res.status).toBe(201);
    const booking = res.body.booking;
    expect(booking.bookingReference).toMatch(/^HH-\d{8}-[A-F0-9]{6}$/);
    expect(booking.totalPrice).toBe(doubleRoom.price * 2);
    expect(booking.pricingBreakdown.months).toBe(2);
    expect(booking.status).toBe('confirmed');
    expect(booking.paymentStatus).toBe('pending');

    const updatedHostel = await Hostel.findById(hostel._id);
    expect(updatedHostel.roomTypes.find((r) => r.type === 'double').available).toBe(
      initialAvailable - 1
    );

    const detailRes = await request(app)
      .get(`/api/bookings/${booking._id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detailRes.status).toBe(200);
    const actions = detailRes.body.auditLogs.map((a) => a.action);
    expect(actions).toEqual(['booking_created', 'inventory_reserved']);
  });

  it('rejects invalid date ranges, capacity violations, and duplicate/overlapping bookings cleanly', async () => {
    const { token } = await loginUser('priya@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });
    const singleBefore = hostel.roomTypes.find((r) => r.type === 'single').available;

    // Past check-in rejected without changing inventory
    const pastRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'single',
        checkIn: futureDate(-5),
        checkOut: futureDate(25),
        guests: 1,
      });
    expect(pastRes.status).toBe(400);

    // checkOut <= checkIn rejected
    const invertedRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'single',
        checkIn: futureDate(20),
        checkOut: futureDate(20),
        guests: 1,
      });
    expect(invertedRes.status).toBe(400);

    // Exceeding room capacity rejected
    const capRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'single',
        checkIn: futureDate(15),
        checkOut: futureDate(45),
        guests: 3,
      });
    expect(capRes.status).toBe(400);

    const afterFailures = await Hostel.findById(hostel._id);
    expect(afterFailures.roomTypes.find((r) => r.type === 'single').available).toBe(singleBefore);

    // Valid booking with idempotency key
    const idemKey = 'checkout-idem-key-123';
    const first = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idemKey)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'single',
        checkIn: futureDate(15),
        checkOut: futureDate(45),
        guests: 1,
      });
    expect(first.status).toBe(201);

    // Replay with same idempotency key returns existing booking without deducting twice
    const replay = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idemKey)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'single',
        checkIn: futureDate(15),
        checkOut: futureDate(45),
        guests: 1,
      });
    expect(replay.status).toBe(200);
    expect(replay.body.booking._id).toBe(first.body.booking._id);

    // Different key for overlapping stay at same hostel is rejected with 409
    const overlap = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'double',
        checkIn: futureDate(25),
        checkOut: futureDate(55),
        guests: 1,
      });
    expect(overlap.status).toBe(409);

    const finalHostel = await Hostel.findById(hostel._id);
    expect(finalHostel.roomTypes.find((r) => r.type === 'single').available).toBe(singleBefore - 1);
  });

  it('prevents overselling when multiple users race concurrently for the last remaining room', async () => {
    const hostel = await Hostel.findOne({ name: 'Bloom Girls Hostel' });
    await Hostel.updateOne(
      { _id: hostel._id, 'roomTypes.type': 'single' },
      { $set: { 'roomTypes.$.available': 1 } }
    );

    // Create two extra student accounts so 5 distinct students race simultaneously
    const extraStudents = await Promise.all(
      ['racer1@test.com', 'racer2@test.com'].map(async (email, idx) => {
        const signupRes = await request(app).post('/api/auth/signup').send({
          name: `Racer ${idx + 1}`,
          email,
          password: 'Password123',
          role: 'student',
        });
        return signupRes.body.accessToken;
      })
    );

    const [rahul, priya, sneha] = await Promise.all([
      loginUser('rahul@test.com'),
      loginUser('priya@test.com'),
      loginUser('sneha@test.com'),
    ]);

    const tokens = [rahul.token, priya.token, sneha.token, ...extraStudents];
    const results = await Promise.all(
      tokens.map((token) =>
        request(app)
          .post('/api/bookings')
          .set('Authorization', `Bearer ${token}`)
          .send({
            hostelId: hostel._id.toString(),
            roomType: 'single',
            checkIn: futureDate(20),
            checkOut: futureDate(50),
            guests: 1,
          })
      )
    );

    const successes = results.filter((r) => r.status === 201);
    const rejections = results.filter((r) => r.status === 400);

    expect(successes).toHaveLength(1);
    expect(rejections).toHaveLength(4);

    const refreshedHostel = await Hostel.findById(hostel._id);
    expect(refreshedHostel.roomTypes.find((r) => r.type === 'single').available).toBe(0);
  });

  it('prevents double inventory restoration on concurrent cancellations and enforces state transitions', async () => {
    const { token: studentToken } = await loginUser('rahul@test.com');
    const { token: ownerToken } = await loginUser('amit@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });
    const startAvailable = hostel.roomTypes.find((r) => r.type === 'single').available;

    const createRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'single',
        checkIn: futureDate(12),
        checkOut: futureDate(42),
        guests: 1,
      });
    expect(createRes.status).toBe(201);
    const bookingId = createRes.body.booking._id;

    // Concurrent cancellations on the same booking
    const [cancelA, cancelB] = await Promise.all([
      request(app)
        .put(`/api/bookings/${bookingId}/cancel`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ reason: 'Changed travel plans' }),
      request(app)
        .put(`/api/bookings/${bookingId}/cancel`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ reason: 'Duplicate cancel click' }),
    ]);

    const cancelStatuses = [cancelA.status, cancelB.status];
    expect(cancelStatuses.filter((s) => s === 200)).toHaveLength(1);
    expect(cancelStatuses.filter((s) => s === 400 || s === 409)).toHaveLength(1);

    const afterCancelHostel = await Hostel.findById(hostel._id);
    expect(afterCancelHostel.roomTypes.find((r) => r.type === 'single').available).toBe(
      startAvailable
    );

    // Invalid state transition: cancelled -> completed is rejected
    const reactivateRes = await request(app)
      .patch(`/api/bookings/${bookingId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'completed' });
    expect(reactivateRes.status).toBe(400);

    // New booking completed by hostel owner restores inventory & forbids student status calls
    const secondRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'single',
        checkIn: futureDate(60),
        checkOut: futureDate(90),
        guests: 1,
      });
    expect(secondRes.status).toBe(201);
    const secondId = secondRes.body.booking._id;

    const studentComplete = await request(app)
      .patch(`/api/bookings/${secondId}/status`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ status: 'completed' });
    expect(studentComplete.status).toBe(403);

    const ownerComplete = await request(app)
      .patch(`/api/bookings/${secondId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'completed' });
    expect(ownerComplete.status).toBe(200);
    expect(ownerComplete.body.booking.status).toBe('completed');

    const finalHostel = await Hostel.findById(hostel._id);
    expect(finalHostel.roomTypes.find((r) => r.type === 'single').available).toBe(startAvailable);
  });

  it('expires abandoned unpaid pending bookings idempotently and restores room inventory', async () => {
    const { expireAbandonedPendingBookings } = await import('../services/bookingService.js');
    const Booking = (await import('../models/Booking.js')).default;
    const { token: studentToken } = await loginUser('priya@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });
    const startAvailable = hostel.roomTypes.find((r) => r.type === 'single').available;

    const createRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'single',
        checkIn: futureDate(18),
        checkOut: futureDate(48),
        guests: 1,
      });
    expect(createRes.status).toBe(201);
    const bookingId = createRes.body.booking._id;

    // Room inventory is held while payment is pending
    const heldHostel = await Hostel.findById(hostel._id);
    expect(heldHostel.roomTypes.find((r) => r.type === 'single').available).toBe(startAvailable - 1);

    // Advance clock 45 minutes ahead (past 30-minute pending booking TTL)
    const futureNow = new Date(Date.now() + 45 * 60 * 1000);

    const [sweepA, sweepB] = await Promise.all([
      expireAbandonedPendingBookings({ maxAgeMinutes: 30, now: futureNow }),
      expireAbandonedPendingBookings({ maxAgeMinutes: 30, now: futureNow }),
    ]);

    const allExpiredIds = [...sweepA.expiredIds, ...sweepB.expiredIds];
    expect(allExpiredIds).toContain(bookingId);
    expect(new Set(allExpiredIds).size).toBe(sweepA.expiredCount + sweepB.expiredCount);

    const repeatSweep = await expireAbandonedPendingBookings({ maxAgeMinutes: 30, now: futureNow });
    expect(repeatSweep.expiredCount).toBe(0);

    const expiredBooking = await Booking.findById(bookingId);
    expect(expiredBooking.status).toBe('cancelled');
    expect(expiredBooking.inventoryRestored).toBe(true);

    const restoredHostel = await Hostel.findById(hostel._id);
    expect(restoredHostel.roomTypes.find((r) => r.type === 'single').available).toBe(startAvailable);
  });
});
