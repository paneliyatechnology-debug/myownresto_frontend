import { POS_DB_CURRENT_VERSION } from './databaseSchema';
import { localDb, type PosLocalDatabase } from './localDatabase';
import type { BackupBundle } from './syncTypes';

export interface BackupValidationResult {
  valid: boolean;
  errors: string[];
  summary?: {
    orders: number;
    heldOrders: number;
    payments: number;
    kotTickets: number;
    syncQueue: number;
  };
}

export async function exportLocalBackup(
  db: PosLocalDatabase = localDb,
): Promise<BackupBundle> {
  await db.isReady();
  const [deviceInfo, orders, orderItems, heldOrders, payments, kotTickets, syncQueue, settings] =
    await Promise.all([
      db.deviceInfo.toCollection().first(),
      db.orders.toArray(),
      db.orderItems.toArray(),
      db.heldOrders.toArray(),
      db.payments.toArray(),
      db.kotTickets.toArray(),
      db.syncQueue.toArray(),
      db.settings.toArray(),
    ]);

  return {
    schemaVersion: POS_DB_CURRENT_VERSION,
    exportedAt: new Date().toISOString(),
    deviceInfo: deviceInfo ?? null,
    orders,
    orderItems,
    heldOrders,
    payments,
    kotTickets,
    syncQueue,
    settings,
  };
}

export function validateBackupBundle(raw: unknown): BackupValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['Backup must be a valid JSON object'] };
  }
  const bundle = raw as Partial<BackupBundle>;
  if (typeof bundle.schemaVersion !== 'number' || bundle.schemaVersion < 1) {
    errors.push('Missing or invalid schemaVersion');
  } else if (bundle.schemaVersion > POS_DB_CURRENT_VERSION) {
    errors.push(
      `Backup schemaVersion (${bundle.schemaVersion}) is newer than supported (${POS_DB_CURRENT_VERSION})`,
    );
  }
  if (!bundle.exportedAt || Number.isNaN(Date.parse(bundle.exportedAt))) {
    errors.push('Missing or invalid exportedAt timestamp');
  }
  if (!Array.isArray(bundle.orders)) errors.push('Missing orders array');
  if (!Array.isArray(bundle.payments)) errors.push('Missing payments array');
  if (!Array.isArray(bundle.kotTickets)) errors.push('Missing kotTickets array');
  if (!Array.isArray(bundle.syncQueue)) errors.push('Missing syncQueue array');

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    summary: {
      orders: bundle.orders!.length,
      heldOrders: Array.isArray(bundle.heldOrders) ? bundle.heldOrders.length : 0,
      payments: bundle.payments!.length,
      kotTickets: bundle.kotTickets!.length,
      syncQueue: bundle.syncQueue!.length,
    },
  };
}

export interface ImportBackupResult {
  importedOrders: number;
  skippedDuplicates: number;
  importedPayments: number;
  importedKots: number;
  importedHeldOrders: number;
  importedQueueOps: number;
}

/**
 * Safely imports a validated backup bundle without overwriting existing orders
 * or creating duplicate sync operations.
 */
export async function importLocalBackup(
  bundle: BackupBundle,
  db: PosLocalDatabase = localDb,
): Promise<ImportBackupResult> {
  const validation = validateBackupBundle(bundle);
  if (!validation.valid) {
    throw new Error(`Invalid backup: ${validation.errors.join('; ')}`);
  }

  await db.isReady();
  let importedOrders = 0;
  let skippedDuplicates = 0;
  let importedPayments = 0;
  let importedKots = 0;
  let importedHeldOrders = 0;
  let importedQueueOps = 0;

  await db.transaction(
    'rw',
    [db.orders, db.orderItems, db.heldOrders, db.payments, db.kotTickets, db.syncQueue],
    async () => {
      for (const ord of bundle.orders) {
        const exists = await db.orders.get(ord.id);
        if (exists) {
          skippedDuplicates += 1;
          continue;
        }
        await db.orders.put(ord);
        importedOrders += 1;
      }

      if (Array.isArray(bundle.orderItems)) {
        for (const item of bundle.orderItems) {
          const exists = await db.orderItems.get(item.id);
          if (!exists) await db.orderItems.put(item);
        }
      }

      if (Array.isArray(bundle.heldOrders)) {
        for (const held of bundle.heldOrders) {
          const exists = await db.heldOrders.get(held.id);
          if (!exists) {
            await db.heldOrders.put(held);
            importedHeldOrders += 1;
          }
        }
      }

      for (const pay of bundle.payments) {
        const exists =
          (await db.payments.get(pay.id)) ||
          (await db.payments.where('idempotencyKey').equals(pay.idempotencyKey).first());
        if (!exists) {
          await db.payments.put(pay);
          importedPayments += 1;
        }
      }

      for (const kot of bundle.kotTickets) {
        const exists = await db.kotTickets.get(kot.id);
        if (!exists) {
          await db.kotTickets.put(kot);
          importedKots += 1;
        }
      }

      for (const op of bundle.syncQueue) {
        const exists =
          (await db.syncQueue.get(op.id)) ||
          (await db.syncQueue.where('idempotencyKey').equals(op.idempotencyKey).first());
        if (!exists) {
          await db.syncQueue.put(op);
          importedQueueOps += 1;
        }
      }
    },
  );

  return {
    importedOrders,
    skippedDuplicates,
    importedPayments,
    importedKots,
    importedHeldOrders,
    importedQueueOps,
  };
}
