import api from './api';

export const bookingService = {
  // User operations
  create: (data, idempotencyKey) =>
    api.post(
      '/bookings',
      data,
      idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined
    ),
  getMy: () => api.get('/bookings/my'),
  getOne: (id) => api.get(`/bookings/${id}`),
  cancel: (id, reason) => api.put(`/bookings/${id}/cancel`, reason ? { reason } : {}),

  // Owner & Admin lifecycle
  updateStatus: (id, status, reason) =>
    api.patch(`/bookings/${id}/status`, { status, ...(reason ? { reason } : {}) }),

  // Admin operations
  getAll: (params) => api.get('/bookings', { params }),
  getStats: () => api.get('/bookings/stats'),
};
