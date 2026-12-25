import { initialPanel } from '../routes/panel';
import { downloadInvoice } from '../utils/invoicePdf';
import {SubscriptionBuyer} from './SubscriptionBuyer';
import { lazy, Suspense, useContext, useEffect, useState } from 'react';
import { Crown, DownloadSimple, ClockCounterClockwise, Receipt } from '@phosphor-icons/react';
import { PlanSummary } from '../PlanFeatures';
import { apiFetch } from '../api/client';
import { navigateTo } from '../routes/appRouter';

const Billing = lazy(() => import('./ChannelsGrowthPage').then(m => ({default:m.ChannelsGrowthPage})));

type Entry = {
  id: string;
  date: string;
  plan: string;
  cycle?: string;
  status?: string;
  expires?: string;
  action?: string;
  test?: boolean;
  amount?: number;
  invoice?: string;
  invoiceNumber?: string;
  business?: string;
  payment?: string;
  recurring?: boolean;
};
type Result = { items: Entry[]; more: boolean };
const date = (value: string | number) => new Date(value).toLocaleDateString('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
});
const price = (amount: number) => (amount / 100).toLocaleString('en-IN', {minimumFractionDigits: 2});
const label = (value?: string) => value?.replace(/[_-]/g, ' ').replace(/^./, c => c.toUpperCase());
const expiry = (value: string) => date(Date.parse(value) - 1);

export function SubscriptionPanel({onManage}: {onManage?: () => void}) {
  const plan = useContext(PlanSummary);
  if (!plan?.planCode) return onManage ? null : <BillingHistory />;
  const end = plan.expiresAt;
  const days = end && Math.ceil((Date.parse(end) - Date.now()) / 86400000);
  return <section aria-label="Your subscription" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#dedfcd] bg-[#fffef9] px-4 py-3 text-sm text-[#123c32]">
    <span className="rounded-xl bg-[#ffdfbb] p-2"><Crown size={20} /></span>
    <div className="min-w-0 flex-1 basis-52">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="break-words">{label(plan.planCode)} plan</strong>
        <span className="rounded-full bg-[#e2f1e6] px-2 py-1 text-xs font-semibold">{label(plan.status)}</span>
        {plan.isTest && <span className="text-xs font-bold text-orange-800">Test mode</span>}
      </div>
      <p className="mt-1 text-xs text-[#52675f]">
        {plan.billingCycle && plan.planCode !== 'free' && label(plan.billingCycle) + ' · '}
        {end ? 'Valid through ' + expiry(end) + ' · ' + (days && days > 0 ? days + (days === 1 ? ' day left' : ' days left') : 'Expired') : 'No expiry'}
      </p>
    </div>
    <div className="flex flex-wrap gap-2">
      {!onManage && <BillingHistory />}
      <button className="rounded-lg bg-[#123c32] px-3 py-2 text-xs font-semibold text-white" onClick={onManage ?? (() => navigateTo('/subscription?manage=1'))}>{onManage ? 'Upgrade & renew' : 'Manage plan'}</button>
    </div>
  </section>;
}

const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-[#d5dfda] bg-white px-3 py-2 text-xs font-semibold text-[#123c32] hover:bg-[#edf5ee] disabled:opacity-50';

export function BillingHistory() {
  return <button className={button} onClick={() => navigateTo('/subscription')}>
    <ClockCounterClockwise size={16}/> History &amp; invoices
  </button>;
}

export function SubscriptionPage() {
  const [view, setView] = useState(() => new URLSearchParams(location.search).has('manage') ? 'manage' : initialPanel('payments',['manage','plans','buyer']));
  const [opened, setOpened] = useState(view === 'manage');
  const select = (next: string) => {
    setPage(0);
    setView(next);
    if (next === 'manage') setOpened(true);
    window.history.replaceState(window.history.state,'',next === 'manage' ? '/subscription?manage=1' : '/subscription');
  };
  const [page, setPage] = useState(0);
  const [retry, refresh] = useState(0);
  const [data, setData] = useState<Result>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (view === 'manage' || view === 'buyer') return;
    let active = true;
    setData(undefined);
    setError(false);
    setFailed(false);
    apiFetch<Result>('/api/v1/saas/history?view=' + view + '&page=' + page)
      .then(result => { if (active) setData(result); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [view, page, retry]);
  async function download(row: Entry) {
    setBusy(row.id);
    setFailed(false);
    try { await invoice(row); }
    catch { setFailed(true); }
    finally { setBusy(''); }
  }
  return <div className="mx-auto max-w-6xl space-y-4 text-sm text-[#123c32]">
    <header className="flex items-center gap-3">
      <span className="rounded-xl bg-[#123c32] p-3 text-[#ffbf87]"><Receipt size={22}/></span>
      <div>
        <h2 className="font-serif text-2xl sm:text-3xl">Subscription history</h2>
        <p className="mt-1 text-xs text-[#586c64]">Review plan changes and download payment invoices.</p>
      </div>
    </header>
    <SubscriptionPanel onManage={() => select('manage')}/>
    <section aria-label="Billing records" className="overflow-hidden rounded-2xl border border-[#e7dfd0] bg-white shadow-sm">
    <div className="border-b border-[#e7dfd0] bg-[#fffdf7] p-4">
      <div className="flex flex-wrap gap-2">
        {['payments', 'plans', 'manage', 'buyer'].map(v => <button key={v} aria-pressed={view === v}
          className={view === v ? 'rounded-lg bg-[#123c32] px-3 py-2 text-xs font-bold text-white' : button}
          onClick={() => select(v)}>{v === 'payments' ? 'Payments & invoices' : v === 'plans' ? 'Plan history' : v === 'buyer' ? 'GST details' : 'Plan & auto-renewal'}</button>)}
      </div>
      {view !== 'manage' && failed && <p role="alert">Could not download PDF. Please retry.</p>}
    </div>
    <div hidden={view !== 'manage'}>
      <button className="m-3 text-xs font-semibold underline" onClick={()=>select('buyer')}>Check hotel GST details before payment</button>
      <Suspense fallback={<p className="p-4">Loading plans…</p>}>
        {opened && <Billing billingOnly embedded />}
      </Suspense>
    </div>
    {view === 'buyer' && <SubscriptionBuyer />}
    <div hidden={view === 'manage' || view === 'buyer'} className="divide-y px-4">
      {error ? <p role="alert">Could not load history. <button className={button} onClick={() => refresh(retry+1)}>Retry</button></p>
        : !data ? <p>Loading history…</p> : !data.items.length && <div className="flex flex-col items-center gap-2 px-3 py-12 text-center" role="status">
          <span className="rounded-full bg-[#e7f2eb] p-4">{view === 'payments' ? <Receipt size={26}/> : <ClockCounterClockwise size={26}/>}</span>
          <strong className="text-base">{view === 'payments' ? 'No payments yet' : 'No plan changes yet'}</strong>
          <p className="text-[#586c64]">{view === 'payments' ? 'Your invoices will appear here after a successful payment.' : 'Plan changes and renewals will appear here.'}</p>
        </div>}
      {data?.items.map(row => <article key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div className="min-w-0 break-words">
          <p><strong>{label(row.plan)}</strong> {row.cycle && ' · ' + label(row.cycle)} {row.test && <b className="text-xs text-orange-800"> · Test mode</b>}</p>
          <p className="my-1 text-xs text-[#51655e]">{date(row.date)} · {label(row.status || row.action)} {row.recurring && ' · Auto-renewal'}</p>
          {row.expires && <p className="text-xs">Valid through {expiry(row.expires)}</p>}
          {row.invoiceNumber && <p className="my-1 font-semibold">GST invoice · {row.invoiceNumber}</p>}
          {row.payment && <p className="text-xs">{row.payment}</p>}
        </div>
        {row.amount != null && <div className="flex flex-wrap items-center gap-3">
          <strong>₹{price(row.amount)}</strong>
          {row.invoice && <button disabled={!!busy} className={button} onClick={() => download(row)}>
            <DownloadSimple size={16}/>{busy === row.id ? 'Preparing…' : row.invoiceNumber ? 'GST invoice PDF' : 'Receipt PDF'}
          </button>}
        </div>}
      </article>)}
      {(page > 0 || data?.more) && <div className="flex items-center justify-between py-3">
        <button className={button} disabled={!page} onClick={() => setPage(page-1)}>Previous</button>
        Page {page+1}
        <button className={button} disabled={!data?.more} onClick={() => setPage(page+1)}>Next</button>
      </div>}
    </div>
    </section>
  </div>;
}

async function invoice(row: Entry) {
  type Profile = {name:string; address:string; gstin:string; logo:string; email:string;
    phone:string; footer:string; sac:string; rate?:number};
  const details = await apiFetch<{tax?:{number:string; origin:string; place:string; net:number; parts:{label:string;rate:number;value:number}[]};issuer?:Profile; buyerGstin?:string; buyerAddress?:string}>('/api/v1/saas/invoices/' + row.invoice);
  const {issuer:company,tax}=details;
  const total=row.amount!;
  const net=tax?.net ?? total;
  await downloadInvoice({
    title:tax?'GST tax invoice':'Payment receipt',
    reference:(row.test?'TEST - ':'')+(tax?.number || row.invoice),
    status:row.test?'TEST PAYMENT - NOT VALID FOR TAX CREDIT':'PAID',
    logo:company?.logo,
    groups:[
      ['Supplier',[company?.name || 'MyOwnResto',company?.address,
        [company?.email,company?.phone].filter(Boolean).join(' | '),
        company?.gstin && 'GSTIN '+company.gstin,tax && 'Supplier state '+tax.origin]],
      ['Billed to',[row.business,details.buyerAddress,details.buyerGstin && 'GSTIN '+details.buyerGstin,
        tax && 'Place of supply '+tax.place+'   /   Reverse charge - No']],
      ['Payment',[date(row.date)+' IST  /  Razorpay '+(row.recurring?'auto-renewal':'one-time payment'),row.payment]]
    ],
    items:[{name:['POS software subscription',label(row.plan),label(row.cycle),company?.sac && 'SAC '+company.sac].filter(Boolean).join(' / '),qty:'1',rate:net,amount:net}],
    totals:tax?[['Taxable value',net],...tax.parts.map((part):[string,number]=>[part.label+' ('+part.rate/100+'%)',part.value])]:[],
    final:[row.test?'Simulated amount':tax?'Total paid (GST included)':'Total paid',total],
    notes:[row.test?'Test payment only. No money collected.':'',tax?'':'Subscription payment confirmation. Not a GST tax invoice.',company?.footer],
    signature:!!tax,
  });
}
