import { backendUrl } from '../../../api/client';

type CheckoutResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type CheckoutOptions = { key: string; order_id?: string; subscription_id?: string; amount?: number; currency: string; name: string; prefill: { name: string; contact: string; email?: string }; handler: (response: CheckoutResponse) => void; modal: { ondismiss: () => void } };
type CheckoutInstance = { open: () => void; on: (event: string, handler: () => void) => void };
type RazorpayWindow = Window & { Razorpay?: new (options: CheckoutOptions) => CheckoutInstance };

export async function publicPost<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(backendUrl(path), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'Unable to process your order');
  return data as T;
}

export async function openTestRazorpayCheckout(options: Omit<CheckoutOptions, 'handler' | 'modal'>): Promise<CheckoutResponse> {
  if (!options.key.startsWith('rzp_test_')) throw new Error('Live checkout is not available');
  return openRazorpay(options);
}

export async function openRazorpay(options: Omit<CheckoutOptions, 'handler' | 'modal'>): Promise<CheckoutResponse> {
  const razorpayWindow = window as RazorpayWindow;
  if (!razorpayWindow.Razorpay) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve();
      script.onerror = () => { script.remove(); reject(new Error('Unable to load payment checkout')); };
      document.head.appendChild(script);
    });
  }
  const Razorpay = razorpayWindow.Razorpay;
  if (!Razorpay) throw new Error('Payment checkout is unavailable');
  return new Promise((resolve, reject) => {
    let failed = false;
    const checkout = new Razorpay({ ...options, handler: resolve, modal: { ondismiss: () => reject(new Error(failed ? 'Payment failed. You can retry this order.' : 'Payment cancelled. You can retry this order.')) } });
    // Checkout allows a retry in the same modal. Keep the success handler alive.
    checkout.on('payment.failed', () => { failed = true; });
    checkout.open();
  });
}
