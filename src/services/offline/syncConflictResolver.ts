import { localDb, type PosLocalDatabase } from './localDatabase';
import { appendSyncLog } from './syncLogger';
import { enqueueSyncOperation } from './syncQueueRepository';
import type { ConflictType, SyncConflict, SyncEntityType } from './syncTypes';

export interface RecordConflictInput {
  entityType: SyncEntityType;
  entityId: string;
  conflictType: ConflictType;
  localData: Record<string, unknown>;
  serverData: Record<string, unknown> | null;
  message: string;
}

/**
 * Records a sync conflict without deleting local financial or order data.
 */
export async function recordSyncConflict(
  input: RecordConflictInput,
  db: PosLocalDatabase = localDb,
): Promise<SyncConflict> {
  await db.isReady();
  const existing = await db.conflicts
    .where('entityId')
    .equals(input.entityId)
    .filter((c) => c.resolutionStatus === 'unresolved' && c.conflictType === input.conflictType)
    .first();

  if (existing) return existing;

  const conflict: SyncConflict = {
    id: crypto.randomUUID(),
    entityType: input.entityType,
    entityId: input.entityId,
    conflictType: input.conflictType,
    localData: input.localData,
    serverData: input.serverData,
    resolutionStatus: 'unresolved',
    message: input.message,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  };

  await db.conflicts.put(conflict);

  if (input.entityType === 'order') {
    await db.orders.update(input.entityId, { syncStatus: 'conflict' });
  } else if (input.entityType === 'payment') {
    await db.payments.update(input.entityId, { syncStatus: 'conflict' });
  } else if (input.entityType === 'kot') {
    await db.kotTickets.update(input.entityId, { syncStatus: 'conflict' });
  }

  await appendSyncLog(
    {
      operationId: conflict.id,
      event: 'conflict_detected',
      entityType: input.entityType,
      entityId: input.entityId,
      status: 'warning',
      message: input.message,
    },
    db,
  );

  return conflict;
}

export async function getUnresolvedConflicts(
  db: PosLocalDatabase = localDb,
): Promise<SyncConflict[]> {
  await db.isReady();
  return db.conflicts.where('resolutionStatus').equals('unresolved').toArray();
}

export async function getAllConflicts(
  db: PosLocalDatabase = localDb,
): Promise<SyncConflict[]> {
  await db.isReady();
  return db.conflicts.orderBy('createdAt').reverse().toArray();
}

/**
 * Explicit reconciliation for conflicts. Financial records (settled orders, confirmed payments)
 * are never silently overwritten; resolution requires an explicit choice.
 */
export async function resolveSyncConflict(
  conflictId: string,
  resolution: 'kept_local' | 'accepted_server' | 'merged',
  mergedPayload?: Record<string, unknown>,
  db: PosLocalDatabase = localDb,
): Promise<SyncConflict | null> {
  await db.isReady();
  const conflict = await db.conflicts.get(conflictId);
  if (!conflict) return null;

  const now = new Date().toISOString();
  const updated: SyncConflict = {
    ...conflict,
    resolutionStatus: resolution,
    resolvedAt: now,
  };
  await db.conflicts.put(updated);

  if (resolution === 'kept_local' || resolution === 'merged') {
    const payload = mergedPayload || conflict.localData;
    if (conflict.entityType === 'order') {
      await db.orders.update(conflict.entityId, { syncStatus: 'queued', updatedAt: now });
    } else if (conflict.entityType === 'payment') {
      await db.payments.update(conflict.entityId, { syncStatus: 'queued' });
    } else if (conflict.entityType === 'kot') {
      await db.kotTickets.update(conflict.entityId, { syncStatus: 'queued' });
    }
    await enqueueSyncOperation(
      {
        entityType: conflict.entityType,
        entityId: conflict.entityId,
        action: 'update',
        idempotencyKey: `conflict:resolve:${conflict.id}:${resolution}`,
        payload: { ...payload, forceReconcile: true },
      },
      db,
    );
  } else if (resolution === 'accepted_server') {
    if (conflict.entityType === 'order' && conflict.serverData) {
      const serverId = (conflict.serverData.id as string) || null;
      const serverOrderNumber = (conflict.serverData.orderNumber as string) || null;
      await db.orders.update(conflict.entityId, {
        serverOrderId: serverId,
        serverOrderNumber,
        syncStatus: 'synced',
        syncedAt: now,
        updatedAt: now,
      });
    } else if (conflict.entityType === 'table' && conflict.serverData) {
      const status = (conflict.serverData.status as 'free' | 'running' | 'billed' | 'reserved' | 'cleaning') || 'running';
      await db.tableCache.update(conflict.entityId, {
        status,
        activeOrderId: (conflict.serverData.activeOrderId as string | null) ?? null,
        updatedAt: now,
      });
    } else if (conflict.entityType === 'payment' && conflict.serverData) {
      await db.payments.update(conflict.entityId, {
        paymentId: (conflict.serverData.id as string) || conflict.entityId,
        status: (conflict.serverData.status as 'Confirmed' | 'AwaitingVerification' | 'Failed') || 'Confirmed',
        syncStatus: 'synced',
      });
    } else if (conflict.entityType === 'kot' && conflict.serverData) {
      await db.kotTickets.update(conflict.entityId, {
        serverKotId: (conflict.serverData.id as string) || null,
        syncStatus: 'synced',
      });
    }
  }

  await appendSyncLog(
    {
      operationId: conflict.id,
      event: 'conflict_resolved',
      entityType: conflict.entityType,
      entityId: conflict.entityId,
      status: 'info',
      message: `Conflict (${conflict.conflictType}) resolved as ${resolution}`,
    },
    db,
  );

  return updated;
}
