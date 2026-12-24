import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartLine, MenuItem } from '../../../types/pos';
import { SimulatedSyncAdapter } from '../apiAdapter';
import { exportLocalBackup, importLocalBackup, validateBackupBundle } from '../backupService';
import { SCHEMA_V1 } from '../databaseSchema';
import { ensureDeviceIdentity, nextLocalOrderNumber } from '../deviceIdentity';
import { PosLocalDatabase } from '../localDatabase';
import { createLocalKotTicket, getKotsForOrder } from '../localKotRepository';
import { loadMenuCache, loadTableCache, saveMenuCache, saveTableCache } from '../localMenuRepository';
import { createLocalOrder, getAllLocalOrders } from '../localOrderRepository';
import { getPaymentsForOrder, recordLocalPayments } from '../localPaymentRepository';
import {
  LEGACY_HELD_ORDERS_KEY,
  LEGACY_OFFLINE_QUEUE_KEY,
  migrateLegacyLocalStorage,
} from '../localStorageMigration';
import { NetworkStatusService } from '../networkStatus';
import { runStartupRecovery } from '../recoveryService';
import { getAllConflicts, recordSyncConflict, resolveSyncConflict } from '../syncConflictResolver';
import { computeBackoffDelayMs, SyncEngine } from '../syncEngine';
import {
  enqueueSyncOperation,
  getAllQueueOperations,
  getPendingOperationsSorted,
  recoverStuckProcessingOperations,
  resetFailedOperationsForRetry,
} from '../syncQueueRepository';

const SAMPLE_ITEM_1: MenuItem = {
  id: 'item-paneer-tikka',
  categoryId: 'cat-starters',
  name: 'Paneer Tikka',
  dietaryType: 'veg',
  basePricePaise: 28000,
  gstRate: 5,
  gstMode: 'exclusive',
  kitchenStation: 'TANDOOR',
  isAvailable: true,
};

const SAMPLE_ITEM_2: MenuItem = {
  id: 'item-dal-makhani',
  categoryId: 'cat-mains',
  name: 'Dal Makhani',
  dietaryType: 'veg',
  basePricePaise: 32000,
  gstRate: 5,
  gstMode: 'exclusive',
  kitchenStation: 'CURRY',
  isAvailable: true,
};

function makeCartLines(): CartLine[] {
  return [
    {
      lineId: 'line-1',
      item: SAMPLE_ITEM_1,
      variantName: 'Full',
      unitPricePaise: 28000,
      addons: [{ id: 'addon-1', name: 'Extra Mint Chutney', pricePaise: 2000 }],
      quantity: 2,
      notes: 'Less spicy',
      itemDiscountPaise: 0,
      kotSentQty: 0,
    },
    {
      lineId: 'line-2',
      item: SAMPLE_ITEM_2,
      unitPricePaise: 32000,
      addons: [],
      quantity: 1,
      notes: 'Extra butter',
      itemDiscountPaise: 0,
      kotSentQty: 0,
    },
  ];
}

// Minimal localStorage polyfill for Node Vitest environment
const memoryStorage = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => memoryStorage.get(k) ?? null,
    setItem: (k: string, v: string) => void memoryStorage.set(k, String(v)),
    removeItem: (k: string) => void memoryStorage.delete(k),
    clear: () => void memoryStorage.clear(),
    key: (i: number) => Array.from(memoryStorage.keys())[i] ?? null,
    get length() {
      return memoryStorage.size;
    },
  };
}

describe('Phase 3 Offline-First POS Architecture', () => {
  let dbName: string;
  let db: PosLocalDatabase;

  beforeEach(async () => {
    memoryStorage.clear();
    dbName = `pos_test_${crypto.randomUUID()}`;
    db = new PosLocalDatabase(dbName);
    await db.isReady();
  });

  afterEach(async () => {
    db.close();
    await Dexie.delete(dbName);
  });

  describe('Database, Migrations & Device Identity', () => {
    it('preserves existing v1 orders when migrating to v2', async () => {
      const migDbName = `pos_mig_${crypto.randomUUID()}`;
      const v1Db = new Dexie(migDbName);
      v1Db.version(1).stores(SCHEMA_V1);
      await v1Db.open();
      await v1Db.table('orders').put({
        id: 'ord-v1-1',
        localOrderId: 'ord-v1-1',
        serverOrderId: null,
        tenantId: 't1',
        outletId: 'o1',
        deviceId: 'dev-1',
        orderNumber: 'L-DEV01-000001',
        orderType: 'dine_in',
        tableId: 'tbl-1',
        waiterId: null,
        customerId: null,
        items: [],
        subtotalPaise: 10000,
        discountPaise: 0,
        taxPaise: 500,
        serviceChargePaise: 0,
        deliveryChargePaise: 0,
        roundOffPaise: 0,
        totalPaise: 10500,
        paidPaise: 0,
        paymentStatus: 'unpaid',
        orderStatus: 'open',
        syncStatus: 'queued',
        version: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        syncedAt: null,
      });
      v1Db.close();

      const upgradedDb = new PosLocalDatabase(migDbName);
      await upgradedDb.isReady();
      const preserved = await upgradedDb.orders.get('ord-v1-1');
      expect(preserved).toBeDefined();
      expect(preserved?.orderNumber).toBe('L-DEV01-000001');
      expect(preserved?.reprintCount).toBe(0);
      upgradedDb.close();
      await Dexie.delete(migDbName);
    });

    it('persists a stable device UUID and generates collision-safe local order numbers', async () => {
      const d1 = await ensureDeviceIdentity({ outletId: 'out-1', tenantId: 'ten-1' }, db);
      const d2 = await ensureDeviceIdentity({ outletId: 'out-1', tenantId: 'ten-1' }, db);
      expect(d1.deviceId).toBe(d2.deviceId);

      const n1 = await nextLocalOrderNumber(d1.deviceCode, db);
      const n2 = await nextLocalOrderNumber(d1.deviceCode, db);
      expect(n1).toMatch(/^L-[A-Z0-9-]+-000001$/);
      expect(n2).toMatch(/^L-[A-Z0-9-]+-000002$/);
    });
  });

  describe('Offline Order, KOT & Payment Persistence', () => {
    it('creates local order, items, and idempotent sync operation without network', async () => {
      const order = await createLocalOrder(
        {
          orderType: 'dine_in',
          tableId: 'tbl-1',
          items: makeCartLines(),
          discountType: 'percent',
          discountValue: 10,
        },
        db,
      );

      expect(order.localOrderId).toBeTruthy();
      expect(order.serverOrderId).toBeNull();
      expect(order.totalPaise).toBeGreaterThan(0);

      const items = await db.orderItems.where('orderId').equals(order.id).toArray();
      expect(items).toHaveLength(2);

      // Idempotent duplicate create with same localOrderId
      const dup = await createLocalOrder(
        {
          localOrderId: order.localOrderId,
          orderType: 'dine_in',
          tableId: 'tbl-1',
          items: makeCartLines(),
          discountType: 'percent',
          discountValue: 10,
        },
        db,
      );
      expect(dup.id).toBe(order.id);
      const queue = await getAllQueueOperations(db);
      expect(queue.filter((q) => q.entityType === 'order')).toHaveLength(1);
    });

    it('creates station-grouped KOT tickets and prevents duplicates via operationId', async () => {
      const lines = makeCartLines();
      const order = await createLocalOrder(
        {
          orderType: 'dine_in',
          tableId: 'tbl-2',
          items: lines,
          discountType: 'flat',
          discountValue: 0,
        },
        db,
      );

      const opId = 'kot-op-unique-1';
      const kots = await createLocalKotTicket({ orderId: order.id, items: lines, operationId: opId }, db);
      expect(kots).toHaveLength(2); // TANDOOR and CURRY stations
      expect(kots[0].kotType).toBe('new');

      // Re-invoking with same operationId must not create duplicate KOTs
      const dupKots = await createLocalKotTicket({ orderId: order.id, items: lines, operationId: opId }, db);
      expect(dupKots).toHaveLength(2);
      const allForOrder = await getKotsForOrder(order.id, db);
      expect(allForOrder).toHaveLength(2);
    });

    it('keeps payments for different orders separate even when split IDs match', async () => {
      const input = { orderType: 'takeout' as const, items: makeCartLines(), discountType: 'flat' as const, discountValue: 0 };
      const first = await createLocalOrder(input, db);
      const second = await createLocalOrder(input, db);
      const makePayment = (orderId: string, amountPaise: number) => recordLocalPayments({ orderId, isOnline: true, splits: [{ id: 'same-split', method: 'cash', amountPaise, tenderedPaise: amountPaise, verified: true }] }, db);
      await makePayment(first.id, first.totalPaise);
      await makePayment(second.id, second.totalPaise);
      await makePayment(first.id, first.totalPaise);
      expect(await getPaymentsForOrder(first.id, db)).toHaveLength(1);
      expect(await getPaymentsForOrder(second.id, db)).toHaveLength(1);
    });

    it('marks offline Cash Confirmed and offline UPI/Card AwaitingVerification (never fake-confirmed)', async () => {
      const lines = makeCartLines();
      const order = await createLocalOrder(
        {
          orderType: 'takeout',
          items: lines,
          discountType: 'flat',
          discountValue: 0,
        },
        db,
      );

      const cashAmt = Math.floor(order.totalPaise / 2);
      const upiAmt = order.totalPaise - cashAmt;
      const payments = await recordLocalPayments(
        {
          orderId: order.id,
          isOnline: false,
          splits: [
            { id: 'pay-cash-1', method: 'cash', amountPaise: cashAmt, tenderedPaise: cashAmt, verified: true },
            { id: 'pay-upi-1', method: 'upi', amountPaise: upiAmt, verified: false },
          ],
        },
        db,
      );

      expect(payments.find((p) => p.method === 'cash')?.status).toBe('Confirmed');
      expect(payments.find((p) => p.method === 'upi')?.status).toBe('AwaitingVerification');
      const storedOrder = await db.orders.get(order.id);
      expect(storedOrder?.paymentStatus).toBe('AwaitingVerification');
    });
  });

  describe('Sync Engine, Retry, Crash Recovery & Conflicts', () => {
    it('clears the parent queue badge after payment on a previously synced KOT', async () => {
      const adapter = new SimulatedSyncAdapter();
      const engine = new SyncEngine(adapter, new NetworkStatusService(adapter), db);
      const order = await createLocalOrder({
        orderType: 'dine_in', tableId: 'tbl-5', items: makeCartLines(), discountType: 'flat', discountValue: 0,
      }, db);
      await engine.syncNow();
      await recordLocalPayments({
        orderId: order.id, isOnline: true,
        splits: [{ id: 'p1', method: 'cash', amountPaise: order.totalPaise, verified: true }],
      }, db);
      expect((await db.orders.get(order.id))?.syncStatus).toBe('queued');
      await engine.syncNow();
      expect(await db.orders.get(order.id)).toMatchObject({ syncStatus: 'synced', orderStatus: 'settled' });
    });

    it('processes queue in dependency order and recovers stuck processing operations', async () => {
      const adapter = new SimulatedSyncAdapter();
      const net = new NetworkStatusService(adapter);
      const engine = new SyncEngine(adapter, net, db, { baseDelayMs: 100, maxDelayMs: 1000 });

      const lines = makeCartLines();
      const order = await createLocalOrder(
        {
          orderType: 'dine_in',
          tableId: 'tbl-5',
          items: lines,
          discountType: 'flat',
          discountValue: 0,
        },
        db,
      );
      await createLocalKotTicket({ orderId: order.id, items: lines }, db);
      await recordLocalPayments(
        {
          orderId: order.id,
          isOnline: true,
          splits: [{ id: 'p1', method: 'cash', amountPaise: order.totalPaise, verified: true }],
        },
        db,
      );

      const sorted = await getPendingOperationsSorted(new Date().toISOString(), db);
      expect(sorted.map((s) => s.entityType)).toEqual(['order', 'kot', 'kot', 'payment']);

      // Simulate crash mid-processing
      await db.syncQueue.update(sorted[0].id, { status: 'processing' });
      const recovered = await recoverStuckProcessingOperations(db);
      expect(recovered).toBe(1);

      const syncRes = await engine.syncNow();
      expect(syncRes.synced).toBe(4);
      expect(syncRes.failed).toBe(0);

      const syncedOrder = await db.orders.get(order.id);
      expect(syncedOrder?.syncStatus).toBe('synced');
      expect(syncedOrder?.serverOrderId).toMatch(/^SIM-ORD-/);
      expect(syncedOrder?.orderNumber).toBe(order.orderNumber); // Local identity preserved!
    });

    it('retries failed operations with exponential backoff without duplicating', async () => {
      expect(computeBackoffDelayMs(1, { baseDelayMs: 1000, maxDelayMs: 30000, maxAttempts: 5, jitterRatio: 0 })).toBe(1000);
      expect(computeBackoffDelayMs(3, { baseDelayMs: 1000, maxDelayMs: 30000, maxAttempts: 5, jitterRatio: 0 })).toBe(4000);

      const adapter = new SimulatedSyncAdapter();
      adapter.simulateFailure = true;
      const net = new NetworkStatusService(adapter);
      const engine = new SyncEngine(adapter, net, db);

      await createLocalOrder(
        { orderType: 'takeout', items: makeCartLines(), discountType: 'flat', discountValue: 0 },
        db,
      );

      // Network check fails when adapter fails
      const skipped = await engine.syncNow();
      expect(skipped.skippedReason).toContain('server_unavailable');

      // Enqueue & force failure during operation
      await enqueueSyncOperation(
        {
          entityType: 'order',
          entityId: 'ord-fail-test',
          action: 'create',
          idempotencyKey: 'order:create:ord-fail-test',
          payload: { localOrderId: 'ord-fail-test' },
        },
        db,
      );

      adapter.simulateFailure = false;
      await resetFailedOperationsForRetry(undefined, db);
      const res = await engine.syncNow({ forceRetryFailed: true });
      expect(res.synced).toBeGreaterThanOrEqual(1);
    });

    it('records and resolves sync conflicts without deleting local data', async () => {
      const conflict = await recordSyncConflict(
        {
          entityType: 'table',
          entityId: 'tbl-9',
          conflictType: 'table_occupied',
          localData: { tableId: 'tbl-9', orderId: 'local-1' },
          serverData: { tableId: 'tbl-9', orderId: 'other-device-order' },
          message: 'Table already occupied by another terminal',
        },
        db,
      );

      expect(conflict.resolutionStatus).toBe('unresolved');
      await resolveSyncConflict(conflict.id, 'kept_local', undefined, db);
      const all = await getAllConflicts(db);
      expect(all[0].resolutionStatus).toBe('kept_local');
    });
  });

  describe('Backup, Restore & localStorage Migration', () => {
    it('exports, validates, and imports backup without duplicating existing orders', async () => {
      const order = await createLocalOrder(
        { orderType: 'takeout', items: makeCartLines(), discountType: 'flat', discountValue: 0 },
        db,
      );
      const bundle = await exportLocalBackup(db);
      const validation = validateBackupBundle(bundle);
      expect(validation.valid).toBe(true);
      expect(validation.summary?.orders).toBe(1);

      // Import into same DB -> should skip duplicate order
      const sameDbImport = await importLocalBackup(bundle, db);
      expect(sameDbImport.skippedDuplicates).toBeGreaterThanOrEqual(1);
      expect(sameDbImport.importedOrders).toBe(0);

      // Import into fresh DB -> should import order cleanly
      const freshName = `pos_restore_${crypto.randomUUID()}`;
      const freshDb = new PosLocalDatabase(freshName);
      await freshDb.isReady();
      const freshImport = await importLocalBackup(bundle, freshDb);
      expect(freshImport.importedOrders).toBe(1);
      expect((await freshDb.orders.get(order.id))?.orderNumber).toBe(order.orderNumber);
      freshDb.close();
      await Dexie.delete(freshName);
    });

    it('migrates legacy localStorage held orders & offline queue idempotently and skips invalid entries', async () => {
      localStorage.setItem(
        LEGACY_HELD_ORDERS_KEY,
        JSON.stringify([
          {
            id: 'held-legacy-1',
            label: 'Table T1',
            savedAt: '12:00 PM',
            orderType: 'dine_in',
            tableId: 'tbl-1',
            guestCount: 2,
            customerName: '',
            customerPhone: '',
            deliveryAddress: '',
            deliveryChargePaise: 0,
            discountType: 'percent',
            discountValue: 0,
            cart: makeCartLines(),
          },
          { invalid: true },
        ]),
      );
      localStorage.setItem(
        LEGACY_OFFLINE_QUEUE_KEY,
        JSON.stringify([
          {
            clientOrderId: 'legacy-ord-1',
            orderType: 'takeout',
            items: [{ itemId: 'item-paneer-tikka', quantity: 1 }],
          },
        ]),
      );

      const first = await migrateLegacyLocalStorage(db);
      expect(first.migratedHeldOrders).toBe(1);
      expect(first.migratedOfflineOrders).toBe(1);
      expect(first.skippedInvalid).toBe(1);

      // Re-running migration must not duplicate
      const second = await migrateLegacyLocalStorage(db);
      expect(second.alreadyMigrated).toBe(true);
      expect(await db.orders.count()).toBe(1);
    });
  });

  describe('Required End-to-End Offline-to-Online Recovery Scenario (Section 27)', () => {
    it('completes full offline Dine-In order -> KOT -> Cash payment -> Restart Recovery -> Online Sync -> Retry without duplicates', async () => {
      // 1-2. Load cached menu & tables
      await saveMenuCache(
        'default-outlet',
        [
          { id: 'cat-starters', name: 'Starters' },
          { id: 'cat-mains', name: 'Mains' },
        ],
        [SAMPLE_ITEM_1, SAMPLE_ITEM_2],
        1,
        db,
      );
      await saveTableCache(
        'default-outlet',
        [{ id: 'area-1', name: 'Main Hall' }],
        [{ id: 'tbl-10', areaId: 'area-1', code: 'T10', name: 'Table 10', capacity: 4, status: 'free' }],
        1,
        db,
      );

      const cachedMenu = await loadMenuCache('default-outlet', undefined, db);
      const cachedTables = await loadTableCache('default-outlet', undefined, db);
      expect(cachedMenu.items).toHaveLength(2);
      expect(cachedTables.tables).toHaveLength(1);

      // 3-13. Offline Dine-In order with modifiers, notes, discount, GST, local KOT, local Cash payment
      const lines = makeCartLines();
      const order = await createLocalOrder(
        {
          orderType: 'dine_in',
          tableId: 'tbl-10',
          guestCount: 3,
          items: lines,
          discountType: 'percent',
          discountValue: 10,
        },
        db,
      );
      const kots = await createLocalKotTicket({ orderId: order.id, items: lines }, db);
      const payments = await recordLocalPayments(
        {
          orderId: order.id,
          isOnline: false,
          splits: [{ id: 'pay-e2e-1', method: 'cash', amountPaise: order.totalPaise, verified: true }],
        },
        db,
      );

      expect(kots.length).toBeGreaterThanOrEqual(1);
      expect(payments[0].status).toBe('Confirmed');

      // 14-18. Simulate browser refresh / app restart with a new PosLocalDatabase instance
      db.close();
      const restartedDb = new PosLocalDatabase(dbName);
      const recovery = await runStartupRecovery({ outletId: 'default-outlet', tenantId: 'default-tenant' }, restartedDb);
      expect(recovery.dbReady).toBe(true);
      expect(recovery.menuCache.items).toHaveLength(2);
      expect(recovery.localPayments).toHaveLength(1);
      expect((await getAllLocalOrders(restartedDb)).some((o) => o.id === order.id)).toBe(true);
      expect((await getKotsForOrder(order.id, restartedDb)).length).toBe(kots.length);
      expect((await getPaymentsForOrder(order.id, restartedDb)).length).toBe(1);

      // 19-25. Go online -> sync -> retry without duplicate orders
      const adapter = new SimulatedSyncAdapter();
      const net = new NetworkStatusService(adapter);
      const engine = new SyncEngine(adapter, net, restartedDb);
      const syncResult = await engine.syncNow();
      expect(syncResult.synced).toBeGreaterThanOrEqual(3);
      expect(syncResult.failed).toBe(0);

      const syncedOrder = await restartedDb.orders.get(order.id);
      expect(syncedOrder?.syncStatus).toBe('synced');
      expect(syncedOrder?.serverOrderId).toBeTruthy();
      expect(syncedOrder?.orderStatus).toBe('settled');

      // Re-running syncNow must not create duplicate orders
      const secondSync = await engine.syncNow();
      expect(secondSync.processed).toBe(0);
      expect(await restartedDb.orders.count()).toBe(1);

      restartedDb.close();
      // Re-open db for afterEach cleanup
      db = new PosLocalDatabase(dbName);
    });

    it('waits for an active sync run when waitIfRunning is set and forwards printRequested on KOTs', async () => {
      const adapter = new SimulatedSyncAdapter();
      const net = new NetworkStatusService(adapter);
      const engine = new SyncEngine(adapter, net, db);
      const lines = makeCartLines();
      const order = await createLocalOrder(
        { orderType: 'takeout', items: lines, discountType: 'flat', discountValue: 0 },
        db,
      );

      let releaseOrder!: () => void;
      const orderGate = new Promise<void>((resolve) => { releaseOrder = resolve; });
      const origSyncOrder = adapter.syncOrder.bind(adapter);
      vi.spyOn(adapter, 'syncOrder').mockImplementation(async (a, p, k) => {
        await orderGate;
        return origSyncOrder(a, p, k);
      });
      const kotSpy = vi.spyOn(adapter, 'syncKot').mockResolvedValue({
        ok: true,
        serverId: 'srv-kot-1',
        unprintedStations: ['tandoor'],
      });

      const firstRun = engine.syncNow();
      await Promise.resolve();
      await createLocalKotTicket({ orderId: order.id, items: lines, printRequested: true }, db);

      const waitingRun = engine.syncNow({ waitIfRunning: true });
      releaseOrder();
      await firstRun;
      const waitingRes = await waitingRun;

      expect(kotSpy).toHaveBeenCalled();
      expect(kotSpy.mock.calls[0][1]).toMatchObject({ printRequested: true });
      expect(waitingRes.unprintedStations).toEqual(['tandoor']);
    });
  });
});
