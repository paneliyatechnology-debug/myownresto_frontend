import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  addItemsToCollaborativeOrder,
  editCollaborativeOrderItem,
  fetchCollaborativeOrder,
  fetchLiveTables,
  inspectCollaborativeOrder,
  mapServerItemsToCartLines,
  openOrJoinTableOrder,
  sendCollaborativeKot,
  type ServerOrderItem,
} from './collaborativeOrdersService';
import type { MenuItem } from '../../types/pos';

describe('collaborativeOrdersService', () => {
  const menu: MenuItem[] = [
    {
      id: 'item-1',
      categoryId: 'cat-1',
      name: 'Paneer Tikka',
      basePricePaise: 28000,
      dietaryType: 'veg',
      gstRate: 5,
      gstMode: 'exclusive',
      kitchenStation: 'tandoor',
      isAvailable: true,
      variants: [],
      addons: [],
    },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
    const store = new Map<string, string>();
    store.set('rasoios_access_token', 'test-jwt-token');
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    });
  });

  it('requests history only for reception and uses the short table list on POS', async () => {
    const request = vi.fn().mockImplementation(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', request);
    await fetchCollaborativeOrder('ord-1');
    await inspectCollaborativeOrder('ord-1');
    await fetchLiveTables('branch', 'pos');
    await fetchLiveTables('branch');
    expect(request.mock.calls.map(([url]) => url.split('/api/v1/')[1])).toEqual([
      'orders/ord-1/collaborative', 'orders/ord-1/collaborative?view=inspector',
      'tables/live?outletId=branch&view=pos', 'tables/live?outletId=branch',
    ]);
  });

  it('maps server order items into CartLine with waiter attribution and KOT quantities', () => {
    const serverItems: ServerOrderItem[] = [
      {
        id: 'oi-1',
        orderId: 'ord-1',
        itemId: 'item-1',
        itemName: 'Paneer Tikka',
        variantName: null,
        kitchenStation: 'tandoor',
        unitPricePaise: 28000,
        quantity: 3,
        gstRate: 5,
        gstMode: 'exclusive',
        gstPaise: 4200,
        totalPaise: 84000,
        notes: 'Extra charred',
        kotSentQty: 1,
        isVoided: false,
        addedByName: 'Waiter 1',
        updatedByName: 'Waiter 3',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'oi-void',
        orderId: 'ord-1',
        itemId: 'item-2',
        itemName: 'Voided Soup',
        variantName: null,
        kitchenStation: 'main',
        unitPricePaise: 12000,
        quantity: 1,
        gstRate: 5,
        gstMode: 'exclusive',
        gstPaise: 0,
        totalPaise: 0,
        notes: null,
        kotSentQty: 1,
        isVoided: true,
        addedByName: 'Waiter 1',
        updatedByName: null,
        createdAt: new Date().toISOString(),
      },
    ];

    const lines = mapServerItemsToCartLines(serverItems, menu);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      lineId: 'oi-1',
      quantity: 3,
      kotSentQty: 1,
      notes: 'Extra charred',
      addedByName: 'Waiter 1',
      updatedByName: 'Waiter 3',
    });
    expect(lines[0].item.name).toBe('Paneer Tikka');
  });

  it('dispatches open/join, additive add, optimistic edit, and incremental KOT API requests', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          order: { id: 'ord-5', orderNumber: 'ORD-05', version: 2, status: 'open' },
          items: [],
          kots: [],
          activities: [],
          table: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    await openOrJoinTableOrder('table-05', {
      guestCount: 4,
      items: [{ itemId: 'item-1', quantity: 1 }],
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/v1/orders/table/table-05/open'),
      expect.objectContaining({ method: 'POST' }),
    );

    await addItemsToCollaborativeOrder('ord-5', {
      expectedVersion: 1,
      items: [{ itemId: 'item-2', quantity: 2 }],
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/v1/orders/ord-5/items/add'),
      expect.objectContaining({ method: 'POST' }),
    );

    await editCollaborativeOrderItem('ord-5', 'oi-1', {
      expectedVersion: 2,
      quantity: 3,
      notes: 'Less spicy',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/v1/orders/ord-5/items/oi-1'),
      expect.objectContaining({ method: 'PATCH' }),
    );

    await sendCollaborativeKot('ord-5');
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/v1/orders/ord-5/kot?view=sync'),
      expect.objectContaining({ method: 'POST' }),
    );
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).not.toContain('print=1');

    await sendCollaborativeKot('ord-5', { print: true });
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/v1/orders/ord-5/kot?view=sync&print=1'),
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
