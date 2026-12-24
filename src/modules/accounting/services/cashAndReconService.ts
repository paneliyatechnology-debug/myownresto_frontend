import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { ensureAccountingDefaults } from '../repositories/accountingRepository';
import { postJournalEntry, reverseJournalEntry } from './journalService';
import type {
  BankStatementLine,
  CashDrawerSession,
  CashMovement,
  PayableBill,
  ReceivableInvoice,
} from '../types/accounting';

export async function openCashDrawerSession(
  input: { outletId: string; cashierName: string; openingPaise: number },
  db: PosLocalDatabase = localDb,
): Promise<CashDrawerSession> {
  const session: CashDrawerSession = {
    id: crypto.randomUUID(),
    outletId: input.outletId,
    cashierName: input.cashierName,
    openingPaise: input.openingPaise,
    movements: [],
    expectedPaise: input.openingPaise,
    actualPaise: null,
    variancePaise: null,
    status: 'open',
    openedAt: new Date().toISOString(),
  };
  await db.accCashSessions.put(session);
  return session;
}

export async function addCashMovement(
  sessionId: string,
  movement: Omit<CashMovement, 'id' | 'createdAt'>,
  db: PosLocalDatabase = localDb,
): Promise<CashDrawerSession> {
  const session = await db.accCashSessions.get(sessionId);
  if (!session) throw new Error('Cash drawer session not found');
  if (session.status !== 'open') throw new Error('Cash drawer session is not open');

  const signedDelta =
    movement.type === 'refund' || movement.type === 'expense' || movement.type === 'withdrawal'
      ? -Math.abs(movement.amountPaise)
      : Math.abs(movement.amountPaise);

  const entry: CashMovement = {
    ...movement,
    amountPaise: signedDelta,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };

  session.movements.push(entry);
  session.expectedPaise =
    session.openingPaise + session.movements.reduce((s, m) => s + m.amountPaise, 0);
  await db.accCashSessions.put(session);
  return session;
}

export async function closeCashDrawerSession(
  sessionId: string,
  actualPaise: number,
  varianceReason?: string,
  db: PosLocalDatabase = localDb,
): Promise<CashDrawerSession> {
  const session = await db.accCashSessions.get(sessionId);
  if (!session) throw new Error('Cash drawer session not found');
  if (session.status !== 'open') throw new Error('Session already closed');

  const variance = actualPaise - session.expectedPaise;
  if (variance !== 0 && !varianceReason?.trim()) {
    throw new Error('Variance reason is required when actual cash differs from expected cash');
  }

  session.actualPaise = actualPaise;
  session.variancePaise = variance;
  session.varianceReason = varianceReason?.trim();
  session.status = variance === 0 ? 'reconciled' : 'closed';
  session.closedAt = new Date().toISOString();
  await db.accCashSessions.put(session);
  return session;
}

export async function importBankStatementCsv(
  csvText: string,
  db: PosLocalDatabase = localDb,
): Promise<BankStatementLine[]> {
  const lines = csvText.trim().split(/\r?\n/).slice(1);
  const created: BankStatementLine[] = [];
  for (const row of lines) {
    const [date, reference, description, amountRupees] = row.split(',').map((s) => s.trim());
    if (!date || !amountRupees) continue;
    const item: BankStatementLine = {
      id: crypto.randomUUID(),
      date,
      reference: reference || 'N/A',
      description: description || 'Bank entry',
      amountPaise: Math.round(Number(amountRupees) * 100),
      method: 'bank',
      status: 'unmatched',
    };
    await db.accBankLines.put(item);
    created.push(item);
  }
  return created;
}

export async function createCreditReceivableForOrder(
  input: {
    orderId: string;
    orderNumber: string;
    customerId: string;
    customerName: string;
    amountPaise: number;
    outletId?: string;
    dueDate?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<ReceivableInvoice> {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Credit receivable amount must be a positive integer in paise');
  }
  const invoiceNumber = `KHATA-${input.orderNumber}`;
  const existing = await db.accReceivables.where('invoiceNumber').equals(invoiceNumber).first();
  if (existing) return existing;

  const dueDate = input.dueDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const inv: ReceivableInvoice = {
    id: crypto.randomUUID(),
    invoiceNumber,
    orderId: input.orderId,
    outletId: input.outletId,
    customerId: input.customerId,
    customerName: input.customerName,
    totalPaise: input.amountPaise,
    paidPaise: 0,
    dueDate,
    status: 'open',
    createdAt: new Date().toISOString(),
  };
  await db.accReceivables.put(inv);
  return inv;
}

export async function voidReceivableForOrder(
  orderId: string,
  reason = 'Order voided/refunded',
  db: PosLocalDatabase = localDb,
): Promise<void> {
  const matches = (await db.accReceivables.toArray()).filter(
    (r) => r.orderId === orderId && r.status !== 'void',
  );
  for (const r of matches) {
    if (r.paidPaise > 0) {
      const receiptJournals = (await db.accJournals.toArray()).filter(
        (j) => j.sourceType === 'customer_receipt' && j.sourceId === r.id && j.status === 'posted',
      );
      for (const j of receiptJournals) {
        await reverseJournalEntry(j.id, reason, 'system', db);
      }
    }
    await db.accReceivables.update(r.id, { status: 'void', notes: reason });
  }
}

/**
 * Adjusts an order's Khata / credit receivable on partial or full refund.
 * Prevents over-refund and keeps GL acc-1100 synchronized with accReceivables.
 */
export async function adjustReceivableForRefund(
  orderId: string,
  refundPaise: number,
  reason = 'Sales refund',
  db: PosLocalDatabase = localDb,
): Promise<void> {
  if (!Number.isInteger(refundPaise) || refundPaise <= 0) {
    throw new Error('Refund amount must be a positive integer in paise');
  }
  const matches = (await db.accReceivables.toArray()).filter(
    (r) => r.orderId === orderId && r.status !== 'void',
  );
  if (matches.length === 0) return;

  await ensureAccountingDefaults(db);

  for (const r of matches) {
    if (refundPaise >= r.totalPaise) {
      await voidReceivableForOrder(orderId, reason, db);
      return;
    }
    const unpaid = Math.max(0, r.totalPaise - r.paidPaise);
    const creditReduction = Math.min(refundPaise, unpaid);
    if (creditReduction <= 0) continue;

    await db.transaction(
      'rw',
      [db.accReceivables, db.accAccounts, db.accPeriods, db.accJournals, db.accGstConfigs, db.syncQueue],
      async () => {
        const nextTotal = r.totalPaise - creditReduction;
        await db.accReceivables.update(r.id, {
          totalPaise: nextTotal,
          status: r.paidPaise >= nextTotal ? 'paid' : 'partial',
          notes: reason,
        });
        await postJournalEntry(
          {
            idempotencyKey: `khata-partial-refund:${r.id}:${nextTotal}`,
            sourceType: 'sale_refund',
            sourceId: r.id,
            description: `Partial refund on ${r.invoiceNumber}: ${reason}`,
            lines: [
              { accountId: 'acc-4001', debitPaise: creditReduction, creditPaise: 0 },
              { accountId: 'acc-1100', debitPaise: 0, creditPaise: creditReduction },
            ],
          },
          db,
        );
      },
    );
  }
}

export async function recordReceivablePayment(
  invoiceId: string,
  amountPaise: number,
  db: PosLocalDatabase = localDb,
  options?: {
    method?: 'cash' | 'upi' | 'card' | 'bank';
    reference?: string;
    idempotencyKey?: string;
    outletId?: string;
  },
): Promise<ReceivableInvoice> {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new Error('Collection amount must be a positive integer in paise');
  }
  if (options?.idempotencyKey) {
    const dup = await db.accJournals
      .where('idempotencyKey')
      .equals(`khata-collect:${options.idempotencyKey}`)
      .first();
    if (dup) {
      const existingInv = await db.accReceivables.get(invoiceId);
      if (existingInv) return existingInv;
    }
  }

  if (options) {
    await ensureAccountingDefaults(db);
  }

  return db.transaction(
    'rw',
    [db.accReceivables, db.accAccounts, db.accPeriods, db.accJournals, db.accGstConfigs, db.syncQueue],
    async () => {
      const inv = await db.accReceivables.get(invoiceId);
      if (!inv) throw new Error('Receivable invoice not found');
      if (inv.status === 'void') throw new Error('Cannot collect against a voided receivable');
      if (inv.paidPaise + amountPaise > inv.totalPaise) {
        throw new Error('Payment exceeds outstanding receivable balance');
      }

      inv.paidPaise += amountPaise;
      inv.status = inv.paidPaise >= inv.totalPaise ? 'paid' : 'partial';
      await db.accReceivables.put(inv);

      if (options) {
        const methodAccountMap = {
          cash: 'acc-1002',
          upi: 'acc-1020',
          card: 'acc-1021',
          bank: 'acc-1010',
        };
        const debitAccountId = methodAccountMap[options.method || 'cash'];
        const idemp = options.idempotencyKey
          ? `khata-collect:${options.idempotencyKey}`
          : `khata-collect:${invoiceId}:${inv.paidPaise}:${Date.now()}`;
        await postJournalEntry(
          {
            idempotencyKey: idemp,
            sourceType: 'customer_receipt',
            sourceId: inv.id,
            description: `Khata collection for ${inv.invoiceNumber} (${inv.customerName})${options.reference ? ` · Ref ${options.reference}` : ''}`,
            lines: [
              { accountId: debitAccountId, debitPaise: amountPaise, creditPaise: 0 },
              { accountId: 'acc-1100', debitPaise: 0, creditPaise: amountPaise },
            ],
          },
          db,
        );
      }
      return inv;
    },
  );
}

export async function recordPayablePayment(
  billId: string,
  amountPaise: number,
  db: PosLocalDatabase = localDb,
): Promise<PayableBill> {
  const bill = await db.accPayables.get(billId);
  if (!bill) throw new Error('Payable bill not found');
  if (bill.paidPaise + amountPaise > bill.totalPaise) {
    throw new Error('Payment exceeds outstanding payable balance');
  }
  bill.paidPaise += amountPaise;
  bill.status = bill.paidPaise >= bill.totalPaise ? 'paid' : 'partial';
  await db.accPayables.put(bill);
  return bill;
}
