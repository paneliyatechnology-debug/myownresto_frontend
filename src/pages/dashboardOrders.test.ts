import { afterEach, expect, it, vi } from 'vitest';
import { apiFetch } from '../api/client';
import { connectOrdersSocket } from '../services/realtime/ordersSocket';
import { dashboardStats, mergeSnapshot, subscribeDashboard, type DashboardOrder } from './dashboardOrders';

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }));
vi.mock('../services/realtime/ordersSocket', () => ({ connectOrdersSocket: vi.fn() }));
vi.mock('../services/offline/localDatabase', () => ({
  localDb: { orders: { filter: () => ({ toArray: async () => [] }) } },
}));

afterEach(() => { vi.resetAllMocks(); vi.useRealTimers(); });

const order = {
  id: '1', orderNumber: 'ORD-1', status: 'open', createdAt: new Date().toISOString(),
  version: 3, totalPaise: 31500, paidPaise: 0,
};
const items = [{ itemName: 'Pizza', quantity: 1, totalPaise: 31500 }];
const partial = { order: { ...order, paidPaise: 15000 }, paymentOnly: true };
const settled = { order: { ...order, status: 'settled', paidPaise: 31500 }, paymentOnly: true };

it('counts each bill once, preserves dishes and ignores stale payment and item updates', () => {
  const created = mergeSnapshot([], { order, items });
  expect(mergeSnapshot(created, { order, items: [...items] })).toBe(created);
  const two = mergeSnapshot(created, { order: { ...order, id: '2', orderNumber: 'ORD-2' } });
  const split = mergeSnapshot(two, partial);
  expect(dashboardStats(split).toCollectPaise).toBe(48000);
  const paid = mergeSnapshot(split, settled);
  expect(dashboardStats(paid)).toMatchObject({
    todaySalesPaise: 63000, todayPaidPaise: 31500, todayCount: 2,
    toCollectPaise: 31500, runningOrders: [{ id: '2' }],
  });
  expect(paid[1].items).toEqual(items);
  expect(mergeSnapshot(paid, partial)).toBe(paid);
  expect(mergeSnapshot(paid, { order, items })).toBe(paid);
  expect(mergeSnapshot(paid, { order: { ...order, version: 2 } })).toBe(paid);
  const voided = mergeSnapshot(paid, { order: { ...order, id: '2', status: 'void', version: 4 } });
  expect(dashboardStats(voided)).toMatchObject({ todaySalesPaise: 31500, toCollectPaise: 0 });
});

function setup() {
  vi.useFakeTimers();
  const disconnect = vi.fn();
  vi.mocked(connectOrdersSocket).mockReturnValue(disconnect);
  const update = vi.fn<(orders: DashboardOrder[]) => void>();
  const feed = subscribeDashboard('outlet-a', { update, loading:vi.fn(), localOnly:vi.fn(), connected:vi.fn() });
  const socket = vi.mocked(connectOrdersSocket).mock.calls[0][0];
  return { feed, socket, update, disconnect };
}

it('loads once, merges a burst without polling and reconciles once on reconnect', async () => {
  vi.mocked(apiFetch).mockResolvedValue([]);
  const { feed, socket, update, disconnect } = setup();
  expect(socket.outletId).toBe('outlet-a');
  socket.onConnectionChange!(true);
  await vi.advanceTimersByTimeAsync(10);
  for (let i = 0; i < 15; i++) socket.onOrderSnapshot!({ order: { ...order, id: String(i) }, items });
  socket.onOrderSnapshot!(settled);
  socket.onOrderSnapshot!(settled);
  await vi.advanceTimersByTimeAsync(60000);
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledTimes(17);
  expect(dashboardStats(update.mock.lastCall![0]).runningOrders).toHaveLength(14);
  socket.onConnectionChange!(false);
  socket.onConnectionChange!(true);
  await vi.advanceTimersByTimeAsync(10);
  expect(apiFetch).toHaveBeenCalledTimes(2);
  feed.stop();
  expect(disconnect).toHaveBeenCalledOnce();
  socket.onOrderSnapshot!(partial);
  expect(update.mock.lastCall![0]).toEqual([]);
});

it('replays settlement over a slower initial read without fetching again', async () => {
  vi.mocked(apiFetch).mockResolvedValue([{ ...order, items }]);
  const { feed, socket, update } = setup();
  socket.onConnectionChange!(true);
  socket.onOrderSnapshot!(settled);
  await feed.refresh();
  await vi.advanceTimersByTimeAsync(2000);
  expect(apiFetch).toHaveBeenCalledOnce();
  expect(update.mock.lastCall![0]).toMatchObject([{ status:'settled', items }]);
  feed.stop();
});
