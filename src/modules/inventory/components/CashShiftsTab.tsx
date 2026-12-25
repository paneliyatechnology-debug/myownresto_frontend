import { singleSubmit } from '../../../utils/singleSubmit';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  LockOpen as Unlock,
  Wallet,
  X,
} from '@phosphor-icons/react';
import React, { useMemo, useState } from 'react';
import { formatRupees, getSessionUser } from '../../../api/client';
import { FieldLabel } from '../../../components/FormField';
import {
  closeCashShift,
  openCashShift,
  recordShiftCashMovement,
  type UnifiedCashShift,
} from '../services/shiftService';

interface Props {
  outletId: string;
  shifts: UnifiedCashShift[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
}

export function CashShiftsTab({
  outletId,
  shifts,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const [openModal, setOpenModal] = useState(false);
  const [openingRupees, setOpeningRupees] = useState('2000');

  const [moveModal, setMoveModal] = useState<{
    shift: UnifiedCashShift;
    type: 'cash_in' | 'cash_out';
  } | null>(null);
  const [moveRupees, setMoveRupees] = useState('');
  const [moveReason, setMoveReason] = useState('');

  const [closeTarget, setCloseTarget] = useState<UnifiedCashShift | null>(null);
  const [actualRupees, setActualRupees] = useState('');
  const [varianceReason, setVarianceReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeShift = useMemo(
    () => shifts.find((s) => s.status === 'open') || null,
    [shifts],
  );

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const openingPaise = Math.max(0, Math.round(Number(openingRupees || 0) * 100));
      await openCashShift({
        outletId,
        openingPaise,
        cashierName: getSessionUser()?.name || 'Cashier',
      });
      setOpenModal(false);
      onNotice(`Opened cash drawer shift with ${formatRupees(openingPaise)}`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to open shift');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCashMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveModal) return;
    setSubmitting(true);
    try {
      const amountPaise = Math.round(Number(moveRupees || 0) * 100);
      await recordShiftCashMovement({
        shiftId: moveModal.shift.id,
        source: moveModal.shift.source,
        type: moveModal.type,
        amountPaise,
        reason: moveReason,
      });
      setMoveModal(null);
      setMoveRupees('');
      setMoveReason('');
      onNotice(
        moveModal.type === 'cash_in'
          ? `Added ${formatRupees(amountPaise)} to drawer`
          : `Recorded ${formatRupees(amountPaise)} cash out`,
      );
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to record cash movement');
    } finally {
      setSubmitting(false);
    }
  };

  const closeVariancePaise = useMemo(() => {
    if (!closeTarget) return 0;
    const actualPaise = Math.round(Number(actualRupees || 0) * 100);
    return actualPaise - closeTarget.expectedPaise;
  }, [closeTarget, actualRupees]);

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeTarget) return;
    setSubmitting(true);
    try {
      const actualPaise = Math.max(0, Math.round(Number(actualRupees || 0) * 100));
      if (actualPaise - closeTarget.expectedPaise !== 0 && !varianceReason.trim() && closeTarget.source === 'local') {
        throw new Error('Please enter a reason for the cash variance');
      }
      await closeCashShift({
        shiftId: closeTarget.id,
        source: closeTarget.source,
        actualPaise,
        varianceReason: varianceReason.trim() || undefined,
      });
      setCloseTarget(null);
      setActualRupees('');
      setVarianceReason('');
      onNotice('Cash shift closed and reconciled');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to close shift');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Active Shift Banner / Action Card */}
      <section className="app-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                activeShift ? 'bg-[#EEF4FF] text-[#1D63ED]' : 'bg-[#F3F4F6] text-[#4B5563]'
              }`}
            >
              {activeShift ? <Unlock className="h-5 w-5" /> : <Wallet className="h-5 w-5" />}
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#111827]">
                {activeShift ? 'Active Cash Drawer Shift' : 'Cash Drawer Register'}
              </h3>
              <p className="text-xs text-[#6B7280]">
                {activeShift
                  ? `Opened ${new Date(activeShift.openedAt).toLocaleString()} · Cashier: ${activeShift.cashierLabel}`
                  : 'No shift is currently open for this outlet. Open a shift with your starting float.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeShift ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMoveRupees('');
                    setMoveReason('');
                    setMoveModal({ shift: activeShift, type: 'cash_in' });
                  }}
                  className="app-secondary text-xs"
                >
                  <ArrowDownLeft className="h-3.5 w-3.5 text-[#1D63ED]" /> Cash In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoveRupees('');
                    setMoveReason('');
                    setMoveModal({ shift: activeShift, type: 'cash_out' });
                  }}
                  className="app-secondary text-xs"
                >
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#111827]" /> Cash Out
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCloseTarget(activeShift);
                    setActualRupees((activeShift.expectedPaise / 100).toFixed(2));
                    setVarianceReason('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1F2937]"
                >
                  <Lock className="h-3.5 w-3.5" /> Close Shift
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setOpeningRupees('2000');
                  setOpenModal(true);
                }}
                className="app-primary text-xs"
              >
                <Unlock className="h-3.5 w-3.5" /> Open Cash Shift
              </button>
            )}
          </div>
        </div>

        {activeShift && (
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#E5E7EB] pt-4 poswide:grid-cols-5">
            <div className="rounded-xl bg-[#F8F9FA] p-3">
              <div className="text-[11px] text-[#6B7280]">Opening Float</div>
              <div className="num mt-0.5 text-sm font-bold text-[#111827]">
                {formatRupees(activeShift.openingPaise)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F8F9FA] p-3">
              <div className="text-[11px] text-[#6B7280]">Cash Sales</div>
              <div className="num mt-0.5 text-sm font-bold text-[#1D63ED]">
                +{formatRupees(activeShift.cashSalesPaise)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F8F9FA] p-3">
              <div className="text-[11px] text-[#6B7280]">Cash In</div>
              <div className="num mt-0.5 text-sm font-bold text-[#1D63ED]">
                +{formatRupees(activeShift.cashInPaise)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F8F9FA] p-3">
              <div className="text-[11px] text-[#6B7280]">Cash Out / Drop</div>
              <div className="num mt-0.5 text-sm font-bold text-[#111827]">
                -{formatRupees(activeShift.cashOutPaise)}
              </div>
            </div>
            <div className="col-span-2 rounded-xl border border-[#C7D9FD] bg-[#EEF4FF]/60 p-3 poswide:col-span-1">
              <div className="text-[11px] font-medium text-[#1D63ED]">Expected Drawer</div>
              <div className="num mt-0.5 text-sm font-extrabold text-[#111827]">
                {formatRupees(activeShift.expectedPaise)}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Shift History */}
      <section className="app-card overflow-hidden">
        <div className="border-b border-[#E5E7EB] px-4 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
            Shift History ({shifts.length})
          </h3>
        </div>
        {shifts.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#6B7280]">
            No cash shifts recorded yet. Click <strong>Open Cash Shift</strong> above to start tracking register cash.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2.5">Opened</th>
                  <th className="px-3 py-2.5">Cashier</th>
                  <th className="px-3 py-2.5 text-right">Opening</th>
                  <th className="px-3 py-2.5 text-right">In / Sales</th>
                  <th className="px-3 py-2.5 text-right">Out</th>
                  <th className="px-3 py-2.5 text-right">Expected</th>
                  <th className="px-3 py-2.5 text-right">Actual</th>
                  <th className="px-3 py-2.5 text-right">Variance</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {shifts.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F8F9FA]">
                    <td className="whitespace-nowrap px-4 py-2.5 text-[#4B5563]">
                      <div>{new Date(s.openedAt).toLocaleString()}</div>
                      {s.closedAt && (
                        <div className="text-[10px] text-[#6B7280]">
                          Closed {new Date(s.closedAt).toLocaleTimeString()}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[#111827]">{s.cashierLabel}</td>
                    <td className="num px-3 py-2.5 text-right">{formatRupees(s.openingPaise)}</td>
                    <td className="num px-3 py-2.5 text-right text-[#1D63ED]">
                      +{formatRupees(s.cashSalesPaise + s.cashInPaise)}
                    </td>
                    <td className="num px-3 py-2.5 text-right text-[#6B7280]">
                      -{formatRupees(s.cashOutPaise)}
                    </td>
                    <td className="num px-3 py-2.5 text-right font-semibold text-[#111827]">
                      {formatRupees(s.expectedPaise)}
                    </td>
                    <td className="num px-3 py-2.5 text-right">
                      {s.actualPaise !== null ? formatRupees(s.actualPaise) : '—'}
                    </td>
                    <td className="num px-3 py-2.5 text-right font-semibold">
                      {s.variancePaise !== null ? (
                        <span className={s.variancePaise === 0 ? 'text-[#1D63ED]' : 'text-[#111827]'}>
                          {s.variancePaise > 0 ? '+' : ''}
                          {formatRupees(s.variancePaise)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                          s.status === 'open'
                            ? 'bg-[#EEF4FF] text-[#1D63ED]'
                            : 'bg-[#F3F4F6] text-[#4B5563]'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal: Open Shift */}
      {openModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={singleSubmit(handleOpenShift)}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#111827]">Open Cash Drawer Shift</h3>
                <p className="text-xs text-[#6B7280]">Enter the starting cash float in your register.</p>
              </div>
              <button
                type="button"
                onClick={() => setOpenModal(false)}
                className="rounded-lg bg-[#F3F4F6] p-1.5 text-[#4B5563]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <FieldLabel label="Opening Float (₹)" required>
              <input
                type="number"
                step="0.01"
                min="0"
                value={openingRupees}
                onChange={(e) => setOpeningRupees(e.target.value)}
                required
                className="app-control w-full"
              />
            </FieldLabel>

            <div className="flex flex-wrap gap-1.5">
              {['0', '1000', '2000', '5000'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setOpeningRupees(preset)}
                  className="rounded-full border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-1 text-xs font-medium text-[#111827] hover:bg-[#EEF4FF]"
                >
                  ₹{Number(preset).toLocaleString()}
                </button>
              ))}
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-4">
              <button type="button" onClick={() => setOpenModal(false)} className="app-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="app-primary text-xs">
                {submitting ? 'Opening...' : 'Open Shift'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Cash In / Cash Out */}
      {moveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={singleSubmit(handleCashMove)}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#111827]">
                  {moveModal.type === 'cash_in' ? 'Cash In (Add Float)' : 'Cash Out (Petty Cash / Drop)'}
                </h3>
                <p className="text-xs text-[#6B7280]">
                  Current expected drawer: {formatRupees(moveModal.shift.expectedPaise)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoveModal(null)}
                className="rounded-lg bg-[#F3F4F6] p-1.5 text-[#4B5563]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <FieldLabel label="Amount (₹)" required>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={moveRupees}
                onChange={(e) => setMoveRupees(e.target.value)}
                placeholder="e.g. 500"
                required
                className="app-control w-full"
              />
            </FieldLabel>

            <FieldLabel label="Reason / Note" hint="Optional">
              <input
                value={moveReason}
                onChange={(e) => setMoveReason(e.target.value)}
                placeholder={moveModal.type === 'cash_in' ? 'e.g. Added small change' : 'e.g. Ice / milk petty cash'}
                className="app-control w-full"
              />
            </FieldLabel>

            <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-4">
              <button type="button" onClick={() => setMoveModal(null)} className="app-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="app-primary text-xs">
                {submitting ? 'Saving...' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Close Shift */}
      {closeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={singleSubmit(handleCloseShift)}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#111827]">Close &amp; Reconcile Cash Shift</h3>
                <p className="text-xs text-[#6B7280]">
                  Count the physical cash in your drawer to reconcile variance.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCloseTarget(null)}
                className="rounded-lg bg-[#F3F4F6] p-1.5 text-[#4B5563]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3 text-xs">
              <div>
                <span className="text-[#6B7280]">Expected Cash</span>
                <div className="num mt-0.5 text-sm font-bold text-[#111827]">
                  {formatRupees(closeTarget.expectedPaise)}
                </div>
              </div>
              <div className="text-right">
                <span className="text-[#6B7280]">Calculated Variance</span>
                <div
                  className={`num mt-0.5 text-sm font-bold ${
                    closeVariancePaise === 0 ? 'text-[#1D63ED]' : 'text-[#111827]'
                  }`}
                >
                  {closeVariancePaise > 0 ? '+' : ''}
                  {formatRupees(closeVariancePaise)}
                </div>
              </div>
            </div>

            <FieldLabel label="Actual Cash Counted (₹)" required>
              <input
                type="number"
                step="0.01"
                min="0"
                value={actualRupees}
                onChange={(e) => setActualRupees(e.target.value)}
                required
                className="app-control w-full"
              />
            </FieldLabel>

            {closeVariancePaise !== 0 && (
              <FieldLabel label="Variance Explanation" required={closeTarget.source === 'local'}>
                <input
                  value={varianceReason}
                  onChange={(e) => setVarianceReason(e.target.value)}
                  placeholder="Explain cash shortage or excess..."
                  required={closeTarget.source === 'local'}
                  className="app-control w-full"
                />
              </FieldLabel>
            )}

            <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-4">
              <button type="button" onClick={() => setCloseTarget(null)} className="app-secondary text-xs">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F2937] disabled:opacity-45"
              >
                <Lock className="h-3.5 w-3.5" />
                {submitting ? 'Closing...' : 'Close & Reconcile Shift'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
