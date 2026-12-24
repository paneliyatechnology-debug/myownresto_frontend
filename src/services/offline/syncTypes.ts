import type {
  AreaInfo,
  CartLine,
  Category,
  HeldOrder,
  MenuItem,
  OrderType,
  PaymentMethod,
  TableInfo,
} from '../../types/pos';

export type SyncStatus = 'pending' | 'queued' | 'processing' | 'synced' | 'failed' | 'conflict';
export type QueueStatus = 'pending' | 'processing' | 'synced' | 'failed' | 'blocked';
export type LocalOrderStatus = 'open' | 'kot_sent' | 'billed' | 'settled' | 'void';
export type LocalPaymentStatus =
  | 'Pending'
  | 'Initiated'
  | 'Confirmed'
  | 'Failed'
  | 'Cancelled'
  | 'AwaitingVerification';

export type NetworkConnectivityState = 'online' | 'offline' | 'server_unavailable' | 'syncing';

export type SyncEntityType =
  | 'order'
  | 'payment'
  | 'kot'
  | 'table'
  | 'device'
  | 'customer'
  | 'accounting'
  | 'outlet'
  | 'transfer'
  | 'online_order';
export type SyncActionType = 'create' | 'update' | 'void' | 'capture' | 'status';

export interface LocalOrder {
  id: string; // Primary key (equals localOrderId)
  localOrderId: string; // UUID
  serverOrderId: string | null;
  tenantId: string;
  outletId: string;
  deviceId: string;
  orderNumber: string; // Local reference e.g. L-DEV01-000001
  serverOrderNumber?: string | null;
  orderType: OrderType;
  tableId: string | null;
  waiterId: string | null;
  customerId: string | null;
  customerName?: string;
  customerPhone?: string;
  deliveryAddress?: string;
  guestCount?: number;
  items: CartLine[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  serviceChargePaise: number;
  deliveryChargePaise: number;
  roundOffPaise: number;
  totalPaise: number;
  paidPaise: number;
  paymentStatus: LocalPaymentStatus | 'unpaid' | 'partial' | 'paid';
  orderStatus: LocalOrderStatus;
  syncStatus: SyncStatus;
  reprintCount: number;
  voidReason?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  syncedAt: string | null;
  source?: 'pos' | 'qr_menu' | 'online_menu' | 'staff';
  trackingToken?: string;
  metadata?: Record<string, unknown>;
}

export interface LocalOrderItem {
  id: string;
  orderId: string;
  itemId: string;
  itemNameSnapshot: string;
  variantId: string | null;
  modifiers: Array<{ id: string; name: string; pricePaise: number }>;
  quantity: number;
  pricePaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  notes: string;
  kitchenStation: string;
  status: 'pending' | 'kot_sent' | 'cancelled';
  createdAt: string;
}

export interface LocalPayment {
  id: string;
  orderId: string;
  paymentId: string;
  method: PaymentMethod;
  amountPaise: number;
  tenderedPaise?: number;
  status: LocalPaymentStatus;
  transactionReference: string | null;
  providerReference: string | null;
  idempotencyKey: string;
  createdAt: string;
  syncStatus: SyncStatus;
}

export interface LocalKotItemSnapshot {
  lineId: string;
  itemId: string;
  name: string;
  variantName?: string;
  quantity: number;
  notes?: string;
  kitchenStation: string;
}

export interface LocalKotTicket {
  id: string;
  orderId: string;
  localKotId: string;
  serverKotId: string | null;
  kotNumber: string;
  kotType: 'new' | 'additional' | 'cancelled' | 'reprint';
  operationId: string;
  station: string;
  items: LocalKotItemSnapshot[];
  status: 'pending' | 'dispatched' | 'printed' | 'cancelled';
  createdAt: string;
  sentAt: string | null;
  syncStatus: SyncStatus;
}

export interface MenuCacheItem {
  id: string;
  outletId: string;
  categoryId: string;
  name: string;
  pricePaise: number;
  taxConfig: {
    gstRate: MenuItem['gstRate'];
    gstMode: MenuItem['gstMode'];
    hsnCode?: string | null;
  };
  variants: MenuItem['variants'];
  modifiers: MenuItem['addons'];
  availability: boolean;
  dineInAvailable?: boolean;
  takeawayAvailable?: boolean;
  dietaryType: MenuItem['dietaryType'];
  kitchenStation: string;
  barcode?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  version: number;
  updatedAt: string;
}

export interface CategoryCacheItem extends Category {
  outletId: string;
  updatedAt: string;
}

export interface AreaCacheItem extends AreaInfo {
  outletId: string;
  updatedAt: string;
}

export interface TableCacheItem {
  id: string;
  outletId: string;
  floorId: string;
  code: string;
  name: string;
  capacity: number;
  status: TableInfo['status'];
  activeOrderId?: string | null;
  version: number;
  updatedAt: string;
}

export interface CustomerCacheItem {
  id: string;
  customerId: string;
  name: string;
  phone: string;
  cachedAt: string;
}

export interface SyncQueueItem {
  saleRepairQueued?: boolean;
  id: string;
  operationId: string;
  entityType: SyncEntityType;
  entityId: string;
  action: SyncActionType;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  status: QueueStatus;
  attempts: number;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
  updatedAt: string;
  error: string | null;
}

export interface SyncLogEntry {
  id: string;
  operationId: string;
  event: string;
  entityType: SyncEntityType | 'system';
  entityId: string;
  status: 'info' | 'success' | 'warning' | 'error';
  message: string;
  createdAt: string;
}

export interface SettingEntry {
  id: string;
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface DeviceInfo {
  maxRetryAttempts?: number;
  id: string;
  deviceId: string;
  outletId: string;
  tenantId: string;
  deviceName: string;
  deviceType: 'web_pos' | 'tablet_pos' | 'terminal';
  deviceCode: string;
  registeredAt: string;
  lastSyncAt: string | null;
  syncVersion: number;
  status: 'unconfigured' | 'registered' | 'suspended';
}

export interface LocalSequence {
  id: string;
  key: string;
  currentValue: number;
  updatedAt: string;
}

export type ConflictType =
  | 'order_exists'
  | 'order_changed'
  | 'table_occupied'
  | 'menu_unavailable'
  | 'price_changed'
  | 'payment_status_changed'
  | 'outlet_changed'
  | 'device_invalid';

export interface SyncConflict {
  id: string;
  entityType: SyncEntityType;
  entityId: string;
  conflictType: ConflictType;
  localData: Record<string, unknown>;
  serverData: Record<string, unknown> | null;
  resolutionStatus: 'unresolved' | 'kept_local' | 'accepted_server' | 'merged';
  message: string;
  createdAt: string;
  resolvedAt: string | null;
}

export interface StoredHeldOrder extends HeldOrder {
  updatedAt: string;
}

export interface SyncAdapterResponse {
  ok: boolean;
  simulated?: boolean;
  serverId?: string;
  serverOrderNumber?: string;
  serverData?: Record<string, unknown>;
  unprintedStations?: string[];
  conflictType?: ConflictType;
  error?: string;
  retryable?: boolean;
}

/**
 * Abstraction for backend synchronization.
 * Allows swapping HTTP backend adapter vs Simulated offline-dev adapter.
 */
export interface SyncAdapter {
  readonly mode: 'http' | 'simulated';
  checkHealth(): Promise<{ ok: boolean; latencyMs: number; message?: string }>;
  registerDevice(device: DeviceInfo): Promise<SyncAdapterResponse>;
  syncOrder(
    action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse>;
  syncPayment(
    action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse>;
  syncKot(
    action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse>;
  syncTable(
    action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse>;
  fetchMenu(outletId: string): Promise<{
    categories: Category[];
    items: MenuItem[];
    version: number;
  }>;
  fetchTables(outletId: string): Promise<{
    areas: AreaInfo[];
    tables: TableInfo[];
    version: number;
  }>;
}

export interface BackupBundle {
  schemaVersion: number;
  exportedAt: string;
  deviceInfo: DeviceInfo | null;
  orders: LocalOrder[];
  orderItems: LocalOrderItem[];
  heldOrders: StoredHeldOrder[];
  payments: LocalPayment[];
  kotTickets: LocalKotTicket[];
  syncQueue: SyncQueueItem[];
  settings: SettingEntry[];
}

export interface SyncSummary {
  pendingOrders: number;
  pendingPayments: number;
  pendingKots: number;
  failedOps: number;
  queuedOps: number;
  unresolvedConflicts: number;
  lastSyncAt: string | null;
  isSimulated: boolean;
}

export interface StorageStats {
  dbName: string;
  status: 'ready' | 'error';
  usageBytes: number | null;
  quotaBytes: number | null;
  percentUsed: number | null;
  counts: {
    orders: number;
    payments: number;
    kotTickets: number;
    syncQueue: number;
    menuCache: number;
    tableCache: number;
  };
  warning: string | null;
}

/**
 * Persistence abstraction boundary so a future SQLite adapter (e.g. Electron / Capacitor)
 * can implement the same contract without rewriting POS business logic.
 */
export interface PosPersistenceAdapter {
  readonly engine: 'indexeddb-dexie' | 'sqlite';
  isReady(): Promise<boolean>;
  getStorageStats(): Promise<StorageStats>;
}
