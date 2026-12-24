import {
  Warning as AlertTriangle,
  CheckCircle as CheckCircle2,
  CloudSlash as CloudOff,
  ArrowsClockwise as RefreshCw,
  HardDrives as ServerCrash,
  WifiHigh as Wifi,
} from '@phosphor-icons/react';
import type { NetworkConnectivityState, SyncSummary } from '../services/offline/syncTypes';

interface SyncStatusBadgeProps {
  networkState: NetworkConnectivityState;
  summary: SyncSummary;
  onClick: () => void;
}

export function SyncStatusBadge({ networkState, summary, onClick }: SyncStatusBadgeProps) {
  const pendingTotal = summary.queuedOps + summary.failedOps;

  let label = 'Synced';
  let style = 'bg-white text-[#111827] border-[#E5E7EB]';
  let dot = 'bg-[#1D63ED]';
  let Icon = CheckCircle2;

  if (networkState === 'syncing') {
    label = 'Syncing';
    style = 'bg-[#EEF4FF] text-[#1D63ED] border-[#C7D9FD]';
    dot = 'bg-[#1D63ED]';
    Icon = RefreshCw;
  } else if (networkState === 'offline') {
    label = 'Offline';
    style = 'bg-[#111827] text-white border-[#111827]';
    dot = 'bg-white';
    Icon = CloudOff;
  } else if (networkState === 'server_unavailable') {
    label = 'Server Offline';
    style = 'bg-[#F3F4F6] text-[#111827] border-[#D1D5DB]';
    dot = 'bg-[#4B5563]';
    Icon = ServerCrash;
  } else if (summary.unresolvedConflicts > 0 || summary.failedOps > 0) {
    label = summary.unresolvedConflicts > 0 ? 'Conflict' : 'Failed';
    style = 'bg-[#111827] text-white border-[#111827]';
    dot = 'bg-white';
    Icon = AlertTriangle;
  } else if (pendingTotal > 0) {
    label = 'Pending';
    style = 'bg-[#EEF4FF] text-[#1D63ED] border-[#C7D9FD]';
    dot = 'bg-[#1D63ED]';
    Icon = Wifi;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Sync status: ${label}`} title={`${label} · Open sync details`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium shadow-[0_1px_2px_rgba(27,23,43,0.03)] transition-all hover:opacity-90 ${style}`}
    >
      {networkState === 'syncing' ? (
        <Icon className="h-3 w-3 animate-spin" />
      ) : (
        <span className={`h-2 w-2 rounded-full ${dot}`} />
      )}
      <span className="hidden sm:inline">{label}</span>
      {pendingTotal > 0 && (
        <span className="rounded-full bg-white/90 text-black px-1.5 py-0 text-[10px] font-semibold">
          {pendingTotal}
        </span>
      )}
    </button>
  );
}
