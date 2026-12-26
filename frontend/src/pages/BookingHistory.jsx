import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { HiOutlineCalendar } from 'react-icons/hi';
import { bookingService } from '../services/bookingService';
import { paymentService } from '../services/paymentService';
import { Badge, Button, Card, EmptyState, ConfirmModal, Modal, Alert } from '../components/common';
import PaymentCheckoutPanel from '../components/booking/PaymentCheckoutPanel';
import { resolveHostelImage, handleImageError } from '../utils/media';
import toast from 'react-hot-toast';

const statusVariants = {
  pending: 'warning',
  confirmed: 'success',
  cancelled: 'danger',
  completed: 'info',
};

const tabs = [
  { key: 'all', label: 'All' },
  { key: 'confirmed', label: 'Active' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'pending', label: 'Pending' },
];

const BookingHistory = () => {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [payTarget, setPayTarget] = useState(null);
  const [checkoutData, setCheckoutData] = useState(null);
  const [creatingOrderId, setCreatingOrderId] = useState(null);

  const handleOpenPayment = async (booking) => {
    setCreatingOrderId(booking._id);
    try {
      const { data } = await paymentService.createOrder(booking._id);
      setPayTarget(booking);
      setCheckoutData(data.checkout);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to start payment checkout');
    } finally {
      setCreatingOrderId(null);
    }
  };

  useEffect(() => {
    let active = true;
    bookingService
      .getMy()
      .then(({ data }) => {
        if (active) setBookings(data.bookings || []);
      })
      .catch((err) => {
        if (active) setErrorMsg(err.response?.data?.message || 'Unable to load bookings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      const { data } = await bookingService.cancel(cancelTarget._id);
      const updated = data?.booking;
      setBookings((prev) =>
        prev.map((b) =>
          b._id === cancelTarget._id
            ? {
                ...b,
                status: updated?.status || 'cancelled',
                paymentStatus: updated?.paymentStatus || b.paymentStatus,
              }
            : b
        )
      );
      toast.success('Booking cancelled and room inventory restored');
      setCancelTarget(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to cancel booking');
    } finally {
      setCancelling(false);
    }
  };

  const filtered = activeTab === 'all' ? bookings : bookings.filter((b) => b.status === activeTab);
  const counts = {
    all: bookings.length,
    confirmed: bookings.filter((b) => b.status === 'confirmed').length,
    completed: bookings.filter((b) => b.status === 'completed').length,
    cancelled: bookings.filter((b) => b.status === 'cancelled').length,
    pending: bookings.filter((b) => b.status === 'pending').length,
  };

  if (loading) {
    return (
      <div className="min-h-screen pt-20 bg-surface-50 dark:bg-surface-950">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <div className="h-9 w-48 skeleton rounded-xl" />
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-32 skeleton rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pt-20 pb-16 bg-surface-50 dark:bg-surface-950">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="mb-6">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-surface-900 dark:text-white">
            My Bookings
          </h1>
          <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
            Review your active reservations, past stays, and cancellations.
          </p>
        </div>

        {errorMsg && (
          <Alert variant="error" className="mb-6">
            {errorMsg}
          </Alert>
        )}

        {/* Filter Tabs */}
        <div className="flex gap-2 mb-6 overflow-x-auto pb-1">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors ${
                activeTab === tab.key
                  ? 'bg-primary-600 border-primary-600 text-white'
                  : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-800 text-surface-700 dark:text-surface-200 hover:bg-surface-50'
              }`}
            >
              {tab.label}
              {counts[tab.key] > 0 && (
                <span
                  className={`text-xs px-1.5 py-0.5 rounded-full ${
                    activeTab === tab.key
                      ? 'bg-white/20 text-white'
                      : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300'
                  }`}
                >
                  {counts[tab.key]}
                </span>
              )}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={HiOutlineCalendar}
            title="No bookings found"
            description={
              activeTab === 'all'
                ? 'Start exploring student hostels and reserve your room online.'
                : `You have no ${activeTab} bookings.`
            }
            actionLabel={activeTab === 'all' ? 'Explore Hostels' : undefined}
            actionPath={activeTab === 'all' ? '/search' : undefined}
          />
        ) : (
          <div className="space-y-4">
            {filtered.map((b) => (
              <Card key={b._id} padding="p-5">
                <div className="flex flex-col sm:flex-row gap-4">
                  <img
                    src={resolveHostelImage(b.hostel?.images?.[0])}
                    alt={b.hostel?.name || 'Hostel'}
                    onError={handleImageError}
                    className="w-full sm:w-36 h-28 rounded-xl object-cover shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <Link
                          to={b.hostel?._id ? `/hostel/${b.hostel._id}` : '/search'}
                          className="font-display font-bold text-lg text-surface-900 dark:text-white hover:text-primary-600 transition-colors"
                        >
                          {b.hostel?.name || 'Hostel'}
                        </Link>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-surface-500 mt-0.5">
                          <span>{b.hostel?.address?.city}</span>
                          {b.bookingReference && (
                            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300">
                              {b.bookingReference}
                            </span>
                          )}
                          <span className="capitalize">· Payment: {b.paymentStatus || 'pending'}</span>
                        </div>
                      </div>
                      <Badge variant={statusVariants[b.status] || 'secondary'} className="capitalize shrink-0">
                        {b.status}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-xs">
                      <div>
                        <span className="text-surface-500 block">Room Type</span>
                        <span className="font-semibold capitalize text-surface-900 dark:text-white">
                          {b.roomType}
                        </span>
                      </div>
                      <div>
                        <span className="text-surface-500 block">Check-in</span>
                        <span className="font-semibold text-surface-900 dark:text-white">
                          {new Date(b.checkIn).toLocaleDateString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-surface-500 block">Check-out</span>
                        <span className="font-semibold text-surface-900 dark:text-white">
                          {new Date(b.checkOut).toLocaleDateString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-surface-500 block">Total</span>
                        <span className="font-display font-bold text-sm text-primary-600 dark:text-primary-400">
                          ₹{b.totalPrice?.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {(b.status === 'confirmed' || b.status === 'pending') && (
                      <div className="mt-4 pt-3 border-t border-surface-100 dark:border-surface-800 flex flex-wrap justify-end gap-2.5">
                        {(b.paymentStatus === 'pending' || b.paymentStatus === 'failed') && (
                          <Button
                            size="sm"
                            isLoading={creatingOrderId === b._id}
                            onClick={() => handleOpenPayment(b)}
                          >
                            {b.paymentStatus === 'failed' ? 'Retry Payment' : 'Pay Now'}
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCancelTarget(b)}
                          className="!text-red-600 !border-red-200 hover:!bg-red-50 dark:!border-red-900/50 dark:hover:!bg-red-900/20"
                        >
                          Cancel Booking
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}

        <ConfirmModal
          isOpen={Boolean(cancelTarget)}
          onClose={() => !cancelling && setCancelTarget(null)}
          onConfirm={confirmCancel}
          loading={cancelling}
          title="Cancel booking?"
          description={`Are you sure you want to cancel your ${cancelTarget?.roomType || ''} room reservation at ${cancelTarget?.hostel?.name || 'this hostel'}?`}
          confirmLabel="Yes, Cancel Booking"
        />

        <Modal
          isOpen={Boolean(payTarget && checkoutData)}
          onClose={() => {
            setPayTarget(null);
            setCheckoutData(null);
          }}
          title="Complete Booking Payment"
          size="md"
        >
          <PaymentCheckoutPanel
            checkout={checkoutData}
            onSuccess={(data) => {
              const updatedBooking = data?.booking;
              setBookings((prev) =>
                prev.map((item) =>
                  item._id === payTarget?._id
                    ? { ...item, paymentStatus: updatedBooking?.paymentStatus || 'paid' }
                    : item
                )
              );
              setPayTarget(null);
              setCheckoutData(null);
            }}
            onFailure={(_, data) => {
              if (data?.booking && payTarget) {
                setBookings((prev) =>
                  prev.map((item) =>
                    item._id === payTarget._id ? { ...item, paymentStatus: 'failed' } : item
                  )
                );
              }
            }}
          />
        </Modal>
      </div>
    </div>
  );
};

export default BookingHistory;
