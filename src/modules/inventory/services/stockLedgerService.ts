import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { getOutletInventoryPolicy } from '../repositories/inventoryRepository';
import type { StockLedgerEntry, StockMovementType } from '../types/inventory';
import { roundQty } from './unitConversionService';

export interface RecordStockMovementInput {
  operationId: string;
  ingredientId: string;
  outletId?: string;
  location?: string;
  batchId?: string;
  movementType: StockMovementType;
  quantityDelta: number; // positive = in, negative = out
  costPerUnitPaise?: number;
  referenceType: string;
  referenceId: string;
  reason: string;
  userId?: string;
}

/**
 * Immutable Stock Ledger.
 * - Never updates or deletes existing ledger rows.
 * - Idempotent via unique `operationId`.
 * - Enforces outlet negative stock policy ('strict' | 'warning' | 'allow').
 */
export async function recordStockMovement(
  input: RecordStockMovementInput,
  db: PosLocalDatabase = localDb,
): Promise<{ entry: StockLedgerEntry; warning?: string }> {
  await db.isReady();
  return db.transaction('rw', [db.invIngredients, db.invStockLedger, db.settings], async () => {
    const existing = await db.invStockLedger.where('operationId').equals(input.operationId).first();
    if (existing) {
      return { entry: existing };
    }

    const ingredient = await db.invIngredients.get(input.ingredientId);
    if (!ingredient) {
      throw new Error(`Ingredient ${input.ingredientId} not found`);
    }

    const outletId = input.outletId || ingredient.outletId || 'default-outlet';
    if (ingredient.outletId && ingredient.outletId !== outletId) throw new Error('Ingredient belongs to another outlet');
    if (!Number.isFinite(input.quantityDelta)) throw new Error('Invalid movement quantity');
    const policy = await getOutletInventoryPolicy(outletId, db);
    const delta = roundQty(input.quantityDelta);
    const nextBalance = roundQty(ingredient.currentStock + delta);

    let warning: string | undefined;
    if (nextBalance < 0) {
      if (policy.negativeStockPolicy === 'strict') {
        throw new Error(
          `Insufficient stock for ${ingredient.name}: available ${ingredient.currentStock}, requested ${Math.abs(delta)}`,
        );
      }
      if (policy.negativeStockPolicy === 'warning') {
        warning = `Negative stock warning for ${ingredient.name} (new balance: ${nextBalance})`;
      }
    }

    const costPerUnitPaise = input.costPerUnitPaise ?? ingredient.costPerBaseUnitPaise;
    const totalValuePaise = Math.round(Math.abs(delta) * costPerUnitPaise);
    const now = new Date().toISOString();

    const entry: StockLedgerEntry = {
      cloudPending: true,
      id: crypto.randomUUID(),
      operationId: input.operationId,
      ingredientId: ingredient.id,
      outletId,
      location: input.location || ingredient.storageLocation || 'Main Store',
      batchId: input.batchId,
      movementType: input.movementType,
      quantityDelta: delta,
      unitId: ingredient.baseUnitId,
      costPerUnitPaise,
      totalValuePaise,
      balanceAfter: nextBalance,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      reason: input.reason,
      userId: input.userId || 'pos-user',
      createdAt: now,
    };

    await db.invStockLedger.put(entry);
    await db.invIngredients.update(ingredient.id, {
      currentStock: nextBalance,
      updatedAt: now,
    });

    return { entry, warning };
  });
}

export async function listStockLedger(
  filters: {
    ingredientId?: string;
    movementType?: StockMovementType;
    outletId?: string;
  } = {},
  db: PosLocalDatabase = localDb,
): Promise<StockLedgerEntry[]> {
  await db.isReady();
  let rows = await db.invStockLedger.orderBy('createdAt').reverse().toArray();
  if (filters.ingredientId) {
    rows = rows.filter((r) => r.ingredientId === filters.ingredientId);
  }
  if (filters.movementType) {
    rows = rows.filter((r) => r.movementType === filters.movementType);
  }
  if (filters.outletId) {
    rows = rows.filter((r) => r.outletId === filters.outletId);
  }
  return rows;
}

export async function reconcileBalanceFromLedger(
  ingredientId: string,
  db: PosLocalDatabase = localDb,
): Promise<number> {
  await db.isReady();
  const entries = await db.invStockLedger.where('ingredientId').equals(ingredientId).toArray();
  return roundQty(entries.reduce((sum, e) => sum + e.quantityDelta, 0));
}
