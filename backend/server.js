import http from 'http';
import env from './config/env.js';
import connectDB, { closeDB, mongoServer } from './config/db.js';
import { seedDatabase } from './services/seedService.js';
import { expireAbandonedPendingBookings } from './services/bookingService.js';
import { verifyEmailTransport } from './services/emailService.js';
import { initSocketServer, closeSocketServer } from './utils/socket.js';
import logger from './utils/logger.js';
import app from './app.js';

let server;
let bookingExpiryTimer;
let isShuttingDown = false;

const shutdown = async (signal, exitCode = 0) => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info(`Received ${signal}; starting graceful shutdown`);

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (bookingExpiryTimer) {
      clearInterval(bookingExpiryTimer);
      bookingExpiryTimer = null;
    }
    await closeSocketServer();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      logger.info('HTTP server closed');
    }
    await closeDB();
    logger.info('Database connections closed');
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (error) {
    logger.error('Error during graceful shutdown', { error: error.message });
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
};

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception', { error: error.message, stack: error.stack });
  shutdown('uncaughtException', 1);
});

const startServer = async () => {
  try {
    await connectDB();

    if (mongoServer) {
      logger.info('Auto-seeding in-memory database for development');
      await seedDatabase();
    }

    const httpServer = http.createServer(app);
    initSocketServer(httpServer);

    server = httpServer.listen(env.port, () => {
      logger.info('HostelHub API listening', {
        port: env.port,
        env: env.nodeEnv,
        healthUrl: `http://localhost:${env.port}/api/health`,
        readyUrl: `http://localhost:${env.port}/api/ready`,
      });
    });

    await verifyEmailTransport();

    const EXPIRY_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
    bookingExpiryTimer = setInterval(() => {
      expireAbandonedPendingBookings()
        .then((res) => {
          if (res.expiredCount > 0) {
            logger.info('Expired abandoned pending bookings', res);
          }
        })
        .catch((err) => {
          logger.warn('Pending booking expiration sweep failed', { error: err.message });
        });
    }, EXPIRY_SWEEP_INTERVAL_MS);
    bookingExpiryTimer.unref();
  } catch (error) {
    logger.error('Failed to start server', { error: error.message });
    process.exit(1);
  }
};

startServer();
