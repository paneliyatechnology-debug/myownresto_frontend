import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PosLocalDatabase } from '../../../services/offline/localDatabase';
import { saveMenuCache } from '../../../services/offline/localMenuRepository';
import type { Category, MenuItem } from '../../../types/pos';
import { ensureAccountingDefaults } from '../../accounting/repositories/accountingRepository';
import { ensureCrmDefaults } from '../../crm/repositories/crmRepository';
import { createIngredient } from '../../inventory/services/ingredientService';
import { saveRecipe } from '../../inventory/services/recipeService';
import {
  createOutlet,
  DEFAULT_BRAND_ID,
  DEFAULT_ORG_ID,
  DEFAULT_OUTLET_ID,
  ensureMultiOutletDefaults,
  setOutletStatus,
} from '../../multiOutlet/repositories/multiOutletRepository';
import { setOutletMenuOverride } from '../../multiOutlet/services/menuInheritanceService';
import {
  ensureOnlineMenuSettings,
  updateOnlineMenuSettings,
} from '../repositories/onlineOrderingRepository';
import { validateItemCustomization } from '../services/customizationService';
import {
  addItemToOnlineCart,
  calculateOnlineCartTotals,
  getActiveOnlineCart,
  updateOnlineCartLineQty,
} from '../services/onlineCartService';
import {
  confirmOnlineOrderPayment,
  getPublicOrderTracking,
  placeOnlineOrder,
  transitionOnlineOrderStatus,
} from '../services/onlineOrderService';
import { confirmOnlinePayment } from '../services/paymentGatewayService';
import { loadPublicOutletMenu } from '../services/publicMenuService';
import {
  bulkGenerateTableQrs,
  createQrCode,
  regenerateQrToken,
  resolveQrToken,
  setQrCodeStatus,
} from '../services/qrCodeService';

const SAMPLE_CATEGORIES: Category[] = [
  { id: 'cat-mains', name: 'Mains', sortOrder: 1 },
  { id: 'cat-drinks', name: 'Beverages', sortOrder: 2 },
];

const SAMPLE_ITEMS: MenuItem[] = [
  {
    id: 'item-paneer',
    categoryId: 'cat-mains',
    name: 'Paneer Tikka',
    description: 'Chargrilled cottage cheese',
    dietaryType: 'veg',
    basePricePaise: 28000,
    gstRate: 5,
    gstMode: 'exclusive',
    kitchenStation: 'TANDOOR',
    isAvailable: true,
    variants: [
      { id: 'var-half', name: 'Half', pricePaise: 18000 },
      { id: 'var-full', name: 'Full', pricePaise: 28000, isDefault: true },
    ],
    addons: [
      { id: 'add-chutney', groupName: 'Dips', name: 'Mint Chutney', pricePaise: 2000, isRequired: true },
      { id: 'add-cheese', groupName: 'Extras', name: 'Extra Cheese', pricePaise: 4000 },
    ],
  },
  {
    id: 'item-chai',
    categoryId: 'cat-drinks',
    name: 'Masala Chai',
    dietaryType: 'veg',
    basePricePaise: 6000,
    gstRate: 5,
    gstMode: 'exclusive',
    kitchenStation: 'BAR',
    isAvailable: true,
  },
];

describe('Phase 8 — QR Menu, Online Ordering & Customer Order Management', () => {
  let db: PosLocalDatabase;

  beforeEach(async () => {
    db = new PosLocalDatabase(`pos_phase8_test_${crypto.randomUUID()}`);
    await db.isReady();
    await ensureMultiOutletDefaults(db);
    await ensureCrmDefaults(db);
    await ensureAccountingDefaults(db);
    await ensureOnlineMenuSettings(DEFAULT_OUTLET_ID, db);
    await saveMenuCache(DEFAULT_OUTLET_ID, SAMPLE_CATEGORIES, SAMPLE_ITEMS, 1, db);
    await db.tableCache.bulkPut([
      {
        id: 'tbl-1',
        outletId: DEFAULT_OUTLET_ID,
        floorId: 'floor-1',
        code: 'T1',
        name: 'Table 1',
        capacity: 4,
        status: 'free',
        version: 1,
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'tbl-2',
        outletId: DEFAULT_OUTLET_ID,
        floorId: 'floor-1',
        code: 'T2',
        name: 'Table 2',
        capacity: 4,
        status: 'free',
        version: 1,
        updatedAt: new Date().toISOString(),
      },
    ]);
  });

  afterEach(async () => {
    await db.delete();
  });

  it('manages QR lifecycle, validates active/inactive/invalid QR, and prevents table spoofing', async () => {
    const bulk = await bulkGenerateTableQrs(
      DEFAULT_OUTLET_ID,
      [
        { id: 'tbl-1', code: 'T1', name: 'Table 1' },
        { id: 'tbl-2', code: 'T2', name: 'Table 2' },
      ],
      'owner-1',
      db,
    );
    expect(bulk).toHaveLength(2);

    const resolved = await resolveQrToken(bulk[0].qrToken, db);
    expect(resolved.outletId).toBe(DEFAULT_OUTLET_ID);
    expect(resolved.tableCode).toBe('T1');

    // Invalid QR rejected
    await expect(resolveQrToken('qr_nonexistent', db)).rejects.toThrow('Invalid QR code');

    // Inactive QR rejected
    await setQrCodeStatus(bulk[0].id, 'inactive', 'owner-1', db);
    await expect(resolveQrToken(bulk[0].qrToken, db)).rejects.toThrow('inactive');

    // Regenerated token invalidates old token
    await setQrCodeStatus(bulk[0].id, 'active', 'owner-1', db);
    const oldToken = bulk[0].qrToken;
    const regen = await regenerateQrToken(bulk[0].id, 'owner-1', db);
    await expect(resolveQrToken(oldToken, db)).rejects.toThrow('Invalid QR code');
    const resolvedNew = await resolveQrToken(regen.qrToken, db);
    expect(resolvedNew.tableCode).toBe('T1');

    // Table tampering attempt at checkout is blocked
    const custom = validateItemCustomization(SAMPLE_ITEMS[1], {
      selectedAddonIds: [],
      quantity: 1,
    });
    expect(custom.valid).toBe(true);
    await expect(
      placeOnlineOrder(
        {
          outletSlug: resolvedNew.outletSlug,
          source: 'qr_menu',
          orderType: 'dine_in',
          qrToken: regen.qrToken,
          tableCode: 'T2', // Spoofed different table!
          customerName: 'Asha',
          customerPhone: '9876543210',
          paymentMethod: 'cash_at_outlet',
          lines: [custom.cartLine!],
        },
        db,
      ),
    ).rejects.toThrow('override QR-bound table');
  });

  it('resolves outlet-specific public menu with Phase 7 overrides and blocks suspended outlets', async () => {
    const settings = await ensureOnlineMenuSettings(DEFAULT_OUTLET_ID, db);
    await setOutletMenuOverride(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: DEFAULT_BRAND_ID,
        outletId: DEFAULT_OUTLET_ID,
        itemId: 'item-chai',
        pricePaiseOverride: 7500,
      },
      db,
    );

    const publicMenu = await loadPublicOutletMenu(settings.outletSlug, 'T1', db);
    const chai = publicMenu.items.find((i) => i.id === 'item-chai');
    expect(chai?.basePricePaise).toBe(7500);
    expect(publicMenu.table?.code).toBe('T1');

    // Suspended outlet blocks public menu
    await setOutletStatus(DEFAULT_OUTLET_ID, 'suspended', 'owner-1', db);
    await expect(loadPublicOutletMenu(settings.outletSlug, undefined, db)).rejects.toThrow(
      'not accepting online orders',
    );
  });

  it('validates item customizations and enforces single-outlet online cart isolation', async () => {
    // Missing required variant & required addon group
    const invalid = validateItemCustomization(SAMPLE_ITEMS[0], {
      selectedAddonIds: [],
      quantity: 1,
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.some((e) => e.includes('portion/variant'))).toBe(true);
    expect(invalid.errors.some((e) => e.includes('Dips'))).toBe(true);

    // Valid selection
    const valid = validateItemCustomization(SAMPLE_ITEMS[0], {
      selectedVariantId: 'var-full',
      selectedAddonIds: ['add-chutney'],
      quantity: 2,
      notes: 'Less spicy',
    });
    expect(valid.valid).toBe(true);
    expect(valid.cartLine?.unitPricePaise).toBe(28000);

    const settingsA = await ensureOnlineMenuSettings(DEFAULT_OUTLET_ID, db);
    await addItemToOnlineCart(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: DEFAULT_BRAND_ID,
        outletId: DEFAULT_OUTLET_ID,
        outletSlug: settingsA.outletSlug,
        orderType: 'dine_in',
        tableCode: 'T1',
        line: valid.cartLine!,
      },
      db,
    );

    const outletB = await createOutlet(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: DEFAULT_BRAND_ID,
        outletCode: 'SG-KOR',
        name: 'Koramangala',
      },
      db,
    );
    const settingsB = await ensureOnlineMenuSettings(outletB.id, db);
    const chaiLine = validateItemCustomization(SAMPLE_ITEMS[1], {
      selectedAddonIds: [],
      quantity: 1,
    }).cartLine!;

    // Mixing outlets in cart throws OUTLET_CART_CONFLICT
    await expect(
      addItemToOnlineCart(
        {
          organizationId: DEFAULT_ORG_ID,
          brandId: DEFAULT_BRAND_ID,
          outletId: outletB.id,
          outletSlug: settingsB.outletSlug,
          orderType: 'takeaway',
          line: chaiLine,
        },
        db,
      ),
    ).rejects.toThrow('OUTLET_CART_CONFLICT');

    // Explicit replace clears old outlet cart
    const replaced = await addItemToOnlineCart(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: DEFAULT_BRAND_ID,
        outletId: outletB.id,
        outletSlug: settingsB.outletSlug,
        orderType: 'takeaway',
        line: chaiLine,
        replaceOtherOutletCart: true,
      },
      db,
    );
    expect(replaced.outletId).toBe(outletB.id);
    expect(await getActiveOnlineCart(DEFAULT_OUTLET_ID, db)).toBeNull();

    const updated = await updateOnlineCartLineQty(outletB.id, replaced.lines[0].lineId, 2, db);
    expect(updated?.lines[0].quantity).toBe(3);
    const totals = calculateOnlineCartTotals(updated!.lines);
    expect(totals.subtotalPaise).toBe(18000);
  });

  it('places idempotent online order with coupon, CRM, KOT, inventory, accounting, and tracking security', async () => {
    // Setup recipe & stock for item-chai
    const milk = await createIngredient(
      {
        outletId: DEFAULT_OUTLET_ID,
        name: 'Milk',
        sku: 'MLK-01',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-ml',
        openingStock: 5000,
        costPerBaseUnitPaise: 5,
      },
      db,
    );
    await saveRecipe(
      {
        menuItemId: 'item-chai',
        menuItemName: 'Masala Chai',
        sellingPricePaise: 6000,
        yieldServings: 1,
        lines: [
          {
            id: 'rl-milk',
            ingredientId: milk.id,
            quantity: 150,
            unitId: 'unit-ml',
            wastagePct: 0,
            prepLossPct: 0,
            isOptional: false,
          },
        ],
      },
      db,
    );

    // Seed active coupon
    await db.crmCoupons.put({
      id: 'cpn-welcome',
      code: 'WELCOME20',
      name: 'Welcome ₹20 Off',
      description: 'Flat ₹20 off',
      discountType: 'flat',
      discountValue: 2000,
      minOrderPaise: 5000,
      usageLimit: 100,
      usedCount: 0,
      perCustomerLimit: 2,
      eligibleOrderTypes: [],
      eligibleOutletIds: [DEFAULT_OUTLET_ID],
      eligibleCategoryIds: [],
      eligibleItemIds: [],
      eligibleTierIds: [],
      stackableWithLoyalty: true,
      startDate: new Date(Date.now() - 86400000).toISOString(),
      endDate: new Date(Date.now() + 86400000).toISOString(),
      isActive: true,
      createdAt: new Date().toISOString(),
    });

    const settings = await ensureOnlineMenuSettings(DEFAULT_OUTLET_ID, db);
    const chaiLine = validateItemCustomization(SAMPLE_ITEMS[1], {
      selectedAddonIds: [],
      quantity: 2,
    }).cartLine!;

    const idemKey = 'idem-order-1';
    const order1 = await placeOnlineOrder(
      {
        outletSlug: settings.outletSlug,
        source: 'online_menu',
        orderType: 'takeaway',
        customerName: 'Rohan',
        customerPhone: '9988776655',
        couponCode: 'WELCOME20',
        paymentMethod: 'upi',
        lines: [chaiLine],
        idempotencyKey: idemKey,
      },
      db,
    );
    const order2 = await placeOnlineOrder(
      {
        outletSlug: settings.outletSlug,
        source: 'online_menu',
        orderType: 'takeaway',
        customerName: 'Rohan',
        customerPhone: '9988776655',
        couponCode: 'WELCOME20',
        paymentMethod: 'upi',
        lines: [chaiLine],
        idempotencyKey: idemKey,
      },
      db,
    );
    expect(order2.orderId).toBe(order1.orderId);
    expect(order1.onlineStatus).toBe('awaiting_payment');
    expect(order1.couponDiscountPaise).toBe(2000);

    // Tracking requires valid token
    await expect(getPublicOrderTracking(order1.orderId, 'wrong-token', db)).rejects.toThrow(
      'Invalid order tracking link',
    );
    const tracked = await getPublicOrderTracking(order1.orderId, order1.trackingToken, db);
    expect(tracked.orderNumber).toBe(order1.orderNumber);

    // Payment confirmation posts balanced journal & blocks duplicate callback
    const confirmed = await confirmOnlineOrderPayment(
      order1.orderId,
      'UPI-REF-101',
      { isSimulated: true },
      db,
    );
    expect(confirmed.paymentStatus).toBe('confirmed');
    expect(confirmed.onlineStatus).toBe('pending');
    expect(confirmed.accountingPosted).toBe(true);

    const payRec = await db.onlinePayments.where('orderId').equals(order1.orderId).first();
    const dupCallback = await confirmOnlinePayment(payRec!.id, 'UPI-REF-102', {}, db);
    expect(dupCallback.providerReference).toBe('UPI-REF-101');

    // Accept generates KOT & deducts inventory
    const accepted = await transitionOnlineOrderStatus(
      {
        orderId: order1.orderId,
        nextStatus: 'accepted',
        actorType: 'staff',
        actorId: 'staff-1',
      },
      db,
    );
    expect(accepted.kotCreated).toBe(true);
    expect(accepted.inventoryConsumed).toBe(true);

    const kots = await db.kotTickets.where('orderId').equals(order1.orderId).toArray();
    expect(kots).toHaveLength(1);

    const updatedMilk = await db.invIngredients.get(milk.id);
    expect(updatedMilk?.currentStock).toBe(4700); // 5000 - (150 * 2)

    // Preparing blocks customer cancellation
    await transitionOnlineOrderStatus(
      {
        orderId: order1.orderId,
        nextStatus: 'preparing',
        actorType: 'staff',
        actorId: 'staff-1',
      },
      db,
    );
    await expect(
      transitionOnlineOrderStatus(
        {
          orderId: order1.orderId,
          nextStatus: 'cancelled',
          actorType: 'customer',
          actorId: 'cust-1',
        },
        db,
      ),
    ).rejects.toThrow('kitchen preparation has started');

    // Staff cancellation reverses inventory, accounting, and marks payment refunded
    const cancelled = await transitionOnlineOrderStatus(
      {
        orderId: order1.orderId,
        nextStatus: 'cancelled',
        actorType: 'staff',
        actorId: 'staff-1',
        reason: 'Kitchen out of stock',
      },
      db,
    );
    expect(cancelled.onlineStatus).toBe('cancelled');
    expect(cancelled.paymentStatus).toBe('refunded');
    expect(cancelled.inventoryConsumed).toBe(false);
    expect(cancelled.accountingPosted).toBe(false);

    const restoredMilk = await db.invIngredients.get(milk.id);
    expect(restoredMilk?.currentStock).toBe(5000);
  });

  it('respects outlet online-ordering disable switch', async () => {
    const qr = await createQrCode(
      {
        outletId: DEFAULT_OUTLET_ID,
        qrType: 'outlet_menu',
        label: 'Counter QR',
      },
      db,
    );
    await updateOnlineMenuSettings(DEFAULT_OUTLET_ID, { qrOrderingEnabled: false }, 'owner-1', db);
    await expect(resolveQrToken(qr.qrToken, db)).rejects.toThrow('disabled');
  });
});
