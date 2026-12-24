import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PosLocalDatabase } from '../localDatabase';
import { hydrateOutletFromCloud } from '../cloudHydrationService';
import { enqueueSyncOperation } from '../syncQueueRepository';
import { ensureMultiOutletDefaults } from '../../../modules/multiOutlet/repositories/multiOutletRepository';
import Dexie from 'dexie';
import { SCHEMA_V8 } from '../databaseSchema';

describe('Phase 10 — Cloud Hydration & Incremental Sync', () => {
  let db: PosLocalDatabase;

  beforeEach(async () => {
    db = new PosLocalDatabase(`pos_hydration_test_${crypto.randomUUID()}`);
    await db.isReady();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('hydrates IndexedDB from cloud API, preserves pending local mutations, and tracks incremental cursor', async () => {
    // Seed a pending local transfer that must NOT be overwritten
    await db.moTransfers.put({
      id: 'trf-local-pending',
      transferNumber: 'TRF-LOCAL-1',
      organizationId: 'org-default',
      sourceOutletId: 'out-1',
      destinationOutletId: 'out-2',
      status: 'draft',
      lines: [],
      requestedBy: 'user-1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await enqueueSyncOperation(
      {
        entityType: 'transfer',
        entityId: 'trf-local-pending',
        action: 'create',
        payload: {},
        idempotencyKey: 'idem-trf-local-pending',
      },
      db,
    );

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const isIncremental = url.includes('since=');
      return new Response(
        JSON.stringify({
          serverTimestamp: isIncremental ? '2026-12-01T11:00:00.000Z' : '2026-12-01T10:00:00.000Z',
          incremental: isIncremental,
          scope: { tenantId: 't1', outletId: 'out-1' },
          categories: [{ id: 'c1', name: 'Mains', sortOrder: 1 }],
          menuItems: [
            {
              id: 'm1',
              categoryId: 'c1',
              name: 'Paneer Tikka',
              dietaryType: 'veg',
              basePricePaise: 28000,
              gstRate: 5,
              gstMode: 'exclusive',
              kitchenStation: 'TANDOOR',
              isAvailable: true,
            },
          ],
          transfers: [
            {
              id: 'trf-local-pending',
              transferNumber: 'TRF-SERVER-OLD',
              sourceOutletId: 'out-1',
              destinationOutletId: 'out-2',
              status: 'reconciled',
              lines: [],
              requestedBy: 'other',
            },
            {
              id: 'trf-cloud-2',
              transferNumber: 'TRF-CLOUD-2',
              sourceOutletId: 'out-1',
              destinationOutletId: 'out-2',
              status: 'approved',
              lines: [],
              requestedBy: 'mgr-1',
            },
          ],
          qrCodes: [
            {
              id: 'qr-1',
              qrToken: 'qr_cloud_1',
              outletId: 'out-1',
              outletSlug: 'main',
              qrType: 'table_ordering',
              label: 'Table 1',
              tableCode: 'T1',
              status: 'active',
              scanCount: 4,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    // 1. Initial full hydration
    const res1 = await hydrateOutletFromCloud('out-1', { db });
    expect(res1.ok).toBe(true);
    expect(res1.incremental).toBe(false);
    expect(res1.counts?.menuItems).toBe(1);
    expect(res1.counts?.qrCodes).toBe(1);

    // Local pending transfer was NOT overwritten!
    const localTrf = await db.moTransfers.get('trf-local-pending');
    expect(localTrf?.status).toBe('draft');
    expect(localTrf?.transferNumber).toBe('TRF-LOCAL-1');

    // Cloud-only transfer WAS hydrated
    const cloudTrf = await db.moTransfers.get('trf-cloud-2');
    expect(cloudTrf?.status).toBe('approved');

    // 2. Second hydration uses incremental cursor (`since=2026-12-01T10:00:00.000Z`)
    const res2 = await hydrateOutletFromCloud('out-1', { db });
    expect(res2.ok).toBe(true);
    expect(res2.incremental).toBe(true);
    expect(String(fetchMock.mock.calls[1][0])).toContain('since=2026-12-01T10%3A00%3A00.000Z');
  });

  it('preserves the local default outlet when a server outlet has the same code', async () => {
    await ensureMultiOutletDefaults(db);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      serverTimestamp: '2026-12-04T10:00:00.000Z',
      incremental: false,
      scope: { tenantId: 'tenant-1', outletId: 'server-outlet-1' },
      outlets: [{ id: 'server-outlet-1', code: 'MAIN-01', name: 'Restaurant Main' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await hydrateOutletFromCloud('server-outlet-1', { db });
    expect(result.ok).toBe(true);
    expect((await db.moOutlets.get('server-outlet-1'))?.outletCode).toBe('MAIN-01');
    expect((await db.moOutlets.get('outlet-default'))?.outletCode).toBe('MAIN-01');
  });

  it('upgrades an existing v8 cache without deleting its outlet', async () => {
    const name = `pos_outlet_upgrade_${crypto.randomUUID()}`;
    const oldDb = new Dexie(name);
    oldDb.version(8).stores(SCHEMA_V8);
    await oldDb.open();
    await oldDb.table('moOutlets').put({ id: 'outlet-default', outletCode: 'MAIN-01', name: 'Local outlet' });
    oldDb.close();
    const upgraded = new PosLocalDatabase(name);
    try {
      await upgraded.isReady();
      await upgraded.moOutlets.put({ id: 'server-outlet', outletCode: 'MAIN-01', name: 'Server outlet' } as any);
      expect(await upgraded.moOutlets.where('outletCode').equals('MAIN-01').count()).toBe(2);
      expect((await upgraded.moOutlets.get('outlet-default'))?.name).toBe('Local outlet');
    } finally {
      await upgraded.delete();
    }
  });
});
