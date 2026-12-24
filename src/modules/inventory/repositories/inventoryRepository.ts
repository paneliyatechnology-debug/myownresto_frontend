import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type {
  InventoryCategory,
  InventoryUnit,
  OutletInventoryPolicy,
} from '../types/inventory';

const DEFAULT_UNITS: Omit<InventoryUnit, 'createdAt'>[] = [
  { id: 'unit-mg', code: 'mg', name: 'Milligram', dimension: 'weight', toBaseFactor: 0.001, isBase: false },
  { id: 'unit-g', code: 'g', name: 'Gram', dimension: 'weight', toBaseFactor: 1, isBase: true },
  { id: 'unit-kg', code: 'kg', name: 'Kilogram', dimension: 'weight', toBaseFactor: 1000, isBase: false },
  { id: 'unit-ml', code: 'ml', name: 'Millilitre', dimension: 'volume', toBaseFactor: 1, isBase: true },
  { id: 'unit-l', code: 'l', name: 'Litre', dimension: 'volume', toBaseFactor: 1000, isBase: false },
  { id: 'unit-pcs', code: 'pcs', name: 'Piece', dimension: 'count', toBaseFactor: 1, isBase: true },
  { id: 'unit-pkt', code: 'pkt', name: 'Packet', dimension: 'count', toBaseFactor: 1, isBase: false },
  { id: 'unit-box', code: 'box', name: 'Box', dimension: 'count', toBaseFactor: 1, isBase: false },
  { id: 'unit-btl', code: 'btl', name: 'Bottle', dimension: 'count', toBaseFactor: 1, isBase: false },
  { id: 'unit-doz', code: 'doz', name: 'Dozen', dimension: 'count', toBaseFactor: 12, isBase: false },
];

const DEFAULT_CATEGORIES: Omit<InventoryCategory, 'createdAt'>[] = [
  { id: 'cat-veg', name: 'Vegetables', description: 'Fresh produce and herbs', color: '#10b981', status: 'active' },
  { id: 'cat-dairy', name: 'Dairy', description: 'Milk, paneer, butter, cream', color: '#3b82f6', status: 'active' },
  { id: 'cat-meat', name: 'Meat', description: 'Poultry, mutton, and cuts', color: '#ef4444', status: 'active' },
  { id: 'cat-seafood', name: 'Seafood', description: 'Fish and shellfish', color: '#06b6d4', status: 'active' },
  { id: 'cat-dry', name: 'Dry goods', description: 'Spices, flours, grains, oils', color: '#f59e0b', status: 'active' },
  { id: 'cat-bev', name: 'Beverages', description: 'Soft drinks, syrups, tea, coffee', color: '#8b5cf6', status: 'active' },
  { id: 'cat-pkg', name: 'Packaging', description: 'Containers, bags, cutlery', color: '#64748b', status: 'active' },
  { id: 'cat-clean', name: 'Cleaning supplies', description: 'Sanitizers, detergents', color: '#0ea5e9', status: 'active' },
];

export async function ensureInventoryDefaults(
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  const now = new Date().toISOString();
  const unitCount = await db.invUnits.count();
  if (unitCount === 0) {
    await db.invUnits.bulkPut(DEFAULT_UNITS.map((u) => ({ ...u, createdAt: now })));
  }
  const catCount = await db.invCategories.count();
  if (catCount === 0) {
    await db.invCategories.bulkPut(DEFAULT_CATEGORIES.map((c) => ({ ...c, createdAt: now })));
  }
  if (!await db.invCategories.get('cat-general')) {
    await db.invCategories.put({ id: 'cat-general', name: 'General', description: 'General merchandise', color: '#256551', status: 'active', createdAt: now });
  }
}

export async function getOutletInventoryPolicy(
  outletId = 'default-outlet',
  db: PosLocalDatabase = localDb,
): Promise<OutletInventoryPolicy> {
  await db.isReady();
  const key = `inv_policy:${outletId}`;
  const entry = await db.settings.where('key').equals(key).first();
  if (entry?.value) {
    return entry.value as OutletInventoryPolicy;
  }
  return {
    outletId,
    negativeStockPolicy: 'strict',
    refundInventoryPolicy: 'discard',
    defaultFoodCostTargetPct: 32,
    nearExpiryDays: 7,
  };
}

export async function saveOutletInventoryPolicy(
  policy: OutletInventoryPolicy,
  db: PosLocalDatabase = localDb,
): Promise<OutletInventoryPolicy> {
  await db.isReady();
  const key = `inv_policy:${policy.outletId}`;
  await db.settings.put({
    id: key,
    key,
    value: policy,
    updatedAt: new Date().toISOString(),
  });
  return policy;
}
