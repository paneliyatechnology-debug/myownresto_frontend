import { useEffect, useState } from 'react';
import { apiFetch, formatRupees } from '../api/client';

function useRecords<T>(path: string) {
  const [data,setData] = useState<T>();
  const [error,setError] = useState('');
  const [attempt,retry] = useState(0);
  useEffect(()=>{
    let active=true;
    setError('');
    apiFetch<T>('/api/v1/'+path).then(result=>{if(active)setData(result)},()=>{
      if(active)setError('Could not load this section.');
    });
    return ()=>{active=false};
  },[path,attempt]);
  const pending=error?<button className="app-secondary" onClick={()=>retry(n=>n+1)}>{error} Retry</button>:<p role="status">Loading…</p>;
  return {data,setData,pending};
}

type Summary = {
  grossSalesPaise:number; netProfitPaise:number; orderCount:number; voidCount:number;
  totalGstPaise:number; avgOrderValuePaise:number; totalExpensesPaise:number;
  totalDiscountPaise:number; byPaymentMode:Record<string,number>;
};

export function SalesSnapshot(){
  const {data:s,pending}=useRecords<Summary>('reports/summary');
  if(!s)return pending;
  const payments=Object.entries(s.byPaymentMode);
  const total=payments.reduce((sum,[,value])=>sum+Math.max(0,value),0);
  return <section className="sales-snapshot" aria-label="Outlet sales summary">
    <div><span>All-time sales</span><strong>{formatRupees(s.grossSalesPaise)}</strong>
      <small>{s.orderCount} settled · {s.voidCount} void</small></div>
    <div><span>Net profit</span><strong>{formatRupees(s.netProfitPaise)}</strong>
      <small>Avg. bill {formatRupees(s.avgOrderValuePaise)}</small></div>
    <article><h3>Payment mix</h3>{payments.map(([key,value])=><div key={key}>
      <span>{key==='upi'?'UPI':key}</span><progress max={total||1} value={Math.max(0,value)}/>{formatRupees(value)}
    </div>)}</article>
    <article><h3>Breakdown</h3>{Object.entries({GST:s.totalGstPaise,Expenses:s.totalExpensesPaise,Discounts:s.totalDiscountPaise}).map(([key,value])=>
      <div key={key}><span>{key}</span>{formatRupees(value)}</div>)}</article>
  </section>;
}

type Task={id:string;title:string;isCompleted:boolean};
export function StaffTasks(){
  const {data,setData,pending}=useRecords<Task[]>('tasks');
  const [title,setTitle]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function save(id?:string){
    if(busy||(!id&&!title.trim()))return;
    setBusy(true);setError('');
    try{
      const task=await apiFetch<Task>(id?'/api/v1/tasks/'+id+'/toggle':'/api/v1/tasks',
        id?{method:'PATCH'}:{method:'POST',body:JSON.stringify({title:title.trim()})});
      setData(rows=>id?rows?.map(r=>r.id===id?task:r):[task,...rows??[]]);
      if(!id)setTitle('');
    }catch{setError('Could not save task. Check your connection.')}
    finally{setBusy(false)}
  }
  if(!data)return pending;
  return <section className="space-y-3"><h2 className="text-xl font-bold">Tasks</h2>
    <form className="flex gap-2" onSubmit={e=>{e.preventDefault();void save()}}>
      <input className="app-control min-w-0 flex-1" placeholder="Task title" required maxLength={160} value={title} onChange={e=>setTitle(e.target.value)}/>
      <button className="app-primary" disabled={busy||!title.trim()}>Add task</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {!data.length&&<p>No tasks yet</p>}
    {data.map(task=><label className="flex gap-3 rounded-xl bg-white p-4 break-all" key={task.id}>
      <input type="checkbox" disabled={busy} checked={task.isCompleted} onChange={()=>void save(task.id)}/>
      {task.isCompleted?<s>{task.title}</s>:task.title}</label>)}
  </section>;
}

type LedgerRow={id:string;entryNumber:string;postingDate:string;description:string;totalDebitPaise:number;totalCreditPaise:number};
export function OutletLedger(){
  const {data,pending}=useRecords<LedgerRow[]>('accounting/outlet-ledger');
  if(!data)return pending;
  return <section className="space-y-3"><h2 className="text-xl font-bold">Outlet ledger</h2>
    {!data.length&&<p>No entries yet</p>}
    {data.map(row=><article key={row.id} className="rounded-xl bg-white p-4">
      <strong>{row.entryNumber} · {row.postingDate}</strong><p>{row.description}</p>
      Debit {formatRupees(row.totalDebitPaise)} · Credit {formatRupees(row.totalCreditPaise)}
    </article>)}</section>;
}

export function Reconciliation(){
  const {data,pending}=useRecords<{glBalancePaise:number;subledgerDuePaise:number;variancePaise:number;openCount:number;reconciled:boolean}>('accounting/receivables/reconcile');
  if(!data)return pending;
  return <section className="space-y-3 rounded-xl bg-white p-4"><h2 className="text-xl font-bold">Reconciliation</h2>
    <strong>{data.reconciled?'Balanced':'Review required'} · {data.openCount} open</strong>
    <p>Ledger balance {formatRupees(data.glBalancePaise)}</p><p>Receivables {formatRupees(data.subledgerDuePaise)}</p>
    <p>Difference {formatRupees(data.variancePaise)}</p></section>;
}

type Branch={id:string;name:string;code:string};
export function Hierarchy(){
  const {data,pending}=useRecords<Record<string,Branch[]>>('multi-outlet/hierarchy');
  if(!data)return pending;
  return <section className="space-y-3"><h2 className="text-xl font-bold">Hierarchy</h2>
    {['organizations','brands','outlets','terminals'].map(key=><article key={key} className="rounded-xl bg-white p-4">
      <strong className="capitalize">{key} · {data[key].length}</strong>
      {data[key].map(row=><p className="py-2" key={row.id}>{row.name} · {row.code}</p>)}
    </article>)}</section>;
}

type CashSession={id:string;status:string;openedAt:string;openingCashPaise:number;expectedCashPaise:number;actualCashPaise?:number};
export function CashSessions({outlet}:{outlet:string}){
  const {data,setData,pending}=useRecords<CashSession[]>('accounting/cash-sessions?outletId='+encodeURIComponent(outlet));
  const [amount,setAmount]=useState('');
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const current=data?.find(s=>s.status==='open');
  const paise=Math.round(Number(amount)*100);
  const variance=current&&paise!==current.expectedCashPaise;
  async function submit(){
    if(busy||!amount||!Number.isSafeInteger(paise)||paise<0)return;
    setBusy(true);setError('');
    try{
      const row=await apiFetch<CashSession>('/api/v1/accounting/cash-sessions/'+(current?current.id+'/close':'open'),{
        method:'POST',body:JSON.stringify(current?{actualCashPaise:paise,varianceReason:reason.trim()}:{openingCashPaise:paise,outletId:outlet})
      });
      setData(rows=>[row,...(rows??[]).filter(s=>s.id!==row.id)]);
      setAmount('');setReason('');
    }catch{setError('Session update failed. Refresh to verify the cash drawer before retrying.')}
    finally{setBusy(false)}
  }
  if(!data)return pending;
  return <section className="space-y-3"><h2 className="text-xl font-bold">Cash sessions</h2>
    <form className="grid gap-3 rounded-xl bg-white p-4" onSubmit={e=>{e.preventDefault();void submit()}}>
      {current&&<strong>Expected cash {formatRupees(current.expectedCashPaise)}</strong>}
      <label>{current?'Counted':'Opening'} cash (₹)
        <input className="app-control w-full" type="number" step="0.01" min="0" required value={amount} onChange={e=>setAmount(e.target.value)}/>
      </label>
      {variance&&<input className="app-control" placeholder="Reason for variance" required pattern=".*\S.*" value={reason} onChange={e=>setReason(e.target.value)}/>}
      {error&&<p role="alert">{error}</p>}
      <button disabled={busy} className="app-primary">{current?'Close':'Open'} cash session</button>
    </form>
    {data.map(s=><article className="rounded-xl bg-white p-4" key={s.id}>
      <strong>{new Date(s.openedAt).toLocaleString()} · {s.status}</strong>
      <p>Opening {formatRupees(s.openingCashPaise)} {s.actualCashPaise!=null&&' · Counted '+formatRupees(s.actualCashPaise)}</p>
    </article>)}
  </section>;
}
