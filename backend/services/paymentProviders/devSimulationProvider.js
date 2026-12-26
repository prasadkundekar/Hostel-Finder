import crypto from 'crypto';
import env from '../../config/env.js';
import ApiError from '../../utils/apiError.js';

const getSimSecret = () =>
  crypto.createHmac('sha256', env.jwtSecret).update('hostelhub-dev-payment-sim').digest('hex');

const timingSafeHexEqual = (expectedHex, providedHex) => {
  if (!expectedHex || !providedHex) return false;
  const expected = Buffer.from(String(expectedHex), 'utf8');
  const provided = Buffer.from(String(providedHex), 'utf8');
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(expected, provided);
};

export const createDevSimulationProvider = () => {
  if (env.isProduction) {
    throw new ApiError(503, 'Simulated payments are strictly disabled in production');
  }

  const secret = getSimSecret();
  const orderStore = new Map();

  const sign = (orderId, paymentId) =>
    crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');

  return {
    name: 'dev_simulation',
    isSimulated: true,
    getPublicConfig: () => ({
      provider: 'dev_simulation',
      isSimulated: true,
      keyId: 'sim_dev_key',
    }),

    async createOrder({ amountInPaise, currency = 'INR', receipt }) {
      const providerOrderId = `sim_order_${crypto.randomBytes(6).toString('hex')}`;
      orderStore.set(providerOrderId, { amountInPaise, currency, receipt });

      return {
        providerOrderId,
        amountInPaise,
        currency,
        status: 'created',
      };
    },

    generateSimulationCredentials({ orderId, paymentId }) {
      if (env.isProduction) {
        throw new ApiError(503, 'Simulated payments are strictly disabled in production');
      }
      const nextPaymentId = paymentId || `sim_pay_${crypto.randomBytes(6).toString('hex')}`;
      return {
        orderId,
        paymentId: nextPaymentId,
        signature: sign(orderId, nextPaymentId),
      };
    },

    verifyPaymentSignature({ orderId, paymentId, signature }) {
      if (env.isProduction) return false;
      if (!orderId || !paymentId || !signature) return false;
      return timingSafeHexEqual(sign(orderId, paymentId), signature);
    },

    async fetchPayment(paymentId, { orderId, expectedAmountInPaise } = {}) {
      const stored = orderId ? orderStore.get(orderId) : null;
      return {
        providerPaymentId: paymentId,
        providerOrderId: orderId,
        amountInPaise: stored?.amountInPaise ?? expectedAmountInPaise,
        currency: stored?.currency || 'INR',
        status: 'captured',
        method: 'dev_simulation',
        captured: true,
        errorDescription: '',
      };
    },

    verifyWebhookSignature({ rawBody, signature }) {
      if (env.isProduction || !rawBody || !signature) return false;
      const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
      const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
      return timingSafeHexEqual(expected, signature);
    },

    async refundPayment({ amountInPaise }) {
      return {
        refundId: `sim_rfnd_${crypto.randomBytes(6).toString('hex')}`,
        amountInPaise,
        status: 'processed',
      };
    },
  };
};

