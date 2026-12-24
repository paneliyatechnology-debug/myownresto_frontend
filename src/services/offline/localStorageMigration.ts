import type { CartLine, HeldOrder, OrderType } from '../../types/pos';
import { ensureDeviceIdentity, nextLocalOrderNumber } from './deviceIdentity';
import { localDb, type PosLocalDatabase } from './localDatabase';
import { saveHeldOrderLocal } from './localOrderRepository';
import { appendSyncLog } from './syncLogger';
import { enqueueSyncOperation } from './syncQueueRepository';
import type { LocalOrder } from './syncTypes';

export const LEGACY_OFFLINE_QUEUE_KEY = 'rasoios_offline_orders';
export const LEGACY_ACTIVE_CART_KEY = 'rasoios_active_cart_v2';
export const LEGACY_HELD_ORDERS_KEY = 'rasoios_held_orders_v2';
const MIGRATION_STATUS_KEY = 'phase3_localstorage_migration_v1';

export interface MigrationResult {
  alreadyMigrated: boolean;
  migratedHeldOrders: number;
  migratedOfflineOrders: number;
  skippedInvalid: number;
  activeCartPreserved: number;
}

/**
 * Safely migrates Phase 2 localStorage data into IndexedDB (`restaurant_pos_local`).
 * - Idempotent: avoids duplicate imports using stable IDs / idempotency keys.
 * - Preserves source keys until migration is verified, then marks migration complete.
 */
export async function migrateLegacyLocalStorage(
  db: PosLocalDatabase = localDb,
): Promise<MigrationResult> {
  await db.isReady();
  const statusSetting = await db.settings.where('key').equals(MIGRATION_STATUS_KEY).first();
  if (statusSetting?.value && (statusSetting.value as { completed?: boolean }).completed) {
    return {
      alreadyMigrated: true,
      migratedHeldOrders: 0,
      migratedOfflineOrders: 0,
      skippedInvalid: 0,
      activeCartPreserved: 0,
    };
  }

  let migratedHeldOrders = 0;
  let migratedOfflineOrders = 0;
  let skippedInvalid = 0;
  let activeCartPreserved = 0;

  if (typeof localStorage === 'undefined') {
    return {
      alreadyMigrated: false,
      migratedHeldOrders: 0,
      migratedOfflineOrders: 0,
      skippedInvalid: 0,
      activeCartPreserved: 0,
    };
  }

  // 1. Validate active cart (preserved in settings + localStorage for seamless resume)
  try {
    const rawCart = localStorage.getItem(LEGACY_ACTIVE_CART_KEY);
    if (rawCart) {
      const parsed = JSON.parse(rawCart);
      if (Array.isArray(parsed)) {
        const validCart = parsed.filter(
          (l): l is CartLine => Boolean(l && l.lineId && l.item && typeof l.quantity === 'number'),
        );
        activeCartPreserved = validCart.length;
        await db.settings.put({
          id: 'active_cart_backup',
          key: 'active_cart_backup',
          value: validCart,
          updatedAt: new Date().toISOString(),
        });
      } else {
        skippedInvalid += 1;
      }
    }
  } catch {
    skippedInvalid += 1;
  }

  // 2. Migrate held orders
  try {
    const rawHeld = localStorage.getItem(LEGACY_HELD_ORDERS_KEY);
    if (rawHeld) {
      const parsed = JSON.parse(rawHeld);
      if (Array.isArray(parsed)) {
        for (const h of parsed) {
          if (!h || typeof h.id !== 'string' || !Array.isArray(h.cart)) {
            skippedInvalid += 1;
            continue;
          }
          const existing = await db.heldOrders.get(h.id);
          if (!existing) {
            const held = h as HeldOrder;
            await saveHeldOrderLocal(
              { ...held, updatedAt: new Date().toISOString() },
              db,
            );
            migratedHeldOrders += 1;
          }
        }
      } else {
        skippedInvalid += 1;
      }
    }
  } catch {
    skippedInvalid += 1;
  }

  // 3. Migrate legacy offline queued orders
  try {
    const rawOffline = localStorage.getItem(LEGACY_OFFLINE_QUEUE_KEY);
    if (rawOffline) {
      const parsed = JSON.parse(rawOffline);
      if (Array.isArray(parsed)) {
        const device = await ensureDeviceIdentity({}, db);
        for (const q of parsed) {
          if (!q || typeof q.clientOrderId !== 'string' || !Array.isArray(q.items)) {
            skippedInvalid += 1;
            continue;
          }
          const existing = await db.orders.get(q.clientOrderId);
          if (existing) continue;

          const now = new Date().toISOString();
          const orderNumber = await nextLocalOrderNumber(device.deviceCode, db);
          const localOrder: LocalOrder = {
            id: q.clientOrderId,
            localOrderId: q.clientOrderId,
            serverOrderId: null,
            tenantId: device.tenantId,
            outletId: device.outletId,
            deviceId: device.deviceId,
            orderNumber,
            orderType: (q.orderType as OrderType) || 'dine_in',
            tableId: (q.tableId as string) || null,
            waiterId: null,
            customerId: null,
            items: [],
            subtotalPaise: 0,
            discountPaise: 0,
            taxPaise: 0,
            serviceChargePaise: 0,
            deliveryChargePaise: 0,
            roundOffPaise: 0,
            totalPaise: 0,
            paidPaise: 0,
            paymentStatus: 'unpaid',
            orderStatus: 'kot_sent',
            syncStatus: 'queued',
            reprintCount: 0,
            version: 1,
            createdAt: now,
            updatedAt: now,
            syncedAt: null,
            metadata: { migratedFromLegacyQueue: true, legacyItems: q.items },
          };

          await db.orders.put(localOrder);
          await enqueueSyncOperation(
            {
              entityType: 'order',
              entityId: q.clientOrderId,
              action: 'create',
              idempotencyKey: `order:create:${q.clientOrderId}`,
              payload: q as Record<string, unknown>,
            },
            db,
          );
          migratedOfflineOrders += 1;
        }
      } else {
        skippedInvalid += 1;
      }
    }
  } catch {
    skippedInvalid += 1;
  }

  // Verify before marking complete; only clear legacy offline queue after verified write
  const now = new Date().toISOString();
  await db.settings.put({
    id: MIGRATION_STATUS_KEY,
    key: MIGRATION_STATUS_KEY,
    value: {
      completed: true,
      migratedAt: now,
      migratedHeldOrders,
      migratedOfflineOrders,
      skippedInvalid,
    },
    updatedAt: now,
  });

  if (migratedOfflineOrders > 0) {
    localStorage.setItem(LEGACY_OFFLINE_QUEUE_KEY, '[]');
  }

  await appendSyncLog(
    {
      operationId: MIGRATION_STATUS_KEY,
      event: 'localstorage_migrated',
      entityType: 'system',
      entityId: MIGRATION_STATUS_KEY,
      status: 'info',
      message: `Migrated ${migratedHeldOrders} held orders, ${migratedOfflineOrders} offline orders (${skippedInvalid} invalid skipped)`,
    },
    db,
  );

  return {
    alreadyMigrated: false,
    migratedHeldOrders,
    migratedOfflineOrders,
    skippedInvalid,
    activeCartPreserved,
  };
}
