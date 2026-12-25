import { transferDestination } from './transferDestination';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type {
  AdjustmentReason,
  StockAdjustment,
  StockTransfer,
  StockTransferLine,
  WastageRecord,
  WastageType,
} from '../types/inventory';
import { consumeFromBatches } from './batchService';
import { recordStockMovement } from './stockLedgerService';
import { convertUnitQuantity, roundQty } from './unitConversionService';

export async function createStockAdjustment(
  input: {
    operationId?: string;
    ingredientId: string;
    countedQty: number;
    expectedStock?: number;
    reason: AdjustmentReason;
    notes?: string;
    approvedBy?: string;
    createdBy?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<StockAdjustment> {
  await db.isReady();
  return db.transaction('rw', [db.invIngredients, db.invStockLedger, db.settings, db.invAdjustments], async () => {
    const operationId = input.operationId || `adj:${input.ingredientId}:${crypto.randomUUID()}`;
    const existing = await db.invAdjustments.where('operationId').equals(operationId).first();
    if (existing) return existing;

    const ing = await db.invIngredients.get(input.ingredientId);
    if (!ing) throw new Error('Ingredient not found');

    const systemQty = ing.currentStock;
    if (input.expectedStock !== undefined && input.expectedStock !== systemQty) {
      throw new Error("Stock changed. Refresh and verify the count before saving.");
    }
    if (!Number.isFinite(input.countedQty) || input.countedQty < 0) throw new Error('Invalid stock count');
    const countedQty = roundQty(input.countedQty);
    const differenceQty = roundQty(countedQty - systemQty);

    const adj: StockAdjustment = {
      id: `adj-${crypto.randomUUID().slice(0, 8)}`,
      operationId,
      ingredientId: ing.id,
      outletId: ing.outletId,
      systemQty,
      countedQty,
      differenceQty,
      reason: input.reason,
      notes: input.notes,
      approvedBy: input.approvedBy,
      createdBy: input.createdBy || 'store-manager',
      createdAt: new Date().toISOString(),
    };

    if (differenceQty !== 0) {
      await recordStockMovement(
        {
          operationId,
          ingredientId: ing.id,
          outletId: ing.outletId,
          movementType: 'stock_adjustment',
          quantityDelta: differenceQty,
          referenceType: 'stock_adjustment',
          referenceId: adj.id,
          reason: `Adjustment (${input.reason}): ${input.notes || ''}`.trim(),
          userId: adj.createdBy,
        },
        db,
      );
    }

    await db.invAdjustments.put(adj);
    return adj;
  });
}

export async function listStockAdjustments(db: PosLocalDatabase = localDb): Promise<StockAdjustment[]> {
  await db.isReady();
  return db.invAdjustments.orderBy('createdAt').reverse().toArray();
}

export async function recordWastage(
  input: {
    operationId?: string;
    ingredientId: string;
    batchId?: string;
    quantity: number;
    unitId: string;
    wastageType: WastageType;
    reason: string;
    userId?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<WastageRecord> {
  await db.isReady();
  return db.transaction('rw', [db.invIngredients, db.invStockLedger, db.settings, db.invBatches, db.invUnits, db.invWastage], async () => {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      throw new Error('Wastage quantity must be greater than zero');
    }
    const operationId = input.operationId || `wastage:${input.ingredientId}:${crypto.randomUUID()}`;
    const existing = await db.invWastage.where('operationId').equals(operationId).first();
    if (existing) return existing;

    const [ing, units] = await Promise.all([
      db.invIngredients.get(input.ingredientId),
      db.invUnits.toArray(),
    ]);
    if (!ing) throw new Error('Ingredient not found');
    const unitMap = new Map(units.map((u) => [u.id, u]));
    const fromUnit = unitMap.get(input.unitId);
    const toUnit = unitMap.get(ing.baseUnitId);
    if (!fromUnit || !toUnit) throw new Error('Invalid unit for wastage');

    const baseQty = convertUnitQuantity(input.quantity, fromUnit, toUnit);
    let batchId = input.batchId;
    if (batchId) {
      const batch = await db.invBatches.get(batchId);
      if (!batch || batch.ingredientId !== ing.id) throw new Error('Invalid ingredient batch');
      if (baseQty > batch.remainingQuantity) throw new Error('Insufficient quantity in selected batch');
      await db.invBatches.update(batch.id, { remainingQuantity: roundQty(batch.remainingQuantity - baseQty) });
    } else if (ing.trackingMode !== 'standard') {
      const allocs = await consumeFromBatches(
        {
          ingredientId: ing.id,
          outletId: ing.outletId,
          quantityBase: baseQty,
          trackingMode: ing.trackingMode,
        },
        db,
      );
      batchId = allocs[0]?.batchId;
    }

    const { entry } = await recordStockMovement(
      {
        operationId,
        ingredientId: ing.id,
        outletId: ing.outletId,
        batchId,
        movementType: 'wastage',
        quantityDelta: -baseQty,
        referenceType: 'wastage',
        referenceId: operationId,
        reason: `Wastage (${input.wastageType}): ${input.reason}`,
        userId: input.userId,
      },
      db,
    );

    const rec: WastageRecord = {
      id: `wst-${crypto.randomUUID().slice(0, 8)}`,
      operationId,
      ingredientId: ing.id,
      outletId: ing.outletId,
      quantity: input.quantity,
      unitId: input.unitId,
      costPaise: entry.totalValuePaise,
      wastageType: input.wastageType,
      reason: input.reason,
      userId: input.userId || 'pos-user',
      createdAt: new Date().toISOString(),
    };
    await db.invWastage.put(rec);
    return rec;
  });
}

export async function listWastageRecords(db: PosLocalDatabase = localDb): Promise<WastageRecord[]> {
  await db.isReady();
  return db.invWastage.orderBy('createdAt').reverse().toArray();
}

export async function createStockTransfer(
  input: {
    sourceOutletId: string;
    destinationOutletId: string;
    lines: Array<Omit<StockTransferLine, 'dispatchedQty' | 'receivedQty'>>;
    notes?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<StockTransfer> {
  await db.isReady();
  if (!input.sourceOutletId || !input.destinationOutletId) throw new Error('Select both outlets');
  if (new Set(input.lines.map(l=>l.id)).size !== input.lines.length) throw new Error('Duplicate transfer line');
  if (input.sourceOutletId === input.destinationOutletId) {
    throw new Error('Source and destination locations must differ');
  }
  if (!input.lines.length || input.lines.some((l) => !Number.isFinite(l.requestedQty) || l.requestedQty <= 0)) {
    throw new Error('Transfer requires at least one item with positive quantity');
  }
  const now = new Date().toISOString();
  const transfer: StockTransfer = {
    id: `trf-${crypto.randomUUID().slice(0, 8)}`,
    transferNumber: `TRF-${Date.now().toString().slice(-6)}`,
    sourceOutletId: input.sourceOutletId,
    destinationOutletId: input.destinationOutletId,
    lines: input.lines.map((l) => ({ ...l, dispatchedQty: 0, receivedQty: 0 })),
    status: 'draft',
    notes: input.notes,
    createdAt: now,
    updatedAt: now,
  };
  await db.invTransfers.put(transfer);
  return transfer;
}

export async function cancelStockTransfer(
  transferId: string,
  db: PosLocalDatabase = localDb,
): Promise<StockTransfer> {
  await db.isReady();
  return db.transaction('rw', [db.invTransfers], async () => {
    const trf = await db.invTransfers.get(transferId);
    if (!trf) throw new Error('Transfer not found');
    if (trf.status !== 'draft') {
      throw new Error('Only draft transfers can be cancelled');
    }
    const updated: StockTransfer = {
      ...trf,
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    };
    await db.invTransfers.put(updated);
    return updated;
  });
}

export async function dispatchStockTransfer(
  transferId: string,
  db: PosLocalDatabase = localDb,
): Promise<StockTransfer> {
  await db.isReady();
  return db.transaction('rw', [db.invIngredients, db.invStockLedger, db.settings, db.invTransfers, db.invUnits], async () => {
    const trf = await db.invTransfers.get(transferId);
    if (!trf) throw new Error('Transfer not found');
    if (trf.status === 'cancelled') throw new Error('Cannot dispatch a cancelled transfer');
    if (trf.status !== 'draft') return trf;

    const units = await db.invUnits.toArray();
    const unitMap = new Map(units.map((u) => [u.id, u]));

    for (const line of trf.lines) {
      const ing = await db.invIngredients.get(line.ingredientId);
      if (!ing) throw new Error(`Ingredient ${line.ingredientId} not found`);
      const fromUnit = unitMap.get(line.unitId)!;
      const toUnit = unitMap.get(ing.baseUnitId)!;
      const baseQty = convertUnitQuantity(line.requestedQty, fromUnit, toUnit);

      await recordStockMovement(
        {
          operationId: `trf:out:${trf.id}:${line.id}`,
          ingredientId: ing.id,
          outletId: trf.sourceOutletId,
          movementType: 'transfer_out',
          quantityDelta: -baseQty,
          referenceType: 'stock_transfer',
          referenceId: trf.id,
          reason: `Transfer out to ${trf.destinationOutletId} (${trf.transferNumber})`,
        },
        db,
      );
      line.dispatchedQty = line.requestedQty;
    }

    const updated: StockTransfer = {
      ...trf,
      status: 'in_transit',
      updatedAt: new Date().toISOString(),
    };
    await db.invTransfers.put(updated);
    return updated;
  });
}

export async function receiveStockTransfer(
  transferId: string,
  receivedQuantities?: Record<string, number>,
  db: PosLocalDatabase = localDb,
): Promise<StockTransfer> {
  await db.isReady();
  return db.transaction('rw', [db.invIngredients, db.invStockLedger, db.settings, db.invTransfers, db.invUnits], async () => {
    const trf = await db.invTransfers.get(transferId);
    if (!trf) throw new Error('Transfer not found');
    if (trf.status === 'received') return trf;
    if (trf.status !== 'in_transit' && trf.status !== 'partially_received') throw new Error('Dispatch stock before receiving it');
    const units = await db.invUnits.toArray();
    const unitMap = new Map(units.map((u) => [u.id, u]));

    for (const line of trf.lines) {
      const remaining = roundQty(line.dispatchedQty - line.receivedQty);
      const qtyToReceive = receivedQuantities ? receivedQuantities[line.id] ?? 0 : remaining;
      if (!Number.isFinite(qtyToReceive) || qtyToReceive < 0 || qtyToReceive > remaining) {
        throw new Error('Received quantity exceeds remaining transfer quantity or is invalid');
      }
      if (!qtyToReceive) continue;

      const destIng = await transferDestination(db, line.ingredientId, trf.sourceOutletId, trf.destinationOutletId);
      const fromUnit = unitMap.get(line.unitId)!;
      const toUnit = unitMap.get(destIng.baseUnitId)!;
      const baseQty = convertUnitQuantity(qtyToReceive, fromUnit, toUnit);

      await recordStockMovement(
        {
          operationId: `trf:in:${trf.id}:${line.id}:${line.receivedQty}`,
          ingredientId: destIng.id,
          outletId: trf.destinationOutletId,
          movementType: 'transfer_in',
          quantityDelta: baseQty,
          referenceType: 'stock_transfer',
          referenceId: trf.id,
          reason: `Transfer in from ${trf.sourceOutletId} (${trf.transferNumber})`,
        },
        db,
      );
      line.receivedQty = roundQty(line.receivedQty + qtyToReceive);
    }

    const allReceived = trf.lines.every((l) => l.receivedQty >= l.dispatchedQty);
    const updated: StockTransfer = {
      ...trf,
      status: allReceived ? 'received' : 'partially_received',
      updatedAt: new Date().toISOString(),
    };
    await db.invTransfers.put(updated);
    return updated;
  });
}

export async function listStockTransfers(db: PosLocalDatabase = localDb): Promise<StockTransfer[]> {
  await db.isReady();
  return db.invTransfers.orderBy('createdAt').reverse().toArray();
}
