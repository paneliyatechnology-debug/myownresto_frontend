import type { NetworkConnectivityState, SyncAdapter } from './syncTypes';

export type NetworkListener = (state: NetworkConnectivityState) => void;

/**
 * Monitors browser online/offline hints AND verifies real backend reachability
 * via SyncAdapter.checkHealth(). Never treats navigator.onLine alone as server proof.
 */
export class NetworkStatusService {
  private state: NetworkConnectivityState;
  private listeners = new Set<NetworkListener>();
  private adapter: SyncAdapter;
  private started = false;
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private syncingOverride = false;
  private refreshInFlight: Promise<NetworkConnectivityState> | null = null;

  private onOnline = () => {
    void this.refreshStatus();
  };

  private onOffline = () => {
    this.setState('offline');
  };

  constructor(adapter: SyncAdapter) {
    this.adapter = adapter;
    const hintOnline =
      typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
        ? navigator.onLine
        : true;
    this.state = hintOnline ? 'online' : 'offline';
  }

  setAdapter(adapter: SyncAdapter): void {
    this.adapter = adapter;
  }

  getState(): NetworkConnectivityState {
    if (this.syncingOverride) return 'syncing';
    return this.state;
  }

  isNavigatorOnline(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true;
  }

  setSyncing(syncing: boolean): void {
    if (this.syncingOverride === syncing) return;
    this.syncingOverride = syncing;
    this.emit();
  }

  private setState(next: NetworkConnectivityState): void {
    if (this.state !== next) {
      this.state = next;
      this.emit();
    }
  }

  private emit(): void {
    const current = this.getState();
    for (const listener of this.listeners) {
      listener(current);
    }
  }

  subscribe(listener: NetworkListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  async refreshStatus(): Promise<NetworkConnectivityState> {
    if (!this.isNavigatorOnline()) {
      this.setState('offline');
      return 'offline';
    }
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }
    this.refreshInFlight = (async () => {
      try {
        const health = await this.adapter.checkHealth();
        const next: NetworkConnectivityState = health.ok ? 'online' : 'server_unavailable';
        this.setState(next);
        return next;
      } finally {
        this.refreshInFlight = null;
      }
    })();
    return this.refreshInFlight;
  }

  start(healthCheckIntervalMs = 60000): void {
    if (this.started) return;
    this.started = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
    }
    void this.refreshStatus();
    if (healthCheckIntervalMs > 0) {
      this.healthTimer = setInterval(() => {
        // Only poll /health automatically to recover from server_unavailable;
        // avoid unnecessary periodic /health calls when already online or offline.
        if (this.state === 'server_unavailable' && this.isNavigatorOnline()) {
          void this.refreshStatus();
        }
      }, healthCheckIntervalMs);
    }
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
    }
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
  }
}
