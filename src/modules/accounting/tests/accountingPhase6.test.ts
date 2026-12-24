import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PosLocalDatabase } from '../../../services/offline/localDatabase';
import { deleteAccountSafe, ensureAccountingDefaults } from '../repositories/accountingRepository';
import {
  addCashMovement,
  closeCashDrawerSession,
  importBankStatementCsv,
  openCashDrawerSession,
  recordPayablePayment,
  recordReceivablePayment,
} from '../services/cashAndReconService';
import {
  exportGstReportCsv,
  getBalanceSheet,
  getGstSummaryReport,
  getProfitAndLoss,
  getTrialBalance,
} from '../services/gstAndReportsService';
import { postJournalEntry, reverseJournalEntry } from '../services/journalService';
import {
  createAndPostExpense,
  migrateHistoricalOrdersToAccounting,
  postPosSaleJournal,
  postWalletDepositJournal,
  reversePosSaleJournal,
} from '../services/posAccountingService';

let db: PosLocalDatabase;

beforeEach(async () => {
  db = new PosLocalDatabase(`test_acc_${crypto.randomUUID()}`);
  await db.open();
  await ensureAccountingDefaults(db);
});

afterEach(async () => {
  await db.delete();
});

describe('Phase 6 — Accounting, GST, Cash Drawer & Financial Reports', () => {
  it('enforces balanced double-entry, idempotency, locked period, and safe account deletion', async () => {
    // Reject unbalanced entry
    await expect(
      postJournalEntry(
        {
          idempotencyKey: 'bad-1',
          sourceType: 'manual_journal',
          sourceId: 'm-1',
          description: 'Unbalanced',
          lines: [
            { accountId: 'acc-1001', debitPaise: 10000, creditPaise: 0 },
            { accountId: 'acc-3001', debitPaise: 0, creditPaise: 9000 },
          ],
        },
        db,
      ),
    ).rejects.toThrow('Unbalanced journal entry');

    // Valid balanced entry + idempotency
    const je1 = await postJournalEntry(
      {
        idempotencyKey: 'cap-1',
        sourceType: 'opening_balance',
        sourceId: 'cap-1',
        description: 'Owner capital injection',
        lines: [
          { accountId: 'acc-1001', debitPaise: 100000, creditPaise: 0 },
          { accountId: 'acc-3001', debitPaise: 0, creditPaise: 100000 },
        ],
      },
      db,
    );
    const jeDup = await postJournalEntry(
      {
        idempotencyKey: 'cap-1',
        sourceType: 'opening_balance',
        sourceId: 'cap-1',
        description: 'Duplicate',
        lines: [
          { accountId: 'acc-1001', debitPaise: 100000, creditPaise: 0 },
          { accountId: 'acc-3001', debitPaise: 0, creditPaise: 100000 },
        ],
      },
      db,
    );
    expect(je1.id).toBe(jeDup.id);

    // System account deletion blocked
    await expect(deleteAccountSafe('acc-1001', db)).rejects.toThrow('System accounts');

    // Lock period -> further posting blocked
    const period = await db.accPeriods.toCollection().first();
    await db.accPeriods.update(period!.id, { status: 'locked' });
    await expect(
      postJournalEntry(
        {
          idempotencyKey: 'locked-1',
          sourceType: 'manual_journal',
          sourceId: 'm-2',
          description: 'Blocked',
          lines: [
            { accountId: 'acc-1001', debitPaise: 1000, creditPaise: 0 },
            { accountId: 'acc-3001', debitPaise: 0, creditPaise: 1000 },
          ],
        },
        db,
      ),
    ).rejects.toThrow('locked');
  });

  it('posts split POS sale, excludes GST from revenue, reverses on refund, and reconciles statements', async () => {
    // Sale: Subtotal ₹1000, Discount ₹100, Net ₹900, GST 5% = ₹45 (CGST 22.50 + SGST 22.50), Grand Total = ₹945 (94500 paise)
    // Paid: Cash ₹500 + UPI ₹445
    await postPosSaleJournal(
      {
        orderId: 'ord-pos-1',
        orderNumber: 'ORD-101',
        breakdown: {
          subtotalPaise: 100000,
          itemDiscountPaise: 0,
          orderDiscountPaise: 10000,
          totalDiscountPaise: 10000,
          taxablePaise: 90000,
          gstPaise: 4500,
          cgstPaise: 2250,
          sgstPaise: 2250,
          igstPaise: 0,
          serviceChargePaise: 0,
          deliveryChargePaise: 0,
          roundOffPaise: 0,
          grandTotalPaise: 94500,
        },
        splits: [
          { id: 's1', method: 'cash', amountPaise: 50000, verified: true },
          { id: 's2', method: 'upi', amountPaise: 44500, verified: true },
        ],
      },
      db,
    );

    // Wallet deposit is a liability, NOT income
    await postWalletDepositJournal(
      { txId: 'w-1', customerId: 'c-1', amountPaise: 20000, method: 'upi' },
      db,
    );

    // Expense: ₹300 + ₹15 Input GST
    await createAndPostExpense(
      {
        category: 'Utilities',
        expenseAccountId: 'acc-5101',
        amountPaise: 30000,
        gstPaise: 1500,
        paymentMethod: 'cash',
        outletId: 'out-1',
        description: 'Gas cylinder',
        autoPost: true,
      },
      db,
    );

    const pnl = await getProfitAndLoss(db);
    // Gross Sales = ₹1000, Discount = ₹100, Net Sales = ₹900 (GST ₹45 excluded!)
    expect(pnl.grossSalesPaise).toBe(100000);
    expect(pnl.discountsPaise).toBe(10000);
    expect(pnl.netSalesPaise).toBe(90000);
    expect(pnl.operatingExpensesPaise).toBe(30000);
    expect(pnl.netProfitPaise).toBe(60000);

    const tb = await getTrialBalance(db);
    expect(tb.isBalanced).toBe(true);

    const bs = await getBalanceSheet(db);
    expect(bs.isBalanced).toBe(true);

    // Refund reversal brings P&L sales back to 0
    await reversePosSaleJournal('ord-pos-1', 'Customer refund', 'manager', db);
    const pnlAfter = await getProfitAndLoss(db);
    expect(pnlAfter.netSalesPaise).toBe(0);
  });

  it('reverses manual journal entry cleanly', async () => {
    const je = await postJournalEntry(
      {
        idempotencyKey: 'man-rev-1',
        sourceType: 'manual_journal',
        sourceId: 'm-1',
        description: 'Test',
        lines: [
          { accountId: 'acc-5999', debitPaise: 5000, creditPaise: 0 },
          { accountId: 'acc-1002', debitPaise: 0, creditPaise: 5000 },
        ],
      },
      db,
    );
    const rev = await reverseJournalEntry(je.id, 'Correction', 'owner', db);
    expect(rev.totalDebitPaise).toBe(5000);
    const orig = await db.accJournals.get(je.id);
    expect(orig?.status).toBe('reversed');
  });

  it('manages cash drawer session, enforces variance reason, and imports bank CSV', async () => {
    const s = await openCashDrawerSession(
      { outletId: 'out-1', cashierName: 'Rohan', openingPaise: 100000 },
      db,
    );
    await addCashMovement(s.id, { type: 'sale', amountPaise: 50000, reason: 'Cash sale' }, db);
    const updated = await addCashMovement(
      s.id,
      { type: 'expense', amountPaise: 10000, reason: 'Ice purchase' },
      db,
    );
    expect(updated.expectedPaise).toBe(140000);

    // Variance without reason rejected
    await expect(closeCashDrawerSession(s.id, 139000, '', db)).rejects.toThrow(
      'Variance reason is required',
    );
    const closed = await closeCashDrawerSession(s.id, 139000, 'Short ₹10', db);
    expect(closed.variancePaise).toBe(-1000);

    const bank = await importBankStatementCsv(
      'date,reference,description,amount\n2026-11-30,UTR123,UPI Settlement,445.00',
      db,
    );
    expect(bank).toHaveLength(1);
    expect(bank[0].amountPaise).toBe(44500);
  });

  it('prevents receivable/payable overpayment, generates GST CSV, and migrates historical orders', async () => {
    await db.accReceivables.put({
      id: 'inv-1',
      invoiceNumber: 'INV-1',
      customerId: 'c-1',
      customerName: 'Corp Guest',
      totalPaise: 50000,
      paidPaise: 0,
      dueDate: '2026-12-15',
      status: 'open',
      createdAt: new Date().toISOString(),
    });
    await expect(recordReceivablePayment('inv-1', 60000, db)).rejects.toThrow('exceeds');
    const paidInv = await recordReceivablePayment('inv-1', 50000, db);
    expect(paidInv.status).toBe('paid');

    await db.accPayables.put({
      id: 'bill-1',
      billNumber: 'SUP-1',
      supplierId: 'sup-1',
      supplierName: 'Dairy Farm',
      totalPaise: 40000,
      paidPaise: 0,
      dueDate: '2026-12-10',
      status: 'open',
      createdAt: new Date().toISOString(),
    });
    const partPay = await recordPayablePayment('bill-1', 20000, db);
    expect(partPay.status).toBe('partial');

    const nowIso = new Date().toISOString();
    await db.orders.put({
      id: 'hist-1',
      localOrderId: 'hist-1',
      serverOrderId: null,
      tenantId: 't-1',
      outletId: 'out-1',
      deviceId: 'dev-1',
      orderNumber: 'ORD-H1',
      serverOrderNumber: null,
      orderType: 'dine_in',
      tableId: null,
      waiterId: null,
      customerId: null,
      items: [],
      subtotalPaise: 20000,
      discountPaise: 0,
      taxPaise: 1000,
      serviceChargePaise: 0,
      deliveryChargePaise: 0,
      roundOffPaise: 0,
      totalPaise: 21000,
      paidPaise: 21000,
      paymentStatus: 'paid',
      orderStatus: 'settled',
      syncStatus: 'synced',
      reprintCount: 0,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      syncedAt: nowIso,
    });

    const mig1 = await migrateHistoricalOrdersToAccounting(db);
    expect(mig1.migratedCount).toBe(1);
    const mig2 = await migrateHistoricalOrdersToAccounting(db);
    expect(mig2.skippedCount).toBe(1);

    const gstRep = await getGstSummaryReport(undefined, db);
    expect(gstRep.totalGstCollectedPaise).toBe(1000);
    expect(exportGstReportCsv(gstRep)).toContain('Total GST Collected,1000,10.00');
  });
});
