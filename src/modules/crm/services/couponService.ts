import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { CartLine, OrderType } from '../../../types/pos';
import type { CouponUsageEntry, CrmCoupon } from '../types/crm';

export interface CouponValidationContext {
  code: string;
  billPaise: number;
  orderType: OrderType;
  outletId?: string;
  customerId?: string;
  customerTierId?: string;
  lines: CartLine[];
  nowIso?: string;
}

export interface CouponValidationResult {
  valid: boolean;
  coupon?: CrmCoupon;
  discountPaise: number;
  reason?: string;
}

export async function validateCoupon(
  ctx: CouponValidationContext,
  db: PosLocalDatabase = localDb,
): Promise<CouponValidationResult> {
  const code = ctx.code.trim().toUpperCase();
  if (!code) return { valid: false, discountPaise: 0, reason: 'Coupon code is required' };

  const coupon = await db.crmCoupons.where('code').equals(code).first();
  if (!coupon) return { valid: false, discountPaise: 0, reason: `Coupon "${code}" not found` };
  if (!coupon.isActive) return { valid: false, discountPaise: 0, reason: 'Coupon is inactive' };

  const now = new Date(ctx.nowIso || Date.now()).getTime();
  if (new Date(coupon.startDate).getTime() > now) {
    return { valid: false, discountPaise: 0, reason: 'Coupon is not active yet' };
  }
  if (new Date(coupon.endDate).getTime() < now) {
    return { valid: false, discountPaise: 0, reason: 'Coupon has expired' };
  }
  if (coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, discountPaise: 0, reason: 'Coupon global usage limit reached' };
  }
  if (ctx.billPaise < coupon.minOrderPaise) {
    return {
      valid: false,
      discountPaise: 0,
      reason: `Minimum order ₹${(coupon.minOrderPaise / 100).toFixed(2)} required`,
    };
  }
  if (coupon.eligibleOrderTypes.length > 0 && !coupon.eligibleOrderTypes.includes(ctx.orderType)) {
    return { valid: false, discountPaise: 0, reason: `Not valid for ${ctx.orderType} orders` };
  }
  if (
    coupon.eligibleOutletIds.length > 0 &&
    ctx.outletId &&
    !coupon.eligibleOutletIds.includes(ctx.outletId)
  ) {
    return { valid: false, discountPaise: 0, reason: 'Not valid at this outlet' };
  }
  if (coupon.eligibleTierIds.length > 0) {
    if (!ctx.customerTierId || !coupon.eligibleTierIds.includes(ctx.customerTierId)) {
      return { valid: false, discountPaise: 0, reason: 'Customer tier not eligible for this coupon' };
    }
  }
  if (ctx.customerId) {
    const custUsages = (await db.crmCouponUsage.where('couponId').equals(coupon.id).toArray()).filter(
      (u) => u.customerId === ctx.customerId,
    );
    if (custUsages.length >= coupon.perCustomerLimit) {
      return { valid: false, discountPaise: 0, reason: 'Per-customer coupon limit reached' };
    }
  }

  let eligibleSubtotal = ctx.billPaise;
  if (coupon.eligibleCategoryIds.length > 0 || coupon.eligibleItemIds.length > 0) {
    eligibleSubtotal = ctx.lines
      .filter((l) => {
        const catOk =
          coupon.eligibleCategoryIds.length === 0 ||
          coupon.eligibleCategoryIds.includes(l.item.categoryId);
        const itemOk =
          coupon.eligibleItemIds.length === 0 || coupon.eligibleItemIds.includes(l.item.id);
        return catOk && itemOk;
      })
      .reduce((s, l) => s + l.unitPricePaise * l.quantity, 0);

    if (eligibleSubtotal <= 0) {
      return { valid: false, discountPaise: 0, reason: 'No eligible items in cart for this coupon' };
    }
  }

  let discountPaise = 0;
  if (coupon.discountType === 'percent' || coupon.discountType === 'category_discount') {
    discountPaise = Math.round((eligibleSubtotal * coupon.discountValue) / 100);
  } else if (coupon.discountType === 'flat' || coupon.discountType === 'min_purchase') {
    discountPaise = Math.min(coupon.discountValue, eligibleSubtotal);
  } else if (coupon.discountType === 'free_item' || coupon.discountType === 'buy_x_get_y') {
    const cheapest = ctx.lines.reduce(
      (min, l) => (l.unitPricePaise < min ? l.unitPricePaise : min),
      ctx.lines[0]?.unitPricePaise ?? 0,
    );
    discountPaise = cheapest;
  }

  if (coupon.maxDiscountPaise && coupon.maxDiscountPaise > 0) {
    discountPaise = Math.min(discountPaise, coupon.maxDiscountPaise);
  }
  discountPaise = Math.min(discountPaise, ctx.billPaise);

  return { valid: true, coupon, discountPaise };
}

export async function recordCouponUsage(
  input: {
    couponId: string;
    couponCode: string;
    customerId?: string;
    orderId: string;
    discountPaise: number;
  },
  db: PosLocalDatabase = localDb,
): Promise<CouponUsageEntry> {
  const idempotencyKey = `coupon-${input.couponId}-${input.orderId}`;
  const existing = await db.crmCouponUsage.where('idempotencyKey').equals(idempotencyKey).first();
  if (existing) return existing;

  const usage: CouponUsageEntry = {
    id: crypto.randomUUID(),
    idempotencyKey,
    couponId: input.couponId,
    couponCode: input.couponCode,
    customerId: input.customerId,
    orderId: input.orderId,
    discountPaise: input.discountPaise,
    usedAt: new Date().toISOString(),
  };
  await db.crmCouponUsage.put(usage);

  const coupon = await db.crmCoupons.get(input.couponId);
  if (coupon) {
    await db.crmCoupons.update(coupon.id, { usedCount: coupon.usedCount + 1 });
  }
  return usage;
}
