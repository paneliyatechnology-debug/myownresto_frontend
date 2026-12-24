import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { WalletLedgerEntry, WalletTxType } from '../types/crm';

export async function getWalletBalance(
  customerId: string,
  db: PosLocalDatabase = localDb,
): Promise<{ totalPaise: number; cashPaise: number; promoPaise: number }> {
  const entries = await db.crmWalletLedger.where('customerId').equals(customerId).toArray();
  const now = Date.now();
  let cashPaise = 0;
  let promoPaise = 0;

  for (const e of entries) {
    if (e.expiresAt && new Date(e.expiresAt).getTime() < now && e.amountPaise > 0) {
      continue;
    }
    if (e.isPromotional) promoPaise += e.amountPaise;
    else cashPaise += e.amountPaise;
  }

  // If cash debits overflow cashPaise while promoPaise is positive, draw overflow from promoPaise
  if (cashPaise < 0 && promoPaise > 0) {
    const overflow = Math.min(promoPaise, Math.abs(cashPaise));
    promoPaise -= overflow;
    cashPaise += overflow;
  }

  return {
    totalPaise: Math.max(0, cashPaise + promoPaise),
    cashPaise: Math.max(0, cashPaise),
    promoPaise: Math.max(0, promoPaise),
  };
}

export async function recordWalletTransaction(
  input: {
    idempotencyKey: string;
    customerId: string;
    orderId?: string;
    type: WalletTxType;
    amountPaise: number; // positive credit, negative debit
    reason: string;
    isPromotional?: boolean;
    expiresAt?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<WalletLedgerEntry> {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise === 0) {
    throw new Error('Wallet transaction amount must be a non-zero integer in paise');
  }

  const existing = await db.crmWalletLedger
    .where('idempotencyKey')
    .equals(input.idempotencyKey)
    .first();
  if (existing) return existing;

  const bal = await getWalletBalance(input.customerId, db);
  const nextBalance = bal.totalPaise + input.amountPaise;
  if (nextBalance < 0) {
    throw new Error('Insufficient wallet balance');
  }

  const entry: WalletLedgerEntry = {
    id: crypto.randomUUID(),
    idempotencyKey: input.idempotencyKey,
    customerId: input.customerId,
    orderId: input.orderId,
    type: input.type,
    amountPaise: input.amountPaise,
    balanceAfterPaise: nextBalance,
    reason: input.reason,
    isPromotional: Boolean(input.isPromotional),
    expiresAt: input.expiresAt,
    createdAt: new Date().toISOString(),
  };

  await db.crmWalletLedger.put(entry);
  return entry;
}

export async function debitWalletForOrder(
  orderId: string,
  customerId: string,
  amountPaise: number,
  db: PosLocalDatabase = localDb,
): Promise<WalletLedgerEntry> {
  if (amountPaise <= 0) throw new Error('Debit amount must be positive');
  return recordWalletTransaction(
    {
      idempotencyKey: `wallet-debit-${orderId}-${customerId}`,
      customerId,
      orderId,
      type: 'debit',
      amountPaise: -amountPaise,
      reason: `Payment for order ${orderId}`,
    },
    db,
  );
}

export async function refundWalletForOrder(
  orderId: string,
  customerId: string,
  db: PosLocalDatabase = localDb,
): Promise<WalletLedgerEntry | null> {
  const debits = (await db.crmWalletLedger.where('orderId').equals(orderId).toArray()).filter(
    (e) => e.customerId === customerId && e.type === 'debit',
  );
  const totalDebited = debits.reduce((s, d) => s + Math.abs(d.amountPaise), 0);
  if (totalDebited <= 0) return null;

  return recordWalletTransaction(
    {
      idempotencyKey: `wallet-refund-${orderId}-${customerId}`,
      customerId,
      orderId,
      type: 'refund',
      amountPaise: totalDebited,
      reason: `Refund reversal for order ${orderId}`,
    },
    db,
  );
}
