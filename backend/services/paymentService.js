import Payment from '../models/Payment.js';
import PaymentAudit from '../models/PaymentAudit.js';
import Booking from '../models/Booking.js';
import Notification from '../models/Notification.js';
import ApiError from '../utils/apiError.js';
import logger from '../utils/logger.js';
import env from '../config/env.js';
import { runWithOptionalTransaction } from '../utils/transaction.js';
import { getPaymentProvider } from './paymentProviders/paymentProvider.js';

let paymentIndexesReadyPromise = null;
const ensurePaymentIndexes = async () => {
  if (!paymentIndexesReadyPromise) {
    paymentIndexesReadyPromise = Payment.init().catch((err) => {
      paymentIndexesReadyPromise = null;
      throw err;
    });
  }
  return paymentIndexesReadyPromise;
};

const recordPaymentAudit = async (entry, session = null) => {
  const [created] = await PaymentAudit.create([entry], session ? { session } : {});
  return created;
};

const buildCheckoutPayload = ({ payment, booking, user, provider }) => {
  const publicConfig = provider.getPublicConfig();
  return {
    provider: publicConfig.provider,
    isSimulated: publicConfig.isSimulated,
    keyId: publicConfig.keyId,
    orderId: payment.providerOrderId,
    amount: payment.amount,
    amountInPaise: payment.amountInPaise,
    currency: payment.currency,
    bookingId: booking._id.toString(),
    bookingReference: booking.bookingReference,
    hostelName: booking.hostel?.name || 'HostelHub Stay',
    prefill: {
      name: user?.name || '',
      email: user?.email || '',
      contact: user?.phone || '',
    },
  };
};

export const createPaymentOrder = async (user, { bookingId }) => {
  await ensurePaymentIndexes();

  const booking = await Booking.findById(bookingId).populate('hostel', 'name owner');
  if (!booking) {
    throw new ApiError(404, 'Booking not found');
  }

  const isBookingUser = booking.user.toString() === user._id.toString();
  if (!isBookingUser && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized to initiate payment for this booking');
  }

  if (booking.status === 'cancelled' || booking.status === 'completed') {
    throw new ApiError(400, `Cannot pay for a ${booking.status} booking`);
  }
  if (booking.paymentStatus === 'paid') {
    throw new ApiError(409, 'This booking has already been paid');
  }

  const amount = Number(booking.totalPrice);
  const amountInPaise = Math.round(amount * 100);
  if (!Number.isFinite(amountInPaise) || amountInPaise <= 0) {
    throw new ApiError(400, 'Invalid payable booking amount');
  }

  const provider = getPaymentProvider();

  // Reuse an open created order for the exact same booking, amount, and provider
  const reusableOrder = await Payment.findOne({
    booking: booking._id,
    provider: provider.name,
    status: 'created',
    amountInPaise,
  }).sort('-createdAt');

  if (reusableOrder) {
    return {
      payment: reusableOrder,
      checkout: buildCheckoutPayload({ payment: reusableOrder, booking, user, provider }),
      reusedOrder: true,
    };
  }

  const gatewayOrder = await provider.createOrder({
    amountInPaise,
    currency: 'INR',
    receipt: booking.bookingReference || booking._id.toString(),
    notes: {
      bookingId: booking._id.toString(),
      bookingReference: booking.bookingReference || '',
      hostelId: booking.hostel?._id?.toString() || '',
    },
  });

  const payment = await Payment.create({
    booking: booking._id,
    user: booking.user,
    hostel: booking.hostel?._id || booking.hostel,
    provider: provider.name,
    isSimulated: Boolean(provider.isSimulated),
    amount,
    amountInPaise,
    currency: 'INR',
    providerOrderId: gatewayOrder.providerOrderId,
    status: 'created',
  });

  await Booking.updateOne({ _id: booking._id }, { $set: { latestPayment: payment._id } });

  await recordPaymentAudit({
    payment: payment._id,
    booking: booking._id,
    actor: user._id,
    actorRole: user.role || 'student',
    action: 'order_created',
    provider: provider.name,
    isSimulated: Boolean(provider.isSimulated),
    previousStatus: null,
    newStatus: 'created',
    metadata: {
      providerOrderId: payment.providerOrderId,
      amountInPaise,
    },
  });

  return {
    payment,
    checkout: buildCheckoutPayload({ payment, booking, user, provider }),
    reusedOrder: false,
  };
};

export const verifyPayment = async (user, { orderId, paymentId, signature }) => {
  await ensurePaymentIndexes();

  const payment = await Payment.findOne({ providerOrderId: orderId });
  if (!payment) {
    throw new ApiError(404, 'Payment order not found');
  }

  const isPaymentUser = payment.user.toString() === user._id.toString();
  if (!isPaymentUser && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized to verify this payment');
  }

  if (payment.isSimulated && env.isProduction) {
    throw new ApiError(503, 'Simulated payments are disabled in production');
  }

  // Idempotent replay check
  if (payment.status === 'captured') {
    if (payment.providerPaymentId === paymentId) {
      const booking = await Booking.findById(payment.booking).populate('hostel', 'name address');
      return { payment, booking, idempotentReplay: true };
    }
    throw new ApiError(409, 'This payment order has already been captured');
  }

  if (payment.status === 'refunded') {
    throw new ApiError(409, 'This payment has already been refunded');
  }

  const provider = getPaymentProvider();
  if (provider.name !== payment.provider) {
    throw new ApiError(400, `Payment provider mismatch (expected ${payment.provider})`);
  }

  const signatureValid = provider.verifyPaymentSignature({ orderId, paymentId, signature });
  if (!signatureValid) {
    await recordPaymentAudit({
      payment: payment._id,
      booking: payment.booking,
      actor: user._id,
      actorRole: user.role || 'student',
      action: 'signature_failed',
      provider: payment.provider,
      isSimulated: payment.isSimulated,
      previousStatus: payment.status,
      newStatus: payment.status,
      metadata: { orderId, paymentId },
    });
    throw new ApiError(400, 'Payment signature verification failed');
  }

  const gatewayPayment = await provider.fetchPayment(paymentId, {
    orderId,
    expectedAmountInPaise: payment.amountInPaise,
  });

  if (
    gatewayPayment.providerOrderId &&
    gatewayPayment.providerOrderId !== payment.providerOrderId
  ) {
    throw new ApiError(400, 'Gateway payment order mismatch');
  }

  if (
    Number(gatewayPayment.amountInPaise) !== Number(payment.amountInPaise) ||
    gatewayPayment.currency !== payment.currency
  ) {
    await Payment.updateOne(
      { _id: payment._id },
      {
        $set: {
          status: 'failed',
          failureCode: 'AMOUNT_MISMATCH',
          failureReason: 'Gateway payment amount did not match booking amount',
        },
      }
    );
    await recordPaymentAudit({
      payment: payment._id,
      booking: payment.booking,
      actor: user._id,
      actorRole: 'system',
      action: 'amount_mismatch',
      provider: payment.provider,
      isSimulated: payment.isSimulated,
      previousStatus: payment.status,
      newStatus: 'failed',
      metadata: {
        expectedPaise: payment.amountInPaise,
        actualPaise: gatewayPayment.amountInPaise,
      },
    });
    throw new ApiError(400, 'Payment amount mismatch detected');
  }

  if (!gatewayPayment.captured && gatewayPayment.status !== 'captured') {
    throw new ApiError(400, `Payment is not captured (gateway status: ${gatewayPayment.status})`);
  }

  const result = await runWithOptionalTransaction(async (session) => {
    const sessionOpt = session ? { session } : {};

    const updatedPayment = await Payment.findOneAndUpdate(
      {
        _id: payment._id,
        status: { $in: ['created', 'authorized', 'failed'] },
      },
      {
        $set: {
          status: 'captured',
          providerPaymentId: paymentId,
          signatureVerified: true,
          verifiedAmountInPaise: gatewayPayment.amountInPaise,
          method: gatewayPayment.method || payment.provider,
          capturedAt: new Date(),
          failureCode: undefined,
          failureReason: undefined,
        },
      },
      { new: true, ...sessionOpt }
    );

    if (!updatedPayment) {
      throw new ApiError(409, 'Payment state changed concurrently');
    }

    const updatedBooking = await Booking.findOneAndUpdate(
      { _id: payment.booking, status: { $ne: 'cancelled' } },
      {
        $set: {
          paymentStatus: 'paid',
          paidAt: new Date(),
          latestPayment: updatedPayment._id,
        },
      },
      { new: true, ...sessionOpt }
    ).populate('hostel', 'name address');

    if (!updatedBooking) {
      throw new ApiError(409, 'Associated booking was cancelled before payment capture');
    }

    await recordPaymentAudit(
      {
        payment: updatedPayment._id,
        booking: updatedBooking._id,
        actor: user._id,
        actorRole: user.role || 'student',
        action: 'signature_verified',
        provider: updatedPayment.provider,
        isSimulated: updatedPayment.isSimulated,
        previousStatus: payment.status,
        newStatus: 'captured',
        metadata: { paymentId, amountInPaise: gatewayPayment.amountInPaise },
      },
      session
    );

    await recordPaymentAudit(
      {
        payment: updatedPayment._id,
        booking: updatedBooking._id,
        actor: user._id,
        actorRole: 'system',
        action: 'payment_captured',
        provider: updatedPayment.provider,
        isSimulated: updatedPayment.isSimulated,
        previousStatus: payment.status,
        newStatus: 'captured',
        metadata: {
          paymentReference: updatedPayment.paymentReference,
          amount: updatedPayment.amount,
        },
      },
      session
    );

    const simLabel = updatedPayment.isSimulated ? ' [Development Simulation]' : '';
    await Notification.create(
      [
        {
          user: updatedPayment.user,
          type: 'booking_confirmed',
          title: `Payment Received${simLabel}`,
          message: `Payment ${updatedPayment.paymentReference} of ₹${updatedPayment.amount.toLocaleString()} was verified for booking ${updatedBooking.bookingReference}.${simLabel}`,
          data: { bookingId: updatedBooking._id, paymentId: updatedPayment._id },
        },
      ],
      sessionOpt
    );

    return { payment: updatedPayment, booking: updatedBooking, idempotentReplay: false };
  });

  return result;
};

export const simulateDevelopmentPayment = async (
  user,
  { orderId, outcome = 'success', failureReason = 'Simulated payment failure in development' }
) => {
  if (env.isProduction) {
    throw new ApiError(403, 'Development payment simulation is disabled in production');
  }

  const provider = getPaymentProvider();
  if (provider.name !== 'dev_simulation' || !provider.isSimulated) {
    throw new ApiError(
      403,
      'Real Razorpay credentials are active; development simulation endpoint cannot be used'
    );
  }

  const payment = await Payment.findOne({ providerOrderId: orderId });
  if (!payment) {
    throw new ApiError(404, 'Payment order not found');
  }

  if (payment.provider !== 'dev_simulation' || !payment.isSimulated) {
    throw new ApiError(403, 'Cannot simulate a non-simulated payment order');
  }

  if (outcome === 'failure') {
    return recordFailedPayment(user, {
      orderId,
      code: 'DEV_SIM_FAILED',
      reason: failureReason,
    });
  }

  const creds = provider.generateSimulationCredentials({ orderId });
  return verifyPayment(user, {
    orderId: creds.orderId,
    paymentId: creds.paymentId,
    signature: creds.signature,
  });
};

export const recordFailedPayment = async (user, { orderId, code = 'PAYMENT_FAILED', reason = '' }) => {
  const payment = await Payment.findOne({ providerOrderId: orderId });
  if (!payment) {
    throw new ApiError(404, 'Payment order not found');
  }

  const isPaymentUser = payment.user.toString() === user._id.toString();
  if (!isPaymentUser && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized');
  }

  if (payment.status === 'captured' || payment.status === 'refunded') {
    throw new ApiError(409, 'Cannot mark a finalized payment as failed');
  }

  const updatedPayment = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: ['created', 'authorized', 'failed'] } },
    {
      $set: {
        status: 'failed',
        failureCode: String(code || 'PAYMENT_FAILED').slice(0, 100),
        failureReason: String(reason || 'Payment failed or cancelled by user').slice(0, 300),
      },
    },
    { new: true }
  );

  await Booking.updateOne(
    { _id: payment.booking, paymentStatus: { $ne: 'paid' } },
    { $set: { paymentStatus: 'failed', latestPayment: payment._id } }
  );

  await recordPaymentAudit({
    payment: payment._id,
    booking: payment.booking,
    actor: user._id,
    actorRole: user.role || 'student',
    action: 'payment_failed',
    provider: payment.provider,
    isSimulated: payment.isSimulated,
    previousStatus: payment.status,
    newStatus: 'failed',
    metadata: {
      code: updatedPayment?.failureCode,
      reason: updatedPayment?.failureReason,
    },
  });

  const booking = await Booking.findById(payment.booking);
  return { payment: updatedPayment, booking };
};

export const refundPaymentForBooking = async ({ bookingId, actor = null, reason = '' }) => {
  const booking = await Booking.findById(bookingId);
  if (!booking) {
    throw new ApiError(404, 'Booking not found');
  }
  if (booking.status !== 'cancelled') {
    throw new ApiError(400, 'Cancel the booking before initiating a refund');
  }

  const payment = await Payment.findOne({ booking: bookingId, status: 'captured' });
  if (!payment) {
    return null;
  }

  const provider = getPaymentProvider();
  if (provider.name !== payment.provider) {
    throw new ApiError(500, `Cannot refund ${payment.provider} payment while ${provider.name} is active`);
  }

  await recordPaymentAudit({
    payment: payment._id,
    booking: bookingId,
    actor: actor?._id || actor || null,
    actorRole: actor?.role || 'system',
    action: 'refund_initiated',
    provider: payment.provider,
    isSimulated: payment.isSimulated,
    previousStatus: payment.status,
    newStatus: 'refund_pending',
    metadata: { amountInPaise: payment.amountInPaise, reason },
  });

  const gatewayRefund = await provider.refundPayment({
    providerPaymentId: payment.providerPaymentId,
    amountInPaise: payment.amountInPaise,
    notes: { bookingId: bookingId.toString(), reason },
  });

  const refunded = await Payment.findOneAndUpdate(
    { _id: payment._id, status: 'captured' },
    {
      $set: {
        status: 'refunded',
        refundId: gatewayRefund.refundId,
        refundAmount: Math.round((gatewayRefund.amountInPaise || payment.amountInPaise) / 100),
        refundReason: reason ? String(reason).slice(0, 300) : 'Booking cancelled',
        refundedAt: new Date(),
      },
    },
    { new: true }
  );

  await Booking.updateOne({ _id: bookingId }, { $set: { paymentStatus: 'refunded' } });

  await recordPaymentAudit({
    payment: payment._id,
    booking: bookingId,
    actor: actor?._id || actor || null,
    actorRole: 'system',
    action: 'refund_completed',
    provider: payment.provider,
    isSimulated: payment.isSimulated,
    previousStatus: 'captured',
    newStatus: 'refunded',
    metadata: { refundId: gatewayRefund.refundId, amountInPaise: gatewayRefund.amountInPaise },
  });

  return refunded;
};

export const handlePaymentWebhook = async ({ rawBody, signature, eventId, payload }) => {
  await ensurePaymentIndexes();

  const provider = getPaymentProvider();
  const isValid = provider.verifyWebhookSignature({ rawBody, signature });
  if (!isValid) {
    logger.warn('Rejected webhook with invalid signature', { provider: provider.name });
    throw new ApiError(401, 'Invalid webhook signature');
  }

  const eventName = payload?.event || '';
  const paymentEntity = payload?.payload?.payment?.entity;
  const refundEntity = payload?.payload?.refund?.entity;
  const orderId = paymentEntity?.order_id;
  const paymentId = paymentEntity?.id || refundEntity?.payment_id;
  const dedupeKey = eventId || `${eventName}:${refundEntity?.id || paymentId || 'unknown'}`;

  const query = orderId
    ? { providerOrderId: orderId }
    : paymentId
      ? { providerPaymentId: paymentId }
      : null;

  if (!query) {
    return { handled: false, reason: 'No order or payment identifier in webhook payload' };
  }

  const payment = await Payment.findOne(query);
  if (!payment) {
    return { handled: false, reason: 'Matching payment order not found' };
  }

  if (payment.processedWebhookEvents.includes(dedupeKey)) {
    return { handled: true, duplicate: true, paymentId: payment._id };
  }

  if (eventName === 'payment.captured') {
    const gatewayAmount = Number(paymentEntity.amount);
    if (gatewayAmount !== payment.amountInPaise || (paymentEntity.currency || 'INR') !== payment.currency) {
      await Payment.updateOne(
        { _id: payment._id },
        {
          $addToSet: { processedWebhookEvents: dedupeKey },
          $set: {
            status: 'failed',
            failureCode: 'WEBHOOK_AMOUNT_MISMATCH',
            failureReason: 'Webhook payment amount did not match booking order amount',
          },
        }
      );
      await recordPaymentAudit({
        payment: payment._id,
        booking: payment.booking,
        actorRole: 'webhook',
        action: 'amount_mismatch',
        provider: payment.provider,
        isSimulated: payment.isSimulated,
        previousStatus: payment.status,
        newStatus: 'failed',
        metadata: { dedupeKey, expectedPaise: payment.amountInPaise, actualPaise: gatewayAmount },
      });
      throw new ApiError(400, 'Webhook amount mismatch');
    }

    await runWithOptionalTransaction(async (session) => {
      const sessionOpt = session ? { session } : {};

      const updated = await Payment.findOneAndUpdate(
        {
          _id: payment._id,
          processedWebhookEvents: { $ne: dedupeKey },
        },
        {
          $addToSet: { processedWebhookEvents: dedupeKey },
          ...(payment.status !== 'captured'
            ? {
                $set: {
                  status: 'captured',
                  providerPaymentId: paymentId,
                  signatureVerified: true,
                  verifiedAmountInPaise: gatewayAmount,
                  method: paymentEntity.method || payment.provider,
                  capturedAt: new Date(),
                },
              }
            : {}),
        },
        { new: true, ...sessionOpt }
      );

      if (updated) {
        await Booking.updateOne(
          { _id: payment.booking, status: { $ne: 'cancelled' } },
          { $set: { paymentStatus: 'paid', paidAt: new Date(), latestPayment: payment._id } },
          sessionOpt
        );
        await recordPaymentAudit(
          {
            payment: payment._id,
            booking: payment.booking,
            actorRole: 'webhook',
            action: 'webhook_received',
            provider: payment.provider,
            isSimulated: payment.isSimulated,
            previousStatus: payment.status,
            newStatus: 'captured',
            metadata: { eventName, dedupeKey, paymentId },
          },
          session
        );
      }
    });

    return { handled: true, duplicate: false, event: eventName };
  }

  if (eventName === 'payment.failed') {
    await Payment.updateOne(
      { _id: payment._id, status: { $in: ['created', 'authorized', 'failed'] } },
      {
        $addToSet: { processedWebhookEvents: dedupeKey },
        $set: {
          status: 'failed',
          failureCode: paymentEntity?.error_code || 'GATEWAY_FAILED',
          failureReason: paymentEntity?.error_description || 'Payment failed at gateway',
        },
      }
    );
    await Booking.updateOne(
      { _id: payment.booking, paymentStatus: { $ne: 'paid' } },
      { $set: { paymentStatus: 'failed' } }
    );
    await recordPaymentAudit({
      payment: payment._id,
      booking: payment.booking,
      actorRole: 'webhook',
      action: 'payment_failed',
      provider: payment.provider,
      isSimulated: payment.isSimulated,
      previousStatus: payment.status,
      newStatus: 'failed',
      metadata: { eventName, dedupeKey },
    });
    return { handled: true, duplicate: false, event: eventName };
  }

  if (eventName === 'refund.processed') {
    await Payment.updateOne(
      { _id: payment._id },
      {
        $addToSet: { processedWebhookEvents: dedupeKey },
        $set: {
          status: 'refunded',
          refundId: refundEntity?.id || payment.refundId,
          refundAmount: Math.round((Number(refundEntity?.amount) || payment.amountInPaise) / 100),
          refundedAt: new Date(),
        },
      }
    );
    await Booking.updateOne({ _id: payment.booking }, { $set: { paymentStatus: 'refunded' } });
    await recordPaymentAudit({
      payment: payment._id,
      booking: payment.booking,
      actorRole: 'webhook',
      action: 'refund_completed',
      provider: payment.provider,
      isSimulated: payment.isSimulated,
      previousStatus: payment.status,
      newStatus: 'refunded',
      metadata: { eventName, dedupeKey, refundId: refundEntity?.id },
    });
    return { handled: true, duplicate: false, event: eventName };
  }

  await Payment.updateOne(
    { _id: payment._id },
    { $addToSet: { processedWebhookEvents: dedupeKey } }
  );
  return { handled: true, duplicate: false, event: eventName };
};

export const getBookingPayments = async (user, bookingId) => {
  const booking = await Booking.findById(bookingId).populate('hostel', 'owner name');
  if (!booking) {
    throw new ApiError(404, 'Booking not found');
  }

  const isBookingUser = booking.user.toString() === user._id.toString();
  const isHostelOwner = booking.hostel?.owner?.toString() === user._id.toString();
  if (!isBookingUser && !isHostelOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Not authorized');
  }

  const [payments, auditLogs] = await Promise.all([
    Payment.find({ booking: bookingId }).sort('-createdAt'),
    PaymentAudit.find({ booking: bookingId }).sort('createdAt'),
  ]);

  return { payments, auditLogs };
};

export const getUserPayments = async (userId) => {
  return Payment.find({ user: userId })
    .populate('booking', 'bookingReference checkIn checkOut status paymentStatus')
    .populate('hostel', 'name address')
    .sort('-createdAt');
};
