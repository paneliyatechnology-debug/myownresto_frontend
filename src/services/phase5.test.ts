import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { PosLocalDatabase } from './offline/localDatabase';
import { splitEvenlyPaise, validateSplitPayments } from './billing';
import {
  adjustReceivableForRefund,
  createCreditReceivableForOrder,
  recordReceivablePayment,
  voidReceivableForOrder,
} from '../modules/accounting/services/cashAndReconService';
import { reconcileAccountsReceivable } from '../modules/accounting/services/gstAndReportsService';
import { postPosSaleJournal } from '../modules/accounting/services/posAccountingService';
import { getInventoryDashboardSummary } from '../modules/inventory/services/inventoryReportService';
import { createIngredient } from '../modules/inventory/services/ingredientService';
import { ensureInventoryDefaults } from '../modules/inventory/repositories/inventoryRepository';

describe('Phase 5 — Credit/Khata, Split Reconciliation & Outlet Inventory', () => {
  let db: PosLocalDatabase;

  beforeEach(async () => {
    db = new PosLocalDatabase(`phase5_test_${crypto.randomUUID()}`);
    await db.open();
  });

  it('5A: requires customer for credit split, creates receivable, collects partial/full, blocks over-collection, and voids', async () => {
    const noCust = validateSplitPayments(
      50000,
      [{ id: '1', method: 'credit', amountPaise: 50000, verified: true }],
      { hasCustomer: false },
    );
    expect(noCust.valid).toBe(false);
    expect(noCust.error).toMatch(/customer/i);

    const withCust = validateSplitPayments(
      50000,
      [{ id: '1', method: 'credit', amountPaise: 50000, verified: true }],
      { hasCustomer: true },
    );
    expect(withCust.valid).toBe(true);

    const inv = await createCreditReceivableForOrder(
      {
        orderId: 'ord-khata-1',
        orderNumber: 'ORD-KH-1',
        customerId: 'cust-1',
        customerName: 'Aarav',
        amountPaise: 50000,
        outletId: 'outlet-a',
      },
      db,
    );
    await postPosSaleJournal(
      {
        orderId: 'ord-khata-1',
        orderNumber: 'ORD-KH-1',
        breakdown: {
          subtotalPaise: 50000,
          itemDiscountPaise: 0,
          orderDiscountPaise: 0,
          totalDiscountPaise: 0,
          taxablePaise: 50000,
          gstPaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          serviceChargePaise: 0,
          deliveryChargePaise: 0,
          roundOffPaise: 0,
          grandTotalPaise: 50000,
        },
        splits: [{ id: 's1', method: 'credit', amountPaise: 50000, verified: true }],
      },
      db,
    );
    expect(inv.status).toBe('open');

    // Partial collection
    const p1 = await recordReceivablePayment(
      inv.id,
      20000,
      db,
      { method: 'upi', idempotencyKey: 'col-1', outletId: 'outlet-a' },
    );
    expect(p1.status).toBe('partial');
    expect(p1.paidPaise).toBe(20000);

    // Duplicate idempotencyKey does not double-collect
    const dup = await recordReceivablePayment(
      inv.id,
      20000,
      db,
      { method: 'upi', idempotencyKey: 'col-1', outletId: 'outlet-a' },
    );
    expect(dup.paidPaise).toBe(20000);

    // Over-collection rejected
    await expect(recordReceivablePayment(inv.id, 40000, db)).rejects.toThrow(/exceeds/i);

    // Full remaining collection
    const p2 = await recordReceivablePayment(
      inv.id,
      30000,
      db,
      { method: 'cash', idempotencyKey: 'col-2', outletId: 'outlet-a' },
    );
    expect(p2.status).toBe('paid');

    // Void receivable after partial collection reverses customer_receipt journal
    const inv2 = await createCreditReceivableForOrder(
      {
        orderId: 'ord-khata-2',
        orderNumber: 'ORD-KH-2',
        customerId: 'cust-1',
        customerName: 'Aarav',
        amountPaise: 15000,
        outletId: 'outlet-a',
      },
      db,
    );
    const saleJ2 = await postPosSaleJournal(
      {
        orderId: 'ord-khata-2',
        orderNumber: 'ORD-KH-2',
        breakdown: {
          subtotalPaise: 15000,
          itemDiscountPaise: 0,
          orderDiscountPaise: 0,
          totalDiscountPaise: 0,
          taxablePaise: 15000,
          gstPaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          serviceChargePaise: 0,
          deliveryChargePaise: 0,
          roundOffPaise: 0,
          grandTotalPaise: 15000,
        },
        splits: [{ id: 's1', method: 'credit', amountPaise: 15000, verified: true }],
      },
      db,
    );
    await recordReceivablePayment(
      inv2.id,
      5000,
      db,
      { method: 'cash', idempotencyKey: 'col-void-1', outletId: 'outlet-a' },
    );
    await voidReceivableForOrder('ord-khata-2', 'Order voided', db);
    if (saleJ2) {
      const { reversePosSaleJournal } = await import('../modules/accounting/services/posAccountingService');
      await reversePosSaleJournal('ord-khata-2', 'Order voided', 'system', db);
    }
    const voided = await db.accReceivables.get(inv2.id);
    expect(voided?.status).toBe('void');
    const journalsForInv2 = (await db.accJournals.toArray()).filter((j) => j.sourceId === inv2.id);
    expect(journalsForInv2.some((j) => j.status === 'reversed')).toBe(true);

    // Partial refund on credit sale + AR reconciliation
    const inv3 = await createCreditReceivableForOrder(
      {
        orderId: 'ord-khata-3',
        orderNumber: 'ORD-KH-3',
        customerId: 'cust-1',
        customerName: 'Aarav',
        amountPaise: 20000,
        outletId: 'outlet-a',
      },
      db,
    );
    await postPosSaleJournal(
      {
        orderId: 'ord-khata-3',
        orderNumber: 'ORD-KH-3',
        breakdown: {
          subtotalPaise: 20000,
          itemDiscountPaise: 0,
          orderDiscountPaise: 0,
          totalDiscountPaise: 0,
          taxablePaise: 20000,
          gstPaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          serviceChargePaise: 0,
          deliveryChargePaise: 0,
          roundOffPaise: 0,
          grandTotalPaise: 20000,
        },
        splits: [{ id: 's1', method: 'credit', amountPaise: 20000, verified: true }],
      },
      db,
    );
    await adjustReceivableForRefund('ord-khata-3', 5000, 'Partial item return', db);
    const updatedInv3 = await db.accReceivables.get(inv3.id);
    expect(updatedInv3?.totalPaise).toBe(15000);
    const recon = await reconcileAccountsReceivable(db);
    expect(recon.glBalancePaise).toBe(15000);
    expect(recon.subledgerDuePaise).toBe(15000);
    expect(recon.reconciled).toBe(true);
  });

  it('5B: splitEvenlyPaise reconciles exact total with remainder paise', () => {
    const shares = splitEvenlyPaise(10001, 3);
    expect(shares).toEqual([3334, 3334, 3333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10001);
  });

  it('5E: scopes inventory summary by outlet and computes reorder suggestions', async () => {
    await ensureInventoryDefaults(db);
    await createIngredient(
      {
        outletId: 'outlet-a',
        name: 'Paneer',
        sku: 'PAN-A',
        categoryId: 'icat-dairy',
        baseUnitId: 'unit-kg',
        openingStock: 2,
        minimumStock: 3,
        reorderLevel: 5,
        maximumStock: 12,
        costPerBaseUnitPaise: 40000,
      },
      db,
    );
    await createIngredient(
      {
        outletId: 'outlet-b',
        name: 'Butter',
        sku: 'BUT-B',
        categoryId: 'icat-dairy',
        baseUnitId: 'unit-kg',
        openingStock: 0,
        minimumStock: 2,
        reorderLevel: 4,
        maximumStock: 10,
        costPerBaseUnitPaise: 50000,
      },
      db,
    );

    const sumA = await getInventoryDashboardSummary('outlet-a', db);
    expect(sumA.totalIngredients).toBe(1);
    expect(sumA.lowStockCount).toBe(1);
    expect(sumA.outOfStockCount).toBe(0);
    expect(sumA.reorderSuggestions).toHaveLength(1);
    expect(sumA.reorderSuggestions[0].suggestedQty).toBe(10);
  });
});
