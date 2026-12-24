import {useEffect, useState} from 'react';
import {apiFetch} from '../api/client';

type Profile = {
  buyer: {name:string; address:string; state:string; gstin:string; saved:boolean};
  states: Record<string,string>;
  supplierReady: boolean;
};

export function SubscriptionBuyer() {
  const [profile,setProfile]=useState<Profile>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [saved,setSaved]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let current=true;
    setError('');
    apiFetch<Profile>('/api/v1/saas/buyer')
      .then(p=>{if(current)setProfile(p)})
      .catch(()=>{if(current)setError('Could not load billing details.')});
    return ()=>{current=false};
  },[retry]);
  if(!profile)return <p className="p-5">{error || 'Loading billing details…'} {error && <button onClick={()=>setRetry(retry+1)}>Retry</button>}</p>;
  const {buyer,states}=profile;
  const change=(update:Partial<Profile['buyer']>)=>{
    setSaved(false);
    setError('');
    setProfile({...profile,buyer:{...buyer,...update}});
  };
  async function save(e:React.FormEvent){
    e.preventDefault();
    setBusy(true);setError('');setSaved(false);
    try {
      setProfile(await apiFetch<Profile>('/api/v1/saas/buyer',{method:'PATCH',body:JSON.stringify(buyer)}));
      setSaved(true);
    } catch(err) {setError(err instanceof Error?err.message:'Could not save billing details.')}
    finally {setBusy(false)}
  }
  const field='mt-2 block w-full rounded-xl border border-[#ccd9d1] bg-white p-3 font-normal';
  return <form onSubmit={save} className="max-w-3xl space-y-4 p-5">
    <h3 className="font-serif text-xl">Hotel billing details</h3>
    <p>Used for future subscription payments and automatic renewals across all outlets. Issued invoices stay unchanged.</p>
    {!profile.supplierReady && <p className="rounded-xl bg-orange-50 p-3 text-orange-900">Only payment receipts are available until the platform sets up its GSTIN, service code and GST rate.</p>}
    <fieldset disabled={busy} className="grid min-w-0 gap-4 font-semibold sm:grid-cols-2">
      <label className="sm:col-span-2">Legal business name<input className={field} required maxLength={160} value={buyer.name} onChange={e=>change({name:e.target.value})}/></label>
      <label>Hotel GSTIN<input className={field} placeholder="Leave blank if unregistered" maxLength={15} value={buyer.gstin} onChange={e=>{
        const gstin=e.target.value.toUpperCase().trim();
        change({gstin,state:states[gstin.slice(0,2)]?gstin.slice(0,2):buyer.state});
      }}/></label>
      <label>Billing state / UT<select required className={field} disabled={!!buyer.gstin} value={buyer.state} onChange={e=>change({state:e.target.value})}>
        <option value="">Select state</option>
        {Object.keys(states).sort().map(code=><option key={code} value={code}>{code} · {states[code]}</option>)}
      </select></label>
      <label className="sm:col-span-2">Registered billing address<textarea required rows={3} className={field} value={buyer.address} maxLength={240} onChange={e=>change({address:e.target.value})} placeholder="Street, city, state and PIN code"/></label>
    </fieldset>
    <p className="text-xs">For regular domestic subscriptions, the billing state is the place of supply. If registered, use the GSTIN for this address.</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {saved && <p role="status">Billing details saved.</p>}
    <button disabled={busy} className="rounded-xl bg-[#123c32] px-4 py-3 font-semibold text-white">{busy?'Saving…':'Save billing details'}</button>
  </form>;
}
