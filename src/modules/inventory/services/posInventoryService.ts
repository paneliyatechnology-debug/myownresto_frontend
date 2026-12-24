import type { CartLine } from '../../../types/pos';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { getOutletInventoryPolicy } from '../repositories/inventoryRepository';
import type { PosConsumptionRecord } from '../types/inventory';
import { consumeFromBatches } from './batchService';
import { computeEffectiveIngredientBaseQty } from './foodCostService';
import { getActiveRecipeForMenuItem } from './recipeService';
import { recordStockMovement } from './stockLedgerService';
import { roundQty } from './unitConversionService';

function hashCartItems(items: CartLine[]): string {
  return items
    .map((i) => `${i.item.id}:${i.quantity}`)
    .sort()
    .join('|');
}

/**
 * Deducts inventory for a completed/billed POS order.
 * - Idempotent via `pos:consume:<orderId>` (prevents duplicate deduction).
 * - If order items changed since last consumption, reverses previous and re-consumes.
 * - Uses FIFO/FEFO batch allocation when batches exist.
 */
export async function consumeInventoryForOrder(
  params: {
    orderId: string;
    outletId?: string;
    items: CartLine[];
    userId?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<{
  skipped: boolean;
  warnings: string[];
  record?: PosConsumptionRecord;
}> {
  await db.isReady();
  const outletId = params.outletId || 'default-outlet';
  const opId = `pos:consume:${params.orderId}`;
  const itemsHash = hashCartItems(params.items);

  const existing = await db.invConsumptionLogs.get(opId);
  if (existing && existing.status === 'consumed' && existing.itemsHash === itemsHash) {
    return { skipped: true, warnings: [], record: existing };
  }

  // If order was modified after prior consumption, reverse first before re-consuming
  if (existing && existing.status === 'consumed' && existing.itemsHash !== itemsHash) {
    await reverseInventoryForOrder(
      { orderId: params.orderId, outletId, reason: 'Order modified reconciliation', userId: params.userId },
      db,
    );
  }

  const [ingredients, units] = await Promise.all([
    db.invIngredients.toArray(),
    db.invUnits.toArray(),
  ]);
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const unitMap = new Map(units.map((u) => [u.id, u]));

  // Aggregate required base quantity per ingredient across all sold menu items
  const requiredByIngredient = new Map<string, number>();

  for (const line of params.items) {
    const recipe = await getActiveRecipeForMenuItem(line.item.id, db, outletId);
    if (!recipe) continue;

    const servingRatio = line.quantity / Math.max(1, recipe.yieldServings);
    for (const rLine of recipe.lines) {
      if (rLine.isOptional) continue;
      let ing = ingMap.get(rLine.ingredientId);
      if (!ing) continue;
      if (ing.currentStock <= 0 && rLine.substituteIngredientId) {
        const sub = ingMap.get(rLine.substituteIngredientId);
        if (sub && sub.currentStock > 0) ing = sub;
      }

      const { effectiveQtyWithLoss } = computeEffectiveIngredientBaseQty(rLine, ing, unitMap);
      const qtyForOrder = roundQty(effectiveQtyWithLoss * servingRatio);
      requiredByIngredient.set(
        ing.id,
        roundQty((requiredByIngredient.get(ing.id) || 0) + qtyForOrder),
      );
    }
  }

  const warnings: string[] = [];
  const movements: PosConsumptionRecord['movements'] = [];

  await db.transaction(
    'rw',
    [db.invIngredients, db.invBatches, db.invStockLedger, db.invConsumptionLogs, db.settings],
    async () => {
      for (const [ingredientId, qtyBase] of requiredByIngredient.entries()) {
        if (qtyBase <= 0) continue;
        const ing = ingMap.get(ingredientId)!;

        // Allocate from non-expired batches if batch/expiry tracking is used
        let batchId: string | undefined;
        let costPerUnitPaise = ing.costPerBaseUnitPaise;
        let batchAllocations: Array<{ batchId: string; quantityConsumed: number }> | undefined;
        if (ing.trackingMode !== 'standard') {
          const allocs = await consumeFromBatches(
            {
              ingredientId,
              outletId,
              quantityBase: qtyBase,
              trackingMode: ing.trackingMode,
            },
            db,
          );
          if (allocs.length > 0) {
            batchId = allocs[0].batchId;
            batchAllocations = allocs.map((a) => ({
              batchId: a.batchId,
              quantityConsumed: a.quantityConsumed,
            }));
            const totalCost = allocs.reduce((s, a) => s + a.quantityConsumed * a.unitCostPaise, 0);
            const totalAlloc = allocs.reduce((s, a) => s + a.quantityConsumed, 0);
            if (totalAlloc > 0) {
              costPerUnitPaise = Math.round(totalCost / totalAlloc);
            }
          }
        }

        const res = await recordStockMovement(
          {
            operationId: `${opId}:${ingredientId}`,
            ingredientId,
            outletId,
            batchId,
            movementType: 'sale_consumption',
            quantityDelta: -qtyBase,
            costPerUnitPaise,
            referenceType: 'pos_order',
            referenceId: params.orderId,
            reason: `POS sale consumption (${params.orderId})`,
            userId: params.userId,
          },
          db,
        );
        if (res.warning) warnings.push(res.warning);
        movements.push({
          ingredientId,
          quantityBase: qtyBase,
          costPaise: res.entry.totalValuePaise,
          batchAllocations,
        });
      }

      const now = new Date().toISOString();
      const record: PosConsumptionRecord = {
        id: opId,
        orderId: params.orderId,
        outletId,
        status: 'consumed',
        itemsHash,
        movements,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      await db.invConsumptionLogs.put(record);
    },
  );

  const savedRecord = await db.invConsumptionLogs.get(opId);
  return { skipped: false, warnings, record: savedRecord };
}

/**
 * Reverses inventory consumption when an order is cancelled/voided,
 * or applies refund policy (`discard` vs `return_to_stock`).
 */
export async function reverseInventoryForOrder(
  params: {
    orderId: string;
    outletId?: string;
    isRefund?: boolean;
    reason?: string;
    userId?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<{ reversed: boolean; skippedReason?: string }> {
  await db.isReady();
  const outletId = params.outletId || 'default-outlet';
  const opId = `pos:consume:${params.orderId}`;
  const existing = await db.invConsumptionLogs.get(opId);

  if (!existing || existing.status === 'reversed') {
    return { reversed: false, skippedReason: 'No active consumption to reverse' };
  }

  if (params.isRefund) {
    const policy = await getOutletInventoryPolicy(outletId, db);
    if (policy.refundInventoryPolicy === 'discard') {
      return { reversed: false, skippedReason: 'Outlet refund policy is discard (no return to stock)' };
    }
  }

  await db.transaction(
    'rw',
    [db.invIngredients, db.invBatches, db.invStockLedger, db.invConsumptionLogs, db.settings],
    async () => {
      for (const m of existing.movements) {
        if (m.batchAllocations && m.batchAllocations.length > 0) {
          for (const alloc of m.batchAllocations) {
            const batch = await db.invBatches.get(alloc.batchId);
            if (batch) {
              await db.invBatches.update(alloc.batchId, {
                remainingQuantity: roundQty(batch.remainingQuantity + alloc.quantityConsumed),
              });
            }
          }
        }

        await recordStockMovement(
          {
            operationId: `pos:reverse:${params.orderId}:${m.ingredientId}:${existing.updatedAt}`,
            ingredientId: m.ingredientId,
            outletId,
            batchId: m.batchAllocations?.[0]?.batchId,
            movementType: params.isRefund ? 'return' : 'reversal',
            quantityDelta: m.quantityBase,
            referenceType: 'pos_order',
            referenceId: params.orderId,
            reason: params.reason || (params.isRefund ? 'Refund return to stock' : 'Order cancelled reversal'),
            userId: params.userId,
          },
          db,
        );
      }

      await db.invConsumptionLogs.update(opId, {
        status: 'reversed',
        updatedAt: new Date().toISOString(),
      });
    },
  );
  return { reversed: true };
}
