let razorpayLoaderPromise = null;

/**
 * Dynamically loads Razorpay Standard Checkout script (checkout.js) once.
 * Never embeds any secrets in client code.
 */
export function loadRazorpayCheckout() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout requires a browser environment'));
  }

  if (window.Razorpay) {
    return Promise.resolve(window.Razorpay);
  }

  if (razorpayLoaderPromise) {
    return razorpayLoaderPromise;
  }

  razorpayLoaderPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Razorpay));
      existing.addEventListener('error', () => {
        razorpayLoaderPromise = null;
        reject(new Error('Failed to load Razorpay Checkout script. Check internet connection or ad blocker.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) {
        resolve(window.Razorpay);
      } else {
        razorpayLoaderPromise = null;
        reject(new Error('Razorpay Checkout initialized unexpectedly'));
      }
    };
    script.onerror = () => {
      razorpayLoaderPromise = null;
      reject(new Error('Unable to load Razorpay Checkout script. Check your network or disable script blockers.'));
    };
    document.body.appendChild(script);
  });

  return razorpayLoaderPromise;
}
