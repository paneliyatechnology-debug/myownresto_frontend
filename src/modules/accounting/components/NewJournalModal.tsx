import { localDay } from '../../../utils/calendar';
import { DatePicker } from '../../../components/DatePicker';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { WarningCircle as AlertCircle, CheckCircle as CheckCircle2, Plus, Trash as Trash2, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useMemo, useRef, useState } from 'react';
import { formatRupees, getSessionUser } from '../../../api/client';
import { FieldLabel } from '../../../components/FormField';
import { postJournalEntry } from '../services/journalService';
import type { Account } from '../types/accounting';
import { AccButton, accControlClass } from './AccountingPrimitives';

interface DraftLine {
  id: string;
  accountId: string;
  debitRupees: string;
  creditRupees: string;
}

interface NewJournalModalProps {
  open: boolean;
  accounts: Account[];
  onClose: () => void;
  onSaved: (entryNumber: string) => Promise<void> | void;
}

export function NewJournalModal({
  open,
  accounts,
  onClose,
  onSaved,
}: NewJournalModalProps) {
  const today = localDay();
  const [postingDate, setPostingDate] = useState(today);
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<DraftLine[]>(() => [
    { id: crypto.randomUUID(), accountId: 'acc-5999', debitRupees: '', creditRupees: '' },
    { id: crypto.randomUUID(), accountId: 'acc-1002', debitRupees: '', creditRupees: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submissionKeyRef = useRef<string>(crypto.randomUUID());
  const [linesContainerRef] = useAutoAnimate<HTMLDivElement>({ duration: 150 });

  const { totalDebitPaise, totalCreditPaise, diffPaise, isBalanced } = useMemo(() => {
    const dr = lines.reduce((s, l) => s + Math.round((Number(l.debitRupees) || 0) * 100), 0);
    const cr = lines.reduce((s, l) => s + Math.round((Number(l.creditRupees) || 0) * 100), 0);
    const diff = dr - cr;
    return {
      totalDebitPaise: dr,
      totalCreditPaise: cr,
      diffPaise: diff,
      isBalanced: dr > 0 && dr === cr,
    };
  }, [lines]);

  const addLine = () => {
    const fallbackAccount = accounts[0]?.id || 'acc-1002';
    setLines((prev) => [
      ...prev,
      { id: crypto.randomUUID(), accountId: fallbackAccount, debitRupees: '', creditRupees: '' },
    ]);
  };

  const removeLine = (id: string) => {
    if (lines.length <= 2) return;
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  const updateLine = (id: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!description.trim()) {
      setError('Please enter a description or memo for this journal entry.');
      return;
    }
    if (totalDebitPaise <= 0 || totalCreditPaise <= 0) {
      setError('Enter debit and credit amounts greater than ₹0.00.');
      return;
    }
    if (!isBalanced) {
      setError('Debits and credits must balance before saving.');
      return;
    }

    const parsedLines = lines
      .map((l) => ({
        accountId: l.accountId,
        debitPaise: Math.max(0, Math.round((Number(l.debitRupees) || 0) * 100)),
        creditPaise: Math.max(0, Math.round((Number(l.creditRupees) || 0) * 100)),
      }))
      .filter((l) => l.debitPaise > 0 || l.creditPaise > 0);

    if (parsedLines.length < 2) {
      setError('At least two non-zero lines are required.');
      return;
    }

    const user = getSessionUser();
    setSubmitting(true);
    try {
      const idempKey = `manual-${submissionKeyRef.current}`;
      const memo = reference.trim()
        ? `[${reference.trim()}] ${description.trim()}`
        : description.trim();
      const entry = await postJournalEntry({
        idempotencyKey: idempKey,
        postingDate,
        sourceType: 'manual_journal',
        sourceId: reference.trim() || idempKey,
        description: memo,
        createdBy: user?.name || 'system',
        lines: parsedLines,
      });

      submissionKeyRef.current = crypto.randomUUID();
      setReference('');
      setDescription('');
      setLines([
        { id: crypto.randomUUID(), accountId: 'acc-5999', debitRupees: '', creditRupees: '' },
        { id: crypto.randomUUID(), accountId: 'acc-1002', debitRupees: '', creditRupees: '' },
      ]);
      await onSaved(entry.entryNumber);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save journal entry');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) onClose();
          }}
        >
          <motion.form
            onSubmit={handleSubmit}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18 }}
            className="journal-form w-full max-w-2xl overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#F3F4F6] px-6 py-4">
              <div>
                <h2 className="text-[15px] font-semibold text-[#111827]">New Journal Entry</h2>
                <p className="text-xs text-[#6B7280]">
                  Record a balanced double-entry adjustment across accounts.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={onClose}
                disabled={submitting}
                className="rounded-lg p-1.5 text-[#6B7280] transition-colors hover:bg-[#F3F4F6] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[70vh] space-y-4 overflow-y-auto px-6 py-5">
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-700">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-3">
                <FieldLabel label="Posting Date" required>
                  <DatePicker label="Posting date"
                    value={postingDate}
                    onChange={(day) => setPostingDate(day)}
                    required
                  />
                </FieldLabel>
                <FieldLabel label="Reference No." hint="Optional">
                  <input
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. ADJ-042"
                    className={accControlClass}
                  />
                </FieldLabel>
                <FieldLabel label="Description / Memo" required className="sm:col-span-1">
                  <input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. Petty cash top-up"
                    required
                    className={accControlClass}
                  />
                </FieldLabel>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#374151]">Account Lines</span>
                  <AccButton type="button" variant="ghost" size="sm" onClick={addLine}>
                    <Plus className="h-3.5 w-3.5" /> Add line
                  </AccButton>
                </div>

                <div className="overflow-hidden rounded-xl border border-[#E5E7EB]">
                  <div className="hidden sm:grid grid-cols-12 gap-2 border-b border-[#F3F4F6] bg-[#F9FAFB] px-3 py-2 text-[11px] font-medium text-[#6B7280]">
                    <div className="col-span-6">Account</div>
                    <div className="col-span-2 text-right">Debit (₹)</div>
                    <div className="col-span-3 text-right">Credit (₹)</div>
                    <div className="col-span-1" />
                  </div>
                  <div ref={linesContainerRef} className="divide-y divide-[#F3F4F6]">
                    {lines.map((line) => (
                      <div key={line.id} className="journal-line grid grid-cols-12 items-center gap-2 px-3 py-2">
                        <div className="col-span-6">
                          <select
                            aria-label="Account"
                            value={line.accountId}
                            onChange={(e) => updateLine(line.id, { accountId: e.target.value })}
                            className={accControlClass}
                          >
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} · {a.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2">
                          <span className="text-xs sm:hidden">Debit (₹)</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label="Debit amount"
                            value={line.debitRupees}
                            onChange={(e) =>
                              updateLine(line.id, {
                                debitRupees: e.target.value,
                                creditRupees: e.target.value ? '' : line.creditRupees,
                              })
                            }
                            placeholder="0.00"
                            className={`${accControlClass} num text-right`}
                          />
                        </div>
                        <div className="col-span-3">
                          <span className="text-xs sm:hidden">Credit (₹)</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label="Credit amount"
                            value={line.creditRupees}
                            onChange={(e) =>
                              updateLine(line.id, {
                                creditRupees: e.target.value,
                                debitRupees: e.target.value ? '' : line.debitRupees,
                              })
                            }
                            placeholder="0.00"
                            className={`${accControlClass} num text-right`}
                          />
                        </div>
                        <div className="col-span-1 flex justify-end">
                          <button
                            type="button"
                            aria-label="Remove line"
                            disabled={lines.length <= 2}
                            onClick={() => removeLine(line.id)}
                            className="rounded-lg p-1.5 text-[#9CA3AF] transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F3F4F6] bg-[#FAFAF9] px-6 py-3.5">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="text-[#6B7280]">
                  Total Debit:{' '}
                  <strong className="num font-semibold text-[#111827]">
                    {formatRupees(totalDebitPaise)}
                  </strong>
                </span>
                <span className="text-[#6B7280]">
                  Total Credit:{' '}
                  <strong className="num font-semibold text-[#111827]">
                    {formatRupees(totalCreditPaise)}
                  </strong>
                </span>
                {totalDebitPaise > 0 && !isBalanced && (
                  <span className="inline-flex items-center gap-1 text-amber-700">
                    <AlertCircle className="h-3.5 w-3.5" />
                    Out of balance by {formatRupees(Math.abs(diffPaise))}
                  </span>
                )}
                {isBalanced && (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Balanced
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <AccButton type="button" variant="secondary" onClick={onClose} disabled={submitting}>
                  Cancel
                </AccButton>
                <AccButton
                  type="submit"
                  variant="primary"
                  disabled={submitting || !isBalanced || !description.trim()}
                >
                  {submitting ? 'Saving...' : 'Save Journal Entry'}
                </AccButton>
              </div>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
