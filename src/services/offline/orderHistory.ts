import type { PosLocalDatabase } from './localDatabase';
import type { SyncQueueItem } from './syncTypes';

export interface OrderRow {
  emptyOrder?: boolean;
  tableCode?: string | null;
  id: string;
  orderNumber: string;
  orderType: string;
  isPickup?: boolean;
  status: string;
  totalPaise: number;
  paidPaise: number;
  subtotalPaise?: number;
  discountPaise?: number;
  serviceChargePaise?: number;
  gstPaise?: number;
  cgstPaise?: number;
  sgstPaise?: number;
  roundOffPaise?: number;
  paymentMode?: 'test' | 'live';
  customerName?: string | null;
  customerPhone?: string | null;
  reprintCount: number;
  createdAt: string;
  syncStatus?: string;
  isLocalOnly?: boolean;
  isLocalRecord?: boolean;
  serverOrderId?: string | null;
  serverVerified?: boolean;
}

export async function outstandingOrders(db: PosLocalDatabase) {
  const operations = await db.syncQueue.where('status').anyOf(['pending', 'processing', 'failed', 'blocked']).toArray();
  return orderSyncStates(operations);
}

export function orderSyncStates(operations: SyncQueueItem[]) {
  const states = new Map<string, string>();
  for (const op of operations) {
    if (!['order', 'payment', 'kot'].includes(op.entityType)) continue;
    const id = op.entityType === 'order' ? op.entityId : op.payload.localOrderId;
    if (typeof id !== 'string') continue;
    if (op.status === 'failed' || op.status === 'blocked') states.set(id, 'failed');
    else if (!states.has(id) && ['pending', 'processing'].includes(op.status)) states.set(id, 'queued');
  }
  return states;
}

// An offline order and a realtime snapshot can have different device IDs.
// Printed numbers are not unique identifiers.
export function mergeOrderHistory(local: OrderRow[], server: OrderRow[], pending: Map<string, string>) {
  const rows = new Map<string, OrderRow>();
  const closed = (row: OrderRow) => ['settled', 'void'].includes(row.status);
  const busy = new Map<string, string>();
  for (const row of local) {
    const key = row.serverOrderId || row.id;
    const state = pending.get(row.id);
    if (state && busy.get(key) !== 'failed') busy.set(key, state);
    const prev = rows.get(key);
    if (!prev || (closed(row) !== closed(prev) ? closed(row) :
        row.paidPaise > prev.paidPaise || (row.paidPaise === prev.paidPaise && state && !pending.has(prev.id)))) {
      rows.set(key, row);
    }
  }
  for (const remote of server) {
    const cached = rows.get(remote.id);
    if (cached && busy.has(remote.id) && !closed(remote)) continue;
    rows.set(remote.id, {
      ...remote, serverOrderId: remote.id, syncStatus: 'synced',
      customerName: remote.customerName ?? cached?.customerName,
      customerPhone: remote.customerPhone ?? cached?.customerPhone,
      serverVerified: remote.paymentMode !== 'test' && !busy.has(remote.id),
    });
  }
  return Array.from(rows, ([key, row]) => busy.has(key)
    ? { ...row, syncStatus: busy.get(key), serverVerified: false, isLocalRecord: true }
    : row).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function reconcileConfirmedPayments(db: PosLocalDatabase, local: OrderRow[], server: OrderRow[]) {
  const confirmed = new Map(server.filter(o => o.status === 'settled').map(o => [o.id, o]));
  const candidates = local.filter(o => o.syncStatus === 'queued' && o.serverOrderId && confirmed.has(o.serverOrderId));
  if (!candidates.length) return;
  await db.transaction('rw', db.orders, db.syncQueue, db.payments, async () => {
    const pending = await outstandingOrders(db);
    for (const { id } of candidates) {
      const current = await db.orders.get(id);
      if (!current?.serverOrderId || current.syncStatus !== 'queued' || pending.has(id)) continue;
      const remote = confirmed.get(current.serverOrderId);
      if (!remote || current.orderStatus !== 'settled' || current.totalPaise !== remote.totalPaise ||
          current.paidPaise !== remote.paidPaise) continue;
      const payments = await db.payments.where('orderId').equals(id).toArray();
      if (payments.length && payments.every(p => p.syncStatus === 'synced')) {
        await db.orders.update(id, { syncStatus: 'synced', syncedAt: new Date().toISOString() });
      }
    }
  });
}
