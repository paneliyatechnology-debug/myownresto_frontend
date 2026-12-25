import { transferDestination } from '../../inventory/services/transferDestination';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { recordStockMovement } from '../../inventory/services/stockLedgerService';
import { recordOutletAudit } from '../repositories/multiOutletRepository';
import type {
  MultiOutletTransfer,
  OutletTerminal,
  StockTransferLine,
} from '../types/multiOutlet';

export async function createDraftTransfer(
  input: {
    organizationId: string;
    sourceOutletId: string;
    destinationOutletId: string;
    lines: Array<{ ingredientId: string; ingredientName: string; unit: string; requestedQty: number }>;
    notes?: string;
    requestedBy: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<MultiOutletTransfer> {
  if (input.sourceOutletId === input.destinationOutletId) {
    throw new Error('Source and destination outlets must be different');
  }
  if (input.lines.length === 0 || input.lines.some((l) => l.requestedQty <= 0)) {
    throw new Error('Transfer must have at least one line with positive quantity');
  }

  const now = new Date().toISOString();
  const transfer: MultiOutletTransfer = {
    id: crypto.randomUUID(),
    transferNumber: `TRF-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`,
    organizationId: input.organizationId,
    sourceOutletId: input.sourceOutletId,
    destinationOutletId: input.destinationOutletId,
    status: 'draft',
    lines: input.lines.map((l) => ({
      ...l,
      dispatchedQty: 0,
      receivedQty: 0,
      damagedQty: 0,
      missingQty: 0,
    })),
    notes: input.notes,
    requestedBy: input.requestedBy,
    createdAt: now,
    updatedAt: now,
  };
  await db.moTransfers.put(transfer);

  await recordOutletAudit(
    {
      organizationId: input.organizationId,
      outletId: input.sourceOutletId,
      userId: input.requestedBy,
      entityType: 'stock_transfer',
      entityId: transfer.id,
      action: 'transfer.created',
      newValue: { transferNumber: transfer.transferNumber, status: transfer.status },
    },
    db,
  );
  return transfer;
}

export async function submitTransfer(
  transferId: string,
  userId: string,
  db: PosLocalDatabase = localDb,
): Promise<MultiOutletTransfer> {
  const tr = await db.moTransfers.get(transferId);
  if (!tr) throw new Error('Transfer not found');
  if (tr.status !== 'draft') throw new Error(`Cannot submit transfer in ${tr.status} state`);
  tr.status = 'submitted';
  tr.updatedAt = new Date().toISOString();
  await db.moTransfers.put(tr);
  return tr;
}

export async function approveTransfer(
  transferId: string,
  approverId: string,
  db: PosLocalDatabase = localDb,
): Promise<MultiOutletTransfer> {
  const tr = await db.moTransfers.get(transferId);
  if (!tr) throw new Error('Transfer not found');
  if (tr.status !== 'submitted') throw new Error(`Cannot approve transfer in ${tr.status} state`);
  tr.status = 'approved';
  tr.approvedBy = approverId;
  tr.updatedAt = new Date().toISOString();
  await db.moTransfers.put(tr);

  await recordOutletAudit(
    {
      organizationId: tr.organizationId,
      outletId: tr.sourceOutletId,
      userId: approverId,
      entityType: 'stock_transfer',
      entityId: tr.id,
      action: 'transfer.approved',
    },
    db,
  );
  return tr;
}

export async function dispatchTransfer(
  transferId: string,
  dispatchedBy: string,
  quantities?: Record<string, number>,
  db: PosLocalDatabase = localDb,
): Promise<MultiOutletTransfer> {
  return db.transaction('rw', [db.moTransfers, db.moAuditLogs, db.invIngredients, db.invStockLedger, db.settings], async () => {
    const tr = await db.moTransfers.get(transferId);
    if (!tr) throw new Error('Transfer not found');
    if (tr.status === 'dispatched' || tr.status === 'received' || tr.status === 'reconciled') {
      throw new Error('Transfer already dispatched (duplicate dispatch blocked)');
    }
    if (tr.status !== 'approved') {
      throw new Error(`Transfer must be approved before dispatch (current: ${tr.status})`);
    }

    for (const line of tr.lines) {
      const qty = quantities?.[line.ingredientId] ?? line.requestedQty;
      if (!Number.isFinite(qty) || qty < 0 || qty > line.requestedQty) throw new Error('Invalid dispatch quantity');
      line.dispatchedQty = qty;
      if (qty > 0) {
        await recordStockMovement(
          {
            operationId: `tr-out-${tr.id}-${line.ingredientId}`,
            ingredientId: line.ingredientId,
            outletId: tr.sourceOutletId,
            movementType: 'transfer_out',
            quantityDelta: -qty,
            referenceType: 'stock_transfer',
            referenceId: tr.id,
            reason: `Transfer ${tr.transferNumber} to ${tr.destinationOutletId}`,
            userId: dispatchedBy,
          },
          db,
        );
      }
    }

    tr.status = 'dispatched';
    tr.dispatchedBy = dispatchedBy;
    tr.dispatchIdempotencyKey = `dispatch-${tr.id}`;
    tr.updatedAt = new Date().toISOString();
    await db.moTransfers.put(tr);

    await recordOutletAudit(
      {
        organizationId: tr.organizationId,
        outletId: tr.sourceOutletId,
        userId: dispatchedBy,
        entityType: 'stock_transfer',
        entityId: tr.id,
        action: 'transfer.dispatched',
      },
      db,
    );
    return tr;
  });
}

export async function receiveTransfer(
  transferId: string,
  receivedBy: string,
  receipts: Array<{ ingredientId: string; receivedQty: number; damagedQty?: number }>,
  db: PosLocalDatabase = localDb,
): Promise<MultiOutletTransfer> {
  return db.transaction('rw', [db.moTransfers, db.moAuditLogs, db.invIngredients, db.invStockLedger, db.settings], async () => {
    const tr = await db.moTransfers.get(transferId);
    if (!tr) throw new Error('Transfer not found');
    if (tr.status === 'received' || tr.status === 'reconciled') {
      throw new Error('Transfer already received (duplicate receive blocked)');
    }
    if (tr.status !== 'dispatched' && tr.status !== 'in_transit') {
      throw new Error(`Transfer must be dispatched before receiving (current: ${tr.status})`);
    }

    const byIng = new Map(receipts.map((r) => [r.ingredientId, r]));
    for (const line of tr.lines) {
      const rec = byIng.get(line.ingredientId);
      const receivedQty = rec?.receivedQty ?? line.dispatchedQty;
      const damagedQty = rec?.damagedQty ?? 0;
      if (![receivedQty, damagedQty].every(q => Number.isFinite(q) && q >= 0)) throw new Error('Invalid receipt quantity');
      if (receivedQty + damagedQty > line.dispatchedQty) {
        throw new Error(`Received + damaged exceeds dispatched quantity for ${line.ingredientName}`);
      }
      line.receivedQty = receivedQty;
      line.damagedQty = damagedQty;
      line.missingQty = Math.max(0, line.dispatchedQty - receivedQty - damagedQty);

      if (receivedQty > 0) {
        const destination = await transferDestination(db, line.ingredientId, tr.sourceOutletId, tr.destinationOutletId);
        const source = await db.invIngredients.get(line.ingredientId);
        if (source?.baseUnitId !== destination.baseUnitId) throw new Error('Outlet base units must match');
        await recordStockMovement(
          {
            operationId: `tr-in-${tr.id}-${line.ingredientId}`,
            ingredientId: destination.id,
            outletId: tr.destinationOutletId,
            movementType: 'transfer_in',
            quantityDelta: receivedQty,
            referenceType: 'stock_transfer',
            referenceId: tr.id,
            reason: `Received transfer ${tr.transferNumber} from ${tr.sourceOutletId}`,
            userId: receivedBy,
          },
          db,
        );
      }
    }

    tr.status = 'received';
    tr.receivedBy = receivedBy;
    tr.receiveIdempotencyKey = `receive-${tr.id}`;
    tr.updatedAt = new Date().toISOString();
    await db.moTransfers.put(tr);

    await recordOutletAudit(
      {
        organizationId: tr.organizationId,
        outletId: tr.destinationOutletId,
        userId: receivedBy,
        entityType: 'stock_transfer',
        entityId: tr.id,
        action: 'transfer.received',
      },
      db,
    );
    return tr;
  });
}

export async function reconcileTransfer(
  transferId: string,
  userId: string,
  db: PosLocalDatabase = localDb,
): Promise<MultiOutletTransfer> {
  const tr = await db.moTransfers.get(transferId);
  if (!tr) throw new Error('Transfer not found');
  if (tr.status !== 'received') throw new Error('Only received transfers can be reconciled');
  tr.status = 'reconciled';
  tr.updatedAt = new Date().toISOString();
  await db.moTransfers.put(tr);

  await recordOutletAudit(
    {
      organizationId: tr.organizationId,
      outletId: tr.destinationOutletId,
      userId,
      entityType: 'stock_transfer',
      entityId: tr.id,
      action: 'transfer.reconciled',
    },
    db,
  );
  return tr;
}

export async function cancelTransfer(
  transferId: string,
  userId: string,
  reason: string,
  db: PosLocalDatabase = localDb,
): Promise<MultiOutletTransfer> {
  const tr = await db.moTransfers.get(transferId);
  if (!tr) throw new Error('Transfer not found');
  if (tr.status === 'dispatched' || tr.status === 'received' || tr.status === 'reconciled') {
    throw new Error('Cannot cancel transfer after dispatch');
  }
  tr.status = 'cancelled';
  tr.notes = reason;
  tr.updatedAt = new Date().toISOString();
  await db.moTransfers.put(tr);
  return tr;
}

export async function createTerminal(
  input: {
    organizationId: string;
    brandId: string;
    outletId: string;
    terminalCode: string;
    name: string;
    userId?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<OutletTerminal> {
  const code = input.terminalCode.trim().toUpperCase();
  const dup = await db.moTerminals.where('terminalCode').equals(code).first();
  if (dup) throw new Error(`Terminal code "${code}" already exists`);

  const term: OutletTerminal = {
    id: crypto.randomUUID(),
    organizationId: input.organizationId,
    brandId: input.brandId,
    outletId: input.outletId,
    terminalCode: code,
    name: input.name.trim(),
    status: 'active',
    createdAt: new Date().toISOString(),
  };
  await db.moTerminals.put(term);

  await recordOutletAudit(
    {
      organizationId: input.organizationId,
      brandId: input.brandId,
      outletId: input.outletId,
      userId: input.userId || 'system',
      entityType: 'terminal',
      entityId: term.id,
      action: 'terminal.created',
      newValue: { terminalCode: term.terminalCode, name: term.name },
    },
    db,
  );
  return term;
}
