import 'fake-indexeddb/auto';
import * as orderStore from '../../services/offline/localOrderRepository';
import type { LocalOrder } from '../../services/offline/syncTypes';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as client from '../../api/client';
import { REPORT_CATALOG } from './reportCatalog';
import { generateReport } from './reportEngine';

const range = { startDate: '2026-01-01', endDate: '2026-01-31' };
const order = 'orders?view=report';
const withLines = order + '&includeItems=true';
const menu = 'menu/items?view=report';
const byReport: Record<string, string[]> = {
  'sales-register': [order + '&customers=1'],
  'sales-summary': [order],
  'item-sales-report': [withLines, menu + '&include=categories'],
  'category-sales-report': [withLines, menu + '&include=categories'],
  'hourly-sales-report': [order],
  'bill-wise-profit': [withLines],
  'payment-mode-report': ['payments/settlement'],
  'customer-sales-report': [order + '&customers=1', 'customers?view=report'],
  'recipe-costing-report': [menu],
  daybook: [order, 'expenses'],
  'profit-and-loss': [order, 'expenses'],
  'cash-flow': ['shifts'],
  'gstr-1': [withLines, menu],
  'gstr-3b': [order, 'expenses'],
  'hsn-sales-summary': [withLines, menu],
  'trial-balance': ['accounting/outlet-ledger'],
  'expense-category-report': ['expenses'],
  'audit-trail': [order],
};

describe('report response dependencies', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('retains the customer on a synced counter bill and excludes another outlet', async () => {
    const bill = {
      id: 'local', serverOrderId: 'remote', outletId: 'default-outlet', customerName: 'Asha',
      createdAt: '2026-01-03T11:00:00Z', orderStatus: 'settled', orderType: 'takeout',
    } as LocalOrder;
    vi.spyOn(orderStore, 'getAllLocalOrders').mockResolvedValue([
      bill, { ...bill, id: 'unrelated', serverOrderId: null, outletId: 'another-outlet' },
    ]);
    vi.spyOn(client, 'apiFetch').mockResolvedValue([{
      id: 'remote', status: 'settled', orderNumber: 'ORD-55', createdAt: bill.createdAt,
      orderType: 'takeout', totalPaise: 21000,
    }]);
    const report = await generateReport('sales-register', range, 'shop');
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({ customer: 'Asha', channel: 'Counter sale' });
  });

  it('includes later pages when the range contains over 500 bills', async () => {
    const api = vi.spyOn(client, 'apiFetch').mockImplementation(async path => {
      const offset = Number(new URL(path, 'http://localhost').searchParams.get('offset'));
      return Array.from({ length: offset === 0 ? 500 : 1 }, (_, n) => ({
        id: 'bill-' + (offset + n), status: 'settled', createdAt: '2026-01-10T12:00:00Z', totalPaise: 1000,
      }));
    });
    const report = await generateReport('sales-register', range);
    expect(report.rows).toHaveLength(501);
    expect(api.mock.calls[1][0]).toContain('offset=500');
  });

  it.each(REPORT_CATALOG)('loads just the data used by $id', async ({ id }) => {
    const api = vi.spyOn(client, 'apiFetch').mockImplementation(async (path) => {
      if (path.includes(withLines)) return [{
        id: 'order-1', status: 'settled', createdAt: '2026-01-10T12:00:00Z', totalPaise: 10000,
        items: [{ itemId: 'tea', itemName: 'Tea', quantity: 2, totalPaise: 10000 }],
      }];
      if (path.endsWith(menu + '&include=categories')) return {
        items: [{id: 'tea', categoryId: 'hot'}], categories: [{id: 'hot', name: 'Hot drinks'}],
      };
      if (path.endsWith(menu)) return [{ id: 'tea', categoryId: 'hot' }];
      if (path.endsWith('/menu/categories')) return [{ id: 'hot', name: 'Hot drinks' }];
      if (path.includes('/payments/settlement?')) return { byMethod: { cash: 1500 }, countByMethod: { cash: 2 } };
      return [];
    });
    const result = await generateReport(id, range);
    const paths = api.mock.calls.map(([path]) => path.replace('/api/v1/', '').replace(/[?&]from=.*/, ''));
    expect(paths).toEqual(byReport[id] ?? []);
    expect(result.columns.length).toBeGreaterThan(0);
    if (id === 'item-sales-report') expect(result.rows[0]).toMatchObject({ name: 'Tea', category: 'Hot drinks', qty: 2 });
    if (id === 'payment-mode-report') expect(result.rows[0]).toMatchObject({ method: 'CASH', txns: 2 });
  });
});
