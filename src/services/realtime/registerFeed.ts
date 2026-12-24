import type { CollaborativeOrderSnapshot as Snapshot } from './collaborativeOrdersService';

type Target = {tableId: string} | {orderId: string};
type Opening = {target: Target; latest?: Snapshot};

// The first broadcast can precede the HTTP response that tells us the bill ID.
// Buffer only while opening the requested table, never other tables' carts.
export class RegisterFeed {
  private openings = new Set<Opening>();
  private tail: Promise<void> = Promise.resolve();

  private additions = new Set<Promise<unknown>>();

  async add(request: Promise<unknown>) {
    this.additions.add(request);
    try {
      await request;
    } finally {
      this.additions.delete(request);
    }
  }

  get adding() { return this.additions.size > 0; }

  async beforeTicket() {
    // Wait only for taps that preceded this send. Do not replay failed requests.
    await Promise.all(this.additions);
  }

  observe(snapshot: Snapshot) {
    for (const opening of this.openings) {
      const {target} = opening;
      if ('orderId' in target ? target.orderId !== snapshot.order.id : target.tableId !== snapshot.order.tableId) continue;
      const previous = opening.latest?.order;
      if (!previous || previous.id !== snapshot.order.id || previous.version < snapshot.order.version) {
        opening.latest = snapshot;
      }
    }
  }

  async open(target: Target, request: () => Promise<Snapshot>, apply: (s:Snapshot) => Promise<void>) {
    const opening: Opening = {target};
    this.openings.add(opening);
    try {
      const response = await request();
      const current = () => opening.latest?.order.id === response.order.id &&
        opening.latest.order.version > response.order.version ? opening.latest : response;
      const first = current();
      await apply(first);
      // A newer event could have arrived during the initial IndexedDB write.
      const latest = current();
      if (latest !== first) await apply(latest);
      return latest;
    } finally {
      this.openings.delete(opening);
    }
  }

  // HTTP and socket handlers share the same offline mirror. Serialize its writes.
  enqueue(write: () => Promise<void>) {
    const next = this.tail.then(write);
    this.tail = next.catch(() => undefined);
    return next;
  }
}
