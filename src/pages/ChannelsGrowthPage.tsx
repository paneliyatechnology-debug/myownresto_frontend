import { initialPanel } from '../routes/panel';
import {pollVisible} from '../api/poll';
import {canUseFeature} from '../routes/appRouter';
import {BookingsPage} from './BookingsPage';
import {BillingHistory} from './SubscriptionPanel';
import { PageMark } from '../components/ui/PageMark';
import { PlanChooser,featureLabels,type PlanPrice } from './PlanChooser';
import { useBusiness } from '../modules/multiOutlet/services/businessView';
import { SectionNav } from '../components/ui/SectionNav';
import { Crown, Megaphone, ChatText as MessageSquareText, Truck } from '@phosphor-icons/react';
import React, { useEffect, useState } from 'react';
import { apiAction, apiFetch, getSessionUser, formatRupees } from '../api/client';
import { openRazorpay } from '../modules/onlineOrdering/services/razorpayCheckout';

export function ChannelsGrowthPage({billingOnly=false,features,embedded=false}:{embedded?:boolean;billingOnly?:boolean;features?:string[]}={}) {
  const user=getSessionUser();
  const owner=user?.role==='owner';
  const has=(key:string)=>!billingOnly && !!user && canUseFeature(key,{...user,planFeatures:features});
  const channels=has('aggregators'), offers=has('adstudio'), guests=has('bookings');
  const biz = useBusiness();

  const [percentage, setPercentage] = useState(10);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<'plan' | 'channels' | 'guests'>(() => !billingOnly && (channels||offers) && initialPanel('plan',['channels'])==='channels' ? 'channels' : owner||has('ai')||billingOnly?'plan':'channels');
  const [aggOrders, setAggOrders] = useState<any[]>([]);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [sub, setSub] = useState<any>(null);
  const [plans, setPlans] = useState<PlanPrice[]>([]);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [mode,setMode] = useState<'test'|'live'>('test');
  const [requestedPlan, setRequestedPlan] = useState<string>();
  const quotedPrice = plans.find(p => p.planCode === requestedPlan)?.prices[billingCycle];
  const [automatic, setAutomatic] = useState(false);
  const renewal = sub?.renewal;
  const activePaid = sub && sub.planCode !== 'free' && !sub.paymentRequired && sub.status === 'active';
  const renewalPrice = plans.find(p=>p.planCode===sub?.planCode)?.prices[billingCycle];
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('How are sales today?');
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState('WELCOME10');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    try {
      setErr(null);
      if (view === 'plan') {
        const [subscription, planData] = await Promise.all([
          apiFetch('/api/v1/saas/subscription'),
          owner ? apiFetch<{ mode:'test'|'live'; plans: PlanPrice[] }>('/api/v1/saas/plans') : { mode:'test' as const, plans: [] },
        ]);
        setSub(subscription);
        const info=subscription as {paymentRequired:boolean;status:string;planCode:string;billingCycle:'monthly'|'yearly'};
        if(!sub && info.billingCycle && info.planCode!=='free') setBillingCycle(info.billingCycle);
        if(!sub && (info.paymentRequired || info.status==='trial')){
          setRequestedPlan(info.planCode);setBillingCycle(info.billingCycle);
        }
        if(!info.paymentRequired)window.dispatchEvent(new Event('billing-update'));
        setPlans(planData.plans); setMode(planData.mode);
      } else if (view === 'channels') {
        const [orders, offersList] = await Promise.all([
          channels?apiFetch<any[]>('/api/v1/growth/aggregator/orders'):[],
          offers?apiFetch<any[]>('/api/v1/adstudio/coupons'):[],
        ]);
        setAggOrders(orders);
        setCoupons(offersList);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load channels & growth data');
    }
  };

  useEffect(() => {
    setMsg(null);
    void load();
  }, [view]);

  useEffect(() => {
    const selection = sessionStorage.getItem('rasoios_selected_plan');
    if (selection) {
      sessionStorage.removeItem('rasoios_selected_plan');
      try {
        const { plan, cycle } = JSON.parse(selection);
        if (cycle === 'monthly' || cycle === 'yearly') setBillingCycle(cycle);
        if (typeof plan==='string') setRequestedPlan(plan);
        else setMsg('Your Free account is ready.');
      } catch { /* Ignore malformed saved selection. */ }
    }
  }, []);

  useEffect(() => {
    if (!channels || view !== 'channels') return;
    return pollVisible(async () => {
      setAggOrders(await apiFetch<any[]>('/api/v1/growth/aggregator/orders'));
    }, 30000);
  }, [view,channels]);

  const [bridge, setBridge] = useState({ restaurantId: '', enabled: false, outboundConfigured: false });
  const [bridgeSecret, setBridgeSecret] = useState('');
  useEffect(() => {
    if (channels && view === 'channels' && owner) {
      apiFetch<typeof bridge>('/api/v1/swiggy/connection').then(setBridge).catch(e => setErr(e.message));
    }
  }, [view, owner]);
  const saveBridge = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const result = await apiFetch<typeof bridge>('/api/v1/swiggy/connection', {
        method: 'PATCH', body: JSON.stringify({ restaurantId: bridge.restaurantId, enabled: bridge.enabled, ...(bridgeSecret ? { secret: bridgeSecret } : {}) }),
      });
      setBridge(result); setBridgeSecret(''); setMsg('Swiggy bridge settings saved'); setErr(null);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save connection'); }
    finally { setSaving(false); }
  };
  const updateChannel = async (a: any, status: string) => {
    setSaving(true);
    try {
      const live = a.rawPayload?.mode === 'bridge';
      const base = live ? '/api/v1/swiggy/orders/' + a.id : '/api/v1/growth/aggregator/' + a.id;
      await apiAction(base + (status === 'accept' ? '/accept' : '/status'), {
        method: status === 'accept' ? 'POST' : 'PATCH', ...(status === 'accept' ? {} : { body: JSON.stringify({ status }) }),
      });
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not update order'); }
    finally { setSaving(false); }
  };

  const simulateSwiggy = async () => {
    try {
      setErr(null);
      await apiAction('/api/v1/growth/aggregator/simulate/swiggy', { method: 'POST' });
      setMsg('Simulated incoming Swiggy order');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to simulate Swiggy order');
    }
  };

  const createCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      setErr(null);
      await apiAction('/api/v1/adstudio/coupons', {
        method: 'POST',
        body: JSON.stringify({ code: couponCode.trim().toUpperCase(), discountType: 'percent', discountValue: percentage }),
      });
      setMsg(`Coupon ${couponCode} created`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to create coupon');
    } finally { setSaving(false); }
  };

  const askAi = async () => {
    try {
      setErr(null);
      const res = await apiFetch<{ answer: string }>('/api/v1/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({ question: aiQuestion }),
      });
      setAiAnswer(res.answer);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'AI assistant request failed');
    }
  };

  // Keep an open billing screen in sync at the paid boundary and after bank authorisation.
  useEffect(() => {
    if (view !== 'plan' || !sub || checkoutBusy) return;
    const expiry = sub.expiresAt ? new Date(sub.expiresAt).getTime() : 0;
    const waiting = renewal?.active && (['created','pending','authenticated'].includes(renewal.status)
      || (renewal.status==='active' && !sub.expiresAt));
    const delay = waiting ? 30000 : expiry ? expiry - Date.now() + 1500 : 0;
    if (!delay || delay < 0) return;
    if (waiting) return pollVisible(load,30000);
    let timer: number | undefined;
    const check = () => {
      if (document.hidden || !navigator.onLine) return;
      const remaining = expiry + 1500 - Date.now();
      window.clearTimeout(timer);
      if (remaining > 0) timer = window.setTimeout(check,Math.min(2147483000,remaining));
      else void load();
    };
    check();
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('online',check);
    };
  }, [view, sub, checkoutBusy]);

  const manageRenewal = async (action: 'refresh'|'cancel') => {
    setErr(null);
    if (action === 'cancel' && !window.confirm('Stop future charges? Your paid access continues until expiry.')) return;
    setCheckoutBusy(true);
    setMsg(null);
    try {
      await apiAction('/api/v1/saas/renewal/' + action, {method:'POST',body:JSON.stringify({subscriptionId:renewal.subscriptionId})});
      setAutomatic(false);
      await load();
      if (action === 'cancel') setMsg('Auto-renewal stopped. Your paid term is unchanged.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Check your renewal with Razorpay.');
    } finally { setCheckoutBusy(false); }
  };

  const switchPlan = async (planCode:string) => {
    if (activePaid && sub.planCode !== planCode && !window.confirm('Switching plans replaces your current term immediately. Continue?')) return;
    try {
      setErr(null);
      setMsg(null);
      setCheckoutBusy(true);
      if (planCode !== 'free') {
        const recurring = automatic || renewal?.active;
        const cycle = renewal?.active ? renewal.cycle as 'monthly'|'yearly' : billingCycle;
        const expectedAmount=plans.find(p=>p.planCode===planCode)?.prices[cycle];
        const order = await apiFetch<{ mode:string; subscriptionId?:string; attemptId: string; keyId: string; razorpayOrderId: string; amount: number; currency: string }>('/api/v1/saas/checkout', {
          method: 'POST', body: JSON.stringify({ planCode, billingCycle:cycle, expectedAmount, recurring }),
        });
        if (order.mode!==mode || order.amount!==expectedAmount || !order.keyId.startsWith('rzp_'+mode+'_')) throw new Error('Payment details changed. Refresh before paying.');
        if (recurring) {
          if (!order.subscriptionId) throw new Error('Missing subscription. Refresh before continuing.');
          try {
            const payment = await openRazorpay({ key:order.keyId, subscription_id:order.subscriptionId, currency:'INR',
              name:'MyOwnResto '+planCode+' · '+cycle+' ('+mode+')', prefill:{name:'',contact:''} });
            await apiAction('/api/v1/saas/renewal/verify',{method:'POST',body:JSON.stringify({
              subscriptionId:order.subscriptionId,paymentId:payment.razorpay_payment_id,signature:payment.razorpay_signature,
            })});
            setRequestedPlan(undefined);
            setMsg('Authorisation submitted. Check the renewal status below.');
          } finally {
            setAutomatic(false);
            await load();
          }
          return;
        }
        const result = await openRazorpay({ key: order.keyId, order_id: order.razorpayOrderId, amount: order.amount, currency: order.currency, name: 'MyOwnResto '+planCode+' · '+billingCycle+' ('+mode+')', prefill: { name: '', contact: '' } });
        if (result.razorpay_order_id !== order.razorpayOrderId) throw new Error('Payment order mismatch. Contact support.');
        const verification=await apiFetch<{activated:boolean}>(`/api/v1/saas/checkout/${order.attemptId}/verify`, { method: 'POST', body: JSON.stringify({ paymentId: result.razorpay_payment_id, signature: result.razorpay_signature }) });
        if(!verification.activated) throw new Error('Payment received for review. Contact support before paying again.');
        setRequestedPlan(undefined);
        setSub(null);
        setMsg('Payment verified. Refreshing your licence…');
        await load();
        setMsg((mode==='test'?'Test payment':'Payment')+' verified. '+planCode.toUpperCase()+' activated.');
        return;
      }
      await apiAction('/api/v1/saas/subscription', {
        method: 'PATCH',
        body: JSON.stringify({ planCode }),
      });
      setMsg(`Switched SaaS plan to ${planCode.toUpperCase()}`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to switch subscription plan');
    } finally {
      setCheckoutBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {!billingOnly && <header className="page-heading"><div><PageMark /><h2>{channels||offers||guests||has('ai')?biz.label('growth', 'Channels & growth'):'Plan & billing'}</h2><p>{biz.tables ? 'Manage your plan, ordering channels and guest bookings.' : 'Manage your plan, ordering channels and offers.'}</p></div></header>}
      {err && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">{msg}</div>}

      <div className={billingOnly?"":"section-layout"}>
        {!billingOnly && <SectionNav label="Growth sections" current={view} onSelect={setView} items={[
          ...(owner||has('ai')?[{ id: 'plan' as const, label: has('ai')?'Assistant & plan':'Plan & billing' }]:[]),
          ...(channels||offers?[{id:'channels' as const,label:channels&&offers?'Channels & offers':channels?'Channels':'Offers'}]:[]),
          ...(guests && biz.tables ? [{ id: 'guests' as const, label: 'Waitlist & bookings' }] : []),
        ] as const} />}
        <div className="section-content">
      <div className={view === 'plan' ? !has('ai')?'':'growth-panels' : 'hidden'}>
        {has('ai') && <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-medium text-zinc-900">
            <MessageSquareText className="h-4 w-4 text-zinc-600" /> Owner Operations Assistant
          </h3>
          <div className="flex gap-2">
            <input
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-orange-500"
            />
            <button onClick={askAi} className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-700">
              Ask AI
            </button>
          </div>
          {aiAnswer && (
            <div className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 ring-1 ring-slate-200">
              {aiAnswer}
            </div>
          )}
        </section>}

        <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Crown className="h-4 w-4 text-orange-600" /> Billing plans
          </h3>
          {owner && !embedded && <BillingHistory />}
          {sub && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                  Plan: {sub.planCode.toUpperCase()}
                </span>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                  {sub.paymentRequired?'PAYMENT DUE':sub.status.toUpperCase()}{sub.status==='trial' && !sub.paymentRequired && ' until '+new Date(sub.expiresAt).toLocaleString('en-IN')}
                </span>
              </div>
              {!sub.paymentRequired && <div className="text-xs text-slate-500">
                {sub.expiresAt && <p className="mb-2 font-semibold">{sub.isTest?'Test licence':'Licence'} · {sub.billingCycle} · Valid until {new Date(sub.expiresAt).toLocaleString('en-IN')}</p>}
                {!embedded && <>Enabled: {(sub.entitlements || []).map((k:string)=>featureLabels[k] || k).join(', ')}</>}
              </div>}
              <p className="text-xs text-amber-700">{mode==='test'?'Razorpay Test Mode · Test licences only. No charge.':'One-time payment unless you authorise recurring billing.'}</p>
              {sub.expiredAt && <p role="status" className="text-sm text-amber-800">Licence expired on {new Date(sub.expiredAt).toLocaleDateString('en-IN')}. Review the available plans.</p>}
              {owner && renewal && <div className="rounded-xl bg-[#f7efe1] p-3 space-y-2 text-sm">
                <strong>Auto-renewal · {renewal.plan} · {formatRupees(renewal.amount)} {renewal.cycle}</strong>
                <p role="status">{({
                  created:'Awaiting authorisation. No recurring access granted yet.',
                  authenticated:'Authorised. Waiting for your first paid invoice.',
                  active:'Active. Access follows your paid invoices.',
                  pending:'Payment failed. Razorpay will retry. Access lasts until the paid term ends.',
                  halted:'Retries exhausted. Stop this mandate and set up payment again.',
                  paused:'Renewals paused. No extension until payment succeeds.',
                  cancelled:'Cancelled. No future charges.',
                  completed:'Mandate completed. No further renewals.',
                  expired:'Authorisation expired. Choose a plan to try again.',
                } as Record<string,string>)[renewal.status] || renewal.status}</p>
                {renewal.active && <>
                  <p>Stop auto-renewal before changing plans or paying manually.</p>
                  {renewal.nextCharge && !['created','paused','halted'].includes(renewal.status) && <p>Next charge · {new Date(renewal.nextCharge).toLocaleString('en-IN')}</p>}
                  <div className="flex flex-wrap gap-2">
                    {renewal.status==='created' && <button disabled={checkoutBusy} className="rounded-lg bg-[#123c32] text-white p-2" onClick={()=>switchPlan(renewal.plan)}>Resume authorisation</button>}
                    <button className="rounded-lg bg-white p-2" disabled={checkoutBusy} onClick={()=>manageRenewal('refresh')}>Refresh renewal</button>
                    <button className="rounded-lg bg-white text-red-700 p-2" disabled={checkoutBusy} onClick={()=>manageRenewal('cancel')}>Stop auto-renewal</button>
                  </div>
                </>}
              </div>}
              {owner && !renewal?.active && <>
                <label className="flex items-start gap-2 p-3 bg-green-50 rounded-xl text-sm">
                  <input type="checkbox" className="mt-1" checked={automatic} disabled={checkoutBusy} onChange={e=>setAutomatic(e.target.checked)} />
                  <span>Enable auto-renewal with Razorpay<br/><small>Same price every {billingCycle==='monthly'?'month for up to 120 payments':'year for up to 10 payments'}. Stop before the next charge. Existing paid plans renew at expiry.</small></span>
                </label>
                {activePaid && !renewalPrice && <p>This plan is unavailable for renewal. Choose another published plan.</p>}
                {activePaid && renewalPrice && <button className="rounded-lg bg-[#123c32] text-white p-3" disabled={checkoutBusy}
                  onClick={()=>switchPlan(sub.planCode)}>{automatic?'Authorise auto-renewal for':'Renew'} {sub.planCode} · {formatRupees(renewalPrice)} {billingCycle}</button>}
              </>}
              {owner && !renewal?.active && requestedPlan && quotedPrice && (sub.planCode==='free'||sub.paymentRequired||sub.status==='trial') ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f7efe1] p-3 text-sm">
                  <strong>{plans.find(p=>p.planCode===requestedPlan)?.name} · {billingCycle} · ₹{(quotedPrice / 100).toLocaleString('en-IN')}</strong>
                  <button type="button" disabled={checkoutBusy} onClick={() => switchPlan(requestedPlan)}
                    className="rounded-lg bg-[#123c32] px-4 py-3 font-semibold text-white disabled:opacity-60">
                    {checkoutBusy ? 'Processing…' : mode === 'test' ? 'Continue to Razorpay Test' : 'Continue to Razorpay'}
                  </button>
                </div>
              ) : null}
              {owner ? !renewal?.active && <PlanChooser testMode={mode==="test"} plans={plans} current={sub.paymentRequired||sub.status==='trial'?'free':sub.planCode} cycle={billingCycle}
                setCycle={setBillingCycle} busy={checkoutBusy} renewOnly={automatic && sub.planCode!=='free' && !sub.paymentRequired && sub.status!=='trial'} onChoose={switchPlan} /> : <p className="text-sm">Only the owner can change the plan.</p>}
            </>
          )}
        </section>
      </div>

      <div className={view === 'channels' ? 'growth-panels' : 'hidden'}>
        {channels && <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Truck className="h-4 w-4 text-orange-600" /> Aggregators (Swiggy / Zomato)
            </h3>
            <button onClick={simulateSwiggy} className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800">
              Simulate Swiggy Order
            </button>
          </div>
          {owner && <form onSubmit={saveBridge} className="space-y-3 rounded-xl border border-slate-200 p-4">
            <h4 className="font-semibold">Swiggy partner bridge</h4>
            <label className="block text-sm">Restaurant ID
              <input required className="app-input w-full" value={bridge.restaurantId} onChange={e => setBridge({ ...bridge, restaurantId: e.target.value })} />
            </label>
            <label className="block text-sm">Bridge signing secret
              <input type="password" autoComplete="new-password" className="app-input w-full" placeholder="Leave blank to keep existing secret" value={bridgeSecret} onChange={e => setBridgeSecret(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bridge.enabled} onChange={e => setBridge({ ...bridge, enabled: e.target.checked })} /> Enable incoming orders</label>
            <p className="text-xs">Status delivery {bridge.outboundConfigured ? 'configured' : 'requires SWIGGY_BRIDGE_STATUS_URL on the server'}. Partner bridge setup is required.</p>
            <button disabled={saving} className="app-primary">Save connection</button>
          </form>}
          <div className="divide-y divide-slate-100">
            {aggOrders.map((a) => (
              <div key={a.id} className="flex flex-wrap gap-2 items-center justify-between py-2.5 text-sm">
                <span>
                  <strong className="uppercase">{a.provider}</strong> #{a.externalOrderId}
                </span>
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                  {a.status}
                </span>
                <div className="flex gap-2">
                  {((a.status === 'new' || a.status === 'pending') ? ['accept', 'rejected'] :
                    a.status === 'accepted' ? ['preparing'] : a.status === 'preparing' ? ['ready'] :
                    a.status === 'ready' ? ['picked_up'] : a.status === 'picked_up' ? ['delivered'] : []).map(status =>
                    <button key={status} disabled={saving} className="app-secondary" onClick={() => updateChannel(a, status)}>
                      {status === 'accept' ? 'Accept' : status.replace('_', ' ')}
                    </button>)}
                </div>
              </div>
            ))}
          </div>
        </section>}

        {offers && <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Megaphone className="h-4 w-4 text-orange-600" /> AdStudio Coupons ({coupons.length})
          </h3>
          <form onSubmit={createCoupon} className="flex flex-wrap items-center gap-2">
            <input
              required aria-label="Coupon code" maxLength={32} pattern=".*\S.*" value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none"
            />
            <label className="text-xs">Discount %
              <input className="ml-2 w-20 border p-2" type="number" required min={1} max={100}
                value={percentage || ''} onChange={e => setPercentage(Number(e.target.value))} />
            </label>
            <button type="submit" disabled={saving} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700">
              Create coupon
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            {coupons.map((c) => (
              <span key={c.id} className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 ring-1 ring-amber-200">
                {c.code} ({c.discountType === 'flat' ? formatRupees(c.discountValue) : c.discountValue + '%'})
              </span>
            ))}
          </div>
        </section>}
      </div>

      {guests && biz.tables && view==='guests' && <BookingsPage embedded/>}
        </div>
      </div>
    </div>
  );
}
