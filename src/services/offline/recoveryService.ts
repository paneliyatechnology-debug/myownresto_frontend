import { ensureDeviceIdentity, type DeviceInitOptions } from './deviceIdentity';
import { localDb, type PosLocalDatabase } from './localDatabase';
import {
  loadMenuCache,
  loadTableCache,
  type CachedMenuSnapshot,
  type CachedTableSnapshot,
} from './localMenuRepository';
import { getActiveLocalOrders, getHeldOrdersLocal } from './localOrderRepository';
import { getAllLocalPayments } from './localPaymentRepository';
import { getAllLocalKots } from './localKotRepository';
import { migrateLegacyLocalStorage, type MigrationResult } from './localStorageMigration';
import { recoverStuckProcessingOperations } from './syncQueueRepository';
import type {
  DeviceInfo,
  LocalKotTicket,
  LocalOrder,
  LocalPayment,
  StoredHeldOrder,
} from './syncTypes';

export interface StartupRecoveryState {
  device: DeviceInfo;
  dbReady: boolean;
  migration: MigrationResult;
  recoveredProcessingOps: number;
  menuCache: CachedMenuSnapshot;
  tableCache: CachedTableSnapshot;
  activeOrders: LocalOrder[];
  heldOrders: StoredHeldOrder[];
  pendingKots: LocalKotTicket[];
  localPayments: LocalPayment[];
}

/**
 * Full startup recovery workflow:
 * Load device -> Open DB -> Run localStorage migration -> Recover stuck sync ops ->
 * Load menu/table caches -> Restore active orders, held orders, pending KOTs, and payments.
 */
export async function runStartupRecovery(
  deviceOptions: DeviceInitOptions = {},
  db: PosLocalDatabase = localDb,
): Promise<StartupRecoveryState> {
  const dbReady = await db.isReady();
  const device = await ensureDeviceIdentity(deviceOptions, db);
  const migration = await migrateLegacyLocalStorage(db);
  const recoveredProcessingOps = await recoverStuckProcessingOperations(db);

  const [menuCache, tableCache, activeOrders, heldOrders, allKots, localPayments] =
    await Promise.all([
      loadMenuCache(device.outletId, undefined, db),
      loadTableCache(device.outletId, undefined, db),
      getActiveLocalOrders(db),
      getHeldOrdersLocal(db),
      getAllLocalKots(db),
      getAllLocalPayments(db),
    ]);

  const pendingKots = allKots.filter((k) => k.syncStatus !== 'synced');

  return {
    device,
    dbReady,
    migration,
    recoveredProcessingOps,
    menuCache,
    tableCache,
    activeOrders,
    heldOrders,
    pendingKots,
    localPayments,
  };
}
