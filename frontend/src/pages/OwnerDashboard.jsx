import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  HiOutlineOfficeBuilding,
  HiOutlinePlus,
  HiOutlineCalendar,
  HiOutlineCurrencyRupee,
  HiOutlineChartBar,
  HiOutlineStar,
  HiOutlineBell,
  HiOutlinePencil,
  HiOutlineTrash,
  HiOutlineCheck,
  HiOutlineChatAlt2,
  HiStar,
} from 'react-icons/hi';
import { ownerService, hostelService, bookingService, notificationService } from '../services';
import {
  Card,
  Badge,
  Button,
  Alert,
  Modal,
  ConfirmModal,
  EmptyState,
} from '../components/common';
import PropertyFormModal from '../components/owner/PropertyFormModal';
import { resolveHostelImage, handleImageError } from '../utils/media';
import toast from 'react-hot-toast';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const hostelStatusVariant = {
  active: 'success',
  pending: 'warning',
  inactive: 'danger',
};

const bookingStatusVariant = {
  confirmed: 'success',
  pending: 'warning',
  cancelled: 'danger',
  completed: 'info',
};

const OwnerDashboard = () => {
  const [activeTab, setActiveTab] = useState('analytics');
  const [analytics, setAnalytics] = useState(null);
  const [hostels, setHostels] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [bookingFilter, setBookingFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingHostel, setEditingHostel] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [availTarget, setAvailTarget] = useState(null);
  const [availRows, setAvailRows] = useState([]);
  const [availTotalBeds, setAvailTotalBeds] = useState(0);
  const [savingAvail, setSavingAvail] = useState(false);

  const [replyTarget, setReplyTarget] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);

  const loadOwnerWorkspace = useCallback((statusParam = bookingFilter) => {
    return Promise.all([
      ownerService.getAnalytics(),
      ownerService.getHostels({ limit: 50 }),
      ownerService.getBookings({ limit: 50, ...(statusParam ? { status: statusParam } : {}) }),
      ownerService.getReviews({ limit: 50 }),
      notificationService.getMy(),
    ]).then(([aRes, hRes, bRes, rRes, nRes]) => {
      setAnalytics(aRes.data);
      setHostels(hRes.data.hostels || []);
      setBookings(bRes.data.bookings || []);
      setReviews(rRes.data.reviews || []);
      setNotifications(nRes.data.notifications || []);
    });
  }, [bookingFilter]);

  useEffect(() => {
    let active = true;
    loadOwnerWorkspace()
      .catch((err) => {
        if (active) {
          toast.error(err.response?.data?.message || 'Unable to load owner dashboard');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadOwnerWorkspace]);

  const handleOpenAvailability = (hostel) => {
    setAvailTarget(hostel);
    setAvailRows((hostel.roomTypes || []).map((r) => ({ ...r })));
    setAvailTotalBeds(hostel.totalBeds || 0);
  };

  const handleSaveAvailability = async (e) => {
    e.preventDefault();
    if (!availTarget) return;
    setSavingAvail(true);
    try {
      await ownerService.updateAvailability(availTarget._id, {
        roomTypes: availRows.map((r) => ({
          type: r.type,
          price: Number(r.price),
          capacity: Number(r.capacity),
          available: Number(r.available),
        })),
        totalBeds: Number(availTotalBeds),
      });
      toast.success('Room inventory updated');
      setAvailTarget(null);
      await loadOwnerWorkspace();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update inventory');
    } finally {
      setSavingAvail(false);
    }
  };

  const handleDeleteProperty = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await hostelService.remove(deleteTarget._id);
      toast.success('Property deleted');
      setDeleteTarget(null);
      await loadOwnerWorkspace();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to delete property');
    } finally {
      setDeleting(false);
    }
  };

  const handleBookingTransition = async (bookingId, status) => {
    try {
      await bookingService.updateStatus(bookingId, status);
      toast.success(`Booking marked as ${status}`);
      await loadOwnerWorkspace();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update booking');
    }
  };

  const handleSubmitReply = async (e) => {
    e.preventDefault();
    if (!replyTarget) return;
    setSubmittingReply(true);
    try {
      await ownerService.replyToReview(replyTarget._id, replyText);
      toast.success('Reply published');
      setReplyTarget(null);
      setReplyText('');
      await loadOwnerWorkspace();
    } catch (err) {
      toast.error(err.response?.data?.errors?.[0]?.message || err.response?.data?.message || 'Failed to post reply');
    } finally {
      setSubmittingReply(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationService.markAllRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      toast.success('All notifications marked read');
    } catch {
      toast.error('Failed to update notifications');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen pt-20 bg-surface-50 dark:bg-surface-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="h-10 w-64 skeleton rounded-xl" />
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

  const overview = analytics?.overview || {};
  const unreadAlerts = notifications.filter((n) => !n.read).length;
  const maxMonthlyRevenue = Math.max(
    1,
    ...(analytics?.monthlyRevenue || []).map((m) => Number(m.revenue) || 0)
  );

  const tabItems = [
    { id: 'analytics', label: 'Analytics & Reports', icon: HiOutlineChartBar },
    { id: 'properties', label: `Properties (${hostels.length})`, icon: HiOutlineOfficeBuilding },
    { id: 'bookings', label: `Bookings (${bookings.length})`, icon: HiOutlineCalendar },
    { id: 'reviews', label: `Reviews (${reviews.length})`, icon: HiOutlineStar },
    {
      id: 'notifications',
      label: unreadAlerts > 0 ? `Alerts (${unreadAlerts})` : 'Alerts',
      icon: HiOutlineBell,
    },
  ];

  return (
    <div className="min-h-screen pt-20 pb-16 bg-surface-50 dark:bg-surface-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
              Owner Property Console
            </h1>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
              Manage your listings, room availability, bookings, revenue analytics, and resident reviews.
            </p>
          </div>
          <Button
            onClick={() => {
              setEditingHostel(null);
              setFormModalOpen(true);
            }}
          >
            <HiOutlinePlus className="w-4 h-4" />
            Add Property
          </Button>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card padding="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-surface-500">Total Properties</p>
                <p className="font-display text-2xl font-bold text-surface-900 dark:text-white mt-1">
                  {overview.totalProperties || 0}
                </p>
                <p className="text-xs text-surface-500 mt-0.5">
                  {overview.activeProperties || 0} active · {overview.pendingProperties || 0} pending
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-400 flex items-center justify-center">
                <HiOutlineOfficeBuilding className="w-5 h-5" />
              </div>
            </div>
          </Card>

          <Card padding="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-surface-500">Bed Occupancy</p>
                <p className="font-display text-2xl font-bold text-surface-900 dark:text-white mt-1">
                  {overview.occupancyRate || 0}%
                </p>
                <p className="text-xs text-surface-500 mt-0.5">
                  {overview.occupiedBeds || 0}/{overview.totalBeds || 0} beds · {overview.availableRooms || 0} rooms open
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400 flex items-center justify-center">
                <HiOutlineChartBar className="w-5 h-5" />
              </div>
            </div>
          </Card>

          <Card padding="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-surface-500">Paid Revenue</p>
                <p className="font-display text-2xl font-bold text-surface-900 dark:text-white mt-1">
                  ₹{Number(overview.totalRevenue || 0).toLocaleString()}
                </p>
                <p className="text-xs text-surface-500 mt-0.5">
                  ₹{Number(overview.pendingRevenue || 0).toLocaleString()} awaiting payment
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex items-center justify-center">
                <HiOutlineCurrencyRupee className="w-5 h-5" />
              </div>
            </div>
          </Card>

          <Card padding="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-surface-500">Average Rating</p>
                <p className="font-display text-2xl font-bold text-surface-900 dark:text-white mt-1">
                  {overview.averageRating ? overview.averageRating.toFixed(1) : 'New'}
                </p>
                <p className="text-xs text-surface-500 mt-0.5">
                  Across {overview.totalReviews || 0} verified review(s)
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400 flex items-center justify-center">
                <HiOutlineStar className="w-5 h-5" />
              </div>
            </div>
          </Card>
        </div>

        {/* Navigation Tabs */}
        <div className="flex gap-2 mb-6 overflow-x-auto pb-1">
          {tabItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors ${
                  active
                    ? 'bg-primary-600 border-primary-600 text-white shadow-xs'
                    : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-800 text-surface-700 dark:text-surface-200 hover:bg-surface-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: ANALYTICS */}
        {activeTab === 'analytics' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card className="lg:col-span-2">
                <h2 className="font-display text-lg font-bold text-surface-900 dark:text-white mb-4">
                  Monthly Revenue Report (Last 6 Months)
                </h2>
                {analytics?.monthlyRevenue?.length ? (
                  <div className="space-y-3">
                    {analytics.monthlyRevenue.map((item) => {
                      const pct = Math.max(4, Math.round(((item.revenue || 0) / maxMonthlyRevenue) * 100));
                      return (
                        <div key={`${item.year}-${item.month}`} className="space-y-1">
                          <div className="flex justify-between text-xs font-medium">
                            <span className="text-surface-700 dark:text-surface-300">
                              {MONTH_NAMES[(item.month || 1) - 1]} {item.year} ({item.bookings} bookings)
                            </span>
                            <span className="font-bold text-surface-900 dark:text-white">
                              ₹{Number(item.revenue || 0).toLocaleString()}
                            </span>
                          </div>
                          <div className="h-2.5 rounded-full bg-surface-100 dark:bg-surface-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-primary-600 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-surface-500 py-8 text-center">
                    Monthly revenue trends will appear once bookings are created for your properties.
                  </p>
                )}
              </Card>

              <Card>
                <h2 className="font-display text-lg font-bold text-surface-900 dark:text-white mb-4">
                  Booking Breakdown
                </h2>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between py-2 border-b border-surface-100 dark:border-surface-800">
                    <span className="text-surface-500">Confirmed</span>
                    <span className="font-bold text-emerald-600">{overview.confirmedBookings || 0}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-surface-100 dark:border-surface-800">
                    <span className="text-surface-500">Pending</span>
                    <span className="font-bold text-amber-600">{overview.pendingBookings || 0}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-surface-100 dark:border-surface-800">
                    <span className="text-surface-500">Completed</span>
                    <span className="font-bold text-primary-600">{overview.completedBookings || 0}</span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-surface-500">Cancelled</span>
                    <span className="font-bold text-red-600">{overview.cancelledBookings || 0}</span>
                  </div>
                </div>
              </Card>
            </div>

            {/* Per-Property Performance */}
            <Card>
              <h2 className="font-display text-lg font-bold text-surface-900 dark:text-white mb-4">
                Property Performance
              </h2>
              {analytics?.propertyPerformance?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-surface-200 dark:border-surface-800 text-xs uppercase text-surface-500">
                        <th className="text-left py-3 pr-4">Property</th>
                        <th className="text-left py-3 px-3">Status</th>
                        <th className="text-left py-3 px-3">Occupancy</th>
                        <th className="text-left py-3 px-3">Open Rooms</th>
                        <th className="text-left py-3 px-3">Bookings</th>
                        <th className="text-left py-3 px-3">Rating</th>
                        <th className="text-right py-3 pl-3">Paid Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                      {analytics.propertyPerformance.map((p) => (
                        <tr key={p._id}>
                          <td className="py-3 pr-4 font-semibold text-surface-900 dark:text-white">
                            <Link to={`/hostel/${p._id}`} className="hover:text-primary-600">
                              {p.name}
                            </Link>
                            <span className="block text-xs font-normal text-surface-500">{p.city}</span>
                          </td>
                          <td className="py-3 px-3">
                            <Badge variant={hostelStatusVariant[p.status] || 'secondary'} size="sm" className="capitalize">
                              {p.status}
                            </Badge>
                          </td>
                          <td className="py-3 px-3">
                            {p.occupancyRate}% ({p.occupiedBeds}/{p.totalBeds})
                          </td>
                          <td className="py-3 px-3">{p.availableRooms}</td>
                          <td className="py-3 px-3">{p.bookingsCount}</td>
                          <td className="py-3 px-3">
                            {p.rating ? `${p.rating.toFixed(1)} (${p.reviewCount})` : 'New'}
                          </td>
                          <td className="py-3 pl-3 text-right font-bold text-surface-900 dark:text-white">
                            ₹{Number(p.revenue || 0).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-surface-500 py-6 text-center">No properties listed yet.</p>
              )}
            </Card>
          </div>
        )}

        {/* TAB 2: MY PROPERTIES */}
        {activeTab === 'properties' && (
          <div className="space-y-4">
            {hostels.length === 0 ? (
              <EmptyState
                icon={HiOutlineOfficeBuilding}
                title="No hostel properties listed"
                description="Add your first hostel listing with room options, photos, and amenities."
                actionLabel="Add Property"
                action={() => {
                  setEditingHostel(null);
                  setFormModalOpen(true);
                }}
              />
            ) : (
              hostels.map((h) => (
                <Card key={h._id} padding="p-5">
                  <div className="flex flex-col md:flex-row gap-5">
                    <img
                      src={resolveHostelImage(h.images?.[0])}
                      alt={h.name}
                      onError={handleImageError}
                      className="w-full md:w-44 h-32 rounded-xl object-cover shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <Link
                            to={`/hostel/${h._id}`}
                            className="font-display text-lg font-bold text-surface-900 dark:text-white hover:text-primary-600"
                          >
                            {h.name}
                          </Link>
                          <p className="text-xs text-surface-500 mt-0.5">
                            {h.address?.street}, {h.address?.city} · Type: <span className="capitalize">{h.type}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={hostelStatusVariant[h.status] || 'secondary'} className="capitalize">
                            {h.status}
                          </Badge>
                          {h.isVerified && <Badge variant="success">Verified</Badge>}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 mt-3">
                        {(h.roomTypes || []).map((room) => (
                          <span
                            key={room.type}
                            className="px-2.5 py-1 rounded-lg bg-surface-100 dark:bg-surface-800 text-xs font-medium text-surface-700 dark:text-surface-200 capitalize"
                          >
                            {room.type}: ₹{room.price.toLocaleString()}/mo · {room.available} open
                          </span>
                        ))}
                      </div>

                      <div className="flex flex-wrap justify-end gap-2 mt-4 pt-3 border-t border-surface-100 dark:border-surface-800">
                        <Button variant="outline" size="sm" onClick={() => handleOpenAvailability(h)}>
                          Update Availability
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEditingHostel(h);
                            setFormModalOpen(true);
                          }}
                        >
                          <HiOutlinePencil className="w-4 h-4" /> Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeleteTarget(h)}
                          className="!text-red-600 !border-red-200 hover:!bg-red-50"
                        >
                          <HiOutlineTrash className="w-4 h-4" /> Delete
                        </Button>
                      </div>
                    </div>
                  </div>
                </Card>
              ))
            )}
          </div>
        )}

        {/* TAB 3: BOOKINGS */}
        {activeTab === 'bookings' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {['', 'confirmed', 'pending', 'completed', 'cancelled'].map((status) => (
                <button
                  key={status || 'all'}
                  type="button"
                  onClick={() => {
                    setBookingFilter(status);
                    loadOwnerWorkspace(status).catch(() => {});
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border capitalize ${
                    bookingFilter === status
                      ? 'bg-primary-600 border-primary-600 text-white'
                      : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-700 text-surface-700 dark:text-surface-200'
                  }`}
                >
                  {status || 'All Bookings'}
                </button>
              ))}
            </div>

            {bookings.length === 0 ? (
              <EmptyState
                icon={HiOutlineCalendar}
                title="No bookings match this filter"
                description="Reservations made at your hostels will appear here."
              />
            ) : (
              bookings.map((b) => (
                <Card key={b._id} padding="p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display font-bold text-base text-surface-900 dark:text-white">
                          {b.hostel?.name}
                        </span>
                        <Badge variant={bookingStatusVariant[b.status] || 'secondary'} size="sm" className="capitalize">
                          {b.status}
                        </Badge>
                        {b.bookingReference && (
                          <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300">
                            {b.bookingReference}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-surface-500 mt-1">
                        Guest: <strong>{b.user?.name}</strong> ({b.user?.email}) ·{' '}
                        <span className="capitalize">{b.roomType}</span> ({b.guests} guest{b.guests > 1 ? 's' : ''}) ·{' '}
                        {new Date(b.checkIn).toLocaleDateString()} – {new Date(b.checkOut).toLocaleDateString()}
                      </p>
                    </div>

                    <div className="text-right">
                      <div className="font-display text-lg font-bold text-primary-600 dark:text-primary-400">
                        ₹{Number(b.totalPrice || 0).toLocaleString()}
                      </div>
                      <span className="text-xs capitalize text-surface-500">
                        Payment: {b.paymentStatus || 'pending'}
                      </span>
                    </div>
                  </div>

                  {(b.status === 'pending' || b.status === 'confirmed') && (
                    <div className="flex flex-wrap justify-end gap-2 mt-4 pt-3 border-t border-surface-100 dark:border-surface-800">
                      {b.status === 'pending' && (
                        <Button size="sm" onClick={() => handleBookingTransition(b._id, 'confirmed')}>
                          Approve Booking
                        </Button>
                      )}
                      {b.status === 'confirmed' && (
                        <Button size="sm" onClick={() => handleBookingTransition(b._id, 'completed')}>
                          Mark Completed
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleBookingTransition(b._id, 'cancelled')}
                        className="!text-red-600 !border-red-200 hover:!bg-red-50"
                      >
                        Cancel / Reject
                      </Button>
                    </div>
                  )}
                </Card>
              ))
            )}
          </div>
        )}

        {/* TAB 4: REVIEWS */}
        {activeTab === 'reviews' && (
          <div className="space-y-4">
            {reviews.length === 0 ? (
              <EmptyState
                icon={HiOutlineStar}
                title="No reviews yet"
                description="Reviews posted by students who stay at your properties will show up here."
              />
            ) : (
              reviews.map((r) => (
                <Card key={r._id} padding="p-5" className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-sm text-surface-900 dark:text-white">
                        {r.user?.name} <span className="font-normal text-surface-500">on {r.hostel?.name}</span>
                      </p>
                      <p className="text-xs text-surface-500">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5">
                      {[...Array(5)].map((_, idx) => (
                        <HiStar
                          key={idx}
                          className={`w-4 h-4 ${
                            idx < r.rating ? 'text-amber-500' : 'text-surface-200 dark:text-surface-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  {r.title && <p className="font-semibold text-sm text-surface-900 dark:text-white">{r.title}</p>}
                  <p className="text-sm text-surface-600 dark:text-surface-300">{r.comment}</p>

                  {r.ownerReply?.comment && (
                    <div className="p-3 rounded-xl bg-primary-50/70 dark:bg-primary-900/20 border border-primary-200/70 dark:border-primary-800 text-xs">
                      <p className="font-semibold text-primary-900 dark:text-primary-200">Your Reply</p>
                      <p className="text-surface-700 dark:text-surface-300 mt-1">{r.ownerReply.comment}</p>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setReplyTarget(r);
                        setReplyText(r.ownerReply?.comment || '');
                      }}
                    >
                      <HiOutlineChatAlt2 className="w-4 h-4" />
                      {r.ownerReply?.comment ? 'Edit Reply' : 'Reply to Review'}
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>
        )}

        {/* TAB 5: NOTIFICATIONS */}
        {activeTab === 'notifications' && (
          <Card>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold text-surface-900 dark:text-white">
                Owner Notifications
              </h2>
              {unreadAlerts > 0 && (
                <Button variant="outline" size="sm" onClick={handleMarkAllRead}>
                  <HiOutlineCheck className="w-4 h-4" /> Mark all read
                </Button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="text-sm text-surface-500 py-8 text-center">No notifications yet.</p>
            ) : (
              <div className="space-y-2.5">
                {notifications.map((n) => (
                  <div
                    key={n._id}
                    className={`p-3.5 rounded-xl border ${
                      n.read
                        ? 'border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-900'
                        : 'border-primary-200 dark:border-primary-800 bg-primary-50/50 dark:bg-primary-900/20'
                    }`}
                  >
                    <p className="font-semibold text-sm text-surface-900 dark:text-white">{n.title}</p>
                    <p className="text-xs text-surface-600 dark:text-surface-300 mt-0.5">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>

      {/* Create / Edit Property Modal */}
      {formModalOpen && (
        <PropertyFormModal
          key={editingHostel?._id || 'create'}
          isOpen={formModalOpen}
          onClose={() => setFormModalOpen(false)}
          initialHostel={editingHostel}
          onSaved={() => {
            loadOwnerWorkspace().catch(() => {});
          }}
        />
      )}

      {/* Room Availability Quick Editor Modal */}
      <Modal
        isOpen={Boolean(availTarget)}
        onClose={() => !savingAvail && setAvailTarget(null)}
        title={`Room Inventory — ${availTarget?.name || ''}`}
        size="md"
      >
        <form onSubmit={handleSaveAvailability} className="space-y-4">
          <Alert variant="info">
            Adjust room pricing and currently open rooms per room type. Active bookings automatically adjust open counts.
          </Alert>
          {availRows.map((room, idx) => (
            <div
              key={room.type}
              className="grid grid-cols-3 gap-3 items-center p-3 rounded-xl bg-surface-50 dark:bg-surface-800/60"
            >
              <span className="text-sm font-bold capitalize text-surface-900 dark:text-white">
                {room.type}
              </span>
              <div>
                <label className="block text-[11px] text-surface-500 mb-1">Price (₹/mo)</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={room.price}
                  onChange={(e) =>
                    setAvailRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, price: e.target.value } : r))
                    )
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-surface-500 mb-1">Available Rooms</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={room.available}
                  onChange={(e) =>
                    setAvailRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, available: e.target.value } : r))
                    )
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-xs"
                />
              </div>
            </div>
          ))}
          <div>
            <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 mb-1">
              Total Beds
            </label>
            <input
              type="number"
              min={0}
              value={availTotalBeds}
              onChange={(e) => setAvailTotalBeds(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-sm"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setAvailTarget(null)} disabled={savingAvail}>
              Cancel
            </Button>
            <Button type="submit" isLoading={savingAvail}>
              Save Inventory
            </Button>
          </div>
        </form>
      </Modal>

      {/* Owner Review Reply Modal */}
      <Modal
        isOpen={Boolean(replyTarget)}
        onClose={() => !submittingReply && setReplyTarget(null)}
        title={`Reply to ${replyTarget?.user?.name || 'Resident'}`}
        size="sm"
      >
        <form onSubmit={handleSubmitReply} className="space-y-4">
          <textarea
            required
            minLength={2}
            maxLength={600}
            rows={4}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Write a helpful, professional response from property management..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 text-sm focus:border-primary-600 focus:outline-none"
          />
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setReplyTarget(null)} disabled={submittingReply}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submittingReply}>
              Post Reply
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Property Modal */}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleDeleteProperty}
        loading={deleting}
        title="Delete property?"
        description={`Are you sure you want to permanently remove "${deleteTarget?.name || ''}"? This cannot be undone.`}
        confirmLabel="Yes, Delete"
      />
    </div>
  );
};

export default OwnerDashboard;

