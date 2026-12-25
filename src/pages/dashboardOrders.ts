import { apiFetch } from '../api/client';
import { localDb } from '../services/offline/localDatabase';
import { connectOrdersSocket } from '../services/realtime/ordersSocket';

interface OrderItemSummary {
  itemName?: string;
  name?: string;
  itemNameSnapshot?: string;
  variantName?: string | null;
  quantity?: number;
  totalPaise?: number;
  lineTotalPaise?: number;
  unitPricePaise?: number;
  pricePaise?: number;
  isVoided?: boolean;
}

export interface DashboardOrder {
  version?: number;
  id: string;
  orderNumber: string;
  orderType?: string;
  status: string;
  paymentStatus?: string;
  totalPaise: number;
  paidPaise?: number;
  createdAt: string;
  items?: OrderItemSummary[];
}

export const VOID_STATUSES = new Set(['void', 'cancelled']);
export const SETTLED_STATUSES = new Set(['settled', 'completed']);
const RUNNING_STATUSES = new Set([
  'open',
  'kot_sent',
  'billed',
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
]);

export function toLocalDateKey(input: string | Date): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function dashboardStats(orders: DashboardOrder[]) {
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterday);

  const nonVoid = orders.filter((o) => !VOID_STATUSES.has(o.status));
  const todayOrders = nonVoid.filter((o) => toLocalDateKey(o.createdAt) === todayKey);
  const yesterdayOrders = nonVoid.filter((o) => toLocalDateKey(o.createdAt) === yesterdayKey);

  const todaySalesPaise = todayOrders.reduce((s, o) => s + (o.totalPaise || 0), 0);
  const todayPaidPaise = todayOrders.reduce((s, o) => s + (o.paidPaise || 0), 0);

  const runningOrders = nonVoid.filter((o) => {
    if (SETTLED_STATUSES.has(o.status)) return false;
    if (RUNNING_STATUSES.has(o.status)) return true;
    return (o.paidPaise || 0) < (o.totalPaise || 0);
  });

  const toCollectPaise = runningOrders.reduce(
    (s, o) => s + Math.max(0, (o.totalPaise || 0) - (o.paidPaise || 0)),
    0,
  );

  const avgOrderPaise =
    todayOrders.length > 0 ? Math.round(todaySalesPaise / todayOrders.length) : 0;

  const recentOrders = [...nonVoid]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return {
    todayCount: todayOrders.length,
    yesterdayCount: yesterdayOrders.length,
    todaySalesPaise,
    todayPaidPaise,
    runningOrders,
    toCollectPaise,
    avgOrderPaise,
    recentOrders,
  };
}

async function readOrders(outlet?: string) {
  let unavailable = false;
  const [deviceOrders, serverList] = await Promise.all([
    localDb.orders.filter((row) => !outlet || row.outletId === outlet).toArray().catch(() => []),
    apiFetch<DashboardOrder[] | { items?: DashboardOrder[] }>(
      '/api/v1/orders?limit=250&includeItems=true&view=dashboard',
    ).then(res => Array.isArray(res) ? res : res.items ?? []).catch(() => { unavailable = true; return []; }),
  ]);
  const serverIds = new Set(serverList.map(o => o.id));
  const localOrders = deviceOrders.filter(o => !serverIds.has(o.id) &&
    !(o.serverOrderId && serverIds.has(o.serverOrderId)));
  // Fetch lines only for orders absent from the server page (including offline bills).
  const localItems = localOrders.length
    ? await localDb.orderItems.where('orderId').anyOf(localOrders.map(o => o.id)).toArray().catch(() => [])
    : [];

  const localItemsByOrder = new Map<string, OrderItemSummary[]>();
  for (const it of localItems) {
    const list = localItemsByOrder.get(it.orderId) ?? [];
    list.push({
      itemName: it.itemNameSnapshot || 'Item',
      quantity: it.quantity,
      totalPaise: it.totalPaise,
      unitPricePaise: it.pricePaise,
    });
    localItemsByOrder.set(it.orderId, list);
  }

  const localMapped: DashboardOrder[] = localOrders.map((o) => ({
    id: o.serverOrderId || o.id,
    orderNumber: o.serverOrderNumber || o.orderNumber,
    orderType: o.orderType,
    status: o.orderStatus,
    paymentStatus: o.paymentStatus,
    totalPaise: o.totalPaise,
    paidPaise: o.paidPaise,
    createdAt: o.createdAt,
    items: localItemsByOrder.get(o.id) ?? [],
  }));

  return { orders: [...localMapped, ...serverList], unavailable };
}

type Snapshot = { order: DashboardOrder; items?: OrderItemSummary[]; paymentOnly?: boolean };

export function mergeSnapshot(rows: DashboardOrder[], event: Snapshot): DashboardOrder[] {
  const { id, orderNumber, orderType, status, paidPaise, totalPaise, createdAt, version } = event.order;
  const index = rows.findIndex(row => row.id === id);
  const old = rows[index];
  if (old && (version ?? 0) < (old.version ?? 0)) return rows;

  // Payments may keep the order version. A delayed item update must not reopen a paid bill.
  const stalePayment = old && (version === old.version || old.version === undefined) &&
    !VOID_STATUSES.has(status) && ((old.paidPaise ?? 0) > (paidPaise ?? 0) ||
      (SETTLED_STATUSES.has(old.status) && !SETTLED_STATUSES.has(status)));
  const items = event.paymentOnly ? old?.items : event.items ?? old?.items;
  const next = stalePayment ? { ...old, items } :
    { id, orderNumber, orderType, status, paidPaise, totalPaise, createdAt, version, items };
  if (!old) return [next, ...rows];
  if (old.version === next.version && old.status === next.status && old.totalPaise === next.totalPaise &&
      old.paidPaise === next.paidPaise && old.orderType === next.orderType && old.orderNumber === next.orderNumber &&
      old.createdAt === next.createdAt && (old.items === items || JSON.stringify(old.items) === JSON.stringify(items))) return rows;
  const result = rows.slice();
  result[index] = next;
  return result;
}

interface DashboardHandlers {
  update: (orders: DashboardOrder[]) => void;
  loading: (busy: boolean) => void;
  localOnly: (offline: boolean) => void;
  connected: (online: boolean) => void;
}

export function subscribeDashboard(outlet: string | undefined, handlers: DashboardHandlers) {
  let stopped = false;
  let rows: DashboardOrder[] = [];
  let pending: Snapshot[] | undefined;
  let recover = false;
  let fallback: ReturnType<typeof setTimeout> | undefined;

  async function refresh() {
    if (stopped || pending) return;
    clearTimeout(fallback);
    pending = [];
    handlers.loading(true);
    try {
      const result = await readOrders(outlet);
      if (stopped) return;
      handlers.localOnly(result.unavailable);
      if (!result.unavailable || !rows.length) {
        // Replay events received during the request over the older HTTP response.
        rows = pending.reduce(mergeSnapshot, result.orders);
        handlers.update(rows);
      }
    } catch {
      if (!stopped) handlers.localOnly(true);
    } finally {
      pending = undefined;
      if (!stopped) {
        handlers.loading(false);
        if (recover) {
          recover = false;
          void refresh();
        }
      }
    }
  }

  function onOrderSnapshot(event: Snapshot) {
    if (stopped || !event?.order?.id) return;
    pending?.push(event);
    const updated = mergeSnapshot(rows, event);
    if (updated !== rows) {
      rows = updated;
      handlers.update(rows);
    }
  }

  // Join first so the initial read cannot leave a gap before subscription.
  // Without a connection, still display local bills and allow manual refresh.
  fallback = setTimeout(() => {
    handlers.connected(false);
    void refresh();
  }, outlet ? 1200 : 0);
  const disconnect = outlet ? connectOrdersSocket({
    outletId: outlet,
    onOrderSnapshot,
    onConnectionChange(online) {
      if (stopped) return;
      handlers.connected(online);
      if (!online) return;
      if (pending) recover = true;
      else void refresh();
    },
  }) : undefined;

  return {
    refresh,
    stop() {
      stopped = true;
      clearTimeout(fallback);
      disconnect?.();
    },
  };
}
