import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { MenuItem } from '../../../types/pos';
import { createIngredient } from '../../inventory/services/ingredientService';
import {
  assignUserToOutlets,
  createBrand,
  createOrganization,
  createOutlet,
  DEFAULT_BRAND_ID,
  DEFAULT_ORG_ID,
  DEFAULT_OUTLET_ID,
  ensureMultiOutletDefaults,
  setOutletStatus,
} from '../repositories/multiOutletRepository';
import { getConsolidatedDashboardReport } from '../services/centralReportsService';
import {
  resetOutletMenuOverride,
  resolveEffectiveMenuForOutlet,
  setOutletMenuOverride,
} from '../services/menuInheritanceService';
import {
  assertOutletAccess,
  filterByCurrentScope,
  getAccessibleOutlets,
  resolveEffectiveSettings,
  switchActiveOutlet,
} from '../services/scopeService';
import {
  approveTransfer,
  cancelTransfer,
  createDraftTransfer,
  createTerminal,
  dispatchTransfer,
  receiveTransfer,
  reconcileTransfer,
  submitTransfer,
} from '../services/stockTransferService';

let db: PosLocalDatabase;

beforeEach(async () => {
  db = new PosLocalDatabase(`test_mo_${crypto.randomUUID()}`);
  await db.open();
  await ensureMultiOutletDefaults(db);
});

afterEach(async () => {
  await db.delete();
});

describe('Phase 7 — Multi-Outlet, Isolation, Transfers, Inheritance & Consolidated Reports', () => {
  it('migrates orphaned historical records idempotently without overwriting valid outletIds', async () => {
    const nowIso = new Date().toISOString();
    await db.orders.bulkPut([
      {
        id: 'o-orphan',
        localOrderId: 'o-orphan',
        serverOrderId: null,
        tenantId: 't-1',
        outletId: 'default-outlet',
        deviceId: 'd-1',
        orderNumber: 'ORD-O1',
        orderType: 'dine_in',
        tableId: null,
        waiterId: null,
        customerId: null,
        items: [],
        subtotalPaise: 10000,
        discountPaise: 0,
        taxPaise: 500,
        serviceChargePaise: 0,
        deliveryChargePaise: 0,
        roundOffPaise: 0,
        totalPaise: 10500,
        paidPaise: 10500,
        paymentStatus: 'paid',
        orderStatus: 'settled',
        syncStatus: 'synced',
        reprintCount: 0,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncedAt: nowIso,
      },
      {
        id: 'o-valid',
        localOrderId: 'o-valid',
        serverOrderId: null,
        tenantId: 't-1',
        outletId: 'outlet-custom-99',
        deviceId: 'd-1',
        orderNumber: 'ORD-V1',
        orderType: 'dine_in',
        tableId: null,
        waiterId: null,
        customerId: null,
        items: [],
        subtotalPaise: 20000,
        discountPaise: 0,
        taxPaise: 1000,
        serviceChargePaise: 0,
        deliveryChargePaise: 0,
        roundOffPaise: 0,
        totalPaise: 21000,
        paidPaise: 21000,
        paymentStatus: 'paid',
        orderStatus: 'settled',
        syncStatus: 'synced',
        reprintCount: 0,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncedAt: nowIso,
      },
    ]);

    const res = await ensureMultiOutletDefaults(db);
    expect(res.migratedRecords).toBe(1);
    expect((await db.orders.get('o-orphan'))?.outletId).toBe(DEFAULT_OUTLET_ID);
    expect((await db.orders.get('o-valid'))?.outletId).toBe('outlet-custom-99');
  });

  it('prevents duplicate orgs/outlet codes and enforces strict outlet data isolation', async () => {
    await expect(createOrganization({ name: 'My Hospitality Organization' }, db)).rejects.toThrow(
      'already exists',
    );
    await expect(
      createOutlet(
        {
          organizationId: DEFAULT_ORG_ID,
          brandId: DEFAULT_BRAND_ID,
          outletCode: 'MAIN-01',
          name: 'Dup',
        },
        db,
      ),
    ).rejects.toThrow('already exists');

    const outletB = await createOutlet(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: DEFAULT_BRAND_ID,
        outletCode: 'SG-KOR',
        name: 'Koramangala',
        userId: 'user-owner',
      },
      db,
    );

    // Assign cashier strictly to DEFAULT_OUTLET_ID
    await assignUserToOutlets(
      {
        userId: 'cashier-1',
        userName: 'Rohan',
        organizationId: DEFAULT_ORG_ID,
        outletIds: [DEFAULT_OUTLET_ID],
        role: 'cashier',
      },
      db,
    );

    const accessible = await getAccessibleOutlets('cashier-1', db);
    expect(accessible.map((o) => o.id)).toEqual([DEFAULT_OUTLET_ID]);
    await expect(assertOutletAccess('cashier-1', outletB.id, db)).rejects.toThrow('Access denied');
    await expect(switchActiveOutlet('cashier-1', outletB.id, db)).rejects.toThrow('Access denied');

    // Switching to inactive outlet is blocked even for owner
    await setOutletStatus(outletB.id, 'inactive', 'user-owner', db);
    await expect(switchActiveOutlet('user-owner', outletB.id, db)).rejects.toThrow('inactive');

    // Scope filter isolates records
    const scoped = filterByCurrentScope(
      [
        { id: '1', outletId: DEFAULT_OUTLET_ID },
        { id: '2', outletId: outletB.id },
      ],
      DEFAULT_OUTLET_ID,
    );
    expect(scoped.map((s) => s.id)).toEqual(['1']);
  });

  it('resolves configuration & menu inheritance with outlet overrides and reset', async () => {
    const org = (await db.moOrganizations.get(DEFAULT_ORG_ID))!;
    const brand = await createBrand({ organizationId: DEFAULT_ORG_ID, name: 'Bistro' }, db);
    brand.defaultSettings = { defaultGstRate: 12 };
    const outlet = await createOutlet(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: brand.id,
        outletCode: 'BST-01',
        name: 'Bistro 1',
      },
      db,
    );
    outlet.settingsOverrides = { receiptFooter: 'Bistro Custom Footer' };

    const eff = resolveEffectiveSettings(org, brand, outlet);
    expect(eff.defaultGstRate).toBe(12);
    expect(eff.receiptFooter).toBe('Bistro Custom Footer');

    const baseMenu: MenuItem[] = [
      {
        id: 'item-1',
        categoryId: 'cat-1',
        name: 'Paneer Tikka',
        dietaryType: 'veg',
        basePricePaise: 28000,
        gstRate: 5,
        gstMode: 'exclusive',
        kitchenStation: 'tandoor',
        isAvailable: true,
      },
    ];

    await setOutletMenuOverride(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: brand.id,
        outletId: outlet.id,
        itemId: 'item-1',
        pricePaiseOverride: 32000,
        isAvailableOverride: false,
      },
      db,
    );

    const resolved = await resolveEffectiveMenuForOutlet(outlet.id, baseMenu, db);
    expect(resolved.items[0].basePricePaise).toBe(32000);
    expect(resolved.items[0].isAvailable).toBe(false);

    await resetOutletMenuOverride(outlet.id, 'item-1', 'user-owner', db);
    const resetRes = await resolveEffectiveMenuForOutlet(outlet.id, baseMenu, db);
    expect(resetRes.items[0].basePricePaise).toBe(28000);
  });

  it('executes stock transfer lifecycle, records ledger movements, and blocks duplicate dispatch/receive', async () => {
    const outletB = await createOutlet(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: DEFAULT_BRAND_ID,
        outletCode: 'SG-HSR',
        name: 'HSR Layout',
      },
      db,
    );

    const paneer = await createIngredient(
      {
        outletId: DEFAULT_OUTLET_ID,
        name: 'Paneer',
        sku: 'PAN-001',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-g',
        openingStock: 2000,
        costPerBaseUnitPaise: 40,
      },
      db,
    );

    const tr = await createDraftTransfer(
      {
        organizationId: DEFAULT_ORG_ID,
        sourceOutletId: DEFAULT_OUTLET_ID,
        destinationOutletId: outletB.id,
        lines: [{ ingredientId: paneer.id, ingredientName: 'Paneer', unit: 'g', requestedQty: 1000 }],
        requestedBy: 'user-owner',
      },
      db,
    );
    await submitTransfer(tr.id, 'user-owner', db);
    await approveTransfer(tr.id, 'user-owner', db);
    await dispatchTransfer(tr.id, 'user-owner', undefined, db);

    // Duplicate dispatch & cancel-after-dispatch blocked
    await expect(dispatchTransfer(tr.id, 'user-owner', undefined, db)).rejects.toThrow('duplicate');
    await expect(cancelTransfer(tr.id, 'user-owner', 'late', db)).rejects.toThrow('Cannot cancel');

    // Partial receive with damaged & missing qty
    const rec = await receiveTransfer(
      tr.id,
      'user-owner',
      [{ ingredientId: paneer.id, receivedQty: 900, damagedQty: 50 }],
      db,
    );
    expect(rec.lines[0].missingQty).toBe(50);
    expect((await db.invIngredients.get(paneer.id))?.currentStock).toBe(1000);
    const destination = await db.invIngredients.where('outletId').equals(outletB.id).first();
    expect(destination).toMatchObject({ sku: paneer.sku, currentStock: 900, cloudPending: true });

    // Duplicate receive blocked
    await expect(receiveTransfer(tr.id, 'user-owner', [], db)).rejects.toThrow('duplicate');

    const reconciled = await reconcileTransfer(tr.id, 'user-owner', db);
    expect(reconciled.status).toBe('reconciled');

    const ledger = await db.invStockLedger.toArray();
    expect(ledger.some((l) => l.outletId === DEFAULT_OUTLET_ID && l.quantityDelta === -1000)).toBe(true);
    expect(ledger.some((l) => l.outletId === outletB.id && l.quantityDelta === 900)).toBe(true);
  });

  it('computes consolidated multi-outlet reports and registers terminals with audit logs', async () => {
    const outletB = await createOutlet(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: DEFAULT_BRAND_ID,
        outletCode: 'SG-BLR',
        name: 'Bellandur',
      },
      db,
    );
    const term = await createTerminal(
      {
        organizationId: DEFAULT_ORG_ID,
        brandId: DEFAULT_BRAND_ID,
        outletId: outletB.id,
        terminalCode: 'POS-BLR-1',
        name: 'Bellandur Front',
      },
      db,
    );
    expect(term.outletId).toBe(outletB.id);

    const nowIso = new Date().toISOString();
    await db.orders.bulkPut([
      {
        id: 'ord-a',
        localOrderId: 'ord-a',
        serverOrderId: null,
        tenantId: 't-1',
        outletId: DEFAULT_OUTLET_ID,
        deviceId: 'd-1',
        orderNumber: 'ORD-A',
        orderType: 'dine_in',
        tableId: null,
        waiterId: null,
        customerId: null,
        items: [],
        subtotalPaise: 50000,
        discountPaise: 0,
        taxPaise: 2500,
        serviceChargePaise: 0,
        deliveryChargePaise: 0,
        roundOffPaise: 0,
        totalPaise: 52500,
        paidPaise: 52500,
        paymentStatus: 'paid',
        orderStatus: 'settled',
        syncStatus: 'synced',
        reprintCount: 0,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncedAt: nowIso,
      },
      {
        id: 'ord-b',
        localOrderId: 'ord-b',
        serverOrderId: null,
        tenantId: 't-1',
        outletId: outletB.id,
        deviceId: 'd-2',
        orderNumber: 'ORD-B',
        orderType: 'takeout',
        tableId: null,
        waiterId: null,
        customerId: null,
        items: [],
        subtotalPaise: 30000,
        discountPaise: 0,
        taxPaise: 1500,
        serviceChargePaise: 0,
        deliveryChargePaise: 0,
        roundOffPaise: 0,
        totalPaise: 31500,
        paidPaise: 31500,
        paymentStatus: 'paid',
        orderStatus: 'settled',
        syncStatus: 'synced',
        reprintCount: 0,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncedAt: nowIso,
      },
    ]);

    const rep = await getConsolidatedDashboardReport(undefined, db);
    expect(rep.consolidated.totalOutlets).toBe(2);
    expect(rep.consolidated.netSalesPaise).toBe(80000);
    expect(rep.consolidated.gstPaise).toBe(4000);

    const audits = await db.moAuditLogs.toArray();
    expect(audits.some((a) => a.action === 'outlet.created')).toBe(true);
    expect(audits.some((a) => a.action === 'terminal.created')).toBe(true);
  });
});
