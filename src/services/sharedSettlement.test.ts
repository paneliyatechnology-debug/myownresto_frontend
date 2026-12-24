import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetch, activeOutletId } from '../api/client';
import { submitSharedSettlement } from './sharedSettlement';

vi.mock('../api/client', () => ({
  apiFetch: vi.fn(),
  getSessionUser: () => ({ id: 'cashier', tenantId: 'hotel' }),
  activeOutletId: vi.fn(() => 'main'),
}));

const body = JSON.stringify({ expectedVersion: 3, splits: [{ idempotencyKey: 'same-key' }] });
const request = () => submitSharedSettlement('/payments/settle', body, new AbortController().signal, vi.fn());

beforeEach(() => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('navigator', { onLine: true });
  vi.mocked(apiFetch).mockReset();
});

afterEach(() => vi.unstubAllGlobals());

it('replays the exact checkout once on reconnect even with repeated online events', async () => {
  vi.mocked(apiFetch).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce('paid');
  const result = request();
  await Promise.resolve();
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('online'));
  await expect(result).resolves.toBe('paid');
  expect(vi.mocked(apiFetch).mock.calls.map(call => call[1]?.body)).toEqual([body, body]);
});

it('does not retry rejected bills', async () => {
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('Bill changed'));
  await expect(request()).rejects.toThrow('Bill changed');
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it('does not resume a pending payment at another outlet', async () => {
  vi.stubGlobal('navigator', { onLine: false });
  const result = request();
  vi.mocked(activeOutletId).mockReturnValueOnce('other');
  window.dispatchEvent(new Event('online'));
  await expect(result).rejects.toThrow('Session changed');
  expect(apiFetch).not.toHaveBeenCalled();
});
