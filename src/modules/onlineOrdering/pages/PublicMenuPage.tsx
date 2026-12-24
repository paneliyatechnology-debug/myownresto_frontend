import './public-menu.css';
import './guest-order.css';
import {
  ArrowRight,
  CookingPot,
  SquaresFour,
  ListBullets,
  Storefront,
  Clock,
  MapPin,
  Minus,
  Phone,
  Plus,
  MagnifyingGlass as Search,
  ShoppingBag,
  Sparkle as Sparkles,
  Tag,
  ForkKnife as UtensilsCrossed,
  WifiSlash as WifiOff,
  X,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatRupees, getSessionUser } from '../../../api/client';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { CartLine, MenuItem } from '../../../types/pos';
import { CustomerItemModal } from '../components/CustomerItemModal';
import { DietaryBadge } from '../components/DietaryBadge';
import { validateItemCustomization } from '../services/customizationService';
import {
  addItemToOnlineCart,
  calculateOnlineCartTotals,
  clearOnlineCart,
  getActiveOnlineCart,
  updateOnlineCartLineQty,
} from '../services/onlineCartService';
import {
  loadPublicMenuFromServer,
  loadPublicQrFromServer,
  loadPublicOutletMenu,
  type PublicMenuPayload,
} from '../services/publicMenuService';
import { resolveQrToken } from '../services/qrCodeService';
import { openTestRazorpayCheckout, publicPost } from '../services/razorpayCheckout';
import type {
  OnlineCartRecord,
  OnlineOrderType,
  OnlinePaymentMethod,
} from '../types/onlineOrdering';
import { paymentDescriptions, paymentMethodsForOrder } from '../utils/checkoutOptions';
import { navigatePublicPath } from '../utils/publicRouteParser';

interface PublicMenuPageProps {
  outletSlug?: string;
  tableCode?: string;
  qrToken?: string;
}

type PublicMenuItem = MenuItem & {
  originalPricePaise?: number;
  discountedPricePaise?: number | null;
  prepTimeMins?: number;
  isRecommended?: boolean;
};

export function PublicMenuPage({ outletSlug, tableCode, qrToken }: PublicMenuPageProps) {
  const [menuData, setMenuData] = useState<PublicMenuPayload | null>(null);
  const retail = menuData?.outlet.outletType === 'shop';
  const [serverMenu, setServerMenu] = useState(false);
  const [lockedTableCode, setLockedTableCode] = useState<string | null>(null);
  const [orderSource, setOrderSource] = useState<'qr_menu' | 'online_menu'>('online_menu');
  const [orderType, setOrderType] = useState<OnlineOrderType>('dine_in');

  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [dietFilter, setDietFilter] = useState<'all' | 'veg' | 'non_veg'>('all');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<OnlineCartRecord | null>(null);
  const [selectedItem, setSelectedItem] = useState<PublicMenuItem | null>(null);
  const [pendingConflictLine, setPendingConflictLine] = useState<CartLine | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // Checkout form state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [later, setLater] = useState(false);
  const [bookingTime, setBookingTime] = useState('');
  const [guests, setGuests] = useState('2');
  const reserve = orderType === 'dine_in' && !lockedTableCode;
  const scheduled = reserve || (!lockedTableCode && later);
  const lead = Math.max(15,menuData?.outlet.estimatedPrepMinutes || 0);
  const earliest = new Date(Date.now() + (lead + 1) * 60000);
  const localMin = new Date(earliest.getTime() + 330*60000).toISOString().slice(0,16);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountPaise: number } | null>(null);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<OnlinePaymentMethod>('cash_at_outlet');

  const [verifiedTestPayment, setVerifiedTestPayment] = useState<{
    orderId: string;
    orderNumber?: string;
    paymentId: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const serverOrderRef = useRef<{ orderId: string; orderNumber?: string; trackingToken: string } | null>(null);
  const serverIdempotencyRef = useRef(crypto.randomUUID());
  const gatewayResponseRef = useRef<{
    razorpay_payment_id: string;
    razorpay_order_id: string;
    razorpay_signature: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    if (!menuData?.outlet.outletId || !serverMenu) return;
    try {
      const saved = sessionStorage.getItem(`rasoios_verified_test_${menuData.outlet.outletId}`);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (typeof parsed.orderId === 'string' && typeof parsed.paymentId === 'string') {
        setVerifiedTestPayment(parsed);
      }
    } catch {
      /* Storage may be unavailable; the current session still works. */
    }
  }, [menuData?.outlet.outletId, serverMenu]);

  const availablePaymentMethods = useMemo(
    () => paymentMethodsForOrder(menuData?.outlet.enabledPaymentMethods ?? [], orderType)
      .filter((method) => !serverMenu || method === 'cash_at_outlet' || method === 'pay_at_pickup' ||
        (method==='online_gateway' && (scheduled ? Boolean(menuData?.outlet.bookingPolicy?.advance && menuData.outlet.gatewayMode)
          : menuData?.outlet.gatewayMode==='test' && (import.meta.env.DEV || import.meta.env.VITE_ENABLE_RAZORPAY_TEST_CHECKOUT === 'true')))),
    [menuData?.outlet, orderType, serverMenu, scheduled],
  );

  useEffect(() => {
    if (availablePaymentMethods.length && !availablePaymentMethods.includes(paymentMethod)) {
      setPaymentMethod(availablePaymentMethods[0]);
    }
  }, [availablePaymentMethods, paymentMethod]);

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let resolvedSlug =
        outletSlug === 'outlet-default'
          ? getSessionUser()?.outletId || outletSlug
          : outletSlug || 'default';
      let resolvedTable = tableCode;
      let requestedMode: string | undefined;
      const nextSource: 'qr_menu' | 'online_menu' = qrToken ? 'qr_menu' : 'online_menu';

      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      setLockedTableCode(null);
      if (qrToken) {
        const qrCtx = offline ? await resolveQrToken(qrToken) : await loadPublicQrFromServer(qrToken);
        resolvedSlug = qrCtx.outletSlug;
        resolvedTable = qrCtx.tableCode || undefined;
        requestedMode = qrCtx.qr.qrType === 'table_ordering' || qrCtx.orderType !== 'dine_in' ? qrCtx.orderType : undefined;
        setOrderType(qrCtx.orderType);
        if (qrCtx.qr.qrType === 'table_ordering' && qrCtx.tableCode) {
          setLockedTableCode(qrCtx.tableCode);
          requestedMode = "dine_in";
        }
      } else if (tableCode) {
        requestedMode = 'dine_in';
        setOrderType('dine_in');
      }

      setOrderSource(nextSource);
      const data = offline
        ? await loadPublicOutletMenu(resolvedSlug, resolvedTable)
        : await loadPublicMenuFromServer(resolvedSlug, resolvedTable);
      if(!resolvedTable && data.outlet.bookingsEnabled===false)data.outlet.dineInEnabled=false;
      setServerMenu(!offline);
      setMenuData(data);

      const requestedEnabled = requestedMode === 'takeaway' ? data.outlet.takeawayEnabled
        : requestedMode === 'pickup' ? data.outlet.pickupEnabled
        : requestedMode === 'dine_in' && data.outlet.dineInEnabled;
      if (!requestedEnabled) {
        if (data.outlet.outletType === 'cloud_kitchen' && data.outlet.deliveryEnabled) setOrderType('delivery');
        else if (data.outlet.takeawayEnabled) setOrderType('takeaway');
        else if (data.outlet.pickupEnabled) setOrderType('pickup');
        else if (data.outlet.deliveryEnabled) setOrderType('delivery');
        else if (data.outlet.dineInEnabled) setOrderType('dine_in');
      }
      if (data.outlet.enabledPaymentMethods.length > 0) {
        setPaymentMethod(data.outlet.enabledPaymentMethods[0]);
      }

      const existingCart = await getActiveOnlineCart(data.outlet.outletId);
      setCart(existingCart);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load menu');
    } finally {
      setLoading(false);
    }
  }, [outletSlug, tableCode, qrToken]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  useEffect(() => {
    if (isOnline && !serverMenu && menuData && !loading && !error) void load();
  }, [isOnline, serverMenu, menuData, loading, error, load]);

  const [compact, setCompact] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  function chooseCategory(id: string) {
    setActiveCategory(id);
    if (workspace.current && workspace.current.getBoundingClientRect().top < 0) {
      workspace.current.scrollIntoView({ block: 'start' });
    }
  }

  const categoryItemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!menuData) return counts;
    for (const item of menuData.items) {
      counts.set(item.categoryId, (counts.get(item.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [menuData]);

  const filteredItems = useMemo<PublicMenuItem[]>(() => {
    if (!menuData) return [];
    const q = search.trim().toLowerCase();
    const matchingCategories = new Set(menuData.categories.filter(c => c.name.toLowerCase().includes(q)).map(c => c.id));
    return (menuData.items as PublicMenuItem[]).filter((item) => {
      if (activeCategory !== 'all' && item.categoryId !== activeCategory) return false;
      if (dietFilter === 'veg' && item.dietaryType !== 'veg') return false;
      if (dietFilter === 'non_veg' && item.dietaryType === 'veg') return false;
      if (q && !matchingCategories.has(item.categoryId) && !item.name.toLowerCase().includes(q) && !(item.description || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [menuData, activeCategory, dietFilter, search]);

  const groupedSections = useMemo(() => {
    if (!menuData) return [];
    const catMap = new Map(menuData.categories.map((c) => [c.id, c]));
    const byCat = new Map<string, PublicMenuItem[]>();
    for (const item of filteredItems) {
      const list = byCat.get(item.categoryId) ?? [];
      list.push(item);
      byCat.set(item.categoryId, list);
    }

    const sections: Array<{ id: string; name: string; items: PublicMenuItem[] }> = [];
    for (const cat of menuData.categories) {
      const items = byCat.get(cat.id);
      if (items && items.length > 0) {
        sections.push({ id: cat.id, name: cat.name, items });
      }
    }
    for (const [catId, items] of byCat.entries()) {
      if (!catMap.has(catId) && items.length > 0) {
        sections.push({ id: catId, name: 'More items', items });
      }
    }
    return sections;
  }, [menuData, filteredItems]);

  const cartLines = cart?.lines ?? [];
  const totals = useMemo(
    () => calculateOnlineCartTotals(cartLines, appliedCoupon?.discountPaise || 0),
    [cartLines, appliedCoupon],
  );
  const cartItemCount = cartLines.reduce((s, l) => s + l.quantity, 0);

  const itemCartInfo = useMemo(() => {
    const map = new Map<string, { qty: number; simpleLineId?: string }>();
    for (const line of cartLines) {
      const prev = map.get(line.item.id) ?? { qty: 0 };
      const isSimple = !line.variantName && line.addons.length === 0 && !line.notes;
      map.set(line.item.id, {
        qty: prev.qty + line.quantity,
        simpleLineId: isSimple ? line.lineId : prev.simpleLineId,
      });
    }
    return map;
  }, [cartLines]);

  const handleAddLine = async (line: CartLine, replaceOtherOutletCart = false) => {
    if (!menuData) return;
    try {
      const nextCart = await addItemToOnlineCart({
        organizationId: menuData.outlet.organizationId,
        brandId: menuData.outlet.brandId,
        outletId: menuData.outlet.outletId,
        outletSlug: menuData.outlet.outletSlug,
        orderType,
        tableCode: orderType === 'dine_in' ? lockedTableCode || null : null,
        qrToken: qrToken || null,
        line,
        replaceOtherOutletCart,
      });
      setCart(nextCart);
      setSelectedItem(null);
      setPendingConflictLine(null);
    } catch (e) {
      if (e instanceof Error && e.message === 'OUTLET_CART_CONFLICT') {
        setPendingConflictLine(line);
      } else {
        setError(e instanceof Error ? e.message : 'Could not add item to cart');
      }
    }
  };

  const handleQuickAdd = (item: PublicMenuItem) => {
    if (!item.isAvailable) return;
    const hasCustomizations = Boolean(item.variants?.length || item.addons?.length);
    if (hasCustomizations) {
      setSelectedItem(item);
      return;
    }
    const res = validateItemCustomization(item, {
      selectedAddonIds: [],
      quantity: 1,
    });
    if (res.valid && res.cartLine) {
      void handleAddLine(res.cartLine);
    } else {
      setSelectedItem(item);
    }
  };

  const handleQtyChange = async (lineId: string, delta: number) => {
    if (!menuData) return;
    const next = await updateOnlineCartLineQty(menuData.outlet.outletId, lineId, delta);
    setCart(next);
  };

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponMsg(null);
  }, [cart, orderType]);

  const handleApplyCoupon = async () => {
    if (!menuData || !couponInput.trim()) return;
    try {
      const coupon = await publicPost<{ code: string; discountPaise: number }>(
        '/api/v1/public/menu/' + encodeURIComponent(menuData.outlet.outletId) + '/coupon',
        { code: couponInput, subtotalPaise: totals.subtotalPaise },
      );
      setAppliedCoupon(coupon);
      setCouponMsg(`Applied ${coupon.code} (-${formatRupees(coupon.discountPaise)})`);
    } catch (e) {
      setAppliedCoupon(null);
      setCouponMsg(e instanceof Error ? e.message : 'Coupon not eligible');
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!menuData || cartLines.length === 0) return;
    if (!navigator.onLine) {
      setError('Reconnect to send your order. Your cart is saved.');
      return;
    }
    if (serverMenu) {
      if (!menuData.outlet.guestCheckoutEnabled) {
        setError('Guest checkout is disabled for this outlet. Contact the business.');
        return;
      }
      if (!availablePaymentMethods.includes(paymentMethod)) {
        setError('Select an available payment method.');
        return;
      }
      if (scheduled && (!bookingTime || new Date(bookingTime+'+05:30').getTime() < Date.now()+lead*60000)) {
        setError('Choose a later date and time.');
        return;
      }
      if (serverOrderRef.current && paymentMethod !== 'online_gateway') {
        setError('An online order is already awaiting payment. Resume checkout to finish it.');
        return;
      }
      setSubmitting(true);
      setError(null);
      try {
        const order =
          serverOrderRef.current ??
          (await publicPost<{ orderId: string; orderNumber?: string; trackingToken: string }>(
            '/api/v1/public/orders',
            {
              outletSlug: menuData.outlet.outletId,
              source: orderSource,
              orderType,
              qrToken: qrToken || undefined,
              tableCode: orderType === 'dine_in' ? lockedTableCode || undefined : undefined,
              customerName,
              customerPhone,
              customerEmail: customerEmail || undefined,
              customerNotes: customerNotes || undefined,
              scheduledAt: scheduled ? new Date(bookingTime+'+05:30').toISOString() : undefined,
              partySize: reserve ? Number(guests) : undefined,
              couponCode: appliedCoupon?.code,
              deliveryAddress: orderType === 'delivery' ? deliveryAddress : undefined,
              paymentMethod,
              idempotencyKey: serverIdempotencyRef.current,
              items: cartLines.map((line) => ({
                itemId: line.item.id,
                variantId: line.item.variants?.find((v) => v.name === line.variantName)?.id,
                addonIds: line.addons.length ? line.addons.map((a) => a.id) : undefined,
                quantity: line.quantity,
                notes: line.notes,
              })),
            },
          ));
        if (scheduled || paymentMethod === 'cash_at_outlet' || paymentMethod === 'pay_at_pickup') {
          await clearOnlineCart(menuData.outlet.outletId);
          setCart(null);
          navigatePublicPath(`/track/${order.orderId}?token=${encodeURIComponent(order.trackingToken)}`);
          return;
        }
        serverOrderRef.current = order;
        const path = `/api/v1/public/orders/${encodeURIComponent(order.orderId)}/razorpay-test`;
        let result = gatewayResponseRef.current;
        if (!result) {
          const checkout = await publicPost<{
            keyId: string;
            razorpayOrderId: string;
            amount: number;
            currency: string;
          }>(path, { token: order.trackingToken });
          result = await openTestRazorpayCheckout({
            key: checkout.keyId,
            order_id: checkout.razorpayOrderId,
            amount: checkout.amount,
            currency: checkout.currency,
            name: menuData.outlet.displayName,
            prefill: {
              name: customerName,
              contact: customerPhone,
              email: customerEmail || undefined,
            },
          });
          if (result.razorpay_order_id !== checkout.razorpayOrderId) {
            throw new Error('Payment order mismatch. Contact the business.');
          }
          gatewayResponseRef.current = result;
        }
        const verified = await publicPost<{ verified: boolean; appliedToOrder: boolean }>(
          `${path}/verify`,
          {
            token: order.trackingToken,
            paymentId: result.razorpay_payment_id,
            signature: result.razorpay_signature,
          },
        );
        if (!verified.verified) {
          throw new Error('Payment verification is pending. Contact the business before paying again.');
        }
        if (!verified.appliedToOrder) {
          const saved = {
            orderId: order.orderId,
            orderNumber: order.orderNumber,
            paymentId: result.razorpay_payment_id,
          };
          setVerifiedTestPayment(saved);
          try {
            sessionStorage.setItem(
              `rasoios_verified_test_${menuData.outlet.outletId}`,
              JSON.stringify(saved),
            );
          } catch {
            /* Keep the result visible in memory. */
          }
          return;
        }
        await clearOnlineCart(menuData.outlet.outletId);
        setCart(null);
        navigatePublicPath(`/track/${order.orderId}?token=${encodeURIComponent(order.trackingToken)}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to place order');
      } finally {
        setSubmitting(false);
      }
    }
  };

  useEffect(() => {
    if (!checkoutOpen && !selectedItem) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || pendingConflictLine) return;
      if (selectedItem) setSelectedItem(null);
      else if (!submitting) setCheckoutOpen(false);
    };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [checkoutOpen, selectedItem, submitting, pendingConflictLine]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F9FA]">
        <div className="border-b border-slate-200 bg-white">
          <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
            <div className="flex items-center gap-4">
              <div className="h-14 w-14 animate-pulse rounded-2xl bg-slate-200" />
              <div className="space-y-2">
                <div className="h-5 w-44 animate-pulse rounded-md bg-slate-200" />
                <div className="h-3.5 w-32 animate-pulse rounded-md bg-slate-100" />
              </div>
            </div>
            <div className="mt-5 h-10 w-72 animate-pulse rounded-xl bg-slate-100" />
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
          <div className="guest-grid">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error && !menuData) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
            <UtensilsCrossed className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-base font-bold text-slate-900">Menu Unavailable</h1>
          <p role="alert" className="mt-1.5 text-sm leading-relaxed text-slate-600">{error}</p>
          <button type="button" className="mt-4 rounded-xl bg-[#123d33] px-5 py-3 text-sm font-semibold text-white" onClick={() => void load()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!menuData) return null;
  const { outlet } = menuData;
  const hasActiveFilters = activeCategory !== 'all' || dietFilter !== 'all' || search.trim().length > 0;

  return (
    <div className="customer-menu min-h-screen bg-[#F8F9FA] pb-28 text-slate-900">
      {/* Outlet Header */}
      <header className="guest-banner">
        <div className="guest-width guest-header">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="guest-brand flex items-start gap-3.5 sm:gap-4">
              {outlet.logoUrl ? (
                <img
                  src={outlet.logoUrl}
                  alt={outlet.displayName}
                  className="h-14 w-14 shrink-0 rounded-2xl border border-slate-200 object-cover shadow-sm"
                />
              ) : (
                <img className="guest-logo" src="/myownresto.svg" width="56" height="56" alt="MyOwnResto" />
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                    {outlet.displayName}
                  </h1>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D63ED]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#1D63ED]" />
                    {retail ? 'Catalogue' : 'Digital Menu'}
                  </span>
                </div>

                {outlet.description && (
                  <p className="mt-1 max-w-xl text-xs leading-relaxed guest-info">
                    {outlet.description}
                  </p>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs guest-info">
                  {outlet.locationText && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      {outlet.locationText}
                    </span>
                  )}
                  {outlet.openingHoursText && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {outlet.openingHoursText}
                    </span>
                  )}
                  {outlet.contactPhone && (
                    <a
                      href={`tel:${outlet.contactPhone}`}
                      className="inline-flex items-center gap-1.5 transition hover:text-orange-200"
                    >
                      <Phone className="h-3.5 w-3.5 text-slate-400" />
                      {outlet.contactPhone}
                    </a>
                  )}
                  {outlet.estimatedPrepMinutes > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      ~{outlet.estimatedPrepMinutes} mins prep
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {lockedTableCode && (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#C7D9FD] bg-[#EEF4FF] px-3.5 py-2 text-xs font-bold text-[#1D63ED]">
                  <UtensilsCrossed className="h-3.5 w-3.5" />
                  Table {lockedTableCode}
                </span>
              )}
              {cartItemCount > 0 && (
                <button
                  type="button"
                  onClick={() => setCheckoutOpen(true)}
                  className="hidden items-center gap-2 rounded-xl bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#1550C8] sm:inline-flex"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  <span>
                    {cartItemCount} · {formatRupees(totals.grandTotalPaise)}
                  </span>
                </button>
              )}
            </div>
          </div>

          {!isOnline && (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-xs text-slate-700">
              <WifiOff className="h-4 w-4 shrink-0 text-slate-600" />
              <span>
                You appear offline. You can browse cached items, but online order confirmation
                requires internet connectivity.
              </span>
            </div>
          )}

          {orderType === 'dine_in' && !lockedTableCode && !menuData.availableTables.length &&
            <p className="mt-3 text-sm" role="status">No tables available. Please ask staff before ordering.</p>}
          {/* Order Type Segmented Control & Table Selector */}
          <div className="guest-modes flex flex-wrap items-center gap-2.5">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100 p-1">
              {(
                [
                  { id: 'dine_in', label: lockedTableCode ? 'Dine-In' : 'Book a table', enabled: outlet.dineInEnabled && Boolean(lockedTableCode || menuData.availableTables.length) },
                  { id: 'takeaway', label: 'Takeaway', enabled: outlet.takeawayEnabled && !lockedTableCode },
                  { id: 'pickup', label: 'Pickup', enabled: outlet.pickupEnabled && !lockedTableCode },
                  { id: 'delivery', label: 'Delivery', enabled: outlet.deliveryEnabled && !lockedTableCode },
                ] as const
              )
                .filter((o) => o.enabled)
                .map((opt) => {
                  const active = orderType === opt.id;
                  return (
                    <button
                      key={opt.id} aria-pressed={active}
                      type="button"
                      onClick={() => {setOrderType(opt.id); setError(null);}}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'bg-[#1D63ED] text-white shadow-sm'
                          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
            </div>

            {reserve && <p className="text-xs">Choose your arrival time and party size at checkout.</p>}
          </div>
        </div>
      </header>

      {/* Sticky Search, Diet & Category Bar */}
      <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 shadow-[0_1px_3px_rgba(15,23,42,0.04)] backdrop-blur-md">
        <div className="guest-width guest-tools">
          <h2>{retail ? 'Catalogue' : 'Our menu'}</h2>
          <div className="guest-filters">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search items or categories..."
                aria-label="Search items"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-9 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#1D63ED] focus:bg-white focus:ring-2 focus:ring-[#1D63ED]/15"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {!retail && <div
              role="group"
              aria-label="Dietary filter"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100 p-1"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'veg', label: 'Veg' },
                  { id: 'non_veg', label: 'Non-Veg' },
                ] as const
              ).map((d) => {
                const active = dietFilter === d.id;
                return (
                  <button
                    key={d.id} aria-pressed={active}
                    type="button"
                    onClick={() => setDietFilter(d.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-[#111827] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                    }`}
                  >
                    {d.id === 'veg' && <DietaryBadge type="veg" size="sm" />}
                    {d.id === 'non_veg' && <DietaryBadge type="non_veg" size="sm" />}
                    <span>{d.label}</span>
                  </button>
                );
              })}
            </div>}
            <div className="guest-layout">
              <button type="button" aria-label="Grid view" aria-pressed={!compact} onClick={() => setCompact(false)}><SquaresFour weight="fill" /></button>
              <button type="button" aria-label="List view" aria-pressed={compact} onClick={() => setCompact(true)}><ListBullets weight="bold" /></button>
            </div>
          </div>
        </div>
      </div>

      <div className="guest-width guest-workspace" ref={workspace}>
        <nav className="guest-categories" aria-label="Categories">
          <h2>Categories</h2>
          <button type="button" aria-pressed={activeCategory === 'all'} onClick={() => chooseCategory('all')}>
            <SquaresFour weight="duotone" />
            All items <small>{menuData.items.length}</small>
          </button>
          {menuData.categories.map(cat => {
            const count = categoryItemCounts.get(cat.id);
            if (!count) return null;
            const photo = menuData.items.find(i => i.categoryId === cat.id && i.imageUrl)?.imageUrl;
            return (
              <button key={cat.id} type="button" aria-pressed={activeCategory === cat.id} onClick={() => chooseCategory(cat.id)}>
                {photo ? <img src={photo} loading="lazy" alt="" /> : retail ? <Storefront /> : <CookingPot />}
                {cat.name} <small>{count}</small>
              </button>
            );
          })}
        </nav>
      <main className={compact ? 'guest-list' : ''}>
        {error && (
          <div className="mb-5 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3 text-xs font-medium text-slate-900">
            {error}
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <UtensilsCrossed className="mx-auto h-7 w-7 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-800">No items match your filter</p>
            <p className="mt-1 text-xs text-slate-500">
              Try clearing your search or changing the filters.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('all');
                  setDietFilter('all');
                  setSearch('');
                }}
                className="mt-4 rounded-xl bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1550C8]"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-8">
            {groupedSections.map((section) => (
              <section key={section.id} aria-labelledby={`cat-heading-${section.id}`}>
                <div className="mb-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2.5">
                    <h2
                      id={`cat-heading-${section.id}`}
                      className="text-base font-bold tracking-tight text-slate-900 sm:text-lg"
                    >
                      {section.name}
                    </h2>
                    <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      {section.items.length}
                    </span>
                  </div>
                  <div className="h-px flex-1 bg-slate-200/80" />
                </div>

                <div className="guest-grid">
                  {section.items.map((item) => {
                    const cartMeta = itemCartInfo.get(item.id);
                    const qtyInCart = cartMeta?.qty ?? 0;
                    const hasCustomizations = Boolean(item.variants?.length || item.addons?.length);
                    const hasDiscount =
                      typeof item.originalPricePaise === 'number' &&
                      item.originalPricePaise > item.basePricePaise;

                    return (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedItem(item)}
                        onKeyDown={(e) => {
                          if (e.currentTarget === e.target && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            setSelectedItem(item);
                          }
                        }}
                        data-selected={qtyInCart > 0}
                        className={`guest-dish group flex cursor-pointer items-stretch justify-between gap-4 rounded-2xl border bg-white p-4 transition-all duration-150 ${
                          qtyInCart > 0
                            ? 'border-[#1D63ED]/60 ring-1 ring-[#1D63ED]/15 shadow-sm'
                            : 'border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#1D63ED]/40 hover:shadow-md'
                        } ${!item.isAvailable ? 'opacity-60' : ''}`}
                      >
                        <div className="guest-cover">
                          {item.imageUrl ? <img loading="lazy" decoding="async" className="guest-photo" src={item.imageUrl} alt="" /> :
                            retail ? <Storefront weight="duotone" /> : <CookingPot weight="duotone" />}
                          {item.isRecommended && <span className="guest-popular"><Sparkles weight="fill" /> Popular</span>}
                        </div>
                        <div className="guest-copy">
                          <div>
                            <h3>
                              {!retail && <DietaryBadge type={item.dietaryType} size="sm" />}
                              {item.name}
                            </h3>
                            <div className="guest-detail">
                              {!!item.prepTimeMins && <span><Clock /> {item.prepTimeMins} min</span>}
                              <span>{hasCustomizations ? 'Customizable' : `GST ${item.gstRate}%`}</span>
                            </div>
                            {item.description && (
                              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">
                                {item.description}
                              </p>
                            )}
                          </div>

                          <div className="guest-price">
                            <span className="num text-[15px] font-bold text-slate-900">
                              {formatRupees(item.basePricePaise)}
                            </span>
                            {hasDiscount && (
                              <span className="num text-xs text-slate-400 line-through">
                                {formatRupees(item.originalPricePaise!)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="guest-add" onClick={(e) => e.stopPropagation()}>
                          {!item.isAvailable ? (
                            <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400">
                              Sold Out
                            </span>
                          ) : qtyInCart > 0 && cartMeta?.simpleLineId && !hasCustomizations ? (
                            <div className="guest-quantity inline-flex items-center rounded-xl border p-0.5">
                              <button
                                type="button"
                                aria-label={`Remove one ${item.name}`}
                                onClick={() => void handleQtyChange(cartMeta.simpleLineId!, -1)}
                                className="rounded-lg p-1.5 transition hover:bg-white"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="num min-w-[24px] text-center text-xs font-bold">
                                {qtyInCart}
                              </span>
                              <button
                                type="button"
                                aria-label={`Add one more ${item.name}`}
                                onClick={() => void handleQtyChange(cartMeta.simpleLineId!, 1)}
                                className="rounded-lg p-1.5 transition hover:bg-white"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleQuickAdd(item)}
                              className="guest-add-button"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {qtyInCart > 0 ? `Add (${qtyInCart})` : 'Add'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>
      </div>

      {/* Floating Sticky Cart Bar */}
      {cartItemCount > 0 && (
        <div className="fixed inset-x-0 bottom-3 z-30 px-4 sm:bottom-4">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 rounded-2xl bg-[#111827] px-4 py-3 text-white shadow-xl shadow-slate-900/20 sm:px-5">
            <div className="min-w-0">
              <div className="num text-sm font-bold">
                {cartItemCount} item{cartItemCount > 1 ? 's' : ''} · {formatRupees(totals.grandTotalPaise)}
              </div>
              <div className="text-[11px] text-slate-300">
                Incl. GST &amp; applied discounts
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="inline-flex shrink-0 items-center gap-2 rounded-xl guest-view-cart px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#1550C8] sm:px-5"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>View Cart</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {selectedItem && (
        <CustomerItemModal
          item={selectedItem}
          retail={retail}
          onClose={() => setSelectedItem(null)}
          onAdd={(line) => void handleAddLine(line)}
        />
      )}

      {pendingConflictLine && (
        <ConfirmDialog
          open={true}
          title="Replace Existing Cart?"
          description="Your cart currently has items from another outlet. Clear that cart and add this item?"
          confirmLabel="Replace Cart"
          danger
          onCancel={() => setPendingConflictLine(null)}
          onConfirm={() => void handleAddLine(pendingConflictLine, true)}
        />
      )}

      {/* Checkout Drawer */}
      {checkoutOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 backdrop-blur-sm"
          onClick={() => setCheckoutOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Your Order"
            onClick={(e) => e.stopPropagation()}
            className="checkout-sheet flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2><ShoppingBag weight="duotone" /> {verifiedTestPayment ? 'Payment' : 'Checkout'}</h2>
                <p className="text-[11px]">
                  {outlet.displayName} · {reserve ? 'Table reservation' : orderType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close cart"
                onClick={() => setCheckoutOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {verifiedTestPayment ? (
              <div role="status" className="checkout-scroll flex-1 space-y-4 overflow-y-auto p-5">
                <div className="rounded-2xl border border-[#C7D9FD] bg-[#EEF4FF] p-4 text-sm text-slate-900">
                  <div className="font-bold text-[#1D63ED]">Test payment verified</div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-700">
                    No real money was collected. The restaurant order is not confirmed and has not
                    been sent to the POS or kitchen.
                  </p>
                </div>
                <div className="space-y-2 rounded-2xl border border-slate-200 p-4 text-xs text-slate-600">
                  <p>
                    Order:{' '}
                    <strong className="break-all text-slate-900">
                      {verifiedTestPayment.orderNumber || verifiedTestPayment.orderId}
                    </strong>
                  </p>
                  <p>
                    Test payment:{' '}
                    <strong className="break-all text-slate-900">
                      {verifiedTestPayment.paymentId}
                    </strong>
                  </p>
                </div>
                <p className="text-xs text-slate-500">
                  Share these references with the business. Do not pay again for this order.
                </p>
                <button
                  type="button"
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  onClick={() => {
                    try {
                      sessionStorage.removeItem(`rasoios_verified_test_${outlet.outletId}`);
                    } catch {
                      /* Ignore unavailable storage. */
                    }
                    serverOrderRef.current = null;
                    gatewayResponseRef.current = null;
                    serverIdempotencyRef.current = crypto.randomUUID();
                    setVerifiedTestPayment(null);
                  }}
                >
                  Start a different test order
                </button>
              </div>
            ) : (
              <form onSubmit={handlePlaceOrder} className="flex flex-1 flex-col overflow-hidden">
                <div className="checkout-scroll flex-1 space-y-4 overflow-y-auto p-5">
                  {cartLines.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                      Your cart is empty. Add items from the menu to get started.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <h3>Your cart <small>{cartItemCount}</small></h3>
                      {cartLines.map((line) => (
                        <div
                          key={line.lineId}
                          className="checkout-line flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs"
                        >
                          {line.item.imageUrl && <img src={line.item.imageUrl} alt="" />}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {!retail && <DietaryBadge type={line.item.dietaryType} size="sm" />}
                              <span className="font-semibold text-slate-900">
                                {line.item.name}
                                {line.variantName ? ` (${line.variantName})` : ''}
                              </span>
                            </div>
                            {line.addons.length > 0 && (
                              <div className="mt-0.5 pl-5 text-[11px] text-slate-500">
                                + {line.addons.map((a) => a.name).join(', ')}
                              </div>
                            )}
                            {line.notes && (
                              <div className="mt-0.5 pl-5 text-[11px] italic text-slate-500">
                                &ldquo;{line.notes}&rdquo;
                              </div>
                            )}
                            <div className="num mt-1 pl-5 text-[11px] font-semibold text-slate-600">
                              {formatRupees(
                                (line.unitPricePaise +
                                  line.addons.reduce((s, a) => s + a.pricePaise, 0)) *
                                  line.quantity,
                              )}
                            </div>
                          </div>

                          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                            <button
                              type="button"
                              aria-label={`Decrease ${line.item.name} quantity`}
                              onClick={() => void handleQtyChange(line.lineId, -1)}
                              className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="num w-6 text-center text-xs font-bold text-slate-900">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase ${line.item.name} quantity`}
                              onClick={() => void handleQtyChange(line.lineId, 1)}
                              className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Coupon */}
                  {serverMenu && outlet.couponsEnabled!==false && <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Tag className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          value={couponInput}
                          onChange={(e) => { setCouponInput(e.target.value); setAppliedCoupon(null); setCouponMsg(null); }}
                          placeholder="Coupon code"
                          className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-2.5 text-xs outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleApplyCoupon()}
                        className="rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Apply
                      </button>
                    </div>
                    {couponMsg && (
                      <div className="mt-1.5 text-[11px] font-semibold text-slate-700">{couponMsg}</div>
                    )}
                  </div>}

                  {!lockedTableCode && <section className="booking-slot">
                    <h3>{reserve ? 'Table reservation' : orderType === 'delivery' ? 'Delivery time' : 'Collection time'}</h3>
                    {!reserve && <div className="flex gap-2">
                      <button type="button" aria-pressed={!later} onClick={()=>setLater(false)}>As soon as possible</button>
                      <button type="button" aria-pressed={later} onClick={()=>setLater(true)}>Schedule</button>
                    </div>}
                    {outlet.bookingPolicy && <details><summary className="cursor-pointer font-semibold">Opening hours · IST</summary>
                      {outlet.bookingPolicy.week.map((day,i)=><div key={i} className="flex justify-between gap-2 py-1"><span>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]}</span>
                        <span>{day.map(s=>s.open===s.close?'24 hours':s.open+' – '+s.close+(s.close<s.open?' (+1 day)':'')).join(' / ') || 'Closed'}</span></div>)}
                    </details>}
                    {scheduled && <>
                      <label> {reserve ? 'Arrival' : 'Requested'} date &amp; time
                        <input aria-label="Booking date and time" type="datetime-local" min={localMin} required value={bookingTime} onChange={e=>{ setError(null); setBookingTime(e.target.value); }} />
                      </label>
                      {reserve && <label>Guests
                        <input type="number" min="1" step="1" required value={guests} onChange={e=>{ setError(null); setGuests(e.target.value); }} />
                      </label>}
                      <p>Allow at least {lead} minutes. Times shown in IST.
                      {reserve && ` We assign a suitable table for ${outlet.bookingPolicy?.slotMinutes??90} minutes. Check in with staff on arrival to start cooking.`}</p>
                    </>}
                  </section>}
                  {/* Customer Details */}
                  <div className="space-y-2.5">
                    <h3>Customer Details</h3>
                    {lockedTableCode && <p>Table {lockedTableCode}</p>}
                    <input
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Full Name *"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15"
                    />
                    <input
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Phone Number *"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15"
                    />
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="Email (optional)"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15"
                    />
                    {orderType === 'delivery' && (
                      <textarea
                        required
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="Delivery Address *"
                        rows={2}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#1D63ED]"
                      />
                    )}
                    <input
                      value={customerNotes}
                      onChange={(e) => setCustomerNotes(e.target.value)}
                      placeholder="Order notes (optional)"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15"
                    />
                  </div>

                  {/* Payment Method */}
                  <div className="space-y-2">
                    <h3>Payment Method</h3>
                    <div className="grid grid-cols-2 gap-2">
                      {availablePaymentMethods.map((m) => (
                        <button
                          key={m}
                          aria-pressed={paymentMethod === m}
                          type="button"
                          onClick={() => setPaymentMethod(m)}
                          className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                            paymentMethod === m
                              ? 'border-[#1D63ED] bg-[#EEF4FF] text-[#1D63ED]'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {m==='online_gateway' && scheduled ? 'Pay in advance' : m.replace(/_/g, ' ')}
                        </button>
                      ))}
                    </div>
                    {availablePaymentMethods.length ? (
                      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                        {scheduled && paymentMethod==='online_gateway'
                          ? (outlet.gatewayMode==='test'?'Razorpay test mode · No real charge.':'Pay in full via Razorpay within 10 minutes to confirm. Eligible cancellations are refunded to your original payment method.')
                          : serverMenu &&
                        paymentMethod === 'online_gateway' &&
                        (import.meta.env.DEV ||
                          import.meta.env.VITE_ENABLE_RAZORPAY_TEST_CHECKOUT === 'true')
                          ? 'Open Razorpay Test Mode checkout. No real payment is collected.'
                          : paymentDescriptions[
                              availablePaymentMethods.includes(paymentMethod)
                                ? paymentMethod
                                : availablePaymentMethods[0]
                            ]}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-700">
                        No payment methods are available for this order type.
                      </p>
                    )}
                  </div>

                  {/* Summary */}
                  <div className="guest-receipt space-y-1.5 rounded-xl border p-3.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="num">{formatRupees(totals.subtotalPaise)}</span>
                    </div>
                    {totals.totalDiscountPaise > 0 && (
                      <div className="flex justify-between font-medium text-[#1D63ED]">
                        <span>Coupon Discount</span>
                        <span className="num">-{formatRupees(totals.totalDiscountPaise)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-slate-600">
                      <span>GST</span>
                      <span className="num">{formatRupees(totals.gstPaise)}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                      <span>Total Payable</span>
                      <span className="num">{formatRupees(totals.grandTotalPaise)}</span>
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-200 bg-white p-4">
                  {error && <div role="alert" className="mb-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-800">{error}</div>}
                  <button
                    type="submit"
                    disabled={
                      submitting || !isOnline || !serverMenu ||
                      (reserve && (!outlet.dineInEnabled || !menuData.availableTables.length)) ||
                      cartLines.length === 0 ||
                      availablePaymentMethods.length === 0
                    }
                    className="w-full rounded-xl bg-[#1D63ED] py-3 text-xs font-bold text-white shadow-sm transition hover:bg-[#1550C8] disabled:bg-slate-300"
                  >
                    {submitting
                      ? 'Placing Order...'
                      : `${scheduled && paymentMethod==='online_gateway' ? 'Continue to payment' : reserve ? 'Book table & order' : scheduled ? 'Schedule order' : 'Place Order'} · ${formatRupees(totals.grandTotalPaise)}`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
