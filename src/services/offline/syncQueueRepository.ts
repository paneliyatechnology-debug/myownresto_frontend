import { localDb, type PosLocalDatabase } from './localDatabase';
import type { QueueStatus, SyncActionType, SyncEntityType, SyncQueueItem } from './syncTypes';

const ENTITY_DEPENDENCY_ORDER: Record<SyncEntityType, number> = {
  device: 0,
  outlet: 0,
  customer: 1,
  order: 2,
  online_order: 2,
  kot: 3,
  payment: 4,
  table: 5,
  transfer: 6,
  accounting: 7,
};

export interface EnqueueOperationInput {
  entityType: SyncEntityType;
  entityId: string;
  action: SyncActionType;
  payload: Record<string, unknown>;
  idempotencyKey: string;
}

/**
 * Enqueues a sync operation idempotently.
 * If an operation with the same idempotencyKey already exists and is pending/processing/synced,
 * returns the existing operation instead of creating a duplicate.
 */
export async function enqueueSyncOperation(
  input: EnqueueOperationInput,
  db: PosLocalDatabase = localDb,
): Promise<SyncQueueItem> {
  await db.isReady();
  const existing = await db.syncQueue
    .where('idempotencyKey')
    .equals(input.idempotencyKey)
    .first();

  if (existing && existing.status !== 'failed') {
    return existing;
  }

  const now = new Date().toISOString();
  if (existing && existing.status === 'failed') {
    const retried: SyncQueueItem = {
      ...existing,
      payload: input.payload,
      status: 'pending',
      nextAttemptAt: null,
      error: null,
      updatedAt: now,
    };
    await db.syncQueue.put(retried);
    return retried;
  }

  const operationId = crypto.randomUUID();
  const item: SyncQueueItem = {
    id: operationId,
    operationId,
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    payload: input.payload,
    idempotencyKey: input.idempotencyKey,
    status: 'pending',
    attempts: 0,
    lastAttemptAt: null,
    nextAttemptAt: null,
    createdAt: now,
    updatedAt: now,
    error: null,
  };
  await db.syncQueue.put(item);
  return item;
}

export async function getPendingOperationsSorted(
  nowIso: string = new Date().toISOString(),
  db: PosLocalDatabase = localDb,
): Promise<SyncQueueItem[]> {
  await db.isReady();
  const candidates = await db.syncQueue
    .where('status')
    .anyOf(['pending', 'failed'])
    .toArray();

  return candidates
    .filter((op) => !op.nextAttemptAt || op.nextAttemptAt <= nowIso)
    .sort((a, b) => {
      const depDiff = ENTITY_DEPENDENCY_ORDER[a.entityType] - ENTITY_DEPENDENCY_ORDER[b.entityType];
      if (depDiff !== 0) return depDiff;
      return a.createdAt.localeCompare(b.createdAt);
    });
}

export async function getAllQueueOperations(
  db: PosLocalDatabase = localDb,
): Promise<SyncQueueItem[]> {
  await db.isReady();
  return db.syncQueue.orderBy('createdAt').reverse().toArray();
}

export async function updateQueueOperationStatus(
  operationId: string,
  status: QueueStatus,
  patch: Partial<Pick<SyncQueueItem, 'attempts' | 'lastAttemptAt' | 'nextAttemptAt' | 'error'>> = {},
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  await db.syncQueue.update(operationId, {
    status,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Crash recovery: any operation left in 'processing' when the app crashed or refreshed
 * is safely reset back to 'pending' so it can resume without being lost or duplicated.
 */
export async function recoverStuckProcessingOperations(
  db: PosLocalDatabase = localDb,
): Promise<number> {
  await db.isReady();
  const stuck = await db.syncQueue.where('status').equals('processing').toArray();
  const now = new Date().toISOString();
  for (const op of stuck) {
    await db.syncQueue.update(op.id, {
      status: 'pending',
      nextAttemptAt: null,
      updatedAt: now,
    });
  }
  return stuck.length;
}

export async function resetFailedOperationsForRetry(
  operationId?: string,
  db: PosLocalDatabase = localDb,
): Promise<number> {
  await db.isReady();
  const now = new Date().toISOString();
  if (operationId) {
    const op = await db.syncQueue.get(operationId);
    if (!op) return 0;
    await db.syncQueue.update(operationId, {
      status: 'pending',
      nextAttemptAt: null,
      error: null,
      updatedAt: now,
    });
    return 1;
  }

  const failed = await db.syncQueue.where('status').anyOf(['failed', 'blocked']).toArray();
  for (const op of failed) {
    await db.syncQueue.update(op.id, {
      status: 'pending',
      nextAttemptAt: null,
      error: null,
      updatedAt: now,
    });
  }
  return failed.length;
}

export async function dismissSyncOperation(
  operationId: string,
  db: PosLocalDatabase = localDb,
): Promise<SyncQueueItem | undefined> {
  await db.isReady();
  const op = await db.syncQueue.get(operationId);
  if (!op) return undefined;
  await db.syncQueue.delete(operationId);

  const remainingForEntity = await db.syncQueue
    .where('entityId')
    .equals(op.entityId)
    .filter((item) => item.status === 'failed' || item.status === 'blocked')
    .count();

  if (remainingForEntity === 0) {
    if (op.entityType === 'order') {
      await db.orders.update(op.entityId, { syncStatus: 'synced' }).catch(() => undefined);
    } else if (op.entityType === 'payment') {
      await db.payments.update(op.entityId, { syncStatus: 'synced' }).catch(() => undefined);
      const localOrderId = typeof op.payload.localOrderId === 'string' ? op.payload.localOrderId : '';
      if (localOrderId) {
        const orderHasErrors = await db.syncQueue
          .where('entityId')
          .equals(localOrderId)
          .filter((item) => item.status === 'failed' || item.status === 'blocked')
          .count();
        if (orderHasErrors === 0) {
          await db.orders.update(localOrderId, { syncStatus: 'synced' }).catch(() => undefined);
        }
      }
    } else if (op.entityType === 'kot') {
      await db.kotTickets.update(op.entityId, { syncStatus: 'synced' }).catch(() => undefined);
    }
  }
  return op;
}

// Earlier clients sent some settlement journals to the plan-gated manual ledger.
// Preserve the original operation and retry it only once via the settlement API.
export async function recoverSaleJournals(tenantId: string, outletId: string, db = localDb) {
  await db.isReady();
  return db.syncQueue.where('status').anyOf(['blocked', 'failed']).filter(op =>
    !op.saleRepairQueued && op.entityType === 'accounting' && op.action === 'create' &&
    op.error === 'This feature is unavailable on your plan.' &&
    op.payload.sourceType === 'pos_sale' && !!op.payload.sourceId &&
    op.idempotencyKey === 'pos-sale-' + op.payload.sourceId &&
    op.payload.outletId === outletId && (!op.payload.tenantId || op.payload.tenantId === tenantId)
  ).modify({
    saleRepairQueued: true, status: 'pending', nextAttemptAt: null,
    error: null, updatedAt: new Date().toISOString(),
  });
}
