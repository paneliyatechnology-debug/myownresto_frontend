import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PosLocalDatabase } from '../localDatabase';
import { HttpSyncAdapter } from '../apiAdapter';
import { hydrateOutletFromCloud } from '../cloudHydrationService';
import { syncStockBatch } from '../../../modules/inventory/services/cloudStockService';
import { createIngredient } from '../../../modules/inventory/services/ingredientService';

const outletId = crypto.randomUUID();
let db: PosLocalDatabase;
afterEach(async () => {
  vi.unstubAllGlobals();
  if (db) await db.delete();
});

describe('outlet and stock synchronization', () => {
  it('records the server payment ID from a compact acknowledgement', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ payment: { id: 'pay-1' } })));
    vi.stubGlobal('fetch', request);
    const adapter = new HttpSyncAdapter();
    const payload = { outletId, serverOrderId: 'bill', method: 'cash', amountPaise: 1500, customerName: ' Guest ', customerPhone: '+91 98765 43210' };
    expect(await adapter.syncPayment('create', payload, 'cash-1')).toEqual({ ok: true, serverId: 'pay-1' });
    expect(request.mock.calls[0][0]).toContain('/payments/capture?view=sync');
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({customerName:'Guest', customerPhone:'+919876543210'});
  });

  it('posts stock deltas only once and preserves local item settings on the next read', async () => {
    db = new PosLocalDatabase('stock-' + crypto.randomUUID());
    const item = await createIngredient({
      outletId, name: 'Milk', sku: 'MILK', categoryId: 'cat-dairy', baseUnitId: 'unit-l',
      openingStock: 12.25, costPerBaseUnitPaise: 6000,
    }, db);
    const remote = {
      id: item.id, outletId, name: item.name, sku: item.sku, unit: 'l', balance: 12.25,
      costPerUnitPaise: 6000, reorderLevel: 0, isActive: true, createdAt: item.createdAt, updatedAt: item.updatedAt,
    };
    const request = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify([remote])))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ ...remote, balance: 10.5 }])));
    vi.stubGlobal('fetch', request);
    await syncStockBatch(outletId, db);
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({
      outletId, ingredients: [{ id: item.id, unit: 'l' }], movements: [{ ingredientId: item.id, deltaQty: 12.25 }],
    });
    await syncStockBatch(outletId, db);
    expect(request.mock.calls[1][0]).toContain('/inventory/ingredients');
    expect(request.mock.calls[1][1].body).toBeUndefined();
    expect(await db.invIngredients.get(item.id)).toMatchObject({ currentStock: 10.5, categoryId: 'cat-dairy' });
  });

  it('only requests balances after the last inventory batch', async () => {
    db = new PosLocalDatabase('batches-' + crypto.randomUUID());
    const item = await createIngredient({
      outletId, name: 'Milk', sku: 'MILK', categoryId: 'cat-dairy', baseUnitId: 'unit-l',
      openingStock: 0, costPerBaseUnitPaise: 6000,
    }, db);
    await db.invIngredients.bulkPut(Array.from({ length: 500 }, (_, i) => ({
      ...item, id: crypto.randomUUID(), sku: 'TEST-' + i, cloudPending: true,
    })));
    const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('[]'));
    vi.stubGlobal('fetch', request);
    await syncStockBatch(outletId, db);
    expect(request).toHaveBeenCalledTimes(2);
    const [first, last] = request.mock.calls.map(call => call[1]);
    expect(new Headers(first.headers).get('Prefer')).toBe('return=minimal');
    expect(new Headers(last.headers).has('Prefer')).toBe(false);
    expect(JSON.parse(first.body).ingredients).toHaveLength(500);
    expect(JSON.parse(last.body).ingredients).toHaveLength(1);
  });

  it('rejects another outlet before writing any snapshot data', async () => {
    db = new PosLocalDatabase('scope-' + crypto.randomUUID());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      scope: { outletId: 'wrong' }, outlets: [{ id: 'wrong', name: 'Other outlet' }],
    }))));
    const result = await hydrateOutletFromCloud(outletId, { db, profile: 'register' });
    expect(result.ok).toBe(false);
    expect(await db.moOutlets.get('wrong')).toBeUndefined();
  });

  it('keeps the original branch, unit prices and charges in the validated order payload', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ order: { id: 'saved' } })));
    vi.stubGlobal('fetch', request);
    const adapter = new HttpSyncAdapter();
    const input = {
      outletId, localOrderId: 'bill', orderType: 'delivery', customerPhone: 'ignored',
      discountType: 'flat', discountValue: 150, serviceChargeRate: 5, deliveryChargePaise: 300,
      items: [{ itemId: crypto.randomUUID(), quantity: 2, unitPricePaise: 2400, itemDiscountPaise: 50 }],
    };
    expect((await adapter.syncOrder('create', input, 'test-key')).ok).toBe(true);
    const options = request.mock.calls[0][1];
    expect(options.headers.get('X-Outlet-Id')).toBe(outletId);
    expect(JSON.parse(options.body)).toEqual({
      clientOrderId: 'bill', orderType: 'delivery', discountType: 'flat', discountValue: 150,
      serviceChargeRate: 5, deliveryChargePaise: 300, items: input.items,
    });
  });
});
