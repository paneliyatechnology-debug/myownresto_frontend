import {
  Warning as AlertTriangle,
  CheckCircle as CheckCircle2,
  DownloadSimple as Download,
  ArrowsClockwise as RefreshCw,
  ArrowCounterClockwise as RotateCcw,
  UploadSimple as Upload,
  X,
} from '@phosphor-icons/react';
import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import { exportLocalBackup, importLocalBackup, validateBackupBundle } from '../services/offline/backupService';
import { getDeviceIdentity } from '../services/offline/deviceIdentity';
import { syncEngine } from '../services/offline/offlineRuntime';
import { getAllConflicts, resolveSyncConflict } from '../services/offline/syncConflictResolver';
import { getRecentSyncLogs } from '../services/offline/syncLogger';
import {
  dismissSyncOperation,
  getAllQueueOperations,
  resetFailedOperationsForRetry,
} from '../services/offline/syncQueueRepository';
import { localDb } from '../services/offline/localDatabase';
import { ConfirmDialog } from './ConfirmDialog';
import type {
  BackupBundle,
  DeviceInfo,
  NetworkConnectivityState,
  SyncConflict,
  SyncLogEntry,
  SyncQueueItem,
  SyncSummary,
} from '../services/offline/syncTypes';

interface SyncDrawerProps {
  open: boolean;
  onClose: () => void;
  networkState: NetworkConnectivityState;
  summary: SyncSummary;
}

export function SyncDrawer({ open, onClose, networkState, summary }: SyncDrawerProps) {
  const [tab, setTab] = useState<'queue' | 'conflicts' | 'logs'>('queue');
  const [queue, setQueue] = useState<SyncQueueItem[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    bundle: BackupBundle;
    summary: string;
  } | null>(null);
  const [confirmLocalReset, setConfirmLocalReset] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadDetails = async () => {
    const [q, c, l, d] = await Promise.all([
      getAllQueueOperations(),
      getAllConflicts(),
      getRecentSyncLogs(40),
      getDeviceIdentity(),
    ]);
    setQueue(q);
    setConflicts(c);
    setLogs(l);
    setDevice(d);
  };

  useEffect(() => {
    if (open) {
      void loadDetails();
    }
  }, [open, summary]);

  if (!open) return null;

  const handleSyncNow = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await syncEngine.syncNow({ forceRetryFailed: true, waitIfRunning: true });
      setNotice(
        res.skippedReason
          ? `Sync skipped: ${res.skippedReason}`
          : `Processed ${res.processed} · Synced ${res.synced} · Failed ${res.failed}`,
      );
      await loadDetails();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Sync could not finish. Check your connection and retry.');
    } finally {
      setBusy(false);
    }
  };

  const handleRetryOp = async (operationId: string) => {
    await resetFailedOperationsForRetry(operationId);
    await handleSyncNow();
  };

  const handleDismissOp = async (op: SyncQueueItem) => {
    setBusy(true);
    setNotice(null);
    try {
      await dismissSyncOperation(op.id);
      const localOrderId =
        op.entityType === 'order'
          ? op.entityId
          : typeof op.payload.localOrderId === 'string'
            ? op.payload.localOrderId
            : '';
      if (localOrderId) {
        const localOrd = await localDb.orders.get(localOrderId).catch(() => undefined);
        const serverId =
          localOrd?.serverOrderId ||
          (typeof op.payload.serverOrderId === 'string' ? op.payload.serverOrderId : undefined);
        if (localOrd && serverId) {
          const serverOrders = await apiFetch<
            Array<{
              id: string;
              status: string;
              totalPaise: number;
              paidPaise: number;
              roundOffPaise: number;
            }>
          >(`/api/v1/orders?orderId=${encodeURIComponent(serverId)}`).catch(() => []);
          const srv = serverOrders.find((s) => s.id === serverId);
          if (srv) {
            await localDb.orders.update(localOrd.id, {
              orderStatus: srv.status as typeof localOrd.orderStatus,
              totalPaise: srv.totalPaise,
              paidPaise: srv.paidPaise,
              roundOffPaise: srv.roundOffPaise,
              paymentStatus: srv.status === 'settled' ? 'Confirmed' : localOrd.paymentStatus,
              syncStatus: 'synced',
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
      await syncEngine.notifyListeners();
      await loadDetails();
      setNotice('Cleared failed sync item and aligned local order with server.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (
    conflictId: string,
    resolution: 'kept_local' | 'accepted_server',
  ) => {
    await resolveSyncConflict(conflictId, resolution);
    await syncEngine.notifyListeners();
    await loadDetails();
    setNotice(`Conflict resolved (${resolution === 'kept_local' ? 'Kept Local' : 'Accepted Server'})`);
  };

  const handleExport = async () => {
    const bundle = await exportLocalBackup();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `myownresto-pos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(`Exported backup (${bundle.orders.length} orders, ${bundle.payments.length} payments)`);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const val = validateBackupBundle(parsed);
      if (!val.valid || !val.summary) {
        setNotice(`Invalid backup: ${val.errors.join(', ')}`);
        return;
      }
      setPendingImport({
        bundle: parsed as BackupBundle,
        summary: `${val.summary.orders} orders, ${val.summary.heldOrders} held, ${val.summary.payments} payments, ${val.summary.kotTickets} KOTs`,
      });
    } catch {
      setNotice('Failed to parse backup JSON file');
    } finally {
      e.target.value = '';
    }
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    const res = await importLocalBackup(pendingImport.bundle);
    setPendingImport(null);
    await syncEngine.notifyListeners();
    await loadDetails();
    setNotice(
      `Imported ${res.importedOrders} orders, ${res.importedPayments} payments (${res.skippedDuplicates} duplicates skipped)`,
    );
  };

  const resetLocalTestData = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await localDb.isReady();
      // Dexie owns every offline-first record: orders, payments, KOTs, queue,
      // cache, conflicts and device state. Clearing each table keeps the schema
      // intact while returning this browser to a first-run test state.
      await Promise.all(localDb.tables.map((table) => table.clear()));
      localStorage.removeItem('rasoios_active_cart_v2');
      setConfirmLocalReset(false);
      await loadDetails();
      await syncEngine.notifyListeners();
      setNotice('Local test data cleared. You can now start a fresh POS test.');
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Could not clear local test data');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]">
      <div className="sync-sheet flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Offline &amp; Sync Center</h2>
            <p className="text-[11px] text-slate-500">
              Status: <span className="font-bold uppercase">{networkState.replace('_', ' ')}</span>
              {summary.isSimulated && ' · Simulated Adapter'}
            </p>
          </div>
          <button type="button" aria-label="Close sync center" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3 text-center">
          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
            <div className="text-[10px] font-semibold text-slate-400">Orders</div>
            <div className="num text-sm font-extrabold text-slate-900">{summary.pendingOrders}</div>
          </div>
          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
            <div className="text-[10px] font-semibold text-slate-400">Payments</div>
            <div className="num text-sm font-extrabold text-slate-900">{summary.pendingPayments}</div>
          </div>
          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
            <div className="text-[10px] font-semibold text-slate-400">KOTs</div>
            <div className="num text-sm font-extrabold text-slate-900">{summary.pendingKots}</div>
          </div>
          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
            <div className="text-[10px] font-semibold text-slate-400">Failed</div>
            <div className="num text-sm font-extrabold text-rose-600">{summary.failedOps}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-2.5 text-xs">
          <div className="text-[11px] text-slate-500">
            <div>Device: <span className="font-semibold text-slate-800">{device?.deviceCode || '—'}</span> ({device?.status || 'unconfigured'})</div>
            <div>Last Sync: {summary.lastSyncAt ? new Date(summary.lastSyncAt).toLocaleString() : 'Never'}</div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3 w-3" /> Backup
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3 w-3" /> Restore
            </button>
            <button
              type="button"
              onClick={() => setConfirmLocalReset(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
            >
              <RotateCcw className="h-3 w-3" /> Reset Local Data
            </button>
            <input ref={fileRef} type="file" accept="application/json" onChange={handleFileChange} className="hidden" />
            <button
              disabled={busy}
              onClick={handleSyncNow}
              className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> Sync Now
            </button>
          </div>
        </div>

        {notice && (
          <div className="mx-5 mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
            {notice}
          </div>
        )}

        {pendingImport && (
          <div className="mx-5 mt-3 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs">
            <div className="font-bold text-amber-900">Confirm Backup Import</div>
            <div className="text-amber-800">
              Ready to merge: {pendingImport.summary}. Existing records will not be overwritten.
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setPendingImport(null)} className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900">
                Cancel
              </button>
              <button onClick={confirmImport} className="rounded-lg bg-amber-700 px-2.5 py-1 font-bold text-white">
                Import Safely
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-2 border-b border-slate-200 px-5 pt-3 text-xs font-bold">
          <button
            onClick={() => setTab('queue')}
            className={`border-b-2 pb-2 ${tab === 'queue' ? 'border-orange-600 text-orange-600' : 'border-transparent text-slate-500'}`}
          >
            Queue ({queue.length})
          </button>
          <button
            onClick={() => setTab('conflicts')}
            className={`border-b-2 pb-2 ${tab === 'conflicts' ? 'border-orange-600 text-orange-600' : 'border-transparent text-slate-500'}`}
          >
            Conflicts ({conflicts.filter((c) => c.resolutionStatus === 'unresolved').length})
          </button>
          <button
            onClick={() => setTab('logs')}
            className={`border-b-2 pb-2 ${tab === 'logs' ? 'border-orange-600 text-orange-600' : 'border-transparent text-slate-500'}`}
          >
            Logs ({logs.length})
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-5 text-xs">
          {tab === 'queue' && (
            <>
              {queue.length === 0 && (
                <div className="py-10 text-center text-slate-400">Sync queue is empty</div>
              )}
              {queue.map((op) => (
                <div key={op.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase text-slate-800">
                      {op.entityType} · {op.action}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        op.status === 'synced'
                          ? 'bg-emerald-50 text-emerald-700'
                          : op.status === 'failed' || op.status === 'blocked'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {op.status}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] text-slate-400">
                    {op.idempotencyKey}
                  </div>
                  {op.error && (
                    <div className="mt-1.5 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                      {op.error} (attempts: {op.attempts})
                    </div>
                  )}
                  {(op.status === 'failed' || op.status === 'blocked') && (
                    <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDismissOp(op)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        Accept Server &amp; Clear
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRetryOp(op.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" /> Retry Now
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}

          {tab === 'conflicts' && (
            <>
              {conflicts.length === 0 && (
                <div className="flex flex-col items-center py-10 text-slate-400">
                  <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-500" />
                  No sync conflicts detected
                </div>
              )}
              {conflicts.map((c) => (
                <div key={c.id} className="space-y-2 rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-bold text-rose-800">
                      <AlertTriangle className="h-3.5 w-3.5" /> {c.conflictType}
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                      {c.resolutionStatus}
                    </span>
                  </div>
                  <div className="text-slate-700">{c.message}</div>
                  {c.resolutionStatus === 'unresolved' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={() => handleResolveConflict(c.id, 'kept_local')}
                        className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        Keep Local &amp; Re-queue
                      </button>
                      <button
                        onClick={() => handleResolveConflict(c.id, 'accepted_server')}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700"
                      >
                        Accept Server
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}

          {tab === 'logs' && (
            <>
              {logs.length === 0 && (
                <div className="py-10 text-center text-slate-400">No sync events logged yet</div>
              )}
              {logs.map((l) => (
                <div key={l.id} className="rounded-lg border border-slate-100 px-3 py-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-800">{l.event}</span>
                    <span className="text-slate-400">{new Date(l.createdAt).toLocaleTimeString()}</span>
                  </div>
                  <div className="mt-0.5 text-slate-600">{l.message}</div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirmLocalReset}
        title="Reset local test data?"
        description="This browser's offline orders, payments, KOTs, menu cache, sync queue, conflicts and device sync state will be permanently cleared. Server database data will not be changed."
        confirmLabel="Clear local test data"
        danger
        onCancel={() => setConfirmLocalReset(false)}
        onConfirm={() => void resetLocalTestData()}
      />
    </div>
  );
}
