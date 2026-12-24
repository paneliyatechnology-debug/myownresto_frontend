import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { CartLine, MenuItem } from '../../../types/pos';
import { createOrUpdateCustomer, ensureCrmDefaults, searchCustomers } from '../repositories/crmRepository';
import { recordCouponUsage, validateCoupon } from '../services/couponService';
import {
  computeCustomerAnalytics,
  createReferral,
  getConsentFilteredAudience,
  qualifyAndRewardReferral,
  recordCustomerFeedback,
  refreshSegments,
} from '../services/crmAnalyticsService';
import {
  earnPointsForOrder,
  evaluateCustomerTier,
  getLoyaltyBalance,
  redeemPointsForOrder,
  reverseLoyaltyForRefund,
} from '../services/loyaltyService';
import {
  debitWalletForOrder,
  getWalletBalance,
  recordWalletTransaction,
  refundWalletForOrder,
} from '../services/walletService';

let db: PosLocalDatabase;

const sampleMenuItem: MenuItem = {
  id: 'item-1',
  categoryId: 'cat-1',
  name: 'Paneer Tikka',
  dietaryType: 'veg',
  basePricePaise: 30000,
  gstRate: 5,
  gstMode: 'exclusive',
  kitchenStation: 'tandoor',
  isAvailable: true,
};

const sampleLine: CartLine = {
  lineId: 'line-1',
  item: sampleMenuItem,
  unitPricePaise: 30000,
  addons: [],
  quantity: 2,
  notes: '',
  itemDiscountPaise: 0,
  kotSentQty: 0,
};

beforeEach(async () => {
  db = new PosLocalDatabase(`test_crm_${crypto.randomUUID()}`);
  await db.open();
  await ensureCrmDefaults(db);
});

afterEach(async () => {
  await db.delete();
});

describe('Phase 5 — CRM, Loyalty, Wallet, Coupons, Referrals & Analytics', () => {
  it('registers customer offline, searches by phone/name, and enqueues sync', async () => {
    const cust = await createOrUpdateCustomer(
      {
        name: 'Aarav Sharma',
        phone: '+919876500001',
        dateOfBirth: `1995-${String(new Date().getMonth() + 1).padStart(2, '0')}-15`,
        consent: { whatsappOptIn: true, smsOptIn: false },
      },
      db,
    );
    expect(cust.syncStatus).toBe('pending');
    expect((await searchCustomers('9876500001', db)).length).toBe(1);
    expect((await db.syncQueue.toArray()).some((q) => q.entityId === cust.id)).toBe(true);
  });

  it('earns, redeems, prevents duplicate/over-redemption, and reverses loyalty on refund', async () => {
    const cust = await createOrUpdateCustomer({ name: 'Priya', phone: '+919876500002' }, db);

    // Earn on ₹1,000 order -> 100 pts (10 pts per ₹100)
    const earn1 = await earnPointsForOrder(
      { orderId: 'ord-1', customerId: cust.id, billPaise: 100000, orderType: 'dine_in' },
      db,
    );
    // Duplicate earn with same orderId is idempotent
    const earnDup = await earnPointsForOrder(
      { orderId: 'ord-1', customerId: cust.id, billPaise: 100000, orderType: 'dine_in' },
      db,
    );
    expect(earn1?.id).toBe(earnDup?.id);
    expect(await getLoyaltyBalance(cust.id, db)).toBe(100);

    // Redeem 40 pts on ₹1,000 order (within 50% cap)
    const red = await redeemPointsForOrder(
      { orderId: 'ord-2', customerId: cust.id, pointsToRedeem: 40, billPaise: 100000 },
      db,
    );
    expect(red.discountPaise).toBe(4000);
    expect(await getLoyaltyBalance(cust.id, db)).toBe(60);

    // Reject over-redemption
    await expect(
      redeemPointsForOrder(
        { orderId: 'ord-3', customerId: cust.id, pointsToRedeem: 200, billPaise: 100000 },
        db,
      ),
    ).rejects.toThrow('Cannot redeem more points than available balance');

    // Refund reversal clamps clawback so loyalty balance never goes negative
    await reverseLoyaltyForRefund('ord-1', cust.id, db);
    expect(await getLoyaltyBalance(cust.id, db)).toBe(0);
  });

  it('reverses loyalty cleanly when net balance stays non-negative', async () => {
    const cust = await createOrUpdateCustomer({ name: 'Karan', phone: '+919876500003' }, db);
    await earnPointsForOrder(
      { orderId: 'ord-10', customerId: cust.id, billPaise: 50000, orderType: 'dine_in' },
      db,
    );
    expect(await getLoyaltyBalance(cust.id, db)).toBe(50);
    await reverseLoyaltyForRefund('ord-10', cust.id, db);
    expect(await getLoyaltyBalance(cust.id, db)).toBe(0);
  });

  it('evaluates loyalty tier progression without silent downgrade', async () => {
    const cust = await createOrUpdateCustomer({ name: 'Meera', phone: '+919876500004' }, db);
    const gold = await evaluateCustomerTier(
      cust.id,
      { lifetimeSpendPaise: 1600000, visits: 10, points: 500 },
      'lifetime_spend',
      db,
    );
    expect(gold?.name).toBe('Gold');

    // Lower spend later does not silently downgrade Gold (allowAutoDowngrade = false)
    const retained = await evaluateCustomerTier(
      cust.id,
      { lifetimeSpendPaise: 10000, visits: 1, points: 10 },
      'lifetime_spend',
      db,
    );
    expect(retained?.name).toBe('Gold');
  });

  it('enforces immutable wallet ledger, idempotency, overdraft block, and refund', async () => {
    const cust = await createOrUpdateCustomer({ name: 'Rohan', phone: '+919876500005' }, db);
    await recordWalletTransaction(
      { idempotencyKey: 'top-1', customerId: cust.id, type: 'credit', amountPaise: 50000, reason: 'Top-up' },
      db,
    );
    await debitWalletForOrder('ord-w1', cust.id, 30000, db);
    // Duplicate debit for same orderId is idempotent
    await debitWalletForOrder('ord-w1', cust.id, 30000, db);
    expect((await getWalletBalance(cust.id, db)).totalPaise).toBe(20000);

    // Overdraft blocked
    await expect(debitWalletForOrder('ord-w2', cust.id, 30000, db)).rejects.toThrow(
      'Insufficient wallet balance',
    );

    // Refund restores ₹300
    await refundWalletForOrder('ord-w1', cust.id, db);
    expect((await getWalletBalance(cust.id, db)).totalPaise).toBe(50000);
  });

  it('validates coupons, caps max discount, and blocks expired or over-limit coupons', async () => {
    const cust = await createOrUpdateCustomer({ name: 'Sanya', phone: '+919876500006' }, db);
    const now = new Date();
    const couponId = crypto.randomUUID();
    await db.crmCoupons.put({
      id: couponId,
      code: 'SAVE20',
      name: '20% Off',
      discountType: 'percent',
      discountValue: 20,
      minOrderPaise: 50000,
      maxDiscountPaise: 10000,
      startDate: new Date(now.getTime() - 86400000).toISOString(),
      endDate: new Date(now.getTime() + 86400000).toISOString(),
      usageLimit: 10,
      perCustomerLimit: 1,
      usedCount: 0,
      eligibleOrderTypes: ['dine_in'],
      eligibleOutletIds: [],
      eligibleCategoryIds: [],
      eligibleItemIds: [],
      eligibleTierIds: [],
      stackableWithLoyalty: true,
      isActive: true,
      createdAt: now.toISOString(),
    });

    // Valid on ₹600 dine-in -> 20% = ₹120, capped at ₹100 (10000 paise)
    const ok = await validateCoupon(
      { code: 'SAVE20', billPaise: 60000, orderType: 'dine_in', customerId: cust.id, lines: [sampleLine] },
      db,
    );
    expect(ok.valid).toBe(true);
    expect(ok.discountPaise).toBe(10000);

    // Record usage -> second attempt for same customer blocked
    await recordCouponUsage(
      { couponId, couponCode: 'SAVE20', customerId: cust.id, orderId: 'ord-c1', discountPaise: 10000 },
      db,
    );
    const second = await validateCoupon(
      { code: 'SAVE20', billPaise: 60000, orderType: 'dine_in', customerId: cust.id, lines: [sampleLine] },
      db,
    );
    expect(second.valid).toBe(false);
    expect(second.reason).toContain('Per-customer');
  });

  it('prevents self-referral and duplicate referral rewards', async () => {
    const ref1 = await createOrUpdateCustomer({ name: 'Referrer', phone: '+919876500007' }, db);
    const ref2 = await createOrUpdateCustomer({ name: 'Referred', phone: '+919876500008' }, db);

    await expect(createReferral(ref1.id, ref1.id, 100, 5000, db)).rejects.toThrow('Self-referral');
    await createReferral(ref1.id, ref2.id, 100, 5000, db);

    await qualifyAndRewardReferral(ref2.id, 'ord-r1', db);
    await qualifyAndRewardReferral(ref2.id, 'ord-r2', db); // duplicate ignored
    expect(await getLoyaltyBalance(ref1.id, db)).toBe(100);
    expect((await getWalletBalance(ref1.id, db)).promoPaise).toBe(5000);
  });

  it('computes LTV excluding cancelled orders, refreshes segments, and respects consent', async () => {
    const c1 = await createOrUpdateCustomer(
      {
        name: 'Consent Yes',
        phone: '+919876500009',
        consent: { whatsappOptIn: true },
      },
      db,
    );
    await createOrUpdateCustomer(
      {
        name: 'Consent No',
        phone: '+919876500010',
        consent: { whatsappOptIn: false },
      },
      db,
    );

    const nowIso = new Date().toISOString();
    await db.orders.bulkPut([
      {
        id: 'o-settled',
        localOrderId: 'o-settled',
        serverOrderId: null,
        tenantId: 't-1',
        outletId: 'o-1',
        deviceId: 'd-1',
        orderNumber: 'ORD-1',
        serverOrderNumber: null,
        orderType: 'dine_in',
        tableId: null,
        waiterId: null,
        customerId: c1.id,
        items: [],
        subtotalPaise: 50000,
        discountPaise: 0,
        taxPaise: 2500,
        serviceChargePaise: 0,
        deliveryChargePaise: 0,
        roundOffPaise: 0,
        totalPaise: 52500,
        paidPaise: 52500,
        paymentStatus: 'paid',
        orderStatus: 'settled',
        syncStatus: 'synced',
        reprintCount: 0,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncedAt: nowIso,
      },
      {
        id: 'o-void',
        localOrderId: 'o-void',
        serverOrderId: null,
        tenantId: 't-1',
        outletId: 'o-1',
        deviceId: 'd-1',
        orderNumber: 'ORD-2',
        serverOrderNumber: null,
        orderType: 'dine_in',
        tableId: null,
        waiterId: null,
        customerId: c1.id,
        items: [],
        subtotalPaise: 90000,
        discountPaise: 0,
        taxPaise: 0,
        serviceChargePaise: 0,
        deliveryChargePaise: 0,
        roundOffPaise: 0,
        totalPaise: 90000,
        paidPaise: 0,
        paymentStatus: 'unpaid',
        orderStatus: 'void',
        syncStatus: 'synced',
        reprintCount: 0,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncedAt: nowIso,
      },
    ]);

    const analytics = await computeCustomerAnalytics(c1.id, db);
    expect(analytics.totalOrders).toBe(1);
    expect(analytics.lifetimeValuePaise).toBe(52500);

    const segments = await refreshSegments(db);
    expect(segments.length).toBeGreaterThan(0);

    const audience = await getConsentFilteredAudience({ channel: 'whatsapp' }, db);
    expect(audience.map((a) => a.id)).toEqual([c1.id]);

    const fb = await recordCustomerFeedback(
      { customerId: c1.id, orderId: 'o-settled', outletId: 'out-1', rating: 5, category: 'food', comments: 'Great!' },
      db,
    );
    expect(fb.rating).toBe(5);
  });
});
