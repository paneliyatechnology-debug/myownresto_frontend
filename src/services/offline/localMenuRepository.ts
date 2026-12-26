import type { AreaInfo, Category, MenuItem, TableInfo } from '../../types/pos';
import { localDb, type PosLocalDatabase } from './localDatabase';
import { enqueueSyncOperation } from './syncQueueRepository';
import type {
  AreaCacheItem,
  CategoryCacheItem,
  CustomerCacheItem,
  MenuCacheItem,
  TableCacheItem,
} from './syncTypes';

const DEFAULT_STALE_THRESHOLD_MS = 60 * 60 * 1000; // 1 hour

export interface CachedMenuSnapshot {
  imageRevision?: string;
  categories: Category[];
  items: MenuItem[];
  version: number;
  lastUpdatedAt: string | null;
  isStale: boolean;
}

export interface CachedTableSnapshot {
  areas: AreaInfo[];
  tables: TableInfo[];
  version: number;
  lastUpdatedAt: string | null;
  isStale: boolean;
}

export async function saveMenuCache(
  outletId: string,
  categories: Category[],
  items: MenuItem[],
  version = 1,
  db: PosLocalDatabase = localDb,
  imageRevision?: string,
): Promise<void> {
  await db.isReady();
  const now = new Date().toISOString();

  const catRecords: CategoryCacheItem[] = categories.map((c) => ({
    ...c,
    outletId,
    updatedAt: now,
  }));

  const itemRecords: MenuCacheItem[] = items.map((i) => ({
    id: i.id,
    outletId,
    categoryId: i.categoryId,
    name: i.name,
    pricePaise: i.basePricePaise,
    taxConfig: {
      gstRate: i.gstRate,
      gstMode: i.gstMode,
      hsnCode: i.hsnCode,
    },
    variants: i.variants,
    modifiers: i.addons,
    availability: i.isAvailable,
    dineInAvailable: i.dineInAvailable,
    takeawayAvailable: i.takeawayAvailable,
    dietaryType: i.dietaryType,
    kitchenStation: i.kitchenStation,
    barcode: i.barcode,
    description: i.description,
    imageUrl: i.imageUrl,
    version,
    updatedAt: now,
  }));

  await db.transaction('rw', db.categoryCache, db.menuCache, db.settings, async () => {
    await db.categoryCache.where('outletId').equals(outletId).delete();
    await db.menuCache.where('outletId').equals(outletId).delete();
    if (catRecords.length > 0) await db.categoryCache.bulkPut(catRecords);
    if (itemRecords.length > 0) await db.menuCache.bulkPut(itemRecords);
    await db.settings.put({
      id: `menu_cache_meta:${outletId}`,
      key: `menu_cache_meta:${outletId}`,
      value: { version, lastUpdatedAt: now, imageRevision, itemCount: items.length },
      updatedAt: now,
    });
  });
}

export async function loadMenuCache(
  outletId: string,
  staleThresholdMs: number = DEFAULT_STALE_THRESHOLD_MS,
  db: PosLocalDatabase = localDb,
): Promise<CachedMenuSnapshot> {
  await db.isReady();
  const [cats, rawItems, meta] = await Promise.all([
    db.categoryCache.where('outletId').equals(outletId).toArray(),
    db.menuCache.where('outletId').equals(outletId).toArray(),
    db.settings.where('key').equals(`menu_cache_meta:${outletId}`).first(),
  ]);

  // Fallback to any cached outlet items if outletId wasn't matched yet
  const finalCats = cats.length > 0 ? cats : await db.categoryCache.toArray();
  const finalItems = rawItems.length > 0 ? rawItems : await db.menuCache.toArray();

  const items: MenuItem[] = finalItems.map((m) => ({
    id: m.id,
    categoryId: m.categoryId,
    name: m.name,
    description: m.description,
    dietaryType: m.dietaryType,
    basePricePaise: m.pricePaise,
    gstRate: m.taxConfig.gstRate,
    gstMode: m.taxConfig.gstMode,
    hsnCode: m.taxConfig.hsnCode,
    barcode: m.barcode,
    imageUrl: m.imageUrl,
    kitchenStation: m.kitchenStation,
    isAvailable: m.availability,
    dineInAvailable: m.dineInAvailable,
    takeawayAvailable: m.takeawayAvailable,
    variants: m.variants,
    addons: m.modifiers,
  }));

  const metaVal = (meta?.value as { imageRevision?: string; itemCount?: number; version?: number; lastUpdatedAt?: string } | undefined) || {};
  const lastUpdatedAt = metaVal.lastUpdatedAt ?? finalItems[0]?.updatedAt ?? null;
  const isStale =
    !lastUpdatedAt || Date.now() - new Date(lastUpdatedAt).getTime() > staleThresholdMs;

  return {
    imageRevision: rawItems.length && rawItems.length === metaVal.itemCount ? metaVal.imageRevision : undefined,
    categories: finalCats.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    items,
    version: metaVal.version ?? finalItems[0]?.version ?? 0,
    lastUpdatedAt,
    isStale,
  };
}

export async function saveTableCache(
  outletId: string,
  areas: AreaInfo[],
  tables: TableInfo[],
  version = 1,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  const now = new Date().toISOString();

  const areaRecords: AreaCacheItem[] = areas.map((a) => ({
    ...a,
    outletId,
    updatedAt: now,
  }));

  const tableRecords: TableCacheItem[] = tables.map((t) => ({
    id: t.id,
    outletId,
    floorId: t.areaId || 'default',
    code: t.code,
    name: t.name,
    capacity: t.capacity,
    status: t.status,
    activeOrderId: t.activeOrderId ?? null,
    version,
    updatedAt: now,
  }));

  await db.transaction('rw', db.areaCache, db.tableCache, db.settings, async () => {
    await db.areaCache.where('outletId').equals(outletId).delete();
    await db.tableCache.where('outletId').equals(outletId).delete();
    if (areaRecords.length > 0) await db.areaCache.bulkPut(areaRecords);
    if (tableRecords.length > 0) await db.tableCache.bulkPut(tableRecords);
    await db.settings.put({
      id: `table_cache_meta:${outletId}`,
      key: `table_cache_meta:${outletId}`,
      value: { version, lastUpdatedAt: now },
      updatedAt: now,
    });
  });
}

export async function loadTableCache(
  outletId: string,
  staleThresholdMs: number = DEFAULT_STALE_THRESHOLD_MS,
  db: PosLocalDatabase = localDb,
): Promise<CachedTableSnapshot> {
  await db.isReady();
  const [areas, rawTables, meta] = await Promise.all([
    db.areaCache.where('outletId').equals(outletId).toArray(),
    db.tableCache.where('outletId').equals(outletId).toArray(),
    db.settings.where('key').equals(`table_cache_meta:${outletId}`).first(),
  ]);

  const finalAreas = areas.length > 0 ? areas : await db.areaCache.toArray();
  const finalTables = rawTables.length > 0 ? rawTables : await db.tableCache.toArray();

  const tables: TableInfo[] = finalTables.map((t) => ({
    id: t.id,
    areaId: t.floorId === 'default' ? undefined : t.floorId,
    code: t.code,
    name: t.name,
    capacity: t.capacity,
    status: t.status,
    activeOrderId: t.activeOrderId ?? null,
  }));

  const metaVal = (meta?.value as { version?: number; lastUpdatedAt?: string } | undefined) || {};
  const lastUpdatedAt = metaVal.lastUpdatedAt ?? finalTables[0]?.updatedAt ?? null;
  const isStale =
    !lastUpdatedAt || Date.now() - new Date(lastUpdatedAt).getTime() > staleThresholdMs;

  return {
    areas: finalAreas,
    tables,
    version: metaVal.version ?? finalTables[0]?.version ?? 0,
    lastUpdatedAt,
    isStale,
  };
}

export async function updateLocalTableStatus(
  tableId: string,
  status: TableInfo['status'],
  activeOrderId: string | null,
  enqueueSync = true,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  const table = await db.tableCache.get(tableId);
  if (!table) return;
  const now = new Date().toISOString();
  await db.tableCache.update(tableId, {
    status,
    activeOrderId,
    version: table.version + 1,
    updatedAt: now,
  });

  if (enqueueSync) {
    await enqueueSyncOperation(
      {
        entityType: 'table',
        entityId: tableId,
        action: 'status',
        idempotencyKey: `table:status:${tableId}:${status}:${activeOrderId || 'none'}`,
        payload: { tableId, status, activeOrderId, expectedVersion: table.version },
      },
      db,
    );
  }
}

export async function cacheCustomer(
  customer: { customerId?: string; name: string; phone: string },
  db: PosLocalDatabase = localDb,
): Promise<CustomerCacheItem | null> {
  if (!customer.phone.trim() && !customer.name.trim()) return null;
  await db.isReady();
  const id = customer.customerId || customer.phone || crypto.randomUUID();
  const entry: CustomerCacheItem = {
    id,
    customerId: id,
    name: customer.name.trim(),
    phone: customer.phone.trim(),
    cachedAt: new Date().toISOString(),
  };
  await db.customerCache.put(entry);
  return entry;
}

export async function searchCachedCustomers(
  query: string,
  db: PosLocalDatabase = localDb,
): Promise<CustomerCacheItem[]> {
  await db.isReady();
  const q = query.trim().toLowerCase();
  const all = await db.customerCache.toArray();
  if (!q) return all.slice(0, 20);
  return all.filter(
    (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q),
  );
}
