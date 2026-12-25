import { useState } from 'react';
import { MagnifyingGlass, X, SquaresFour, SignOut, Cloud } from '@phosphor-icons/react';
import type { SessionUser } from '../api/client';
import { canUseFeature, type AppRouteId, type AppRouteMeta } from '../routes/appRouter';

type Tool = [AppRouteId, string, string?, string?];
const groups: Record<string, Tool[]> = {
  Service: [
    ['home','Dashboard'],['pos','Billing'],['orders','Orders'],['kds','Kitchen'],['tables','Tables'],['bookings','Bookings'],
    ['online_orders','Online orders'],['online_orders','QR codes','qr'],['menu','Menu'],['online_orders','Online menu','settings'],
    ['kiosk','Kiosk'],['growth','Aggregator orders','channels','aggregators'],
  ],
  Inventory: [
    ['inventory','Stock overview'],['inventory','Ingredients','ingredients'],['inventory','Stock movements','ledger'],
    ['inventory','Recipes','recipes'],['inventory','Purchase orders','purchasing'],['inventory','Suppliers','suppliers'],
    ['inventory','Transfers','transfers'],['multi_outlet','Transfer activity','audit'],['inventory','Shifts','shifts'],
    ['inventory','Stock audit','audit'],['inventory','Stock operations','operations'],
  ],
  'Finance & insights': [
    ['reports','Reports'],['reports','Sales analysis','Sales'],['reports','GST','GST'],['expenses','Expenses'],
    ['accounting','Cash sessions','cash'],['accounting','Accounting'],['accounting','Outlet ledger','outlet-ledger'],['accounting','Reconciliation','reconcile'],['accounting','Accounts','coa'],['accounting','Journals','journals'],
    ['accounting','Trial balance','trial_balance'],['accounting','Financial statements','reports'],
    ['multi_outlet','Consolidated sales'],
  ],
  Growth: [['crm','CRM overview'],['crm','Customers','customers'],['crm','Loyalty','loyalty'],['crm','Campaigns','campaigns','adstudio'],['growth','Coupons','channels','adstudio'],['growth','AI assistant','plan','ai']],
  Workspace: [
    ['staff','Staff'],['staff','Tasks','tasks'],['roles','Roles'],['settings','Activity','audit','view_audit_logs'],
    ['multi_outlet','Hierarchy','hierarchy'],['multi_outlet','Outlets','outlets'],['multi_outlet','Terminals','terminals'],['settings','Printers','printers','manage_devices'],
    ['settings','Payment gateway','payment','owner'],['cloud_backup','Extended cloud sync'],['settings','Settings'],['settings','Downloads','downloads'],
  ],
  Subscription: [['growth','My plan','plan','owner'],['subscription','Plans','manage'],['subscription','Billing details','buyer'],['subscription','Payments'],['subscription','Plan history','plans']],
};

export function AppDirectory({routes,user,open,close,sync,logout,icons}:{
  routes: AppRouteMeta[]; user:SessionUser; open:(route:AppRouteMeta)=>void;
  close:()=>void; sync:()=>void; logout:()=>void; icons:Record<AppRouteId,typeof SquaresFour>;
}) {
  const [query,search]=useState('');
  const [group,select]=useState('');
  const term=query.trim().toLowerCase();
  const sections=Object.entries(groups).flatMap(([name,tools])=>{
    const entries=tools.flatMap(([id,label,panel,permission])=>{
      const route=routes.find(r=>r.id===id);
      if(!route)return [];
      if(permission && !(permission==='owner'? user.role==='owner':
        id==='settings'?user.permissions.includes(permission):canUseFeature(permission,user))) return [];
      if(![name,label,route.label].some(text=>text.toLowerCase().includes(term)))return [];
      return [{...route,description:route.label===label?name:route.label,label,path:panel?route.path+'?panel='+panel:route.path}];
    });
    return entries.length?[{name,entries}]:[];
  });
  const visible=sections.filter(s=>term||!group||s.name===group);
  const showSync=(!group||group==='Workspace'||term)&&'sync offline bills and uploads'.includes(term);
  return <div className="tools-directory">
    <header><button aria-label="Close navigation" onClick={close}><X size={22}/></button><div><h2>More</h2>{user.name} · {user.role}</div>
      <button onClick={logout} aria-label="Sign out"><SignOut size={22}/></button></header>
    <label><MagnifyingGlass size={20}/><input type="search" aria-label="Search tools and settings" placeholder="Search tools and settings" value={query}
      onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&visible.length===1&&visible[0].entries.length===1&&!showSync)open(visible[0].entries[0])}}/></label>
    {!term&&<nav>{['',...sections.map(s=>s.name)].map(name=><button key={name} aria-pressed={group===name} onClick={()=>select(name)}>{name||'All'}</button>)}</nav>}
    <div className="tools-scroll" key={group+term}>
      {visible.map(({name,entries})=><section key={name} data-section={name}><h3>{name}</h3><div>
        {entries.map(route=>{const Icon=icons[route.id];return <button key={route.path} data-tour={'nav-'+route.id} onClick={()=>open(route)}>
          <Icon size={21} weight="duotone"/><span>{route.label}<small>{route.description}</small></span>
        </button>})}
      </div></section>)}
      {showSync&&<button onClick={sync}><Cloud size={20}/> Sync · Offline bills and uploads</button>}
      {!visible.length&&!showSync&&<p>No matching tools</p>}
    </div>
  </div>;
}
