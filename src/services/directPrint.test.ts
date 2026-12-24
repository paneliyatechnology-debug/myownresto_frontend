import 'fake-indexeddb/auto';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { billPrinter, serverPrinters, submitBill, submitKot } from './directPrint';
import { HttpSyncAdapter } from './offline/apiAdapter';
import { printViaAuthorizedWebSerial } from '../utils/thermalPrint';
import { calculateBill } from './billing';
import * as client from '../api/client';

vi.mock('../modules/multiOutlet/services/scopeService', () => ({ getActiveOutlet: async () => null }));

describe('direct printing', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('blocks a disconnected USB printer before creating a print job', async () => {
    const api = vi.spyOn(client, 'apiFetch');
    await expect(submitBill({ queue:'Test', format:'text', station:'*', widthMm:210, autoPrint:false, offline:true }, {
      orderNumber:'sample', lines:[], paymentSummary:'test', breakdown:calculateBill([], { discountType:'flat', discountValue:0 }),
    })).rejects.toThrow('offline');
    expect(api).not.toHaveBeenCalled();
  });

  it('submits a bill and a KOT once each without opening a browser dialog', async () => {
    const popup = vi.fn();
    vi.stubGlobal('navigator', { serial: { requestPort: popup } });
    vi.stubGlobal('window', { print: popup });
    const api = vi.spyOn(client, 'apiFetch').mockResolvedValue({ queued: true });
    const printer = { station: '*', queue: 'Counter', format: 'tspl' as const, widthMm: 50.8, heightMm: 25.4, cols: 31, autoPrint: false, bills: true };
    await submitBill(printer, {
      orderNumber: 'ORD-1', paymentSummary: 'Unpaid', lines: [],
      breakdown: calculateBill([], { discountType: 'flat', discountValue: 0 }),
    });
    await submitKot('kot-1');
    expect(popup).not.toHaveBeenCalled();
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[0][0]).toBe('/api/v1/kds/printers/bill');
    const body = JSON.parse(String(api.mock.calls[0][1]?.body));
    expect(body).not.toHaveProperty('queue');
    expect(body.lines).toContain('-'.repeat(31));
    expect(body.lines.join(' ')).toContain('GRAND TOTAL');
    expect(body.lines.join(' ')).not.toMatch(/[\x00-\x1f]/);
    expect(api.mock.calls[1][0]).toBe('/api/v1/kds/kots/kot-1/reprint');
    expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toEqual({ mode: 'queue' });
  });

  it('never sends a receipt to a kitchen-only route or silently retries a failed request', async () => {
    vi.spyOn(client, 'getSessionUser').mockReturnValue({
      id: 'staff', tenantId: 'hotel', outletId: 'branch', name: 'Staff', role: 'cashier', permissions: ['settle_bill'],
    });
    const api = vi.spyOn(client, 'apiFetch').mockResolvedValueOnce([{ queue: 'Kitchen', bills: false }])
      .mockRejectedValueOnce(new Error('offline'));
    expect(await billPrinter()).toBeUndefined();
    await expect(submitKot('kot-2')).rejects.toThrow('offline');
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('requests direct print on KOT sync only when printRequested is set and fetches server printers', async () => {
    const adapter = new HttpSyncAdapter();
    const api = vi.spyOn(client, 'apiFetch')
      .mockResolvedValueOnce([{ station: '*', queue: 'TTP-244-Pro', bills: true }])
      .mockResolvedValueOnce({ kots: [{ id: 'k1', kitchenStation: 'main' }], unprintedStations: ['bar'] })
      .mockResolvedValueOnce({ kots: [{ id: 'k2', kitchenStation: 'main' }] });

    expect(await serverPrinters()).toHaveLength(1);
    const printedRes = await adapter.syncKot('create', { localOrderId: 'o1', station: 'main', printRequested: true }, 'k1');
    expect(api.mock.calls[1][0]).toBe('/api/v1/orders/o1/kot?view=sync&print=1');
    expect(printedRes.unprintedStations).toEqual(['bar']);

    await adapter.syncKot('create', { localOrderId: 'o1', station: 'main' }, 'k2');
    expect(api.mock.calls[2][0]).toBe('/api/v1/orders/o1/kot?view=sync');
  });

  it('uses an already-authorized serial port without triggering requestPort', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const releaseLock = vi.fn();
    const port = { open: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined), writable: { getWriter: () => ({ write, releaseLock }) } };
    const requestPort = vi.fn();
    vi.stubGlobal('navigator', { serial: { getPorts: async () => [port], requestPort } });

    const ok = await printViaAuthorizedWebSerial(new Uint8Array([1, 2]), 9600);
    expect(ok).toBe(true);
    expect(requestPort).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledOnce();
  });
});
