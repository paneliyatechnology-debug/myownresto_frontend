import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../../api/client';
import {
  getTourStepsForUser,
  markTourCompleted,
  resetTourCompletion,
  shouldAutoStartTour,
} from './tourSteps';

const OWNER_USER: SessionUser = {
  id: 'user-owner-1',
  name: 'Jaydeep',
  role: 'owner',
  permissions: ['*'],
  tenantId: 't-1',
  outletId: 'o-1',
};

const KITCHEN_USER: SessionUser = {
  id: 'user-kitchen-1',
  name: 'Chef',
  role: 'kitchen',
  permissions: ['update_kds'],
  tenantId: 't-1',
  outletId: 'o-1',
};

describe('guided feature tour', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('auto-starts for a new user or new device and remembers completion per user+device', () => {
    expect(shouldAutoStartTour(OWNER_USER.id, 'dev-1')).toBe(true);

    markTourCompleted(OWNER_USER.id, 'dev-1');
    expect(shouldAutoStartTour(OWNER_USER.id, 'dev-1')).toBe(false);

    // Same user on a different device must see the tour
    expect(shouldAutoStartTour(OWNER_USER.id, 'dev-2')).toBe(true);

    // Different user on the same device must see the tour
    expect(shouldAutoStartTour(KITCHEN_USER.id, 'dev-1')).toBe(true);

    resetTourCompletion(OWNER_USER.id, 'dev-1');
    expect(shouldAutoStartTour(OWNER_USER.id, 'dev-1')).toBe(true);
  });

  it('filters tour steps according to user role permissions', () => {
    const ownerSteps = getTourStepsForUser(OWNER_USER);
    const kitchenSteps = getTourStepsForUser(KITCHEN_USER);

    expect(ownerSteps.some((s) => s.routeId === 'pos')).toBe(true);
    expect(ownerSteps.some((s) => s.routeId === 'roles')).toBe(true);
    expect(kitchenSteps.some((s) => s.routeId === 'kds')).toBe(true);
    expect(kitchenSteps.some((s) => s.routeId === 'roles')).toBe(false);
  });
});
