import { describe, expect, it } from 'vitest';
import { paymentMethodsForOrder } from './checkoutOptions';

describe('payment methods for order types', () => {
  const methods = ['cash_at_outlet', 'pay_at_pickup', 'upi', 'online_gateway'] as const;
  it('only offers pay at pickup for pickup and takeaway orders', () => {
    expect(paymentMethodsForOrder([...methods], 'dine_in')).not.toContain('pay_at_pickup');
    expect(paymentMethodsForOrder([...methods], 'delivery')).not.toContain('pay_at_pickup');
    expect(paymentMethodsForOrder([...methods], 'pickup')).toContain('pay_at_pickup');
    expect(paymentMethodsForOrder([...methods], 'takeaway')).toContain('pay_at_pickup');
  });
  it('respects the methods enabled for the outlet', () => {
    expect(paymentMethodsForOrder(['upi'], 'pickup')).toEqual(['upi']);
    expect(paymentMethodsForOrder(['pay_at_pickup'], 'delivery')).toEqual([]);
  });
});
