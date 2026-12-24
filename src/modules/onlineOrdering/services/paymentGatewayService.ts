import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { OnlinePaymentMethod, OnlinePaymentRecord } from '../types/onlineOrdering';

export interface InitiatePaymentInput {
  orderId: string;
  outletId: string;
  method: OnlinePaymentMethod;
  amountPaise: number;
  idempotencyKey: string;
}

/**
 * Payment gateway adapter abstraction.
 * - Never stores card numbers, CVV, or raw card credentials.
 * - Development gateway confirmations are explicitly flagged `isSimulated = true`.
 * - Production gateway confirmation MUST come from verified backend webhooks.
 */
export async function initiateOnlinePayment(
  input: InitiatePaymentInput,
  db: PosLocalDatabase = localDb,
): Promise<OnlinePaymentRecord> {
  await db.isReady();
  const existing = await db.onlinePayments.where('idempotencyKey').equals(input.idempotencyKey).first();
  if (existing) return existing;

  const now = new Date().toISOString();
  const isDeferredCash = input.method === 'cash_at_outlet' || input.method === 'pay_at_pickup';
  const record: OnlinePaymentRecord = {
    id: crypto.randomUUID(),
    orderId: input.orderId,
    outletId: input.outletId,
    method: input.method,
    amountPaise: Math.max(0, Math.round(input.amountPaise)),
    status: isDeferredCash ? 'pending' : 'initiated',
    providerName: isDeferredCash ? 'outlet_cash_desk' : 'dev_simulated_gateway',
    providerReference: null,
    isSimulated: !isDeferredCash,
    idempotencyKey: input.idempotencyKey,
    createdAt: now,
    updatedAt: now,
  };
  await db.onlinePayments.put(record);
  return record;
}

export async function confirmOnlinePayment(
  paymentId: string,
  providerReference: string,
  options: { isSimulated?: boolean } = {},
  db: PosLocalDatabase = localDb,
): Promise<OnlinePaymentRecord> {
  const rec = await db.onlinePayments.get(paymentId);
  if (!rec) throw new Error('Payment record not found');
  if (rec.status === 'confirmed') {
    return rec; // Idempotent guard against duplicate callbacks
  }
  if (rec.status === 'cancelled' || rec.status === 'refunded') {
    throw new Error(`Cannot confirm payment in ${rec.status} state`);
  }
  const updated: OnlinePaymentRecord = {
    ...rec,
    status: 'confirmed',
    providerReference: providerReference || `DEV-REF-${Date.now().toString().slice(-6)}`,
    isSimulated: options.isSimulated ?? rec.isSimulated,
    updatedAt: new Date().toISOString(),
  };
  await db.onlinePayments.put(updated);
  return updated;
}

export async function failOnlinePayment(
  paymentId: string,
  reason: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlinePaymentRecord> {
  const rec = await db.onlinePayments.get(paymentId);
  if (!rec) throw new Error('Payment record not found');
  if (rec.status === 'confirmed') {
    throw new Error('Cannot fail an already confirmed payment');
  }
  const updated: OnlinePaymentRecord = {
    ...rec,
    status: 'failed',
    failureReason: reason || 'Payment failed',
    updatedAt: new Date().toISOString(),
  };
  await db.onlinePayments.put(updated);
  return updated;
}

export async function cancelOnlinePayment(
  paymentId: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlinePaymentRecord> {
  const rec = await db.onlinePayments.get(paymentId);
  if (!rec) throw new Error('Payment record not found');
  if (rec.status === 'confirmed') {
    throw new Error('Confirmed payment must be refunded rather than cancelled');
  }
  const updated: OnlinePaymentRecord = {
    ...rec,
    status: 'cancelled',
    updatedAt: new Date().toISOString(),
  };
  await db.onlinePayments.put(updated);
  return updated;
}

export async function refundOnlinePayment(
  paymentId: string,
  reason: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlinePaymentRecord> {
  const rec = await db.onlinePayments.get(paymentId);
  if (!rec) throw new Error('Payment record not found');
  if (rec.status === 'refunded') return rec;
  if (rec.status !== 'confirmed') {
    throw new Error('Only confirmed payments can be refunded');
  }
  const updated: OnlinePaymentRecord = {
    ...rec,
    status: 'refunded',
    failureReason: reason || 'Order cancelled/refunded',
    updatedAt: new Date().toISOString(),
  };
  await db.onlinePayments.put(updated);
  return updated;
}
