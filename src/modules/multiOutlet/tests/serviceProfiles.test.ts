import { describe, expect, it } from 'vitest';
import { serviceProfile, offeredFor, workflows } from '../services/serviceProfiles';

describe('outlet billing modes', () => {
  it('keeps existing restaurants on table service', () => {
    expect(serviceProfile()).toMatchObject({ first: 'dine_in', tables: true, kitchen: true });
  });
  it('bypasses tables and kitchen for shop sales', () => {
    expect(serviceProfile('shop')).toMatchObject({
      first: 'takeout', modes: ['takeout', 'delivery'], tables: false, kitchen: false,
    });
  });
  it.each(['food_truck', 'qsr', 'bakery'] as const)('keeps tickets without tables for %s', type => {
    expect(serviceProfile(type)).toMatchObject({ first: 'takeout', tables: false, kitchen: true });
  });
  it('starts with delivery for cloud kitchens and respects enabled channels', () => {
    expect(serviceProfile('cloud_kitchen').first).toBe('delivery');
    expect(serviceProfile('cloud_kitchen', { enableDelivery: false }).first).toBe('takeout');
    expect(serviceProfile('cafe', { enableDineIn: false }).first).toBe('takeout');
  });
});

describe('service workflow', () => {
  it('keeps older cached items available and checks each configured POS channel independently', () => {
    expect(offeredFor({}, 'takeout')).toBe(true);
    expect(offeredFor({ dineInAvailable: false }, 'dine_in')).toBe(false);
    expect(offeredFor({ dineInAvailable: false }, 'takeout')).toBe(true);
    expect(offeredFor({ takeawayAvailable: false }, 'takeout')).toBe(false);
    expect(offeredFor({ takeawayAvailable: false }, 'delivery')).toBe(true);
  });

  it('prioritizes the right operational tools', () => {
    expect(workflows.shop.shortcuts).not.toContain('kds');
    expect(workflows.cloud_kitchen.shortcuts[0]).toBe('online_orders');
    expect(workflows.bakery.reports[0]).toBe('batch-expiry-report');
    expect(workflows.food_truck.stock).toBe('audit');
  });
});
