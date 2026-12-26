import * as adminService from '../services/adminService.js';
import { sendSuccess } from '../utils/apiResponse.js';

export const getAnalytics = async (_req, res, next) => {
  try {
    const analytics = await adminService.getPlatformAnalytics();
    return sendSuccess(res, { data: { analytics } });
  } catch (error) {
    return next(error);
  }
};

export const getActivity = async (_req, res, next) => {
  try {
    const activity = await adminService.getPlatformActivity();
    return sendSuccess(res, { data: { activity } });
  } catch (error) {
    return next(error);
  }
};

export const getAuditLogs = async (req, res, next) => {
  try {
    const result = await adminService.listAdminAuditLogs(req.query);
    return sendSuccess(res, { data: result });
  } catch (error) {
    return next(error);
  }
};

export const updateUserStatus = async (req, res, next) => {
  try {
    const user = await adminService.updateUserAccountStatus(req.user, req.params.id, req.body);
    return sendSuccess(res, {
      message: `User account ${user.isActive ? 'activated' : 'suspended'}`,
      data: { user },
    });
  } catch (error) {
    return next(error);
  }
};

export const moderateHostel = async (req, res, next) => {
  try {
    const hostel = await adminService.moderateHostel(req.user, req.params.id, req.body);
    return sendSuccess(res, {
      message: 'Hostel moderation updated',
      data: { hostel },
    });
  } catch (error) {
    return next(error);
  }
};

export const getReviews = async (req, res, next) => {
  try {
    const result = await adminService.listAllReviewsAdmin(req.query);
    return sendSuccess(res, { data: result });
  } catch (error) {
    return next(error);
  }
};

export const deleteReview = async (req, res, next) => {
  try {
    await adminService.deleteReviewAdmin(req.user, req.params.id, req.body?.reason);
    return sendSuccess(res, { message: 'Review removed by moderator' });
  } catch (error) {
    return next(error);
  }
};

