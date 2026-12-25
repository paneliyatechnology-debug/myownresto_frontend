import { initialPanel } from '../routes/panel';
import {usePlanFeature} from '../PlanFeatures';
import { PageMark } from '../components/ui/PageMark';
import { BusinessType } from '../modules/multiOutlet/components/BusinessType';
import { SectionNav } from '../components/ui/SectionNav';
import { ChartPie, Storefront, ArrowsLeftRight, Desktop, ClockCounterClockwise } from '@phosphor-icons/react';
import {
  ArrowsLeftRight as ArrowRightLeft,
  Buildings as Building2,
  Monitor,
  Plus,
  ShieldCheck,
  Storefront as Store,
} from '@phosphor-icons/react';
import React, { useEffect, useState } from 'react';
import { apiFetch, formatRupees, getSessionUser } from '../api/client';
import { cacheServerOutlets, type ServerOutlet } from '../modules/multiOutlet/services/outletCache';
import { getConsolidatedDashboardReport, type OutletPerformanceRow } from '../modules/multiOutlet/services/centralReportsService';
import type {
  Brand,
  MultiOutletTransfer,
  Outlet,
  OutletAuditLog,
  OutletTerminal,
  OutletType,
} from '../modules/multiOutlet/types/multiOutlet';


type MoTab = 'dashboard' | 'outlets' | 'transfers' | 'terminals' | 'audit';

type Ingredient = { id: string; name: string; unit: string; balance: number };
type Overview = { byOutlet: OutletPerformanceRow[]; pendingTransfers: number };
type Hierarchy = { brands: Brand[]; outlets: ServerOutlet[]; terminals: OutletTerminal[] };

export function MultiOutletPage() {
  const [tab, setTab] = useState<MoTab>(() => initialPanel('dashboard',['outlets','transfers','terminals','audit']));
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [saving, setSaving] = useState(false);
  const [brands, setBrands] = useState<Brand[]>([]);
  const canTransfer = usePlanFeature('inventory') && getSessionUser()?.permissions.includes('manage_stock');
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [transfers, setTransfers] = useState<MultiOutletTransfer[]>([]);
  const [terminals, setTerminals] = useState<OutletTerminal[]>([]);
  const [audits, setAudits] = useState<OutletAuditLog[]>([]);
  const [report, setReport] = useState<Awaited<ReturnType<typeof getConsolidatedDashboardReport>> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [brandName, setBrandName] = useState('');
  const [outletForm, setOutletForm] = useState({
    brandId: '',
    outletCode: '',
    name: '',
    outletType: 'dine_in' as OutletType,
    city: '',
  });
  const [termForm, setTermForm] = useState({ outletId: '', terminalCode: '', name: '' });
  const [trForm, setTrForm] = useState({
    sourceOutletId: '',
    destinationOutletId: '',
    ingredientId: '',
    qty: '',
  });

  const selectedItem = ingredients.find((i) => i.id === trForm.ingredientId);
  const [loadedHierarchy, setLoadedHierarchy] = useState(false);
  const tenantId = getSessionUser()?.tenantId;

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      setErr(null);
      if (tab === 'dashboard') {
        if (!navigator.onLine) {
          const cached = await getConsolidatedDashboardReport({ tenantId });
          if (!stopped) setReport(cached);
          return;
        }
        const { byOutlet, pendingTransfers } = await apiFetch<Overview>('/api/v1/multi-outlet/reports/consolidated');
        const sum = (key: 'orderCount' | 'grossSalesPaise' | 'netSalesPaise' | 'gstPaise' | 'expensesPaise' | 'netProfitPaise') =>
          byOutlet.reduce((total, row) => total + row[key], 0);
        if (!stopped) setReport({
          outletRows: byOutlet,
          consolidated: {
            totalOutlets: byOutlet.length, totalOrders: sum('orderCount'), pendingTransfers,
            grossSalesPaise: sum('grossSalesPaise'), netSalesPaise: sum('netSalesPaise'), gstPaise: sum('gstPaise'),
            expensesPaise: sum('expensesPaise'), netProfitPaise: sum('netProfitPaise'),
          },
        });
        return;
      }
      if (tab === 'audit') {
        const logs = await apiFetch<OutletAuditLog[]>('/api/v1/multi-outlet/audit-logs');
        if (!stopped) setAudits(logs);
        return;
      }
      const [hierarchy, stock] = await Promise.all([
        loadedHierarchy ? null : apiFetch<Hierarchy>('/api/v1/multi-outlet/hierarchy'),
        tab === 'transfers' ? apiFetch<MultiOutletTransfer[]>('/api/v1/multi-outlet/transfers') : null,
      ]);
      if (stopped) return;
      if (stock) setTransfers(stock);
      if (!hierarchy) return;
      const rows = await cacheServerOutlets(hierarchy.outlets, tenantId);
      if (stopped) return;
      setLoadedHierarchy(true);
      setOutlets(rows);
      setBrands(hierarchy.brands);
      setTerminals(hierarchy.terminals);
      const active = rows.filter((o) => o.status === 'active');
      setTermForm((f) => ({ ...f, outletId: active[0]?.id || '' }));
      setTrForm((f) => ({ ...f, sourceOutletId: active[0]?.id || '', destinationOutletId: active[1]?.id || '' }));
    };
    void load().catch((e) => { if (!stopped) setErr(e.message); });
    return () => { stopped = true; };
  }, [tab, tenantId]);

  useEffect(() => {
    if (tab !== 'transfers' || !trForm.sourceOutletId) return;
    let stopped = false;
    setIngredients([]);
    void apiFetch<Ingredient[]>('/api/v1/inventory/ingredients?outletId=' + encodeURIComponent(trForm.sourceOutletId))
      .then((items) => { if (!stopped) setIngredients(items); })
      .catch((e) => { if (!stopped) setErr(e.message); });
    return () => { stopped = true; };
  }, [tab, trForm.sourceOutletId]);

  const save = async (work: () => Promise<void>, message: string) => {
    if (saving) return;
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await work();
      setMsg(message);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save changes');
    } finally {
      setSaving(false);
    }
  };

  const handleAddBrand = (e: React.FormEvent) => {
    e.preventDefault();
    void save(async () => {
      const brand = await apiFetch<Brand>('/api/v1/multi-outlet/brands', {
        method: 'POST', body: JSON.stringify({ name: brandName.trim() }),
      });
      setBrands((rows) => [...rows, brand]);
      setOutletForm((f) => ({ ...f, brandId: brand.id }));
      setBrandName('');
    }, 'Brand created');
  };

  const handleAddOutlet = (e: React.FormEvent) => {
    e.preventDefault();
    void save(async () => {
      const { name, outletCode, outletType, city, brandId } = outletForm;
      const created = await apiFetch<ServerOutlet>('/api/v1/outlets', {
        method: 'POST', body: JSON.stringify({
          name: name.trim(), code: outletCode.trim().toUpperCase(), city, outletType, brandId: brandId || undefined,
        }),
      });
      const [row] = await cacheServerOutlets([created], tenantId);
      setOutlets((rows) => [...rows, row]);
      setOutletForm({ ...outletForm, outletCode: '', name: '', city: '' });
      setTrForm((f) => ({ ...f, destinationOutletId: f.destinationOutletId || row.id }));
    }, 'Outlet created');
  };

  const toggleOutlet = (row: Outlet) => save(async () => {
    const updated = await apiFetch<ServerOutlet>('/api/v1/outlets/' + row.id, {
      method: 'PATCH', body: JSON.stringify({ isActive: row.status !== 'active' }),
    });
    const [next] = await cacheServerOutlets([updated], tenantId);
    setOutlets((rows) => rows.map((o) => o.id === row.id ? next : o));
  }, 'Outlet updated');

  const handleCreateTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    void save(async () => {
      if (!selectedItem) throw new Error('Select an ingredient from the source outlet');
      const created = await apiFetch<MultiOutletTransfer>('/api/v1/multi-outlet/transfers', {
        method: 'POST', body: JSON.stringify({
          sourceOutletId: trForm.sourceOutletId, destinationOutletId: trForm.destinationOutletId,
          lines: [{ ingredientId: selectedItem.id, requestedQty: Number(trForm.qty) }],
        }),
      });
      setTransfers((rows) => [created, ...rows]);
      setTrForm((f) => ({ ...f, qty: '' }));
    }, 'Draft stock transfer created');
  };

  const transition = (id: string, action: string) => save(async () => {
    const updated = await apiFetch<MultiOutletTransfer>('/api/v1/multi-outlet/transfers/' + id + '/' + action, { method: 'POST' });
    setTransfers((rows) => rows.map((row) => row.id === id ? updated : row));
    if ((action === 'dispatch' && updated.sourceOutletId === trForm.sourceOutletId) ||
        (action === 'receive' && updated.destinationOutletId === trForm.sourceOutletId)) {
      setIngredients(await apiFetch<Ingredient[]>('/api/v1/inventory/ingredients?outletId=' + trForm.sourceOutletId));
    }
  }, 'Transfer updated');

  const handleAddTerminal = (e: React.FormEvent) => {
    e.preventDefault();
    void save(async () => {
      const terminal = await apiFetch<OutletTerminal>('/api/v1/multi-outlet/terminals', {
        method: 'POST', body: JSON.stringify(termForm),
      });
      setTerminals((rows) => [...rows, terminal]);
      setTermForm({ ...termForm, terminalCode: '', name: '' });
    }, 'POS terminal registered');
  };

  return (
    <div className="space-y-4">
      <header className="page-heading"><div><PageMark /><h2>Multi-outlet HQ</h2><p>Compare branches and manage transfers, terminals and activity.</p></div></header>
      <div className="section-layout">
        <SectionNav label="Outlet sections" current={tab} onSelect={(id) => setTab(id)} items={[
          { id: 'dashboard', label: 'Overview', icon: ChartPie },
          { id: 'outlets', label: 'Outlets & brands', icon: Storefront },
          ...(canTransfer ? [{ id: 'transfers' as const, label: 'Stock transfers', icon: ArrowsLeftRight }] : []),
          { id: 'terminals', label: 'POS terminals', icon: Desktop },
          { id: 'audit', label: 'Audit trail', icon: ClockCounterClockwise },
        ] as const} />
        <div className="section-content space-y-4">
      {err && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{err}</div>}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">{msg}</div>}

      {tab === 'dashboard' && report && (
        <div className="space-y-4">
          <div className="metric-strip">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Active Outlets</div>
              <div className="num mt-1 text-xl font-extrabold">{report.consolidated.totalOutlets}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Consolidated Net Sales</div>
              <div className="num mt-1 text-xl font-extrabold text-slate-900">{formatRupees(report.consolidated.netSalesPaise)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Total GST</div>
              <div className="num mt-1 text-xl font-extrabold">{formatRupees(report.consolidated.gstPaise)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Consolidated Profit</div>
              <div className="num mt-1 text-xl font-extrabold text-emerald-600">{formatRupees(report.consolidated.netProfitPaise)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">Pending Transfers</div>
              <div className="num mt-1 text-xl font-extrabold text-orange-600">{report.consolidated.pendingTransfers}</div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-sm font-bold text-slate-900">Outlet Performance Comparison</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 font-semibold uppercase text-slate-400">
                    <th className="py-2">Outlet</th>
                    <th className="py-2">Orders</th>
                    <th className="py-2">Net Sales</th>
                    <th className="py-2">GST</th>
                    <th className="py-2">Expenses</th>
                    <th className="py-2">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.outletRows.map((r) => (
                    <tr key={r.outletId}>
                      <td className="py-2.5 font-bold text-slate-900">{r.outletName} ({r.outletCode})</td>
                      <td className="num py-2.5">{r.orderCount}</td>
                      <td className="num py-2.5 font-semibold">{formatRupees(r.netSalesPaise)}</td>
                      <td className="num py-2.5">{formatRupees(r.gstPaise)}</td>
                      <td className="num py-2.5 text-rose-600">{formatRupees(r.expensesPaise)}</td>
                      <td className="num py-2.5 font-bold text-emerald-600">{formatRupees(r.netProfitPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'outlets' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <form onSubmit={handleAddBrand} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Building2 className="h-4 w-4 text-orange-600" /> Brands ({brands.length})
              </h3>
              <div className="flex gap-2">
                <input value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="New Brand Name" required className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5" />
                <button disabled={saving} type="submit" className="rounded-lg bg-slate-900 px-3.5 py-1.5 font-bold text-white">Add Brand</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {brands.map((b) => <span key={b.id} className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold">{b.name}</span>)}
              </div>
            </form>

            <form onSubmit={handleAddOutlet} className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Store className="h-4 w-4 text-orange-600" /> Create Outlet
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Outlet Name *</span>
                  <input value={outletForm.name} onChange={(e) => setOutletForm({ ...outletForm, name: e.target.value })} placeholder="Outlet Name" required className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Outlet Code *</span>
                  <input value={outletForm.outletCode} onChange={(e) => setOutletForm({ ...outletForm, outletCode: e.target.value })} placeholder="Code (e.g. SG-KOR)" required className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 uppercase" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Brand</span>
                  <select value={outletForm.brandId} onChange={(e) => setOutletForm({ ...outletForm, brandId: e.target.value })} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                    <option value="">Independent outlet</option>
                    {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </label>
                <BusinessType value={outletForm.outletType} onChange={outletType => setOutletForm({ ...outletForm, outletType })} />
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">City</span>
                  <input value={outletForm.city} onChange={(e) => setOutletForm({ ...outletForm, city: e.target.value })} placeholder="City" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                </label>
                <div className="flex items-end">
                  <button disabled={saving} type="submit" className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-600 py-2 font-bold text-white">
                    <Plus className="h-3.5 w-3.5" /> Create Outlet
                  </button>
                </div>
              </div>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 font-semibold uppercase text-slate-400">
                    <th className="py-2">Code</th>
                    <th className="py-2">Outlet Name</th>
                    <th className="py-2">Type</th>
                    <th className="py-2">City</th>
                    <th className="py-2">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {outlets.map((o) => (
                    <tr key={o.id}>
                      <td className="py-2.5 font-mono font-bold">{o.outletCode}</td>
                      <td className="py-2.5 font-bold text-slate-900">{o.name}</td>
                      <td className="py-2.5 uppercase text-slate-500">{o.outletType}</td>
                      <td className="py-2.5">{o.city || '-'}</td>
                      <td className="py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${o.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                          {o.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          disabled={saving} onClick={() => void toggleOutlet(o)}
                          className="rounded border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-50"
                        >
                          {o.status === 'active' ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'transfers' && (
        <div className="space-y-4 text-xs">
          {outlets.filter(o => o.status === 'active').length < 2 &&
            <p role="status">Add a second active outlet under Outlets &amp; brands to transfer stock.</p>}
          <form onSubmit={handleCreateTransfer} className="grid items-end gap-2.5 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 poswide:grid-cols-5">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">From Outlet</span>
              <select value={trForm.sourceOutletId} onChange={(e) => setTrForm({ ...trForm, sourceOutletId: e.target.value, destinationOutletId: trForm.destinationOutletId === e.target.value ? '' : trForm.destinationOutletId, ingredientId: '' })} className="w-full rounded-lg border border-slate-200 px-2 py-1.5">
                {outlets.filter((o) => o.status === 'active').map((o) => <option key={o.id} value={o.id}>{o.name} ({o.outletCode})</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">To Outlet</span>
              <select value={trForm.destinationOutletId} onChange={(e) => setTrForm({ ...trForm, destinationOutletId: e.target.value })} className="w-full rounded-lg border border-slate-200 px-2 py-1.5">
                <option value="">Select destination</option>
                {outlets.filter((o) => o.status === 'active' && o.id !== trForm.sourceOutletId).map((o) => <option key={o.id} value={o.id}>{o.name} ({o.outletCode})</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Item / Ingredient</span>
              <select required value={trForm.ingredientId} onChange={(e) => setTrForm({ ...trForm, ingredientId: e.target.value })} className="w-full rounded-lg border border-slate-200 px-2 py-1.5">
                <option value="">{ingredients.length ? 'Select item' : 'No stock items'}</option>
                {ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.balance} {i.unit})</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Quantity {selectedItem && '(' + selectedItem.unit + ')'}</span>
              <input type="number" value={trForm.qty} onChange={(e) => setTrForm({ ...trForm, qty: e.target.value })} min={1} step={1} required placeholder="Qty" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
            </label>
            <button disabled={saving || !trForm.destinationOutletId || trForm.destinationOutletId === trForm.sourceOutletId || !selectedItem || !(Number(trForm.qty) > 0)} type="submit" className="inline-flex h-[34px] items-center justify-center gap-1 rounded-lg bg-slate-900 font-bold text-white">
              <ArrowRightLeft className="h-3.5 w-3.5" /> Create Transfer
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            {transfers.map((tr) => (
              <div key={tr.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3">
                <div>
                  <strong>{tr.transferNumber}</strong> · {tr.lines.map((l) => `${l.ingredientName} (${l.requestedQty}${l.unit})`).join(', ')}
                  <span className="ml-2 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold uppercase text-orange-800">{tr.status}</span>
                </div>
                <div className="flex gap-1.5">
                  {tr.status === 'draft' && (
                    <button disabled={saving} onClick={() => void transition(tr.id, 'submit')} className="rounded bg-slate-900 px-2.5 py-1 font-bold text-white">Submit</button>
                  )}
                  {tr.status === 'submitted' && (
                    <button disabled={saving} onClick={() => void transition(tr.id, 'approve')} className="rounded bg-blue-600 px-2.5 py-1 font-bold text-white">Approve</button>
                  )}
                  {tr.status === 'approved' && (
                    <button disabled={saving} onClick={() => void transition(tr.id, 'dispatch')} className="rounded bg-amber-600 px-2.5 py-1 font-bold text-white">Dispatch</button>
                  )}
                  {tr.status === 'dispatched' && (
                    <button disabled={saving} onClick={() => void transition(tr.id, 'receive')} className="rounded bg-emerald-600 px-2.5 py-1 font-bold text-white">Receive</button>
                  )}
                  {tr.status === 'received' && (
                    <button disabled={saving} onClick={() => void transition(tr.id, 'reconcile')} className="rounded bg-slate-800 px-2.5 py-1 font-bold text-white">Reconcile</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'terminals' && (
        <div className="space-y-4 text-xs">
          <form onSubmit={handleAddTerminal} className="grid items-end gap-2.5 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 poswide:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Outlet</span>
              <select value={termForm.outletId} onChange={(e) => setTermForm({ ...termForm, outletId: e.target.value })} className="w-full rounded-lg border border-slate-200 px-2 py-1.5">
                {outlets.filter((o) => o.status === 'active').map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Terminal Code *</span>
              <input value={termForm.terminalCode} onChange={(e) => setTermForm({ ...termForm, terminalCode: e.target.value })} placeholder="POS-02" required className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 uppercase" />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Register Name *</span>
              <input value={termForm.name} onChange={(e) => setTermForm({ ...termForm, name: e.target.value })} placeholder="Register Name" required className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
            </label>
            <button disabled={saving} type="submit" className="inline-flex h-[34px] items-center justify-center gap-1 rounded-lg bg-slate-900 font-bold text-white">
              <Monitor className="h-3.5 w-3.5" /> Register Terminal
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            {terminals.map((t) => (
              <div key={t.id} className="flex justify-between border-b border-slate-100 py-2">
                <span><strong>{t.terminalCode}</strong> · {t.name}</span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-700">{t.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-orange-600" /> Multi-Outlet Audit Logs ({audits.length})
          </h3>
          {audits.map((a) => (
            <div key={a.id} className="flex justify-between border-b border-slate-100 py-1.5">
              <span><strong>{a.action}</strong> ({a.entityType}) · User: {a.userId}</span>
              <span className="text-slate-400">{new Date(a.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
