import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const hasEdge = process.platform === 'win32' && fs.existsSync(EDGE_PATH);
const cachedMongoDir = path.resolve(__dirname, '../backend/node_modules/.cache/mongodb-memory-server');
const cachedMongoBinary = path.join(cachedMongoDir, 'mongod-x64-win32-8.2.6.exe');
const hasCachedMongo = fs.existsSync(cachedMongoBinary);

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  timeout: 120000,
  expect: {
    timeout: 15000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://localhost:4173',
    actionTimeout: 15000,
    trace: 'retain-on-failure',
    ...(hasEdge ? { channel: 'msedge' } : {}),
  },
  webServer: [
    {
      command: 'node server.js',
      cwd: '../backend',
      url: 'http://127.0.0.1:5055/api/ready',
      reuseExistingServer: false,
      timeout: 60000,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        PORT: '5055',
        MONGODB_URI: 'mongodb://127.0.0.1:27099/hostelhub_e2e_isolated',
        ALLOW_IN_MEMORY_DB: 'true',
        CORS_ORIGINS: 'http://localhost:4173',
        CLIENT_URL: 'http://localhost:4173',
        ALLOW_PAYMENT_SIMULATION: 'true',
        JWT_SECRET: 'e2e_isolated_jwt_secret_at_least_32_characters_long',
        REFRESH_TOKEN_SECRET: 'e2e_isolated_refresh_secret_at_least_32_chars_long',
        SMTP_HOST: '',
        RAZORPAY_KEY_ID: '',
        RAZORPAY_KEY_SECRET: '',
        CLOUDINARY_CLOUD_NAME: '',
        MONGOMS_DOWNLOAD_DIR: cachedMongoDir,
        ...(hasCachedMongo ? { MONGOMS_SYSTEM_BINARY: cachedMongoBinary } : {}),
      },
    },
    {
      command: 'npm run build && npx vite preview --port 4173 --strictPort',
      cwd: '.',
      url: 'http://localhost:4173',
      reuseExistingServer: false,
      timeout: 120000,
      env: {
        ...process.env,
        VITE_API_PROXY_TARGET: 'http://127.0.0.1:5055',
      },
    },
  ],
});

