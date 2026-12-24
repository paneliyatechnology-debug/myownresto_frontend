import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPublicMenuFromServer, loadPublicQrFromServer } from '../services/publicMenuService';

describe('server public menu', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads live outlet dishes and tables without a POS session or local menu cache', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      outlet: { outletId: 'out-1', outletSlug: 'main-01', displayName: 'Main Outlet', dineInEnabled: true },
      categories: [{ id: 'cat-1', name: 'Pizza' }],
      items: [{ id: 'item-1', categoryId: 'cat-1', name: 'Pizza', basePricePaise: 25000, dietaryType: 'veg', gstRate: 5, gstMode: 'exclusive', kitchenStation: 'main', isAvailable: true }],
      tables: [{ id: 'table-1', code: 'T1', name: 'Table 1', status: 'free', capacity: 4 }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const menu = await loadPublicMenuFromServer('main-01', 'T1');
    expect(menu.items[0].name).toBe('Pizza');
    expect(menu.table?.id).toBe('table-1');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/v1/public/menu/main-01');
    expect(fetchMock.mock.calls[0]).toHaveLength(1);
  });

  it('resolves the QR on a second device without a POS login and rejects an inactive code', async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      outletId: 'branch-2', tableCode: 'T2', qrType: 'table_ordering',
    }))).mockResolvedValueOnce(new Response(JSON.stringify({ message: 'QR code is inactive' }), { status: 400 }));
    vi.stubGlobal('fetch', request);
    const qr = await loadPublicQrFromServer('abc/def');
    expect(qr).toMatchObject({ outletSlug: 'branch-2', tableCode: 'T2', orderType: 'dine_in' });
    expect(request.mock.calls[0][0]).toContain('/public/qr/abc%2Fdef');
    await expect(loadPublicQrFromServer('revoked')).rejects.toThrow('QR code is inactive');
  });

  it('does not substitute cached data when the server rejects the outlet', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Outlet menu not found' }), { status: 404 })));
    await expect(loadPublicMenuFromServer('missing')).rejects.toThrow('Outlet menu not found');
  });
});
