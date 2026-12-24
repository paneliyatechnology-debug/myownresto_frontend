import type { CartLine, GstMode, GstRate } from '../../../types/pos';

export type OnlineOrderSource = 'pos' | 'qr_menu' | 'online_menu' | 'staff';

export type OnlineOrderType = 'dine_in' | 'takeaway' | 'pickup' | 'delivery';

export type OnlineOrderStatus =
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'awaiting_payment'
  | 'payment_failed';

export type OnlinePaymentMethod =
  | 'cash_at_outlet'
  | 'pay_at_pickup'
  | 'upi'
  | 'online_gateway';

export type OnlinePaymentStatus =
  | 'pending'
  | 'initiated'
  | 'confirmed'
  | 'failed'
  | 'cancelled'
  | 'refund_pending'
  | 'refund_review'
  | 'refunded';

export type QrCodeType =
  | 'outlet_menu'
  | 'table_ordering'
  | 'takeaway'
  | 'pickup'
  | 'campaign';

export interface QrCodeRecord {
  id: string;
  qrToken: string;
  organizationId: string;
  brandId: string;
  outletId: string;
  outletSlug: string;
  qrType: QrCodeType;
  label: string;
  tableId?: string | null;
  tableCode?: string | null;
  tableName?: string | null;
  campaignCode?: string | null;
  publicRoute: string;
  status: 'active' | 'inactive';
  scanCount: number;
  createdAt: string;
  updatedAt: string;
}

export type BookingPolicy = {slotMinutes:number;advance:boolean;week:Array<Array<{open:string;close:string}>>};
export interface OnlineMenuSettings {
  bookingPolicy?: BookingPolicy | null;
  id: string;
  outletId: string;
  organizationId: string;
  brandId: string;
  outletSlug: string;
  displayName: string;
  description?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  brandColor: string;
  buttonStyle: 'rounded' | 'pill' | 'square';
  menuLayout: 'grid' | 'list';
  locationText?: string;
  contactPhone?: string;
  openingHoursText?: string;
  closedDays: string[];
  onlineOrderingEnabled: boolean;
  qrOrderingEnabled: boolean;
  dineInEnabled: boolean;
  takeawayEnabled: boolean;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  guestCheckoutEnabled: boolean;
  minOrderPaise: number;
  maxOrderPaise: number;
  estimatedPrepMinutes: number;
  allowCancelBeforePreparing: boolean;
  enabledPaymentMethods: OnlinePaymentMethod[];
  orderingPolicyText?: string;
  featuredItemIds: string[];
  updatedAt: string;
}

export interface OnlineOrderItemSnapshot {
  lineId: string;
  itemId: string;
  itemName: string;
  variantName?: string;
  unitPricePaise: number;
  addons: Array<{ id: string; name: string; pricePaise: number }>;
  quantity: number;
  notes: string;
  gstRate: GstRate;
  gstMode: GstMode;
  lineTotalPaise: number;
}

export interface OnlineOrderRecord {
  slotMinutes?:number;
  paymentDeadline?:string|null;
  scheduledAt?: string | null;
  partySize?: number | null;
  served?: boolean;
  id: string;
  orderId: string;
  orderNumber: string;
  trackingToken: string;
  organizationId: string;
  brandId: string;
  outletId: string;
  outletName: string;
  source: OnlineOrderSource;
  orderType: OnlineOrderType;
  tableId?: string | null;
  tableCode?: string | null;
  qrToken?: string | null;
  customerId?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerNotes?: string;
  pickupTime?: string;
  pickupInstructions?: string;
  deliveryAddress?: string;
  couponCode?: string;
  couponDiscountPaise: number;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  serviceChargePaise: number;
  deliveryChargePaise: number;
  roundOffPaise: number;
  totalPaise: number;
  paymentMethod: OnlinePaymentMethod;
  paymentStatus: OnlinePaymentStatus;
  onlineStatus: OnlineOrderStatus;
  estimatedPrepMinutes: number;
  itemsSnapshot: OnlineOrderItemSnapshot[];
  rejectionReason?: string;
  cancellationReason?: string;
  idempotencyKey: string;
  inventoryConsumed: boolean;
  accountingPosted: boolean;
  kotCreated: boolean;
  submissionState: 'local_pending' | 'server_confirmed';
  createdAt: string;
  updatedAt: string;
}

export interface OnlineOrderEvent {
  id: string;
  orderId: string;
  outletId: string;
  eventType: string;
  fromStatus?: OnlineOrderStatus;
  toStatus?: OnlineOrderStatus;
  actorType: 'customer' | 'staff' | 'system';
  actorId: string;
  note?: string;
  createdAt: string;
}

export interface OnlinePaymentRecord {
  id: string;
  orderId: string;
  outletId: string;
  method: OnlinePaymentMethod;
  amountPaise: number;
  status: OnlinePaymentStatus;
  providerName: string;
  providerReference: string | null;
  isSimulated: boolean;
  idempotencyKey: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OnlineCartRecord {
  id: string;
  organizationId: string;
  brandId: string;
  outletId: string;
  outletSlug: string;
  orderType: OnlineOrderType;
  tableId?: string | null;
  tableCode?: string | null;
  qrToken?: string | null;
  couponCode?: string;
  lines: CartLine[];
  expiresAt: string;
  updatedAt: string;
}

export type NotificationChannel = 'in_app' | 'whatsapp' | 'sms' | 'email';

export interface OnlineNotificationRecord {
  id: string;
  orderId: string;
  outletId: string;
  channel: NotificationChannel;
  event: string;
  recipient: string;
  message: string;
  status: 'queued_local' | 'simulated' | 'delivered' | 'failed';
  createdAt: string;
}

export interface ModifierGroupRule {
  groupName: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
}
