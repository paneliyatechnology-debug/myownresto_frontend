import { activeOutletId } from '../../../api/client';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { ensureAccountingDefaults } from '../repositories/accountingRepository';
import type { Account, JournalEntry, JournalLine, JournalSourceType } from '../types/accounting';

export interface CreateJournalInput {
  idempotencyKey: string;
  postingDate?: string;
  sourceType: JournalSourceType;
  sourceId: string;
  expense?: Pick<import('../types/accounting').ExpenseRecord,
    'id' | 'category' | 'amountPaise' | 'gstPaise' | 'paymentMethod' | 'expenseDate' | 'description' | 'outletId'>;
  description: string;
  createdBy?: string;
  status?: 'draft' | 'posted';
  lines: Array<{
    accountId: string;
    debitPaise: number;
    creditPaise: number;
    memo?: string;
  }>;
}

export async function postJournalEntry(
  input: CreateJournalInput,
  db: PosLocalDatabase = localDb,
): Promise<JournalEntry> {
  await ensureAccountingDefaults(db);

  const existing = await db.accJournals
    .where('idempotencyKey')
    .equals(input.idempotencyKey)
    .first();
  if (existing) return existing;

  if (input.lines.length < 2) {
    throw new Error('Journal entry must have at least two lines');
  }

  const postingDate = input.postingDate || new Date().toISOString().slice(0, 10);
  const periods = await db.accPeriods.toArray();
  const period = periods.find((p) => postingDate >= p.startDate && postingDate <= p.endDate);
  if (!period) {
    throw new Error(`No financial period covers posting date ${postingDate}`);
  }
  if (period.status !== 'open') {
    throw new Error(`Financial period ${period.name} is ${period.status}; posting blocked`);
  }

  let totalDebit = 0;
  let totalCredit = 0;
  const resolvedLines: JournalLine[] = [];

  for (const l of input.lines) {
    if (!Number.isInteger(l.debitPaise) || !Number.isInteger(l.creditPaise)) {
      throw new Error('Journal line amounts must be integer paise');
    }
    if (l.debitPaise < 0 || l.creditPaise < 0) {
      throw new Error('Debit and credit amounts must be non-negative');
    }
    if (l.debitPaise > 0 && l.creditPaise > 0) {
      throw new Error('A single journal line cannot have both debit and credit');
    }
    if (l.debitPaise === 0 && l.creditPaise === 0) continue;

    const acc = await db.accAccounts.get(l.accountId);
    if (!acc) throw new Error(`Account ${l.accountId} does not exist`);
    if (!acc.isActive) throw new Error(`Account ${acc.code} (${acc.name}) is disabled`);

    totalDebit += l.debitPaise;
    totalCredit += l.creditPaise;
    resolvedLines.push({
      accountId: acc.id,
      accountCode: acc.code,
      accountName: acc.name,
      debitPaise: l.debitPaise,
      creditPaise: l.creditPaise,
      memo: l.memo,
    });
  }

  if (resolvedLines.length < 2) {
    throw new Error('Journal entry must have at least two non-zero lines');
  }
  if (totalDebit <= 0) {
    throw new Error('Journal entry amount must be greater than zero');
  }
  if (totalDebit !== totalCredit) {
    throw new Error(`Unbalanced journal entry: debits (${totalDebit}) != credits (${totalCredit})`);
  }
  if (!input.description?.trim()) {
    throw new Error('Journal entry description is required');
  }

  const now = new Date().toISOString();
  const status = input.status ?? 'posted';
  const entry: JournalEntry = {
    outletId: input.expense?.outletId ?? activeOutletId(),
    id: crypto.randomUUID(),
    entryNumber: `JE-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`,
    idempotencyKey: input.idempotencyKey,
    postingDate,
    periodId: period.id,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    description: input.description.trim(),
    status,
    lines: resolvedLines,
    totalDebitPaise: totalDebit,
    totalCreditPaise: totalCredit,
    createdBy: input.createdBy || 'system',
    createdAt: now,
    postedAt: status === 'posted' ? now : undefined,
  };

  await db.transaction('rw', [db.accJournals, db.syncQueue], async () => {
    await db.accJournals.put(entry);

    // Queue in existing Phase 3 offline syncQueue
    await db.syncQueue.put({
      id: crypto.randomUUID(),
      operationId: `acc-je-${entry.id}`,
      entityType: 'accounting',
      entityId: entry.id,
      action: 'create',
      payload: input.expense
        ? { ...entry, outletId: input.expense.outletId, expense: {
            id: input.expense.id, category: input.expense.category, notes: input.expense.description,
            amountPaise: input.expense.amountPaise + input.expense.gstPaise,
            gstPaise: input.expense.gstPaise, expenseDate: input.expense.expenseDate,
            paymentMethod: input.expense.paymentMethod,
          } }
        : entry as unknown as Record<string, unknown>,
      idempotencyKey: entry.idempotencyKey,
      status: 'pending',
      attempts: 0,
      lastAttemptAt: null,
      nextAttemptAt: now,
      createdAt: now,
      updatedAt: now,
      error: null,
    });
  });

  return entry;
}

export async function reverseJournalEntry(
  entryId: string,
  reason: string,
  createdBy = 'system',
  db: PosLocalDatabase = localDb,
): Promise<JournalEntry> {
  const original = await db.accJournals.get(entryId);
  if (!original) throw new Error('Original journal entry not found');
  if (original.status === 'reversed') throw new Error('Journal entry already reversed');
  if (original.status !== 'posted') throw new Error('Only posted journal entries can be reversed');

  const reversal = await postJournalEntry(
    {
      idempotencyKey: `rev-${original.id}`,
      sourceType: original.sourceType,
      sourceId: original.sourceId,
      description: `Reversal of ${original.entryNumber}: ${reason}`,
      createdBy,
      lines: original.lines.map((l) => ({
        accountId: l.accountId,
        debitPaise: l.creditPaise,
        creditPaise: l.debitPaise,
        memo: `Reversal: ${l.memo || ''}`,
      })),
    },
    db,
  );

  await db.accJournals.update(original.id, {
    status: 'reversed',
    reversedEntryId: reversal.id,
  });

  return reversal;
}

export async function computeAccountBalances(
  db: PosLocalDatabase = localDb,
  snapshot?: JournalEntry[],
): Promise<Array<Account & { debitTotalPaise: number; creditTotalPaise: number; balancePaise: number }>> {
  await ensureAccountingDefaults(db);
  const [accounts, journals] = await Promise.all([
    db.accAccounts.orderBy('code').toArray(),
    snapshot ? snapshot.filter(row => row.status !== 'draft') : db.accJournals.where('status').anyOf(['posted', 'reversed']).toArray(),
  ]);

  const idByCode = new Map(accounts.map((a) => [a.code, a.id]));
  const knownIds = new Set(accounts.map((a) => a.id));
  const debits = new Map<string, number>();
  const credits = new Map<string, number>();

  for (const j of journals) {
    for (const l of j.lines) {
      const targetId = knownIds.has(l.accountId)
        ? l.accountId
        : (l.accountCode && idByCode.get(l.accountCode)) || l.accountId;
      debits.set(targetId, (debits.get(targetId) ?? 0) + l.debitPaise);
      credits.set(targetId, (credits.get(targetId) ?? 0) + l.creditPaise);
    }
  }

  return accounts.map((a) => {
    const d = debits.get(a.id) ?? 0;
    const c = credits.get(a.id) ?? 0;
    const isDebitNormal = a.category === 'asset' || a.category === 'expense';
    const net = isDebitNormal ? a.openingBalancePaise + d - c : a.openingBalancePaise + c - d;
    return {
      ...a,
      debitTotalPaise: d,
      creditTotalPaise: c,
      balancePaise: net,
    };
  });
}
