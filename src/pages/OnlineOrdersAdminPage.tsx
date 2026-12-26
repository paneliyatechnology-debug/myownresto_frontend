import { canAccessRoute } from '../routes/appRouter';
import './service-desk.css';
import { initialPanel } from '../routes/panel';
import {pollVisible} from '../api/poll';
import { BookingSettings } from '../modules/onlineOrdering/components/BookingSettings';
import { PageMark } from '../components/ui/PageMark';
import { useBusiness } from '../modules/multiOutlet/services/businessView';
import {
  CheckCircle as CheckCircle2,
  ChefHat,
  DownloadSimple as Download,
  ArrowSquareOut as ExternalLink,
  Printer,
  QrCode,
  ArrowsClockwise as RefreshCw,
  MagnifyingGlass as Search,
  SlidersHorizontal as Settings2,
  ShoppingBag,
  XCircle,
} from '@phosphor-icons/react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activeOutletId, apiFetch, formatRupees, getSessionUser } from '../api/client';

import { Pagination, usePagination } from '../components/Pagination';
import { confirmAction } from '../utils/sweetAlert';
import type { TableInfo } from '../types/pos';
import {
  confirmOnlineOrderPayment,
  listOnlineOrdersForOutlet,
  transitionOnlineOrderStatus,
} from '../modules/onlineOrdering/services/onlineOrderService';
import type {
  OnlineMenuSettings,
  OnlineOrderRecord,
  OnlineOrderStatus,
  QrCodeRecord,
  QrCodeType,
} from '../modules/onlineOrdering/types/onlineOrdering';
import { navigatePublicPath } from '../modules/onlineOrdering/utils/publicRouteParser';
import { isLoopbackOrigin, publicUrl, resolvePublicOrigin } from '../modules/onlineOrdering/utils/publicUrl';

type SubTab = 'orders' | 'qr' | 'settings';
type ServerOrder = OnlineOrderRecord & { paymentMode?: 'test' | 'live'; testPaymentVerified?: boolean };
const qrWithRoute = (qr: QrCodeRecord) => ({ ...qr, publicRoute: `/qr/${qr.qrToken}` });

type QueueStatus = 'all' | 'served' | OnlineOrderStatus;
function queueStatus(order: OnlineOrderRecord): QueueStatus {
  return order.onlineStatus === 'ready' && order.served ? 'served' : order.onlineStatus;
}
const queueLabels: Record<QueueStatus, string> = {
  all: 'All orders',
  awaiting_payment: 'Awaiting payment',
  pending: 'Pending',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  completed: 'Completed',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
  payment_failed: 'Payment failed',
};

export function OnlineOrdersAdminPage() {
  const biz = useBusiness();
  const user = getSessionUser();

  const outletId = activeOutletId(user) ?? '';
  const canEdit = user?.role === 'owner' || user?.permissions.includes('edit_menu');
  const [subTab,setSubTab]=useState<SubTab>(()=>canEdit?initialPanel('orders',['qr','settings']):'orders');
  const savingOrder = useRef(false);
  const [readError,setReadError] = useState<string | null>(null);
  const [writing,setWriting]=useState(false);
  const requestId=useRef(0);
  const canCollect = user?.role === 'owner' || user?.permissions.includes('settle_bill');
  const [orders, setOrders] = useState<OnlineOrderRecord[]>([]);
  const [serverPaymentStates, setServerPaymentStates] = useState<Record<string, ServerOrder>>({});
  const [qrCodes, setQrCodes] = useState<QrCodeRecord[]>([]);
  const [settings, setSettings] = useState<OnlineMenuSettings | null>(null);
  const [tables, setTables] = useState<Array<Pick<TableInfo, 'id' | 'code' | 'name'>>>([]);
  const [busy, setBusy] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState<QueueStatus>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [search,setSearch]=useState(()=>sessionStorage.getItem('booking-search')||'');
  useEffect(()=>{sessionStorage.removeItem('booking-search')},[]);

  // QR create form
  const [requestedQrType, setQrType] = useState<QrCodeType>('table_ordering');
  const qrType = !biz.tables && requestedQrType === 'table_ordering' ? 'outlet_menu' : requestedQrType;
  const [qrLabel, setQrLabel] = useState('');
  const [qrTableCode, setQrTableCode] = useState('');

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const publicOriginResult = useMemo(() => {
    try { return { origin: resolvePublicOrigin(import.meta.env.VITE_PUBLIC_APP_URL, window.location.origin), error: '' }; }
    catch (error) { return { origin: '', error: error instanceof Error ? error.message : 'Invalid public address' }; }
  }, []);

  const load = useCallback(async () => {
    if (savingOrder.current) return;
    const request=++requestId.current;
    try {
      if (!outletId) throw new Error('No outlet is assigned to your account.');
      const scope = `?outletId=${encodeURIComponent(outletId)}`;
      if (subTab === 'qr') {
        const [codes, floor] = await Promise.all([
          apiFetch<QrCodeRecord[]>('/api/v1/qr-codes' + scope),
          biz.tables ? apiFetch<{ tables: TableInfo[] }>('/api/v1/tables' + scope) : { tables: [] },
        ]);
        if(request!==requestId.current)return;
        setQrCodes(codes.map(qrWithRoute));
        setTables(floor.tables);
      } else if (subTab === 'settings') {
        const data=await apiFetch<OnlineMenuSettings>('/api/v1/online-menu/settings' + scope);
        if(request===requestId.current)setSettings(data);
      } else {
        const [local, remote] = await Promise.all([
          listOnlineOrdersForOutlet(outletId),
          apiFetch<ServerOrder[]>('/api/v1/online-orders?view=queue').catch((error) => {
            if (navigator.onLine) throw error;
            return [];
          }),
        ]);
        if(request!==requestId.current)return;
        const byOrder = new Map(local.map((order) => [order.orderId, order]));
        const remoteKeys = new Set(remote.map((o) => o.idempotencyKey));
        for (const order of remote) {
          byOrder.set(order.orderId, { ...order, submissionState: 'server_confirmed' });
        }
        setOrders(Array.from(byOrder.values())
          .filter((o) => o.submissionState !== 'local_pending' || !remoteKeys.has(o.idempotencyKey))
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
        setServerPaymentStates(Object.fromEntries(remote.map((o) => [o.orderId, o])));
      }
      if (request === requestId.current) setReadError(null);
    } catch (e) {
      if(request===requestId.current)setReadError(e instanceof Error ? e.message : 'Failed to load online ordering console');
      return false;
    }
  }, [outletId, subTab, biz.tables]);

  useEffect(() => {
    void load();
    const stop=subTab==='orders'?pollVisible(load,15000):undefined;
    return ()=>{requestId.current++;stop?.()};
  }, [load,subTab]);

  const matchingOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (sourceFilter !== 'all' && o.source !== sourceFilter) return false;
      if (
        q &&
        !o.orderNumber.toLowerCase().includes(q) &&
        !o.customerName.toLowerCase().includes(q) &&
        !(o.tableCode||'').toLowerCase().includes(q) &&
        !o.customerPhone.includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [orders, sourceFilter, search]);
  const queues = useMemo(() => {
    const counts = new Map<QueueStatus, number>([['all', matchingOrders.length]]);
    for (const order of matchingOrders) {
      const onlineStatus = queueStatus(order);
      counts.set(onlineStatus, (counts.get(onlineStatus) ?? 0) + 1);
    }
    return (Object.keys(queueLabels) as QueueStatus[]).map((id) => ({
      id, label: queueLabels[id], badge: counts.get(id) ?? 0,
    }));
  }, [matchingOrders]);
  const filteredOrders = useMemo(() => statusFilter === 'all'
    ? matchingOrders
    : matchingOrders.filter((o) => queueStatus(o) === statusFilter), [matchingOrders, statusFilter]);
  const orderPages = usePagination(filteredOrders, JSON.stringify([search, statusFilter, sourceFilter]));
  const qrPages = usePagination(qrCodes);

  const updateServerOrder = (updated: ServerOrder) => {
    setServerPaymentStates((prev) => ({ ...prev, [updated.orderId]: { ...prev[updated.orderId], ...updated } }));
    setOrders((prev) => prev.map((o) => o.orderId === updated.orderId ? { ...o, ...updated } : o));
  };

  const handleTransition = async (orderId: string, nextStatus: OnlineOrderStatus) => {
    if (savingOrder.current) return;
    savingOrder.current = true;
    requestId.current++;
    setWriting(true);
    try {
      setMsg(null);setErr(null);
      const serverOrder = serverPaymentStates[orderId];
      if (serverOrder) {
        updateServerOrder(await apiFetch<ServerOrder>(`/api/v1/online-orders/${encodeURIComponent(serverOrder.id)}/status`, { method: 'POST', body: JSON.stringify({ status: nextStatus }) }));
      } else await transitionOnlineOrderStatus({
        orderId,
        nextStatus,
        actorType: 'staff',
        actorId: user?.id || 'staff',
        reason: nextStatus === 'rejected' ? 'Rejected by outlet staff' : undefined,
      });
      setMsg(`Order updated to ${nextStatus.toUpperCase()}`);

    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to update order');
    } finally {
      savingOrder.current = false;
      setWriting(false);
      if (!serverPaymentStates[orderId]) void load();
    }
  };

  const handleCollectPayment = async (orderId: string) => {
    const order = orders.find((item) => item.orderId === orderId);
    if (!order || !['cash_at_outlet', 'pay_at_pickup'].includes(order.paymentMethod)) {
      setErr('Online payments cannot be verified here. Use the payment provider to verify payment.');
      return;
    }
    const confirmed = await confirmAction({ title: 'Confirm cash received?', text: `Confirm you collected ${formatRupees(order.totalPaise)} for ${order.orderNumber}.`, confirmText: 'Confirm payment' });
    if (!confirmed) return;
    if (savingOrder.current) return;
    savingOrder.current = true;
    requestId.current++;
    setWriting(true);
    try {
      setMsg(null);setErr(null);
      const serverOrder = serverPaymentStates[orderId];
      if (serverOrder) {
        updateServerOrder(await apiFetch<ServerOrder>(
          `/api/v1/online-orders/${encodeURIComponent(serverOrder.id)}/confirm-payment`, { method: 'POST' },
        ));
      } else {
        await confirmOnlineOrderPayment(orderId, `POS-COLLECT-${Date.now().toString().slice(-6)}`, {
          isSimulated: false, actorId: user?.id || 'staff',
        });
      }
      setMsg('Payment collected and posted to accounting');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to confirm payment');
    } finally {
      savingOrder.current = false;
      setWriting(false);
      if (!serverPaymentStates[orderId]) void load();
    }
  };

  const handleCreateQr = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      setBusy(true);
      const table = tables.find((t) => t.code === qrTableCode);
      if (qrType === 'table_ordering' && !table) throw new Error('Select a configured table for this outlet.');
      const qr = await apiFetch<QrCodeRecord>('/api/v1/qr-codes', {
        method: 'POST',
        body: JSON.stringify({
          outletId, qrType, label: qrLabel.trim() || (biz.retail && qrType === 'outlet_menu' ? 'Store catalog QR' : `${qrType.replace('_', ' ')} QR`),
          tableId: qrType === 'table_ordering' ? table?.id : undefined,
        }),
      });
      setQrCodes((prev) => [qrWithRoute(qr), ...prev]);
      setQrLabel('');
      setQrTableCode('');
      setMsg('QR code generated');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to create QR');
    } finally { setBusy(false); }
  };

  const handleBulkTableQrs = async () => {
    try {
      setErr(null);
      setBusy(true);
      if (!tables.length) throw new Error('No configured tables found. Add tables in Tables & Floor first.');
      const result = await apiFetch<{ created: number }>('/api/v1/qr-codes/tables', { method: 'POST' });
      setMsg(`Table QR codes ready · ${result.created} created`);
      if (result.created) {
        const codes = await apiFetch<QrCodeRecord[]>('/api/v1/qr-codes');
        setQrCodes(codes.map(qrWithRoute));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to bulk generate table QRs');
    } finally { setBusy(false); }
  };

  const handleDownloadQrSvg = (qr: QrCodeRecord) => {
    const svgEl = document.getElementById(`qr-svg-${qr.id}`);
    if (!svgEl) return;
    const serialized = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${qr.outletSlug}-${qr.tableCode || qr.qrType}-${qr.qrToken}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleQrAction = async (qr: QrCodeRecord, action: 'status' | 'regenerate') => {
    if (action === 'regenerate') {
      const confirmed = await confirmAction({ title: 'Regenerate QR code?', text: 'Previously printed QR codes for this entry will no longer work.', confirmText: 'Regenerate' });
      if (!confirmed) return;
    }
    try {
      setErr(null);
      setBusy(true);
      const updated = await apiFetch<QrCodeRecord>(`/api/v1/qr-codes/${qr.id}`, {
        method: 'PATCH',
        body: JSON.stringify(action === 'status'
          ? { status: qr.status === 'active' ? 'inactive' : 'active' }
          : { regenerate: true }),
      });
      setQrCodes((prev) => prev.map((q) => q.id === updated.id ? qrWithRoute(updated) : q));
      setMsg(action === 'regenerate' ? 'QR code regenerated. Replace any printed copies.' : 'QR status updated.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to update QR code');
    } finally { setBusy(false); }
  };

  const printQrSheet = () => {
    document.body.classList.add('qr-sheet-print');
    const restore = () => { document.body.classList.remove('qr-sheet-print'); window.removeEventListener('afterprint', restore); };
    window.addEventListener('afterprint', restore);
    try { window.print(); } catch (error) { restore(); throw error; }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings||busy) return;
    setBusy(true);setErr(null);setMsg(null);
    try {
      setSettings(await apiFetch<OnlineMenuSettings>('/api/v1/online-menu/settings', {
        method: 'PATCH', body: JSON.stringify(settings),
      }));
      setMsg('Digital menu & online ordering settings saved');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save settings');
    }finally{setBusy(false);}
  };

  return (
    <div className="service-desk online-desk space-y-4">
      <header className="page-heading">
        <div><PageMark /><h2>{biz.label('online_orders', 'Online orders & QR')}</h2>
          <p>{subTab === 'qr' ? `${qrCodes.filter((q) => q.status === 'active').length} active QR codes`
            : subTab === 'settings' ? 'Public menu and ordering preferences'
            : `${orders.filter((o) => !['completed', 'cancelled', 'rejected'].includes(o.onlineStatus)).length} open orders`}</p>
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="switch-set flex-wrap">
          {(
            [
              { id: 'orders', label: 'Online Orders', icon: ShoppingBag },
              { id: 'qr', label: 'QR Codes', icon: QrCode },
              { id: 'settings', label: biz.retail ? 'Store settings' : 'Menu & Online Settings', icon: Settings2 },
            ] as const
          ).filter((t) => canEdit || t.id === 'orders').map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                disabled={busy||writing} aria-pressed={subTab === t.id} onClick={() => {
                  if(t.id===subTab)return;
                  setMsg(null);setErr(null);setSubTab(t.id);
                  const url=new URL(location.href);
                  if(t.id==='orders')url.searchParams.delete('panel');else url.searchParams.set('panel',t.id);
                  window.history.replaceState(window.history.state,'',url);
                }}
                className={`inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-1.5 text-xs font-semibold transition ${
                  subTab === t.id
                    ? 'bg-white text-[#1C1C1E] shadow-sm'
                    : 'text-[#48484A] hover:text-[#1C1C1E]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-[#0066CC]" /> {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {outletId && (
            <button
              type="button"
              onClick={() => navigatePublicPath(`/menu/${encodeURIComponent(outletId)}`)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF4FF] px-3.5 py-1.5 text-xs font-semibold text-[#0066CC] transition hover:bg-[#D6E8FF]"
            >
              <ExternalLink className="h-3.5 w-3.5" /> {biz.retail ? 'Open store' : 'Open Public Menu'}
            </button>
          )}
          <button
            type="button"
            disabled={busy||writing} onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3.5 py-1.5 text-xs font-semibold text-[#1C1C1E] transition hover:bg-[#E5E5EA]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#0066CC]" /> Refresh
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-[16px] border border-[#E6F4EA] bg-[#E6F4EA]/80 px-4 py-2.5 text-xs font-semibold text-[#137333]">
          {msg}
        </div>
      )}
      {(err || readError) && (
        <div className="rounded-[16px] border border-[#FEE4E2] bg-[#FEE4E2]/70 px-4 py-2.5 text-xs font-semibold text-[#D92D20]">
          {err || readError}
        </div>
      )}

      {subTab === 'orders' && (
        <fieldset disabled={writing} className="min-w-0 space-y-3">
          <div className="ios-card flex flex-wrap items-center gap-2 rounded-[20px] border border-[#E5E5EA] p-3.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8E8E93]" />
              <input
                aria-label="Search online orders"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Order, table, name or phone"
                className="w-full rounded-full border border-[#E5E5EA] bg-[#F2F2F7] py-1.5 pl-8 pr-4 text-xs text-[#1C1C1E] outline-none transition focus:border-[#0066CC] focus:bg-white"
              />
            </div>
            <select
              aria-label="Order source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3.5 py-1.5 text-xs font-semibold text-[#1C1C1E] outline-none focus:border-[#0066CC]"
            >
              <option value="all">All Sources</option>
              <option value="qr_menu">{biz.retail ? 'QR catalog' : 'QR Menu'}</option>
              <option value="online_menu">{biz.retail ? 'Online store' : 'Online Menu'}</option>
            </select>
          </div>

          <div className="space-y-3">
            <nav className="desk-filters" aria-label="Order status">
              {queues.map(q=><button type="button" key={q.id} aria-pressed={q.id===statusFilter} onClick={()=>setStatusFilter(q.id)}>{q.label} <span>{q.badge}</span></button>)}
            </nav>
            {(search||sourceFilter!=='all'||statusFilter!=='all')&&<button className="app-secondary" onClick={()=>{setSearch('');setSourceFilter('all');setStatusFilter('all')}}>Clear filters</button>}
            <div className="section-content space-y-3">
              {filteredOrders.length === 0 ? (
                <div className="ios-card rounded-[22px] border border-dashed border-[#D1D1D6] p-10 text-center text-xs text-[#8E8E93]">
                  <ShoppingBag className="mx-auto mb-3 h-8 w-8 text-[#A5B4C8]" />
                  <p className="text-sm font-semibold text-slate-700">{orders.length ? 'No matching orders' : 'No online orders yet'}</p>
                  <p className="mt-1">{orders.length ? 'Try a different search, status or source.' : 'Orders from the public menu and QR codes will appear here.'}</p>
                </div>
              ) : (
                <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(340px,100%),1fr))]">
                  {orderPages.items.map((o) => (
                    <div
                      key={o.id}
                      className="desk-order ios-card flex flex-col justify-between rounded-[22px] border border-[#E5E5EA] p-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-mono text-sm font-bold text-[#1C1C1E]">
                              {o.orderNumber}
                            </div>
                            <div className="text-xs text-[#636366]">
                              {o.customerName} • {o.customerPhone}
                            </div>
                          </div>
                          <span className="rounded-full bg-[#EFEFF4] px-2.5 py-0.5 text-[11px] font-semibold uppercase text-[#48484A]">
                            {o.onlineStatus==='payment_failed' && o.paymentStatus==='confirmed' ? 'Payment review' : o.served && o.onlineStatus==='ready' ? 'Served' : o.scheduledAt && o.onlineStatus==='pending' ? 'Scheduled' : o.onlineStatus.replace('_', ' ')}
                          </span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                          {serverPaymentStates[o.orderId]?.paymentMode === 'test' && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900">TEST</span>}
                          <span className="rounded-full bg-[#FEF1E6] px-2.5 py-0.5 text-[#8C3B00]">
                            {o.source.replace('_', ' ').toUpperCase()}
                          </span>
                          <span className="rounded-full bg-[#F2F2F7] px-2.5 py-0.5 text-[#48484A]">
                            {o.orderType.replace('_', ' ').toUpperCase()}
                          </span>
                          {o.orderType === 'dine_in' && o.tableCode && (
                            <span className="rounded-full bg-[#EBF4FF] px-2.5 py-0.5 text-[#0066CC]">
                              Table {o.tableCode}
                            </span>
                          )}
                          <span
                            className={`rounded-full px-2.5 py-0.5 ${
                              o.paymentStatus === 'confirmed'
                                ? 'bg-[#E6F4EA] text-[#137333]'
                                : 'bg-[#FEF1E6] text-[#8C3B00]'
                            }`}
                          >
                            {o.paymentMethod.replace(/_/g, ' ')} • {o.paymentStatus.replace(/_/g, ' ')}
                          </span>
                        </div>
                        {serverPaymentStates[o.orderId]?.testPaymentVerified && o.onlineStatus === 'awaiting_payment' && <p className="mt-2 text-xs font-medium text-blue-700">Test payment verified; order not yet confirmed or sent to kitchen.</p>}

                        <div className="mt-3 space-y-1 border-t border-[#F2F2F7] pt-2.5 text-xs">
                          {o.deliveryAddress && <p>Delivery to {o.deliveryAddress}</p>}
                          {o.scheduledAt && <p className="rounded-lg bg-orange-50 p-2 font-semibold">
                            {o.partySize ? 'Reservation' : 'Scheduled'} · {new Date(o.scheduledAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST'}
                            {o.partySize && ` · ${o.partySize} guests · ${o.slotMinutes??90} min`}
                            {o.onlineStatus==='pending' && Date.parse(o.scheduledAt)+(o.slotMinutes??90)*60000<=Date.now() && (o.paymentStatus==='confirmed' ? ' · Expired — review paid booking with guest' : ' · Expired — reject to close')}
                          </p>}

                          {o.customerNotes && <p>{o.customerNotes}</p>}
                          {o.itemsSnapshot.map((item, index) => (
                            <div key={item.lineId ?? index} className="flex justify-between text-[#1C1C1E]">
                              <span>
                                {item.quantity}x {item.itemName}
                                {item.variantName ? ` (${item.variantName})` : ''}
                                {item.addons?.length > 0 && <small className="block">+ {item.addons.map((a) => a.name).join(', ')}</small>}
                                {item.notes && <small className="block">{item.notes}</small>}
                              </span>
                              <span className="num font-semibold">{formatRupees(item.lineTotalPaise)}</span>
                            </div>
                          ))}
                          <div className="flex justify-between border-t border-[#E5E5EA] pt-2 font-bold text-[#1C1C1E]">
                            <span>Total</span>
                            <span className="num">{formatRupees(o.totalPaise)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                        {o.paymentStatus==="refund_review" && <p role="alert">Check the original Razorpay payment before issuing any further refund.</p>}
                        {o.paymentDeadline && o.paymentStatus==='confirmed' && o.onlineStatus==='payment_failed' && <p role="alert">Payment captured after hold expired. Review and refund through Razorpay.</p>}
                        {o.onlineStatus === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={Boolean(o.scheduledAt && (Date.parse(o.scheduledAt)+(o.slotMinutes??90)*60000 <= Date.now() || (o.partySize && Date.parse(o.scheduledAt)>Date.now())))}
                              onClick={() => void handleTransition(o.orderId, 'accepted')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 disabled:opacity-50 px-2.5 py-1.5 text-[11px] font-bold text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> {o.partySize ? 'Check in & KOT' : biz.kitchen ? 'Accept & KOT' : 'Accept order'}
                            </button>
                            <button
                              type="button"
                              disabled={o.paymentStatus==='confirmed'} onClick={() => void handleTransition(o.orderId, 'rejected')}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-bold text-rose-700"
                            >
                              <XCircle className="h-3.5 w-3.5" /> Reject
                            </button>
                          </>
                        )}
                        {o.onlineStatus === 'accepted' && (
                          <button
                            type="button"
                            onClick={() => void handleTransition(o.orderId, 'preparing')}
                            className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1.5 text-[11px] font-bold text-white"
                          >
                            <ChefHat className="h-3.5 w-3.5" /> Start Preparing
                          </button>
                        )}
                        {o.onlineStatus === 'preparing' && o.kotCreated && (canAccessRoute('kds', user) ? (
                          <a className="app-secondary" href={`/kds?order=${encodeURIComponent(o.orderNumber)}`}><ChefHat size={16}/> Update tickets in Kitchen Display</a>
                        ) : <span>Update tickets in Kitchen Display</span>)}
                        {o.onlineStatus === 'preparing' && !o.kotCreated && (
                          <button
                            type="button"
                            onClick={() => void handleTransition(o.orderId, 'ready')}
                            className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white"
                          >
                            Mark Ready
                          </button>
                        )}
                        {o.onlineStatus === 'ready' && o.kotCreated && !o.served && (canAccessRoute('kds', user) ? (
                          <a className="app-secondary" href={`/kds?order=${encodeURIComponent(o.orderNumber)}`}><ChefHat size={16}/> Mark served in Kitchen Display</a>
                        ) : <span>Mark served in Kitchen Display</span>)}
                        {o.onlineStatus === 'ready' && !o.kotCreated && o.paymentStatus === 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => void handleTransition(o.orderId, 'completed')}
                            className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white"
                          >
                            Complete Order
                          </button>
                        )}
                        {canCollect && !(o.scheduledAt && o.onlineStatus==='pending') && o.paymentStatus !== 'confirmed' && ['cash_at_outlet', 'pay_at_pickup'].includes(o.paymentMethod) &&
                          o.onlineStatus !== 'cancelled' &&
                          o.onlineStatus !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() => void handleCollectPayment(o.orderId)}
                              className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800"
                            >
                              Confirm Cash Received
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() =>
                            navigatePublicPath(
                              `/track/${o.orderId}?token=${encodeURIComponent(o.trackingToken)}`,
                            )
                          }
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600"
                        >
                          Track View
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <Pagination state={orderPages} label="orders" />
            </div>
          </div>
        </fieldset>
      )}

      {subTab === 'qr' && (
        <div className="space-y-4">
          {publicOriginResult.origin && isLoopbackOrigin(publicOriginResult.origin) && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm">These codes point to this computer only. Before printing, open POS using your network address or configure a public website address.</p>}
          {publicOriginResult.error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">{publicOriginResult.error}</div>}
          <form
            onSubmit={handleCreateQr}
            className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4"
          >
            <div>
              <label className="block text-[11px] font-bold text-slate-600">QR Type</label>
              <select
                value={qrType}
                onChange={(e) => setQrType(e.target.value as QrCodeType)}
                className="mt-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold"
              >
                {biz.tables && <option value="table_ordering">Table Ordering</option>}
                <option value="outlet_menu">{biz.retail ? 'Store catalog' : 'Outlet Menu'}</option>
                <option value="takeaway">Takeaway</option>
                <option value="pickup">Pickup</option>
                <option value="campaign">Campaign</option>
              </select>
            </div>
            <div className="flex-1 min-w-[160px]">
              <label className="block text-[11px] font-bold text-slate-600">Label</label>
              <input
                value={qrLabel}
                onChange={(e) => setQrLabel(e.target.value)}
                placeholder={biz.tables ? 'e.g. Patio Table 5' : 'e.g. Front counter'}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
            </div>
            {qrType === 'table_ordering' && (
              <div className="w-28">
                <label className="block text-[11px] font-bold text-slate-600">Table Code *</label>
                <select required value={qrTableCode} onChange={(e) => setQrTableCode(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"><option value="">Select table</option>{tables.map((t) => <option key={t.id} value={t.code}>{t.code} · {t.name}</option>)}</select>
              </div>
            )}
            <button
              type="submit"
              disabled={busy || (qrType === 'table_ordering' && !tables.length)}
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              Generate QR
            </button>
            {biz.tables && <button
              type="button"
              disabled={busy}
              onClick={() => void handleBulkTableQrs()}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700"
            >
              Bulk Table QRs
            </button>}
            <button
              type="button"
              onClick={printQrSheet}
              disabled={!publicOriginResult.origin || !qrCodes.some((q) => q.status === 'active')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700"
            >
              <Printer className="h-3.5 w-3.5" /> Print Sheet
            </button>
          </form>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {qrPages.items.map((qr) => {
              const fullUrl = publicOriginResult.origin ? publicUrl(publicOriginResult.origin, qr.publicRoute) : '';
              return (
                <div
                  key={qr.id}
                  className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-4 text-center shadow-sm"
                >
                  {fullUrl ? <QRCodeSVG id={`qr-svg-${qr.id}`} value={fullUrl} size={132} marginSize={4} /> : <div className="flex h-[132px] items-center text-xs text-red-700">Public address is invalid</div>}
                  <div className="mt-2.5 text-sm font-bold text-slate-900">{qr.label}</div>
                  <span className={`mt-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${qr.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{qr.status === 'active' ? 'Active' : 'Inactive'}</span>
                  <div className="text-[11px] text-slate-500">
                    {biz.retail && qr.qrType === 'outlet_menu' ? 'STORE CATALOG' : qr.qrType.replace('_', ' ').toUpperCase()}
                    {qr.tableCode ? ` • Table ${qr.tableCode}` : ''}
                  </div>

                  <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => navigatePublicPath(qr.publicRoute)}
                      className="rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      Open QR
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadQrSvg(qr)}
                      disabled={!fullUrl}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold"
                    >
                      <Download className="h-3 w-3" /> SVG
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQrAction(qr, 'status')}
                      disabled={busy}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold"
                    >
                      {qr.status === 'active' ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQrAction(qr, 'regenerate')}
                      disabled={busy}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold"
                    >
                      Regenerate
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {!qrCodes.length && <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No QR codes yet. Choose a QR type to get started.</div>}
          <Pagination state={qrPages} label="QR codes" />
          <div className="qr-print-sheet" aria-hidden="true">
            {publicOriginResult.origin && qrCodes.filter((qr) => qr.status === 'active').map((qr) => <div className="qr-print-card" key={qr.id}><QRCodeSVG value={publicUrl(publicOriginResult.origin, qr.publicRoute)} size={132} marginSize={4} /><strong>{qr.label}</strong><span>{qr.tableCode ? `Table ${qr.tableCode}` : qr.qrType.replace('_', ' ')}</span></div>)}
          </div>
        </div>
      )}

      {subTab === 'settings' && settings && (
        <form
          onSubmit={handleSaveSettings}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">Display Name</label>
              <input
                value={settings.displayName}
                onChange={(e) => setSettings({ ...settings, displayName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">Public Menu Slug</label>
              <input
                value={settings.outletSlug}
                onChange={(e) => setSettings({ ...settings, outletSlug: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">Location</label>
              <input
                value={settings.locationText || ''}
                onChange={(e) => setSettings({ ...settings, locationText: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">Hours note (display only)</label>
              <input
                value={settings.openingHoursText || ''}
                onChange={(e) => setSettings({ ...settings, openingHoursText: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                Estimated Prep Time (mins)
              </label>
              <input
                type="number"
                min={5}
                max={120}
                value={settings.estimatedPrepMinutes}
                onChange={(e) =>
                  setSettings({ ...settings, estimatedPrepMinutes: Number(e.target.value) || 20 })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">Brand Accent Color</label>
              <input
                type="color"
                value={settings.brandColor}
                onChange={(e) => setSettings({ ...settings, brandColor: e.target.value })}
                className="mt-1 h-9 w-24 rounded border border-slate-200"
              />
            </div>
          </div>

          <BookingSettings value={settings.bookingPolicy} onChange={bookingPolicy=>setSettings({...settings,bookingPolicy})}/>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                ['onlineOrderingEnabled', 'Online Ordering Enabled'],
                ['qrOrderingEnabled', 'QR Ordering Enabled'],
                ['dineInEnabled', 'Dine-In Enabled'],
                ['takeawayEnabled', 'Takeaway Enabled'],
                ['pickupEnabled', 'Pickup Enabled'],
                ['deliveryEnabled', 'Delivery Enabled'],
                ['guestCheckoutEnabled', 'Guest Checkout'],
                ['allowCancelBeforePreparing', 'Allow Customer Cancel'],
              ] as const
            ).filter(([key]) => biz.tables || key !== 'dineInEnabled').map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"
              >
                <input
                  type="checkbox"
                  checked={Boolean(settings[key])}
                  onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })}
                  className="accent-orange-600"
                />
                {label}
              </label>
            ))}
          </div>

          <button disabled={busy}
            type="submit"
            className="rounded-xl bg-orange-600 px-5 py-2.5 text-xs font-bold text-white"
          >
            Save Online Settings
          </button>
        </form>
      )}
    </div>
  );
}
