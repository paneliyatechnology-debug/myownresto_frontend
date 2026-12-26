import { initialPanel } from '../routes/panel';
import { AppDownloads } from '../components/AppDownloads';
import { PageMark } from '../components/ui/PageMark';
import { useBusiness } from '../modules/multiOutlet/services/businessView';
import { BusinessType } from '../modules/multiOutlet/components/BusinessType';
import { businessTypes } from '../modules/multiOutlet/services/serviceProfiles';
import type { OutletType } from '../modules/multiOutlet/types/multiOutlet';
import { cacheServerOutlets } from '../modules/multiOutlet/services/outletCache';
import { SectionNav } from '../components/ui/SectionNav';
import {
  PencilSimple as Edit3,
  Plus,
  Power,
  MagnifyingGlass as Search,
  Storefront as Store,
  Users,
  X,
} from '@phosphor-icons/react';
import React, { useEffect, useState } from 'react';
import { activeOutletId, apiAction, apiFetch, getSessionUser } from '../api/client';
import { RazorpaySettingsPanel } from '../components/RazorpaySettingsPanel';
import { FieldLabel } from '../components/FormField';
import { PrinterSettingsPanel } from '../components/PrinterSettingsPanel';
import { OfflineSettingsPanel } from '../components/OfflineSettingsPanel';
import { Pagination, usePagination } from '../components/Pagination';
import { confirmAction } from '../utils/sweetAlert';

interface Outlet {
  outletType?: OutletType;
  id: string;
  name: string;
  code: string;
  address: string | null;
  isActive: boolean;
}

interface StaffUser {
  email?: string | null;
  id: string;
  name: string;
  phone: string | null;
  isActive: boolean;
  outletId: string;
  role: string | null;
}

interface AuditLog {
  id: string;
  action: string;
  resource?: string;
  resourceId?: string | null;
  userId?: string | null;
  outletId?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

function formatAuditSentence(
  log: AuditLog,
  staffMap: Map<string, StaffUser>,
  outletMap: Map<string, Outlet>,
): { sentence: string; category: string; tone: string } {
  const actor = (log.userId && staffMap.get(log.userId)?.name) || 'Staff';
  const outlet = log.outletId ? outletMap.get(log.outletId) : undefined;
  const outletText = outlet ? ` at ${outlet.name}` : '';
  const meta = log.metadata || {};

  const itemName = typeof meta.name === 'string' ? meta.name : typeof meta.itemName === 'string' ? meta.itemName : '';
  const orderNo = typeof meta.orderNumber === 'string' ? meta.orderNumber : '';
  const amountPaise = typeof meta.amountPaise === 'number' ? meta.amountPaise : typeof meta.totalPaise === 'number' ? meta.totalPaise : null;
  const amountText = amountPaise !== null ? ` (₹${(amountPaise / 100).toFixed(2)})` : '';
  const methodText = typeof meta.method === 'string' ? ` via ${meta.method.toUpperCase()}` : '';
  const reasonText = typeof meta.reason === 'string' && meta.reason ? ` — "${meta.reason}"` : '';

  const [domain = 'system', verbRaw = log.action] = log.action.split('.');
  const category = domain.charAt(0).toUpperCase() + domain.slice(1);

  const verbMap: Record<string, string> = {
    'menu.item_created': `${actor} created menu item${itemName ? ` "${itemName}"` : ''}${amountText}${outletText}.`,
    'menu.item_updated': `${actor} updated menu item${itemName ? ` "${itemName}"` : ''}${outletText}.`,
    'menu.item_deleted': `${actor} deleted menu item${itemName ? ` "${itemName}"` : ''}${outletText}.`,
    'menu.category_created': `${actor} added menu category${itemName ? ` "${itemName}"` : ''}${outletText}.`,
    'order.created': `${actor} created order${orderNo ? ` ${orderNo}` : ''}${amountText}${outletText}.`,
    'order.settled': `${actor} settled order${orderNo ? ` ${orderNo}` : ''}${amountText}${outletText}.`,
    'order.voided': `${actor} voided order${orderNo ? ` ${orderNo}` : ''}${reasonText}${outletText}.`,
    'payment.captured': `${actor} captured payment${amountText}${methodText}${orderNo ? ` for ${orderNo}` : ''}${outletText}.`,
    'payment.refunded': `${actor} issued refund${amountText}${orderNo ? ` for ${orderNo}` : ''}${reasonText}${outletText}.`,
    'kot.created': `${actor} sent Kitchen Order Ticket${orderNo ? ` for ${orderNo}` : ''}${outletText}.`,
    'auth.login': `${actor} signed in to POS${outletText}.`,
    'outlet.created': `${actor} created outlet${itemName ? ` "${itemName}"` : ''}.`,
    'staff.created': `${actor} added staff member${itemName ? ` "${itemName}"` : ''}${outletText}.`,
  };

  const sentence =
    verbMap[log.action] ||
    `${actor} performed ${verbRaw.replace(/_/g, ' ')} on ${(log.resource || domain).replace(/_/g, ' ')}${
      itemName ? ` "${itemName}"` : orderNo ? ` ${orderNo}` : ''
    }${amountText}${outletText}.`;

  const tone =
    log.action.includes('void') || log.action.includes('delete') || log.action.includes('refund')
      ? 'bg-[#FEE4E2] text-[#912018]'
      : log.action.includes('payment') || log.action.includes('settled') || log.action.includes('create')
      ? 'bg-[#E6F4EA] text-[#137333]'
      : 'bg-[#EBF4FF] text-[#004C99]';

  return { sentence, category, tone };
}

export function SettingsPage({ section = 'settings' }: { section?: 'settings' | 'staff' }) {
  const biz = useBusiness();
  const [panel, setPanel] = useState<'outlets' | 'sync' | 'payment' | 'printers' | 'audit' | 'downloads'>(() => {
    const staff=getSessionUser();
    const requested=initialPanel('outlets',['printers','payment','audit','downloads']);
    if(requested==='payment' && staff?.role!=='owner')return 'outlets';
    if(requested==='printers' && !staff?.permissions.includes('manage_devices'))return 'outlets';
    if(requested==='audit' && !staff?.permissions.includes('view_audit_logs'))return 'outlets';
    return requested;
  });
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [outletForm, setOutletForm] = useState({ name: '', code: '', address: '', outletType: 'dine_in' as OutletType });
  const [staffForm, setStaffForm] = useState({
    outletId: '',
    name: '',
    phone: '', email: '',
    role: 'cashier',
    pin: '',
  });
  const [showNewOutlet, setShowNewOutlet] = useState(false);
  const [pendingType, setPendingType] = useState<OutletType>();
  const [savingOutlet, setSavingOutlet] = useState(false);
  const [editingOutlet, setEditingOutlet] = useState<Outlet | null>(null);
  const [editingStaff, setEditingStaff] = useState<StaffUser | null>(null);
  const [resetPinStaff, setResetPinStaff] = useState('');
  const [resetPin, setResetPin] = useState('');
  const [showStaffForm, setShowStaffForm] = useState(false);
  const [staffSearch, setStaffSearch] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);
  const user = getSessionUser();
  const currentId = activeOutletId(user);
  const current = outlets.find(o => o.id === currentId);
  // Keep the outlet editor and the saved type in sync with the sidebar in other tabs.
  useEffect(() => {
    setPendingType(undefined);
    setOutlets(rows => rows.map(row => row.id === currentId ? { ...row, outletType: biz.type } : row));
  }, [currentId, biz.type]);
  const devices=user?.permissions.includes('manage_devices');
  const audit=user?.permissions.includes('view_audit_logs');
  const canEdit = user?.permissions.includes('manage_outlets');
  const staffPages = usePagination(staff.filter((s) => `${s.name} ${s.phone || ''} ${s.email || ''} ${s.role || ''}`.toLowerCase().includes(staffSearch.trim().toLowerCase())), staffSearch);

  const load = async () => {
    try {
      setErr(null);
      const [o, s] = await Promise.all([
        apiFetch<Outlet[]>('/api/v1/outlets'),
        section === 'staff' ? apiFetch<StaffUser[]>('/api/v1/staff') : Promise.resolve([]),
      ]);
      setOutlets(o);
      if (user) await cacheServerOutlets(o, user.tenantId);
      setStaff(s);
      if (o.length > 0 && !staffForm.outletId) {
        setStaffForm((f) => ({ ...f, outletId: o[0].id }));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load settings');
    }
  };

  useEffect(() => {
    void load();
  }, [section]);

  useEffect(() => {
    if (!audit || panel !== 'audit') return;
    let cancelled = false;
    void Promise.all([
      apiFetch<AuditLog[]>('/api/v1/audit-logs'),
      apiFetch<StaffUser[]>('/api/v1/staff').catch(() => []),
    ]).then(([logs, members]) => {
      if (!cancelled) {
        setAuditLogs(logs);
        setStaff(members);
      }
    }).catch((error) => {
      if (!cancelled) setErr(error instanceof Error ? error.message : 'Failed to load activity');
    });
    return () => { cancelled = true; };
  }, [panel,audit]);

  const addOutlet = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      await apiAction('/api/v1/outlets', { method: 'POST', body: JSON.stringify(outletForm) });
      setOutletForm({ name: '', code: '', address: '', outletType: 'dine_in' as OutletType });
      setShowNewOutlet(false);
      setMsg('Outlet created');
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not create outlet'); }
  };

  const addStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      await apiAction('/api/v1/staff', { method: 'POST', body: JSON.stringify({ ...staffForm, phone: staffForm.phone.replace(/[\s()-]/g, '') }) });
      setStaffForm((f) => ({ ...f, name: '', phone: '', email: '', pin: '' }));
      setShowStaffForm(false);
      setMsg('Staff member added');
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not add staff member'); }
  };

  const saveOutlet = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = editingOutlet || current;
    if (!user || !target || savingOutlet || !canEdit || (!editingOutlet && !pendingType)) return;
    setSavingOutlet(true);
    setErr(null);
    setMsg(null);
    try {
      const original = outlets.find(row => row.id === target.id);
      const changes = editingOutlet ? {
        ...(editingOutlet.outletType !== original?.outletType && { outletType: editingOutlet.outletType }),
        name: editingOutlet.name.trim(),
        code: editingOutlet.code.trim(),
        address: editingOutlet.address?.trim() ?? '',
      } : { outletType: pendingType };
      await apiAction('/api/v1/outlets/' + target.id, {
        method: 'PATCH', body: JSON.stringify(changes),
      });
      const saved = { ...(original ?? target), ...changes };
      // Publish the confirmed record to the same live query used by the sidebar and POS.
      await cacheServerOutlets([saved], user.tenantId);
      setOutlets(rows => rows.map(row => row.id === saved.id ? saved : row));
      if (saved.id === current?.id) setPendingType(undefined);
      setEditingOutlet(null);
      setMsg(saved.name + ' saved · ' + businessTypes[saved.outletType ?? 'dine_in']);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not update outlet');
    } finally {
      setSavingOutlet(false);
    }
  };

  const saveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) return;
    try {
      setErr(null);
      setSavingStaff(true);
      const original = staff.find((s) => s.id === editingStaff.id);
      const roleChanged = editingStaff.role && editingStaff.role !== original?.role;
      await apiAction(`/api/v1/staff/${editingStaff.id}`, { method: 'PATCH', body: JSON.stringify({ name: editingStaff.name.trim(), email: editingStaff.email?.trim() || null, phone: editingStaff.phone?.replace(/[\s()-]/g, '') || undefined, outletId: editingStaff.outletId, ...(roleChanged ? { role: editingStaff.role } : {}) }) });
      setEditingStaff(null); setMsg(roleChanged ? 'Staff role updated. Connected sessions will refresh automatically.' : 'Staff member updated'); await load();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not update staff member'); }
    finally { setSavingStaff(false); }
  };

  const resetStaffPin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      await apiAction(`/api/v1/staff/${resetPinStaff}`, { method: 'PATCH', body: JSON.stringify({ pin: resetPin }) });
      setResetPin('');
      setResetPinStaff('');
      setMsg('Staff PIN updated');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not update PIN'); }
  };

  const deactivateOutlet = async (outlet: Outlet) => {
    const ok = await confirmAction({
      title: `Deactivate ${outlet.name}?`,
      text: 'Historic sales and accounting records will be retained.',
      confirmText: 'Deactivate Outlet',
    });
    if (!ok) return;
    try { await apiAction(`/api/v1/outlets/${outlet.id}`, { method: 'DELETE' }); setMsg('Outlet deactivated'); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not deactivate outlet'); }
  };

  const deactivateStaff = async (member: StaffUser) => {
    const ok = await confirmAction({
      title: `Deactivate ${member.name}?`,
      text: 'They will no longer be able to sign in with their PIN or phone.',
      confirmText: 'Deactivate Staff',
    });
    if (!ok) return;
    try { await apiAction(`/api/v1/staff/${member.id}`, { method: 'DELETE' }); setMsg('Staff member deactivated'); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not deactivate staff member'); }
  };

  return (
    <div className="space-y-5">
      <header className="page-heading">
        <div><PageMark /><h2>{section === 'staff' ? biz.label('staff', 'Your team') : biz.label('settings', 'Outlet settings')}</h2>
          <p>{section === 'staff' ? `${staff.filter((person) => person.isActive).length} active · ${staff.length} team members` : 'Branches, device sync, payments and activity.'}</p>
        </div>
        {section === 'staff' && <button type="button" onClick={() => setShowStaffForm((v) => !v)} className="app-primary">
          <Plus size={17} />{showStaffForm ? 'Close form' : 'Add staff member'}
        </button>}
      </header>
      {err && <div role="alert" className="rounded-[16px] border border-[#FEE4E2] bg-[#FEE4E2]/70 px-4 py-2.5 text-sm font-medium text-[#D92D20]">{err}</div>}
      {msg && <div role="status" className="rounded-[16px] border border-[#E6F4EA] bg-[#E6F4EA]/80 px-4 py-2.5 text-sm font-medium text-[#137333]">{msg}</div>}

      <div className={section === 'settings' ? 'section-layout' : ''}>
        {section === 'settings' && (
          <SectionNav label="Settings sections" current={panel} onSelect={setPanel}
            items={[
              { id: 'outlets', label: 'Outlets', badge: outlets.length },
              { id: 'downloads', label: 'Downloads' },
              ...(devices?[{ id: 'sync' as const, label: 'Devices & sync' },
              { id: 'printers' as const, label: 'Printers' }]:[]),
              ...(user?.role === 'owner' ? [{ id: 'payment' as const, label: 'Payments' }] : []),
              ...(audit?[{ id: 'audit' as const, label: 'Activity log' }]:[]),
            ] as const} />
        )}
        <div className="section-content">
        {section === 'settings' && panel === 'downloads' && <AppDownloads />}
        {section === 'settings' && devices && panel === 'printers' && (
          <PrinterSettingsPanel key={activeOutletId(user)} outlet={outlets.find(o => o.id === activeOutletId(user))?.name} />
        )}
        {section === 'settings' && devices && panel === 'sync' && <OfflineSettingsPanel />}
        {section === 'settings' && user?.role === 'owner' && panel === 'payment' && <RazorpaySettingsPanel key={currentId} outlet={outlets.find(o => o.id === currentId)?.name} />}
        {section === 'settings' && panel === 'outlets' && (
        <section className="ios-card space-y-4 rounded-[22px] border border-[#E5E5EA] p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EBF4FF] text-[#0066CC]">
              <Store className="h-4 w-4" />
            </span>
            <h3 className="text-sm font-bold text-[#1C1C1E]">Outlets ({outlets.length})</h3>
          </div>
          {current && canEdit && <form onSubmit={saveOutlet} className="space-y-3 rounded-2xl border border-[#cfdfd5] bg-[#f6faf6] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold">{current.name}</h4>
              <span className="text-xs font-semibold text-[#26614d]">Current outlet · {current.code}</span>
            </div>
            <fieldset disabled={savingOutlet} className="min-w-0">
              <BusinessType value={pendingType ?? current.outletType} onChange={type => {
                setPendingType(type);
                setMsg(null);
                setErr(null);
              }} />
            </fieldset>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">Saving updates navigation and billing for this outlet.</p>
              <button type="submit" className="app-primary" disabled={savingOutlet || !pendingType || pendingType === current.outletType}>
                {savingOutlet ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>}
          {canEdit && <button type="button" className="app-secondary" aria-expanded={showNewOutlet}
            onClick={() => setShowNewOutlet(!showNewOutlet)}>
            {showNewOutlet ? 'Close new outlet form' : '+ Add Outlet'}
          </button>}
          {canEdit && showNewOutlet && <form onSubmit={addOutlet} className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <FieldLabel label="Outlet Name" required>
                <input
                  value={outletForm.name}
                  onChange={(e) => setOutletForm({ ...outletForm, name: e.target.value })}
                  placeholder="e.g. Indiranagar Branch"
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none transition focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
              <FieldLabel label="Outlet Code" required>
                <input
                  value={outletForm.code}
                  onChange={(e) => setOutletForm({ ...outletForm, code: e.target.value })}
                  placeholder="e.g. SG-HSR"
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none transition focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
            </div>
            <BusinessType value={outletForm.outletType} onChange={outletType => setOutletForm({ ...outletForm, outletType })} />
            <FieldLabel label="Address">
              <input
                value={outletForm.address}
                onChange={(e) => setOutletForm({ ...outletForm, address: e.target.value })}
                placeholder="Street, City"
                className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none transition focus:border-[#0066CC] focus:bg-white"
              />
            </FieldLabel>
            <button type="submit" className="rounded-full bg-[#0066CC] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0052A3]">
              Create outlet
            </button>
          </form>}

          <div className="team-grid">
            {outlets.map((o) => (
              <div key={o.id} className="team-card text-sm">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#1C1C1E]">{o.name}</div>
                  <div className="my-1 text-xs text-[#36614d]">{businessTypes[o.outletType ?? 'dine_in']}</div>
                  <span className="rounded-full bg-[#F2F2F7] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#48484A]">{o.code}</span>
                </div>
                {canEdit && <div className="flex shrink-0 gap-1.5">
                  <button type="button" disabled={savingOutlet} onClick={() => { setErr(null); setEditingOutlet({ ...o }); }} className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] p-1.5 text-[#48484A] transition hover:bg-[#E5E5EA]" aria-label={`Edit ${o.name}`}><Edit3 className="h-3.5 w-3.5" /></button>
                  {o.isActive && <button type="button" onClick={() => deactivateOutlet(o)} className="rounded-full border border-[#FEE4E2] bg-[#FEE4E2]/60 p-1.5 text-[#D92D20] transition hover:bg-[#FEE4E2]" aria-label={`Deactivate ${o.name}`}><Power className="h-3.5 w-3.5" /></button>}
                </div>}
              </div>
            ))}
          </div>
        </section>
        )}

        {section === 'staff' && (
        <section className="ios-card space-y-4 rounded-[22px] border border-[#E5E5EA] p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E6F4EA] text-[#1E8E3E]">
              <Users className="h-4 w-4" />
            </span>
            <div><h3 className="text-base font-bold text-[#1C1C1E]">Team members <span className="ml-1 rounded-full bg-[#F2F2F7] px-2 py-0.5 text-xs text-[#636366]">{staff.length}</span></h3><p className="mt-0.5 text-xs text-[#636366]">Account details and login access</p></div>
          </div>
          {showStaffForm && <form onSubmit={addStaff} className="space-y-3 rounded-2xl border border-[#E5E5EA] bg-[#F9FAFC] p-4">
            <h4 className="text-sm font-bold text-[#1C1C1E]">Create staff account</h4>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <FieldLabel label="Assigned Outlet" required>
                <select
                  value={staffForm.outletId}
                  onChange={(e) => setStaffForm({ ...staffForm, outletId: e.target.value })}
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                >
                  {outlets.filter((o) => o.isActive).map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </select>
              </FieldLabel>
              <FieldLabel label="Staff Role" required>
                <select
                  value={staffForm.role}
                  onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                >
                  {user?.role === 'owner' && <option value="manager">Manager</option>}
                  <option value="cashier">Cashier</option>
                  <option value="waiter">Waiter</option>
                  <option value="kitchen">Kitchen</option>
                  {user?.role==='owner' && <option value="qr_display">QR Display · Screen only</option>}
                </select>
              </FieldLabel>
            </div>
            {staffForm.role==='qr_display' && <p className="rounded-xl bg-emerald-50 p-3 text-sm">Use a separate phone number and PIN. Sign in on the customer screen to show pending QR codes for this outlet. Staff data and payment controls are hidden.</p>}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <FieldLabel label="Staff Name" required>
                <input
                  value={staffForm.name}
                  onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                  placeholder="e.g. Rohan"
                  required
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none"
                />
              </FieldLabel>
              <FieldLabel label="POS Login PIN" required hint="4–6 digits">
                <input
                  type="password" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6}
                  value={staffForm.pin}
                  onChange={(e) => setStaffForm({ ...staffForm, pin: e.target.value })}
                  placeholder="4–6 digit PIN"
                  required
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none"
                />
              </FieldLabel>
            </div>
            <FieldLabel label="Registered phone number" required hint="+91 is optional">
              <input type="tel" required value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} placeholder="+919876543210" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none" />
            </FieldLabel>
            <FieldLabel label="Login email (optional)"><input className="app-control w-full" type="email" maxLength={254} placeholder="name@example.com" value={staffForm.email || ''} onChange={e => setStaffForm({ ...staffForm, email: e.target.value })} /></FieldLabel>
            <button type="submit" className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700">
              Add Staff Member
            </button>
          </form>}

          <div className="relative"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input aria-label="Search staff" value={staffSearch} onChange={(e) => setStaffSearch(e.target.value)} placeholder="Search by name, phone or role" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 sm:max-w-sm" /></div>
          <div className="team-grid">
            {staffPages.items.map((s) => (
              <div key={s.id} className="team-card text-sm">
                <div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-sm font-bold text-blue-700">{s.name.slice(0, 1).toUpperCase()}</span><div className="min-w-0"><div className="truncate font-semibold text-slate-800">{s.name} <span className="ml-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-blue-700">{s.role || 'Role unavailable'}</span></div><div className="mt-1 text-xs text-slate-500">{s.phone || 'No phone assigned'} · {outlets.find((o) => o.id === s.outletId)?.name || 'Outlet unavailable'}</div></div></div>
                <div className="flex shrink-0 items-center gap-1"><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                  {s.isActive ? 'Active' : 'Inactive'}
                </span><button type="button" onClick={() => { setErr(null); setEditingStaff({ ...s }); }} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50" aria-label={`Edit ${s.name}`}><Edit3 className="h-3.5 w-3.5" /></button>{s.isActive && <button type="button" onClick={() => deactivateStaff(s)} className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50" aria-label={`Deactivate ${s.name}`}><Power className="h-3.5 w-3.5" /></button>}</div>
              </div>
            ))}
          </div>
          <Pagination state={staffPages} label="staff" />
          <form onSubmit={resetStaffPin} className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-4">
            <label className="flex-1 text-xs font-semibold text-slate-600">Reset staff PIN
              <select required value={resetPinStaff} onChange={(e) => setResetPinStaff(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm">
                <option value="">Select staff member</option>
                {staff.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <input aria-label="New staff PIN" required type="password" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6} value={resetPin} onChange={(e) => setResetPin(e.target.value)} placeholder="New PIN" className="w-28 rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            <button type="submit" className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-white">Update PIN</button>
          </form>
        </section>
        )}

      {editingOutlet && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/35 p-4"><form onSubmit={saveOutlet} className="max-h-[90dvh] overflow-y-auto w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"><div className="mb-4 flex justify-between"><h3 className="text-[17px] font-semibold">Edit Outlet</h3><button type="button" disabled={savingOutlet} onClick={() => setEditingOutlet(null)}><X className="h-4 w-4" /></button></div>{err && <p role="alert" className="mb-3 text-sm text-red-700">{err}</p>}<fieldset disabled={savingOutlet} className="min-w-0 space-y-3"><input required className="app-control w-full" value={editingOutlet.name} onChange={(e) => setEditingOutlet({ ...editingOutlet, name: e.target.value })} placeholder="Outlet name" /><input required className="app-control w-full" value={editingOutlet.code} onChange={(e) => setEditingOutlet({ ...editingOutlet, code: e.target.value })} placeholder="Code" /><input className="app-control w-full" value={editingOutlet.address || ''} onChange={(e) => setEditingOutlet({ ...editingOutlet, address: e.target.value })} placeholder="Address" /><BusinessType value={editingOutlet.outletType} onChange={outletType => setEditingOutlet({ ...editingOutlet, outletType })} /></fieldset><div className="mt-5 flex justify-end gap-2"><button type="button" className="app-secondary" disabled={savingOutlet} onClick={() => setEditingOutlet(null)}>Cancel</button><button type="submit" disabled={savingOutlet} className="app-primary">{savingOutlet ? 'Saving…' : 'Save'}</button></div></form></div>}
      {editingStaff && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-staff-title">
        <form onSubmit={saveStaff} className="w-full max-w-lg overflow-hidden rounded-[24px] bg-white shadow-2xl">
          <div className="flex items-start justify-between border-b border-slate-100 p-6"><div><p className="text-[11px] font-bold uppercase tracking-wider text-blue-600">Team management</p><h3 id="edit-staff-title" className="mt-1 text-xl font-bold text-slate-900">Edit staff member</h3><p className="mt-1 text-sm text-slate-500">Update account details and assigned role.</p></div><button type="button" aria-label="Close" onClick={() => setEditingStaff(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>
          <div className="space-y-4 p-6">
            {err && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</div>}
            <FieldLabel label="Full name" required><input required className="app-control w-full" value={editingStaff.name} onChange={(e) => setEditingStaff({ ...editingStaff, name: e.target.value })} /></FieldLabel>
            <FieldLabel label="Registered phone number" hint="+91 is optional"><input type="tel" className="app-control w-full" value={editingStaff.phone || ''} onChange={(e) => setEditingStaff({ ...editingStaff, phone: e.target.value || null })} placeholder="+919876543210" /></FieldLabel>
            <FieldLabel label="Login email (optional)"><input className="app-control w-full" type="email" maxLength={254} placeholder="name@example.com" value={editingStaff.email || ''} onChange={e => setEditingStaff({ ...editingStaff, email: e.target.value })} /></FieldLabel>
            <div className="grid gap-4 sm:grid-cols-2">
              <FieldLabel label="Assigned outlet" required><select required className="app-control w-full" value={editingStaff.outletId} onChange={(e) => setEditingStaff({ ...editingStaff, outletId: e.target.value })}>{outlets.filter((o) => o.isActive || o.id === editingStaff.outletId).map((o) => <option key={o.id} value={o.id} disabled={!o.isActive}>{o.name}{!o.isActive ? ' (inactive)' : ''}</option>)}</select></FieldLabel>
              <FieldLabel label="Role" required><select required className="app-control w-full capitalize" value={editingStaff.role || ''} disabled={editingStaff.role==='qr_display' || editingStaff.id === user?.id || editingStaff.role === 'owner' || (editingStaff.role === 'manager' && user?.role !== 'owner')} onChange={(e) => setEditingStaff({ ...editingStaff, role: e.target.value })}><option value="" disabled>Role unavailable</option>{editingStaff.role === 'owner' && <option value="owner">Owner</option>}{(user?.role === 'owner' || editingStaff.role === 'manager') && <option value="manager">Manager</option>}<option value="cashier">Cashier</option><option value="waiter">Waiter</option><option value="kitchen">Kitchen</option>{editingStaff.role==='qr_display' && <option value="qr_display">QR Display</option>}</select></FieldLabel>
            </div>
            <p className="rounded-xl bg-blue-50 px-3 py-2.5 text-xs leading-relaxed text-blue-800">Role changes update connected staff sessions automatically.</p>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-4"><button type="button" onClick={() => setEditingStaff(null)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600">Cancel</button><button disabled={savingStaff} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{savingStaff ? 'Saving…' : 'Save changes'}</button></div>
        </form>
      </div>}

      {section === 'settings' && audit && panel === 'audit' && <section className="ios-card rounded-[22px] border border-[#E5E5EA] bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#1C1C1E]">System Audit Logs ({auditLogs.length})</h3>
            <p className="text-xs text-[#636366]">Chronological activity trail across menu, orders, payments, and staff.</p>
          </div>
          <input
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Search activity..."
            className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3.5 py-1.5 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white sm:w-56"
          />
        </div>
        {(() => {
          const staffMap = new Map(staff.map((s) => [s.id, s]));
          const outletMap = new Map(outlets.map((o) => [o.id, o]));
          const q = auditSearch.trim().toLowerCase();
          const formatted = auditLogs
            .map((log) => ({ log, ...formatAuditSentence(log, staffMap, outletMap) }))
            .filter(
              (item) =>
                !q ||
                item.sentence.toLowerCase().includes(q) ||
                item.category.toLowerCase().includes(q) ||
                item.log.action.toLowerCase().includes(q),
            );

          if (formatted.length === 0) {
            return <p className="py-6 text-center text-xs text-[#8E8E93]">No matching audit logs found.</p>;
          }

          return (
            <div className="max-h-72 divide-y divide-[#F2F2F7] overflow-y-auto">
              {formatted.slice(0, 40).map(({ log, sentence, category, tone }) => (
                <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${tone}`}>
                      {category}
                    </span>
                    <span className="font-medium text-[#1C1C1E]">{sentence}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#8E8E93]">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          );
        })()}
      </section>}
        </div>
      </div>
    </div>
  );
}
