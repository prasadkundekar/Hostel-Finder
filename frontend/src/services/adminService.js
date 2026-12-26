import api from './api';

export const adminService = {
  getAnalytics: () => api.get('/admin/analytics'),
  getActivity: () => api.get('/admin/activity'),
  getAuditLogs: (params) => api.get('/admin/audit-logs', { params }),
  updateUserStatus: (id, isActive, reason) =>
    api.patch(`/admin/users/${id}/status`, { isActive, ...(reason ? { reason } : {}) }),
  moderateHostel: (id, data) => api.patch(`/admin/hostels/${id}/moderate`, data),
  getReviews: (params) => api.get('/admin/reviews', { params }),
  deleteReview: (id, reason) =>
    api.delete(`/admin/reviews/${id}`, { data: reason ? { reason } : {} }),
};

