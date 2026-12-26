let razorpayScriptPromise = null;

export const loadRazorpayScript = () => {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.Razorpay) {
    return Promise.resolve(true);
  }
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error('Failed to load Razorpay Checkout SDK'));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
};

export const openRazorpayCheckout = async (checkout) => {
  await loadRazorpayScript();

  return new Promise((resolve, reject) => {
    const options = {
      key: checkout.keyId,
      amount: checkout.amountInPaise,
      currency: checkout.currency || 'INR',
      name: 'HostelHub',
      description: `${checkout.hostelName || 'Hostel Stay'} (${checkout.bookingReference || ''})`,
      order_id: checkout.orderId,
      prefill: checkout.prefill || {},
      theme: { color: '#4f46e5' },
      handler: (response) => {
        resolve({
          orderId: response.razorpay_order_id,
          paymentId: response.razorpay_payment_id,
          signature: response.razorpay_signature,
        });
      },
      modal: {
        ondismiss: () => {
          reject(new Error('Payment window closed before completion'));
        },
      },
    };

    const rzp = new window.Razorpay(options);
    rzp.on('payment.failed', (err) => {
      reject(new Error(err?.error?.description || 'Razorpay payment failed'));
    });
    rzp.open();
  });
};

