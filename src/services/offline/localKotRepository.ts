import type { CartLine } from '../../types/pos';
import { ensureDeviceIdentity, nextLocalKotNumber } from './deviceIdentity';
import { localDb, type PosLocalDatabase } from './localDatabase';
import { enqueueSyncOperation } from './syncQueueRepository';
import type { LocalKotItemSnapshot, LocalKotTicket } from './syncTypes';

export interface CreateLocalKotInput {
  orderId: string;
  items: CartLine[];
  kotType?: LocalKotTicket['kotType'];
  operationId?: string;
  printRequested?: boolean;
}

/**
 * Creates and persists a local KOT ticket for unsent delta items (or full reprint/cancel).
 * Prevents duplicate KOTs via unique operationId.
 */
export async function createLocalKotTicket(
  input: CreateLocalKotInput,
  db: PosLocalDatabase = localDb,
): Promise<LocalKotTicket[]> {
  await db.isReady();
  const order = await db.orders.get(input.orderId);
  if (!order) {
    throw new Error(`Order ${input.orderId} not found`);
  }

  const operationId = input.operationId || crypto.randomUUID();
  const existingForOp = await db.kotTickets.where('operationId').equals(operationId).toArray();
  if (existingForOp.length > 0) {
    return existingForOp;
  }

  const existingOrderKots = await db.kotTickets.where('orderId').equals(input.orderId).toArray();
  const kotType: LocalKotTicket['kotType'] =
    input.kotType ?? (existingOrderKots.length > 0 ? 'additional' : 'new');

  const deltaItems: LocalKotItemSnapshot[] = [];
  for (const line of input.items) {
    const qtyToPrint =
      kotType === 'reprint' || kotType === 'cancelled'
        ? line.quantity
        : Math.max(0, line.quantity - (line.kotSentQty || 0));

    if (qtyToPrint > 0) {
      deltaItems.push({
        lineId: line.lineId,
        itemId: line.item.id,
        name: line.variantName ? `${line.item.name} (${line.variantName})` : line.item.name,
        variantName: line.variantName,
        quantity: qtyToPrint,
        notes: line.notes || undefined,
        kitchenStation: line.item.kitchenStation || 'MAIN',
      });
    }
  }

  if (deltaItems.length === 0) {
    return [];
  }

  // Group by kitchen station so each station gets its own KOT ticket
  const byStation = new Map<string, LocalKotItemSnapshot[]>();
  for (const item of deltaItems) {
    const list = byStation.get(item.kitchenStation) ?? [];
    list.push(item);
    byStation.set(item.kitchenStation, list);
  }

  const device = await ensureDeviceIdentity({}, db);
  const now = new Date().toISOString();
  const createdTickets: LocalKotTicket[] = [];

  for (const [station, stationItems] of byStation.entries()) {
    const localKotId = crypto.randomUUID();
    const kotNumber = await nextLocalKotNumber(device.deviceCode, db);
    const ticket: LocalKotTicket = {
      id: localKotId,
      orderId: input.orderId,
      localKotId,
      serverKotId: null,
      kotNumber,
      kotType,
      operationId,
      station,
      items: stationItems,
      status: 'dispatched',
      createdAt: now,
      sentAt: now,
      syncStatus: 'queued',
    };

    await db.kotTickets.put(ticket);
    createdTickets.push(ticket);

    await enqueueSyncOperation(
      {
        entityType: 'kot',
        entityId: localKotId,
        action: 'create',
        idempotencyKey: `kot:${kotType}:${input.orderId}:${operationId}:${station}`,
        payload: {
          localOrderId: input.orderId,
          serverOrderId: order.serverOrderId,
          localKotId,
          kotNumber,
          kotType,
          operationId,
          station,
          items: stationItems,
          ...(input.printRequested ? { printRequested: true } : {}),
        },
      },
      db,
    );
  }

  await db.orders.update(input.orderId, {
    orderStatus: order.orderStatus === 'open' ? 'kot_sent' : order.orderStatus,
    updatedAt: now,
  });

  return createdTickets;
}

export async function getKotsForOrder(
  orderId: string,
  db: PosLocalDatabase = localDb,
): Promise<LocalKotTicket[]> {
  await db.isReady();
  return db.kotTickets.where('orderId').equals(orderId).sortBy('createdAt');
}

export async function getAllLocalKots(
  db: PosLocalDatabase = localDb,
): Promise<LocalKotTicket[]> {
  await db.isReady();
  return db.kotTickets.orderBy('createdAt').reverse().toArray();
}
