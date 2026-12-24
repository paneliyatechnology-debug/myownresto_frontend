import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type {
  Brand,
  InheritableSettings,
  MultiOutletRole,
  Organization,
  Outlet,
  OutletAuditLog,
  OutletStatus,
  OutletTerminal,
  OutletType,
  OutletUserAssignment,
} from '../types/multiOutlet';

export const DEFAULT_INHERITABLE_SETTINGS: InheritableSettings = {
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  enableDineIn: true,
  enableTakeaway: true,
  enableDelivery: true,
  enableTables: true,
  enableKot: true,
  enableCashManagement: true,
  receiptFooter: 'Thank you for dining with us!',
  defaultGstRate: 5,
};

export const DEFAULT_ORG_ID = 'org-default';
export const DEFAULT_BRAND_ID = 'brand-default';
export const DEFAULT_OUTLET_ID = 'outlet-default';
export const DEFAULT_TERMINAL_ID = 'term-default';

export async function recordOutletAudit(
  input: Omit<OutletAuditLog, 'id' | 'createdAt'>,
  db: PosLocalDatabase = localDb,
): Promise<OutletAuditLog> {
  const entry: OutletAuditLog = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  await db.moAuditLogs.put(entry);
  return entry;
}

/**
 * Idempotent Phase 7 migration & seeding:
 * Creates default Org -> Brand -> Outlet -> Terminal and assigns existing
 * orphaned/default historical records without overwriting valid outletIds.
 */
export async function ensureMultiOutletDefaults(
  db: PosLocalDatabase = localDb,
): Promise<{ migratedRecords: number }> {
  await db.isReady();
  const now = new Date().toISOString();

  if ((await db.moOrganizations.count()) === 0) {
    const org: Organization = {
      id: DEFAULT_ORG_ID,
      name: 'My Hospitality Organization',
      legalName: 'My Hospitality Organization',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      defaultSettings: DEFAULT_INHERITABLE_SETTINGS,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    await db.moOrganizations.put(org);
  }

  if ((await db.moBrands.count()) === 0) {
    const brand: Brand = {
      id: DEFAULT_BRAND_ID,
      organizationId: DEFAULT_ORG_ID,
      name: 'Main Brand',
      description: 'Primary hospitality brand',
      defaultSettings: {},
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    await db.moBrands.put(brand);
  }

  if ((await db.moOutlets.count()) === 0) {
    const outlet: Outlet = {
      id: DEFAULT_OUTLET_ID,
      organizationId: DEFAULT_ORG_ID,
      brandId: DEFAULT_BRAND_ID,
      outletCode: 'MAIN-01',
      name: 'Main Outlet',
      outletType: 'dine_in',
      city: '',
      state: '',
      country: 'India',
      gstin: '',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      status: 'active',
      settingsOverrides: {},
      createdAt: now,
      updatedAt: now,
    };
    await db.moOutlets.put(outlet);
  }

  if ((await db.moTerminals.count()) === 0) {
    const term: OutletTerminal = {
      id: DEFAULT_TERMINAL_ID,
      organizationId: DEFAULT_ORG_ID,
      brandId: DEFAULT_BRAND_ID,
      outletId: DEFAULT_OUTLET_ID,
      terminalCode: 'POS-01',
      name: 'Primary POS Terminal',
      status: 'active',
      createdAt: now,
    };
    await db.moTerminals.put(term);
  }

  if ((await db.moUserAssignments.count()) === 0) {
    const ownerAssignment: OutletUserAssignment = {
      id: 'assign-owner-default',
      userId: 'user-owner',
      userName: 'Organization Owner',
      organizationId: DEFAULT_ORG_ID,
      brandIds: [],
      outletIds: [], // empty = all org outlets for organization_owner
      role: 'organization_owner',
      permissions: ['*'],
      isActive: true,
      createdAt: now,
    };
    await db.moUserAssignments.put(ownerAssignment);
  }

  // Safely migrate historical records with missing or placeholder outletIds
  const isPlaceholder = (id?: string | null) =>
    !id || id === 'default' || id === 'default-outlet';

  let migratedRecords = 0;
  const orders = await db.orders.toArray();
  for (const o of orders) {
    if (isPlaceholder(o.outletId)) {
      await db.orders.update(o.id, { outletId: DEFAULT_OUTLET_ID });
      migratedRecords += 1;
    }
  }
  const expenses = await db.accExpenses.toArray();
  for (const e of expenses) {
    if (isPlaceholder(e.outletId)) {
      await db.accExpenses.update(e.id, { outletId: DEFAULT_OUTLET_ID });
      migratedRecords += 1;
    }
  }
  const sessions = await db.accCashSessions.toArray();
  for (const s of sessions) {
    if (isPlaceholder(s.outletId)) {
      await db.accCashSessions.update(s.id, { outletId: DEFAULT_OUTLET_ID });
      migratedRecords += 1;
    }
  }

  return { migratedRecords };
}

export async function createOrganization(
  input: { name: string; legalName?: string; currency?: string; timezone?: string },
  db: PosLocalDatabase = localDb,
): Promise<Organization> {
  const existing = (await db.moOrganizations.toArray()).find(
    (o) => o.name.toLowerCase() === input.name.trim().toLowerCase(),
  );
  if (existing) throw new Error(`Organization "${input.name}" already exists`);

  const now = new Date().toISOString();
  const org: Organization = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    legalName: input.legalName?.trim() || input.name.trim(),
    currency: input.currency || 'INR',
    timezone: input.timezone || 'Asia/Kolkata',
    defaultSettings: DEFAULT_INHERITABLE_SETTINGS,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  await db.moOrganizations.put(org);
  return org;
}

export async function createBrand(
  input: { organizationId: string; name: string; description?: string },
  db: PosLocalDatabase = localDb,
): Promise<Brand> {
  const org = await db.moOrganizations.get(input.organizationId);
  if (!org) throw new Error('Organization not found');
  const now = new Date().toISOString();
  const brand: Brand = {
    id: crypto.randomUUID(),
    organizationId: input.organizationId,
    name: input.name.trim(),
    description: input.description,
    defaultSettings: {},
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  await db.moBrands.put(brand);
  return brand;
}

export async function createOutlet(
  input: {
    organizationId: string;
    brandId: string;
    outletCode: string;
    name: string;
    outletType?: OutletType;
    city?: string;
    state?: string;
    gstin?: string;
    phone?: string;
    userId?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<Outlet> {
  const brand = await db.moBrands.get(input.brandId);
  if (!brand || brand.organizationId !== input.organizationId) {
    throw new Error('Brand does not belong to specified organization');
  }
  const code = input.outletCode.trim().toUpperCase();
  const dup = await db.moOutlets.where('outletCode').equals(code).first();
  if (dup) throw new Error(`Outlet code "${code}" already exists`);

  const now = new Date().toISOString();
  const outlet: Outlet = {
    id: crypto.randomUUID(),
    organizationId: input.organizationId,
    brandId: input.brandId,
    outletCode: code,
    name: input.name.trim(),
    outletType: input.outletType || 'dine_in',
    city: input.city,
    state: input.state,
    country: 'India',
    gstin: input.gstin,
    phone: input.phone,
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    status: 'active',
    settingsOverrides: {},
    createdAt: now,
    updatedAt: now,
  };
  await db.moOutlets.put(outlet);

  await recordOutletAudit(
    {
      organizationId: outlet.organizationId,
      brandId: outlet.brandId,
      outletId: outlet.id,
      userId: input.userId || 'system',
      entityType: 'outlet',
      entityId: outlet.id,
      action: 'outlet.created',
      newValue: { outletCode: outlet.outletCode, name: outlet.name },
    },
    db,
  );

  return outlet;
}

export async function setOutletStatus(
  outletId: string,
  status: OutletStatus,
  userId = 'system',
  db: PosLocalDatabase = localDb,
): Promise<Outlet> {
  const outlet = await db.moOutlets.get(outletId);
  if (!outlet) throw new Error('Outlet not found');
  const prev = outlet.status;
  outlet.status = status;
  outlet.updatedAt = new Date().toISOString();
  await db.moOutlets.put(outlet);

  await recordOutletAudit(
    {
      organizationId: outlet.organizationId,
      brandId: outlet.brandId,
      outletId: outlet.id,
      userId,
      entityType: 'outlet',
      entityId: outlet.id,
      action: status === 'active' ? 'outlet.activated' : 'outlet.deactivated',
      previousValue: prev,
      newValue: status,
    },
    db,
  );
  return outlet;
}

export async function assignUserToOutlets(
  input: {
    userId: string;
    userName: string;
    organizationId: string;
    outletIds: string[];
    role: MultiOutletRole;
    permissions?: string[];
  },
  db: PosLocalDatabase = localDb,
): Promise<OutletUserAssignment> {
  const existing = await db.moUserAssignments.where('userId').equals(input.userId).first();
  const assignment: OutletUserAssignment = {
    id: existing?.id ?? crypto.randomUUID(),
    userId: input.userId,
    userName: input.userName,
    organizationId: input.organizationId,
    brandIds: existing?.brandIds ?? [],
    outletIds: input.outletIds,
    role: input.role,
    permissions: input.permissions ?? existing?.permissions ?? [],
    isActive: true,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  await db.moUserAssignments.put(assignment);
  return assignment;
}
