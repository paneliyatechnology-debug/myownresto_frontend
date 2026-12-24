import { expect, it } from 'vitest';
import { mergeOrderHistory, type OrderRow } from '../orderHistory';

const remote: OrderRow = {
  id: 'server', orderNumber: 'ORD-202729', orderType: 'dine_in', status: 'settled',
  totalPaise: 93500, paidPaise: 93500, createdAt: '2026-12-17', reprintCount: 0,
};
const stale = { ...remote, serverOrderId: remote.id, status: 'kot_sent', paidPaise: 0 };
const paid = { ...remote, id: 'device', serverOrderId: remote.id, syncStatus: 'queued' };

it('shows a single confirmed bill even with a stale queued marker and a KOT mirror', () => {
  expect(mergeOrderHistory([stale, paid], [remote], new Map())).toEqual([
    expect.objectContaining({ ...remote, syncStatus: 'synced', serverVerified: true }),
  ]);
});
it('prefers the final total over the first KOT both online and offline', () => {
  const final = { ...paid, orderNumber: 'ORD-654959', paidPaise: 117600, totalPaise: 117600 };
  const old = { ...stale, orderNumber: final.orderNumber, totalPaise: 73500 };
  for (const server of [[], [{ ...final, id: remote.id }]]) {
    expect(mergeOrderHistory([final, old], server, new Map())).toEqual([
      expect.objectContaining({ status: 'settled', paidPaise: 117600, totalPaise: 117600 }),
    ]);
  }
});
it('keeps real unsynced payments visible and blocks collection', () => {
  expect(mergeOrderHistory([paid, stale], [stale], new Map([[paid.id, 'queued']]))).toEqual([
    expect.objectContaining({ status: 'settled', syncStatus: 'queued', serverVerified: false }),
  ]);
});
it('does not combine unrelated orders with identical display numbers', () => {
  expect(mergeOrderHistory([{ ...remote, id: 'local' }], [remote], new Map())).toHaveLength(2);
});
