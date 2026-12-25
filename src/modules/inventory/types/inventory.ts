export type UnitDimension = 'weight' | 'volume' | 'count' | 'custom';

export interface InventoryUnit {
  id: string;
  code: string;
  name: string;
  dimension: UnitDimension;
  toBaseFactor: number; // e.g. kg -> 1000 (base: g), l -> 1000 (base: ml), doz -> 12 (base: pcs)
  isBase: boolean;
  isCustom?: boolean;
  createdAt: string;
}

export interface InventoryCategory {
  id: string;
  name: string;
  description?: string;
  color: string;
  status: 'active' | 'archived';
  createdAt: string;
}

export type TrackingMode = 'standard' | 'batch' | 'expiry' | 'batch_expiry';
export type NegativeStockPolicy = 'strict' | 'warning' | 'allow';
export type RefundInventoryPolicy = 'discard' | 'return_to_stock';

export interface OutletInventoryPolicy {
  outletId: string;
  negativeStockPolicy: NegativeStockPolicy;
  refundInventoryPolicy: RefundInventoryPolicy;
  defaultFoodCostTargetPct: number;
  nearExpiryDays: number;
}

export interface Ingredient {
  cloudPending?: boolean;
  id: string;
  outletId: string;
  name: string;
  sku: string;
  barcode?: string;
  categoryId: string;
  description?: string;
  baseUnitId: string;
  purchaseUnitId: string;
  conversionFactor: number; // 1 purchaseUnit = conversionFactor baseUnits
  counted?: boolean;
  currentStock: number; // in baseUnit
  reservedStock: number;
  minimumStock: number;
  maximumStock: number;
  reorderLevel: number;
  preferredSupplierId?: string;
  costPerBaseUnitPaise: number;
  taxRatePct: number;
  storageLocation: string;
  shelfLifeDays?: number;
  trackingMode: TrackingMode;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface RecipeIngredientLine {
  id: string;
  ingredientId: string;
  quantity: number;
  unitId: string;
  prepLossPct: number; // 0 - 99
  wastagePct: number; // 0 - 99
  isOptional: boolean;
  substituteIngredientId?: string;
}

export interface Recipe {
  shared?: boolean;
  id: string;
  outletId?: string;
  menuItemId: string;
  menuItemName: string;
  sellingPricePaise: number;
  version: number;
  yieldServings: number;
  lines: RecipeIngredientLine[];
  totalRecipeCostPaise: number;
  costPerServingPaise: number;
  foodCostPct: number;
  grossProfitPaise: number;
  marginPct: number;
  isActive: boolean;
  updatedAt: string;
}

export type StockMovementType =
  | 'opening_stock'
  | 'purchase_receipt'
  | 'sale_consumption'
  | 'stock_adjustment'
  | 'wastage'
  | 'transfer_in'
  | 'transfer_out'
  | 'return'
  | 'production'
  | 'reversal';

export interface StockLedgerEntry {
  cloudPending?: boolean;
  id: string;
  operationId: string; // idempotency key for safe retries
  ingredientId: string;
  outletId: string;
  location: string;
  batchId?: string;
  movementType: StockMovementType;
  quantityDelta: number; // signed in base unit
  unitId: string;
  costPerUnitPaise: number;
  totalValuePaise: number;
  balanceAfter: number;
  referenceType: string;
  referenceId: string;
  reason: string;
  userId: string;
  createdAt: string;
}

export interface InventoryBatch {
  id: string;
  ingredientId: string;
  outletId: string;
  supplierId?: string;
  goodsReceiptId?: string;
  batchNumber: string;
  quantity: number; // initial in base unit
  remainingQuantity: number; // in base unit
  unitCostPaise: number;
  manufactureDate?: string;
  expiryDate?: string;
  storageLocation: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  code: string;
  contactPerson: string;
  phone: string;
  email?: string;
  address?: string;
  gstin?: string;
  paymentTerms: string;
  notes?: string;
  status: 'active' | 'inactive';
  createdAt: string;
}

export type PurchaseOrderStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'sent'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface PurchaseOrderLine {
  id: string;
  ingredientId: string;
  quantity: number;
  receivedQuantity: number;
  unitId: string;
  unitCostPaise: number;
  taxRatePct: number;
  discountPaise: number;
  lineTotalPaise: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  outletId: string;
  orderDate: string;
  expectedDate?: string;
  lines: PurchaseOrderLine[];
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
  notes?: string;
  status: PurchaseOrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface GoodsReceiptLine {
  poLineId: string;
  ingredientId: string;
  orderedQty: number;
  receivedQty: number;
  damagedQty: number;
  rejectedQty: number;
  unitId: string;
  unitCostPaise: number;
  batchNumber?: string;
  manufactureDate?: string;
  expiryDate?: string;
  excessApproved?: boolean;
}

export interface GoodsReceipt {
  id: string;
  receiptNumber: string;
  purchaseOrderId: string;
  supplierId: string;
  outletId: string;
  operationId: string;
  lines: GoodsReceiptLine[];
  qualityPassed: boolean;
  notes?: string;
  receivedBy: string;
  createdAt: string;
}

export type PurchaseInvoiceStatus =
  | 'draft'
  | 'confirmed'
  | 'partially_paid'
  | 'paid'
  | 'cancelled';

export interface PurchaseInvoice {
  id: string;
  invoiceNumber: string;
  supplierId: string;
  purchaseOrderId?: string;
  goodsReceiptId?: string;
  outletId: string;
  invoiceDate: string;
  dueDate?: string;
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
  paidPaise: number;
  status: PurchaseInvoiceStatus;
  notes?: string;
  createdAt: string;
}

export type AdjustmentReason =
  | 'physical_count'
  | 'damage'
  | 'theft'
  | 'opening_correction'
  | 'correction'
  | 'other';

export interface StockAdjustment {
  id: string;
  operationId: string;
  ingredientId: string;
  outletId: string;
  systemQty: number;
  countedQty: number;
  differenceQty: number;
  reason: AdjustmentReason;
  notes?: string;
  approvedBy?: string;
  createdBy: string;
  createdAt: string;
}

export type WastageType =
  | 'spoiled'
  | 'expired'
  | 'burnt'
  | 'prep_loss'
  | 'staff_consumption'
  | 'damaged'
  | 'other';

export interface WastageRecord {
  id: string;
  operationId: string;
  ingredientId: string;
  outletId: string;
  quantity: number;
  unitId: string;
  costPaise: number;
  wastageType: WastageType;
  reason: string;
  userId: string;
  createdAt: string;
}

export type TransferStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'in_transit'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface StockTransferLine {
  id: string;
  ingredientId: string;
  requestedQty: number;
  dispatchedQty: number;
  receivedQty: number;
  unitId: string;
}

export interface StockTransfer {
  id: string;
  transferNumber: string;
  sourceOutletId: string;
  destinationOutletId: string;
  lines: StockTransferLine[];
  status: TransferStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PosConsumptionRecord {
  id: string; // operationId e.g. pos:consume:<orderId>
  orderId: string;
  outletId: string;
  status: 'consumed' | 'reversed';
  itemsHash: string;
  movements: Array<{
    ingredientId: string;
    quantityBase: number;
    costPaise: number;
    batchAllocations?: Array<{ batchId: string; quantityConsumed: number }>;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  type:
    | 'low_stock'
    | 'out_of_stock'
    | 'expiring_soon'
    | 'expired'
    | 'high_wastage'
    | 'purchase_pending';
  title: string;
  detail: string;
  entityId: string;
}
