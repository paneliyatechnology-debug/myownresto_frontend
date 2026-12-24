import { outstandingOrders } from './orderHistory';
import { ensureDeviceIdentity, updateDeviceIdentity } from './deviceIdentity';
import { localDb, type PosLocalDatabase } from './localDatabase';
import { NetworkStatusService } from './networkStatus';
import { recordSyncConflict } from './syncConflictResolver';
import { appendSyncLog } from './syncLogger';
import {
  getPendingOperationsSorted,
  recoverStuckProcessingOperations,
  resetFailedOperationsForRetry,
  updateQueueOperationStatus,
} from './syncQueueRepository';
import type {
  SyncAdapter,
  SyncAdapterResponse,
  SyncQueueItem,
  SyncSummary,
} from './syncTypes';

export interface RetryPolicy {
  baseDelayMs: number;
  maxDelayMs: number;
  maxAttempts: number;
  jitterRatio: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  baseDelayMs: 2000,
  maxDelayMs: 5 * 60 * 1000,
  maxAttempts: 8,
  jitterRatio: 0.2,
};

export function computeBackoffDelayMs(
  attempts: number,
  policy: RetryPolicy = DEFAULT_RETRY_POLICY,
): number {
  const exp = Math.min(policy.maxDelayMs, policy.baseDelayMs * Math.pow(2, Math.max(0, attempts - 1)));
  const jitter = exp * policy.jitterRatio * (Math.random() * 2 - 1);
  return Math.max(500, Math.round(exp + jitter));
}

export type SyncSummaryListener = (summary: SyncSummary) => void;

export class SyncEngine {
  private isRunning = false;
  private activeRun: Promise<{
    processed: number;
    synced: number;
    failed: number;
    skippedReason?: string;
    unprintedStations?: string[];
  }> | null = null;
  private listeners = new Set<SyncSummaryListener>();
  private retryPolicy: RetryPolicy;

  constructor(
    private adapter: SyncAdapter,
    private networkStatus: NetworkStatusService,
    private db: PosLocalDatabase = localDb,
    retryPolicy: Partial<RetryPolicy> = {},
  ) {
    this.retryPolicy = { ...DEFAULT_RETRY_POLICY, ...retryPolicy };
  }

  setAdapter(adapter: SyncAdapter): void {
    this.adapter = adapter;
    this.networkStatus.setAdapter(adapter);
    void this.notifyListeners();
  }

  getAdapterMode(): 'http' | 'simulated' {
    return this.adapter.mode;
  }

  setRetryPolicy(patch: Partial<RetryPolicy>): void {
    this.retryPolicy = { ...this.retryPolicy, ...patch };
  }

  getRetryPolicy(): RetryPolicy {
    return { ...this.retryPolicy };
  }

  subscribe(listener: SyncSummaryListener): () => void {
    this.listeners.add(listener);
    void this.getSummary().then(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async notifyListeners(): Promise<void> {
    const summary = await this.getSummary();
    for (const listener of this.listeners) {
      listener(summary);
    }
  }

  async getSummary(): Promise<SyncSummary> {
    await this.db.isReady();
    const [orders, payments, kots, queue, conflicts, device] = await Promise.all([
      this.db.orders.toArray(),
      this.db.payments.toArray(),
      this.db.kotTickets.toArray(),
      this.db.syncQueue.toArray(),
      this.db.conflicts.where('resolutionStatus').equals('unresolved').count(),
      this.db.deviceInfo.toCollection().first(),
    ]);

    return {
      pendingOrders: orders.filter((o) => o.syncStatus !== 'synced').length,
      pendingPayments: payments.filter((p) => p.syncStatus !== 'synced').length,
      pendingKots: kots.filter((k) => k.syncStatus !== 'synced').length,
      failedOps: queue.filter((q) => q.status === 'failed' || q.status === 'blocked').length,
      queuedOps: queue.filter((q) => q.status === 'pending' || q.status === 'processing').length,
      unresolvedConflicts: conflicts,
      lastSyncAt: device?.lastSyncAt ?? null,
      isSimulated: this.adapter.mode === 'simulated',
    };
  }

  async syncNow(options: { forceRetryFailed?: boolean; waitIfRunning?: boolean } = {}): Promise<{
    processed: number;
    synced: number;
    failed: number;
    skippedReason?: string;
    unprintedStations?: string[];
  }> {
    if (this.isRunning) {
      if (!options.waitIfRunning || !this.activeRun) {
        return { processed: 0, synced: 0, failed: 0, skippedReason: 'Sync already in progress' };
      }
      await this.activeRun.catch(() => undefined);
      if (this.isRunning) {
        return { processed: 0, synced: 0, failed: 0, skippedReason: 'Sync already in progress' };
      }
    }

    this.isRunning = true;
    const run = (async () => {
      let processed = 0;
      let synced = 0;
      let failed = 0;
      const unprintedStations = new Set<string>();

      try {
        await this.db.isReady();
        await recoverStuckProcessingOperations(this.db);

        if (options.forceRetryFailed) {
          await resetFailedOperationsForRetry(undefined, this.db);
        }

        const pending = await getPendingOperationsSorted(new Date().toISOString(), this.db);
        if (pending.length === 0) {
          return { processed: 0, synced: 0, failed: 0 };
        }

        this.networkStatus.setSyncing(true);

        const net = await this.networkStatus.refreshStatus();
        if (net === 'offline' || net === 'server_unavailable') {
          return { processed: 0, synced: 0, failed: 0, skippedReason: `Network state: ${net}` };
        }

        const device = await ensureDeviceIdentity({}, this.db);
        if (device.status === 'suspended') {
          return { processed: 0, synced: 0, failed: 0, skippedReason: 'Device registration suspended' };
        }

        // One server KOT request routes all kitchen stations for this operation.
        const sentTickets = new Map<string, SyncAdapterResponse>();
        for (const op of pending) {
          processed += 1;
          const ok = await this.processOperation(op, sentTickets, unprintedStations);
          if (ok) synced += 1;
          else failed += 1;
        }

        if (synced > 0) {
          await updateDeviceIdentity(
            { lastSyncAt: new Date().toISOString(), syncVersion: device.syncVersion + 1 },
            this.db,
          );
        }

        return {
          processed,
          synced,
          failed,
          ...(unprintedStations.size > 0 ? { unprintedStations: [...unprintedStations] } : {}),
        };
      } finally {
        this.isRunning = false;
        this.activeRun = null;
        this.networkStatus.setSyncing(false);
        await this.notifyListeners();
      }
    })();

    this.activeRun = run;
    return run;
  }

  private async processOperation(
    op: SyncQueueItem,
    sentTickets: Map<string, SyncAdapterResponse>,
    unprintedStations?: Set<string>,
  ): Promise<boolean> {
    const now = new Date().toISOString();
    await updateQueueOperationStatus(op.id, 'processing', { lastAttemptAt: now }, this.db);

    const payload = { ...op.payload };
    if (op.entityType === 'order' || op.entityType === 'kot' || op.entityType === 'payment') {
      const lookupId = (payload.localOrderId as string) || op.entityId;
      const order = await this.db.orders.get(lookupId);
      if (order) {
        payload.outletId = order.outletId;
        payload.tenantId = order.tenantId;
        if (order.serverOrderId && !payload.serverOrderId) payload.serverOrderId = order.serverOrderId;
      }
    }

    let res: SyncAdapterResponse;
    try {
      switch (op.entityType) {
        case 'order':
          res = await this.adapter.syncOrder(op.action, payload, op.idempotencyKey);
          break;
        case 'payment':
          res = await this.adapter.syncPayment(op.action, payload, op.idempotencyKey);
          break;
        case 'kot': {
          const group = this.adapter.mode === 'http' && payload.operationId
            ? JSON.stringify([payload.localOrderId, payload.operationId]) : null;
          const sent = group && sentTickets.get(group);
          if (sent) {
            res = { ...sent, serverId: sent.serverData?.[String(payload.station)] as string | undefined };
          } else {
            res = await this.adapter.syncKot(op.action, payload, op.idempotencyKey);
            if (group) sentTickets.set(group, res);
          }
          if (res.ok && res.unprintedStations?.length && unprintedStations) {
            for (const station of res.unprintedStations) unprintedStations.add(station);
          }
          break;
        }
        case 'table':
          res = await this.adapter.syncTable(op.action, payload, op.idempotencyKey);
          break;
        case 'device':
          res = await this.adapter.registerDevice(payload as never);
          break;
        case 'customer':
          await this.db.crmCustomers.update(op.entityId, { syncStatus: 'synced' });
          res = { ok: true, simulated: true, serverId: op.entityId };
          break;
        case 'accounting':
          res =
            this.adapter.mode === 'http' && 'syncAccounting' in this.adapter
              ? await (this.adapter as any).syncAccounting(op.payload, op.idempotencyKey)
              : { ok: true, simulated: true, serverId: op.entityId };
          break;
        case 'transfer':
          res =
            this.adapter.mode === 'http' && 'syncTransfer' in this.adapter
              ? await (this.adapter as any).syncTransfer(op.payload, op.idempotencyKey)
              : { ok: true, simulated: true, serverId: op.entityId };
          break;
        case 'online_order':
          res =
            this.adapter.mode === 'http' && 'syncOnlineOrder' in this.adapter
              ? await (this.adapter as any).syncOnlineOrder(op.payload, op.idempotencyKey)
              : { ok: true, simulated: true, serverId: op.entityId };
          break;
        case 'outlet':
          res = { ok: true, simulated: this.adapter.mode !== 'http', serverId: op.entityId };
          break;
      }
    } catch (e) {
      res = {
        ok: false,
        error: e instanceof Error ? e.message : 'Unexpected sync adapter error',
        retryable: true,
      };
    }

    if (res.ok) {
      await updateQueueOperationStatus(op.id, 'synced', { error: null }, this.db);
      await this.markLocalEntitySynced(op, res);
      await appendSyncLog(
        {
          operationId: op.operationId,
          event: res.simulated ? 'operation_synced_simulated' : 'operation_synced',
          entityType: op.entityType,
          entityId: op.entityId,
          status: 'success',
          message: res.simulated
            ? `Simulated sync succeeded (${op.action} ${op.entityType})`
            : `Synced ${op.action} ${op.entityType} (${res.serverId || op.entityId})`,
        },
        this.db,
      );
      return true;
    }

    if (res.conflictType) {
      await updateQueueOperationStatus(
        op.id,
        'blocked',
        { error: res.error || res.conflictType, attempts: op.attempts + 1 },
        this.db,
      );
      await recordSyncConflict(
        {
          entityType: op.entityType,
          entityId: op.entityId,
          conflictType: res.conflictType,
          localData: op.payload,
          serverData: res.serverData ?? null,
          message: res.error || `Sync conflict (${res.conflictType})`,
        },
        this.db,
      );
      return false;
    }

    const attempts = op.attempts + 1;
    const delayMs = computeBackoffDelayMs(attempts, this.retryPolicy);
    const nextAttemptAt = new Date(Date.now() + delayMs).toISOString();
    const nextStatus = attempts >= this.retryPolicy.maxAttempts ? 'blocked' : 'failed';

    await updateQueueOperationStatus(
      op.id,
      nextStatus,
      {
        attempts,
        nextAttemptAt: nextStatus === 'failed' ? nextAttemptAt : null,
        error: res.error || 'Sync failed',
      },
      this.db,
    );

    await this.markLocalEntityFailed(op);
    await appendSyncLog(
      {
        operationId: op.operationId,
        event: 'operation_failed',
        entityType: op.entityType,
        entityId: op.entityId,
        status: 'error',
        message: `${res.error || 'Sync failed'} (attempt ${attempts})`,
      },
      this.db,
    );

    return false;
  }

  private async markLocalEntitySynced(
    op: SyncQueueItem,
    res: SyncAdapterResponse,
  ): Promise<void> {
    const now = new Date().toISOString();
    if (op.entityType === 'order') {
      const existing = await this.db.orders.get(op.entityId);
      if (existing) {
        await this.db.orders.update(op.entityId, {
          serverOrderId: res.serverId ?? existing.serverOrderId,
          serverOrderNumber: res.serverOrderNumber ?? existing.serverOrderNumber ?? null,
          syncStatus: 'synced',
          syncedAt: now,
          updatedAt: now,
        });
      }
    } else if (op.entityType === 'payment') {
      await this.db.transaction('rw', this.db.payments, this.db.orders, this.db.syncQueue, async () => {
        await this.db.payments.update(op.entityId, {
          syncStatus: 'synced',
          providerReference: res.serverId ?? null,
        });
        const id = op.payload.localOrderId;
        if (typeof id !== 'string') return;
        const order = await this.db.orders.get(id);
        if (!order?.serverOrderId || order.syncStatus !== 'queued') return;
        if ((await outstandingOrders(this.db)).has(id)) return;
        const payments = await this.db.payments.where('orderId').equals(id).toArray();
        if (payments.every(p => p.syncStatus === 'synced')) {
          await this.db.orders.update(id, { syncStatus: 'synced', syncedAt: now });
        }
      });
    } else if (op.entityType === 'kot') {
      await this.db.kotTickets.update(op.entityId, {
        serverKotId: res.serverId ?? null,
        syncStatus: 'synced',
      });
    }
  }

  private async markLocalEntityFailed(op: SyncQueueItem): Promise<void> {
    if (op.entityType === 'order') {
      await this.db.orders.update(op.entityId, { syncStatus: 'failed' });
    } else if (op.entityType === 'payment') {
      await this.db.payments.update(op.entityId, { syncStatus: 'failed' });
    } else if (op.entityType === 'kot') {
      await this.db.kotTickets.update(op.entityId, { syncStatus: 'failed' });
    }
  }
}
