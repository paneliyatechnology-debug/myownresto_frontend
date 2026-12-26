import { afterEach, expect, it, vi } from 'vitest';
import * as client from './client';
import { fetchCatalog } from './menu';

afterEach(() => { vi.restoreAllMocks(); });

it('loads items and categories in one register request', async () => {
  const data = { items: [{ id: 'tea' }], categories: [{ id: 'drinks' }] };
  const fetch = vi.spyOn(client, 'apiFetch').mockResolvedValue(data);
  expect(await fetchCatalog()).toEqual(data);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('/api/v1/menu/items?view=register&include=categories');
});

it('keeps both legacy requests in the selected outlet', async () => {
  const fetch = vi.spyOn(client, 'apiFetch').mockResolvedValueOnce([]).mockResolvedValueOnce([]);
  expect(await fetchCatalog('admin', 'west')).toEqual({ items: [], categories: [] });
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/menu/items?include=categories&outletId=west', '/api/v1/menu/categories?outletId=west',
  ]);
});

it('retains cached images with fresh prices only for matching server revisions', async () => {
  const fetch = vi.spyOn(client, 'apiFetch').mockResolvedValue({
    reuseImages: true, imageRevision: 'v1', items: [{id:'a',basePricePaise:300}], categories: [],
  });
  const result = await fetchCatalog('register', undefined, {
    imageRevision:'v1', items:[{id:'a',imageUrl:'photo'} as import('../types/pos').MenuItem],
  });
  expect(fetch.mock.calls[0][0]).toContain('images=v1');
  expect(result.items[0]).toEqual({id:'a',basePricePaise:300,imageUrl:'photo'});
});
