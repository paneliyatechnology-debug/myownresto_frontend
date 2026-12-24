import { localDb, type PosLocalDatabase } from './localDatabase';
import type { SyncEntityType, SyncLogEntry } from './syncTypes';

export async function appendSyncLog(
  entry: Omit<SyncLogEntry, 'id' | 'createdAt'>,
  db: PosLocalDatabase = localDb,
): Promise<SyncLogEntry> {
  await db.isReady();
  const full: SyncLogEntry = {
    id: crypto.randomUUID(),
    ...entry,
    createdAt: new Date().toISOString(),
  };
  await db.syncLogs.put(full);
  return full;
}

export async function getRecentSyncLogs(
  limit = 50,
  db: PosLocalDatabase = localDb,
): Promise<SyncLogEntry[]> {
  await db.isReady();
  return db.syncLogs.orderBy('createdAt').reverse().limit(limit).toArray();
}
