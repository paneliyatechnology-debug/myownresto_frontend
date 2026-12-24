import {expect, it, vi} from 'vitest';
import {RegisterFeed} from './registerFeed';
import type {CollaborativeOrderSnapshot as Snapshot} from './collaborativeOrdersService';

const bill = (version: number, tableId = 'T1', id = 'one') =>
  ({order: {version, tableId, id}} as Snapshot);

it('uses the newest broadcast when two users simultaneously open the same bill', async () => {
  const feed = new RegisterFeed();
  const apply = vi.fn(async (_s: Snapshot) => {});
  await feed.open({tableId:'T1'}, async () => {
    feed.observe(bill(4));
    feed.observe(bill(3));
    feed.observe(bill(5, 'T2'));
    return bill(2);
  }, apply);
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledWith(bill(4));
});

it('does not attach a broadcast from another order on the same table', async () => {
  const feed = new RegisterFeed();
  const result = await feed.open({tableId:'T1'}, async () => {
    feed.observe(bill(9, 'T1', 'old'));
    return bill(1);
  }, async () => {});
  expect(result.order.version).toBe(1);
});

it('catches up on events during the offline write', async () => {
  const feed = new RegisterFeed();
  const versions: number[] = [];
  await feed.open({tableId:'T1'}, async () => bill(1), async s => {
    versions.push(s.order.version);
    feed.observe(bill(2));
  });
  expect(versions).toEqual([1,2]);
});

it('waits for pending additions before sending a ticket', async () => {
  const feed = new RegisterFeed();
  let finish!: () => void;
  const pending = feed.add(new Promise<void>(resolve => { finish = resolve; }));
  const send = vi.fn();
  const ticket = feed.beforeTicket().then(send);
  await Promise.resolve();
  expect(send).not.toHaveBeenCalled();
  finish();
  await Promise.all([pending, ticket]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(feed.adding).toBe(false);
});
