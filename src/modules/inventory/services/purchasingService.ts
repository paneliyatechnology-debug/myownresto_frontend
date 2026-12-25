import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type {
  GoodsReceipt,
  GoodsReceiptLine,
  PurchaseInvoice,
  PurchaseInvoiceStatus,
  PurchaseOrder,
  PurchaseOrderLine,
  Supplier,
} from '../types/inventory';
import { createBatch } from './batchService';
import { recordStockMovement } from './stockLedgerService';
import { convertUnitQuantity, roundQty } from './unitConversionService';

export async function listSuppliers(db: PosLocalDatabase = localDb): Promise<Supplier[]> {
  await db.isReady();
  return db.invSuppliers.toArray();
}

export async function createSupplier(
  input: Omit<Supplier, 'id' | 'createdAt' | 'status'> & { status?: Supplier['status'] },
  db: PosLocalDatabase = localDb,
): Promise<Supplier> {
  await db.isReady();
  const code = input.code.trim().toUpperCase();
  if (!input.name.trim() || !code) throw new Error('Supplier name and code are required');
  const dup = await db.invSuppliers.where('code').equals(code).first();
  if (dup) throw new Error(`Supplier code "${code}" already exists`);

  const supplier: Supplier = {
    ...input,
    id: `sup-${crypto.randomUUID().slice(0, 8)}`,
    code,
    name: input.name.trim(),
    status: input.status || 'active',
    createdAt: new Date().toISOString(),
  };
  await db.invSuppliers.put(supplier);
  return supplier;
}

export async function updateSupplier(
  id: string,
  patch: Partial<Omit<Supplier, 'id' | 'createdAt'>>,
  db: PosLocalDatabase = localDb,
): Promise<Supplier> {
  await db.isReady();
  const existing = await db.invSuppliers.get(id);
  if (!existing) throw new Error('Supplier not found');

  const nextCode = patch.code !== undefined ? patch.code.trim().toUpperCase() : existing.code;
  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName || !nextCode) throw new Error('Supplier name and code are required');

  if (nextCode !== existing.code) {
    const dup = await db.invSuppliers.where('code').equals(nextCode).first();
    if (dup && dup.id !== id) throw new Error(`Supplier code "${nextCode}" already exists`);
  }

  const updated: Supplier = {
    ...existing,
    ...patch,
    name: nextName,
    code: nextCode,
  };
  await db.invSuppliers.put(updated);
  return updated;
}

export async function deleteSupplier(
  id: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  const linkedPo = await db.invPurchaseOrders.where('supplierId').equals(id).first();
  if (linkedPo) {
    throw new Error('Cannot delete supplier with existing Purchase Orders');
  }
  await db.invSuppliers.delete(id);
}

export function calculatePurchaseOrderTotals(
  lines: Array<Omit<PurchaseOrderLine, 'lineTotalPaise' | 'receivedQuantity'> & { receivedQuantity?: number }>,
  orderDiscountPaise = 0,
): {
  lines: PurchaseOrderLine[];
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
} {
  let subtotalPaise = 0;
  let taxPaise = 0;

  const computedLines: PurchaseOrderLine[] = lines.map((l) => {
    const gross = Math.round(l.quantity * l.unitCostPaise);
    const disc = Math.min(gross, Math.max(0, l.discountPaise || 0));
    const net = gross - disc;
    const lineTax = Math.round((net * (l.taxRatePct || 0)) / 100);
    subtotalPaise += net;
    taxPaise += lineTax;
    return {
      ...l,
      receivedQuantity: l.receivedQuantity ?? 0,
      discountPaise: disc,
      lineTotalPaise: net + lineTax,
    };
  });

  const discountPaise = Math.min(subtotalPaise, Math.max(0, orderDiscountPaise));
  const totalPaise = Math.max(0, subtotalPaise - discountPaise + taxPaise);

  return { lines: computedLines, subtotalPaise, taxPaise, discountPaise, totalPaise };
}

export async function listPurchaseOrders(db: PosLocalDatabase = localDb): Promise<PurchaseOrder[]> {
  await db.isReady();
  return db.invPurchaseOrders.orderBy('orderDate').reverse().toArray();
}

export async function createPurchaseOrder(
  input: {
    supplierId: string;
    outletId?: string;
    expectedDate?: string;
    lines: Array<Omit<PurchaseOrderLine, 'lineTotalPaise' | 'receivedQuantity'>>;
    discountPaise?: number;
    notes?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<PurchaseOrder> {
  await db.isReady();
  if (input.lines.length === 0) throw new Error('Purchase order requires at least one line');
  const totals = calculatePurchaseOrderTotals(input.lines, input.discountPaise);
  const now = new Date().toISOString();
  const po: PurchaseOrder = {
    id: `po-${crypto.randomUUID().slice(0, 8)}`,
    poNumber: `PO-${Date.now().toString().slice(-6)}`,
    supplierId: input.supplierId,
    outletId: input.outletId || 'default-outlet',
    orderDate: now,
    expectedDate: input.expectedDate,
    lines: totals.lines,
    subtotalPaise: totals.subtotalPaise,
    taxPaise: totals.taxPaise,
    discountPaise: totals.discountPaise,
    totalPaise: totals.totalPaise,
    notes: input.notes,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  };
  await db.invPurchaseOrders.put(po);
  return po;
}

export async function transitionPurchaseOrderStatus(
  poId: string,
  nextStatus: PurchaseOrder['status'],
  db: PosLocalDatabase = localDb,
): Promise<PurchaseOrder> {
  await db.isReady();
  return db.transaction('rw', db.invPurchaseOrders, async () => {
    const po = await db.invPurchaseOrders.get(poId);
    if (!po) throw new Error('Purchase order not found');
    const allowed = (nextStatus === 'approved' && ['draft', 'pending_approval'].includes(po.status))
      || (nextStatus === 'sent' && po.status === 'approved')
      || (nextStatus === 'pending_approval' && po.status === 'draft');
    if (!allowed) throw new Error('Purchase order status changed. Refresh and check the order.');
    const updated: PurchaseOrder = {
      ...po,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    await db.invPurchaseOrders.put(updated);
    return updated;
  });
}

/**
 * Receives goods against a Purchase Order.
 * - Idempotent via `operationId` (prevents duplicate goods receipt).
 * - Supports partial receipt, short quantity, damaged/rejected qty, and excess with approval.
 * - Creates batch records (if batch/expiry tracked) and stock ledger movements.
 */
export async function receiveGoods(
  input: {
    purchaseOrderId: string;
    operationId?: string;
    lines: GoodsReceiptLine[];
    qualityPassed?: boolean;
    notes?: string;
    receivedBy?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<GoodsReceipt> {
  await db.isReady();
  return db.transaction('rw', [db.invIngredients, db.invStockLedger, db.settings, db.invUnits, db.invBatches, db.invPurchaseOrders, db.invGoodsReceipts], async () => {
    const operationId = input.operationId || `grn:${input.purchaseOrderId}:${crypto.randomUUID()}`;
    const existing = await db.invGoodsReceipts.where('operationId').equals(operationId).first();
    if (existing) return existing;

    const po = await db.invPurchaseOrders.get(input.purchaseOrderId);
    if (!po) throw new Error('Purchase order not found');
    if (po.status === 'cancelled') throw new Error('Cannot receive goods for a cancelled PO');

    const units = await db.invUnits.toArray();
    const unitMap = new Map(units.map((u) => [u.id, u]));
    if (!input.lines.length || new Set(input.lines.map(l=>l.poLineId)).size !== input.lines.length) {
      throw new Error('Provide one receipt line per purchase item');
    }
    const grnId = `grn-${crypto.randomUUID().slice(0, 8)}`;

    for (const line of input.lines) {
      const poLine = po.lines.find((l) => l.id === line.poLineId);
      if (!poLine) throw new Error(`PO line ${line.poLineId} not found`);

      if (poLine.ingredientId !== line.ingredientId || poLine.unitId !== line.unitId) throw new Error('Receipt does not match PO');
      if (![line.receivedQty,line.rejectedQty,line.damagedQty,line.unitCostPaise].every(n=>Number.isFinite(n) && n>=0)
          || !line.receivedQty || roundQty(line.rejectedQty + line.damagedQty)>line.receivedQty) {
        throw new Error('Invalid receipt quantities or unit cost');
      }
      const remainingOrdered = roundQty(poLine.quantity - poLine.receivedQuantity);
      if (line.receivedQty > remainingOrdered && !line.excessApproved) {
        throw new Error(
          `Excess quantity (${line.receivedQty} > remaining ${remainingOrdered}) requires approval`,
        );
      }

      const acceptedQty = roundQty(Math.max(0, line.receivedQty - line.damagedQty - line.rejectedQty));
      if (acceptedQty > 0) {
        const ing = await db.invIngredients.get(line.ingredientId);
        if (!ing) throw new Error(`Ingredient ${line.ingredientId} not found`);

        const fromUnit = unitMap.get(line.unitId);
        const toUnit = unitMap.get(ing.baseUnitId);
        if (!fromUnit || !toUnit) throw new Error('Invalid unit in goods receipt');

        const acceptedBaseQty = convertUnitQuantity(acceptedQty, fromUnit, toUnit);
        const costPerBasePaise =
          acceptedBaseQty > 0
            ? Math.round((acceptedQty * line.unitCostPaise) / acceptedBaseQty)
            : ing.costPerBaseUnitPaise;

        let batchId: string | undefined;
        if (ing.trackingMode !== 'standard' || line.batchNumber || line.expiryDate) {
          const batch = await createBatch(
            {
              ingredientId: ing.id,
              outletId: po.outletId,
              supplierId: po.supplierId,
              goodsReceiptId: grnId,
              batchNumber: line.batchNumber || `B-${Date.now().toString().slice(-6)}`,
              quantity: acceptedBaseQty,
              unitCostPaise: costPerBasePaise,
              manufactureDate: line.manufactureDate,
              expiryDate: line.expiryDate,
              storageLocation: ing.storageLocation,
            },
            db,
          );
          batchId = batch.id;
        }

        await recordStockMovement(
          {
            operationId: `${operationId}:${line.poLineId}`,
            ingredientId: ing.id,
            outletId: po.outletId,
            batchId,
            movementType: 'purchase_receipt',
            quantityDelta: acceptedBaseQty,
            costPerUnitPaise: costPerBasePaise,
            referenceType: 'goods_receipt',
            referenceId: grnId,
            reason: `Goods receipt for ${po.poNumber}`,
            userId: input.receivedBy,
          },
          db,
        );

        await db.invIngredients.update(ing.id, { costPerBaseUnitPaise: costPerBasePaise });
      }

      poLine.receivedQuantity = roundQty(poLine.receivedQuantity + line.receivedQty);
    }

    const allReceived = po.lines.every((l) => l.receivedQuantity >= l.quantity);
    const anyReceived = po.lines.some((l) => l.receivedQuantity > 0);
    const nextStatus: PurchaseOrder['status'] = allReceived
      ? 'received'
      : anyReceived
      ? 'partially_received'
      : po.status;

    await db.invPurchaseOrders.update(po.id, {
      lines: po.lines,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });

    const grn: GoodsReceipt = {
      id: grnId,
      receiptNumber: `GRN-${Date.now().toString().slice(-6)}`,
      purchaseOrderId: po.id,
      supplierId: po.supplierId,
      outletId: po.outletId,
      operationId,
      lines: input.lines,
      qualityPassed: input.qualityPassed ?? true,
      notes: input.notes,
      receivedBy: input.receivedBy || 'store-manager',
      createdAt: new Date().toISOString(),
    };
    await db.invGoodsReceipts.put(grn);
    return grn;
  });
}

export async function listGoodsReceipts(db: PosLocalDatabase = localDb): Promise<GoodsReceipt[]> {
  await db.isReady();
  return db.invGoodsReceipts.orderBy('createdAt').reverse().toArray();
}

export async function listPurchaseInvoices(db: PosLocalDatabase = localDb): Promise<PurchaseInvoice[]> {
  await db.isReady();
  return db.invPurchaseInvoices.orderBy('invoiceDate').reverse().toArray();
}

/**
 * Purchase Invoice accounting record — separated from Goods Receipt so stock is never duplicated.
 */
export async function createPurchaseInvoice(
  input: {
    invoiceNumber: string;
    supplierId: string;
    purchaseOrderId?: string;
    goodsReceiptId?: string;
    outletId?: string;
    invoiceDate: string;
    dueDate?: string;
    subtotalPaise: number;
    taxPaise: number;
    discountPaise?: number;
    notes?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<PurchaseInvoice> {
  await db.isReady();
  const discountPaise = Math.max(0, input.discountPaise ?? 0);
  const totalPaise = Math.max(0, input.subtotalPaise - discountPaise + input.taxPaise);
  if (!input.invoiceNumber.trim() || !input.supplierId.trim() || !input.invoiceDate) {
    throw new Error('Invoice number, supplier and invoice date are required');
  }
  if (input.dueDate && input.dueDate < input.invoiceDate) throw new Error('Due date cannot precede invoice date');
  if (![input.subtotalPaise, input.taxPaise, input.discountPaise ?? 0, totalPaise]
    .every(value => Number.isSafeInteger(value) && value >= 0) || discountPaise > input.subtotalPaise) {
    throw new Error('Invalid invoice amount or discount');
  }
  const inv: PurchaseInvoice = {
    id: `pinv-${crypto.randomUUID().slice(0, 8)}`,
    invoiceNumber: input.invoiceNumber.trim(),
    supplierId: input.supplierId,
    purchaseOrderId: input.purchaseOrderId,
    goodsReceiptId: input.goodsReceiptId,
    outletId: input.outletId || 'default-outlet',
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate,
    subtotalPaise: input.subtotalPaise,
    taxPaise: input.taxPaise,
    discountPaise,
    totalPaise,
    paidPaise: 0,
    status: 'confirmed',
    notes: input.notes,
    createdAt: new Date().toISOString(),
  };
  return db.transaction('rw', [db.invPurchaseInvoices, db.invPurchaseOrders], async () => {
    if (inv.purchaseOrderId) {
      const po = await db.invPurchaseOrders.get(inv.purchaseOrderId);
      if (!po || po.status === 'cancelled' || po.supplierId !== inv.supplierId || po.outletId !== inv.outletId) {
        throw new Error('Choose a valid purchase order for this supplier and outlet');
      }
    }
    const duplicate = await db.invPurchaseInvoices.where('invoiceNumber').equalsIgnoreCase(inv.invoiceNumber).first();
    if (duplicate) throw new Error('Invoice number already exists');
    await db.invPurchaseInvoices.add(inv);
    return inv;
  });
}

export async function recordPurchaseInvoicePayment(
  invoiceId: string,
  amountPaise: number,
  db: PosLocalDatabase = localDb,
): Promise<PurchaseInvoice> {
  await db.isReady();
  return db.transaction('rw', [db.invPurchaseInvoices], async () => {
    const inv = await db.invPurchaseInvoices.get(invoiceId);
    if (!inv) throw new Error('Purchase invoice not found');
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) throw new Error('Payment amount must be greater than zero');
    if (amountPaise > inv.totalPaise - inv.paidPaise) throw new Error('Payment exceeds invoice balance');
    const nextPaid = inv.paidPaise + amountPaise;
    const status: PurchaseInvoiceStatus =
      nextPaid >= inv.totalPaise ? 'paid' : nextPaid > 0 ? 'partially_paid' : inv.status;
    const updated: PurchaseInvoice = { ...inv, paidPaise: nextPaid, status };
    await db.invPurchaseInvoices.put(updated);
    return updated;
  });
}

export async function cancelPurchaseOrder(
  poId: string,
  db: PosLocalDatabase = localDb,
): Promise<PurchaseOrder> {
  await db.isReady();
  return db.transaction('rw', [db.invPurchaseOrders], async () => {
    const po = await db.invPurchaseOrders.get(poId);
    if (!po) throw new Error('Purchase order not found');
    if (po.lines.some((l) => l.receivedQuantity > 0) || po.status === 'received') {
      throw new Error('Cannot cancel a PO that has already received goods');
    }
    const updated: PurchaseOrder = {
      ...po,
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    };
    await db.invPurchaseOrders.put(updated);
    return updated;
  });
}
