import {
  Warning as AlertTriangle,
  Database,
  DownloadSimple as Download,
  HardDrive,
  ArrowsClockwise as RefreshCw,
  ShieldCheck,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { exportLocalBackup } from '../services/offline/backupService';
import { ensureDeviceIdentity, updateDeviceIdentity } from '../services/offline/deviceIdentity';
import { localDb } from '../services/offline/localDatabase';
import { setOfflineSyncMode, syncEngine } from '../services/offline/offlineRuntime';
import type { DeviceInfo, StorageStats, SyncSummary } from '../services/offline/syncTypes';

interface OutletOption {
  id: string;
  name: string;
  code: string;
  isActive?: boolean;
}

export function OfflineSettingsPanel() {
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [summary, setSummary] = useState<SyncSummary | null>(null);
  const [outlets, setOutlets] = useState<OutletOption[]>([]);
  const [deviceNameInput, setDeviceNameInput] = useState('');
  const [outletInput, setOutletInput] = useState('');
  const [maxAttempts, setMaxAttempts] = useState(syncEngine.getRetryPolicy().maxAttempts);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [adapterMode, setAdapterMode] = useState<'http' | 'simulated'>(syncEngine.getAdapterMode());
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const loadAll = async () => {
    const [d, s, sum, outletList] = await Promise.all([
      ensureDeviceIdentity(),
      localDb.getStorageStats(),
      syncEngine.getSummary(),
      apiFetch<OutletOption[]>('/api/v1/outlets').catch(() => [] as OutletOption[]),
    ]);
    setDevice(d);
    setMaxAttempts(d.maxRetryAttempts ?? syncEngine.getRetryPolicy().maxAttempts);
    setStats(s);
    setSummary(sum);
    setOutlets(outletList);
    setDeviceNameInput(d.deviceName);
    setOutletInput(d.outletId);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSaveDevice = async () => {
    if (saving || !device) return;
    setSaving(true);
    setSavedMsg(null);
    setSaveError('');
    try {
      const updated = await updateDeviceIdentity({
        deviceName: deviceNameInput.trim() || 'POS Terminal',
        outletId: outletInput.trim() || 'default-outlet',
        maxRetryAttempts: maxAttempts,
        status: outletInput.trim() && outletInput.trim() !== 'default-outlet' ? 'registered' : 'unconfigured',
      });
      setDevice(updated);
      setDeviceNameInput(updated.deviceName);
      syncEngine.setRetryPolicy({ maxAttempts });
      setOfflineSyncMode(adapterMode);
      setSavedMsg('Device settings saved.');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save device settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    const bundle = await exportLocalBackup();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `myownresto-pos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatBytes = (bytes: number | null) => {
    if (bytes === null) return 'Unavailable';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const assignedOutlet = outlets.find((o) => o.id === outletInput);

  return (
    <div className="ios-card space-y-4 rounded-[22px] border border-[#E5E5EA] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E5EA] pb-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EBF4FF] text-[#0066CC]">
            <Database className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[#1C1C1E]">Offline-First POS &amp; Local Storage</h3>
            <p className="text-xs text-[#636366]">
              IndexedDB ({stats?.dbName || 'restaurant_pos_local'}) · Sync Queue &amp; Device Identity
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3.5 py-1.5 text-xs font-semibold text-[#1C1C1E] transition hover:bg-[#E5E5EA]"
          >
            <Download className="h-3.5 w-3.5 text-[#0066CC]" /> Export Backup
          </button>
          <button
            onClick={() => void syncEngine.syncNow({ forceRetryFailed: true }).then(loadAll)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0066CC] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0052A3]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync Now
          </button>
        </div>
      </div>

      {device?.status === 'unconfigured' && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#FEF1E6] bg-[#FEF1E6]/80 px-3.5 py-2.5 text-xs text-[#8C3B00]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#C25900]" />
          <span>
            Device is using default outlet configuration. Select your Assigned Outlet and save to register this POS terminal.
          </span>
        </div>
      )}

      {stats?.warning && (
        <div className="flex items-center gap-2 rounded-2xl border border-[#FEE4E2] bg-[#FEE4E2]/70 px-3.5 py-2.5 text-xs text-[#912018]">
          <HardDrive className="h-4 w-4 shrink-0" />
          <span>{stats.warning}</span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E5E5EA] bg-[#FAFAFC] p-3.5">
          <div className="text-[11px] font-semibold text-[#636366]">Terminal Code</div>
          <div className="mt-1 truncate font-mono text-xs font-bold text-[#1C1C1E]">
            {device?.deviceCode || 'DEV-POS'} · v{device?.syncVersion ?? 1}
          </div>
          <div className="mt-1 text-[11px] text-[#8E8E93]">
            Outlet: {assignedOutlet ? `${assignedOutlet.name} (${assignedOutlet.code})` : 'Not assigned'}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E5EA] bg-[#FAFAFC] p-3.5">
          <div className="text-[11px] font-semibold text-[#636366]">Registration &amp; Sync</div>
          <div className="mt-1 flex items-center gap-1 text-xs font-bold text-[#1C1C1E]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#1E8E3E]" />
            <span className="uppercase">{device?.status || 'unconfigured'}</span>
          </div>
          <div className="mt-1 text-[11px] text-[#8E8E93]">
            Last Sync: {device?.lastSyncAt ? new Date(device.lastSyncAt).toLocaleString() : 'Never'}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E5EA] bg-[#FAFAFC] p-3.5">
          <div className="text-[11px] font-semibold text-[#636366]">Pending Local Records</div>
          <div className="mt-1 text-xs font-bold text-[#1C1C1E]">
            {summary?.pendingOrders ?? 0} Orders · {summary?.pendingPayments ?? 0} Payments · {summary?.pendingKots ?? 0} KOTs
          </div>
          <div className="mt-1 text-[11px] text-[#8E8E93]">
            Database: {stats?.status === 'ready' ? 'Healthy' : 'Error'}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E5EA] bg-[#FAFAFC] p-3.5">
          <div className="text-[11px] font-semibold text-[#636366]">Storage Usage</div>
          <div className="mt-1 text-xs font-bold text-[#1C1C1E]">
            {formatBytes(stats?.usageBytes ?? null)}
            {stats?.percentUsed !== null && stats?.percentUsed !== undefined ? ` (${stats.percentUsed}%)` : ''}
          </div>
          <div className="mt-1 text-[11px] text-[#8E8E93]">
            Total stored: {stats?.counts.orders ?? 0} orders, {stats?.counts.menuCache ?? 0} menu items
          </div>
        </div>
      </div>

      <fieldset disabled={saving || !device} onChange={() => { setSavedMsg(null); setSaveError(''); }}
        className="grid gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#636366]">Device Name</label>
          <input
            value={deviceNameInput}
            onChange={(e) => setDeviceNameInput(e.target.value)}
            className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#636366]">Assigned Outlet</label>
          {outlets.length > 0 ? (
            <select
              value={outletInput}
              onChange={(e) => setOutletInput(e.target.value)}
              className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs font-medium text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
            >
              {!outlets.some((o) => o.id === outletInput) && (
                <option value={outletInput || 'default-outlet'}>
                  {outletInput && outletInput !== 'default-outlet' ? 'Current Outlet' : 'Select Outlet...'}
                </option>
              )}
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.code})
                </option>
              ))}
            </select>
          ) : (
            <div className="rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#636366]">
              Main Outlet (Offline)
            </div>
          )}
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#636366]">Max Retry Attempts</label>
          <input
            type="number"
            min={1}
            max={20}
            value={maxAttempts}
            onChange={(e) => setMaxAttempts(Math.min(20, Math.max(1, Math.trunc(Number(e.target.value)))))}
            className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#636366]">Sync Adapter Mode</label>
          <select
            value={adapterMode}
            onChange={(e) => setAdapterMode(e.target.value as 'http' | 'simulated')}
            className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs font-semibold text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
          >
            <option value="http">Production HTTP (/api/v1)</option>
            <option value="simulated">Simulated Local Adapter</option>
          </select>
        </div>
      </fieldset>
      {adapterMode === 'simulated' && <p className="text-xs text-amber-800">Simulation is for this session only. Reloading restores production sync.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {saveError ? <div role="alert" className="text-xs text-red-700">{saveError}</div>
          : <div role="status" className="text-xs font-medium text-[#137333]">{savedMsg}</div>}
        <button
          type="button" disabled={saving || !device} onClick={handleSaveDevice}
          className="rounded-full bg-[#0066CC] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0052A3]"
        >
          {saving ? 'Saving…' : 'Save Device & Sync Settings'}
        </button>
      </div>
    </div>
  );
}
