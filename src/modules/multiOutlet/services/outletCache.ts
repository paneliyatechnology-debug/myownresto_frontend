import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { Outlet } from '../types/multiOutlet';

export interface ServerOutlet {
  id: string;
  name: string;
  isActive?: boolean;
  code?: string;
  outletCode?: string;
  outletType?: Outlet['outletType'];
  brandId?: string | null;
  organizationId?: string;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  gstin?: string | null;
  status?: string;
  settingsOverrides?: Outlet['settingsOverrides'];
  country?: string;
  timezone?: string;
  currency?: string;
  createdAt?: string;
}

export async function cacheServerOutlets(
  records: ServerOutlet[], tenantId: string | undefined, db: PosLocalDatabase = localDb,
) {
  const cached = await db.moOutlets.bulkGet(records.map((row) => row.id));
  const now = new Date().toISOString();
  const outlets = records.map((row, index): Outlet => {
    const prev = cached[index];
    const status = row.status === 'inactive' || row.status === 'suspended' || row.status === 'closed'
      ? row.status : 'active';
    return {
      ...prev,
      id: row.id, name: row.name || prev?.name || row.code || row.outletCode || row.id, tenantId: tenantId ?? prev?.tenantId,
      organizationId: row.organizationId || prev?.organizationId || 'org-default',
      brandId: row.brandId || prev?.brandId || 'brand-default',
      outletCode: row.outletCode || row.code || prev?.outletCode || row.id.slice(0, 6).toUpperCase(),
      outletType: row.outletType || prev?.outletType || 'dine_in',
      country: row.country || prev?.country || 'India',
      timezone: row.timezone || prev?.timezone || 'Asia/Kolkata',
      currency: row.currency || prev?.currency || 'INR',
      city: row.city === undefined ? prev?.city : row.city || undefined,
      address: row.address === undefined ? prev?.address : row.address || undefined,
      phone: row.phone === undefined ? prev?.phone : row.phone || undefined,
      gstin: row.gstin === undefined ? prev?.gstin : row.gstin || undefined,
      status: row.isActive === false ? 'inactive' : status,
      settingsOverrides: row.settingsOverrides || prev?.settingsOverrides || {},
      createdAt: row.createdAt || prev?.createdAt || now,
      updatedAt: now,
    };
  });
  if (outlets.length) {
    await db.moOutlets.bulkPut(outlets);
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('rasoios:outlets-changed'));
  }
  return outlets;
}
