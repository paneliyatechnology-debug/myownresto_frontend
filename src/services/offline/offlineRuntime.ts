import { HttpSyncAdapter, SimulatedSyncAdapter } from './apiAdapter';
import { localDb } from './localDatabase';
import { NetworkStatusService } from './networkStatus';
import { SyncEngine } from './syncEngine';
import { SyncScheduler } from './syncScheduler';

const httpAdapter = new HttpSyncAdapter();
const simulatedAdapter = new SimulatedSyncAdapter();

export const networkStatusService = new NetworkStatusService(httpAdapter);
export const syncEngine = new SyncEngine(httpAdapter, networkStatusService, localDb);
export const syncScheduler = new SyncScheduler(syncEngine, networkStatusService, 15000);

export function setOfflineSyncMode(mode: 'http' | 'simulated'): void {
  syncEngine.setAdapter(mode === 'simulated' ? simulatedAdapter : httpAdapter);
}

export function getSimulatedAdapter(): SimulatedSyncAdapter {
  return simulatedAdapter;
}
