import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

type Config = {vpa:string; payee:string; enabled:boolean};
type Pending = {id:string; orderNumber:string; amountPaise:number; currentTotalPaise:number; billChanged:boolean; vpa:string; createdAt:string};
type Settings = {config:Config|null; pending:Pending[]};
const path = '/api/v1/payments/direct-upi';
const money = (amount:number) => '₹'+(amount/100).toFixed(2);

export function DirectUpiSettings({outlet}:{outlet?:string}) {
  const [config,setConfig]=useState<Config>({vpa:'',payee:'',enabled:false});
  const [pending,setPending]=useState<Pending[]>([]);
  const [refs,setRefs]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(true);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  useEffect(()=>{
    let active=true;
    apiFetch<Settings>(path).then(data=>{
      if(!active)return;
      if(data.config)setConfig(data.config);
      setPending(data.pending);
      setReady(true);
    }).catch(()=>{if(active)setError('Unable to load UPI settings. Reopen Payments to retry.');})
      .finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[]);

  async function run(route:string, body?:object, success='') {
    setBusy(true);setError('');setNotice('');
    try {
      const data=await apiFetch<Settings>(path+route,body?{method:'POST',body:JSON.stringify(body)}:{});
      if(!route && body && data.config)setConfig(data.config);
      setPending(data.pending);
      setNotice(success);
    } catch(e) {setError(e instanceof Error?e.message:'Check the payment status before trying again.');}
    finally {setBusy(false);}
  }
  function review(p:Pending,approve:boolean) {
    const utr=refs[p.id]||'';
    if(!window.confirm(approve
      ? 'Confirm your bank received '+money(p.amountPaise)+' for '+p.orderNumber+' with UTR '+utr+'? This settles the bill.'
      : 'Reject only if no payment was received. A saved QR may still accept money. Ask the customer to stop using it.'))return;
    void run('/'+p.id+'/decision',{approve,utr},approve?'Payment approved and bill settled.':'Request rejected. Bill remains unpaid.');
  }
  return <section className="mb-4 rounded-2xl border border-[#e4dac9] bg-white p-4 text-sm sm:p-5">
    <h3 className="font-bold">POS QR payments · {outlet}</h3>
    <p className="my-2 text-xs text-slate-600">Direct UPI sends money to your bank. Only approve after checking the credit in your bank app. Never rely on a screenshot.</p>
    <fieldset disabled={busy || !ready} className="grid min-w-0 gap-3">
      <label>Payment method
        <select className="app-control mt-1 w-full" value={config.enabled?'direct':'razorpay'} onChange={e=>setConfig({...config,enabled:e.target.value==='direct'})}>
          <option value="razorpay">Razorpay · Automatic verification</option>
          <option value="direct">Direct UPI · Owner approval</option>
        </select>
      </label>
      {config.enabled && <div className="grid gap-3 sm:grid-cols-2">
        <label>UPI ID<input className="app-control mt-1 w-full" placeholder="restaurant@bank" value={config.vpa} onChange={e=>setConfig({...config,vpa:e.target.value})}/></label>
        <label>Bank account name<input className="app-control mt-1 w-full" maxLength={80} value={config.payee} onChange={e=>setConfig({...config,payee:e.target.value})}/></label>
      </div>}
      <button type="button" className="app-primary justify-self-start" disabled={!config.enabled&&!config.vpa}
        onClick={()=>{if(window.confirm(config.enabled?'Use '+config.vpa+' for new POS payments? Verify the ID carefully.':'Switch new bills to Razorpay? A verified Live account is required.'))void run('',config,'Payment method saved.');}}>Save method</button>
      <div className="flex items-center justify-between border-t pt-3"><strong>Awaiting approval ({pending.length})</strong>
        <button type="button" className="app-secondary" onClick={()=>void run('')}>Refresh</button></div>
      {pending.map(p=><div key={p.id} className="rounded-xl bg-amber-50 p-3">
        <strong>{p.orderNumber} · {money(p.amountPaise)}</strong>
        <p className="mb-2 break-all text-xs">{p.vpa} · {new Date(p.createdAt).toLocaleString()}</p>
        <div className="flex flex-wrap gap-2">
          {p.billChanged ? <p role="alert" className="w-full text-sm text-red-800">
            Bill changed · Current total {money(p.currentTotalPaise)}. This QR cannot settle the updated bill.
            Check your bank. If credited, reconcile before collecting again. If unpaid, stop using the old QR and reject it.
          </p> : <><input className="app-control min-w-0" inputMode="numeric" aria-label={'Bank UTR for '+p.orderNumber} placeholder="12-digit bank UTR" value={refs[p.id]||''} onChange={e=>setRefs({...refs,[p.id]:e.target.value.trim()})}/>
          <button type="button" className="app-primary" disabled={!/^\d{12}$/.test(refs[p.id]||'')} onClick={()=>review(p,true)}>Approve credit</button></>}
          <button type="button" className="app-secondary" onClick={()=>review(p,false)}>{p.billChanged ? 'Reject unpaid QR' : 'Reject'}</button>
        </div>
      </div>)}
    </fieldset>
    {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-2 text-emerald-800">{notice}</p>}
  </section>;
}
