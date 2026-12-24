import Dexie, { type Table } from 'dexie';
import { applyDatabaseMigrations, POS_DB_NAME } from './databaseSchema';
import type {
  AreaCacheItem,
  CategoryCacheItem,
  CustomerCacheItem,
  DeviceInfo,
  LocalKotTicket,
  LocalOrder,
  LocalOrderItem,
  LocalPayment,
  LocalSequence,
  MenuCacheItem,
  PosPersistenceAdapter,
  SettingEntry,
  StorageStats,
  StoredHeldOrder,
  SyncConflict,
  SyncLogEntry,
  SyncQueueItem,
  TableCacheItem,
} from './syncTypes';
import type {
  GoodsReceipt,
  Ingredient,
  InventoryBatch,
  InventoryCategory,
  InventoryUnit,
  PosConsumptionRecord,
  PurchaseInvoice,
  PurchaseOrder,
  Recipe,
  StockAdjustment,
  StockLedgerEntry,
  StockTransfer,
  Supplier,
  WastageRecord,
} from '../../modules/inventory/types/inventory';
import type {
  CommunicationConsent,
  CouponUsageEntry,
  CrmCampaign,
  CrmCoupon,
  CrmCustomer,
  CrmReferral,
  CustomerEvent,
  CustomerFeedback,
  CustomerSegment,
  LoyaltyLedgerEntry,
  LoyaltyProgram,
  LoyaltyTier,
  WalletLedgerEntry,
} from '../../modules/crm/types/crm';
import type {
  Account,
  BankStatementLine,
  CashDrawerSession,
  ExpenseRecord,
  FinancialPeriod,
  GstConfiguration,
  JournalEntry,
  PayableBill,
  ReceivableInvoice,
  SettlementBatch,
} from '../../modules/accounting/types/accounting';
import type {
  Brand,
  MultiOutletTransfer,
  Organization,
  Outlet,
  OutletAuditLog,
  OutletMenuOverride,
  OutletTerminal,
  OutletUserAssignment,
} from '../../modules/multiOutlet/types/multiOutlet';
import type {
  OnlineCartRecord,
  OnlineMenuSettings,
  OnlineNotificationRecord,
  OnlineOrderEvent,
  OnlineOrderRecord,
  OnlinePaymentRecord,
  QrCodeRecord,
} from '../../modules/onlineOrdering/types/onlineOrdering';

export class PosLocalDatabase extends Dexie implements PosPersistenceAdapter {
  readonly engine = 'indexeddb-dexie' as const;

  orders!: Table<LocalOrder, string>;
  orderItems!: Table<LocalOrderItem, string>;
  payments!: Table<LocalPayment, string>;
  kotTickets!: Table<LocalKotTicket, string>;
  menuCache!: Table<MenuCacheItem, string>;
  categoryCache!: Table<CategoryCacheItem, string>;
  areaCache!: Table<AreaCacheItem, string>;
  tableCache!: Table<TableCacheItem, string>;
  customerCache!: Table<CustomerCacheItem, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  syncLogs!: Table<SyncLogEntry, string>;
  settings!: Table<SettingEntry, string>;
  deviceInfo!: Table<DeviceInfo, string>;
  localSequences!: Table<LocalSequence, string>;
  conflicts!: Table<SyncConflict, string>;
  heldOrders!: Table<StoredHeldOrder, string>;

  // Phase 4 Inventory tables
  invUnits!: Table<InventoryUnit, string>;
  invCategories!: Table<InventoryCategory, string>;
  invIngredients!: Table<Ingredient, string>;
  invRecipes!: Table<Recipe, string>;
  invStockLedger!: Table<StockLedgerEntry, string>;
  invBatches!: Table<InventoryBatch, string>;
  invSuppliers!: Table<Supplier, string>;
  invPurchaseOrders!: Table<PurchaseOrder, string>;
  invGoodsReceipts!: Table<GoodsReceipt, string>;
  invPurchaseInvoices!: Table<PurchaseInvoice, string>;
  invAdjustments!: Table<StockAdjustment, string>;
  invWastage!: Table<WastageRecord, string>;
  invTransfers!: Table<StockTransfer, string>;
  invConsumptionLogs!: Table<PosConsumptionRecord, string>;

  // Phase 5 CRM & Loyalty tables
  crmCustomers!: Table<CrmCustomer, string>;
  crmConsent!: Table<CommunicationConsent, string>;
  crmLoyaltyPrograms!: Table<LoyaltyProgram, string>;
  crmLoyaltyTiers!: Table<LoyaltyTier, string>;
  crmLoyaltyLedger!: Table<LoyaltyLedgerEntry, string>;
  crmWalletLedger!: Table<WalletLedgerEntry, string>;
  crmCoupons!: Table<CrmCoupon, string>;
  crmCouponUsage!: Table<CouponUsageEntry, string>;
  crmCampaigns!: Table<CrmCampaign, string>;
  crmReferrals!: Table<CrmReferral, string>;
  crmSegments!: Table<CustomerSegment, string>;
  crmFeedback!: Table<CustomerFeedback, string>;
  crmEvents!: Table<CustomerEvent, string>;

  // Phase 6 Accounting, GST & Cash Management tables
  accAccounts!: Table<Account, string>;
  accPeriods!: Table<FinancialPeriod, string>;
  accJournals!: Table<JournalEntry, string>;
  accGstConfigs!: Table<GstConfiguration, string>;
  accExpenses!: Table<ExpenseRecord, string>;
  accCashSessions!: Table<CashDrawerSession, string>;
  accBankLines!: Table<BankStatementLine, string>;
  accSettlementBatches!: Table<SettlementBatch, string>;
  accReceivables!: Table<ReceivableInvoice, string>;
  accPayables!: Table<PayableBill, string>;

  // Phase 7 Multi-Outlet, Brand & Central Operations tables
  moOrganizations!: Table<Organization, string>;
  moBrands!: Table<Brand, string>;
  moOutlets!: Table<Outlet, string>;
  moUserAssignments!: Table<OutletUserAssignment, string>;
  moTerminals!: Table<OutletTerminal, string>;
  moMenuOverrides!: Table<OutletMenuOverride, string>;
  moTransfers!: Table<MultiOutletTransfer, string>;
  moAuditLogs!: Table<OutletAuditLog, string>;

  // Phase 8 QR Menu, Online Ordering & Customer Order Management tables
  qrCodes!: Table<QrCodeRecord, string>;
  onlineMenuSettings!: Table<OnlineMenuSettings, string>;
  onlineOrders!: Table<OnlineOrderRecord, string>;
  onlineOrderEvents!: Table<OnlineOrderEvent, string>;
  onlinePayments!: Table<OnlinePaymentRecord, string>;
  onlineCarts!: Table<OnlineCartRecord, string>;
  onlineNotifications!: Table<OnlineNotificationRecord, string>;

  constructor(name: string = POS_DB_NAME) {
    super(name);
    applyDatabaseMigrations(this);
  }

  async isReady(): Promise<boolean> {
    try {
      if (!this.isOpen()) {
        await this.open();
      }
      return this.isOpen();
    } catch {
      return false;
    }
  }

  async getStorageStats(): Promise<StorageStats> {
    const ready = await this.isReady();
    const [orders, payments, kotTickets, syncQueue, menuCache, tableCache] = await Promise.all([
      this.orders.count(),
      this.payments.count(),
      this.kotTickets.count(),
      this.syncQueue.count(),
      this.menuCache.count(),
      this.tableCache.count(),
    ]);

    let usageBytes: number | null = null;
    let quotaBytes: number | null = null;
    let percentUsed: number | null = null;

    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        usageBytes = est.usage ?? null;
        quotaBytes = est.quota ?? null;
        if (usageBytes !== null && quotaBytes && quotaBytes > 0) {
          percentUsed = Math.round((usageBytes / quotaBytes) * 1000) / 10;
        }
      } catch {
        // Storage estimate unavailable in some contexts
      }
    }

    const warning =
      percentUsed !== null && percentUsed >= 80
        ? `Local storage usage is high (${percentUsed}%). Sync pending orders and export a backup.`
        : null;

    return {
      dbName: this.name,
      status: ready ? 'ready' : 'error',
      usageBytes,
      quotaBytes,
      percentUsed,
      counts: { orders, payments, kotTickets, syncQueue, menuCache, tableCache },
      warning,
    };
  }
}

export const localDb = new PosLocalDatabase();
