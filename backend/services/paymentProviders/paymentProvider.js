import env from '../../config/env.js';
import ApiError from '../../utils/apiError.js';
import { createRazorpayProvider } from './razorpayProvider.js';
import { createDevSimulationProvider } from './devSimulationProvider.js';

let cachedProvider = null;
let testProviderOverride = null;

export const getPaymentProvider = () => {
  if (env.isTest && testProviderOverride) {
    return testProviderOverride;
  }

  if (cachedProvider) {
    return cachedProvider;
  }

  if (env.razorpay.enabled) {
    cachedProvider = createRazorpayProvider({
      keyId: env.razorpay.keyId,
      keySecret: env.razorpay.keySecret,
      webhookSecret: env.razorpay.webhookSecret,
    });
    return cachedProvider;
  }

  if (!env.isProduction && env.razorpay.allowSimulation) {
    cachedProvider = createDevSimulationProvider();
    return cachedProvider;
  }

  throw new ApiError(
    503,
    'Payment gateway is not configured. Please contact an administrator.'
  );
};

export const resetPaymentProvider = () => {
  cachedProvider = null;
};

export const setPaymentProviderForTests = (provider) => {
  if (!env.isTest) return;
  testProviderOverride = provider || null;
  cachedProvider = null;
};

