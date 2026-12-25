import { activeOutletId, apiAction, apiFetch, getSessionUser } from '../../../api/client';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { Ingredient } from '../types/inventory';
import { roundQty } from './unitConversionService';

interface StockRow {
  counted?: boolean;
  id: string;
  outletId: string;
  sku: string | null;
  name: string;
  unit: string;
  costPerUnitPaise: number;
  reorderLevel: number;
  balance: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const running = new Map<string, Promise<void>>();

export function refreshOutletStock(outletId: string) {
  const user = getSessionUser();
  if (!navigator.onLine || !user?.permissions.includes('manage_stock') || activeOutletId(user) !== outletId) {
    return Promise.resolve();
  }
  const key = user.id + '/' + outletId;
  let task = running.get(key);
  if (!task) {
    task = syncStockBatch(outletId, localDb).finally(() => running.delete(key));
    running.set(key, task);
  }
  return task;
}

export async function syncStockBatch(outletId: string, db: PosLocalDatabase) {
  const [items, entries] = await Promise.all([
    db.invIngredients.where('outletId').equals(outletId).toArray(),
    db.invStockLedger.where('outletId').equals(outletId).filter(e => !!e.cloudPending && uuid.test(e.ingredientId)).toArray(),
  ]);
  // Legacy device-only IDs are left untouched to avoid duplicating opening stock.
  const pending = items.filter((i) => i.cloudPending && uuid.test(i.id));
  const ingredients = pending.map((i) => ({
    id: i.id, name: i.name, sku: i.sku, unit: i.baseUnitId.replace(/^unit-/, ''),
    costPerUnitPaise: i.costPerBaseUnitPaise, reorderLevel: Math.round(i.reorderLevel), isActive: i.status !== 'archived',
  }));
  const movements = entries.map((e) => ({
    id: e.id, ingredientId: e.ingredientId, movementType: e.movementType, deltaQty: e.quantityDelta,
    referenceId: e.referenceId, reason: e.reason,
  }));
  const headers = { 'X-Outlet-Id': outletId };
  let rows: StockRow[] = [];
  if (!ingredients.length && !movements.length) {
    rows = await apiFetch<StockRow[]>('/api/v1/inventory/ingredients', { headers });
  } else {
    do {
      const batch = { outletId, ingredients: ingredients.splice(0, 500), movements: ingredients.length ? [] : movements.splice(0, 1000) };
      const options = { method: 'POST' as const, headers, body: JSON.stringify(batch) };
      // Only the last batch needs the reconciled balances.
      if (ingredients.length || movements.length) await apiAction('/api/v1/inventory/sync', options);
      else rows = await apiFetch<StockRow[]>('/api/v1/inventory/sync', options);
    } while (ingredients.length || movements.length);
  }
  if (rows.some((row) => row.outletId !== outletId)) throw new Error('Unexpected stock outlet');
  const previous = new Map(items.map((item) => [item.id, item]));
  await db.transaction('rw', db.invIngredients, db.invStockLedger, async () => {
    const current = await db.invIngredients.bulkGet(rows.map((row) => row.id));
    const updated = rows.map((row, index): Ingredient => {
      const item = current[index];
      const sent = previous.get(row.id);
      // A sale or edit may have been saved locally during the network request.
      if (item && item.updatedAt !== sent?.updatedAt) return item;
      const baseUnitId = 'unit-' + row.unit;
      return {
        categoryId: 'cat-dry', purchaseUnitId: baseUnitId, conversionFactor: 1, reservedStock: 0,
        minimumStock: 0, maximumStock: 0, taxRatePct: 0, storageLocation: 'Main Store', trackingMode: 'standard',
        ...item, id: row.id, outletId, name: row.name, sku: row.sku || item?.sku || row.id.slice(0, 8),
        baseUnitId, costPerBaseUnitPaise: row.costPerUnitPaise, reorderLevel: row.reorderLevel,
        counted: row.counted, currentStock: roundQty(row.balance), status: row.isActive === false ? 'archived' : 'active',
        createdAt: row.createdAt, updatedAt: row.updatedAt, cloudPending: false,
      };
    });
    await db.invIngredients.bulkPut(updated);
    if (entries.length) await db.invStockLedger.bulkPut(entries.map((entry) => ({ ...entry, cloudPending: false })));
  });
}
