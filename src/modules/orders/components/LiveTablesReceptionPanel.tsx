import {usePlanFeature} from '../../../PlanFeatures';
import {
  CheckCircle,
  ClockCounterClockwise,
  CurrencyInr,
  PencilSimple,
  Printer,
  Table,
  Trash,
  WarningCircle,
  XCircle,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatRupees, getSessionUser } from '../../../api/client';
import {
  approveCollaborativeOrderVoid,
  inspectCollaborativeOrder,
  fetchLiveTables,
  markCollaborativeOrderBilled,
  rejectCollaborativeOrderVoid,
  sendCollaborativeKot,
  type PaymentUpdate,
  type InspectedOrderSnapshot,
  type ServerOrderActivity,
} from '../../../services/realtime/collaborativeOrdersService';
import { connectOrdersSocket } from '../../../services/realtime/ordersSocket';
import type { AreaInfo, TableInfo } from '../../../types/pos';

interface LiveTablesReceptionPanelProps {
  onEditInPos: (orderId: string) => void;
  onCollectCashOrder: (orderId: string) => void;
  onPrintOrder: (orderId: string) => void;
  onStatusMessage?: (msg: string) => void;
  onErrorMessage?: (err: string) => void;
}

export function LiveTablesReceptionPanel({
  onEditInPos,
  onCollectCashOrder,
  onPrintOrder,
  onStatusMessage,
  onErrorMessage,
}: LiveTablesReceptionPanelProps) {
  const sessionUser = getSessionUser();
  const outletId =
    (typeof localStorage !== 'undefined' ? localStorage.getItem('rasoios_active_outlet_id') : null) ||
    sessionUser?.outletId ||
    'default-outlet';
  const permissions = sessionUser?.permissions || [];
  const canEdit=usePlanFeature('pos') && permissions.includes('create_order');
  const canSettle = permissions.includes('settle_bill');
  const canVoidBill = permissions.includes('void_bill');

  const [areas, setAreas] = useState<AreaInfo[]>([]);
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [activities, setActivities] = useState<ServerOrderActivity[]>([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'active' | 'all' | 'pending_cancel' | 'free'>('active');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [inspectedOrderId, setInspectedOrderId] = useState<string | null>(null);
  const [inspectedSnapshot, setInspectedSnapshot] = useState<InspectedOrderSnapshot | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const inspectedOrderIdRef = useRef<string | null>(null);
  useEffect(() => {
    inspectedOrderIdRef.current = inspectedOrderId;
  }, [inspectedOrderId]);

  const loadLive = async () => {
    try {
      const data = await fetchLiveTables(outletId);
      setAreas(data.areas || []);
      setTables(data.tables || []);
      setActivities(data.recentActivities || []);
    } catch {
      // ignore initial offline fetch error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLive();
  }, [outletId]);

  useEffect(() => {
    const disconnect = connectOrdersSocket({
      outletId,
      onConnectionChange: setConnected,
      onReconnect: () => {
        void loadLive();
        if (inspectedOrderIdRef.current) {
          void inspectCollaborativeOrder(inspectedOrderIdRef.current)
            .then(setInspectedSnapshot)
            .catch(() => undefined);
        }
      },
      onOrderSnapshot: (snap: InspectedOrderSnapshot | PaymentUpdate) => {
        if (snap?.table) {
          setTables((prev) =>
            prev.map((t) => (t.id === snap.table!.id ? { ...t, ...snap.table! } : t)),
          );
        } else {
          void loadLive();
        }
        if (snap?.activities?.length) {
          setActivities((prev) => {
            const seen = new Set(prev.map((a) => a.id));
            const fresh = snap.activities.filter((a) => !seen.has(a.id));
            return fresh.length > 0 ? [...fresh, ...prev].slice(0, 40) : prev;
          });
        }
        if (snap?.order?.id && snap.order.id === inspectedOrderIdRef.current) {
          if (snap.order.status === 'settled' || snap.order.status === 'void') {
            setInspectedOrderId(null);
            setInspectedSnapshot(null);
          } else if (snap.paymentOnly) {
            setInspectedSnapshot(prev => prev?.order.id === snap.order.id ? { ...prev, order: snap.order } : prev);
          } else {
            setInspectedSnapshot(snap);
          }
        }
      },
      onTableUpdated: (payload: { table?: TableInfo }) => {
        if (payload?.table?.id) {
          setTables((prev) =>
            prev.map((t) => (t.id === payload.table!.id ? { ...t, ...payload.table! } : t)),
          );
        } else {
          void loadLive();
        }
      },
      onKotUpdated: (event?: { orderId?: string }) => {
        void loadLive();
        if (inspectedOrderIdRef.current && (!event?.orderId || event.orderId === inspectedOrderIdRef.current)) {
          void inspectCollaborativeOrder(inspectedOrderIdRef.current)
            .then(setInspectedSnapshot)
            .catch(() => undefined);
        }
      },
    });
    return disconnect;
  }, [outletId]);

  const openInspector = async (orderId: string) => {
    setInspectedOrderId(orderId);
    try {
      const snap = await inspectCollaborativeOrder(orderId);
      setInspectedSnapshot(snap);
    } catch (e) {
      onErrorMessage?.(e instanceof Error ? e.message : 'Could not load table order details');
    }
  };

  const activeTablesCount = useMemo(
    () => tables.filter((t) => Boolean(t.activeOrder)).length,
    [tables],
  );
  const pendingCancelsCount = useMemo(
    () => tables.filter((t) => t.activeOrder?.cancellationStatus === 'pending_approval').length,
    [tables],
  );

  const visibleTables = useMemo(() => {
    return tables.filter((t) => {
      if (areaFilter !== 'all' && t.areaId !== areaFilter) return false;
      if (filter === 'active') return Boolean(t.activeOrder) || t.status !== 'free';
      if (filter === 'free') return !t.activeOrder && t.status === 'free';
      if (filter === 'pending_cancel') {
        return t.activeOrder?.cancellationStatus === 'pending_approval';
      }
      return true;
    });
  }, [tables, filter, areaFilter]);

  const handleApproveVoid = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      await approveCollaborativeOrderVoid(orderId);
      onStatusMessage?.('Cancellation approved — order voided and table freed');
      setInspectedOrderId(null);
      setInspectedSnapshot(null);
      await loadLive();
    } catch (e) {
      onErrorMessage?.(e instanceof Error ? e.message : 'Failed to approve cancellation');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRejectVoid = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      await rejectCollaborativeOrderVoid(orderId, 'Rejected by Manager at reception');
      onStatusMessage?.('Cancellation request rejected');
      await loadLive();
      if (inspectedOrderId === orderId) {
        await openInspector(orderId);
      }
    } catch (e) {
      onErrorMessage?.(e instanceof Error ? e.message : 'Failed to reject cancellation');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSendKot = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      await sendCollaborativeKot(orderId);
      onStatusMessage?.('Incremental KOT sent to kitchen');
      await loadLive();
      if (inspectedOrderId === orderId) {
        await openInspector(orderId);
      }
    } catch (e) {
      onErrorMessage?.(e instanceof Error ? e.message : 'Unable to send KOT');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMarkBilled = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      await markCollaborativeOrderBilled(orderId);
      onStatusMessage?.('Order marked billed');
      await loadLive();
      if (inspectedOrderId === orderId) {
        await openInspector(orderId);
      }
    } catch (e) {
      onErrorMessage?.(e instanceof Error ? e.message : 'Unable to mark order billed');
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-3 border-b border-[#E5E7EB] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Table className="h-5 w-5 text-[#1D63ED]" />
            <h3 className="text-base font-bold text-[#111827]">
              Reception · Live Table Orders
            </h3>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D63ED]">
              <span
                className={`h-2 w-2 rounded-full ${connected ? 'bg-[#1D63ED]' : 'bg-[#6B7280]'}`}
              />
              {connected ? 'Live Sync' : 'Reconnecting'}
            </span>
            {pendingCancelsCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#111827] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <WarningCircle className="h-3.5 w-3.5" />
                {pendingCancelsCount} Cancel Approval{pendingCancelsCount > 1 ? 's' : ''}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            {activeTablesCount} occupied of {tables.length} tables · Single shared invoice per active table
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-[#F3F4F6] p-1 text-xs font-semibold">
            {[
              { id: 'active', label: `Active (${activeTablesCount})` },
              { id: 'pending_cancel', label: `Approvals (${pendingCancelsCount})` },
              { id: 'all', label: `All (${tables.length})` },
              { id: 'free', label: 'Free' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id as typeof filter)}
                className={`rounded-lg px-2.5 py-1 transition ${
                  filter === tab.id
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {areas.length > 0 && (
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="rounded-xl border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827]"
            >
              <option value="all">All Areas</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-[#6B7280]">
          Loading live restaurant tables...
        </div>
      ) : visibleTables.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#6B7280]">
          No tables match the current filter. Switch to <strong>All</strong> to view all floor tables.
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visibleTables.map((t) => {
            const ord = t.activeOrder;
            const busy = ord ? busyOrderId === ord.id : false;
            const areaName = areas.find((a) => a.id === t.areaId)?.name || 'Main';

            return (
              <div
                key={t.id}
                className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                  ord?.cancellationStatus === 'pending_approval'
                    ? 'border-[#111827] bg-[#F9FAFB]'
                    : ord
                    ? 'border-[#1D63ED]/40 bg-white'
                    : 'border-[#E5E7EB] bg-[#F9FAFB]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#111827]">
                          {t.code} · {t.name}
                        </span>
                        <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#4B5563]">
                          {areaName}
                        </span>
                      </div>
                      {ord ? (
                        <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#1D63ED]">
                          {ord.orderNumber} · v{ord.version} · {ord.guestCount} guests
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[11px] text-[#6B7280]">
                          {t.capacity} seats · {t.status === 'free' ? 'Available' : t.status === 'seated' ? 'Checked in' : t.status}
                        </div>
                      )}
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        ord
                          ? 'bg-[#EEF4FF] text-[#1D63ED]'
                          : 'bg-[#E5E7EB] text-[#4B5563]'
                      }`}
                    >
                      {ord ? ord.status.replace('_', ' ') : t.status}
                    </span>
                  </div>

                  {ord && (
                    <div className="mt-3 space-y-2 border-t border-[#E5E7EB] pt-2.5 text-xs">
                      <div className="flex items-baseline justify-between">
                        <span className="text-[#4B5563]">
                          <strong className="text-[#111827]">{ord.itemCount}</strong> items
                          {ord.unsentKotCount > 0 && (
                            <span className="ml-1.5 rounded bg-[#EEF4FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D63ED]">
                              +{ord.unsentKotCount} unsent
                            </span>
                          )}
                        </span>
                        <span className="num text-base font-bold text-[#111827]">
                          {formatRupees(ord.totalPaise)}
                        </span>
                      </div>

                      {ord.items && ord.items.length > 0 && (
                        <ul className="space-y-0.5 rounded-lg bg-[#F9FAFB] px-2.5 py-1.5 text-[11px] text-[#4B5563]">
                          {ord.items.slice(0, 3).map((it) => (
                            <li key={it.id} className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-[#111827]">
                                {it.quantity}× {it.itemName}
                              </span>
                              <span className="shrink-0 text-[10px] text-[#6B7280]">
                                {it.addedByName || 'Waiter'}
                              </span>
                            </li>
                          ))}
                          {(ord.lineCount ?? ord.items.length) > 3 && (
                            <li className="text-[10px] font-semibold text-[#1D63ED]">
                              +{(ord.lineCount ?? ord.items.length) - 3} more item(s)...
                            </li>
                          )}
                        </ul>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#6B7280]">
                        <span>
                          Waiter:{' '}
                          <strong className="font-medium text-[#111827]">
                            {ord.lastEditedByName || 'Staff'}
                          </strong>
                        </span>
                        <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 font-semibold uppercase text-[#111827]">
                          {ord.status.replace('_', ' ')}
                        </span>
                      </div>

                      {ord.cancellationStatus === 'pending_approval' && (
                        <div className="rounded-lg border border-[#111827]/20 bg-white p-2.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#111827]">
                            <WarningCircle className="h-3.5 w-3.5 text-[#1D63ED]" />
                            Cancel Requested by {ord.lastEditedByName || 'Waiter'}
                          </div>
                          {canVoidBill && (
                            <div className="mt-2 flex gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApproveVoid(ord.id)}
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-45"
                              >
                                <CheckCircle className="h-3.5 w-3.5" /> Approve Void
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRejectVoid(ord.id)}
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111827] disabled:opacity-45"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {ord && (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#E5E7EB] pt-3">
                    <button
                      type="button"
                      onClick={() => void openInspector(ord.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111827] hover:bg-[#F3F4F6]"
                    >
                      <ClockCounterClockwise className="h-3.5 w-3.5 text-[#1D63ED]" />
                      Items &amp; Log
                    </button>
                    {canEdit && <button
                      type="button"
                      onClick={() => onEditInPos(ord.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111827] hover:bg-[#F3F4F6]"
                    >
                      <PencilSimple className="h-3.5 w-3.5 text-[#1D63ED]" />
                      Edit
                    </button>}
                    {permissions.includes('create_order') && ord.unsentKotCount > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSendKot(ord.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#1D63ED]/40 bg-[#EEF4FF] px-2.5 py-1.5 text-[11px] font-semibold text-[#1D63ED] disabled:opacity-45"
                      >
                        Send KOT
                      </button>
                    )}
                    {canSettle && ord.status !== 'billed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleMarkBilled(ord.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111827] disabled:opacity-45"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Bill
                      </button>
                    )}
                    {canSettle && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCollectCashOrder(ord.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1D63ED] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#174EC2] disabled:opacity-45"
                      >
                        <CurrencyInr className="h-3.5 w-3.5" />
                        Settle
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Cross-table Recent Waiter & Kitchen Activity */}
      {activities.length > 0 && (
        <div className="mt-5 border-t border-[#E5E7EB] pt-4">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#111827]">
            <ClockCounterClockwise className="h-4 w-4 text-[#1D63ED]" />
            Recent Waiter &amp; Kitchen Activity
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
            {activities.slice(0, 6).map((act) => (
              <div
                key={act.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-[11px]"
              >
                <div className="min-w-0">
                  <span className="font-bold text-[#111827]">{act.actorName}</span>{' '}
                  <span className="text-[#4B5563]">{act.summary}</span>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-[#6B7280]">
                  {new Date(act.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Table Order Inspector Modal */}
      {inspectedOrderId && inspectedSnapshot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Inspect shared table order"
        >
          <div className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-[#111827]">
                  {inspectedSnapshot.table?.name || 'Table'} ·{' '}
                  {inspectedSnapshot.order.orderNumber}
                </h3>
                <p className="text-xs text-[#6B7280]">
                  Version v{inspectedSnapshot.order.version} · Status:{' '}
                  {inspectedSnapshot.order.status.replace('_', ' ')} · Total{' '}
                  <strong className="text-[#111827]">
                    {formatRupees(inspectedSnapshot.order.totalPaise)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInspectedOrderId(null);
                  setInspectedSnapshot(null);
                }}
                className="rounded-lg border border-[#D1D5DB] px-3 py-1.5 text-xs font-semibold text-[#111827]"
              >
                Close
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {inspectedSnapshot.order.cancellationStatus === 'pending_approval' && (
                <div className="rounded-xl border border-[#111827] bg-[#F3F4F6] p-3 text-xs">
                  <div className="font-bold text-[#111827]">
                    Cancellation Request by{' '}
                    {inspectedSnapshot.order.cancellationRequestedByName || 'Waiter'}
                  </div>
                  <p className="mt-1 text-[#4B5563]">
                    Reason: {inspectedSnapshot.order.cancellationReason || 'Not specified'}
                  </p>
                  {canVoidBill && (
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleApproveVoid(inspectedSnapshot.order.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <Trash className="h-3.5 w-3.5" /> Approve &amp; Void Order
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectVoid(inspectedSnapshot.order.id)}
                        className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827]"
                      >
                        Reject Request
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                  Shared Order Items ({inspectedSnapshot.items.filter((i) => !i.isVoided).length})
                </h4>
                <div className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB]">
                  {inspectedSnapshot.items
                    .filter((it) => !it.isVoided)
                    .map((it) => (
                      <div key={it.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs">
                        <div>
                          <div className="font-semibold text-[#111827]">
                            {it.quantity}x {it.itemName}
                            {it.variantName ? ` · ${it.variantName}` : ''}
                          </div>
                          {it.notes && (
                            <div className="mt-0.5 text-[11px] text-[#4B5563]">
                              Note: {it.notes}
                            </div>
                          )}
                          <div className="mt-1 flex flex-wrap gap-2 text-[10px] text-[#6B7280]">
                            <span>KOT {it.kotSentQty}/{it.quantity}</span>
                            {it.addedByName && <span>Added by {it.addedByName}</span>}
                            {it.updatedByName && it.updatedByName !== it.addedByName && (
                              <span>· Edited by {it.updatedByName}</span>
                            )}
                          </div>
                        </div>
                        <span className="num font-bold text-[#111827]">
                          {formatRupees(it.totalPaise)}
                        </span>
                      </div>
                    ))}
                </div>
              </div>

              {inspectedSnapshot.kots.length > 0 && (
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                    Kitchen KOT History ({inspectedSnapshot.kots.length})
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {inspectedSnapshot.kots.map((k) => (
                      <div key={k.id} className="rounded-xl border border-[#E5E7EB] p-3 text-xs">
                        <div className="flex items-center justify-between font-semibold text-[#111827]">
                          <span className="font-mono">{k.kotNumber}</span>
                          <span className="rounded bg-[#EEF4FF] px-2 py-0.5 text-[10px] uppercase text-[#1D63ED]">
                            {k.kitchenStation} · {k.status}
                          </span>
                        </div>
                        <ul className="mt-1.5 space-y-0.5 text-[11px] text-[#4B5563]">
                          {k.items.map((ki, idx) => (
                            <li key={idx}>
                              {ki.quantity}x {ki.itemName}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                  Waiter &amp; Manager Audit Trail
                </h4>
                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                  {inspectedSnapshot.activities.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start justify-between gap-2 rounded-lg bg-[#F9FAFB] px-3 py-2"
                    >
                      <div>
                        <span className="font-semibold text-[#111827]">{a.actorName}</span>{' '}
                        <span className="text-[#4B5563]">({a.actorRole})</span>{' '}
                        <span className="text-[#111827]">{a.summary}</span>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-[#6B7280]">
                        {new Date(a.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-[#E5E7EB] bg-[#F9FAFB] px-5 py-3">
              <button
                type="button"
                onClick={() => onPrintOrder(inspectedSnapshot.order.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-xs font-semibold text-[#111827]"
              >
                <Printer className="h-3.5 w-3.5" /> Print Invoice
              </button>
              {canEdit && <button
                type="button"
                onClick={() => onEditInPos(inspectedSnapshot.order.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-xs font-semibold text-[#111827]"
              >
                <PencilSimple className="h-3.5 w-3.5 text-[#1D63ED]" /> Open in POS
              </button>}
              {canSettle && (
                <button
                  type="button"
                  onClick={() => {
                    const id = inspectedSnapshot.order.id;
                    setInspectedOrderId(null);
                    setInspectedSnapshot(null);
                    onCollectCashOrder(id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white"
                >
                  <CurrencyInr className="h-3.5 w-3.5" /> Collect &amp; Settle Single Invoice
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
