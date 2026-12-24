import type Dexie from 'dexie';

export const POS_DB_NAME = 'restaurant_pos_local';
export const POS_DB_CURRENT_VERSION = 9;

export const SCHEMA_V1: Record<string, string> = {
  orders: 'id, localOrderId, serverOrderId, orderNumber, orderType, tableId, orderStatus, syncStatus, createdAt, updatedAt',
  orderItems: 'id, orderId, itemId, kitchenStation, status, createdAt',
  payments: 'id, orderId, paymentId, method, status, idempotencyKey, syncStatus, createdAt',
  kotTickets: 'id, orderId, localKotId, serverKotId, operationId, station, status, syncStatus, createdAt',
  menuCache: 'id, outletId, categoryId, name, availability, version, updatedAt',
  tableCache: 'id, outletId, floorId, status, version, updatedAt',
  customerCache: 'id, customerId, phone, name, cachedAt',
  syncQueue: 'id, operationId, entityType, entityId, idempotencyKey, status, nextAttemptAt, createdAt',
  syncLogs: 'id, operationId, entityType, entityId, status, createdAt',
  settings: 'id, &key, updatedAt',
  deviceInfo: 'id, deviceId, outletId, tenantId, status',
  localSequences: 'id, &key, updatedAt',
};

export const SCHEMA_V2: Record<string, string> = {
  ...SCHEMA_V1,
  conflicts: 'id, entityType, entityId, conflictType, resolutionStatus, createdAt',
  heldOrders: 'id, orderType, tableId, savedAt, updatedAt',
  categoryCache: 'id, outletId, sortOrder',
  areaCache: 'id, outletId',
};

export const SCHEMA_V3: Record<string, string> = {
  ...SCHEMA_V2,
  invUnits: 'id, &code, dimension, isBase',
  invCategories: 'id, &name, status',
  invIngredients: 'id, outletId, sku, barcode, categoryId, status, trackingMode, updatedAt',
  invRecipes: 'id, menuItemId, isActive, version, updatedAt',
  invStockLedger: 'id, &operationId, ingredientId, outletId, batchId, movementType, referenceType, referenceId, createdAt',
  invBatches: 'id, ingredientId, outletId, batchNumber, expiryDate, remainingQuantity, createdAt',
  invSuppliers: 'id, &code, name, status',
  invPurchaseOrders: 'id, &poNumber, supplierId, outletId, status, orderDate',
  invGoodsReceipts: 'id, &receiptNumber, purchaseOrderId, supplierId, outletId, &operationId, createdAt',
  invPurchaseInvoices: 'id, &invoiceNumber, supplierId, purchaseOrderId, goodsReceiptId, status, invoiceDate',
  invAdjustments: 'id, &operationId, ingredientId, outletId, reason, createdAt',
  invWastage: 'id, &operationId, ingredientId, outletId, wastageType, createdAt',
  invTransfers: 'id, &transferNumber, sourceOutletId, destinationOutletId, status, createdAt',
  invConsumptionLogs: 'id, orderId, outletId, status, createdAt',
};

export const SCHEMA_V4: Record<string, string> = {
  ...SCHEMA_V3,
  crmCustomers: 'id, &customerCode, &phone, name, status, tierId, referralCode, registrationDate',
  crmConsent: 'id, &customerId',
  crmLoyaltyPrograms: 'id, isActive',
  crmLoyaltyTiers: 'id, rank, isActive',
  crmLoyaltyLedger: 'id, &idempotencyKey, customerId, orderId, type, createdAt',
  crmWalletLedger: 'id, &idempotencyKey, customerId, orderId, type, createdAt',
  crmCoupons: 'id, &code, isActive, startDate, endDate',
  crmCouponUsage: 'id, &idempotencyKey, couponId, customerId, orderId, usedAt',
  crmCampaigns: 'id, type, status, segmentId',
  crmReferrals: 'id, &idempotencyKey, referrerCustomerId, referredCustomerId, status',
  crmSegments: 'id, ruleType',
  crmFeedback: 'id, customerId, orderId, rating, category, status, createdAt',
  crmEvents: 'id, customerId, eventType, createdAt',
};

export const SCHEMA_V5: Record<string, string> = {
  ...SCHEMA_V4,
  accAccounts: 'id, &code, category, isActive',
  accPeriods: 'id, fiscalYear, status, startDate, endDate',
  accJournals: 'id, &entryNumber, &idempotencyKey, postingDate, periodId, sourceType, sourceId, status',
  accGstConfigs: 'id',
  accExpenses: 'id, &expenseNumber, category, status, expenseDate, outletId',
  accCashSessions: 'id, outletId, status, openedAt',
  accBankLines: 'id, date, reference, status',
  accSettlementBatches: 'id, method, settlementDate, status',
  accReceivables: 'id, &invoiceNumber, customerId, status, dueDate',
  accPayables: 'id, &billNumber, supplierId, status, dueDate',
};

export const SCHEMA_V6: Record<string, string> = {
  ...SCHEMA_V5,
  moOrganizations: 'id, name, status',
  moBrands: 'id, organizationId, name, status',
  moOutlets: 'id, organizationId, brandId, &outletCode, status, createdAt',
  moUserAssignments: 'id, userId, organizationId, role, isActive',
  moTerminals: 'id, organizationId, brandId, outletId, &terminalCode, status',
  moMenuOverrides: 'id, organizationId, outletId, itemId',
  moTransfers: 'id, &transferNumber, organizationId, sourceOutletId, destinationOutletId, status, createdAt',
  moAuditLogs: 'id, organizationId, outletId, userId, entityType, createdAt',
};

export const SCHEMA_V7: Record<string, string> = {
  ...SCHEMA_V6,
  qrCodes: 'id, &qrToken, organizationId, brandId, outletId, outletSlug, qrType, tableId, status, updatedAt',
  onlineMenuSettings: 'id, &outletId, organizationId, brandId, outletSlug, updatedAt',
  onlineOrders: 'id, &orderId, orderNumber, trackingToken, organizationId, brandId, outletId, source, orderType, onlineStatus, paymentStatus, &idempotencyKey, createdAt',
  onlineOrderEvents: 'id, orderId, outletId, eventType, createdAt',
  onlinePayments: 'id, orderId, outletId, &idempotencyKey, method, status, createdAt',
  onlineCarts: 'id, outletId, updatedAt',
  onlineNotifications: 'id, orderId, outletId, channel, status, createdAt',
};

export const SCHEMA_V8: Record<string, string> = {
  ...SCHEMA_V7,
  accJournals: 'id, &entryNumber, &idempotencyKey, postingDate, periodId, sourceType, sourceId, status, createdAt',
  accExpenses: 'id, &expenseNumber, category, status, expenseDate, outletId, createdAt',
};

// Server outlet codes are unique per restaurant, not across every cached outlet.
// Keep the code indexed for lookups while allowing the legacy default outlet and
// cloud outlets (or different restaurants) to use the same code.
export const SCHEMA_V9: Record<string, string> = {
  ...SCHEMA_V8,
  moOutlets: 'id, organizationId, brandId, outletCode, status, createdAt',
};

/**
 * Registers versioned Dexie schema migrations.
 * Never deletes local orders, payments, KOTs, or sync queue items during upgrades.
 */
export function applyDatabaseMigrations(db: Dexie): void {
  db.version(1).stores(SCHEMA_V1);

  db.version(2)
    .stores(SCHEMA_V2)
    .upgrade(async (tx) => {
      // Preserve all v1 orders, items, payments, KOTs, and syncQueue entries intact.
      // Ensure existing orders have reprintCount initialized if missing.
      await tx
        .table('orders')
        .toCollection()
        .modify((order: { reprintCount?: number }) => {
          if (typeof order.reprintCount !== 'number') {
            order.reprintCount = 0;
          }
        });
    });

  db.version(3).stores(SCHEMA_V3);
  db.version(4).stores(SCHEMA_V4);
  db.version(5).stores(SCHEMA_V5);
  db.version(6).stores(SCHEMA_V6);
  db.version(7).stores(SCHEMA_V7);
  db.version(8).stores(SCHEMA_V8);
  db.version(9).stores(SCHEMA_V9);
}
