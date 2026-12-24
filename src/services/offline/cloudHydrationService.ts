import { cacheServerOutlets, type ServerOutlet } from '../../modules/multiOutlet/services/outletCache';
import { apiFetch } from '../../api/client';
import { DEFAULT_INHERITABLE_SETTINGS } from '../../modules/multiOutlet/repositories/multiOutletRepository';
import type { AreaInfo, Category, MenuItem, TableInfo } from '../../types/pos';
import { localDb, type PosLocalDatabase } from './localDatabase';
import { saveMenuCache, saveTableCache } from './localMenuRepository';

export interface CloudHydrationPayload {
  serverTimestamp: string;
  incremental: boolean;
  scope?: { tenantId: string; outletId: string };
  outletId?: string; // Older snapshots used a top-level outlet ID.
  outlets?: ServerOutlet[];
  categories?: Array<{ id: string; name: string; sortOrder?: number }>;
  menuItems?: Array<MenuItem & { pricePaise?: number }>;
  areas?: AreaInfo[];
  tables?: TableInfo[];
  customers?: Array<{ id: string; name: string; phone: string; email?: string; tier?: string; totalVisits?: number; lifetimeSpendPaise?: number; createdAt?: string }>;
  coupons?: Array<{ id: string; code: string; discountType: string; discountValue: number; minBillPaise?: number; usageLimit?: number; usedCount?: number; expiresAt?: string; isActive?: boolean; createdAt?: string }>;
  accounts?: Array<{ id: string; code: string; name: string; category: string; isActive: boolean }>;
  organizations?: Array<{ id: string; name: string; code: string; status: string; createdAt?: string }>;
  brands?: Array<{ id: string; organizationId: string; name: string; code: string; status: string; createdAt?: string }>;
  terminals?: Array<{ id: string; outletId: string; terminalCode: string; name: string; status: string }>;
  transfers?: Array<{ id: string; transferNumber: string; sourceOutletId: string; destinationOutletId: string; status: string; lines: any[]; requestedBy: string; createdAt?: string; updatedAt?: string }>;
  qrCodes?: Array<{ id: string; qrToken: string; outletId: string; outletSlug: string; qrType: string; label: string; tableId?: string; tableCode?: string; status: 'active' | 'inactive'; scanCount: number; createdAt?: string; updatedAt?: string }>;
  onlineMenuSettings?: Array<any>;
  onlineOrders?: Array<any>;
}

export interface HydrationResult {
  ok: boolean;
  hydratedAt?: string;
  incremental?: boolean;
  counts?: Record<string, number>;
  error?: string;
}

export async function hydrateOutletFromCloud(
  outletId: string,
  options: { forceFull?: boolean; db?: PosLocalDatabase; profile?: 'register' | 'workspace' } = {},
): Promise<HydrationResult> {
  const db = options.db ?? localDb;
  await db.isReady();

  const cursorKey = `cloud_hydration_cursor:${outletId}${options.profile ? ':' + options.profile : ''}`;
  const cursorRow = await db.settings.get(cursorKey);
  const since =
    !options.forceFull && cursorRow?.value && typeof (cursorRow.value as any).lastSyncAt === 'string'
      ? (cursorRow.value as any).lastSyncAt
      : undefined;

  const qs = new URLSearchParams({ outletId });
  if (since) qs.set('since', since);
  if (options.profile) qs.set('profile', options.profile);

  let payload: CloudHydrationPayload;
  try {
    payload = await apiFetch<CloudHydrationPayload>(`/api/v1/sync/hydrate?${qs.toString()}`);
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'Cloud hydration unreachable',
    };
  }

  if ((payload.scope?.outletId ?? payload.outletId) !== outletId) return { ok: false, error: 'Unexpected outlet in sync response' };

  // Collect entity IDs with pending local mutations so they are NEVER overwritten
  const pendingOps = await db.syncQueue
    .where('status')
    .anyOf(['pending', 'processing', 'blocked'])
    .toArray();
  const pendingIds = new Set(pendingOps.map((op) => op.entityId));

  const counts: Record<string, number> = {};

  // 1. Menu & Tables
  if (payload.categories && payload.menuItems && !payload.incremental) {
    const cats: Category[] = payload.categories.map((c) => ({
      id: c.id,
      name: c.name,
      sortOrder: c.sortOrder,
    }));
    const items: MenuItem[] = payload.menuItems.map((m) => ({
      ...m,
      basePricePaise: m.basePricePaise ?? m.pricePaise ?? 0,
    }));
    await saveMenuCache(outletId, cats, items, Date.now(), db);
    counts.menuItems = items.length;
  }

  if (payload.areas && payload.tables) {
    await saveTableCache(outletId, payload.areas, payload.tables, Date.now(), db);
    counts.tables = payload.tables.length;
  }

  // 2. Multi-Outlet Entities
  if (payload.organizations?.length) {
    await db.moOrganizations.bulkPut(
      payload.organizations
        .filter((o) => !pendingIds.has(o.id))
        .map((o) => ({
          id: o.id,
          name: o.name,
          legalName: o.name,
          code: o.code,
          currency: 'INR',
          timezone: 'Asia/Kolkata',
          defaultSettings: { ...DEFAULT_INHERITABLE_SETTINGS },
          status: (o.status as any) || 'active',
          createdAt: o.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })),
    );
    counts.organizations = payload.organizations.length;
  }

  if (payload.brands?.length) {
    await db.moBrands.bulkPut(
      payload.brands
        .filter((b) => !pendingIds.has(b.id))
        .map((b) => ({
          id: b.id,
          organizationId: b.organizationId,
          name: b.name,
          code: b.code,
          defaultSettings: {},
          status: (b.status as any) || 'active',
          createdAt: b.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })),
    );
    counts.brands = payload.brands.length;
  }

  if (payload.terminals?.length) {
    await db.moTerminals.bulkPut(
      payload.terminals
        .filter((t) => !pendingIds.has(t.id))
        .map((t) => ({
          id: t.id,
          organizationId: 'org-default',
          brandId: 'brand-default',
          outletId: t.outletId,
          terminalCode: t.terminalCode,
          name: t.name,
          terminalType: 'pos',
          status: (t.status as any) || 'active',
          createdAt: new Date().toISOString(),
        })),
    );
    counts.terminals = payload.terminals.length;
  }

  if (payload.transfers?.length) {
    const safeTransfers = payload.transfers.filter((t) => !pendingIds.has(t.id));
    if (safeTransfers.length > 0) {
      await db.moTransfers.bulkPut(
        safeTransfers.map((t) => ({
          id: t.id,
          transferNumber: t.transferNumber,
          organizationId: 'org-default',
          sourceOutletId: t.sourceOutletId,
          destinationOutletId: t.destinationOutletId,
          status: t.status as any,
          lines: t.lines || [],
          requestedBy: t.requestedBy,
          createdAt: t.createdAt || new Date().toISOString(),
          updatedAt: t.updatedAt || new Date().toISOString(),
        })),
      );
    }
    counts.transfers = safeTransfers.length;
  }

  // 3. QR & Online Ordering
  if (payload.qrCodes?.length) {
    const safeQr = payload.qrCodes.filter((q) => !pendingIds.has(q.id));
    await db.qrCodes.bulkPut(
      safeQr.map((q) => ({
        id: q.id,
        qrToken: q.qrToken,
        organizationId: 'org-default',
        brandId: 'brand-default',
        outletId: q.outletId,
        outletSlug: q.outletSlug,
        qrType: q.qrType as any,
        label: q.label,
        tableId: q.tableId ?? null,
        tableCode: q.tableCode ?? null,
        publicRoute: `/qr/${q.qrToken}`,
        status: q.status,
        scanCount: q.scanCount ?? 0,
        createdAt: q.createdAt || new Date().toISOString(),
        updatedAt: q.updatedAt || new Date().toISOString(),
      })),
    );
    counts.qrCodes = safeQr.length;
  }

  if (payload.onlineOrders?.length) {
    const safeOnline = payload.onlineOrders.filter((o) => !pendingIds.has(o.orderId));
    await db.onlineOrders.bulkPut(
      safeOnline.map((o) => ({
        ...o,
        id: o.orderId,
        organizationId: 'org-default',
        brandId: 'brand-default',
        outletName: o.outletName || 'Outlet',
        estimatedPrepMinutes: o.estimatedPrepMinutes ?? 20,
        submissionState: 'server_confirmed' as const,
      })),
    );
    counts.onlineOrders = safeOnline.length;
  }

  if (payload.outlets?.length) {
    const safeOutlets = payload.outlets.filter((o: any) => !pendingIds.has(o.id));
    if (safeOutlets.length > 0) {
      await cacheServerOutlets(safeOutlets, payload.scope?.tenantId, db);
      counts.outlets = safeOutlets.length;
    }
  }

  if (payload.customers?.length) {
    const safeCustomers = payload.customers.filter((c: any) => !pendingIds.has(c.id));
    if (safeCustomers.length > 0) {
      await db.crmCustomers.bulkPut(
        safeCustomers.map((c: any) => ({
          ...c,
          syncStatus: 'synced' as const,
        })),
      );
      counts.customers = safeCustomers.length;
    }
  }

  if (payload.coupons?.length) {
    const safeCoupons = payload.coupons.filter((c: any) => !pendingIds.has(c.id));
    if (safeCoupons.length > 0) {
      await db.crmCoupons.bulkPut(
        safeCoupons.map((c: any) => ({
          id: c.id,
          code: c.code,
          name: c.name || c.code,
          discountType: c.discountType || 'percent',
          discountValue: c.discountValue ?? 0,
          minOrderPaise: c.minOrderPaise ?? c.minBillPaise ?? 0,
          usageLimit: c.usageLimit ?? 1000,
          perCustomerLimit: c.perCustomerLimit ?? 10,
          usedCount: c.usedCount ?? 0,
          startDate: c.startDate || c.createdAt || new Date().toISOString(),
          endDate: c.endDate || c.expiresAt || new Date(Date.now() + 365 * 86400000).toISOString(),
          eligibleOrderTypes: c.eligibleOrderTypes || ['dine_in', 'takeaway', 'delivery'],
          eligibleOutletIds: c.eligibleOutletIds || [],
          eligibleCategoryIds: c.eligibleCategoryIds || [],
          eligibleItemIds: c.eligibleItemIds || [],
          eligibleTierIds: c.eligibleTierIds || [],
          isActive: c.isActive !== false,
          createdAt: c.createdAt || new Date().toISOString(),
        })) as any,
      );
      counts.coupons = safeCoupons.length;
    }
  }

  if (payload.accounts?.length) {
    const existingAccounts = await db.accAccounts.toArray();
    const existingByCode = new Map(existingAccounts.map((acc) => [acc.code, acc]));
    const { DEFAULT_ACCOUNTS } = await import('../../modules/accounting/repositories/accountingRepository');
    const defaultIdByCode = new Map(DEFAULT_ACCOUNTS.map((acc) => [acc.code, acc.id]));

    const safeAccounts = payload.accounts.filter((a: any) => !pendingIds.has(a.id));
    if (safeAccounts.length > 0) {
      await db.accAccounts.bulkPut(
        safeAccounts.map((a: any) => {
          const existing = existingByCode.get(a.code);
          const canonicalId = existing?.id || defaultIdByCode.get(a.code) || a.id;
          const normalizedCategory = a.category === 'revenue' ? 'income' : a.category;
          return {
            id: canonicalId,
            code: a.code,
            name: existing?.name || a.name,
            category: normalizedCategory,
            subType: existing?.subType || a.subType || normalizedCategory,
            openingBalancePaise: existing?.openingBalancePaise ?? a.openingBalancePaise ?? 0,
            isSystem: a.isSystem !== false,
            isActive: a.isActive !== false,
            createdAt: existing?.createdAt || a.createdAt || new Date().toISOString(),
          };
        }) as any,
      );
      counts.accounts = safeAccounts.length;
    }
  }

  for (const setting of payload.onlineMenuSettings ?? []) {
    if (setting.outletId !== outletId || pendingIds.has(setting.id)) continue;
    const local = await db.onlineMenuSettings.where('outletId').equals(outletId).first();
    if (local && pendingIds.has(local.id)) continue;
    await db.onlineMenuSettings.put({ ...local, ...setting, id: local?.id ?? setting.id });
    counts.onlineMenuSettings = (counts.onlineMenuSettings ?? 0) + 1;
  }

  await db.settings.put({
    id: cursorKey,
    key: cursorKey,
    value: { lastSyncAt: payload.serverTimestamp, incremental: payload.incremental },
    updatedAt: payload.serverTimestamp,
  });

  return {
    ok: true,
    hydratedAt: payload.serverTimestamp,
    incremental: payload.incremental,
    counts,
  };
}
