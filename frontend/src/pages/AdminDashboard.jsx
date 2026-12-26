import { useState, useEffect, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  HiOutlineViewGrid,
  HiOutlineHome,
  HiOutlineUsers,
  HiOutlineCalendar,
  HiOutlineChevronLeft,
  HiOutlineBadgeCheck,
  HiOutlineSearch,
  HiOutlineStar,
  HiOutlineClipboardList,
  HiStar,
} from 'react-icons/hi';
import { hostelService, bookingService, userService, adminService } from '../services';
import { Card, Badge, Button, ConfirmModal, EmptyState, Modal } from '../components/common';
import toast from 'react-hot-toast';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const adminLinks = [
  { path: '/admin', tab: 'overview', label: 'Analytics', icon: HiOutlineViewGrid },
  { path: '/admin/hostels', tab: 'hostels', label: 'Hostels', icon: HiOutlineHome },
  { path: '/admin/owners', tab: 'owners', label: 'Owner Requests', icon: HiOutlineBadgeCheck },
  { path: '/admin/users', tab: 'users', label: 'Users', icon: HiOutlineUsers },
  { path: '/admin/bookings', tab: 'bookings', label: 'Bookings', icon: HiOutlineCalendar },
  { path: '/admin/reviews', tab: 'reviews', label: 'Reviews', icon: HiOutlineStar },
  { path: '/admin/audit', tab: 'audit', label: 'Audit Logs', icon: HiOutlineClipboardList },
];

const getInitialTab = (pathname) => {
  if (pathname.includes('hostels')) return 'hostels';
  if (pathname.includes('owners')) return 'owners';
  if (pathname.includes('users')) return 'users';
  if (pathname.includes('bookings')) return 'bookings';
  if (pathname.includes('reviews')) return 'reviews';
  if (pathname.includes('audit')) return 'audit';
  return 'overview';
};

const hostelBadgeVariants = { active: 'success', pending: 'warning', inactive: 'danger' };
const bookingBadgeVariants = {
  pending: 'warning',
  confirmed: 'success',
  cancelled: 'danger',
  completed: 'info',
};

const AdminDashboard = () => {
  const location = useLocation();
  const [analytics, setAnalytics] = useState(null);
  const [hostels, setHostels] = useState([]);
  const [users, setUsers] = useState([]);
  const [ownerApps, setOwnerApps] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState(() => getInitialTab(location.pathname));
  const [searchTerm, setSearchTerm] = useState('');
  const [hostelStatusFilter, setHostelStatusFilter] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [ownerStatusFilter, setOwnerStatusFilter] = useState('pending');
  const [bookingStatusFilter, setBookingStatusFilter] = useState('');

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [submittingReject, setSubmittingReject] = useState(false);

  const loadAdminData = useCallback((nextOwnerStatus = ownerStatusFilter) => {
    return Promise.all([
      adminService.getAnalytics(),
      hostelService.adminGetAll({ limit: 100 }),
      userService.getAll({ limit: 100 }),
      bookingService.getAll({ limit: 100 }),
      userService.getOwnerApplications({ status: nextOwnerStatus }),
      adminService.getReviews({ limit: 100 }),
      adminService.getAuditLogs({ limit: 50 }),
    ]).then(([aRes, hRes, uRes, bRes, oRes, rRes, logRes]) => {
      setAnalytics(aRes.data.analytics || null);
      setHostels(hRes.data.hostels || []);
      setUsers(uRes.data.users || []);
      setBookings(bRes.data.bookings || []);
      setOwnerApps(oRes.data.applications || []);
      setReviews(rRes.data.reviews || []);
      setAuditLogs(logRes.data.logs || []);
    });
  }, [ownerStatusFilter]);

  useEffect(() => {
    let active = true;
    loadAdminData()
      .catch((err) => {
        if (active) {
          toast.error(err.response?.data?.message || 'Failed to load admin console');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAdminData]);

  const handleModerateHostel = async (id, patch) => {
    try {
      await adminService.moderateHostel(id, patch);
      toast.success('Hostel moderation updated');
      await loadAdminData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to moderate hostel');
    }
  };

  const handleOwnerReview = async (id, status, reason) => {
    try {
      await userService.reviewOwnerApplication(id, status, reason);
      toast.success(`Owner application ${status}`);
      await loadAdminData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to review application');
    }
  };

  const handleToggleUserStatus = async (userObj) => {
    try {
      await adminService.updateUserStatus(userObj._id, userObj.isActive === false);
      toast.success(userObj.isActive === false ? 'Account activated' : 'Account suspended');
      await loadAdminData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update user status');
    }
  };

  const handleBookingTransition = async (bookingId, status) => {
    try {
      await bookingService.updateStatus(bookingId, status);
      toast.success(`Booking updated to ${status}`);
      await loadAdminData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update booking');
    }
  };

  const confirmDeleteEntity = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === 'user') {
        await userService.remove(deleteTarget.item._id);
        toast.success('User deleted');
      } else if (deleteTarget.kind === 'hostel') {
        await hostelService.remove(deleteTarget.item._id);
        toast.success('Hostel deleted');
      } else if (deleteTarget.kind === 'review') {
        await adminService.deleteReview(deleteTarget.item._id, 'Removed by platform moderator');
        toast.success('Review deleted');
      }
      setDeleteTarget(null);
      await loadAdminData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Delete operation failed');
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmRejectOwner = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setSubmittingReject(true);
    try {
      await handleOwnerReview(rejectTarget._id, 'rejected', rejectReason);
      setRejectTarget(null);
      setRejectReason('');
    } finally {
      setSubmittingReject(false);
    }
  };

  const q = searchTerm.trim().toLowerCase();
  const filteredHostels = hostels.filter(
    (h) =>
      (!hostelStatusFilter || h.status === hostelStatusFilter) &&
      (!q || h.name?.toLowerCase().includes(q) || h.address?.city?.toLowerCase().includes(q))
  );
  const filteredUsers = users.filter(
    (u) =>
      (!userRoleFilter || u.role === userRoleFilter) &&
      (!q || u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q))
  );
  const filteredBookings = bookings.filter(
    (b) =>
      (!bookingStatusFilter || b.status === bookingStatusFilter) &&
      (!q ||
        b.bookingReference?.toLowerCase().includes(q) ||
        b.user?.name?.toLowerCase().includes(q) ||
        b.hostel?.name?.toLowerCase().includes(q))
  );
  const filteredReviews = reviews.filter(
    (r) =>
      !q ||
      r.comment?.toLowerCase().includes(q) ||
      r.hostel?.name?.toLowerCase().includes(q) ||
      r.user?.name?.toLowerCase().includes(q)
  );

  if (loading) {
    return (
      <div className="min-h-screen pt-20 bg-surface-50 dark:bg-surface-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="h-9 w-56 skeleton rounded-xl" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-28 skeleton rounded-2xl" />
            ))}
          </div>
          <div className="h-72 skeleton rounded-2xl" />
        </div>
      </div>
    );
  }

  const maxRev = Math.max(1, ...(analytics?.monthlyBookings || []).map((m) => Number(m.revenue) || 0));
  const maxGrowth = Math.max(1, ...(analytics?.userGrowth || []).map((m) => Number(m.users) || 0));

  return (
    <div className="min-h-screen pt-20 pb-16 bg-surface-50 dark:bg-surface-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <Link
              to="/dashboard"
              aria-label="Back to dashboard"
              className="p-2 rounded-xl border border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900 hover:bg-surface-50"
            >
              <HiOutlineChevronLeft className="w-5 h-5" />
            </Link>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
                Administration Console
              </h1>
              <p className="text-sm text-surface-500">
                Platform analytics, user &amp; owner governance, listing/review moderation, and audit logs.
              </p>
            </div>
          </div>

          {['hostels', 'users', 'bookings', 'reviews'].includes(activeTab) && (
            <div className="relative w-full sm:w-64">
              <HiOutlineSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`Search ${activeTab}...`}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-sm focus:border-primary-600 focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex gap-2 mb-6 overflow-x-auto pb-1">
          {adminLinks.map(({ path, tab, label, icon: Icon }) => (
            <button
              key={path}
              type="button"
              onClick={() => {
                setActiveTab(tab);
                setSearchTerm('');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors ${
                activeTab === tab
                  ? 'bg-primary-600 border-primary-600 text-white shadow-xs'
                  : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-800 text-surface-700 dark:text-surface-200 hover:bg-surface-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
              {tab === 'owners' && (analytics?.users?.pendingOwners || 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-xs leading-none">
                  {analytics.users.pendingOwners}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* TAB 1: OVERVIEW & ANALYTICS */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Card padding="p-5">
                <p className="text-xs font-medium text-surface-500 mb-1">Total Users</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
                  {analytics?.users?.total || 0}
                </p>
                <p className="text-xs text-surface-500 mt-1">
                  {analytics?.users?.students || 0} students · {analytics?.users?.owners || 0} owners
                </p>
              </Card>
              <Card padding="p-5">
                <p className="text-xs font-medium text-surface-500 mb-1">Properties</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
                  {analytics?.hostels?.total || 0}
                </p>
                <p className="text-xs text-surface-500 mt-1">
                  {analytics?.hostels?.active || 0} active · {analytics?.hostels?.pending || 0} pending
                </p>
              </Card>
              <Card padding="p-5">
                <p className="text-xs font-medium text-surface-500 mb-1">Paid Revenue</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
                  ₹{Number(analytics?.revenue?.totalPaid || 0).toLocaleString()}
                </p>
                <p className="text-xs text-surface-500 mt-1">
                  ₹{Number(analytics?.revenue?.pending || 0).toLocaleString()} pending
                </p>
              </Card>
              <Card padding="p-5">
                <p className="text-xs font-medium text-surface-500 mb-1">Bookings &amp; Reviews</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
                  {analytics?.bookings?.total || 0}
                </p>
                <p className="text-xs text-surface-500 mt-1">
                  {analytics?.reviews?.total || 0} reviews · {analytics?.bookings?.confirmed || 0} active
                </p>
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <h2 className="font-display font-bold text-base text-surface-900 dark:text-white mb-4">
                  Monthly Bookings &amp; Revenue (6 Months)
                </h2>
                {analytics?.monthlyBookings?.length ? (
                  <div className="space-y-3">
                    {analytics.monthlyBookings.map((m) => (
                      <div key={`${m.year}-${m.month}`} className="space-y-1">
                        <div className="flex justify-between text-xs font-medium">
                          <span>
                            {MONTH_NAMES[(m.month || 1) - 1]} {m.year} ({m.bookings} bookings)
                          </span>
                          <span className="font-bold">₹{Number(m.revenue || 0).toLocaleString()}</span>
                        </div>
                        <div className="h-2.5 rounded-full bg-surface-100 dark:bg-surface-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary-600"
                            style={{ width: `${Math.max(4, Math.round(((m.revenue || 0) / maxRev) * 100))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-surface-500 py-6 text-center">No booking metrics yet.</p>
                )}
              </Card>

              <Card>
                <h2 className="font-display font-bold text-base text-surface-900 dark:text-white mb-4">
                  User Registration Growth
                </h2>
                {analytics?.userGrowth?.length ? (
                  <div className="space-y-3">
                    {analytics.userGrowth.map((u) => (
                      <div key={`${u.year}-${u.month}`} className="space-y-1">
                        <div className="flex justify-between text-xs font-medium">
                          <span>
                            {MONTH_NAMES[(u.month || 1) - 1]} {u.year}
                          </span>
                          <span className="font-bold">{u.users} new users</span>
                        </div>
                        <div className="h-2.5 rounded-full bg-surface-100 dark:bg-surface-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{ width: `${Math.max(8, Math.round(((u.users || 0) / maxGrowth) * 100))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-surface-500 py-6 text-center">No user signups recorded yet.</p>
                )}
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <h2 className="font-display font-bold text-base text-surface-900 dark:text-white mb-4">
                  Pending Hostel Approvals
                </h2>
                <div className="space-y-3">
                  {hostels
                    .filter((h) => h.status === 'pending')
                    .slice(0, 5)
                    .map((h) => (
                      <div
                        key={h._id}
                        className="flex items-center justify-between gap-3 py-2.5 border-b border-surface-100 dark:border-surface-800 last:border-0"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-surface-900 dark:text-white truncate">
                            {h.name}
                          </p>
                          <p className="text-xs text-surface-500">{h.address?.city}</p>
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => handleModerateHostel(h._id, { status: 'active', isVerified: true })}
                          >
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => handleModerateHostel(h._id, { status: 'inactive' })}
                          >
                            Reject
                          </Button>
                        </div>
                      </div>
                    ))}
                  {hostels.filter((h) => h.status === 'pending').length === 0 && (
                    <p className="text-sm text-surface-500 text-center py-6">No pending hostels</p>
                  )}
                </div>
              </Card>

              <Card>
                <h2 className="font-display font-bold text-base text-surface-900 dark:text-white mb-4">
                  Recent Admin Activity
                </h2>
                <div className="space-y-3">
                  {auditLogs.slice(0, 5).map((log) => (
                    <div
                      key={log._id}
                      className="flex items-start justify-between gap-3 py-2 border-b border-surface-100 dark:border-surface-800 last:border-0 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-surface-900 dark:text-white">{log.summary}</p>
                        <p className="text-surface-500 mt-0.5">
                          By {log.admin?.name || 'Admin'} · {log.action}
                        </p>
                      </div>
                      <span className="text-surface-400 shrink-0">
                        {new Date(log.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                  {auditLogs.length === 0 && (
                    <p className="text-sm text-surface-500 text-center py-6">No admin audit events yet.</p>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* TAB 2: HOSTELS MODERATION */}
        {activeTab === 'hostels' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {['', 'pending', 'active', 'inactive'].map((st) => (
                <button
                  key={st || 'all'}
                  type="button"
                  onClick={() => setHostelStatusFilter(st)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border capitalize ${
                    hostelStatusFilter === st
                      ? 'bg-primary-600 border-primary-600 text-white'
                      : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700'
                  }`}
                >
                  {st || 'All Hostels'}
                </button>
              ))}
            </div>

            <Card padding="p-0" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-50 dark:bg-surface-800/60 border-b border-surface-200 dark:border-surface-800">
                    <tr>
                      <th className="text-left p-4 font-semibold">Hostel</th>
                      <th className="text-left p-4 font-semibold">Owner</th>
                      <th className="text-left p-4 font-semibold">Type</th>
                      <th className="text-left p-4 font-semibold">Rating</th>
                      <th className="text-left p-4 font-semibold">Status</th>
                      <th className="text-left p-4 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                    {filteredHostels.map((h) => (
                      <tr key={h._id} className="hover:bg-surface-50/70 dark:hover:bg-surface-800/40">
                        <td className="p-4">
                          <Link
                            to={`/hostel/${h._id}`}
                            className="font-semibold text-surface-900 dark:text-white hover:text-primary-600"
                          >
                            {h.name}
                          </Link>
                          <span className="block text-xs text-surface-500">{h.address?.city}</span>
                        </td>
                        <td className="p-4 text-xs text-surface-500">{h.owner?.name || '—'}</td>
                        <td className="p-4 capitalize">{h.type === 'coed' ? 'Co-ed' : h.type}</td>
                        <td className="p-4">
                          <span className="inline-flex items-center gap-1 font-medium">
                            <HiStar className="w-4 h-4 text-amber-500" />
                            {h.rating?.toFixed(1) || '0.0'}
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="flex flex-wrap gap-1">
                            <Badge variant={hostelBadgeVariants[h.status] || 'secondary'} size="sm" className="capitalize">
                              {h.status}
                            </Badge>
                            {h.isFeatured && <Badge variant="primary" size="sm">Featured</Badge>}
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="flex flex-wrap gap-2">
                            {h.status !== 'active' && (
                              <Button
                                size="sm"
                                variant="success"
                                onClick={() => handleModerateHostel(h._id, { status: 'active', isVerified: true })}
                              >
                                Approve
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleModerateHostel(h._id, { isFeatured: !h.isFeatured })}
                            >
                              {h.isFeatured ? 'Unfeature' : 'Feature'}
                            </Button>
                            {h.status !== 'inactive' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleModerateHostel(h._id, { status: 'inactive' })}
                              >
                                Deactivate
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => setDeleteTarget({ kind: 'hostel', item: h })}
                            >
                              Delete
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}

        {/* TAB 3: OWNER APPLICATIONS */}
        {activeTab === 'owners' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {['pending', 'approved', 'rejected', 'all'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setOwnerStatusFilter(st);
                    loadAdminData(st).catch(() => {});
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border capitalize ${
                    ownerStatusFilter === st
                      ? 'bg-primary-600 border-primary-600 text-white'
                      : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <Card padding="p-0" className="overflow-hidden">
              {ownerApps.length === 0 ? (
                <EmptyState
                  icon={HiOutlineBadgeCheck}
                  title={`No ${ownerStatusFilter} owner applications`}
                  description="Property owner verification requests appear here."
                  className="border-0"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-surface-50 dark:bg-surface-800/60 border-b border-surface-200 dark:border-surface-800">
                      <tr>
                        <th className="text-left p-4 font-semibold">Applicant</th>
                        <th className="text-left p-4 font-semibold">Business Name</th>
                        <th className="text-left p-4 font-semibold">Status</th>
                        <th className="text-left p-4 font-semibold">Applied</th>
                        <th className="text-left p-4 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                      {ownerApps.map((app) => (
                        <tr key={app._id}>
                          <td className="p-4">
                            <p className="font-semibold text-surface-900 dark:text-white">{app.name}</p>
                            <p className="text-xs text-surface-500">{app.email}</p>
                          </td>
                          <td className="p-4 font-medium">{app.ownerApplication?.businessName || '—'}</td>
                          <td className="p-4">
                            <Badge variant={app.ownerStatus === 'approved' ? 'success' : app.ownerStatus === 'rejected' ? 'danger' : 'warning'} size="sm" className="capitalize">
                              {app.ownerStatus}
                            </Badge>
                          </td>
                          <td className="p-4 text-surface-500">
                            {app.ownerApplication?.appliedAt
                              ? new Date(app.ownerApplication.appliedAt).toLocaleDateString()
                              : '—'}
                          </td>
                          <td className="p-4">
                            {app.ownerStatus === 'pending' && (
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  variant="success"
                                  onClick={() => handleOwnerReview(app._id, 'approved')}
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => {
                                    setRejectTarget(app);
                                    setRejectReason('');
                                  }}
                                >
                                  Reject
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}

        {/* TAB 4: USERS */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {['', 'student', 'owner', 'admin'].map((r) => (
                <button
                  key={r || 'all'}
                  type="button"
                  onClick={() => setUserRoleFilter(r)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border capitalize ${
                    userRoleFilter === r
                      ? 'bg-primary-600 border-primary-600 text-white'
                      : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700'
                  }`}
                >
                  {r || 'All Roles'}
                </button>
              ))}
            </div>

            <Card padding="p-0" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-50 dark:bg-surface-800/60 border-b border-surface-200 dark:border-surface-800">
                    <tr>
                      <th className="text-left p-4 font-semibold">User</th>
                      <th className="text-left p-4 font-semibold">Role</th>
                      <th className="text-left p-4 font-semibold">Account Status</th>
                      <th className="text-left p-4 font-semibold">Joined</th>
                      <th className="text-left p-4 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                    {filteredUsers.map((u) => (
                      <tr key={u._id} className="hover:bg-surface-50/70 dark:hover:bg-surface-800/40">
                        <td className="p-4">
                          <p className="font-semibold text-surface-900 dark:text-white">{u.name}</p>
                          <p className="text-xs text-surface-500">{u.email}</p>
                        </td>
                        <td className="p-4">
                          <Badge variant="primary" size="sm" className="capitalize">
                            {u.role}
                          </Badge>
                        </td>
                        <td className="p-4">
                          <Badge variant={u.isActive === false ? 'danger' : 'success'} size="sm">
                            {u.isActive === false ? 'Suspended' : 'Active'}
                          </Badge>
                        </td>
                        <td className="p-4 text-surface-500">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td className="p-4">
                          {u.role !== 'admin' && (
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleToggleUserStatus(u)}
                              >
                                {u.isActive === false ? 'Reactivate' : 'Suspend'}
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => setDeleteTarget({ kind: 'user', item: u })}
                              >
                                Delete
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}

        {/* TAB 5: BOOKINGS */}
        {activeTab === 'bookings' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {['', 'confirmed', 'pending', 'completed', 'cancelled'].map((st) => (
                <button
                  key={st || 'all'}
                  type="button"
                  onClick={() => setBookingStatusFilter(st)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border capitalize ${
                    bookingStatusFilter === st
                      ? 'bg-primary-600 border-primary-600 text-white'
                      : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700'
                  }`}
                >
                  {st || 'All Bookings'}
                </button>
              ))}
            </div>

            <Card padding="p-0" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-50 dark:bg-surface-800/60 border-b border-surface-200 dark:border-surface-800">
                    <tr>
                      <th className="text-left p-4 font-semibold">Reference / Student</th>
                      <th className="text-left p-4 font-semibold">Hostel</th>
                      <th className="text-left p-4 font-semibold">Amount</th>
                      <th className="text-left p-4 font-semibold">Status</th>
                      <th className="text-left p-4 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                    {filteredBookings.map((b) => (
                      <tr key={b._id} className="hover:bg-surface-50/70 dark:hover:bg-surface-800/40">
                        <td className="p-4">
                          <p className="font-semibold text-surface-900 dark:text-white">{b.user?.name}</p>
                          <p className="text-xs font-mono text-surface-500">
                            {b.bookingReference || b._id.slice(-8)} · {b.roomType}
                          </p>
                        </td>
                        <td className="p-4 text-surface-600 dark:text-surface-300">{b.hostel?.name}</td>
                        <td className="p-4">
                          <span className="font-semibold text-primary-600 dark:text-primary-400">
                            ₹{b.totalPrice?.toLocaleString()}
                          </span>
                          <span className="block text-xs capitalize text-surface-500">
                            {b.paymentStatus || 'pending'}
                          </span>
                        </td>
                        <td className="p-4">
                          <Badge variant={bookingBadgeVariants[b.status] || 'secondary'} size="sm" className="capitalize">
                            {b.status}
                          </Badge>
                        </td>
                        <td className="p-4">
                          {(b.status === 'pending' || b.status === 'confirmed') && (
                            <div className="flex gap-2">
                              {b.status === 'confirmed' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleBookingTransition(b._id, 'completed')}
                                >
                                  Complete
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => handleBookingTransition(b._id, 'cancelled')}
                              >
                                Cancel
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}

        {/* TAB 6: REVIEW MODERATION */}
        {activeTab === 'reviews' && (
          <div className="space-y-4">
            {filteredReviews.length === 0 ? (
              <EmptyState
                icon={HiOutlineStar}
                title="No reviews found"
                description="Platform reviews across all hostels will appear here for moderation."
              />
            ) : (
              filteredReviews.map((r) => (
                <Card key={r._id} padding="p-5" className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-surface-900 dark:text-white">
                        {r.user?.name}
                      </span>
                      <span className="text-xs text-surface-500">on {r.hostel?.name}</span>
                      <span className="inline-flex items-center gap-0.5 text-xs font-bold text-amber-600">
                        <HiStar className="w-3.5 h-3.5" /> {r.rating}
                      </span>
                    </div>
                    {r.title && <p className="font-semibold text-sm text-surface-900 dark:text-white">{r.title}</p>}
                    <p className="text-sm text-surface-600 dark:text-surface-300">{r.comment}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setDeleteTarget({ kind: 'review', item: r })}
                    className="shrink-0"
                  >
                    Remove Review
                  </Button>
                </Card>
              ))
            )}
          </div>
        )}

        {/* TAB 7: AUDIT LOGS */}
        {activeTab === 'audit' && (
          <Card padding="p-0" className="overflow-hidden">
            {auditLogs.length === 0 ? (
              <EmptyState
                icon={HiOutlineClipboardList}
                title="No audit events recorded"
                description="Moderation and governance actions automatically write immutable audit records."
                className="border-0"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-surface-50 dark:bg-surface-800/60 border-b border-surface-200 dark:border-surface-800">
                    <tr>
                      <th className="text-left p-4 font-semibold">Timestamp</th>
                      <th className="text-left p-4 font-semibold">Administrator</th>
                      <th className="text-left p-4 font-semibold">Action</th>
                      <th className="text-left p-4 font-semibold">Target</th>
                      <th className="text-left p-4 font-semibold">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                    {auditLogs.map((log) => (
                      <tr key={log._id}>
                        <td className="p-4 text-xs text-surface-500 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="p-4 text-xs font-semibold text-surface-900 dark:text-white">
                          {log.admin?.name || 'Admin'}
                        </td>
                        <td className="p-4">
                          <Badge variant="secondary" size="sm">
                            {log.action}
                          </Badge>
                        </td>
                        <td className="p-4 text-xs capitalize text-surface-500">{log.targetType}</td>
                        <td className="p-4 text-xs text-surface-700 dark:text-surface-300">{log.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        <ConfirmModal
          isOpen={Boolean(deleteTarget)}
          onClose={() => !deleting && setDeleteTarget(null)}
          onConfirm={confirmDeleteEntity}
          loading={deleting}
          title={`Delete ${deleteTarget?.kind || 'item'}?`}
          description="This moderation action is permanent and will be recorded in the administrator audit log."
          confirmLabel="Yes, Delete"
        />

        <Modal
          isOpen={Boolean(rejectTarget)}
          onClose={() => !submittingReject && setRejectTarget(null)}
          title={`Reject ${rejectTarget?.name || 'Owner Application'}`}
          size="sm"
        >
          <form onSubmit={handleConfirmRejectOwner} className="space-y-4">
            <textarea
              rows={3}
              maxLength={300}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Optional rejection reason (sent to applicant)..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-sm focus:border-primary-600 focus:outline-none"
            />
            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => setRejectTarget(null)} disabled={submittingReject}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" isLoading={submittingReject}>
                Reject Application
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    </div>
  );
};

export default AdminDashboard;
