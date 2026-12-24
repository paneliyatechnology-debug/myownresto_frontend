import { NetworkStatusService } from './networkStatus';
import { SyncEngine } from './syncEngine';
import type { NetworkConnectivityState } from './syncTypes';

/**
 * Lifecycle-safe scheduler that runs background sync periodically and when
 * network connectivity returns, cleaning up all timers/subscriptions on stop().
 */
export class SyncScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private unsubscribeNetwork: (() => void) | null = null;
  private started = false;
  private lastObservedState: NetworkConnectivityState | null = null;

  constructor(
    private engine: SyncEngine,
    private networkStatus: NetworkStatusService,
    private intervalMs = 15000,
  ) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    this.lastObservedState = null;

    this.unsubscribeNetwork = this.networkStatus.subscribe((state) => {
      const prev = this.lastObservedState;
      this.lastObservedState = state;
      // Only trigger immediate sync on initial mount or when recovering from offline/unavailable.
      // Never re-trigger when transitioning out of 'syncing' -> 'online' (prevents infinite loop).
      if (state === 'online' && (prev === null || prev === 'offline' || prev === 'server_unavailable')) {
        void this.engine.syncNow();
      }
    });

    if (this.intervalMs > 0) {
      this.timer = setInterval(() => {
        if (this.networkStatus.getState() === 'online') {
          void this.engine.syncNow();
        }
      }, this.intervalMs);
    }
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.unsubscribeNetwork) {
      this.unsubscribeNetwork();
      this.unsubscribeNetwork = null;
    }
  }
}
