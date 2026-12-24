import { describe, expect, it } from 'vitest';
import { CartLine, MenuItem } from '../types/pos';
import { calculateBill, splitEvenlyPaise, validateSplitPayments } from './billing';

const makeItem = (overrides: Partial<MenuItem> = {}): MenuItem => ({
  id: 'item-1',
  categoryId: 'cat-1',
  name: 'Paneer Tikka',
  dietaryType: 'veg',
  basePricePaise: 20000,
  gstRate: 5,
  gstMode: 'exclusive',
  kitchenStation: 'tandoor',
  isAvailable: true,
  ...overrides,
});

const makeLine = (item: MenuItem, quantity = 1, extra: Partial<CartLine> = {}): CartLine => ({
  lineId: 'line-1',
  item,
  unitPricePaise: item.basePricePaise,
  addons: [],
  quantity,
  notes: '',
  itemDiscountPaise: 0,
  kotSentQty: 0,
  ...extra,
});

describe('billing.ts (centralized POS billing engine)', () => {
  it('calculates the requested café receipt and cash change in paise', () => {
    const cappuccino = makeItem({ id: 'coffee', name: 'Cappuccino', basePricePaise: 14000 });
    const fries = makeItem({ id: 'fries', name: 'Fries', basePricePaise: 12000 });
    const result = calculateBill([makeLine(cappuccino, 2), makeLine(fries, 1, { lineId: 'fries-line' })], { discountType: 'percent', discountValue: 10 });
    expect(result.subtotalPaise).toBe(40000);
    expect(result.totalDiscountPaise).toBe(4000);
    expect(result.gstPaise).toBe(1800);
    expect(result.grandTotalPaise).toBe(37800);
    expect(validateSplitPayments(result.grandTotalPaise, [{ id: 'cash', method: 'cash', amountPaise: 37800, tenderedPaise: 50000, verified: true }]).valid).toBe(true);
    expect(50000 - result.grandTotalPaise).toBe(12200);
  });

  it('supports a fixed discount and zero tax', () => {
    const item = makeItem({ basePricePaise: 40000, gstRate: 0 });
    const result = calculateBill([makeLine(item)], { discountType: 'flat', discountValue: 4000 });
    expect(result.totalDiscountPaise).toBe(4000);
    expect(result.gstPaise).toBe(0);
    expect(result.grandTotalPaise).toBe(36000);
  });
  it('computes exclusive 5% GST, CGST/SGST, and grand total', () => {
    const res = calculateBill([makeLine(makeItem(), 2)], {
      discountType: 'percent',
      discountValue: 0,
    });
    expect(res.subtotalPaise).toBe(40000);
    expect(res.gstPaise).toBe(2000);
    expect(res.cgstPaise).toBe(1000);
    expect(res.sgstPaise).toBe(1000);
    expect(res.grandTotalPaise).toBe(42000);
  });

  it('computes inclusive 18% GST accurately', () => {
    const item = makeItem({ basePricePaise: 11800, gstRate: 18, gstMode: 'inclusive' });
    const res = calculateBill([makeLine(item, 1)], {
      discountType: 'flat',
      discountValue: 0,
    });
    expect(res.taxablePaise).toBe(10000);
    expect(res.gstPaise).toBe(1800);
    expect(res.grandTotalPaise).toBe(11800);
  });

  it('applies item + order discounts, service charge, delivery charge, and round-off', () => {
    const item = makeItem({ basePricePaise: 25000, gstRate: 5, gstMode: 'exclusive' });
    const line = makeLine(item, 2, {
      addons: [{ id: 'a1', name: 'Extra Cheese', pricePaise: 5000 }],
      itemDiscountPaise: 5000,
    });
    // Gross = (25000+5000)*2 = 60000; after itemDisc = 55000
    // 10% order discount = 5500; net = 49500; 5% GST = 2475; service 5% of 49500 = 2475; delivery = 3000
    // raw = 49500 + 2475 + 2475 + 3000 = 57450 -> rounded to nearest rupee 57500 (+50)
    const res = calculateBill([line], {
      discountType: 'percent',
      discountValue: 10,
      serviceChargeRate: 5,
      deliveryChargePaise: 3000,
    });
    expect(res.subtotalPaise).toBe(60000);
    expect(res.itemDiscountPaise).toBe(5000);
    expect(res.orderDiscountPaise).toBe(5500);
    expect(res.gstPaise).toBe(2475);
    expect(res.serviceChargePaise).toBe(2475);
    expect(res.deliveryChargePaise).toBe(3000);
    expect(res.roundOffPaise).toBe(50);
    expect(res.grandTotalPaise).toBe(57500);
  });

  it('splits bill evenly conserving exact paise', () => {
    expect(splitEvenlyPaise(10001, 3)).toEqual([3334, 3334, 3333]);
  });

  it('validates split payments and blocks unverified UPI or overpayment', () => {
    expect(
      validateSplitPayments(50000, [
        { id: '1', method: 'cash', amountPaise: 20000, tenderedPaise: 20000, verified: true },
        { id: '2', method: 'upi', amountPaise: 30000, verified: false },
      ]).valid,
    ).toBe(false);

    expect(
      validateSplitPayments(50000, [
        { id: '1', method: 'cash', amountPaise: 20000, tenderedPaise: 20000, verified: true },
        { id: '2', method: 'upi', amountPaise: 30000, verified: true },
      ]).valid,
    ).toBe(true);

    expect(
      validateSplitPayments(50000, [
        { id: '1', method: 'cash', amountPaise: 60000, verified: true },
      ]).valid,
    ).toBe(false);
  });

  it('rejects cash received below the cash amount and allows partial mode when enabled', () => {
    expect(validateSplitPayments(10000, [{ id: 'cash', method: 'cash', amountPaise: 10000, tenderedPaise: 9000, verified: true }]).valid).toBe(false);
    expect(validateSplitPayments(10000, [{ id: 'cash', method: 'cash', amountPaise: 10000, tenderedPaise: 12000, verified: true }]).valid).toBe(true);
    const partial = validateSplitPayments(
      230000,
      [{ id: 'cash', method: 'cash', amountPaise: 220000, tenderedPaise: 220000, verified: true }],
      { allowPartial: true },
    );
    expect(partial.valid).toBe(true);
    expect(partial.balancePaise).toBe(10000);
  });
});
