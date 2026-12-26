import mongoose from 'mongoose';
import logger from './logger.js';

let loggedStandaloneFallback = false;

const isTransactionUnsupportedError = (error) => {
  if (!error) return false;
  if (error.code === 20 || error.codeName === 'IllegalOperation') return true;
  const msg = String(error.message || '');
  return (
    msg.includes('Transaction numbers are only allowed on a replica set') ||
    msg.includes('This MongoDB deployment does not support retryable writes') ||
    msg.includes('sessions are not supported')
  );
};

/**
 * Runs `work(session)` inside a MongoDB ACID transaction when supported
 * (MongoDB Atlas / replica set). When running against a standalone local
 * instance or MongoMemoryServer in dev/test, automatically falls back to
 * executing `work(null)` using atomic conditional updates and rollback guards.
 */
export const runWithOptionalTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    if (isTransactionUnsupportedError(error)) {
      if (!loggedStandaloneFallback) {
        loggedStandaloneFallback = true;
        logger.warn(
          'MongoDB transactions require a replica set; using atomic conditional operations fallback.'
        );
      }
      return work(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
};

