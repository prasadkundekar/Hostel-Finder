import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';

const { default: connectDB, closeDB } = await import('../config/db.js');
const { seedDatabase } = await import('../services/seedService.js');
const { default: app } = await import('../app.js');
const { default: Hostel } = await import('../models/Hostel.js');
const { default: Booking } = await import('../models/Booking.js');
const { default: Payment } = await import('../models/Payment.js');
const { default: PaymentAudit } = await import('../models/PaymentAudit.js');
const { createRazorpayProvider } = await import('../services/paymentProviders/razorpayProvider.js');
const { setPaymentProviderForTests } = await import('../services/paymentProviders/paymentProvider.js');

const futureDate = (days) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const loginUser = async (email, password = 'test123') => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { token: res.body.accessToken, user: res.body.user };
};

const TEST_KEY_ID = 'rzp_test_key_12345';
const TEST_KEY_SECRET = 'rzp_test_secret_67890';
const TEST_WEBHOOK_SECRET = 'rzp_webhook_secret_abcde';

const signRazorpayPayment = (orderId, paymentId) =>
  crypto.createHmac('sha256', TEST_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');

const signWebhookBody = (rawJson) =>
  crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(rawJson).digest('hex');

describe('Phase 5 — Razorpay Payment Integration & Development Simulation', () => {
  beforeAll(async () => {
    await connectDB();
  });

  afterAll(async () => {
    await closeDB();
  });

  beforeEach(async () => {
    setPaymentProviderForTests(null);
    await Promise.all([
      Booking.deleteMany({}),
      Payment.deleteMany({}),
      PaymentAudit.deleteMany({}),
    ]);
    await seedDatabase({ clearExisting: true });
  });

  afterEach(() => {
    setPaymentProviderForTests(null);
  });

  it('creates Razorpay order from server amount, rejects forged signatures and amount mismatches, verifies idempotently, and refunds on cancel', async () => {
    const gatewayOrders = [];
    const gatewayPayments = new Map();
    const refundCalls = [];

    const mockFetch = async (url, opts = {}) => {
      const parsedBody = opts.body ? JSON.parse(opts.body) : {};
      if (url.endsWith('/orders')) {
        const orderId = `order_rzp_${gatewayOrders.length + 1}`;
        const order = {
          id: orderId,
          amount: parsedBody.amount,
          currency: parsedBody.currency || 'INR',
          status: 'created',
        };
        gatewayOrders.push(order);
        return new Response(JSON.stringify(order), { status: 200 });
      }
      if (url.includes('/payments/') && url.endsWith('/refund')) {
        const payId = url.split('/payments/')[1].split('/refund')[0];
        const refund = {
          id: `rfnd_rzp_${refundCalls.length + 1}`,
          payment_id: payId,
          amount: parsedBody.amount,
          status: 'processed',
        };
        refundCalls.push(refund);
        return new Response(JSON.stringify(refund), { status: 200 });
      }
      if (url.includes('/payments/')) {
        const payId = url.split('/payments/')[1];
        const paymentObj = gatewayPayments.get(payId);
        if (!paymentObj) {
          return new Response(JSON.stringify({ error: { description: 'Payment not found' } }), { status: 404 });
        }
        return new Response(JSON.stringify(paymentObj), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    setPaymentProviderForTests(
      createRazorpayProvider({
        keyId: TEST_KEY_ID,
        keySecret: TEST_KEY_SECRET,
        webhookSecret: TEST_WEBHOOK_SECRET,
        fetchImpl: mockFetch,
      })
    );

    const { token: rahulToken } = await loginUser('rahul@test.com');
    const { token: priyaToken } = await loginUser('priya@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });

    const bookingRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'double',
        checkIn: futureDate(10),
        checkOut: futureDate(40),
        guests: 1,
      });
    expect(bookingRes.status).toBe(201);
    const booking = bookingRes.body.booking;
    const expectedPaise = booking.totalPrice * 100;

    // Another user cannot create payment order for Rahul's booking
    const otherUserOrder = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({ bookingId: booking._id });
    expect(otherUserOrder.status).toBe(403);

    // Client-tampered amount is ignored; backend computes authoritative paise
    const orderRes = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({ bookingId: booking._id, amount: 1, amountInPaise: 100 });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.checkout.provider).toBe('razorpay');
    expect(orderRes.body.checkout.isSimulated).toBe(false);
    expect(orderRes.body.checkout.keyId).toBe(TEST_KEY_ID);
    expect(orderRes.body.checkout.amountInPaise).toBe(expectedPaise);
    expect(JSON.stringify(orderRes.body)).not.toContain(TEST_KEY_SECRET);

    const orderId = orderRes.body.checkout.orderId;

    // Dev simulation endpoint strictly blocked when Razorpay is active
    const devSimAttempt = await request(app)
      .post('/api/payments/dev-simulate')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({ orderId, outcome: 'success' });
    expect(devSimAttempt.status).toBe(403);

    // Invalid HMAC signature rejected
    const badSig = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({ orderId, paymentId: 'pay_forged_1', signature: 'f'.repeat(64) });
    expect(badSig.status).toBe(400);

    // Gateway amount mismatch rejected even with valid signature
    const underpaidId = 'pay_underpaid_1';
    gatewayPayments.set(underpaidId, {
      id: underpaidId,
      order_id: orderId,
      amount: 100, // mismatched ₹1 instead of full rent
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'upi',
    });
    const mismatchRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({
        orderId,
        paymentId: underpaidId,
        signature: signRazorpayPayment(orderId, underpaidId),
      });
    expect(mismatchRes.status).toBe(400);

    // Valid payment capture succeeds
    const validPayId = 'pay_valid_1';
    gatewayPayments.set(validPayId, {
      id: validPayId,
      order_id: orderId,
      amount: expectedPaise,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'upi',
    });
    const verifyRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({
        orderId,
        paymentId: validPayId,
        signature: signRazorpayPayment(orderId, validPayId),
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.payment.status).toBe('captured');
    expect(verifyRes.body.payment.signatureVerified).toBe(true);
    expect(verifyRes.body.booking.paymentStatus).toBe('paid');

    // Idempotent replay succeeds cleanly without duplicate capture
    const replayRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({
        orderId,
        paymentId: validPayId,
        signature: signRazorpayPayment(orderId, validPayId),
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.idempotentReplay).toBe(true);

    // Cancelling the paid booking automatically refunds via Razorpay and records refund audit
    const cancelRes = await request(app)
      .put(`/api/bookings/${booking._id}/cancel`)
      .set('Authorization', `Bearer ${rahulToken}`)
      .send({ reason: 'University deferred semester' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking.status).toBe('cancelled');
    expect(cancelRes.body.booking.paymentStatus).toBe('refunded');
    expect(refundCalls).toHaveLength(1);

    const historyRes = await request(app)
      .get(`/api/payments/booking/${booking._id}`)
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(historyRes.status).toBe(200);
    const actions = historyRes.body.auditLogs.map((a) => a.action);
    expect(actions).toContain('signature_failed');
    expect(actions).toContain('amount_mismatch');
    expect(actions).toContain('payment_captured');
    expect(actions).toContain('refund_completed');
  });

  it('verifies webhook HMAC signatures and processes webhook events idempotently', async () => {
    setPaymentProviderForTests(
      createRazorpayProvider({
        keyId: TEST_KEY_ID,
        keySecret: TEST_KEY_SECRET,
        webhookSecret: TEST_WEBHOOK_SECRET,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ id: 'order_wh_1', amount: 800000, currency: 'INR', status: 'created' }),
            { status: 200 }
          ),
      })
    );

    const { token } = await loginUser('rahul@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });
    const bookingRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'double',
        checkIn: futureDate(15),
        checkOut: futureDate(45),
        guests: 1,
      });
    const booking = bookingRes.body.booking;

    const orderRes = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ bookingId: booking._id });
    const orderId = orderRes.body.checkout.orderId;

    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_wh_captured_1',
            order_id: orderId,
            amount: booking.totalPrice * 100,
            currency: 'INR',
            method: 'netbanking',
          },
        },
      },
    });

    // Reject forged webhook signature
    const badWebhook = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', 'deadbeef'.repeat(8))
      .set('x-razorpay-event-id', 'evt_1')
      .send(webhookBody);
    expect(badWebhook.status).toBe(401);

    // Valid webhook marks payment captured & booking paid
    const validSig = signWebhookBody(webhookBody);
    const okWebhook = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', validSig)
      .set('x-razorpay-event-id', 'evt_1')
      .send(webhookBody);
    expect(okWebhook.status).toBe(200);
    expect(okWebhook.body.handled).toBe(true);
    expect(okWebhook.body.duplicate).toBe(false);

    const updatedBooking = await Booking.findById(booking._id);
    expect(updatedBooking.paymentStatus).toBe('paid');

    // Duplicate webhook delivery with same event ID is ignored idempotently
    const dupWebhook = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', validSig)
      .set('x-razorpay-event-id', 'evt_1')
      .send(webhookBody);
    expect(dupWebhook.status).toBe(200);
    expect(dupWebhook.body.duplicate).toBe(true);
  });

  it('supports clearly labelled dev simulation when Razorpay credentials are absent', async () => {
    const { token } = await loginUser('priya@test.com');
    const hostel = await Hostel.findOne({ name: 'Sunrise Student Living' });

    const bookingRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        hostelId: hostel._id.toString(),
        roomType: 'double',
        checkIn: futureDate(25),
        checkOut: futureDate(55),
        guests: 1,
      });
    const booking = bookingRes.body.booking;

    const orderRes = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ bookingId: booking._id });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.checkout.provider).toBe('dev_simulation');
    expect(orderRes.body.checkout.isSimulated).toBe(true);

    // Simulate failed payment first
    const failRes = await request(app)
      .post('/api/payments/dev-simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ orderId: orderRes.body.checkout.orderId, outcome: 'failure' });
    expect(failRes.status).toBe(200);
    expect(failRes.body.payment.status).toBe('failed');
    expect(failRes.body.booking.paymentStatus).toBe('failed');

    // Retry with simulated success
    const successRes = await request(app)
      .post('/api/payments/dev-simulate')
      .set('Authorization', `Bearer ${token}`)
      .send({ orderId: orderRes.body.checkout.orderId, outcome: 'success' });
    expect(successRes.status).toBe(200);
    expect(successRes.body.payment.status).toBe('captured');
    expect(successRes.body.payment.isSimulated).toBe(true);
    expect(successRes.body.booking.paymentStatus).toBe('paid');
  });
});

