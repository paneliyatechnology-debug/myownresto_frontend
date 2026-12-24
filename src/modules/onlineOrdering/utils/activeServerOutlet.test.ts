import { describe, expect, it } from 'vitest';
import { resolveServerOutletId } from './activeServerOutlet';

describe('resolveServerOutletId', () => {
  const outlets = [{ id: 'real-outlet', isActive: true }, { id: 'other-outlet', isActive: true }, { id: 'inactive', isActive: false }];
  it('uses the authenticated outlet instead of a local placeholder', () => {
    expect(resolveServerOutletId('real-outlet', 'outlet-default', outlets)).toBe('real-outlet');
  });
  it('honors a selected active server outlet', () => {
    expect(resolveServerOutletId('real-outlet', 'other-outlet', outlets)).toBe('other-outlet');
  });
  it('never falls back to an unavailable outlet', () => {
    expect(() => resolveServerOutletId('inactive', null, outlets)).toThrow();
  });
});
