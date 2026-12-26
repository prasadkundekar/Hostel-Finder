import * as ownerService from '../services/ownerService.js';
import * as storageService from '../services/storageService.js';
import Hostel from '../models/Hostel.js';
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

export const uploadImages = async (req, res, next) => {
  try {
    const stored = await storageService.storeHostelImages(req.files);
    const images = stored.map((item) => item.url);
    return sendSuccess(res, {
      statusCode: 201,
      message: `${images.length} image(s) uploaded successfully`,
      data: { images, files: stored },
    });
  } catch (error) {
    return next(error);
  }
};

export const deleteUploadedImage = async (req, res, next) => {
  try {
    const { url } = req.body;
    const ownerConflict = await Hostel.findOne({
      images: url,
      ...(req.user.role === 'admin' ? {} : { owner: { $ne: req.user._id } }),
    });
    if (ownerConflict) {
      throw new ApiError(403, 'Not authorized to delete an image attached to another property');
    }

    const deleted = await storageService.deleteStoredImage({ url });
    return sendSuccess(res, {
      message: deleted ? 'Image deleted' : 'Image already removed',
      data: { deleted },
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

