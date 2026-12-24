import type { OrderType } from '../../../types/pos';

export type CustomerStatus = 'active' | 'archived';

export interface CommunicationConsent {
  id: string;
  customerId: string;
  whatsappOptIn: boolean;
  smsOptIn: boolean;
  emailOptIn: boolean;
  updatedAt: string;
}

export interface CrmCustomer {
  id: string;
  customerCode: string;
  name: string;
  phone: string;
  email?: string;
  dateOfBirth?: string; // YYYY-MM-DD
  anniversary?: string; // YYYY-MM-DD
  gender?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  notes?: string;
  tags: string[];
  preferredOutletId?: string;
  preferredOrderType?: OrderType;
  tierId?: string;
  referralCode: string;
  referredByCustomerId?: string;
  status: CustomerStatus;
  registrationDate: string;
  updatedAt: string;
  syncStatus: 'pending' | 'synced';
}

export interface LoyaltyProgram {
  id: string;
  name: string;
  pointsPerRupees: number; // e.g. 10 points per ₹100
  currencyUnitPaise: number; // e.g. 10000 paise (₹100)
  minEligiblePurchasePaise: number;
  maxPointsPerOrder: number;
  pointValuePaise: number; // e.g. 1 point = 100 paise (₹1)
  minRedeemPoints: number;
  maxRedeemPercentOfBill: number;
  eligibleOrderTypes: OrderType[];
  eligibleOutletIds: string[]; // empty = all outlets
  expiryDays: number;
  isActive: boolean;
  updatedAt: string;
}

export type TierEvaluationStrategy = 'lifetime_spend' | 'visits' | 'points';

export interface LoyaltyTier {
  id: string;
  name: string;
  rank: number;
  minSpendPaise: number;
  minVisits: number;
  minPoints: number;
  pointsMultiplier: number;
  discountPercent: number;
  benefits: string;
  allowAutoDowngrade: boolean;
  isActive: boolean;
}

export type LoyaltyLedgerType =
  | 'earn'
  | 'redeem'
  | 'expire'
  | 'adjustment'
  | 'refund_reversal'
  | 'campaign_bonus'
  | 'referral_bonus';

export interface LoyaltyLedgerEntry {
  id: string;
  idempotencyKey: string;
  customerId: string;
  orderId?: string;
  type: LoyaltyLedgerType;
  points: number; // positive for credit, negative for debit
  balanceAfter: number;
  reason: string;
  campaignId?: string;
  userId?: string;
  expiresAt?: string;
  createdAt: string;
}

export type WalletTxType = 'credit' | 'debit' | 'refund' | 'adjustment' | 'promo_credit';

export interface WalletLedgerEntry {
  id: string;
  idempotencyKey: string;
  customerId: string;
  orderId?: string;
  type: WalletTxType;
  amountPaise: number; // positive for credit, negative for debit
  balanceAfterPaise: number;
  reason: string;
  isPromotional: boolean;
  expiresAt?: string;
  createdAt: string;
}

export type CouponDiscountType =
  | 'percent'
  | 'flat'
  | 'free_item'
  | 'category_discount'
  | 'buy_x_get_y'
  | 'min_purchase';

export interface CrmCoupon {
  id: string;
  code: string;
  name: string;
  description?: string;
  discountType: CouponDiscountType;
  discountValue: number; // percent or paise
  minOrderPaise: number;
  maxDiscountPaise?: number;
  startDate: string;
  endDate: string;
  usageLimit: number;
  perCustomerLimit: number;
  usedCount: number;
  eligibleOrderTypes: OrderType[];
  eligibleOutletIds: string[];
  eligibleCategoryIds: string[];
  eligibleItemIds: string[];
  eligibleTierIds: string[];
  stackableWithLoyalty: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface CouponUsageEntry {
  id: string;
  idempotencyKey: string;
  couponId: string;
  couponCode: string;
  customerId?: string;
  orderId: string;
  discountPaise: number;
  usedAt: string;
}

export type CampaignType =
  | 'happy_hour'
  | 'weekend'
  | 'festival'
  | 'birthday'
  | 'anniversary'
  | 'first_order'
  | 'repeat_order'
  | 'loyalty_tier'
  | 'bonus_points';

export interface CrmCampaign {
  id: string;
  name: string;
  description?: string;
  type: CampaignType;
  channel: 'whatsapp' | 'sms' | 'email';
  segmentId?: string;
  discountPercent?: number;
  bonusPoints?: number;
  messageTemplate: string;
  startDate: string;
  endDate: string;
  status: 'draft' | 'active' | 'paused' | 'completed';
  sentCount: number;
  createdAt: string;
}

export type ReferralStatus = 'invited' | 'registered' | 'qualified' | 'rewarded' | 'cancelled';

export interface CrmReferral {
  id: string;
  idempotencyKey: string;
  referrerCustomerId: string;
  referredCustomerId: string;
  referralCode: string;
  status: ReferralStatus;
  rewardPoints: number;
  rewardWalletPaise: number;
  qualifyingOrderId?: string;
  createdAt: string;
  rewardedAt?: string;
}

export interface CustomerSegment {
  id: string;
  name: string;
  description: string;
  ruleType: 'new' | 'frequent' | 'vip' | 'inactive' | 'high_spending' | 'birthday_month' | 'loyalty_member';
  minVisits?: number;
  minSpendPaise?: number;
  inactiveDays?: number;
  memberIds: string[];
  refreshedAt: string;
}

export type FeedbackCategory = 'food' | 'service' | 'ambience' | 'delivery' | 'overall';

export interface CustomerFeedback {
  id: string;
  customerId?: string;
  orderId?: string;
  outletId: string;
  rating: 1 | 2 | 3 | 4 | 5;
  category: FeedbackCategory;
  comments: string;
  status: 'new' | 'reviewed' | 'resolved';
  createdAt: string;
}

export interface CustomerEvent {
  id: string;
  customerId: string;
  eventType: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface CustomerAnalytics {
  customerId: string;
  totalOrders: number;
  lifetimeValuePaise: number;
  averageOrderValuePaise: number;
  lastVisitDate: string | null;
  daysSinceLastVisit: number | null;
  preferredOrderType: OrderType | null;
  favoriteProducts: Array<{ name: string; count: number }>;
  loyaltyBalance: number;
  walletBalancePaise: number;
  promoWalletBalancePaise: number;
}
