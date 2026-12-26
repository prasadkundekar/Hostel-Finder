import mongoose from 'mongoose';
import { emitUserNotification } from '../utils/socket.js';

const notificationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      required: true,
      enum: ['booking_confirmed', 'booking_cancelled', 'review_reply', 'system', 'promotion'],
    },
    title: {
      type: String,
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    read: {
      type: Boolean,
      default: false,
    },
    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({ user: 1, read: 1, createdAt: -1 });

notificationSchema.post('save', function (doc) {
  emitUserNotification(doc.user, doc.toObject());
});

const Notification = mongoose.model('Notification', notificationSchema);
export default Notification;
