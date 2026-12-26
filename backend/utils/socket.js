import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import User from '../models/User.js';
import logger from './logger.js';

let ioInstance = null;

export const getUserRoom = (userId) => `user:${userId.toString()}`;

export const initSocketServer = (httpServer) => {
  if (ioInstance) return ioInstance;

  ioInstance = new Server(httpServer, {
    cors: {
      origin: env.corsOrigins,
      credentials: true,
    },
  });

  ioInstance.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const bearerToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';
      const token = socket.handshake.auth?.token || bearerToken;

      if (!token) {
        return next(new Error('Authentication token required'));
      }

      const decoded = jwt.verify(token, env.jwtSecret);
      if (decoded.typ && decoded.typ !== 'access') {
        return next(new Error('Invalid token type'));
      }

      const user = await User.findById(decoded.id).select('_id role tokenVersion isActive');
      if (!user || user.isActive === false) {
        return next(new Error('Account unavailable'));
      }

      const currentVersion = user.tokenVersion || 0;
      if (decoded.tv !== undefined && decoded.tv !== currentVersion) {
        return next(new Error('Session invalidated'));
      }

      socket.data.userId = user._id.toString();
      socket.data.role = user.role;
      return next();
    } catch {
      return next(new Error('Unauthorized socket connection'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const room = getUserRoom(socket.data.userId);
    socket.join(room);
    logger.info('Socket client connected', { userId: socket.data.userId, socketId: socket.id });
  });

  return ioInstance;
};

export const emitUserNotification = (userId, notification) => {
  if (!ioInstance || !userId || !notification) return false;
  ioInstance.to(getUserRoom(userId)).emit('notification:new', notification);
  return true;
};

export const emitNotificationsSynced = (userId, unreadCount = 0) => {
  if (!ioInstance || !userId) return false;
  ioInstance.to(getUserRoom(userId)).emit('notification:synced', { unreadCount });
  return true;
};

export const closeSocketServer = async () => {
  if (!ioInstance) return;
  await new Promise((resolve) => ioInstance.close(resolve));
  ioInstance = null;
};

export const getSocketInstance = () => ioInstance;

