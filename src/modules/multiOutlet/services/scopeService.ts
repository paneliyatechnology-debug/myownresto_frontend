import { activeOutletId, getSessionUser } from '../../../api/client';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import {
  DEFAULT_BRAND_ID,
  DEFAULT_INHERITABLE_SETTINGS,
  DEFAULT_ORG_ID,
  DEFAULT_OUTLET_ID,
  DEFAULT_TERMINAL_ID,
  ensureMultiOutletDefaults,
  recordOutletAudit,
} from '../repositories/multiOutletRepository';
import type {
  ActiveDataScope,
  Brand,
  InheritableSettings,
  Organization,
  Outlet,
} from '../types/multiOutlet';

const ACTIVE_OUTLET_STORAGE_KEY = 'rasoios_active_outlet_id';

export function getCurrentDataScope(): ActiveDataScope {
  const user = getSessionUser();
  const outletId = activeOutletId(user) || localStorage.getItem(ACTIVE_OUTLET_STORAGE_KEY) || DEFAULT_OUTLET_ID;
  return {
    organizationId: DEFAULT_ORG_ID,
    brandId: DEFAULT_BRAND_ID,
    outletId,
    terminalId: DEFAULT_TERMINAL_ID,
    userId: user?.id || 'user-owner',
    role: !user || user.role === 'owner' ? 'organization_owner' : user.role === 'manager' ? 'outlet_manager'
      : user.role === 'kitchen' ? 'kitchen_staff' : 'cashier',
  };
}

export async function getActiveOrganization(
  db: PosLocalDatabase = localDb,
): Promise<Organization> {
  await ensureMultiOutletDefaults(db);
  const scope = getCurrentDataScope();
  const org = await db.moOrganizations.get(scope.organizationId);
  if (!org) throw new Error('Active organization not found');
  return org;
}

export async function getActiveBrand(db: PosLocalDatabase = localDb): Promise<Brand> {
  await ensureMultiOutletDefaults(db);
  const outlet = await getActiveOutlet(db);
  const brand = await db.moBrands.get(outlet.brandId);
  if (!brand) throw new Error('Active brand not found');
  return brand;
}

export async function getActiveOutlet(db: PosLocalDatabase = localDb): Promise<Outlet> {
  await ensureMultiOutletDefaults(db);
  const scope = getCurrentDataScope();
  const outlet =
    (await db.moOutlets.get(scope.outletId)) ||
    (await db.moOutlets.toCollection().first());
  if (!outlet) throw new Error('No outlet configured');
  return outlet;
}

export async function getAccessibleOutlets(
  userId: string,
  db: PosLocalDatabase = localDb,
): Promise<Outlet[]> {
  await ensureMultiOutletDefaults(db);
  const session = getSessionUser();
  if (session?.id === userId) {
    const all = await db.moOutlets.toArray();
    return all.filter((o) => o.tenantId === session.tenantId &&
      (o.id === session.outletId || session.permissions.includes('manage_outlets')));
  }
  const assignment = await db.moUserAssignments.where('userId').equals(userId).first();
  if (!assignment || !assignment.isActive) return [];

  const orgOutlets = await db.moOutlets
    .where('organizationId')
    .equals(assignment.organizationId)
    .toArray();

  if (
    assignment.role === 'organization_owner' ||
    assignment.role === 'organization_admin' ||
    assignment.outletIds.length === 0
  ) {
    return orgOutlets;
  }

  const allowed = new Set(assignment.outletIds);
  return orgOutlets.filter((o) => allowed.has(o.id));
}

export async function assertOrganizationAccess(
  userId: string,
  organizationId: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await ensureMultiOutletDefaults(db);
  const assignment = await db.moUserAssignments.where('userId').equals(userId).first();
  if (!assignment || !assignment.isActive || assignment.organizationId !== organizationId) {
    throw new Error('Unauthorized organization access');
  }
}

export async function assertBrandAccess(
  userId: string,
  brandId: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  const brand = await db.moBrands.get(brandId);
  if (!brand) throw new Error('Brand not found');
  await assertOrganizationAccess(userId, brand.organizationId, db);
}

export async function assertOutletAccess(
  userId: string,
  outletId: string,
  db: PosLocalDatabase = localDb,
): Promise<Outlet> {
  const outlet = await db.moOutlets.get(outletId);
  if (!outlet) throw new Error('Outlet not found');
  if (getSessionUser()?.id !== userId) await assertOrganizationAccess(userId, outlet.organizationId, db);

  const accessible = await getAccessibleOutlets(userId, db);
  if (!accessible.some((o) => o.id === outletId)) {
    throw new Error(`Access denied for outlet ${outlet.outletCode}`);
  }
  return outlet;
}

export async function switchActiveOutlet(
  userId: string,
  targetOutletId: string,
  db: PosLocalDatabase = localDb,
): Promise<Outlet> {
  const outlet = await assertOutletAccess(userId, targetOutletId, db);
  if (outlet.status !== 'active') {
    throw new Error(`Cannot switch to ${outlet.status} outlet (${outlet.outletCode})`);
  }
  const prevOutletId = localStorage.getItem(ACTIVE_OUTLET_STORAGE_KEY) || DEFAULT_OUTLET_ID;
  localStorage.setItem(ACTIVE_OUTLET_STORAGE_KEY, outlet.id);

  await recordOutletAudit(
    {
      organizationId: outlet.organizationId,
      brandId: outlet.brandId,
      outletId: outlet.id,
      userId,
      entityType: 'outlet_switch',
      entityId: outlet.id,
      action: 'outlet.switched',
      previousValue: prevOutletId,
      newValue: outlet.id,
    },
    db,
  );

  return outlet;
}

export function filterByCurrentScope<T extends { outletId?: string | null }>(
  records: T[],
  outletId: string,
): T[] {
  return records.filter((r) => r.outletId === outletId);
}

export function resolveEffectiveSettings(
  org: Organization,
  brand: Brand,
  outlet: Outlet,
): InheritableSettings {
  return {
    ...DEFAULT_INHERITABLE_SETTINGS,
    ...org.defaultSettings,
    ...brand.defaultSettings,
    ...outlet.settingsOverrides,
  };
}
