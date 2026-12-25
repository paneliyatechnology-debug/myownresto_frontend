import { singleSubmit } from '../utils/singleSubmit';
import { rupeesInput } from '../utils/rupeesInput';
import { PageMark } from '../components/ui/PageMark';
import { localDay } from '../utils/calendar';
import { DatePicker } from '../components/DatePicker';
import { DownloadSimple as Download, Plus, Receipt, MagnifyingGlass as Search, Wallet } from '@phosphor-icons/react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { activeOutletId, apiFetch, formatRupees, getSessionUser } from '../api/client';
import { Pagination, usePagination } from '../components/Pagination';
import { ensureAccountingDefaults } from '../modules/accounting/repositories/accountingRepository';
import { createAndPostExpense } from '../modules/accounting/services/posAccountingService';
import type { ExpenseRecord } from '../modules/accounting/types/accounting';
import { localDb } from '../services/offline/localDatabase';

const EXPENSE_CATEGORIES: Array<{ label: string; accountId: string }> = [
  { label: 'Vegetables & Dairy', accountId: 'acc-5001' },
  { label: 'Utilities & Gas', accountId: 'acc-5101' },
  { label: 'Packaging', accountId: 'acc-5102' },
  { label: 'Rent', accountId: 'acc-5100' },
  { label: 'Staff & Payroll', accountId: 'acc-5999' },
  { label: 'Maintenance', accountId: 'acc-5999' },
  { label: 'Marketing', accountId: 'acc-5999' },
  { label: 'Miscellaneous', accountId: 'acc-5999' },
];

interface UnifiedExpense {
  id: string;
  expenseNumber: string;
  category: string;
  date: string;
  description: string;
  paymentMethod: string;
  amountPaise: number;
  gstPaise: number;
  status: string;
}

export function ExpensesPage() {
  const outletId = activeOutletId() || 'default-outlet';

  const [expenses, setExpenses] = useState<UnifiedExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');

  const [form, setForm] = useState({
    category: EXPENSE_CATEGORIES[0].label,
    amountRupees: '',
    gstRupees: '0',
    paymentMethod: 'cash' as 'cash' | 'upi' | 'bank' | 'card',
    expenseDate: localDay(),
    description: '',
  });

  const loadExpenses = async () => {
    setLoading(true);
    try {
      await ensureAccountingDefaults(localDb);
      const [remote, local] = await Promise.all([
        apiFetch<any[]>('/api/v1/expenses').catch(() => []),
        localDb.accExpenses.orderBy('createdAt').reverse().toArray().catch(() => []),
      ]);

      const merged = new Map<string, UnifiedExpense>();
      for (const r of remote) {
        merged.set(r.id, {
          id: r.id,
          expenseNumber: `EXP-${String(r.id).slice(0, 6).toUpperCase()}`,
          category: r.category || 'Miscellaneous',
          date: r.expenseDate || String(r.createdAt || '').slice(0, 10),
          description: r.notes || r.category || 'Expense',
          paymentMethod: r.paymentMethod || 'cash',
          amountPaise: Number(r.amountPaise) - Number(r.gstPaise ?? 0),
          gstPaise: Number(r.gstPaise ?? 0),
          status: 'paid',
        });
      }
      for (const l of local as ExpenseRecord[]) {
        if (l.outletId && l.outletId !== outletId) continue;
        merged.set(l.id, {
          id: l.id,
          expenseNumber: l.expenseNumber,
          category: l.category,
          date: l.expenseDate,
          description: l.description,
          paymentMethod: l.paymentMethod,
          amountPaise: l.amountPaise,
          gstPaise: l.gstPaise,
          status: l.status,
        });
      }

      setExpenses(
        Array.from(merged.values()).sort((a, b) => b.date.localeCompare(a.date)),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load expenses');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadExpenses();
  }, [outletId]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesInput(form.amountRupees);
    const gstPaise = rupeesInput(form.gstRupees || '0');
    if (!Number.isFinite(gstPaise)) {
      toast.error('Enter GST in rupees with up to two decimal places');
      return;
    }
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      toast.error('Enter a valid expense amount greater than 0');
      return;
    }
    if (!form.description.trim()) {
      toast.error('Enter a short description');
      return;
    }

    setSubmitting(true);
    try {
      const catMeta = EXPENSE_CATEGORIES.find((c) => c.label === form.category);
      await createAndPostExpense({
        category: form.category,
        expenseAccountId: catMeta?.accountId || 'acc-5999',
        amountPaise,
        gstPaise,
        paymentMethod: form.paymentMethod,
        outletId,
        expenseDate: form.expenseDate,
        description: form.description.trim(),
        createdBy: getSessionUser()?.name || 'owner',
        autoPost: true,
      });

      setForm((f) => ({ ...f, amountRupees: '', gstRupees: '0', description: '' }));
      toast.success('Expense recorded and posted to Day Book');
      await loadExpenses();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save expense');
    } finally {
      setSubmitting(false);
    }
  };

  const todayStr = localDay();
  const monthPrefix = todayStr.slice(0, 7);

  const kpis = useMemo(() => {
    const todayTotal = expenses
      .filter((e) => e.date === todayStr)
      .reduce((s, e) => s + e.amountPaise + e.gstPaise, 0);
    const monthTotal = expenses
      .filter((e) => e.date.startsWith(monthPrefix))
      .reduce((s, e) => s + e.amountPaise + e.gstPaise, 0);
    const totalItc = expenses
      .filter((e) => e.date.startsWith(monthPrefix))
      .reduce((s, e) => s + e.gstPaise, 0);
    return { todayTotal, monthTotal, totalItc, count: expenses.length };
  }, [expenses, todayStr, monthPrefix]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      if (catFilter !== 'all' && e.category !== catFilter) return false;
      if (!q) return true;
      return (
        e.description.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.expenseNumber.toLowerCase().includes(q)
      );
    });
  }, [expenses, catFilter, search]);

  const paged = usePagination(filtered, `${catFilter}:${search}`);

  const exportCsv = () => {
    const header = 'Number,Date,Category,Description,Method,Base Amount,GST,Total';
    const lines = filtered.map((e) =>
      [
        e.expenseNumber,
        e.date,
        `"${e.category}"`,
        `"${e.description.replace(/"/g, '""')}"`,
        e.paymentMethod,
        (e.amountPaise / 100).toFixed(2),
        (e.gstPaise / 100).toFixed(2),
        ((e.amountPaise + e.gstPaise) / 100).toFixed(2),
      ].join(','),
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expenses-${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="page-heading">
        <div><PageMark /><h1 className="text-lg font-semibold text-[#111827]">Expenses &amp; Petty Cash</h1>
          <p className="text-xs text-[#6B7280]">
            Daily payouts and input GST for the selected outlet.
          </p>
        </div>
        <button
          type="button"
          disabled={filtered.length === 0}
          onClick={exportCsv}
          className="app-secondary text-xs disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
      </div>

      {/* KPI Summary */}
      <div className="metric-strip">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <div className="text-xs font-medium text-[#6B7280]">Today&apos;s Expenses</div>
          <div className="num mt-1 text-lg font-bold text-[#111827]">
            {formatRupees(kpis.todayTotal)}
          </div>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <div className="text-xs font-medium text-[#6B7280]">This Month</div>
          <div className="num mt-1 text-lg font-bold text-[#1D63ED]">
            {formatRupees(kpis.monthTotal)}
          </div>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <div className="text-xs font-medium text-[#6B7280]">Input GST (Month)</div>
          <div className="num mt-1 text-lg font-bold text-[#111827]">
            {formatRupees(kpis.totalItc)}
          </div>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <div className="text-xs font-medium text-[#6B7280]">Total Entries</div>
          <div className="num mt-1 text-lg font-bold text-[#111827]">{kpis.count}</div>
        </div>
      </div>

      {/* Split Layout: Quick Add Form + Ledger */}
      <div className="expense-layout">
        <form
          onSubmit={singleSubmit(handleAddExpense)}
          className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
            <Wallet className="h-4 w-4 text-[#1D63ED]" /> Record Expense
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#111827]">Category</label>
            <select
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              className="app-control w-full"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.label} value={c.label}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#111827]">Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min={1}
                required
                value={form.amountRupees}
                onChange={(e) => setForm((f) => ({ ...f, amountRupees: e.target.value }))}
                placeholder="500"
                className="num app-control w-full"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#111827]">Input GST (₹)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={form.gstRupees}
                onChange={(e) => setForm((f) => ({ ...f, gstRupees: e.target.value }))}
                className="num app-control w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#111827]">Paid From</label>
              <select
                value={form.paymentMethod}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    paymentMethod: e.target.value as 'cash' | 'upi' | 'bank' | 'card',
                  }))
                }
                className="app-control w-full"
              >
                <option value="cash">Cash Drawer</option>
                <option value="upi">UPI</option>
                <option value="bank">Bank Account</option>
                <option value="card">Card</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#111827]">Date</label>
              <DatePicker label="Expense date"
                value={form.expenseDate}
                onChange={(day) => setForm((f) => ({ ...f, expenseDate: day }))}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#111827]">Description *</label>
            <input
              required
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="e.g. Fresh paneer & vegetables, LPG cylinder"
              className="app-control w-full"
            />
          </div>

          <button type="submit" disabled={submitting} className="app-primary w-full text-xs">
            <Plus className="h-3.5 w-3.5" /> {submitting ? 'Saving...' : 'Save Expense'}
          </button>
        </form>

        <section className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search expenses..."
                className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] py-2 pl-9 pr-3 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827]"
            >
              <option value="all">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.label} value={c.label}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="space-y-2 py-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-[#F3F4F6]" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D1D5DB] bg-[#F8F9FA] py-12 text-center">
              <Receipt className="mb-2 h-6 w-6 text-[#6B7280]" />
              <div className="text-xs font-semibold text-[#111827]">No expenses recorded</div>
              <div className="mt-0.5 text-[11px] text-[#6B7280]">
                Use the form on the left to record daily expenses.
              </div>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto rounded-xl border border-[#E5E7EB]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                    <tr>
                      <th className="px-3.5 py-2.5">Date</th>
                      <th className="px-3.5 py-2.5">Category</th>
                      <th className="px-3.5 py-2.5">Description</th>
                      <th className="px-3.5 py-2.5">Mode</th>
                      <th className="px-3.5 py-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {paged.items.map((e) => (
                      <tr key={e.id} className="hover:bg-[#F8F9FA]">
                        <td className="num px-3.5 py-2.5 text-[#6B7280]">{e.date}</td>
                        <td className="px-3.5 py-2.5 font-medium text-[#111827]">{e.category}</td>
                        <td className="px-3.5 py-2.5 text-[#111827]">{e.description}</td>
                        <td className="px-3.5 py-2.5 uppercase text-[#6B7280]">
                          {e.paymentMethod}
                        </td>
                        <td className="num px-3.5 py-2.5 text-right font-semibold text-[#111827]">
                          {formatRupees(e.amountPaise + e.gstPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination state={paged} label="expenses" />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
