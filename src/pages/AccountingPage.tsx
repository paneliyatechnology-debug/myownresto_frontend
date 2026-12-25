import { singleSubmit } from '../utils/singleSubmit';
import { rupeesInput } from '../utils/rupeesInput';
import { initialPanel } from '../routes/panel';
import { readOutletLedger } from '../modules/accounting/services/outletLedger';
import { PageMark } from '../components/ui/PageMark';
import { DatePicker } from '../components/DatePicker';
import { SectionNav } from '../components/ui/SectionNav';
import {
  WarningCircle as AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle as CheckCircle2,
  DownloadSimple as Download,
  Bank as Landmark,
  Lock,
  Plus,
  ArrowsClockwise as RefreshCw,
  ArrowCounterClockwise as RotateCcw,
  MagnifyingGlass as Search,
  UploadSimple as Upload,
  Wallet,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';
import React, { useEffect, useMemo, useState } from 'react';
import { activeOutletId, apiFetch, formatRupees, getSessionUser } from '../api/client';
import { FieldLabel } from '../components/FormField';
import { Pagination, usePagination } from '../components/Pagination';
import {
  AccBadge,
  AccButton,
  AccCard,
  accControlClass,
  AccountingSkeleton,
} from '../modules/accounting/components/AccountingPrimitives';
import { NewJournalModal } from '../modules/accounting/components/NewJournalModal';
import { ensureAccountingDefaults } from '../modules/accounting/repositories/accountingRepository';
import {
  addCashMovement,
  closeCashDrawerSession,
  importBankStatementCsv,
  openCashDrawerSession,
} from '../modules/accounting/services/cashAndReconService';
import {
  exportGstReportCsv,
  getBalanceSheet,
  getGstSummaryReport,
  getProfitAndLoss,
  getTrialBalance,
  reconcileAccountsReceivable,
} from '../modules/accounting/services/gstAndReportsService';
import {
  reverseJournalEntry,
} from '../modules/accounting/services/journalService';
import {
  createAndPostExpense,
  migrateHistoricalOrdersToAccounting,
} from '../modules/accounting/services/posAccountingService';
import type {
  Account,
  BankStatementLine,
  CashDrawerSession,
  ExpenseRecord,
  FinancialPeriod,
  JournalEntry,
} from '../modules/accounting/types/accounting';
import { localDb } from '../services/offline/localDatabase';
import { syncEngine } from '../services/offline/offlineRuntime';

type AccTab = 'overview' | 'journals' | 'coa' | 'trial_balance' | 'reports';

const NAV_TABS: Array<{ id: AccTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'journals', label: 'Journal Entries' },
  { id: 'coa', label: 'Chart of Accounts' },
  { id: 'trial_balance', label: 'Trial Balance' },
  { id: 'reports', label: 'Reports' },
];

export function AccountingPage() {
  const [tab, setTab] = useState<AccTab>(() => initialPanel('overview',['journals','coa','trial_balance','reports']));
  const [loading, setLoading] = useState(true);
  const [newJeOpen, setNewJeOpen] = useState(false);

  const [balances, setBalances] = useState<
    Array<Account & { debitTotalPaise: number; creditTotalPaise: number; balancePaise: number }>
  >([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [sessions, setSessions] = useState<CashDrawerSession[]>([]);
  const [periods, setPeriods] = useState<FinancialPeriod[]>([]);
  const [bankLines, setBankLines] = useState<BankStatementLine[]>([]);
  const [pnl, setPnl] = useState<Awaited<ReturnType<typeof getProfitAndLoss>> | null>(null);
  const [bs, setBs] = useState<Awaited<ReturnType<typeof getBalanceSheet>> | null>(null);
  const [arRecon, setArRecon] = useState<Awaited<ReturnType<typeof reconcileAccountsReceivable>> | null>(null);
  const [tb, setTb] = useState<Awaited<ReturnType<typeof getTrialBalance>> | null>(null);
  const [gst, setGst] = useState<Awaited<ReturnType<typeof getGstSummaryReport>> | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Journal filters
  const [jeSearch, setJeSearch] = useState('');
  const [jeDate, setJeDate] = useState('');
  const [jeStatus, setJeStatus] = useState<'all' | 'posted' | 'reversed'>('all');
  const [jeAccountId, setJeAccountId] = useState('all');

  const [expForm, setExpForm] = useState({
    category: 'Utilities',
    amountRupees: '',
    gstRupees: '0',
    description: '',
  });

  const load = async () => {
    try {
      setErr(null);
      await ensureAccountingDefaults(localDb);
      const outletId = activeOutletId();
      const { entries: j, balances: b, localOnly } = await readOutletLedger(outletId || 'default');
      if (localOnly) setErr('Cloud ledger unavailable. Showing entries saved on this device.');
      const [p, s, t, g, e, cs, pr, bl, ar] = await Promise.all([
        getProfitAndLoss(localDb, b),
        getBalanceSheet(localDb, b),
        getTrialBalance(localDb, b),
        apiFetch<Omit<Awaited<ReturnType<typeof getGstSummaryReport>>, 'igstPaise'>>('/api/v1/reports/gst')
          .then(row => ({ ...row, igstPaise: Math.max(0, row.totalGstCollectedPaise - row.cgstPaise - row.sgstPaise) }))
          .catch(() => {
            setErr('Cloud GST unavailable. Showing data saved on this device.');
            return getGstSummaryReport({ outletId });
          }),
        localDb.accExpenses.orderBy('createdAt').reverse().toArray(),
        localDb.accCashSessions.orderBy('openedAt').reverse().toArray(),
        localDb.accPeriods.toArray(),
        localDb.accBankLines.toArray(),
        reconcileAccountsReceivable(),
      ]);
      const serverAr = await apiFetch<Awaited<ReturnType<typeof reconcileAccountsReceivable>>>(
        '/api/v1/accounting/receivables/reconcile',
      ).catch(() => null);
      setBalances(b);
      setPnl(p);
      setBs(s);
      setTb(t);
      setGst(g);
      setJournals(j);
      setExpenses(e.filter(row => !row.outletId || row.outletId === activeOutletId()));
      setSessions(cs);
      setPeriods(pr);
      setBankLines(bl);
      setArRecon(serverAr || ar);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to load accounting data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filteredJournals = useMemo(() => {
    const q = jeSearch.trim().toLowerCase();
    return journals.filter((j) => {
      if (jeStatus !== 'all' && j.status !== jeStatus) return false;
      if (jeDate && j.postingDate !== jeDate) return false;
      if (jeAccountId !== 'all' && !j.lines.some((l) => l.accountId === jeAccountId)) return false;
      if (
        q &&
        !j.entryNumber.toLowerCase().includes(q) &&
        !j.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [journals, jeSearch, jeDate, jeStatus, jeAccountId]);
  const journalPages = usePagination(filteredJournals, JSON.stringify([jeSearch, jeDate, jeStatus, jeAccountId]));
  const expensePages = usePagination(expenses);

  const handleMigrateOrders = async () => {
    try {
      setErr(null);
      const res = await migrateHistoricalOrdersToAccounting();
      void syncEngine.syncNow();
      setMsg(
        `Synced ${res.migratedCount} historical settled order(s) (${res.skippedCount} already posted)`,
      );
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Historical order sync failed');
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErr(null);
    setMsg(null);
    const amountPaise = rupeesInput(expForm.amountRupees);
    const gstPaise = rupeesInput(expForm.gstRupees || '0');
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      setErr('Expense amount must be greater than ₹0.00');
      return;
    }
    if (!Number.isFinite(gstPaise) || gstPaise < 0) {
      setErr('Enter non-negative GST with up to two decimal places');
      return;
    }
    const sessionUser = getSessionUser();
    setSubmitting(true);
    try {
      await createAndPostExpense({
        category: expForm.category.trim() || 'Utilities',
        expenseAccountId: 'acc-5101',
        amountPaise,
        gstPaise,
        paymentMethod: 'cash',
        outletId: activeOutletId() || 'default',
        createdBy: sessionUser?.name || 'system',
        description: expForm.description.trim() || expForm.category,
        autoPost: true,
      });
      setExpForm({ ...expForm, description: '', amountRupees: '', gstRupees: '0' });
      setMsg('Expense posted to double-entry ledger');
      void syncEngine.syncNow();
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Expense failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadGstCsv = () => {
    if (!gst) return;
    const csv = exportGstReportCsv(gst);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gst-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBankCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      setErr(null);
      const text = await f.text();
      const added = await importBankStatementCsv(text);
      setMsg(`Imported ${added.length} bank statement line(s)`);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Bank CSV import failed');
    }
  };

  const totalIncomePaise = pnl?.netSalesPaise ?? 0;
  const totalExpensesPaise = (pnl?.cogsPaise ?? 0) + (pnl?.operatingExpensesPaise ?? 0);
  const netProfitPaise = pnl?.netProfitPaise ?? 0;
  const outstandingPaise = arRecon?.subledgerDuePaise ?? 0;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="page-heading">
        <div><PageMark /><h1 className="text-xl font-semibold tracking-tight text-[#111827]">Accounting</h1>
          <p className="mt-0.5 text-[13px] text-[#6B7280]">
            General ledger, double-entry journals, GST reports, and Khata receivables.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AccButton type="button" variant="secondary" onClick={handleMigrateOrders}>
            <RefreshCw className="h-3.5 w-3.5 text-[#6B7280]" />
            Sync Orders
          </AccButton>
          <AccButton type="button" variant="primary" onClick={() => setNewJeOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            New Journal Entry
          </AccButton>
        </div>
      </div>

      {/* Feedback Banners */}
      {err && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2.5 text-xs font-medium text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {loading ? (
        <AccountingSkeleton />
      ) : (
        <>
          {/* Compact Summary Cards */}
          <div className="metric-strip">
            <AccCard interactive className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
                <span>Total Income</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" />
              </div>
              <div className="num mt-2 text-lg font-semibold tracking-tight text-[#111827]">
                {formatRupees(totalIncomePaise)}
              </div>
              <div className="mt-1 border-t border-[#F3F4F6] pt-1.5 text-[11px] text-[#9CA3AF]">
                Net of discounts &amp; GST
              </div>
            </AccCard>

            <AccCard interactive className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
                <span>Total Expenses</span>
                <ArrowDownRight className="h-3.5 w-3.5 text-[#6B7280]" />
              </div>
              <div className="num mt-2 text-lg font-semibold tracking-tight text-[#111827]">
                {formatRupees(totalExpensesPaise)}
              </div>
              <div className="mt-1 border-t border-[#F3F4F6] pt-1.5 text-[11px] text-[#9CA3AF]">
                COGS &amp; operating expenses
              </div>
            </AccCard>

            <AccCard interactive className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
                <span>Net Profit</span>
                <Landmark className="h-3.5 w-3.5 text-indigo-600" />
              </div>
              <div
                className={`num mt-2 text-lg font-semibold tracking-tight ${
                  netProfitPaise >= 0 ? 'text-[#111827]' : 'text-rose-600'
                }`}
              >
                {formatRupees(netProfitPaise)}
              </div>
              <div className="mt-1 border-t border-[#F3F4F6] pt-1.5 text-[11px] text-[#9CA3AF]">
                Current period earnings
              </div>
            </AccCard>

            <AccCard interactive className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
                <span>Outstanding</span>
                <Wallet className="h-3.5 w-3.5 text-[#6B7280]" />
              </div>
              <div className="num mt-2 text-lg font-semibold tracking-tight text-[#111827]">
                {formatRupees(outstandingPaise)}
              </div>
              <div className="mt-1 border-t border-[#F3F4F6] pt-1.5 text-[11px] text-[#9CA3AF]">
                {arRecon?.openCount ?? 0} open Khata receivable(s)
              </div>
            </AccCard>
          </div>

          <div className="section-layout">
            <SectionNav label="Accounting sections" current={tab} items={NAV_TABS} onSelect={setTab} />
          {/* Tab Content */}
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="space-y-4"
          >
            {/* OVERVIEW */}
            {tab === 'overview' && pnl && bs && tb && (
              <div className="grid gap-4 lg:grid-cols-2">
                <AccCard className="p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#111827]">Balance Sheet</h2>
                    <AccBadge tone={bs.isBalanced ? 'success' : 'danger'}>
                      {bs.isBalanced ? 'Balanced' : 'Unbalanced'}
                    </AccBadge>
                  </div>
                  <div className="divide-y divide-[#F3F4F6] text-[13px]">
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Total Assets</span>
                      <span className="num font-medium text-[#111827]">
                        {formatRupees(bs.assetsPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Total Liabilities</span>
                      <span className="num font-medium text-[#111827]">
                        {formatRupees(bs.liabilitiesPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Equity + Current Earnings</span>
                      <span className="num font-semibold text-[#111827]">
                        {formatRupees(bs.totalEquityPaise)}
                      </span>
                    </div>
                  </div>
                </AccCard>

                <AccCard className="p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#111827]">
                      Trial Balance &amp; AR Check
                    </h2>
                    <AccBadge tone={tb.isBalanced ? 'success' : 'danger'}>
                      {tb.isBalanced ? 'Debits = Credits' : 'Mismatch'}
                    </AccBadge>
                  </div>
                  <div className="divide-y divide-[#F3F4F6] text-[13px]">
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Total Debits</span>
                      <span className="num font-medium text-[#111827]">
                        {formatRupees(tb.totalDebitsPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-[#6B7280]">Total Credits</span>
                      <span className="num font-medium text-[#111827]">
                        {formatRupees(tb.totalCreditsPaise)}
                      </span>
                    </div>
                    {arRecon && (
                      <div className="flex items-center justify-between py-2">
                        <div>
                          <div className="text-[#6B7280]">AR Reconciliation (GL 1100 vs Khata)</div>
                          <div className="text-[11px] text-[#9CA3AF]">
                            GL {formatRupees(arRecon.glBalancePaise)} · Subledger{' '}
                            {formatRupees(arRecon.subledgerDuePaise)}
                          </div>
                        </div>
                        <AccBadge tone={arRecon.reconciled ? 'success' : 'warning'}>
                          {arRecon.reconciled
                            ? 'Reconciled'
                            : `Variance ${formatRupees(arRecon.variancePaise)}`}
                        </AccBadge>
                      </div>
                    )}
                  </div>
                </AccCard>
              </div>
            )}

            {/* JOURNAL ENTRIES */}
            {tab === 'journals' && (
              <AccCard className="overflow-hidden">
                <div className="grid gap-3 border-b border-[#F3F4F6] bg-[#FAFAF9] p-4 sm:grid-cols-2 poswide:grid-cols-4">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#9CA3AF]" />
                    <input
                      aria-label="Search journal entries"
                      value={jeSearch}
                      onChange={(e) => setJeSearch(e.target.value)}
                      placeholder="Search entry # or memo..."
                      className={`${accControlClass} pl-8`}
                    />
                  </div>
                  <DatePicker label="Filter by date"
                    value={jeDate}
                    onChange={(day) => setJeDate(day)}
                  />
                  <select
                    aria-label="Filter by status"
                    value={jeStatus}
                    onChange={(e) => setJeStatus(e.target.value as 'all' | 'posted' | 'reversed')}
                    className={accControlClass}
                  >
                    <option value="all">All Statuses</option>
                    <option value="posted">Posted</option>
                    <option value="reversed">Reversed</option>
                  </select>
                  <select
                    aria-label="Filter by account"
                    value={jeAccountId}
                    onChange={(e) => setJeAccountId(e.target.value)}
                    className={accControlClass}
                  >
                    <option value="all">All Accounts</option>
                    {balances.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                {filteredJournals.length === 0 ? (
                  <div className="px-6 py-12 text-center text-xs text-[#6B7280]">
                    No journal entries match your filters. Click{' '}
                    <button
                      type="button"
                      onClick={() => setNewJeOpen(true)}
                      className="font-medium text-indigo-600 hover:underline"
                    >
                      New Journal Entry
                    </button>{' '}
                    to create one.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[#F3F4F6] text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                          <th className="px-4 py-3">Date</th>
                          <th className="px-4 py-3">Entry #</th>
                          <th className="px-4 py-3">Description</th>
                          <th className="px-4 py-3 text-right">Debit</th>
                          <th className="px-4 py-3 text-right">Credit</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3F4F6]">
                        {journalPages.items.map((j) => (
                          <tr
                            key={j.id}
                            className="transition-colors hover:bg-[#F9FAFB]/80"
                          >
                            <td className="num whitespace-nowrap px-4 py-3 text-xs text-[#6B7280]">
                              {j.postingDate}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-medium text-[#111827]">
                              {j.entryNumber}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-[#111827]">{j.description}</div>
                              <div className="mt-0.5 text-[11px] text-[#9CA3AF]">
                                {j.lines
                                  .map(
                                    (l) =>
                                      `${l.accountCode} ${
                                        l.debitPaise > 0
                                          ? `Dr ${formatRupees(l.debitPaise)}`
                                          : `Cr ${formatRupees(l.creditPaise)}`
                                      }`,
                                  )
                                  .join(' · ')}
                              </div>
                            </td>
                            <td className="num whitespace-nowrap px-4 py-3 text-right font-medium text-[#111827]">
                              {formatRupees(j.totalDebitPaise)}
                            </td>
                            <td className="num whitespace-nowrap px-4 py-3 text-right font-medium text-[#111827]">
                              {formatRupees(j.totalCreditPaise)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <AccBadge
                                tone={
                                  j.status === 'posted'
                                    ? 'success'
                                    : j.status === 'reversed'
                                    ? 'neutral'
                                    : 'warning'
                                }
                              >
                                {j.status}
                              </AccBadge>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              {j.remoteOnly && <span className="text-xs">Cloud</span>}
                              {j.status === 'posted' && !j.remoteOnly && (
                                <AccButton
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={async () => {
                                    try {
                                      setErr(null);
                                      await reverseJournalEntry(
                                        j.id,
                                        'Manual reversal',
                                        getSessionUser()?.name || 'system',
                                      );
                                      setMsg(`Reversed ${j.entryNumber}`);
                                      void syncEngine.syncNow();
                                      await load();
                                    } catch (error) {
                                      setErr(
                                        error instanceof Error ? error.message : 'Reversal failed',
                                      );
                                    }
                                  }}
                                >
                                  <RotateCcw className="h-3 w-3" /> Reverse
                                </AccButton>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="px-4"><Pagination state={journalPages} label="journals" /></div>
              </AccCard>
            )}

            {/* CHART OF ACCOUNTS */}
            {tab === 'coa' && (
              <AccCard className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[#F3F4F6] text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                        <th className="px-4 py-3">Code</th>
                        <th className="px-4 py-3">Account Name</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3 text-right">Debit</th>
                        <th className="px-4 py-3 text-right">Credit</th>
                        <th className="px-4 py-3 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3F4F6]">
                      {balances.map((a) => (
                        <tr key={a.id} className="transition-colors hover:bg-[#F9FAFB]/80">
                          <td className="px-4 py-2.5 font-mono text-xs text-[#6B7280]">{a.code}</td>
                          <td className="px-4 py-2.5 font-medium text-[#111827]">{a.name}</td>
                          <td className="px-4 py-2.5">
                            <AccBadge tone="neutral">{a.category}</AccBadge>
                          </td>
                          <td className="num px-4 py-2.5 text-right text-[#6B7280]">
                            {formatRupees(a.debitTotalPaise)}
                          </td>
                          <td className="num px-4 py-2.5 text-right text-[#6B7280]">
                            {formatRupees(a.creditTotalPaise)}
                          </td>
                          <td className="num px-4 py-2.5 text-right font-semibold text-[#111827]">
                            {formatRupees(a.balancePaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </AccCard>
            )}

            {/* TRIAL BALANCE */}
            {tab === 'trial_balance' && tb && (
              <AccCard className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#F3F4F6] px-5 py-3.5">
                  <div>
                    <h2 className="text-sm font-semibold text-[#111827]">Trial Balance</h2>
                    <p className="text-xs text-[#6B7280]">
                      Active ledger accounts with non-zero balances
                    </p>
                  </div>
                  <AccBadge tone={tb.isBalanced ? 'success' : 'danger'}>
                    {tb.isBalanced ? 'Balanced' : 'Unbalanced'}
                  </AccBadge>
                </div>
                {tb.accounts.length === 0 ? (
                  <div className="px-6 py-10 text-center text-xs text-[#6B7280]">
                    No posted journal activity yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[#F3F4F6] text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                          <th className="px-4 py-3">Code</th>
                          <th className="px-4 py-3">Account</th>
                          <th className="px-4 py-3 text-right">Debit</th>
                          <th className="px-4 py-3 text-right">Credit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3F4F6]">
                        {tb.accounts.map((a) => (
                          <tr key={a.id} className="hover:bg-[#F9FAFB]/80">
                            <td className="px-4 py-2.5 font-mono text-xs text-[#6B7280]">
                              {a.code}
                            </td>
                            <td className="px-4 py-2.5 font-medium text-[#111827]">{a.name}</td>
                            <td className="num px-4 py-2.5 text-right text-[#111827]">
                              {formatRupees(a.debitTotalPaise)}
                            </td>
                            <td className="num px-4 py-2.5 text-right text-[#111827]">
                              {formatRupees(a.creditTotalPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-[#E5E7EB] bg-[#FAFAF9] font-semibold">
                          <td colSpan={2} className="px-4 py-3 text-xs uppercase text-[#6B7280]">
                            Totals
                          </td>
                          <td className="num px-4 py-3 text-right text-[#111827]">
                            {formatRupees(tb.totalDebitsPaise)}
                          </td>
                          <td className="num px-4 py-3 text-right text-[#111827]">
                            {formatRupees(tb.totalCreditsPaise)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </AccCard>
            )}

            {/* REPORTS, EXPENSES, CASH DRAWER & PERIODS */}
            {tab === 'reports' && (
              <div className="space-y-4">
                {gst && (
                  <AccCard className="p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold text-[#111827]">GST Summary Report</h2>
                        <p className="text-xs text-[#6B7280]">
                          Taxable sales and CGST / SGST output liabilities
                        </p>
                      </div>
                      <AccButton type="button" variant="secondary" size="sm" onClick={handleDownloadGstCsv}>
                        <Download className="h-3.5 w-3.5" /> Export CSV
                      </AccButton>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 poswide:grid-cols-4">
                      <div className="rounded-xl border border-[#F3F4F6] bg-[#FAFAF9] p-3">
                        <div className="text-[11px] text-[#6B7280]">Taxable Sales</div>
                        <div className="num mt-1 text-sm font-semibold text-[#111827]">
                          {formatRupees(gst.taxableSalesPaise)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#F3F4F6] bg-[#FAFAF9] p-3">
                        <div className="text-[11px] text-[#6B7280]">CGST</div>
                        <div className="num mt-1 text-sm font-semibold text-[#111827]">
                          {formatRupees(gst.cgstPaise)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#F3F4F6] bg-[#FAFAF9] p-3">
                        <div className="text-[11px] text-[#6B7280]">SGST</div>
                        <div className="num mt-1 text-sm font-semibold text-[#111827]">
                          {formatRupees(gst.sgstPaise)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#F3F4F6] bg-[#FAFAF9] p-3">
                        <div className="text-[11px] text-[#6B7280]">Total GST</div>
                        <div className="num mt-1 text-sm font-semibold text-[#111827]">
                          {formatRupees(gst.totalGstCollectedPaise)}
                        </div>
                      </div>
                    </div>
                  </AccCard>
                )}

                <AccCard className="p-5 space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-[#111827]">Record Daily Expense</h2>
                    <p className="text-xs text-[#6B7280]">
                      Automatically posts a balanced double-entry journal to Utilities &amp; Cash Drawer
                    </p>
                  </div>
                  <form onSubmit={singleSubmit(handleCreateExpense)} className="grid items-end gap-3 sm:grid-cols-2 poswide:grid-cols-5">
                    <FieldLabel label="Expense Category" required>
                      <input
                        value={expForm.category}
                        onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                        placeholder="e.g. Utilities"
                        className={accControlClass}
                      />
                    </FieldLabel>
                    <FieldLabel label="Amount (₹)" required>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={expForm.amountRupees}
                        onChange={(e) => setExpForm({ ...expForm, amountRupees: e.target.value })}
                        className={`${accControlClass} num`}
                      />
                    </FieldLabel>
                    <FieldLabel label="Input GST (₹)">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={expForm.gstRupees}
                        onChange={(e) => setExpForm({ ...expForm, gstRupees: e.target.value })}
                        className={`${accControlClass} num`}
                      />
                    </FieldLabel>
                    <FieldLabel label="Description" required>
                      <input
                        value={expForm.description}
                        onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                        placeholder="e.g. Gas cylinder refill"
                        required
                        className={accControlClass}
                      />
                    </FieldLabel>
                    <AccButton type="submit" variant="primary" disabled={submitting} className="w-full">
                      <Plus className="h-3.5 w-3.5" /> {submitting ? 'Posting...' : 'Post Expense'}
                    </AccButton>
                  </form>

                  {expenses.length > 0 && (
                    <div className="divide-y divide-[#F3F4F6] border-t border-[#F3F4F6] pt-2 text-[13px]">
                      {expensePages.items.map((ex) => (
                        <div key={ex.id} className="flex items-center justify-between py-2">
                          <div>
                            <span className="font-mono text-xs font-medium text-[#111827]">
                              {ex.expenseNumber}
                            </span>{' '}
                            <span className="text-[#374151]">· {ex.description}</span>{' '}
                            <span className="text-xs text-[#9CA3AF]">({ex.category})</span>
                          </div>
                          <span className="num font-medium text-[#111827]">
                            {formatRupees(ex.amountPaise + ex.gstPaise)}
                          </span>
                        </div>
                      ))}
                      <Pagination state={expensePages} label="expenses" />
                    </div>
                  )}
                </AccCard>

                <div className="grid gap-4 lg:grid-cols-2">
                  <AccCard className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[#111827]">Cash Drawer Sessions</h2>
                      <AccButton
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          try {
                            setErr(null);
                            const u = getSessionUser();
                            await openCashDrawerSession({
                              outletId: u?.outletId || 'default',
                              cashierName: u?.name || 'Cashier',
                              openingPaise: 200000,
                            });
                            setMsg('Cash drawer session opened');
                            await load();
                          } catch (error) {
                            setErr(
                              error instanceof Error
                                ? error.message
                                : 'Failed to open cash drawer',
                            );
                          }
                        }}
                      >
                        Open Drawer (₹2,000)
                      </AccButton>
                    </div>
                    {sessions.length === 0 ? (
                      <div className="py-4 text-xs text-[#9CA3AF]">No cash drawer sessions yet.</div>
                    ) : (
                      sessions.map((s) => (
                        <div
                          key={s.id}
                          className="space-y-2 rounded-xl border border-[#F3F4F6] bg-[#FAFAF9] p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="num font-medium text-[#111827]">
                              Expected: {formatRupees(s.expectedPaise)}
                            </span>
                            <AccBadge tone={s.status === 'open' ? 'accent' : 'success'}>
                              {s.status}
                            </AccBadge>
                          </div>
                          {s.status === 'open' && (
                            <div className="flex gap-2">
                              <AccButton
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={async () => {
                                  try {
                                    setErr(null);
                                    await addCashMovement(s.id, {
                                      type: 'deposit',
                                      amountPaise: 50000,
                                      reason: 'Cash top-up',
                                    });
                                    setMsg('Cash deposit recorded');
                                    await load();
                                  } catch (error) {
                                    setErr(
                                      error instanceof Error
                                        ? error.message
                                        : 'Cash deposit failed',
                                    );
                                  }
                                }}
                              >
                                +₹500 Deposit
                              </AccButton>
                              <AccButton
                                type="button"
                                variant="primary"
                                size="sm"
                                onClick={async () => {
                                  try {
                                    setErr(null);
                                    await closeCashDrawerSession(s.id, s.expectedPaise);
                                    setMsg('Cash drawer closed & reconciled');
                                    await load();
                                  } catch (error) {
                                    setErr(
                                      error instanceof Error
                                        ? error.message
                                        : 'Failed to close cash drawer',
                                    );
                                  }
                                }}
                              >
                                Close &amp; Reconcile
                              </AccButton>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </AccCard>

                  <AccCard className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-[#111827]">
                        Bank Statement &amp; Periods
                      </h2>
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#374151] transition-colors hover:bg-[#F9FAFB]">
                        <Upload className="h-3.5 w-3.5" /> Import CSV
                        <input type="file" accept=".csv" onChange={handleBankCsv} hidden />
                      </label>
                    </div>
                    {bankLines.slice(0, 4).map((b) => (
                      <div
                        key={b.id}
                        className="flex justify-between border-b border-[#F3F4F6] py-1.5 text-xs"
                      >
                        <span className="text-[#6B7280]">
                          {b.date} · {b.reference}
                        </span>
                        <span className="num font-medium text-[#111827]">
                          {formatRupees(b.amountPaise)}
                        </span>
                      </div>
                    ))}
                    <div className="divide-y divide-[#F3F4F6] pt-1">
                      {periods.map((p) => (
                        <div key={p.id} className="flex items-center justify-between py-2 text-xs">
                          <div>
                            <span className="font-medium text-[#111827]">{p.name}</span>{' '}
                            <span className="text-[#9CA3AF]">
                              ({p.startDate} to {p.endDate})
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <AccBadge tone={p.status === 'open' ? 'success' : 'neutral'}>
                              {p.status}
                            </AccBadge>
                            {p.status === 'open' && (
                              <AccButton
                                type="button"
                                variant="danger"
                                size="sm"
                                onClick={async () => {
                                  try {
                                    setErr(null);
                                    await localDb.accPeriods.update(p.id, {
                                      status: 'locked',
                                      closedAt: new Date().toISOString(),
                                    });
                                    setMsg(`Period ${p.name} locked`);
                                    await load();
                                  } catch (error) {
                                    setErr(
                                      error instanceof Error
                                        ? error.message
                                        : 'Failed to lock period',
                                    );
                                  }
                                }}
                              >
                                <Lock className="h-3 w-3" /> Lock
                              </AccButton>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </AccCard>
                </div>
              </div>
            )}
          </motion.div>
          </div>
        </>
      )}

      <NewJournalModal
        open={newJeOpen}
        accounts={balances}
        onClose={() => setNewJeOpen(false)}
        onSaved={async (entryNumber) => {
          setMsg(`Journal entry ${entryNumber} posted`);
          setTab('journals');
          void syncEngine.syncNow();
          await load();
        }}
      />
    </div>
  );
}
