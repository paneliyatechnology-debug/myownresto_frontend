import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { PaymentMethod, PaymentSplitEntry } from '../../../types/pos';
import type { BillingBreakdown } from '../../../services/billing';
import type { ExpenseRecord, JournalEntry } from '../types/accounting';
import { postJournalEntry, reverseJournalEntry } from './journalService';

const PAYMENT_ACCOUNT_MAP: Record<PaymentMethod | 'bank', string> = {
  cash: 'acc-1002', // Cash Drawer
  upi: 'acc-1020', // UPI Clearing
  card: 'acc-1021', // Card Clearing
  wallet: 'acc-2100', // Customer Wallet Liability
  credit: 'acc-1100', // Accounts Receivable (Khata)
  bank: 'acc-1010', // Bank Account
};

/**
 * Posts balanced double-entry journal for a settled POS sale.
 * GST is credited to Output GST liability accounts (never counted as revenue).
 */
export async function postPosSaleJournal(
  input: {
    orderId: string;
    orderNumber: string;
    breakdown: BillingBreakdown;
    splits: PaymentSplitEntry[];
    createdBy?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<JournalEntry> {
  const { breakdown, splits } = input;
  const lines: Array<{ accountId: string; debitPaise: number; creditPaise: number; memo?: string }> = [];

  for (const s of splits) {
    lines.push({
      accountId: PAYMENT_ACCOUNT_MAP[s.method],
      debitPaise: s.amountPaise,
      creditPaise: 0,
      memo: `${s.method.toUpperCase()} settlement`,
    });
  }

  if (breakdown.totalDiscountPaise > 0) {
    lines.push({
      accountId: 'acc-4090', // Sales Discounts (Contra)
      debitPaise: breakdown.totalDiscountPaise,
      creditPaise: 0,
      memo: 'Order/item discounts',
    });
  }

  // Gross revenue net of GST = grandTotal + totalDiscount - gst - serviceCharge - deliveryCharge
  const foodRevenuePaise = Math.max(
    0,
    breakdown.grandTotalPaise +
      breakdown.totalDiscountPaise -
      breakdown.gstPaise -
      breakdown.serviceChargePaise -
      breakdown.deliveryChargePaise,
  );

  if (foodRevenuePaise > 0) {
    lines.push({
      accountId: 'acc-4001', // Food & Beverage Sales
      debitPaise: 0,
      creditPaise: foodRevenuePaise,
      memo: 'Net F&B revenue',
    });
  }

  if (breakdown.cgstPaise > 0) {
    lines.push({ accountId: 'acc-2201', debitPaise: 0, creditPaise: breakdown.cgstPaise, memo: 'Output CGST' });
  }
  if (breakdown.sgstPaise > 0) {
    lines.push({ accountId: 'acc-2202', debitPaise: 0, creditPaise: breakdown.sgstPaise, memo: 'Output SGST' });
  }
  if (breakdown.igstPaise > 0) {
    lines.push({ accountId: 'acc-2203', debitPaise: 0, creditPaise: breakdown.igstPaise, memo: 'Output IGST' });
  }
  if (breakdown.serviceChargePaise > 0) {
    lines.push({ accountId: 'acc-4004', debitPaise: 0, creditPaise: breakdown.serviceChargePaise, memo: 'Service charge' });
  }
  if (breakdown.deliveryChargePaise > 0) {
    lines.push({ accountId: 'acc-4003', debitPaise: 0, creditPaise: breakdown.deliveryChargePaise, memo: 'Delivery revenue' });
  }

  // Handle minor integer rounding variance if any (e.g. 1-50 paise round-off)
  const totalDr = lines.reduce((s, l) => s + l.debitPaise, 0);
  const totalCr = lines.reduce((s, l) => s + l.creditPaise, 0);
  if (totalDr !== totalCr) {
    const diff = totalDr - totalCr;
    if (diff > 0) {
      lines.push({ accountId: 'acc-4001', debitPaise: 0, creditPaise: diff, memo: 'Round-off adjustment' });
    } else {
      lines.push({ accountId: 'acc-4090', debitPaise: Math.abs(diff), creditPaise: 0, memo: 'Round-off adjustment' });
    }
  }

  return postJournalEntry(
    {
      idempotencyKey: `pos-sale-${input.orderId}`,
      sourceType: 'pos_sale',
      sourceId: input.orderId,
      description: `POS Sale ${input.orderNumber}`,
      createdBy: input.createdBy,
      lines,
    },
    db,
  );
}

export async function reversePosSaleJournal(
  orderId: string,
  reason: string,
  createdBy = 'system',
  db: PosLocalDatabase = localDb,
): Promise<JournalEntry | null> {
  const original = await db.accJournals.where('sourceId').equals(orderId).first();
  if (!original || original.status === 'reversed') return null;
  return reverseJournalEntry(original.id, reason, createdBy, db);
}

export async function postWalletDepositJournal(
  input: {
    txId: string;
    customerId: string;
    amountPaise: number;
    method: PaymentMethod;
  },
  db: PosLocalDatabase = localDb,
): Promise<JournalEntry> {
  return postJournalEntry(
    {
      idempotencyKey: `wallet-dep-${input.txId}`,
      sourceType: 'wallet_deposit',
      sourceId: input.txId,
      description: `Wallet deposit (${input.customerId.slice(0, 8)})`,
      lines: [
        { accountId: PAYMENT_ACCOUNT_MAP[input.method], debitPaise: input.amountPaise, creditPaise: 0 },
        { accountId: 'acc-2100', debitPaise: 0, creditPaise: input.amountPaise, memo: 'Customer Wallet Liability' },
      ],
    },
    db,
  );
}

export async function createAndPostExpense(
  input: {
    category: string;
    expenseAccountId: string;
    amountPaise: number;
    gstPaise?: number;
    paymentMethod: PaymentMethod | 'bank';
    outletId: string;
    description: string;
    expenseDate?: string;
    supplierId?: string;
    receiptRef?: string;
    createdBy?: string;
    autoPost?: boolean;
  },
  db: PosLocalDatabase = localDb,
): Promise<ExpenseRecord> {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Expense amount must be greater than zero');
  }
  const gstPaise = input.gstPaise ?? 0;
  if (!Number.isInteger(gstPaise) || gstPaise < 0) {
    throw new Error('Input GST must be zero or positive');
  }
  if (!input.description?.trim()) {
    throw new Error('Expense description is required');
  }

  const now = new Date().toISOString();
  const expenseDate = input.expenseDate || now.slice(0, 10);

  const expense: ExpenseRecord = {
    id: crypto.randomUUID(),
    expenseNumber: `EXP-${Date.now().toString().slice(-6)}`,
    category: input.category,
    expenseAccountId: input.expenseAccountId,
    expenseDate,
    amountPaise: input.amountPaise,
    gstPaise,
    supplierId: input.supplierId,
    paymentMethod: input.paymentMethod,
    outletId: input.outletId,
    description: input.description.trim(),
    receiptRef: input.receiptRef,
    status: input.autoPost ? 'paid' : 'draft',
    createdBy: input.createdBy || 'system',
    createdAt: now,
  };

  return db.transaction(
    'rw',
    [db.accAccounts, db.accPeriods, db.accGstConfigs, db.accJournals, db.accExpenses, db.syncQueue],
    async () => {
      if (input.autoPost) {
        const totalOutflow = input.amountPaise + gstPaise;
        const lines: Array<{ accountId: string; debitPaise: number; creditPaise: number }> = [
          { accountId: input.expenseAccountId, debitPaise: input.amountPaise, creditPaise: 0 },
        ];
        if (gstPaise > 0) {
          lines.push({ accountId: 'acc-1300', debitPaise: gstPaise, creditPaise: 0 });
        }
        lines.push({ accountId: PAYMENT_ACCOUNT_MAP[input.paymentMethod], debitPaise: 0, creditPaise: totalOutflow });

        const je = await postJournalEntry(
          {
            idempotencyKey: `expense-${expense.id}`,
            postingDate: expenseDate,
            sourceType: 'expense',
            sourceId: expense.id,
            expense,
            description: `Expense ${expense.expenseNumber}: ${expense.description}`,
            createdBy: expense.createdBy,
            lines,
          },
          db,
        );
        expense.journalEntryId = je.id;
      }

      await db.accExpenses.put(expense);
      return expense;
    },
  );
}

export async function postApprovedExpense(
  expenseId: string,
  approvedBy = 'manager',
  db: PosLocalDatabase = localDb,
): Promise<ExpenseRecord> {
  const exp = await db.accExpenses.get(expenseId);
  if (!exp) throw new Error('Expense not found');
  if (exp.status === 'paid' && exp.journalEntryId) return exp;

  const totalOutflow = exp.amountPaise + exp.gstPaise;
  const lines: Array<{ accountId: string; debitPaise: number; creditPaise: number }> = [
    { accountId: exp.expenseAccountId, debitPaise: exp.amountPaise, creditPaise: 0 },
  ];
  if (exp.gstPaise > 0) {
    lines.push({ accountId: 'acc-1300', debitPaise: exp.gstPaise, creditPaise: 0 });
  }
  lines.push({ accountId: PAYMENT_ACCOUNT_MAP[exp.paymentMethod], debitPaise: 0, creditPaise: totalOutflow });

  const je = await postJournalEntry(
    {
      idempotencyKey: `expense-${exp.id}`,
      postingDate: exp.expenseDate,
      sourceType: 'expense',
      sourceId: exp.id,
      expense: exp,
      description: `Expense ${exp.expenseNumber}: ${exp.description}`,
      createdBy: approvedBy,
      lines,
    },
    db,
  );

  exp.status = 'paid';
  exp.approvedBy = approvedBy;
  exp.journalEntryId = je.id;
  await db.accExpenses.put(exp);
  return exp;
}

/**
 * Explicit batch migration for historical settled orders that pre-date Phase 6.
 */
export async function migrateHistoricalOrdersToAccounting(
  db: PosLocalDatabase = localDb,
): Promise<{ migratedCount: number; skippedCount: number }> {
  const orders = await db.orders.where('orderStatus').equals('settled').toArray();
  let migratedCount = 0;
  let skippedCount = 0;

  for (const o of orders) {
    const existing = await db.accJournals
      .where('idempotencyKey')
      .equals(`pos-sale-${o.id}`)
      .first();
    if (existing) {
      skippedCount += 1;
      continue;
    }

    const payments = await db.payments.where('orderId').equals(o.id).toArray();
    const splits: PaymentSplitEntry[] =
      payments.length > 0
        ? payments.map((p) => ({
            id: p.id,
            method: p.method,
            amountPaise: p.amountPaise,
            verified: true,
          }))
        : [{ id: o.id, method: 'cash', amountPaise: o.totalPaise, verified: true }];

    await postPosSaleJournal(
      {
        orderId: o.id,
        orderNumber: o.orderNumber,
        breakdown: {
          subtotalPaise: o.subtotalPaise,
          itemDiscountPaise: 0,
          orderDiscountPaise: o.discountPaise,
          totalDiscountPaise: o.discountPaise,
          taxablePaise: Math.max(0, o.totalPaise - o.taxPaise),
          gstPaise: o.taxPaise,
          cgstPaise: Math.floor(o.taxPaise / 2),
          sgstPaise: o.taxPaise - Math.floor(o.taxPaise / 2),
          igstPaise: 0,
          serviceChargePaise: o.serviceChargePaise,
          deliveryChargePaise: o.deliveryChargePaise,
          roundOffPaise: o.roundOffPaise,
          grandTotalPaise: o.totalPaise,
        },
        splits,
        createdBy: 'migration',
      },
      db,
    );
    migratedCount += 1;
  }

  return { migratedCount, skippedCount };
}
