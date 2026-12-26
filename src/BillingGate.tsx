import {pollVisible} from './api/poll';
import { pages } from './routes/pages';
import {PlanFeatures,PlanSummary,type Licence} from './PlanFeatures';
import {lazy, useState,useEffect,useRef, type ReactNode} from 'react';
import {apiFetch,getSessionUser,getToken,setSession,logoutSession,type SessionUser} from './api/client';
import {PageLoading} from './components/PageLoading';

const Billing = lazy(()=>import('./pages/ChannelsGrowthPage').then(m=>({default:m.ChannelsGrowthPage})));
type Access=Licence & {id?:string;tenantId?:string;name?:string;outletId?:string;role?:string;permissions?:string[];entitlements:string[];requiresPayment?:boolean;paymentRequired?:boolean};
export function BillingGate({user,children,showHistory,onUser}:{onUser:(u:SessionUser)=>void;user:SessionUser;showHistory:boolean;children:(user:SessionUser)=>ReactNode}){
  const key='billing-features:'+user.tenantId+':'+user.id;
  const latestUser=useRef(user);
  latestUser.current=user;
  const [access,set]=useState<Access>();
  const [failed,fail]=useState(false);
  useEffect(()=>{
    let stopped=false,loading=false;
    const refresh=async()=>{
      if(loading||document.hidden)return;
      loading=true;
      try{
        const next=await apiFetch<Access>('/api/v1/saas/access');
        if(stopped)return;
        const user=latestUser.current;
        const current=getSessionUser(),token=getToken();
        if(current?.id===user.id && current.tenantId===user.tenantId && token && next.role && next.permissions &&
           (user.name!==next.name || user.outletId!==next.outletId || user.role!==next.role || JSON.stringify([...user.permissions].sort())!==JSON.stringify([...next.permissions].sort()))){
          const updated={...current,name:next.name??current.name,outletId:next.outletId??current.outletId,role:next.role,permissions:next.permissions};
          setSession(token,updated);onUser(updated);
        }
        set(old=>JSON.stringify(old)===JSON.stringify(next)?old:next); fail(false);
        try{localStorage.setItem(key,JSON.stringify(next))}catch{/* storage unavailable */}
      }catch{
        if(stopped)return;
        fail(true);
        try{set(old=>old||JSON.parse(localStorage.getItem(key)||'null'))}catch{/* no snapshot */}
        return false;
      }finally{loading=false}
    };
    queueMicrotask(() => { if (!stopped) void refresh(); });
    const stop=pollVisible(refresh,60000,30000);
    window.addEventListener('billing-update',refresh);
    return ()=>{stopped=true;stop();window.removeEventListener('billing-update',refresh)};
  },[key]);
  useEffect(()=>{
    if(!access?.requiresPayment||access.paymentRequired||!access.expiresAt)return;
    const ms=Date.parse(access.expiresAt)-Date.now();
    if(ms>2147483000)return;
    const timer=setTimeout(()=>{set({...access,paymentRequired:true});window.dispatchEvent(new Event('billing-update'))},Math.max(0,ms));
    return ()=>clearTimeout(timer);
  },[access]);
  if(!access&&!failed)return <PageLoading/>;
  if(access && !access.paymentRequired && !(access.requiresPayment && access.expiresAt && Date.parse(access.expiresAt)<=Date.now()))return <PlanSummary.Provider value={access}><PlanFeatures.Provider value={access.entitlements}>{children({...user,planFeatures:access.entitlements})}</PlanFeatures.Provider></PlanSummary.Provider>;
  return <main className="h-dvh overflow-auto bg-[#fff9ee] p-4 text-[#123c32]">
    <div className="mx-auto max-w-6xl space-y-4">
      <button className="float-right underline" onClick={()=>{logoutSession();location.assign('/login')}}>Sign out</button>
      <h1 className="text-2xl font-bold">{!access?'Could not verify licence':access.status==='trial'?'Your trial has ended':access.status==='pending'?'Payment required':'Licence expired · Payment required'}</h1>
      {access?.paymentRequired && access.status!=='pending' && access.expiresAt && <p role="alert">Access ended on {new Date(access.expiresAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. Renew to continue using your features.</p>}
      {failed&&<button className="underline" onClick={()=>location.reload()}>Retry licence check</button>}
      {access && (user.role==='owner'?showHistory?<PlanSummary.Provider value={access}><pages.SubscriptionPage /></PlanSummary.Provider>:<Billing billingOnly/>:<p>Ask your business owner to renew access.</p>)}
    </div>
  </main>
}
