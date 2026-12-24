import { serviceProfile } from '../../multiOutlet/services/serviceProfiles';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { backendUrl } from '../../../api/client';
import type { Category, MenuItem } from '../../../types/pos';
import { resolveEffectiveMenuForOutlet } from '../../multiOutlet/services/menuInheritanceService';
import { getOnlineMenuSettingsBySlug } from '../repositories/onlineOrderingRepository';
import type { OnlineMenuSettings } from '../types/onlineOrdering';

export interface PublicOutletProfile {
  outletType?: string;
  outletId: string;
  organizationId: string;
  brandId: string;
  outletSlug: string;
  displayName: string;
  description?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  brandColor: string;
  buttonStyle: OnlineMenuSettings['buttonStyle'];
  menuLayout: OnlineMenuSettings['menuLayout'];
  locationText?: string;
  contactPhone?: string;
  openingHoursText?: string;
  bookingPolicy?:OnlineMenuSettings['bookingPolicy'];
  couponsEnabled?:boolean;
  bookingsEnabled?:boolean;
  gatewayMode?:'test'|'live'|null;
  onlineOrderingEnabled: boolean;
  qrOrderingEnabled: boolean;
  dineInEnabled: boolean;
  takeawayEnabled: boolean;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  guestCheckoutEnabled: boolean;
  minOrderPaise: number;
  maxOrderPaise: number;
  estimatedPrepMinutes: number;
  allowCancelBeforePreparing: boolean;
  enabledPaymentMethods: OnlineMenuSettings['enabledPaymentMethods'];
  orderingPolicyText?: string;
  featuredItemIds: string[];
}

export interface PublicTableSummary {
  id: string;
  code: string;
  name: string;
  capacity: number;
  status: string;
}

export interface PublicMenuPayload {
  outlet: PublicOutletProfile;
  categories: Category[];
  items: MenuItem[];
  table: PublicTableSummary | null;
  availableTables: PublicTableSummary[];
}

/** Load the public menu without requiring an authenticated POS browser or its cache. */
export async function loadPublicQrFromServer(token: string) {
  const response = await fetch(backendUrl('/api/v1/public/qr/' + encodeURIComponent(token)), { cache: 'no-store' });
  const qr = await response.json().catch(() => null);
  if (!response.ok || !qr?.outletId) {
    throw new Error(typeof qr?.message === 'string' ? qr.message : 'Unable to open this QR code');
  }
  const orderType: 'takeaway' | 'pickup' | 'dine_in' =
    qr.qrType === 'takeaway' ? 'takeaway' : qr.qrType === 'pickup' ? 'pickup' : 'dine_in';
  return { qr, orderType, outletSlug: qr.outletId as string, tableCode: qr.tableCode as string | null };
}

export async function loadPublicMenuFromServer(outletSlug: string, tableCode?: string): Promise<PublicMenuPayload> {
  const unavailable = 'The menu server is temporarily unavailable. Please try again in a moment.';
  const response = await fetch(backendUrl(`/api/v1/public/menu/${encodeURIComponent(outletSlug)}`))
    .catch(() => { throw new Error(unavailable); });
  if (response.status >= 500) throw new Error(unavailable);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.message === 'string' ? body.message : 'Unable to load the restaurant menu');
  }
  const data = await response.json() as {
    outlet: Partial<PublicOutletProfile> & Pick<PublicOutletProfile, 'outletId' | 'outletSlug' | 'displayName'>;
    categories: Category[];
    items: MenuItem[];
    tables: PublicTableSummary[];
  };
  if (!data.outlet?.outletId || !Array.isArray(data.items) || !Array.isArray(data.categories) || !Array.isArray(data.tables)) {
    throw new Error('Invalid menu response');
  }
  const table = tableCode ? data.tables.find((t) => t.code.toLowerCase() === tableCode.trim().toLowerCase()) : undefined;
  if (tableCode && !table) throw new Error(`Table "${tableCode}" was not found for this outlet`);
  const outlet: PublicOutletProfile = {
    organizationId: '', brandId: '', brandColor: '#0066CC', buttonStyle: 'rounded', menuLayout: 'grid',
    onlineOrderingEnabled: true, qrOrderingEnabled: false, dineInEnabled: false, takeawayEnabled: false,
    pickupEnabled: false, deliveryEnabled: false, guestCheckoutEnabled: false, minOrderPaise: 0,
    maxOrderPaise: 0, estimatedPrepMinutes: 0, allowCancelBeforePreparing: false,
    enabledPaymentMethods: [], featuredItemIds: [], ...data.outlet,
  };
  return {
    outlet,
    categories: data.categories.map(({ id, name, sortOrder }) => ({ id, name, sortOrder })),
    items: data.items.map((item) => ({ ...item, variants: item.variants || [], addons: item.addons || [] })),
    availableTables: data.tables.filter((t) => t.status !== 'cleaning' && t.status !== 'billed'),
    table: table || null,
  };
}

export async function loadPublicOutletMenu(
  outletSlug: string,
  tableCode?: string,
  db: PosLocalDatabase = localDb,
): Promise<PublicMenuPayload> {
  const settings = await getOnlineMenuSettingsBySlug(outletSlug, db);
  if (!settings) {
    throw new Error('Outlet menu not found');
  }

  const outlet = await db.moOutlets.get(settings.outletId);
  if (!outlet || outlet.status !== 'active') {
    throw new Error('This outlet is currently not accepting online orders');
  }
  if (!settings.onlineOrderingEnabled) {
    throw new Error('Online ordering is currently disabled for this outlet');
  }

  const { tables } = serviceProfile(outlet.outletType);
  if (tableCode && !tables) throw new Error('Table ordering is not available here.');
  const [catRows, menuRows, tableRows] = await Promise.all([
    db.categoryCache.where('outletId').equals(settings.outletId).toArray(),
    db.menuCache.where('outletId').equals(settings.outletId).toArray(),
    tables ? db.tableCache.where('outletId').equals(settings.outletId).toArray() : [],
  ]);

  const categories: Category[] = catRows
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((c) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder }));

  const baseItems: MenuItem[] = menuRows.map((m) => ({
    id: m.id,
    categoryId: m.categoryId,
    name: m.name,
    description: m.description ?? null,
    dietaryType: m.dietaryType,
    basePricePaise: m.pricePaise,
    gstRate: m.taxConfig.gstRate,
    gstMode: m.taxConfig.gstMode,
    hsnCode: m.taxConfig.hsnCode ?? null,
    barcode: m.barcode ?? null,
    kitchenStation: m.kitchenStation,
    isAvailable: m.availability,
    variants: m.variants,
    addons: m.modifiers,
  }));

  const effective = await resolveEffectiveMenuForOutlet(settings.outletId, baseItems, db);

  const availableTables: PublicTableSummary[] = tableRows
    .filter((t) => t.status !== 'cleaning')
    .map((t) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      capacity: t.capacity,
      status: t.status,
    }));

  let table: PublicTableSummary | null = null;
  if (tableCode) {
    const matched = tableRows.find((t) => t.code.toLowerCase() === tableCode.trim().toLowerCase());
    if (tableRows.length > 0 && !matched) {
      throw new Error(`Table "${tableCode}" was not found for this outlet`);
    }
    if (matched) {
      table = {
        id: matched.id,
        code: matched.code,
        name: matched.name,
        capacity: matched.capacity,
        status: matched.status,
      };
    }
  }

  const publicProfile: PublicOutletProfile = {
    outletId: settings.outletId,
    organizationId: settings.organizationId,
    brandId: settings.brandId,
    outletSlug: settings.outletSlug,
    displayName: settings.displayName,
    description: settings.description,
    logoUrl: settings.logoUrl,
    coverImageUrl: settings.coverImageUrl,
    brandColor: settings.brandColor,
    buttonStyle: settings.buttonStyle,
    menuLayout: settings.menuLayout,
    locationText: settings.locationText,
    contactPhone: settings.contactPhone,
    openingHoursText: settings.openingHoursText,
    onlineOrderingEnabled: settings.onlineOrderingEnabled,
    qrOrderingEnabled: settings.qrOrderingEnabled,
    outletType: outlet.outletType,
    dineInEnabled: tables && settings.dineInEnabled,
    takeawayEnabled: settings.takeawayEnabled,
    pickupEnabled: settings.pickupEnabled,
    deliveryEnabled: settings.deliveryEnabled,
    guestCheckoutEnabled: settings.guestCheckoutEnabled,
    minOrderPaise: settings.minOrderPaise,
    maxOrderPaise: settings.maxOrderPaise,
    estimatedPrepMinutes: settings.estimatedPrepMinutes,
    allowCancelBeforePreparing: settings.allowCancelBeforePreparing,
    enabledPaymentMethods: settings.enabledPaymentMethods,
    orderingPolicyText: settings.orderingPolicyText,
    featuredItemIds: settings.featuredItemIds,
  };

  return {
    outlet: publicProfile,
    categories,
    items: effective.items,
    table,
    availableTables,
  };
}
