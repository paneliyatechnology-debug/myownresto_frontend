import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { ensureInventoryDefaults } from '../repositories/inventoryRepository';
import type { InventoryUnit, UnitDimension } from '../types/inventory';

const SCALE = 1_000_000;

export function roundQty(value: number): number {
  return Math.round(value * SCALE) / SCALE;
}

/**
 * Deterministic unit conversion. Throws if dimensions are incompatible.
 */
export function convertUnitQuantity(
  quantity: number,
  fromUnit: Pick<InventoryUnit, 'code' | 'dimension' | 'toBaseFactor'>,
  toUnit: Pick<InventoryUnit, 'code' | 'dimension' | 'toBaseFactor'>,
): number {
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error('Quantity must be a non-negative finite number');
  }
  if (fromUnit.code === toUnit.code) {
    return roundQty(quantity);
  }
  if (fromUnit.dimension !== toUnit.dimension) {
    throw new Error(
      `Incompatible unit dimensions: cannot convert ${fromUnit.code} (${fromUnit.dimension}) to ${toUnit.code} (${toUnit.dimension})`,
    );
  }
  if (fromUnit.toBaseFactor <= 0 || toUnit.toBaseFactor <= 0) {
    throw new Error('Unit conversion factors must be positive');
  }
  const inBase = quantity * fromUnit.toBaseFactor;
  return roundQty(inBase / toUnit.toBaseFactor);
}

export async function listUnits(db: PosLocalDatabase = localDb): Promise<InventoryUnit[]> {
  await ensureInventoryDefaults(db);
  return db.invUnits.toArray();
}

export async function createCustomUnit(
  input: {
    code: string;
    name: string;
    dimension: UnitDimension;
    toBaseFactor: number;
  },
  db: PosLocalDatabase = localDb,
): Promise<InventoryUnit> {
  await ensureInventoryDefaults(db);
  const code = input.code.trim().toLowerCase();
  if (!code || !input.name.trim()) {
    throw new Error('Unit code and name are required');
  }
  if (input.toBaseFactor <= 0) {
    throw new Error('Conversion factor must be greater than 0');
  }
  const existing = await db.invUnits.where('code').equals(code).first();
  if (existing) {
    throw new Error(`Unit code "${code}" already exists`);
  }
  const unit: InventoryUnit = {
    id: `unit-${code}-${crypto.randomUUID().slice(0, 6)}`,
    code,
    name: input.name.trim(),
    dimension: input.dimension,
    toBaseFactor: input.toBaseFactor,
    isBase: false,
    isCustom: true,
    createdAt: new Date().toISOString(),
  };
  await db.invUnits.put(unit);
  return unit;
}
