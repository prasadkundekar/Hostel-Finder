import api from './api';

export const paymentService = {
  createOrder: (bookingId) => api.post('/payments/orders', { bookingId }),
  verify: (data) => api.post('/payments/verify', data),
  fail: (data) => api.post('/payments/fail', data),
  devSimulate: (data) => api.post('/payments/dev-simulate', data),
  getForBooking: (bookingId) => api.get(`/payments/booking/${bookingId}`),
  getMy: () => api.get('/payments/my'),
};

