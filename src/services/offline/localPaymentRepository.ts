import type { PaymentSplitEntry } from '../../types/pos';
import { localDb, type PosLocalDatabase } from './localDatabase';
import { enqueueSyncOperation } from './syncQueueRepository';
import type { LocalPayment, LocalPaymentStatus } from './syncTypes';

export interface RecordOfflinePaymentsOptions {
  orderId: string;
  splits: PaymentSplitEntry[];
  customer?: { customerName?: string; customerPhone?: string };
  isOnline: boolean;
  /**
   * When offline, cash payments can be marked Confirmed locally.
   * External methods (UPI/card/wallet) MUST NOT be marked provider-confirmed offline
   * unless explicitly verified via offline POS terminal rule.
   */
  allowOfflineEdcConfirmation?: boolean;
  serverPaymentIds?: string[];
  waiveShortfall?: boolean;
  changeAction?: 'returned' | 'pending' | 'wallet';
  changeReturnedPaise?: number;
}

export function resolveOfflinePaymentStatus(
  split: PaymentSplitEntry,
  isOnline: boolean,
  allowOfflineEdcConfirmation = false,
): LocalPaymentStatus {
  if (split.method === 'cash') {
    return 'Confirmed';
  }
  if (isOnline && split.verified) {
    return 'Confirmed';
  }
  if (allowOfflineEdcConfirmation && split.method === 'card' && split.reference) {
    return 'AwaitingVerification';
  }
  return 'AwaitingVerification';
}

export async function recordLocalPayments(
  options: RecordOfflinePaymentsOptions,
  db: PosLocalDatabase = localDb,
): Promise<LocalPayment[]> {
  await db.isReady();
  const order = await db.orders.get(options.orderId);
  if (!order) {
    throw new Error(`Order ${options.orderId} not found in local database`);
  }

  const now = new Date().toISOString();
  const records: LocalPayment[] = [];

  for (const split of options.splits) {
    const paymentId = split.id || crypto.randomUUID();
    const idempotencyKey = `payment:capture:${options.orderId}:${paymentId}`;
    const existing = await db.payments.where('idempotencyKey').equals(idempotencyKey).first();
    if (existing) {
      records.push(existing);
      continue;
    }

    const status = resolveOfflinePaymentStatus(
      split,
      options.isOnline,
      options.allowOfflineEdcConfirmation,
    );

    const payment: LocalPayment = {
      id: crypto.randomUUID(),
      orderId: options.orderId,
      paymentId,
      method: split.method,
      amountPaise: split.amountPaise,
      tenderedPaise: split.tenderedPaise,
      status,
      transactionReference: split.reference ?? null,
      providerReference: options.serverPaymentIds?.[records.length] ?? (options.isOnline && split.verified ? split.reference ?? null : null),
      idempotencyKey,
      createdAt: now,
      syncStatus: options.serverPaymentIds ? 'synced' : 'queued',
    };

    await db.payments.put(payment);
    records.push(payment);

    if (options.serverPaymentIds) continue;
    await enqueueSyncOperation(
      {
        entityType: 'payment',
        entityId: payment.id,
        action: 'capture',
        idempotencyKey,
        payload: {
          localOrderId: options.orderId,
          serverOrderId: order.serverOrderId,
          ...options.customer,
          paymentId,
          method: payment.method,
          amountPaise: payment.amountPaise,
          tenderedPaise: payment.tenderedPaise,
          waiveShortfall: Boolean(options.waiveShortfall && payment.method === 'cash'),
          ...(payment.method === 'cash' && options.changeAction ? { changeAction: options.changeAction } : {}),
          ...(payment.method === 'cash' && typeof options.changeReturnedPaise === 'number'
            ? { changeReturnedPaise: options.changeReturnedPaise }
            : {}),
          status: payment.status,
          transactionReference: payment.transactionReference,
        },
      },
      db,
    );
  }

  const allOrderPayments = await db.payments.where('orderId').equals(options.orderId).toArray();
  const confirmedOrRecordedPaise = allOrderPayments
    .filter((p) => p.status !== 'Failed' && p.status !== 'Cancelled')
    .reduce((sum, p) => sum + p.amountPaise, 0);

  const hasAwaiting = allOrderPayments.some((p) => p.status === 'AwaitingVerification');
  const isFullyCovered = confirmedOrRecordedPaise >= order.totalPaise;

  await db.orders.update(options.orderId, {
    ...options.customer,
    paidPaise: confirmedOrRecordedPaise,
    paymentStatus: hasAwaiting ? 'AwaitingVerification' : isFullyCovered ? 'Confirmed' : 'Pending',
    orderStatus: isFullyCovered ? 'settled' : 'billed',
    syncStatus: options.serverPaymentIds ? 'synced' : 'queued',
    updatedAt: now,
  });

  return records;
}

export async function getPaymentsForOrder(
  orderId: string,
  db: PosLocalDatabase = localDb,
): Promise<LocalPayment[]> {
  await db.isReady();
  return db.payments.where('orderId').equals(orderId).toArray();
}

export async function getAllLocalPayments(
  db: PosLocalDatabase = localDb,
): Promise<LocalPayment[]> {
  await db.isReady();
  return db.payments.orderBy('createdAt').reverse().toArray();
}
