import api from './api';

export const ownerService = {
  getAnalytics: () => api.get('/owner/analytics'),
  getHostels: (params) => api.get('/owner/hostels', { params }),
  updateAvailability: (id, data) => api.patch(`/owner/hostels/${id}/availability`, data),
  uploadImages: (files) => {
    const formData = new FormData();
    Array.from(files).forEach((file) => formData.append('images', file));
    return api.post('/owner/uploads', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  deleteImage: (url) => api.delete('/owner/uploads', { data: { url } }),
  getBookings: (params) => api.get('/owner/bookings', { params }),
  getReviews: (params) => api.get('/owner/reviews', { params }),
  replyToReview: (reviewId, comment) => api.post(`/owner/reviews/${reviewId}/reply`, { comment }),
};

