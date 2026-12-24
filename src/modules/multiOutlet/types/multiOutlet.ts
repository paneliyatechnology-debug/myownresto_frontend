import type { OrderType } from '../../../types/pos';

export type OutletType =
  | 'dine_in'
  | 'qsr'
  | 'cafe'
  | 'cloud_kitchen'
  | 'shop'
  | 'food_truck'
  | 'bakery'
  | 'other';

export type OutletStatus = 'active' | 'inactive' | 'suspended' | 'closed';

export type MultiOutletRole =
  | 'organization_owner'
  | 'organization_admin'
  | 'brand_manager'
  | 'regional_manager'
  | 'outlet_manager'
  | 'accountant'
  | 'inventory_manager'
  | 'purchase_manager'
  | 'cashier'
  | 'kitchen_staff'
  | 'delivery_staff';

export type DataScopeType = 'organization' | 'brand' | 'outlet';

export interface InheritableSettings {
  currency: string;
  timezone: string;
  enableDineIn: boolean;
  enableTakeaway: boolean;
  enableDelivery: boolean;
  enableTables: boolean;
  enableKot: boolean;
  enableCashManagement: boolean;
  receiptFooter: string;
  defaultGstRate: number;
}

export interface Organization {
  id: string;
  name: string;
  legalName: string;
  registrationNumber?: string;
  taxIdentifier?: string;
  address?: string;
  phone?: string;
  email?: string;
  currency: string;
  timezone: string;
  defaultSettings: InheritableSettings;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface Brand {
  id: string;
  organizationId: string;
  name: string;
  description?: string;
  logo?: string;
  defaultSettings: Partial<InheritableSettings>;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface Outlet {
  id: string;
  tenantId?: string;
  organizationId: string;
  brandId: string;
  outletCode: string;
  name: string;
  legalName?: string;
  outletType: OutletType;
  address?: string;
  city?: string;
  state?: string;
  country: string;
  postalCode?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  timezone: string;
  currency: string;
  status: OutletStatus;
  openingDate?: string;
  settingsOverrides: Partial<InheritableSettings>;
  createdAt: string;
  updatedAt: string;
}

export interface OutletUserAssignment {
  id: string;
  userId: string;
  userName: string;
  organizationId: string;
  brandIds: string[];
  outletIds: string[]; // empty for org-wide roles means all org outlets
  role: MultiOutletRole;
  permissions: string[];
  isActive: boolean;
  createdAt: string;
}

export interface OutletTerminal {
  id: string;
  organizationId: string;
  brandId: string;
  outletId: string;
  terminalCode: string;
  name: string;
  status: 'active' | 'inactive';
  assignedUserId?: string;
  lastActivityAt?: string;
  createdAt: string;
}

export interface OutletMenuOverride {
  id: string; // `${outletId}:${itemId}`
  organizationId: string;
  brandId: string;
  outletId: string;
  itemId: string;
  pricePaiseOverride?: number;
  isAvailableOverride?: boolean;
  prepTimeMinutes?: number;
  updatedAt: string;
}

export type TransferLifecycleStatus =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'dispatched'
  | 'in_transit'
  | 'received'
  | 'reconciled'
  | 'cancelled';

export interface StockTransferLine {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  requestedQty: number;
  dispatchedQty: number;
  receivedQty: number;
  damagedQty: number;
  missingQty: number;
}

export interface MultiOutletTransfer {
  id: string;
  transferNumber: string;
  organizationId: string;
  sourceOutletId: string;
  destinationOutletId: string;
  status: TransferLifecycleStatus;
  lines: StockTransferLine[];
  notes?: string;
  requestedBy: string;
  approvedBy?: string;
  dispatchedBy?: string;
  receivedBy?: string;
  dispatchIdempotencyKey?: string;
  receiveIdempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OutletAuditLog {
  id: string;
  organizationId: string;
  brandId?: string;
  outletId?: string;
  userId: string;
  entityType: string;
  entityId: string;
  action: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string;
  createdAt: string;
}

export interface ActiveDataScope {
  organizationId: string;
  brandId: string;
  outletId: string;
  terminalId?: string;
  userId: string;
  role: MultiOutletRole;
}

export interface EffectiveMenuResolution {
  itemId: string;
  effectivePricePaise: number;
  effectiveAvailable: boolean;
  isOverridden: boolean;
}

export type SupportedOrderType = OrderType;
