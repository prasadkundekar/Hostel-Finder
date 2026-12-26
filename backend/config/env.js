import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const ALLOWED_NODE_ENVS = ['development', 'test', 'production'];
const ALLOWED_SAMESITE = ['lax', 'strict', 'none'];

const parseInteger = (value, fallback, name, { min = 1, max = 65535 } = {}) => {
  if (value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid environment variable ${name}: expected integer between ${min} and ${max}`);
  }
  return parsed;
};

const parseBoolean = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw new Error(`Invalid boolean environment variable value: "${value}"`);
};

const parseCorsOrigins = (raw, nodeEnv) => {
  const defaults = ['http://localhost:5173', 'http://localhost:3000'];
  if (!raw || raw.trim() === '') {
    if (nodeEnv === 'production') {
      throw new Error('CORS_ORIGINS environment variable is required in production');
    }
    return defaults;
  }

  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.includes('*')) {
    throw new Error('CORS_ORIGINS must not contain wildcard "*" when credentials are enabled');
  }

  return origins;
};

const validateEnv = () => {
  const nodeEnv = process.env.NODE_ENV || 'development';
  if (!ALLOWED_NODE_ENVS.includes(nodeEnv)) {
    throw new Error(`Invalid NODE_ENV "${nodeEnv}". Expected one of: ${ALLOWED_NODE_ENVS.join(', ')}`);
  }

  const port = parseInteger(process.env.PORT, 5000, 'PORT', { min: 1, max: 65535 });

  const mongodbUri = process.env.MONGODB_URI?.trim() || (nodeEnv === 'production' ? '' : 'mongodb://localhost:27017/hostel-finder');
  if (!mongodbUri) {
    throw new Error('MONGODB_URI environment variable is required in production');
  }

  const jwtSecret = process.env.JWT_SECRET?.trim();
  if (!jwtSecret) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  if (nodeEnv === 'production' && (jwtSecret.length < 32 || jwtSecret === 'your_jwt_secret_here')) {
    throw new Error('JWT_SECRET must be at least 32 characters and not a placeholder in production');
  }
  if (nodeEnv !== 'production' && (jwtSecret.length < 16 || jwtSecret === 'your_jwt_secret_here')) {
    console.warn('⚠️  [Config] Weak or placeholder JWT_SECRET detected in development mode. Replace before deploying.');
  }

  let refreshTokenSecret = process.env.REFRESH_TOKEN_SECRET?.trim();
  if (!refreshTokenSecret) {
    if (nodeEnv === 'production') {
      throw new Error('REFRESH_TOKEN_SECRET environment variable is required in production');
    }
    refreshTokenSecret = crypto.createHmac('sha256', jwtSecret).update('hostelhub-dev-refresh-secret').digest('hex');
  } else if (nodeEnv === 'production' && (refreshTokenSecret.length < 32 || refreshTokenSecret === jwtSecret)) {
    throw new Error('REFRESH_TOKEN_SECRET must be at least 32 characters and distinct from JWT_SECRET in production');
  }

  const accessTokenExpire = process.env.ACCESS_TOKEN_EXPIRE?.trim() || '15m';
  const jwtExpire = process.env.JWT_EXPIRE?.trim() || accessTokenExpire;
  const refreshTokenExpireDays = parseInteger(
    process.env.REFRESH_TOKEN_EXPIRE_DAYS,
    7,
    'REFRESH_TOKEN_EXPIRE_DAYS',
    { min: 1, max: 90 }
  );

  const corsOrigins = parseCorsOrigins(process.env.CORS_ORIGINS, nodeEnv);
  const clientUrl = process.env.CLIENT_URL?.trim() || corsOrigins[0] || 'http://localhost:5173';

  const cookieSameSite = (process.env.COOKIE_SAMESITE?.trim() || 'lax').toLowerCase();
  if (!ALLOWED_SAMESITE.includes(cookieSameSite)) {
    throw new Error(`Invalid COOKIE_SAMESITE "${cookieSameSite}". Expected one of: ${ALLOWED_SAMESITE.join(', ')}`);
  }

  const allowInMemoryDb = nodeEnv === 'production'
    ? false
    : parseBoolean(process.env.ALLOW_IN_MEMORY_DB, true);
  const pendingBookingTtlMinutes = parseInteger(
    process.env.PENDING_BOOKING_TTL_MINUTES,
    30,
    'PENDING_BOOKING_TTL_MINUTES',
    { min: 1, max: 1440 }
  );

  const smtpHost = process.env.SMTP_HOST?.trim() || '';
  const smtpPort = parseInteger(process.env.SMTP_PORT, 587, 'SMTP_PORT', { min: 1, max: 65535 });
  const smtpSecure = parseBoolean(process.env.SMTP_SECURE, smtpPort === 465);
  const smtpUser = process.env.SMTP_USER?.trim() || '';
  const smtpPass = process.env.SMTP_PASS?.trim() || '';
  const emailFrom = process.env.EMAIL_FROM?.trim() || 'HostelHub <no-reply@hostelhub.in>';

  const razorpayKeyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  const razorpayWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '';
  const allowPaymentSimulation =
    nodeEnv === 'production'
      ? false
      : parseBoolean(process.env.ALLOW_PAYMENT_SIMULATION, true);

  const cloudinaryCloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const cloudinaryApiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const cloudinaryApiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  const cloudinaryFolder = process.env.CLOUDINARY_FOLDER?.trim() || 'hostelhub/hostels';

  return Object.freeze({
    nodeEnv,
    isProduction: nodeEnv === 'production',
    isDevelopment: nodeEnv === 'development',
    isTest: nodeEnv === 'test',
    port,
    mongodbUri,
    jwtSecret,
    jwtExpire,
    accessTokenExpire,
    refreshTokenSecret,
    refreshTokenExpireDays,
    corsOrigins,
    clientUrl,
    cookieSameSite,
    allowInMemoryDb,
    pendingBookingTtlMinutes,
    smtp: Object.freeze({
      enabled: Boolean(smtpHost),
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      user: smtpUser,
      pass: smtpPass,
      from: emailFrom,
    }),
    razorpay: Object.freeze({
      enabled: Boolean(razorpayKeyId && razorpayKeySecret),
      keyId: razorpayKeyId,
      keySecret: razorpayKeySecret,
      webhookSecret: razorpayWebhookSecret,
      allowSimulation: allowPaymentSimulation,
    }),
    cloudinary: Object.freeze({
      enabled: Boolean(cloudinaryCloudName && cloudinaryApiKey && cloudinaryApiSecret),
      cloudName: cloudinaryCloudName,
      apiKey: cloudinaryApiKey,
      apiSecret: cloudinaryApiSecret,
      folder: cloudinaryFolder,
    }),
  });
};

const env = validateEnv();

export default env;
export { validateEnv };
