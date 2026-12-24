import "fake-indexeddb/auto";
import { mergeLedger } from "../services/outletLedger";
import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PosLocalDatabase } from '../../../services/offline/localDatabase';
import { SCHEMA_V7 } from '../../../services/offline/databaseSchema';
import { hydrateOutletFromCloud } from '../../../services/offline/cloudHydrationService';
import { NetworkStatusService } from '../../../services/offline/networkStatus';
import { SyncEngine } from '../../../services/offline/syncEngine';
import type { SyncAdapter } from '../../../services/offline/syncTypes';
import { ensureAccountingDefaults } from '../repositories/accountingRepository';
import { postJournalEntry, reverseJournalEntry } from '../services/journalService';
import { createAndPostExpense, postPosSaleJournal } from '../services/posAccountingService';
import { getBalanceSheet, getProfitAndLoss, getTrialBalance } from '../services/gstAndReportsService';

const dbs: PosLocalDatabase[] = [];

function createTestDb(): PosLocalDatabase {
  const db = new PosLocalDatabase(`rasoios_acc_fix_${crypto.randomUUID()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (dbs.length > 0) {
    const db = dbs.pop()!;
    await db.delete();
  }
});

describe('Accounting entry saving, posting, hydration & migration fixes', () => {
  it('survives cloud hydration with backend UUID accounts and still posts manual JEs, expenses & POS sales', async () => {
    const db = createTestDb();
    await db.isReady();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          outletId: '00000000-0000-4000-8000-000000000001',
          serverTimestamp: new Date().toISOString(),
          incremental: false,
          accounts: [
            { id: '11111111-1111-4111-8111-111111111002', code: '1002', name: 'Cash Drawer', category: 'asset' },
            { id: '11111111-1111-4111-8111-111111114001', code: '4001', name: 'Food & Beverage Sales', category: 'revenue' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const hyd = await hydrateOutletFromCloud('00000000-0000-4000-8000-000000000001', { db });
    expect(hyd.ok).toBe(true);

    await ensureAccountingDefaults(db);

    const je = await postJournalEntry(
      {
        idempotencyKey: 'manual-fix-1',
        sourceType: 'manual_journal',
        sourceId: 'manual-fix-1',
        description: 'Petty cash adjustment',
        lines: [
          { accountId: 'acc-5999', debitPaise: 25000, creditPaise: 0 },
          { accountId: 'acc-1002', debitPaise: 0, creditPaise: 25000 },
        ],
      },
      db,
    );
    expect(je.totalDebitPaise).toBe(25000);
    expect(je.totalCreditPaise).toBe(25000);

    const exp = await createAndPostExpense(
      {
        category: 'Utilities',
        expenseAccountId: 'acc-5101',
        amountPaise: 50000,
        gstPaise: 9000,
        paymentMethod: 'cash',
        outletId: '00000000-0000-4000-8000-000000000001',
        description: 'Electricity bill',
        autoPost: true,
      },
      db,
    );
    expect(exp.status).toBe('paid');
    expect(exp.journalEntryId).toBeTruthy();
    const queued = (await db.syncQueue.toArray()).find(row => row.entityId === exp.journalEntryId);
    expect(queued?.payload).toMatchObject({
      outletId: exp.outletId,
      expense: { id: exp.id, gstPaise: 9000, amountPaise: 59000, paymentMethod: 'cash' },
    });
    const cloud = { ...je, id: 'remote' };
    expect(mergeLedger([je], [cloud], exp.outletId)).toEqual([je]);
    expect(mergeLedger([{ ...je, outletId: 'other' }], [cloud], exp.outletId))
      .toMatchObject([{ id: 'remote', remoteOnly: true }]);

    const [tb, pnl, bs, journals, expenses] = await Promise.all([
      getTrialBalance(db),
      getProfitAndLoss(db),
      getBalanceSheet(db),
      db.accJournals.orderBy('createdAt').reverse().toArray(),
      db.accExpenses.orderBy('createdAt').reverse().toArray(),
    ]);

    expect(tb.isBalanced).toBe(true);
    expect(tb.totalDebitsPaise).toBe(84000);
    expect(pnl.operatingExpensesPaise).toBe(75000);
    expect(bs.isBalanced).toBe(true);
    expect(journals).toHaveLength(2);
    expect(expenses).toHaveLength(1);
  });

  it('prevents duplicate submissions, rejects invalid/unbalanced entries, and supports reversal', async () => {
    const db = createTestDb();

    await expect(
      postJournalEntry(
        {
          idempotencyKey: 'bad-zero',
          sourceType: 'manual_journal',
          sourceId: 'bad-zero',
          description: 'Zero amount',
          lines: [
            { accountId: 'acc-5999', debitPaise: 0, creditPaise: 0 },
            { accountId: 'acc-1002', debitPaise: 0, creditPaise: 0 },
          ],
        },
        db,
      ),
    ).rejects.toThrow();

    await expect(
      createAndPostExpense(
        {
          category: 'Utilities',
          expenseAccountId: 'acc-5101',
          amountPaise: 0,
          paymentMethod: 'cash',
          outletId: 'default',
          description: 'Invalid zero',
          autoPost: true,
        },
        db,
      ),
    ).rejects.toThrow(/greater than zero/i);

    const first = await postJournalEntry(
      {
        idempotencyKey: 'dup-key-1',
        sourceType: 'manual_journal',
        sourceId: 'dup-key-1',
        description: 'Single post',
        lines: [
          { accountId: 'acc-5999', debitPaise: 10000, creditPaise: 0 },
          { accountId: 'acc-1002', debitPaise: 0, creditPaise: 10000 },
        ],
      },
      db,
    );
    const second = await postJournalEntry(
      {
        idempotencyKey: 'dup-key-1',
        sourceType: 'manual_journal',
        sourceId: 'dup-key-1',
        description: 'Single post',
        lines: [
          { accountId: 'acc-5999', debitPaise: 10000, creditPaise: 0 },
          { accountId: 'acc-1002', debitPaise: 0, creditPaise: 10000 },
        ],
      },
      db,
    );
    expect(second.id).toBe(first.id);
    expect(await db.accJournals.count()).toBe(1);

    await reverseJournalEntry(first.id, 'Correction', 'tester', db);
    const tb = await getTrialBalance(db);
    expect(tb.isBalanced).toBe(true);
    expect(await db.accJournals.count()).toBe(2);
  });

  it('queues offline accounting entries and syncs them once without duplication', async () => {
    const db = createTestDb();
    await postPosSaleJournal(
      {
        orderId: 'ord-offline-1',
        orderNumber: 'ORD-OFF-1',
        breakdown: {
          subtotalPaise: 10000,
          itemDiscountPaise: 0,
          orderDiscountPaise: 0,
          totalDiscountPaise: 0,
          taxablePaise: 10000,
          gstPaise: 500,
          cgstPaise: 250,
          sgstPaise: 250,
          igstPaise: 0,
          serviceChargePaise: 0,
          deliveryChargePaise: 0,
          roundOffPaise: 0,
          grandTotalPaise: 10500,
        },
        splits: [{ id: 'sp-1', method: 'cash', amountPaise: 10500, verified: true }],
      },
      db,
    );

    const syncedKeys: string[] = [];
    const adapter: SyncAdapter & { syncAccounting: (p: Record<string, unknown>, k: string) => Promise<{ ok: boolean; serverId?: string }> } = {
      mode: 'http',
      checkHealth: async () => ({ ok: true, latencyMs: 5 }),
      syncOrder: async () => ({ ok: true }),
      syncPayment: async () => ({ ok: true }),
      syncKot: async () => ({ ok: true }),
      syncTable: async () => ({ ok: true }),
      registerDevice: async () => ({ ok: true }),
      fetchMenu: async () => ({ categories: [], items: [], version: 1 }),
      fetchTables: async () => ({ areas: [], tables: [], version: 1 }),
      syncAccounting: async (_payload, key) => {
        syncedKeys.push(key);
        return { ok: true, serverId: 'srv-je-1' };
      },
    };

    const net = new NetworkStatusService(adapter);
    const engine = new SyncEngine(adapter, net, db);
    await engine.syncNow();
    await engine.syncNow();

    expect(syncedKeys).toEqual(['pos-sale-ord-offline-1']);
  });

  it('preserves existing v7 Dexie accounting data across SCHEMA_V8 migration and supports createdAt ordering', async () => {
    const dbName = `rasoios_v7_upgrade_${crypto.randomUUID()}`;
    const v7 = new Dexie(dbName);
    v7.version(7).stores(SCHEMA_V7);
    await v7.open();
    await v7.table('accJournals').put({
      id: 'je-v7-1',
      entryNumber: 'JE-000001',
      idempotencyKey: 'v7-key-1',
      postingDate: '2026-12-02',
      periodId: 'fy-2026',
      sourceType: 'manual_journal',
      sourceId: 'v7-1',
      description: 'Pre-migration entry',
      status: 'posted',
      lines: [],
      totalDebitPaise: 1000,
      totalCreditPaise: 1000,
      createdBy: 'owner',
      createdAt: '2026-12-02T10:00:00.000Z',
    });
    v7.close();

    const upgraded = new PosLocalDatabase(dbName);
    dbs.push(upgraded);
    const list = await upgraded.accJournals.orderBy('createdAt').reverse().toArray();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('je-v7-1');
  });
});
