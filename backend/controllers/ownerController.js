import * as ownerService from '../services/ownerService.js';
import { sendSuccess } from '../utils/apiResponse.js';
import ApiError from '../utils/apiError.js';

export const getAnalytics = async (req, res, next) => {
  try {
    const analytics = await ownerService.getOwnerAnalytics(req.user);
    return sendSuccess(res, { data: analytics });
  } catch (error) {
    return next(error);
  }
};

export const getMyHostels = async (req, res, next) => {
  try {
    const result = await ownerService.listOwnerHostels(req.user, req.query);
    return sendSuccess(res, { data: result });
  } catch (error) {
    return next(error);
  }
};

export const updateAvailability = async (req, res, next) => {
  try {
    const hostel = await ownerService.updateHostelAvailability(req.user, req.params.id, req.body);
    return sendSuccess(res, {
      message: 'Room inventory updated successfully',
      data: { hostel },
    });
  } catch (error) {
    return next(error);
  }
};

export const uploadImages = (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      throw new ApiError(400, 'Please select at least one image to upload');
    }
    const images = req.files.map((file) => `/uploads/hostels/${file.filename}`);
    return sendSuccess(res, {
      statusCode: 201,
      message: `${images.length} image(s) uploaded successfully`,
      data: { images },
    });
  } catch (error) {
    return next(error);
  }
};

export const getMyBookings = async (req, res, next) => {
  try {
    const result = await ownerService.listOwnerBookings(req.user, req.query);
    return sendSuccess(res, { data: result });
  } catch (error) {
    return next(error);
  }
};

export const getMyReviews = async (req, res, next) => {
  try {
    const result = await ownerService.listOwnerReviews(req.user, req.query);
    return sendSuccess(res, { data: result });
  } catch (error) {
    return next(error);
  }
};

export const replyToReview = async (req, res, next) => {
  try {
    const review = await ownerService.replyToHostelReview(req.user, req.params.reviewId, req.body);
    return sendSuccess(res, {
      message: 'Reply posted successfully',
      data: { review },
    });
  } catch (error) {
    return next(error);
  }
};

