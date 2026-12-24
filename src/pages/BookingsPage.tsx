import {pollVisible} from '../api/poll';
import {useCallback,useEffect,useRef,useState} from 'react';
import {apiAction,apiFetch} from '../api/client';
import {PageMark} from '../components/ui/PageMark';

type Guest = {id:string; guestName:string; phone:string; partySize:number; tableCode?:string;
  status:string; token?:string; createdAt:string; reservedAt?:string; expectedDurationMinutes:number;
  assignedTableId?:string; online?:boolean; specialInstructions?:string};
const stamp=(value:string)=>new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const active=(g:Guest)=>['waiting','notified','confirmed','pending'].includes(g.status);
const field='block mt-1 w-full min-w-0 rounded-lg border border-[#cfdcd4] bg-white p-2 text-sm';
export function BookingsPage({embedded=false}:{embedded?:boolean}){
  const [queue,setQueue]=useState<Guest[]>([]);
  const [bookings,setBookings]=useState<Guest[]>([]);
  const [reserve,setReserve]=useState(false);
  const [history,setHistory]=useState(false);
  const [filter,setFilter]=useState('');
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [offline,setOffline]=useState('');
  const version=useRef(0);
  const refresh=useCallback(async()=>{
    const request=++version.current;
    try{
      const result=await apiFetch<{queue:Guest[];bookings:Guest[]}>('/api/v1/waitlist/board'+(history?'?history=1':''));
      if(request!==version.current)return;
      setQueue(result.queue);setBookings(result.bookings);setOffline('');
    }catch(e){
      if(request===version.current)setOffline(e instanceof Error?e.message:'Cannot load guests');
      return false;
    }finally{if(request===version.current)setLoading(false)}
  },[history]);
  useEffect(()=>{
    setQueue([]);setBookings([]);setLoading(true);
    void refresh();
    const stop=history?undefined:pollVisible(refresh,30000);
    return ()=>{version.current++;stop?.()};
  },[refresh,history]);
  async function change(url:string,body:object,message:string,form?:HTMLFormElement){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    let saved=false;
    try{
      await apiAction('/api/v1/'+url,{method:'status' in body?'PATCH':'POST',body:Object.keys(body).length?JSON.stringify(body):undefined});
      saved=true;form?.reset();setNotice(message);
      if(form){setFilter('');setHistory(false)}
    }catch(e){setError(e instanceof Error?e.message:'Could not save')}
    finally{if(!(saved&&form&&history))await refresh();setBusy(false)}
  }
  const panel='min-w-0 rounded-2xl border border-[#e6dfd2] bg-white p-4';
  function list(rows:Guest[],scheduled:boolean){
    const visible=rows.filter(g=>active(g)!==history && [g.guestName,g.phone,g.token,g.tableCode,g.status].join(' ').toLowerCase().includes(filter.trim().toLowerCase()));
    if(history)visible.reverse();
    return <section className={panel}>
      <h3 className="mb-2 text-lg font-bold">{scheduled?'Table reservations':'Waitlist'} ({visible.length})</h3>
      {!visible.length && <p className="py-5 text-sm">{loading?'Loading…':offline?'List unavailable':filter?'No matches':history?'No past guests':scheduled?'No upcoming bookings':'No guests waiting'}</p>}
      {visible.map(g=>{
        const start=Date.parse(g.reservedAt||'');
        const url=(scheduled?'reservations/':'waitlist/')+g.id;
        const action=(label:string,status:string,done:string)=><button type="button" disabled={busy||!!offline} className="app-secondary" onClick={()=>{
          if(['cancelled','no_show'].includes(status)&&!window.confirm(label+' · '+g.guestName+'?'))return;
          void change(url,{status,...(status==='seated'&&g.assignedTableId?{tableId:g.assignedTableId}:{})},done);
        }}>{label}</button>;
        return <article key={g.id} className="space-y-2 border-t py-4 text-sm break-words">
          <div className="flex flex-wrap justify-between gap-2"><strong>{g.token} {g.guestName} · {g.partySize} guests</strong>
          <span className="rounded-full bg-[#e5f2e9] px-2 py-1 text-xs font-semibold capitalize">{g.status==='notified'?'Matched':g.status.replace('_',' ')} {g.tableCode && ' · '+g.tableCode}</span></div>
          <p>{g.phone} · {stamp(g.reservedAt||g.createdAt)} IST</p>
          {g.specialInstructions && <p>{g.specialInstructions}</p>}
          {!history && <div className="flex flex-wrap gap-2">
            {g.online?<small>Manage this booking in Online &amp; QR</small>:<>
              {!scheduled && (g.status==='waiting'?
                <button type="button" disabled={busy||!!offline} className="app-primary" onClick={()=>void change(url+'/match-table',{},'Table matched. Confirm availability when seating.')}>Match table</button>:
                <>{action('Seat guest','seated',`Checked in. Open ${g.tableCode || 'the table'} in Billing POS.`)}{action('Return to queue','waiting','Table match released.')}</>)}
              {scheduled && g.tableCode && start<=Date.now() && Date.now()<start+g.expectedDurationMinutes*60000 && action('Check in','seated',`Checked in. Open ${g.tableCode || 'the table'} in Billing POS.`)}
              {(scheduled?start<=Date.now():g.status==='notified') && action('No show','no_show','Marked as no show.')}
              {action(scheduled?'Cancel booking':'Cancel entry','cancelled','Cancelled.')}
            </>}
          </div>}
        </article>
      })}
    </section>
  }
  return <div className="space-y-4">
    {!embedded && <header className="page-heading"><div><PageMark/><h2>Waitlist &amp; bookings</h2><p>Manage walk-ins and table reservations. Times are in IST.</p></div></header>}
    <section className={panel}>
      <div className="mb-4 flex flex-wrap gap-2">{['Walk-in','Reservation'].map((label,i)=><button key={label} disabled={busy} className={reserve===!!i?'app-primary':'app-secondary'} onClick={()=>setReserve(!!i)}>{label}</button>)}</div>
      <form className="grid grid-cols-1 items-end gap-3 text-xs font-semibold sm:grid-cols-2 xl:grid-cols-4" onSubmit={e=>{
        e.preventDefault();
        const form=e.currentTarget, data=Object.fromEntries(new FormData(form));
        void change(reserve?'reservations':'waitlist',{guestName:data.guestName,phone:data.phone,partySize:Number(data.partySize),
          ...(reserve?{reservedAt:data.time+':00+05:30'}:{})},reserve?'Table reserved.':'Guest added to the waitlist.',form);
      }}>
        <label>Guest name<input className={field} name="guestName" maxLength={120} required/></label>
        <label>Phone<input className={field} name="phone" type="tel" maxLength={20} required/></label>
        <label>Guests<input className={field} type="number" name="partySize" min="1" max="1000" defaultValue="2" required/></label>
        {reserve&&<label>Date and time (IST)<input className={field} name="time" type="datetime-local" required/></label>}
        <button disabled={busy||loading||!!offline} className="app-primary" type="submit">{reserve?'Reserve table':'Add to waitlist'}</button>
      </form>
    </section>
    {(offline||error)&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{offline||error}</p>}
    {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm">{notice}</p>}
    <div className="flex flex-wrap items-center gap-2">
      {['Active','History'].map((label,i)=><button key={label} disabled={busy} className={history===!!i?'app-primary':'app-secondary'} onClick={()=>setHistory(!!i)}>{label}</button>)}
      <input type="search" aria-label="Search guests" placeholder="Name, phone, token or table" className="min-w-0 flex-1 rounded-lg border bg-white p-2 text-sm" value={filter} onChange={e=>setFilter(e.target.value)}/>
      <button disabled={busy} className="app-secondary" onClick={()=>void refresh()}>Refresh</button>
    </div>
    <div className="grid items-start gap-4 lg:grid-cols-2">{list(queue,false)}{list(bookings,true)}</div>
  </div>
}
