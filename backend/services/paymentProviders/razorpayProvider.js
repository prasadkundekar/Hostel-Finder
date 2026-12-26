import crypto from 'crypto';
import ApiError from '../../utils/apiError.js';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

const timingSafeHexEqual = (expectedHex, providedHex) => {
  if (!expectedHex || !providedHex) return false;
  const expected = Buffer.from(String(expectedHex), 'utf8');
  const provided = Buffer.from(String(providedHex), 'utf8');
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(expected, provided);
};

export const createRazorpayProvider = ({
  keyId,
  keySecret,
  webhookSecret = '',
  fetchImpl = globalThis.fetch,
}) => {
  if (!keyId || !keySecret) {
    throw new ApiError(503, 'Razorpay credentials are not configured');
  }

  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

  const requestRazorpay = async (path, options = {}) => {
    const response = await fetchImpl(`${RAZORPAY_API_BASE}${path}`, {
      ...options,
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const description = data?.error?.description || 'Razorpay gateway request failed';
      throw new ApiError(502, description);
    }
    return data;
  };

  return {
    name: 'razorpay',
    isSimulated: false,
    getPublicConfig: () => ({
      provider: 'razorpay',
      isSimulated: false,
      keyId,
    }),

    async createOrder({ amountInPaise, currency = 'INR', receipt, notes = {} }) {
      const order = await requestRazorpay('/orders', {
        method: 'POST',
        body: JSON.stringify({
          amount: amountInPaise,
          currency,
          receipt,
          notes,
        }),
      });

      return {
        providerOrderId: order.id,
        amountInPaise: order.amount,
        currency: order.currency || currency,
        status: order.status || 'created',
      };
    },

    verifyPaymentSignature({ orderId, paymentId, signature }) {
      if (!orderId || !paymentId || !signature) return false;
      const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
      return timingSafeHexEqual(expected, signature);
    },

    async fetchPayment(paymentId) {
      const payment = await requestRazorpay(`/payments/${encodeURIComponent(paymentId)}`, {
        method: 'GET',
      });
      return {
        providerPaymentId: payment.id,
        providerOrderId: payment.order_id,
        amountInPaise: Number(payment.amount),
        currency: payment.currency || 'INR',
        status: payment.status,
        method: payment.method || 'razorpay',
        captured: Boolean(payment.captured || payment.status === 'captured'),
        errorDescription: payment.error_description || '',
      };
    },

    verifyWebhookSignature({ rawBody, signature }) {
      if (!webhookSecret || !rawBody || !signature) return false;
      const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
      const expected = crypto.createHmac('sha256', webhookSecret).update(payload).digest('hex');
      return timingSafeHexEqual(expected, signature);
    },

    async refundPayment({ providerPaymentId, amountInPaise, notes = {} }) {
      const refund = await requestRazorpay(`/payments/${encodeURIComponent(providerPaymentId)}/refund`, {
        method: 'POST',
        body: JSON.stringify({
          amount: amountInPaise,
          notes,
        }),
      });

      return {
        refundId: refund.id,
        amountInPaise: Number(refund.amount ?? amountInPaise),
        status: refund.status || 'processed',
      };
    },
  };
};

