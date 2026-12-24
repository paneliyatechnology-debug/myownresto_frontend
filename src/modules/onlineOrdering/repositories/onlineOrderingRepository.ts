import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { ensureMultiOutletDefaults, recordOutletAudit } from '../../multiOutlet/repositories/multiOutletRepository';
import type { OnlineMenuSettings } from '../types/onlineOrdering';

export function toOutletSlug(nameOrCode: string): string {
  const base = nameOrCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'main-outlet';
}

export async function ensureOnlineMenuSettings(
  outletId: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlineMenuSettings> {
  await db.isReady();
  await ensureMultiOutletDefaults(db);

  const existing = await db.onlineMenuSettings.where('outletId').equals(outletId).first();
  if (existing) return existing;

  const outlet = await db.moOutlets.get(outletId);
  if (!outlet) {
    throw new Error(`Outlet ${outletId} not found`);
  }

  const slug = toOutletSlug(outlet.outletCode || outlet.name);
  const now = new Date().toISOString();
  const settings: OnlineMenuSettings = {
    id: `oms:${outlet.id}`,
    outletId: outlet.id,
    organizationId: outlet.organizationId,
    brandId: outlet.brandId,
    outletSlug: slug,
    displayName: outlet.name,
    description: 'Freshly prepared kitchen dishes available for dine-in, takeaway, and pickup.',
    brandColor: '#ea580c',
    buttonStyle: 'rounded',
    menuLayout: 'grid',
    locationText: outlet.address || 'Main Branch',
    contactPhone: outlet.phone || '',
    openingHoursText: '10:00 AM - 11:00 PM',
    closedDays: [],
    onlineOrderingEnabled: true,
    qrOrderingEnabled: true,
    dineInEnabled: true,
    takeawayEnabled: true,
    pickupEnabled: true,
    deliveryEnabled: false,
    guestCheckoutEnabled: true,
    minOrderPaise: 0,
    maxOrderPaise: 5000000,
    estimatedPrepMinutes: 20,
    allowCancelBeforePreparing: true,
    enabledPaymentMethods: ['cash_at_outlet', 'pay_at_pickup', 'upi', 'online_gateway'],
    orderingPolicyText: 'Orders can be cancelled before kitchen preparation begins.',
    featuredItemIds: [],
    updatedAt: now,
  };
  await db.onlineMenuSettings.put(settings);
  return settings;
}

export async function updateOnlineMenuSettings(
  outletId: string,
  patch: Partial<Omit<OnlineMenuSettings, 'id' | 'outletId' | 'organizationId' | 'brandId'>>,
  actorUserId = 'system',
  db: PosLocalDatabase = localDb,
): Promise<OnlineMenuSettings> {
  const current = await ensureOnlineMenuSettings(outletId, db);
  const nextSlug = patch.outletSlug ? toOutletSlug(patch.outletSlug) : current.outletSlug;
  const updated: OnlineMenuSettings = {
    ...current,
    ...patch,
    outletSlug: nextSlug,
    updatedAt: new Date().toISOString(),
  };
  await db.onlineMenuSettings.put(updated);

  await recordOutletAudit(
    {
      organizationId: current.organizationId,
      brandId: current.brandId,
      outletId: current.outletId,
      userId: actorUserId,
      entityType: 'online_menu_settings',
      entityId: current.id,
      action: 'online_menu_settings.updated',
      previousValue: current,
      newValue: updated,
    },
    db,
  );
  return updated;
}

export async function getOnlineMenuSettingsBySlug(
  outletSlug: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlineMenuSettings | null> {
  await db.isReady();
  await ensureMultiOutletDefaults(db);

  const normalized = toOutletSlug(outletSlug);
  const direct = await db.onlineMenuSettings.where('outletSlug').equals(normalized).first();
  if (direct) return direct;

  // Fallback: match outletCode or outlet id and auto-initialize settings
  const outlets = await db.moOutlets.toArray();
  const matched = outlets.find(
    (o) =>
      o.id === outletSlug ||
      toOutletSlug(o.outletCode) === normalized ||
      toOutletSlug(o.name) === normalized,
  );
  if (!matched) return null;
  return ensureOnlineMenuSettings(matched.id, db);
}
