import Notification from '../models/Notification.js';
import ApiError from '../utils/apiError.js';
import { emitNotificationsSynced } from '../utils/socket.js';

export const getUserNotifications = async (userId) => {
  const [notifications, unreadCount] = await Promise.all([
    Notification.find({ user: userId }).sort('-createdAt').limit(50),
    Notification.countDocuments({ user: userId, read: false }),
  ]);

  return { notifications, unreadCount };
};

export const markNotificationAsRead = async (userId, notificationId) => {
  const notification = await Notification.findById(notificationId);
  if (!notification) {
    throw new ApiError(404, 'Notification not found');
  }

  if (notification.user.toString() !== userId.toString()) {
    throw new ApiError(403, 'Not authorized to access this notification');
  }

  if (!notification.read) {
    notification.read = true;
    await notification.save();
    const unreadCount = await Notification.countDocuments({ user: userId, read: false });
    emitNotificationsSynced(userId, unreadCount);
  }

  return notification;
};

export const markAllNotificationsAsRead = async (userId) => {
  await Notification.updateMany({ user: userId, read: false }, { read: true });
  emitNotificationsSynced(userId, 0);
};

export const deleteNotification = async (userId, notificationId) => {
  const notification = await Notification.findById(notificationId);
  if (!notification) {
    throw new ApiError(404, 'Notification not found');
  }

  if (notification.user.toString() !== userId.toString()) {
    throw new ApiError(403, 'Not authorized to delete this notification');
  }

  await Notification.findByIdAndDelete(notificationId);
  const unreadCount = await Notification.countDocuments({ user: userId, read: false });
  emitNotificationsSynced(userId, unreadCount);
};

export const clearAllNotifications = async (userId) => {
  await Notification.deleteMany({ user: userId });
  emitNotificationsSynced(userId, 0);
};

