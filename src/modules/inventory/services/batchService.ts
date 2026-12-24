import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { InventoryBatch, TrackingMode } from '../types/inventory';
import { roundQty } from './unitConversionService';

export async function createBatch(
  input: Omit<InventoryBatch, 'id' | 'createdAt' | 'remainingQuantity'> & {
    remainingQuantity?: number;
  },
  db: PosLocalDatabase = localDb,
): Promise<InventoryBatch> {
  await db.isReady();
  const batch: InventoryBatch = {
    ...input,
    id: crypto.randomUUID(),
    remainingQuantity: roundQty(input.remainingQuantity ?? input.quantity),
    createdAt: new Date().toISOString(),
  };
  await db.invBatches.put(batch);
  return batch;
}

export function isBatchExpired(batch: Pick<InventoryBatch, 'expiryDate'>, nowDate = new Date()): boolean {
  if (!batch.expiryDate) return false;
  return new Date(batch.expiryDate).getTime() < nowDate.setHours(0, 0, 0, 0);
}

/**
 * Selects and consumes batches using FIFO (default) or FEFO (for expiry/batch_expiry tracking).
 * Never consumes expired batches.
 */
export async function consumeFromBatches(
  params: {
    ingredientId: string;
    outletId: string;
    quantityBase: number;
    trackingMode: TrackingMode;
    now?: Date;
  },
  db: PosLocalDatabase = localDb,
): Promise<Array<{ batchId: string; quantityConsumed: number; unitCostPaise: number }>> {
  await db.isReady();
  const now = params.now ?? new Date();
  const allBatches = await db.invBatches
    .where('ingredientId')
    .equals(params.ingredientId)
    .toArray();

  const eligible = allBatches.filter(
    (b) =>
      b.outletId === params.outletId &&
      b.remainingQuantity > 0 &&
      !isBatchExpired(b, new Date(now)),
  );

  const useFefo =
    params.trackingMode === 'expiry' || params.trackingMode === 'batch_expiry';

  eligible.sort((a, b) => {
    if (useFefo) {
      const expA = a.expiryDate ? new Date(a.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
      const expB = b.expiryDate ? new Date(b.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
      if (expA !== expB) return expA - expB;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });

  let remaining = roundQty(params.quantityBase);
  const allocations: Array<{ batchId: string; quantityConsumed: number; unitCostPaise: number }> = [];

  for (const batch of eligible) {
    if (remaining <= 0) break;
    const take = roundQty(Math.min(batch.remainingQuantity, remaining));
    if (take <= 0) continue;
    await db.invBatches.update(batch.id, {
      remainingQuantity: roundQty(batch.remainingQuantity - take),
    });
    allocations.push({
      batchId: batch.id,
      quantityConsumed: take,
      unitCostPaise: batch.unitCostPaise,
    });
    remaining = roundQty(remaining - take);
  }

  return allocations;
}

export async function listBatches(
  ingredientId?: string,
  db: PosLocalDatabase = localDb,
): Promise<InventoryBatch[]> {
  await db.isReady();
  if (ingredientId) {
    return db.invBatches.where('ingredientId').equals(ingredientId).toArray();
  }
  return db.invBatches.orderBy('createdAt').reverse().toArray();
}
