import { describe, expect, it } from 'vitest';
import { normalizePublicTrackingResponse } from '../services/publicTrackingResponse';

describe('public order tracking response', () => {
  it('renders server items without optional addons or notes', () => {
    const order = normalizePublicTrackingResponse({ orderId: 'id', orderNumber: 'ONL-1', orderType: 'dine_in', onlineStatus: 'pending', paymentStatus: 'confirmed', paymentMethod: 'online_gateway', items: [{ itemName: 'Dosa', quantity: 2, lineTotalPaise: 20000 }], totalPaise: 20000 });
    expect(order.items[0].addons).toEqual([]);
    expect(order.items[0].notes).toBe('');
    expect(order.totalPaise).toBe(20000);
  });
  it('rejects incomplete tracking responses instead of crashing while rendering', () => {
    expect(() => normalizePublicTrackingResponse({ items: [] })).toThrow('Invalid order tracking response');
  });
});
