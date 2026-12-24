import {pollVisible} from '../../../api/poll';
import { BookingPayment } from '../components/BookingPayment';
import './guest-order.css';
import { publicPost } from '../services/razorpayCheckout';
import {
  ArrowLeft,
  CheckCircle as CheckCircle2,
  Clock,
  ArrowsClockwise as RefreshCw,
  ShieldWarning as ShieldAlert,
  ForkKnife as UtensilsCrossed,
  XCircle,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { backendUrl, formatRupees } from '../../../api/client';
import { CookingPulseLottie, SuccessCheckLottie } from '../../../components/animations/LottieAnimations';
import {
  getPublicOrderTracking,
  transitionOnlineOrderStatus,
  type PublicOrderTrackingView,
} from '../services/onlineOrderService';
import type { OnlineOrderStatus } from '../types/onlineOrdering';
import { navigatePublicPath } from '../utils/publicRouteParser';
import { normalizePublicTrackingResponse } from '../services/publicTrackingResponse';

interface CustomerOrderTrackingPageProps {
  orderId: string;
  initialToken: string;
}

const STEPS: Array<{ status: OnlineOrderStatus; label: string }> = [
  { status: 'pending', label: 'Order Placed' },
  { status: 'accepted', label: 'Accepted' },
  { status: 'preparing', label: 'Preparing' },
  { status: 'ready', label: 'Ready' },
  { status: 'completed', label: 'Completed' },
];

export function CustomerOrderTrackingPage({
  orderId,
  initialToken,
}: CustomerOrderTrackingPageProps) {
  const [draftToken, setDraftToken] = useState(initialToken);
  const [stopPolling, setStopPolling] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [token, setToken] = useState(initialToken);
  const [order, setOrder] = useState<PublicOrderTrackingView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [serverOrder, setServerOrder] = useState(false);

  const load = useCallback(async () => {
    if (!token.trim()) {
      setLoading(false);
      setError('A valid order tracking token is required to view this order.');
      return;
    }
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    try {
      setError(null);
      let data: PublicOrderTrackingView | null = null;
      if (navigator.onLine && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(orderId)) {
        let resp: Response | null = null;
        try {
          resp = await fetch(
            backendUrl(`/api/v1/public/orders/${encodeURIComponent(orderId)}?token=${encodeURIComponent(token)}`),
            { signal: controller.signal },
          );
        } catch {
          if (controller.signal.aborted) return;
        }
        if (resp) {
          if (!resp.ok) {
            if ([400,401,403,404,410].includes(resp.status)) setStopPolling(true);
            const body = await resp.json().catch(() => ({}));
            throw new Error(typeof body.message === 'string' ? body.message : 'Unable to load order tracking');
          }
          data = normalizePublicTrackingResponse(await resp.json());
          setStopPolling(false);
          setServerOrder(true);
        }
      }
      if (!data) {
        data = normalizePublicTrackingResponse(await getPublicOrderTracking(orderId, token));
        setServerOrder(false);
      }
      if (!controller.signal.aborted) setOrder(data);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof Error ? e.message : 'Unable to load order tracking');
      setOrder(null);
      return false;
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [orderId, token]);

  useEffect(() => {
    let stopped = false;
    setStopPolling(false);
    queueMicrotask(() => { if (!stopped) void load(); });
    return () => {
      stopped = true;
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  const status = order?.onlineStatus;
  const refundPending = order?.paymentStatus==='refund_pending';
  const trackingFinished = !refundPending && !!status && ['completed', 'rejected', 'cancelled'].includes(status);
  const [confirmRefund,setConfirmRefund]=useState(false);
  const prepaid = Boolean(order?.paymentDeadline && order.paymentStatus==='confirmed');
  useEffect(() => {
    if (!token.trim() || trackingFinished || stopPolling) return;
    return pollVisible(load,8000);
  }, [load, token, trackingFinished, stopPolling]);

  const handleCustomerCancel = async () => {
    if (!order) return;
    setConfirmRefund(false);
    setCancelling(true);
    try {
      if (serverOrder) {
        request.current?.abort();
        request.current = null;
        const response = await publicPost<PublicOrderTrackingView>(
          '/api/v1/public/orders/' + encodeURIComponent(order.orderId) + '/cancel', { token },
        );
        setOrder(normalizePublicTrackingResponse(response));
        return;
      }
      await transitionOnlineOrderStatus({
        orderId: order.orderId,
        nextStatus: 'cancelled',
        actorType: 'customer',
        actorId: 'customer-tracking',
        reason: 'Cancelled by customer from tracking page',
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not cancel order');
    } finally {
      setCancelling(false);
    }
  };

  const currentIdx = order ? STEPS.findIndex((s) => s.status === order.onlineStatus) : -1;

  return (
    <div className="customer-tracking min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <button
            type="button"
            onClick={() => {
              const path = window.history.state?.menuPath;
              navigatePublicPath(typeof path === 'string' && /^\/(menu|qr)\//.test(path) ? path : '/menu/default');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Menu
          </button>
          <span className="text-sm font-bold text-slate-900">Order Tracking</span>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 p-4">
        {!initialToken && !order && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <label className="block text-xs font-bold text-slate-700">Enter Tracking Token</label>
            <div className="mt-2 flex gap-2">
              <input
                value={draftToken}
                onChange={(e) => setDraftToken(e.target.value)}
                placeholder="trk_..."
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={() => draftToken.trim() === token ? void load() : setToken(draftToken.trim())}
                className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white"
              >
                Verify
              </button>
            </div>
          </div>
        )}

        {loading && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            Loading live order status...
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>{error}</div>
          </div>
        )}

        {order && (
          <>
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="tracking-state mb-4 flex items-center gap-3 rounded-xl px-3.5 py-2.5" role="status">
                {currentIdx < 0 ? <ShieldAlert size={26} /> : order.onlineStatus === 'ready' || order.onlineStatus === 'completed' ? (
                  <SuccessCheckLottie className="h-11 w-11 shrink-0" />
                ) : (
                  <CookingPulseLottie className="h-11 w-11 shrink-0" />
                )}
                <div className="text-xs">
                  <div className="font-bold">
                    {order.onlineStatus==='payment_failed' && order.paymentStatus==='confirmed' ? 'Payment received after expiry' : currentIdx < 0 ? order.onlineStatus.replace(/_/g, ' ') :
                      order.scheduledAt && order.onlineStatus === 'pending' ? (Date.parse(order.scheduledAt)+(order.slotMinutes??90)*60000 <= Date.now() ? 'Booking expired' : order.partySize ? 'Table reserved' : 'Scheduled order received') :
                      order.served && order.onlineStatus !== 'completed' ? 'Served · payment due' :
                      order.onlineStatus === 'completed'
                      ? 'Order Completed'
                      : order.onlineStatus === 'ready'
                      ? 'Your order is ready!'
                      : order.onlineStatus === 'preparing'
                      ? 'Kitchen is preparing your dishes'
                      : order.onlineStatus === 'accepted' ? 'Order accepted' : 'Order received'}
                  </div>
                  {!trackingFinished && <div className="text-[11px]">Live status updates automatically</div>}
                </div>
              </div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-500">{order.outletName}</div>
                  <h1 className="text-lg font-extrabold text-slate-900">
                    Order #{order.orderNumber}
                  </h1>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold uppercase text-slate-700">
                      {order.orderType.replace('_', ' ')}
                    </span>
                    {order.orderType === 'dine_in' && order.tableCode && (
                      <span className="rounded-full bg-orange-50 px-2.5 py-0.5 font-semibold text-orange-700">
                        Table {order.tableCode}
                      </span>
                    )}
                    {['pending', 'accepted', 'preparing'].includes(order.onlineStatus) && order.estimatedPrepMinutes > 0 && <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> Est. {order.estimatedPrepMinutes} mins
                    </span>}
                  </div>
                </div>
                <div className="text-right">
                  <span
                    className={`inline-block rounded-full px-3 py-1 text-xs font-bold uppercase ${
                      order.onlineStatus === 'cancelled' ||
                      order.onlineStatus === 'rejected' ||
                      order.onlineStatus === 'payment_failed'
                        ? 'bg-rose-100 text-rose-700'
                        : order.onlineStatus === 'completed' || order.onlineStatus === 'ready'
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {order.onlineStatus==='payment_failed' && order.paymentStatus==='confirmed' ? 'Payment review' : order.served && order.onlineStatus==='ready' ? 'Served' : order.scheduledAt && order.onlineStatus==='pending'
                      ? (Date.parse(order.scheduledAt)+(order.slotMinutes??90)*60000<=Date.now() ? 'Expired' : order.partySize ? 'Reserved' : 'Scheduled')
                      : order.onlineStatus.replace('_', ' ')}
                  </span>
                  <div className="mt-1 text-[11px] font-medium text-slate-500">
                    {order.paymentMode === 'test' && <span className="inline-block mr-1 rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900">TEST MODE</span>}
                    Payment: {order.paymentStatus.replace('_',' ').toUpperCase()} ({order.paymentMethod.replace(/_/g, ' ')})
                  </div>
                </div>
              </div>

              {order.paymentDeadline && (refundPending || order.paymentStatus==='refunded' || order.paymentStatus==='refund_review') &&
                <div role="status" className="mt-4 rounded-xl bg-[#fff5e4] p-3 text-sm text-[#123d32]">
                  <strong>{formatRupees(order.totalPaise)} · {refundPending ? 'Refund in progress' : order.paymentStatus==='refunded' ? 'Refund processed' : 'Refund needs attention'}</strong>
                  <p>{refundPending ? 'Your booking is cancelled. We will update this page after Razorpay confirms the refund.' : order.paymentStatus==='refunded' ? 'Refunded to the original payment method. Your bank may take time to show the credit.' : 'Contact the outlet with your order number to check the refund.'}</p>
                </div>}
              <BookingPayment key={order.orderId} order={order} token={token} reload={async()=>{await load()}}/>
              {order.scheduledAt && <div className="booking-slot mt-4">
                <strong>{order.partySize ? 'Arrival' : order.orderType === 'delivery' ? 'Delivery' : 'Collection'} · {new Date(order.scheduledAt).toLocaleString('en-IN', {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})} IST</strong>
                {order.partySize && <span>{order.partySize} guests · {order.slotMinutes??90} minutes</span>}
                {order.partySize && order.onlineStatus === 'pending' && Date.parse(order.scheduledAt)+(order.slotMinutes??90)*60000>Date.now() && <span>Check in with staff at your reserved time.</span>}
              </div>}
              {order.onlineStatus==='awaiting_payment' || order.onlineStatus==='payment_failed' ? null : order.onlineStatus === 'rejected' || order.onlineStatus === 'cancelled' ? (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
                  <XCircle className="h-4 w-4" />
                  This order was {order.onlineStatus}.
                </div>
              ) : (
                <div className="tracking-steps mt-5 grid gap-2">
                  {STEPS.map((step, idx) => {
                    const done = currentIdx >= idx;
                    return (
                      <div key={step.status} data-done={done} aria-current={currentIdx === idx ? "step" : undefined} className="text-center">
                        <div
                          className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold ${
                            done
                              ? 'text-white'
                              : 'border-slate-200 bg-slate-100 text-slate-400'
                          }`}
                        >
                          {done ? <CheckCircle2 className="h-4 w-4" /> : idx + 1}
                        </div>
                        <div
                          className={`mt-1.5 text-[10px] font-semibold ${
                            done ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {order.served && step.status === 'ready' ? 'Served' : order.scheduledAt && step.status === 'pending' ? 'Booked' : step.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {(!serverOrder || order.canCancel) && (order.onlineStatus === 'pending' || order.onlineStatus === 'accepted') && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  {prepaid && confirmRefund && <div className="mb-3 rounded-xl bg-orange-50 p-3 text-sm">
                    Release your slot and request a full refund of {formatRupees(order.totalPaise)} to the original payment method?
                    <button type="button" className="block py-2 font-semibold underline" onClick={()=>setConfirmRefund(false)}>Keep booking</button>
                  </div>}
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={() => prepaid && !confirmRefund ? setConfirmRefund(true) : void handleCustomerCancel()}
                    className="rounded-xl border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    {cancelling ? 'Cancelling...' : prepaid ? confirmRefund ? 'Confirm cancellation & refund' : 'Cancel booking' : 'Cancel Order'}
                  </button>
                </div>
              )}
            </motion.section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <UtensilsCrossed className="h-4 w-4 text-orange-600" /> Order Items
              </h2>
              <div className="mt-3 divide-y divide-slate-100">
                {order.items.map((item, i) => (
                  <div key={i} className="flex items-start justify-between py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {item.quantity}x {item.itemName}
                        {item.variantName ? ` (${item.variantName})` : ''}
                      </div>
                      {item.addons.length > 0 && (
                        <div className="text-[11px] text-slate-500">
                          + {item.addons.map((a) => a.name).join(', ')}
                        </div>
                      )}
                      {item.notes && (
                        <div className="text-[11px] italic text-slate-500">Note: {item.notes}</div>
                      )}
                    </div>
                    <span className="font-bold text-slate-800">
                      {formatRupees(item.lineTotalPaise)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="guest-receipt mt-3 space-y-1.5 rounded-xl border p-4 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>{formatRupees(order.subtotalPaise)}</span>
                </div>
                {order.discountPaise > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatRupees(order.discountPaise)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Taxes (GST)</span>
                  <span>{formatRupees(order.taxPaise)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-2 text-sm font-extrabold text-slate-900">
                  <span>Total</span>
                  <span>{formatRupees(order.totalPaise)}</span>
                </div>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
