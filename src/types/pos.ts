export type GstRate = 0 | 5 | 12 | 18 | 28;
export type GstMode = 'inclusive' | 'exclusive';
export type OrderType = 'dine_in' | 'takeout' | 'delivery';
export type PaymentMethod = 'cash' | 'upi' | 'card' | 'wallet' | 'credit';

export interface Category {
  id: string;
  name: string;
  sortOrder?: number;
}

export interface ItemVariant {
  id: string;
  name: string;
  pricePaise: number;
  isDefault?: boolean;
}

export interface ItemAddon {
  id: string;
  groupName: string;
  name: string;
  pricePaise: number;
  isRequired?: boolean;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description?: string | null;
  dietaryType: 'veg' | 'non_veg' | 'egg';
  basePricePaise: number;
  gstRate: GstRate;
  gstMode: GstMode;
  hsnCode?: string | null;
  barcode?: string | null;
  imageUrl?: string | null;
  kitchenStation: string;
  dineInAvailable?: boolean;
  takeawayAvailable?: boolean;
  isAvailable: boolean;
  variants?: ItemVariant[];
  addons?: ItemAddon[];
}

export interface AreaInfo {
  id: string;
  name: string;
}

export interface TableActiveOrderSummary {
  id: string;
  orderNumber: string;
  status: 'open' | 'kot_sent' | 'billed' | 'settled' | 'void';
  version: number;
  guestCount: number;
  itemCount: number;
  unsentKotCount: number;
  totalPaise: number;
  cancellationStatus: 'none' | 'pending_approval' | 'approved' | 'rejected';
  lastEditedByName?: string | null;
  lineCount?: number;
  items?: Array<{
    id: string;
    itemName: string;
    quantity: number;
    addedByName?: string | null;
  }>;
  kots?: Array<{ status: 'new' | 'preparing' | 'ready' | 'served' }>;
}

export interface TableInfo {
  id: string;
  areaId?: string;
  code: string;
  name: string;
  capacity: number;
  status: 'free' | 'running' | 'billed' | 'reserved' | 'seated' | 'cleaning';
  activeOrderId?: string | null;
  mergedIntoTableId?: string | null;
  activeOrder?: TableActiveOrderSummary | null;
}

export interface CartLine {
  lineId: string;
  item: MenuItem;
  variantName?: string;
  unitPricePaise: number;
  addons: Array<{ id: string; name: string; pricePaise: number }>;
  quantity: number;
  notes: string;
  itemDiscountPaise: number;
  kotSentQty: number;
  addedByName?: string | null;
  updatedByName?: string | null;
}

export interface HeldOrder {
  heldBy?: string;
  holdSource?: "manual" | "switch";
  outletId?: string;
  liveOrderId?: string | null;
  serviceChargeRate?: number;
  useIgst?: boolean;
  selectedCustomer?: import('../modules/crm/components/PosCustomerBar').PosSelectedCustomerState | null;
  couponCode?: string;
  appliedCouponId?: string | null;
  appliedCouponDiscountPaise?: number;
  pointsToRedeem?: number;
  activeOrderId?: string | null;
  activeOrderNumber?: string;
  id: string;
  label: string;
  savedAt: string;
  orderType: OrderType;
  tableId: string;
  guestCount: number;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryChargePaise: number;
  discountType: 'percent' | 'flat';
  discountValue: number;
  cart: CartLine[];
}

export interface PaymentSplitEntry {
  id: string;
  method: PaymentMethod;
  amountPaise: number;
  tenderedPaise?: number;
  reference?: string;
  verified: boolean;
}
