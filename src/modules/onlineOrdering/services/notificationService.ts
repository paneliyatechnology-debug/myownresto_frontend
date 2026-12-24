import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { NotificationChannel, OnlineNotificationRecord } from '../types/onlineOrdering';

/**
 * Extensible notification architecture.
 * Logs in-app notifications locally; external channels (WhatsApp/SMS/Email)
 * require configured backend providers and are never falsely marked 'delivered'.
 */
export async function dispatchOrderNotification(
  input: {
    orderId: string;
    outletId: string;
    channel?: NotificationChannel;
    event: string;
    recipient: string;
    message: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<OnlineNotificationRecord> {
  await db.isReady();
  const channel: NotificationChannel = input.channel ?? 'in_app';
  const record: OnlineNotificationRecord = {
    id: crypto.randomUUID(),
    orderId: input.orderId,
    outletId: input.outletId,
    channel,
    event: input.event,
    recipient: input.recipient,
    message: input.message,
    status: channel === 'in_app' ? 'queued_local' : 'simulated',
    createdAt: new Date().toISOString(),
  };
  await db.onlineNotifications.put(record);
  return record;
}
