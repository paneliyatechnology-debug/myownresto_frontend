import { calculateBill, calculateItemGstPaise, computeLineUnitPaise } from '../billing';
import type { CartLine, OrderType } from '../../types/pos';
import { ensureDeviceIdentity, nextLocalOrderNumber } from './deviceIdentity';
import { localDb, type PosLocalDatabase } from './localDatabase';
import { enqueueSyncOperation } from './syncQueueRepository';
import type {
  LocalOrder,
  LocalOrderItem,
  LocalOrderStatus,
  StoredHeldOrder,
} from './syncTypes';

export interface CreateLocalOrderInput {
  localOrderId?: string;
  orderType: OrderType;
  tableId?: string | null;
  waiterId?: string | null;
  customerId?: string | null;
  customerName?: string;
  customerPhone?: string;
  deliveryAddress?: string;
  guestCount?: number;
  items: CartLine[];
  discountType: 'percent' | 'flat';
  discountValue: number;
  serviceChargeRate?: number;
  deliveryChargePaise?: number;
  useIgst?: boolean;
  orderStatus?: LocalOrderStatus;
  enqueueSync?: boolean;
}

function buildOrderItemRecords(
  orderId: string,
  items: CartLine[],
  now: string,
): LocalOrderItem[] {
  return items.map((line) => {
    const unit = computeLineUnitPaise(line);
    const gross = unit * line.quantity;
    const itemDisc = Math.min(Math.max(0, line.itemDiscountPaise || 0), gross);
    const net = gross - itemDisc;
    const taxRes = calculateItemGstPaise(net, line.item.gstRate, line.item.gstMode);
    return {
      id: line.lineId || crypto.randomUUID(),
      orderId,
      itemId: line.item.id,
      itemNameSnapshot: line.variantName
        ? `${line.item.name} (${line.variantName})`
        : line.item.name,
      variantId: line.variantName ?? null,
      modifiers: line.addons,
      quantity: line.quantity,
      pricePaise: unit,
      discountPaise: itemDisc,
      taxPaise: taxRes.gstPaise,
      totalPaise: taxRes.totalPaise,
      notes: line.notes || '',
      kitchenStation: line.item.kitchenStation || 'MAIN',
      status: line.kotSentQty >= line.quantity ? 'kot_sent' : 'pending',
      createdAt: now,
    };
  });
}

/**
 * Local-first order creation: persists order + orderItems + syncQueue operation
 * in IndexedDB before any network request is attempted.
 */
export async function createLocalOrder(
  input: CreateLocalOrderInput,
  db: PosLocalDatabase = localDb,
): Promise<LocalOrder> {
  await db.isReady();
  if (!input.items || input.items.length === 0) {
    throw new Error('Cannot create an order with an empty cart');
  }
  if (input.orderType === 'dine_in' && !input.tableId) {
    throw new Error('Dine-In orders require a table');
  }

  const device = await ensureDeviceIdentity({}, db);
  const localOrderId = input.localOrderId || crypto.randomUUID();
  const existing = await db.orders.get(localOrderId);
  if (existing) {
    return existing;
  }

  const orderNumber = await nextLocalOrderNumber(device.deviceCode, db);
  const breakdown = calculateBill(input.items, {
    discountType: input.discountType,
    discountValue: input.discountValue,
    serviceChargeRate: input.serviceChargeRate,
    deliveryChargePaise: input.deliveryChargePaise,
    useIgst: input.useIgst,
  });

  const now = new Date().toISOString();
  const order: LocalOrder = {
    id: localOrderId,
    localOrderId,
    serverOrderId: null,
    tenantId: device.tenantId,
    outletId: device.outletId,
    deviceId: device.deviceId,
    orderNumber,
    serverOrderNumber: null,
    orderType: input.orderType,
    tableId: input.orderType === 'dine_in' ? input.tableId || null : null,
    waiterId: input.waiterId ?? null,
    customerId: input.customerId ?? null,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    deliveryAddress: input.deliveryAddress,
    guestCount: input.guestCount,
    items: input.items,
    subtotalPaise: breakdown.subtotalPaise,
    discountPaise: breakdown.totalDiscountPaise,
    taxPaise: breakdown.gstPaise,
    serviceChargePaise: breakdown.serviceChargePaise,
    deliveryChargePaise: breakdown.deliveryChargePaise,
    roundOffPaise: breakdown.roundOffPaise,
    totalPaise: breakdown.grandTotalPaise,
    paidPaise: 0,
    paymentStatus: 'unpaid',
    orderStatus: input.orderStatus || 'open',
    syncStatus: 'queued',
    reprintCount: 0,
    version: 1,
    createdAt: now,
    updatedAt: now,
    syncedAt: null,
    metadata: {
      discountType: input.discountType,
      discountValue: input.discountValue,
      serviceChargeRate: input.serviceChargeRate ?? 0,
    },
  };

  const itemRecords = buildOrderItemRecords(localOrderId, input.items, now);

  await db.transaction('rw', db.orders, db.orderItems, async () => {
    await db.orders.put(order);
    await db.orderItems.bulkPut(itemRecords);
  });

  if (input.enqueueSync !== false) {
    await enqueueSyncOperation(
      {
        entityType: 'order',
        entityId: localOrderId,
        action: 'create',
        idempotencyKey: `order:create:${localOrderId}`,
        payload: {
          localOrderId,
          orderNumber,
          tenantId: order.tenantId,
          outletId: order.outletId,
          deviceId: order.deviceId,
          orderType: order.orderType,
          tableId: order.tableId ?? undefined,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          deliveryAddress: order.deliveryAddress,
          guestCount: order.guestCount,
          items: order.items.map((c) => ({
            itemId: c.item.id,
            unitPricePaise: computeLineUnitPaise(c),
            ...(c.item.categoryId === 'custom' ? { customName: c.item.name, customGstRate: c.item.gstRate } : {}),
            variantName: c.variantName,
            quantity: c.quantity,
            notes: c.notes || undefined,
            itemDiscountPaise: c.itemDiscountPaise,
          })),
          discountType: input.discountType,
          discountValue: input.discountValue,
          serviceChargeRate: input.serviceChargeRate ?? 0,
          deliveryChargePaise: order.deliveryChargePaise,
          totalPaise: order.totalPaise,
        },
      },
      db,
    );
  }

  return order;
}

export async function updateLocalOrder(
  localOrderId: string,
  patch: Partial<LocalOrder>,
  db: PosLocalDatabase = localDb,
): Promise<LocalOrder | null> {
  await db.isReady();
  const existing = await db.orders.get(localOrderId);
  if (!existing) return null;
  const now = new Date().toISOString();
  const nextVersion = existing.version + 1;
  const updated: LocalOrder = {
    ...existing,
    ...patch,
    syncStatus: patch.items ? 'queued' : (patch.syncStatus ?? existing.syncStatus),
    version: nextVersion,
    updatedAt: now,
  };
  await db.orders.put(updated);
  if (patch.items) {
    await db.orderItems.where('orderId').equals(localOrderId).delete();
    await db.orderItems.bulkPut(buildOrderItemRecords(localOrderId, patch.items, now));
    await enqueueSyncOperation(
      {
        entityType: 'order',
        entityId: localOrderId,
        action: 'update',
        idempotencyKey: `order:update:${localOrderId}:v${nextVersion}`,
        payload: {
          localOrderId,
          serverOrderId: existing.serverOrderId,
          customerName: updated.customerName,
          customerPhone: updated.customerPhone,
          orderNumber: updated.orderNumber,
          tenantId: updated.tenantId,
          outletId: updated.outletId,
          deviceId: updated.deviceId,
          orderType: updated.orderType,
          tableId: updated.tableId ?? undefined,
          items: updated.items.map((c) => ({
            itemId: c.item.id,
            unitPricePaise: computeLineUnitPaise(c),
            ...(c.item.categoryId === 'custom' ? { customName: c.item.name, customGstRate: c.item.gstRate } : {}),
            variantName: c.variantName,
            quantity: c.quantity,
            notes: c.notes || undefined,
            itemDiscountPaise: c.itemDiscountPaise,
          })),
          discountValue: updated.metadata?.discountValue,
          discountType: updated.metadata?.discountType,
          serviceChargeRate: updated.metadata?.serviceChargeRate,
          deliveryChargePaise: updated.deliveryChargePaise,
          totalPaise: updated.totalPaise,
        },
      },
      db,
    );
  }
  return updated;
}

export async function voidLocalOrder(
  localOrderId: string,
  reason: string,
  db: PosLocalDatabase = localDb,
): Promise<LocalOrder> {
  await db.isReady();
  const existing = await db.orders.get(localOrderId);
  if (!existing) throw new Error('Order not found');
  if (existing.orderStatus === 'settled') {
    throw new Error('Settled orders cannot be voided directly');
  }
  const now = new Date().toISOString();
  const updated: LocalOrder = {
    ...existing,
    orderStatus: 'void',
    voidReason: reason,
    syncStatus: 'queued',
    version: existing.version + 1,
    updatedAt: now,
  };
  await db.orders.put(updated);
  await enqueueSyncOperation(
    {
      entityType: 'order',
      entityId: localOrderId,
      action: 'void',
      idempotencyKey: `order:void:${localOrderId}`,
      payload: {
        localOrderId,
        serverOrderId: existing.serverOrderId,
        reason,
      },
    },
    db,
  );
  return updated;
}

export async function incrementLocalOrderReprint(
  localOrderId: string,
  db: PosLocalDatabase = localDb,
): Promise<LocalOrder | null> {
  await db.isReady();
  const existing = await db.orders.get(localOrderId);
  if (!existing) return null;
  const updated: LocalOrder = {
    ...existing,
    reprintCount: (existing.reprintCount || 0) + 1,
    updatedAt: new Date().toISOString(),
  };
  await db.orders.put(updated);
  return updated;
}

export async function getAllLocalOrders(
  db: PosLocalDatabase = localDb,
): Promise<LocalOrder[]> {
  await db.isReady();
  return db.orders.orderBy('createdAt').reverse().toArray();
}

export async function getActiveLocalOrders(
  db: PosLocalDatabase = localDb,
): Promise<LocalOrder[]> {
  await db.isReady();
  const all = await db.orders.orderBy('createdAt').reverse().toArray();
  return all.filter((o) => o.orderStatus !== 'settled' && o.orderStatus !== 'void');
}

export async function getLocalOrderWithItems(
  localOrderId: string,
  db: PosLocalDatabase = localDb,
): Promise<{ order: LocalOrder; items: LocalOrderItem[] } | null> {
  await db.isReady();
  const order = await db.orders.get(localOrderId);
  if (!order) return null;
  const items = await db.orderItems.where('orderId').equals(localOrderId).toArray();
  return { order, items };
}

export async function saveHeldOrderLocal(
  held: StoredHeldOrder,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  await db.heldOrders.put(held);
}

export async function getHeldOrdersLocal(
  db: PosLocalDatabase = localDb,
): Promise<StoredHeldOrder[]> {
  await db.isReady();
  return db.heldOrders.orderBy('updatedAt').reverse().toArray();
}

export async function deleteHeldOrderLocal(
  id: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  await db.heldOrders.delete(id);
}
