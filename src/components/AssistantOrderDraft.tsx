import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  CheckCircle,
  CookingPot,
  Minus,
  Plus,
  Receipt,
  Storefront,
  Trash,
} from '@phosphor-icons/react';
import { activeOutletId, apiFetch, formatRupees } from '../api/client';
import { navigateTo } from '../routes/appRouter';

export type OrderDraftLine = {
  itemId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  gstRate: number;
  gstMode: 'inclusive' | 'exclusive';
};

export type OrderDraft = {
  outletId: string;
  items: OrderDraftLine[];
  estimatedTotalPaise: number;
  suggestedTableId?: string;
  suggestedTableCode?: string;
};

export type ConfirmedOrderResult = {
  order: {
    id: string;
    orderNumber: string;
    status: string;
    totalPaise: number;
    tableId: string | null;
  };
  table: {
    id: string;
    code: string;
    name: string;
  };
  kots: Array<{
    id: string;
    kotNumber: string;
    kitchenStation: string;
    status: string;
  }>;
  mode: 'created' | 'appended';
  deduplicated?: boolean;
  unprintedStations?: string[];
  answer: string;
};

type LiveTable = {
  id: string;
  code: string;
  name?: string;
  areaId?: string;
  areaName?: string;
  capacity?: number;
  status: string;
  activeOrderId?: string | null;
  mergedIntoTableId?: string | null;
  activeOrder?: {
    id: string;
    orderNumber?: string;
    status?: string;
    totalPaise?: number;
  } | null;
};

type LiveTablesResponse = {
  areas?: Array<{ id: string; name: string }>;
  tables?: LiveTable[];
};

function makeClientOrderId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ai-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function lineEstimate(line: OrderDraftLine) {
  const base = line.quantity * line.unitPricePaise;
  const inclusive = line.gstMode === 'inclusive';
  const tax = Math.round((base * line.gstRate) / (inclusive ? 100 + line.gstRate : 100));
  return { base, tax, total: base + (inclusive ? 0 : tax), inclusive };
}

export function formatDraftText(lines: OrderDraftLine[]) {
  let total = 0;
  const out = lines.map((line) => {
    const est = lineEstimate(line);
    total += est.total;
    return `${line.name} × ${line.quantity} @ ${formatRupees(line.unitPricePaise)} · GST ${formatRupees(est.tax)}${est.inclusive ? ' included' : ' extra'}`;
  });
  return [
    'ORDER DRAFT',
    ...out,
    `Estimate ${formatRupees(total)} before extras and rounding.`,
  ].join('\n');
}

function tableState(t: LiveTable) {
  const activeOrderId = t.activeOrderId ?? t.activeOrder?.id ?? null;
  const running = !!activeOrderId;
  const status = t.activeOrder?.status === 'billed' ? 'billed' : t.status;
  const merged = !!t.mergedIntoTableId;
  const free = status === 'free' && !running;
  const seated = status === 'seated' && !running;
  const selectable = !merged && (free || seated || (running && status !== 'billed'));
  const label = merged
    ? 'Merged'
    : status === 'billed'
      ? 'Billed'
      : status === 'reserved'
        ? 'Reserved'
        : running
          ? 'Running · add items'
          : seated
            ? 'Checked in'
            : free
              ? 'Available'
              : status;
  return { activeOrderId, running, selectable, label };
}

export function AssistantOrderDraft({
  draft,
  conversationId,
  messageId,
  busyExternal,
  canOpenPos,
  canOpenKds,
  canOpenOrders,
  onConfirmed,
  onCancel,
  onCopy,
}: {
  draft: OrderDraft;
  conversationId?: string;
  messageId?: string;
  busyExternal: boolean;
  canOpenPos?: boolean;
  canOpenKds?: boolean;
  canOpenOrders?: boolean;
  onConfirmed: (result: ConfirmedOrderResult) => void;
  onCancel: () => void;
  onCopy: (text: string) => void;
}) {
  const [lines, setLines] = useState<OrderDraftLine[]>(() => draft.items.map((l) => ({ ...l })));
  const [tables, setTables] = useState<LiveTable[]>([]);
  const [loadingTables, setLoadingTables] = useState(false);
  const [tableError, setTableError] = useState('');
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const clientOrderId = useRef<string>(makeClientOrderId());
  const lock = useRef(false);

  const loadTables = useCallback(async () => {
    if (activeOutletId() !== draft.outletId) {
      setTableError('Outlet changed. Reopen AI in this outlet to select a table.');
      return;
    }
    setLoadingTables(true);
    setTableError('');
    try {
      const data = await apiFetch<LiveTablesResponse | LiveTable[]>('/api/v1/tables/live?view=pos');
      if (activeOutletId() !== draft.outletId) return;
      const areas = new Map<string, string>();
      if (!Array.isArray(data) && Array.isArray(data.areas)) {
        for (const area of data.areas) areas.set(area.id, area.name);
      }
      const list = (Array.isArray(data) ? data : data.tables ?? []).map((t) => ({
        ...t,
        areaName: t.areaName ?? (t.areaId ? areas.get(t.areaId) : undefined),
      }));
      setTables(list);
      setSelectedTableId((current) => {
        if (current) {
          const match = list.find((t) => t.id === current);
          return match && tableState(match).selectable ? current : '';
        }
        if (draft.suggestedTableId) {
          const pre = list.find((t) => t.id === draft.suggestedTableId);
          if (pre && tableState(pre).selectable) return pre.id;
        }
        return '';
      });
    } catch (e) {
      if (activeOutletId() === draft.outletId) {
        setTableError(e instanceof Error ? e.message : 'Unable to load tables.');
      }
    } finally {
      setLoadingTables(false);
    }
  }, [draft.outletId, draft.suggestedTableId]);

  useEffect(() => {
    void loadTables();
  }, [loadTables]);

  const estimateTotal = useMemo(
    () => lines.reduce((sum, line) => sum + lineEstimate(line).total, 0),
    [lines],
  );

  const selectedTable = tables.find((t) => t.id === selectedTableId) ?? null;
  const selectedMeta = selectedTable ? tableState(selectedTable) : null;
  const outletMismatch = activeOutletId() !== draft.outletId;

  function updateQty(itemId: string, delta: number) {
    if (submitting || lock.current) return;
    setSubmitError('');
    setLines((prev) =>
      prev.map((line) =>
        line.itemId === itemId
          ? { ...line, quantity: Math.max(1, Math.min(99, line.quantity + delta)) }
          : line,
      ),
    );
  }

  function removeLine(itemId: string) {
    if (submitting || lock.current || lines.length <= 1) return;
    setSubmitError('');
    setLines((prev) => prev.filter((line) => line.itemId !== itemId));
  }

  async function confirmOrder() {
    if (lock.current || busyExternal || !lines.length || !selectedTable || !selectedMeta?.selectable) return;
    if (activeOutletId() !== draft.outletId) {
      setSubmitError('Outlet changed. Reopen AI in the correct outlet before confirming.');
      return;
    }
    lock.current = true;
    setSubmitting(true);
    setSubmitError('');
    try {
      const result = await apiFetch<ConfirmedOrderResult>('/api/v1/ai/orders/confirm', {
        method: 'POST',
        body: JSON.stringify({
          clientOrderId: clientOrderId.current,
          outletId: draft.outletId,
          tableId: selectedTable.id,
          expectedOrderId: selectedMeta.activeOrderId,
          items: lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })),
          ...(conversationId ? { conversationId } : {}),
          ...(messageId ? { messageId } : {}),
        }),
      });
      if (activeOutletId() === draft.outletId) {
        onConfirmed(result);
      }
    } catch (e) {
      if (activeOutletId() === draft.outletId) {
        setSubmitError(e instanceof Error ? e.message : 'Could not create order. Please retry.');
      }
    } finally {
      lock.current = false;
      setSubmitting(false);
    }
  }

  const disabled = submitting || busyExternal || outletMismatch;

  return (
    <div className="rounded-2xl border border-[#c8dacd] bg-[#f7faf8] p-4 text-[#153d34] shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#103c33] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#ffda89]">
          Order draft
        </span>
        <span className="text-xs text-slate-600">
          {lines.reduce((n, l) => n + l.quantity, 0)} item(s) · Review &amp; pick table
        </span>
      </div>

      <div className="divide-y divide-[#e2ebe4] rounded-xl border border-[#dce5de] bg-white">
        {lines.map((line) => {
          const est = lineEstimate(line);
          return (
            <div key={line.itemId} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{line.name}</p>
                <p className="text-xs text-slate-500">
                  {formatRupees(line.unitPricePaise)} · GST {line.gstRate}% ({est.inclusive ? 'incl.' : 'excl.'})
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-full border border-[#dce5de] bg-[#f3f7f4] p-0.5">
                <button
                  type="button"
                  aria-label={`Decrease ${line.name}`}
                  disabled={disabled || line.quantity <= 1}
                  onClick={() => updateQty(line.itemId, -1)}
                  className="rounded-full p-1 hover:bg-white disabled:opacity-40"
                >
                  <Minus size={14} />
                </button>
                <span className="min-w-[1.75rem] text-center text-sm font-semibold tabular-nums">
                  {line.quantity}
                </span>
                <button
                  type="button"
                  aria-label={`Increase ${line.name}`}
                  disabled={disabled || line.quantity >= 99}
                  onClick={() => updateQty(line.itemId, 1)}
                  className="rounded-full p-1 hover:bg-white disabled:opacity-40"
                >
                  <Plus size={14} />
                </button>
              </div>
              <span className="min-w-[4.5rem] text-right text-sm font-semibold tabular-nums">
                {formatRupees(est.total)}
              </span>
              {lines.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove ${line.name}`}
                  disabled={disabled}
                  onClick={() => removeLine(line.itemId)}
                  className="rounded-full p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                >
                  <Trash size={15} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-baseline justify-between px-1 text-sm">
        <span className="text-slate-600">Estimate (before extras &amp; rounding)</span>
        <strong className="text-base tabular-nums">{formatRupees(estimateTotal)}</strong>
      </div>

      <div className="mt-4 border-t border-[#dce5de] pt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Select table
          </span>
          <button
            type="button"
            disabled={loadingTables || submitting || outletMismatch}
            onClick={() => void loadTables()}
            className="inline-flex items-center gap-1 rounded-full border border-[#cddbd4] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#eef4f0] disabled:opacity-50"
          >
            <ArrowsClockwise size={13} className={loadingTables ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {outletMismatch && (
          <p role="alert" className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Outlet changed. Switch back to the original outlet or create a new draft.
          </p>
        )}

        {tableError && (
          <p role="alert" className="mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {tableError}
          </p>
        )}

        {loadingTables && !tables.length ? (
          <p className="py-3 text-xs text-slate-500">Loading tables…</p>
        ) : !tables.length ? (
          <p className="py-2 text-xs text-slate-500">
            No tables found for this outlet. Add tables in Tables &amp; Floor first.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {tables.map((t) => {
              const info = tableState(t);
              const isSelected = t.id === selectedTableId;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={disabled || !info.selectable}
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSubmitError('');
                    setSelectedTableId(t.id);
                  }}
                  className={[
                    'rounded-xl border px-2.5 py-2 text-left transition',
                    isSelected
                      ? 'border-[#103c33] bg-[#103c33] text-white shadow-sm'
                      : info.selectable
                        ? 'border-[#cfe0d5] bg-white hover:border-[#103c33] hover:bg-[#edf5f0]'
                        : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-sm font-bold">{t.code || t.name}</span>
                    {t.capacity ? (
                      <span className={`text-[11px] ${isSelected ? 'text-[#ffda89]' : 'text-slate-500'}`}>
                        {t.capacity}s
                      </span>
                    ) : null}
                  </div>
                  <div className={`mt-0.5 truncate text-[11px] ${isSelected ? 'text-[#e9f3ec]' : info.running && info.selectable ? 'text-amber-700' : 'text-slate-500'}`}>
                    {info.label}
                  </div>
                  {info.running && typeof t.activeOrder?.totalPaise === 'number' && (
                    <div className={`text-[11px] font-medium tabular-nums ${isSelected ? 'text-white' : 'text-slate-600'}`}>
                      {formatRupees(t.activeOrder.totalPaise)}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {selectedTable && selectedMeta && (
          <p className="mt-2.5 rounded-xl bg-[#e9f3ec] px-3 py-2 text-xs font-medium text-[#153d34]">
            Table <strong>{selectedTable.code || selectedTable.name}</strong> ·{' '}
            {selectedMeta.running
              ? `Will add these items to running order${selectedTable.activeOrder?.orderNumber ? ` ${selectedTable.activeOrder.orderNumber}` : ''} and send KOT to kitchen.`
              : 'Will create a new POS dine-in order and send KOT to kitchen.'}
          </p>
        )}

        {submitError && (
          <p role="alert" className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {submitError}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled || !selectedTable || !selectedMeta?.selectable || !lines.length}
            onClick={() => void confirmOrder()}
            className="app-primary disabled:opacity-50"
          >
            {submitting
              ? 'Creating order & sending KOT…'
              : selectedMeta?.running
                ? 'Add to table & Send KOT'
                : 'Confirm & Send KOT'}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="app-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => onCopy(formatDraftText(lines))}
            className="ml-auto text-xs text-slate-500 underline-offset-2 hover:underline"
          >
            Copy text
          </button>
        </div>

        {(canOpenPos || canOpenKds || canOpenOrders) && (
          <p className="mt-2 text-[11px] text-slate-500">
            Order creates directly in POS and pushes KOT live to Kitchen Display.
          </p>
        )}
      </div>
    </div>
  );
}

export function AssistantConfirmedOrder({
  result,
  canOpenPos,
  canOpenKds,
  canOpenOrders,
}: {
  result: ConfirmedOrderResult;
  canOpenPos?: boolean;
  canOpenKds?: boolean;
  canOpenOrders?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-[#153d34]">
      <div className="flex items-start gap-2.5">
        <CheckCircle size={22} weight="fill" className="mt-0.5 shrink-0 text-emerald-700" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {result.mode === 'appended'
              ? 'Added to running order & KOT sent'
              : 'Order created & KOT sent to kitchen'}
          </p>
          <p className="mt-1 text-sm">{result.answer}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-emerald-200 bg-white px-2.5 py-1 font-semibold">
              {result.order.orderNumber}
            </span>
            <span className="rounded-full border border-emerald-200 bg-white px-2.5 py-1 font-semibold">
              Table {result.table.code}
            </span>
            {result.kots.map((k) => (
              <span
                key={k.id}
                className="rounded-full border border-emerald-200 bg-white px-2.5 py-1 font-semibold"
              >
                {k.kotNumber} · {k.kitchenStation}
              </span>
            ))}
            <span className="rounded-full bg-[#103c33] px-2.5 py-1 font-semibold text-white tabular-nums">
              {formatRupees(result.order.totalPaise)}
            </span>
          </div>
          {result.unprintedStations?.length ? (
            <p className="mt-2 text-xs text-amber-800">
              Auto-print unavailable for: {result.unprintedStations.join(', ')}. Reprint from Kitchen Display if needed.
            </p>
          ) : null}
          {(canOpenPos || canOpenKds || canOpenOrders) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {canOpenPos && (
                <button
                  type="button"
                  onClick={() => navigateTo('/pos')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cddbd4] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#edf5f0]"
                >
                  <Storefront size={14} /> Open POS
                </button>
              )}
              {canOpenKds && (
                <button
                  type="button"
                  onClick={() => navigateTo('/kds')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cddbd4] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#edf5f0]"
                >
                  <CookingPot size={14} /> Open Kitchen
                </button>
              )}
              {canOpenOrders && (
                <button
                  type="button"
                  onClick={() => navigateTo('/orders')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cddbd4] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#edf5f0]"
                >
                  <Receipt size={14} /> View Orders
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
