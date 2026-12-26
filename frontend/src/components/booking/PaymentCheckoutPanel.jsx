import { useState } from 'react';
import { HiOutlineCreditCard, HiOutlineShieldCheck, HiOutlineBeaker } from 'react-icons/hi';
import { paymentService } from '../../services';
import { openRazorpayCheckout } from '../../utils/razorpayCheckout';
import { Button, Alert } from '../common';
import toast from 'react-hot-toast';

const PaymentCheckoutPanel = ({ checkout, onSuccess, onFailure, onDefer }) => {
  const [processing, setProcessing] = useState(false);

  if (!checkout) return null;

  const isSimulated = Boolean(checkout.isSimulated || checkout.provider === 'dev_simulation');

  const handleRazorpayPay = async () => {
    setProcessing(true);
    try {
      const credentials = await openRazorpayCheckout(checkout);
      const { data } = await paymentService.verify(credentials);
      toast.success('Payment verified and confirmed!');
      onSuccess?.(data);
    } catch (err) {
      const message =
        err.response?.data?.errors?.[0]?.message ||
        err.response?.data?.message ||
        err.message ||
        'Payment could not be completed';

      await paymentService
        .fail({
          orderId: checkout.orderId,
          reason: message,
        })
        .catch(() => {});

      toast.error(message);
      onFailure?.(message);
    } finally {
      setProcessing(false);
    }
  };

  const handleDevSimulate = async (outcome) => {
    setProcessing(true);
    try {
      const { data } = await paymentService.devSimulate({
        orderId: checkout.orderId,
        outcome,
        ...(outcome === 'failure'
          ? { failureReason: 'Simulated gateway decline by developer' }
          : {}),
      });

      if (outcome === 'failure') {
        const msg = 'Simulated payment declined. You can retry payment anytime.';
        toast.error(msg);
        onFailure?.(msg, data);
      } else {
        toast.success('Development simulated payment completed!');
        onSuccess?.(data);
      }
    } catch (err) {
      const message = err.response?.data?.message || 'Unable to process simulated payment';
      toast.error(message);
      onFailure?.(message);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="p-4 rounded-xl bg-surface-50 dark:bg-surface-800/70 border border-surface-200 dark:border-surface-700 space-y-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-surface-500">Order Reference</span>
          <span className="font-mono text-xs font-semibold text-surface-800 dark:text-surface-200">
            {checkout.orderId}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-surface-500">Booking Reference</span>
          <span className="font-mono text-xs font-semibold text-surface-800 dark:text-surface-200">
            {checkout.bookingReference}
          </span>
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-surface-200 dark:border-surface-700">
          <span className="font-semibold text-surface-900 dark:text-white">Amount Due</span>
          <span className="font-display text-xl font-extrabold text-primary-600 dark:text-primary-400">
            ₹{Number(checkout.amount || 0).toLocaleString()} {checkout.currency || 'INR'}
          </span>
        </div>
      </div>

      {isSimulated ? (
        <>
          <Alert variant="warning" title="Development-Only Payment Simulation">
            Razorpay credentials are not configured in <code>backend/.env</code>. Actions below run a
            clearly labelled development-only simulation and do not process real money.
          </Alert>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              type="button"
              isLoading={processing}
              onClick={() => handleDevSimulate('success')}
              className="w-full"
            >
              <HiOutlineBeaker className="w-4 h-4" />
              Simulate Payment Success
            </Button>
            <Button
              type="button"
              variant="outline"
              isLoading={processing}
              onClick={() => handleDevSimulate('failure')}
              className="w-full !text-red-600 !border-red-200 hover:!bg-red-50 dark:!border-red-900/50"
            >
              Simulate Failed Payment
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 text-xs text-surface-600 dark:text-surface-300">
            <HiOutlineShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Payments are processed securely via Razorpay with server-side HMAC signature and amount verification.
            </span>
          </div>
          <Button
            type="button"
            size="lg"
            isLoading={processing}
            onClick={handleRazorpayPay}
            className="w-full"
          >
            <HiOutlineCreditCard className="w-5 h-5" />
            Pay ₹{Number(checkout.amount || 0).toLocaleString()} with Razorpay
          </Button>
        </>
      )}

      {onDefer && (
        <Button type="button" variant="ghost" size="sm" onClick={onDefer} className="w-full">
          Pay Later from My Bookings
        </Button>
      )}
    </div>
  );
};

export default PaymentCheckoutPanel;

