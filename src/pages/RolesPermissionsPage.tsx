import {featureLabels} from './PlanChooser';
import {featurePermissions} from '../routes/appRouter';
import {useBusiness} from '../modules/multiOutlet/services/businessView';
import { PageMark } from '../components/ui/PageMark';
import { SectionNav } from '../components/ui/SectionNav';
import { ShieldCheck } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { apiAction, apiFetch, type SessionUser } from '../api/client';

type Role = { role: string; permissions: string[]; restrictedMenus?: string[] };
const permissions = [
  ['Billing POS', 'Create orders and send KOT', 'create_order'],
  ['Billing POS', 'Settle bills', 'settle_bill'],
  ['Billing POS', 'Give discounts', 'give_discount'],
  ['Waitlist & bookings','Manage waitlist and reservations','manage_bookings'],
  ['Orders', 'Void bills', 'void_bill'],
  ['Orders', 'Refund payments', 'refund'],
  ['Kitchen Display', 'Update kitchen tickets', 'update_kds'],
  ['Menu & Items', 'Edit menu', 'edit_menu'],
  ['Inventory', 'Manage stock', 'manage_stock'],
  ['Reports', 'View reports', 'view_reports'],
  ['Outlets', 'Manage outlets', 'manage_outlets'],
  ['Staff & Roles', 'Manage staff and permissions', 'manage_staff'],
  ['Settings', 'Manage devices, kiosk and extended sync', 'manage_devices'],
  ['Activity', 'View audit logs', 'view_audit_logs'],
] as const;

export function RolesPermissionsPage({ user }: { user: SessionUser }) {
  const business=useBusiness();
  const [menus,showMenus]=useState(true);
  const [saved,setSaved]=useState('');
  const [roles, setRoles] = useState<Role[]>([]);
  const [selected, setSelected] = useState('cashier');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiFetch<Role[]>('/api/v1/permissions/matrix').then(setRoles).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load permissions'));
  }, []);
  const current = roles.find((r) => r.role === selected);
  const protectedRole = selected === 'owner' || selected === user.role || (user.role !== 'owner' && selected === 'manager');
  const changeMenu=async(feature:string,allowed:boolean)=>{
    if(busy)return;
    setSaved('');setError('');setBusy(feature);
    try{
      await apiAction('/api/v1/permissions/menus',{method:'PATCH',body:JSON.stringify({role:selected,feature,allowed})});
      setRoles(rows=>rows.map(row=>{
        if(row.role!==selected)return row;
        const restrictions=new Set(row.restrictedMenus);
        if(allowed)restrictions.delete(feature);else restrictions.add(feature);
        return {...row,restrictedMenus:[...restrictions]};
      }));
      setSaved(featureLabels[feature]+(allowed?' enabled':' disabled')+' for '+selected+'.');
    }catch(e){setError(e instanceof Error?e.message:'Unable to save menu access')}
    finally{setBusy(null)}
  };
  const change = async (key: string, allowed: boolean) => {
    setSaved('');setBusy(key);
    setError('');
    try {
      await apiAction('/api/v1/permissions/matrix', { method: 'PATCH', body: JSON.stringify({ role: selected, permission: key, allowed }) });
      // Read back inherited permissions too, e.g. older roles with no explicit booking setting.
      setRoles(await apiFetch<Role[]>('/api/v1/permissions/matrix'));
      setSaved('Task permissions saved for '+selected+'.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save permission'); }
    finally { setBusy(null); }
  };
  return <div className="space-y-5">
    <header className="page-heading"><div><PageMark /><h2>Roles &amp; permissions</h2><p>Choose a role to review access for each task.</p></div></header>
    <div className="section-layout">
      <SectionNav label="Staff roles" current={selected} onSelect={role=>{setSelected(role);setSaved('');setError('')}}
        items={roles.map((r) => ({ id: r.role, label: r.role, icon: ShieldCheck, badge: r.permissions.length }))} />
      <div className="section-content space-y-3">
    {error && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    <div className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-base font-bold capitalize">{selected} permissions</h3>
      <p className="mt-1 text-xs text-slate-500">{protectedRole ? 'This role is protected from changes by your account.' : 'Changes update connected staff sessions automatically.'}</p>
      <div className="my-4 flex flex-wrap items-center justify-between gap-2">
        <div className="switch-set">
          <button aria-pressed={menus} onClick={()=>showMenus(true)}>Menu access</button>
          <button aria-pressed={!menus} onClick={()=>showMenus(false)}>Task permissions</button>
        </div>
        <span role="status" className="text-sm text-emerald-800">{busy?'Saving…':saved}</span>
      </div>
      {menus ? <>
        <p className="mb-3 text-sm">The owner controls which plan features each role can use. Task permissions still apply across outlets.</p>
        <div className="permission-grid">{Object.entries(featureLabels).map(([key,label])=>{
          const included=!!user.planFeatures?.includes(key);
          const supported=key==='kds'?business.kitchen:!['tables','bookings'].includes(key)||business.tables;
          const tasks=featurePermissions[key]||[];
          const capable=selected==='owner'||tasks.some(task=>current?.permissions.includes(task));
          const allowed=!!current&&!current.restrictedMenus?.includes(key);
          const needs=tasks.map(task=>permissions.find(p=>p[2]===task)?.[1]||task).join(' or ');
          const hint=!included?'Outside this plan':!supported?'Unavailable at this outlet':
            !capable?'Needs task permission · '+needs:allowed?'Enabled':'Disabled for this role';
          return <label key={key} className="flex items-center justify-between gap-4 py-3">
            <span><span className="block text-sm font-semibold">{label}</span><span className="text-xs text-slate-600">{hint}</span></span>
            <input type="checkbox" className="h-4 w-4 shrink-0 disabled:opacity-50" aria-label={label+' menu for '+selected}
              checked={included&&allowed&&capable&&supported}
              disabled={!current||user.role!=='owner'||protectedRole||!!busy||!included||!capable||!supported}
              onChange={e=>void changeMenu(key,e.target.checked)}/>
          </label>;
        })}</div>
      </> : <div className="permission-grid">{permissions.map(([menu, label, key]) => {
        const enabled = current?.permissions.includes(key) ?? false;
        return <label key={key} className="flex items-center justify-between gap-4 py-3"><span><span className="block text-sm font-semibold text-slate-800">{label}</span><span className="text-xs text-slate-500">{menu}</span></span><input type="checkbox" aria-label={`${label} for ${selected}`} checked={enabled} disabled={!current || protectedRole || busy !== null || (!enabled && !user.permissions.includes(key) && user.role !== 'owner')} onChange={(e) => void change(key, e.target.checked)} className="h-4 w-4 disabled:opacity-40" /></label>;
      })}</div>}
    </div>
      </div>
    </div>
  </div>;
}
