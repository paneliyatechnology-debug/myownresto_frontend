import { describe, expect, it } from 'vitest';
import { businessView } from '../services/businessView';
import { businessTypes, serviceProfile } from '../services/serviceProfiles';
import type { OutletType } from '../types/multiOutlet';

describe('Business workspace', () => {
  it.each(Object.keys(businessTypes) as OutletType[])('selects the right tools for %s', type => {
    const view = businessView(serviceProfile(type));
    expect(view.tables).toBe(['dine_in', 'cafe', 'other'].includes(type));
    expect(view.kitchen).toBe(type !== 'shop');
    expect(view.modes).toContain(view.first);
    expect(view.label('accounting', 'Accounting & GST')).toBe('Accounting & GST');
  });
  it('can switch between a shop and a restaurant without mutating route names', () => {
    const shop = businessView(serviceProfile('shop'));
    expect(shop.label('menu', 'Menu')).toBe('Products & pricing');
    expect(shop.section('Restaurant Setup')).toBe('Store setup');
    expect(businessView(serviceProfile()).label('menu', 'Menu')).toBe('Menu');
  });
});
