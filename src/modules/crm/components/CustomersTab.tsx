import { DatePicker } from '../../../components/DatePicker';
import { MagnifyingGlass as Search, UserPlus } from '@phosphor-icons/react';
import React, { useEffect, useState } from 'react';
import { apiAction, apiFetch, formatRupees } from '../../../api/client';
import { Pagination, usePagination } from '../../../components/Pagination';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { localDb } from '../../../services/offline/localDatabase';
import { recordReceivablePayment } from '../../accounting/services/cashAndReconService';
import type { ReceivableInvoice } from '../../accounting/types/accounting';
import { createOrUpdateCustomer, searchCustomers } from '../repositories/crmRepository';
import { computeCustomerAnalytics } from '../services/crmAnalyticsService';
import type { CrmCustomer, CustomerAnalytics } from '../types/crm';

export function CustomersTab() {
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [query, setQuery] = useState('');
  const customerPages = usePagination(customers, query);
  const [selected, setSelected] = useState<{
    c: CrmCustomer;
    analytics: CustomerAnalytics;
    receivables: ReceivableInvoice[];
  } | null>(null);
  const [collectTargetId, setCollectTargetId] = useState<string | null>(null);
  const [collectRupees, setCollectRupees] = useState<string>('');
  const [collectMethod, setCollectMethod] = useState<'cash' | 'upi' | 'card' | 'bank'>('cash');
  const [collectRef, setCollectRef] = useState<string>('');
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    phone: '+91',
    email: '',
    dateOfBirth: '',
    whatsappOptIn: true,
  });
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setCustomers(await searchCustomers(query));
  };

  useEffect(() => {
    void load();
  }, [query]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await createOrUpdateCustomer({
      name: form.name,
      phone: form.phone,
      email: form.email || undefined,
      dateOfBirth: form.dateOfBirth || undefined,
      consent: { whatsappOptIn: form.whatsappOptIn },
    });
    setForm({ name: '', phone: '+91', email: '', dateOfBirth: '', whatsappOptIn: true });
    setMsg('Customer registered & queued for sync');
    await load();
  };

  const openDetails = async (c: CrmCustomer) => {
    const [analytics, localRecs, serverRecs] = await Promise.all([
      computeCustomerAnalytics(c.id),
      localDb.accReceivables.where('customerId').equals(c.id).toArray(),
      apiFetch<ReceivableInvoice[]>(`/api/v1/accounting/receivables?customerId=${encodeURIComponent(c.id)}`).catch(
        () => null,
      ),
    ]);
    const receivables = serverRecs && serverRecs.length > 0 ? serverRecs : localRecs;
    setSelected({ c, analytics, receivables });
    setCollectTargetId(null);
    setErr(null);
  };

  const handleCollectDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !collectTargetId) return;
    const amountPaise = Math.round(Number(collectRupees || 0) * 100);
    try {
      setErr(null);
      const currentInv = selected.receivables.find((r) => r.id === collectTargetId);
      const idempotencyKey = `ui-${collectTargetId}-${amountPaise}-${currentInv?.paidPaise ?? 0}`;
      let collectedServer = false;
      try {
        await apiAction(`/api/v1/accounting/receivables/${collectTargetId}/collect`, {
          method: 'POST',
          body: JSON.stringify({
            amountPaise,
            method: collectMethod,
            reference: collectRef || undefined,
            idempotencyKey,
          }),
        });
        collectedServer = true;
      } catch (apiErr) {
        // If server rejected due to validation (e.g., over-collection), surface error; otherwise fallback offline
        if (apiErr instanceof Error && /exceeds|voided|must be/i.test(apiErr.message)) {
          throw apiErr;
        }
      }
      const localMatch = await localDb.accReceivables.get(collectTargetId);
      if (localMatch || !collectedServer) {
        await recordReceivablePayment(collectTargetId, amountPaise, localDb, {
          method: collectMethod,
          reference: collectRef || undefined,
          idempotencyKey,
        });
      }
      setMsg(`Collected ${formatRupees(amountPaise)} via ${collectMethod.toUpperCase()}`);
      setCollectTargetId(null);
      setCollectRupees('');
      setCollectRef('');
      await openDetails(selected.c);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Unable to record collection');
    }
  };

  const archiveCustomer = async (id: string) => {
    await localDb.crmCustomers.update(id, { status: 'archived', updatedAt: new Date().toISOString() });
    setSelected(null);
    await load();
  };

  return (
    <div className="space-y-4">
      {err && <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{err}</div>}
      {msg && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">{msg}</div>}

      <form onSubmit={handleSave} className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 poswide:grid-cols-5">
        <input
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="Full Name"
          required
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <input
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          placeholder="Phone (+91...)"
          required
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <input
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          placeholder="Email (optional)"
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <DatePicker label="Date of birth"
          value={form.dateOfBirth}
          onChange={(day) => setForm({ ...form, dateOfBirth: day })}
        />
        <button type="submit" className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700">
          <UserPlus className="h-3.5 w-3.5" /> Add Customer
        </button>
      </form>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-7">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by phone, name, code or email..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-orange-500"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 font-semibold uppercase text-slate-400">
                  <th className="py-2">Code</th>
                  <th className="py-2">Name</th>
                  <th className="py-2">Phone</th>
                  <th className="py-2">Tier</th>
                  <th className="py-2 text-right">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerPages.items.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-2 font-mono text-[11px] text-slate-500">{c.customerCode}</td>
                    <td className="py-2 font-bold text-slate-900">{c.name}</td>
                    <td className="py-2 text-slate-600">{c.phone}</td>
                    <td className="py-2 uppercase text-orange-700">{c.tierId?.replace('tier-', '')}</td>
                    <td className="py-2 text-right">
                      <button onClick={() => openDetails(c)} className="rounded border border-slate-200 px-2 py-0.5 font-semibold hover:bg-slate-100">
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination state={customerPages} label="customers" />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5">
          {!selected ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Select a customer to view lifetime analytics, loyalty &amp; wallet.
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">{selected.c.name}</h4>
                  <div className="text-slate-500">{selected.c.phone} · Referral: <strong>{selected.c.referralCode}</strong></div>
                </div>
                <button onClick={() => archiveCustomer(selected.c.id)} className="rounded bg-rose-50 px-2 py-1 font-semibold text-rose-700">
                  Archive
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3">
                <div>LTV: <strong className="num">{formatRupees(selected.analytics.lifetimeValuePaise)}</strong></div>
                <div>Visits: <strong className="num">{selected.analytics.totalOrders}</strong></div>
                <div>AOV: <strong className="num">{formatRupees(selected.analytics.averageOrderValuePaise)}</strong></div>
                <div>Loyalty: <strong className="num">{selected.analytics.loyaltyBalance} pts</strong></div>
                <div>Wallet: <strong className="num">{formatRupees(selected.analytics.walletBalancePaise)}</strong></div>
                <div>Preferred: <strong>{selected.analytics.preferredOrderType ?? 'N/A'}</strong></div>
                <div className="col-span-2">
                  Khata Due:{' '}
                  <strong className="num text-rose-700">
                    {formatRupees(
                      selected.receivables
                        .filter((r) => r.status !== 'void')
                        .reduce((s, r) => s + Math.max(0, r.totalPaise - r.paidPaise), 0),
                    )}
                  </strong>
                </div>
              </div>
              {selected.receivables.filter((r) => r.status !== 'void').length > 0 && (
                <div className="space-y-2 rounded-lg border border-slate-200 p-2.5">
                  <div className="font-bold text-slate-700">Khata / Receivables</div>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto">
                    {selected.receivables
                      .filter((r) => r.status !== 'void')
                      .map((r) => {
                        const due = Math.max(0, r.totalPaise - r.paidPaise);
                        return (
                          <div key={r.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
                            <div>
                              <div className="font-semibold text-slate-800">{r.invoiceNumber}</div>
                              <div className="text-[11px] text-slate-500">
                                Due {formatRupees(due)} / {formatRupees(r.totalPaise)} · {r.status}
                              </div>
                            </div>
                            {due > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCollectTargetId(r.id);
                                  setCollectRupees((due / 100).toFixed(2));
                                }}
                                className="rounded bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                Collect
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                  {collectTargetId && (
                    <form onSubmit={handleCollectDue} className="space-y-1.5 rounded bg-slate-50 p-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          required
                          value={collectRupees}
                          onChange={(e) => setCollectRupees(e.target.value)}
                          placeholder="Amount ₹"
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                        />
                        <SelectDropdown
                          size="sm"
                          ariaLabel="Collection payment method"
                          value={collectMethod}
                          onChange={(val) => setCollectMethod(val as 'cash' | 'upi' | 'card' | 'bank')}
                          options={[
                            { value: 'cash', label: 'Cash' },
                            { value: 'upi', label: 'UPI' },
                            { value: 'card', label: 'Card' },
                            { value: 'bank', label: 'Bank' },
                          ]}
                        />
                      </div>
                      <input
                        value={collectRef}
                        onChange={(e) => setCollectRef(e.target.value)}
                        placeholder="Reference # (optional)"
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCollectTargetId(null)}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                        >
                          Cancel
                        </button>
                        <button type="submit" className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">
                          Confirm Collection
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
              {selected.analytics.favoriteProducts.length > 0 && (
                <div>
                  <div className="font-bold text-slate-700">Favorite Items</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {selected.analytics.favoriteProducts.map((p) => (
                      <span key={p.name} className="rounded bg-slate-100 px-2 py-0.5">
                        {p.name} ({p.count})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
