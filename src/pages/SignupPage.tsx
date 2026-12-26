import { BusinessType } from '../modules/multiOutlet/components/BusinessType';
import type { OutletType } from '../modules/multiOutlet/types/multiOutlet';
import { useState, type FormEvent } from 'react';
import { ArrowRight, Buildings, Envelope, Phone, Storefront, User } from '@phosphor-icons/react';
import { usePublicPrices } from './usePublicPrices';
import { apiFetch, setSession, type SessionUser } from '../api/client';
import { AuthLayout, AuthField, PinField } from './AuthLayout';

export function SignupPage({ onSignup }: { onSignup: (user: SessionUser) => void }) {
  const params = new URLSearchParams(window.location.search);
  const plan = params.get('plan');
  const selected = plan || '';
  const cycle = params.get('cycle') === 'yearly' ? 'yearly' : 'monthly';
  const {trial,plans, mode, loading, priceError, retry} = usePublicPrices();
  const amount = plans.find(p => p.planCode === selected)?.prices[cycle];
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outletType, setOutletType] = useState<OutletType | ''>('');
  const singleUnit = outletType === 'food_truck' || outletType === 'shop' || outletType === 'qsr' || outletType === 'cloud_kitchen';
  const [form, setForm] = useState({
    businessName: '',
    ownerName: '',
    ownerPhone: '', email: '',
    outletName: '',
    ownerPin: '',
  });

  const trialDays=trial?.enabled?trial.days:0;
  if(!selected || !amount)return <AuthLayout signup><p>{loading && selected?'Checking plan…':'Choose an available plan before creating an account.'}</p><a className="underline" href="/plans#pricing">View plans</a></AuthLayout>;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (!outletType) {
        document.querySelector<HTMLButtonElement>('#create-account .business-trigger')?.focus();
        throw new Error('Select your business type.');
      }
      const phone = form.ownerPhone.replace(/[\s()-]/g, '');
      if (!/^\+?[1-9]\d{7,14}$/.test(phone)) {
        throw new Error('Enter a valid mobile number.');
      }
      if (!/^\d{4,6}$/.test(form.ownerPin)) {
        throw new Error('PIN must contain 4–6 digits.');
      }
      const result = await apiFetch<{
        outlet: { id: string; name: string; code: string; outletType: OutletType };
        tokens: { accessToken: string; refreshToken: string; user: SessionUser };
      }>('/api/v1/auth/signup', {
        method: 'POST',
        body: JSON.stringify({ ...form, planCode:selected,billingCycle:cycle,expectedAmount:amount,trialDays,businessName:form.businessName.trim(), ownerName:form.ownerName.trim(),
          outletType, ownerPhone: phone, outletName:(singleUnit ? form.businessName : form.outletName).trim(),
          outletCode:outletType==='food_truck' ? 'TRUCK-01' : 'MAIN-01' }),
      });
      setSession(result.tokens.accessToken, result.tokens.user, result.tokens.refreshToken);
      // Seed the outlet before the first workspace render, even before cloud sync.
      await import('../modules/multiOutlet/services/outletCache')
        .then(({ cacheServerOutlets }) => cacheServerOutlets([result.outlet], result.tokens.user.tenantId))
        .catch(() => undefined);
      sessionStorage.setItem('rasoios_selected_plan', JSON.stringify({ plan: selected, cycle }));
      onSignup(result.tokens.user);
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      setError(!message || /Internal Server Error|Failed to fetch|NetworkError/i.test(message)
        ? 'Cannot confirm signup. Check the POS server connection before retrying.' : message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout signup>
      <form onSubmit={submit}>
        {selected !== 'free' && <div className="rounded-xl bg-[#f7efe1] px-4 py-3 text-sm text-[#123c32] mb-4">
          <div className="flex flex-wrap justify-between gap-1 font-bold">
            <span>{plans.find(p=>p.planCode===selected)?.name} · {cycle === 'yearly' ? 'Yearly' : 'Monthly'}</span>
            <span>{amount ? '₹' + (amount / 100).toLocaleString('en-IN') : loading ? 'Loading price…' : 'Price unavailable'}</span>
          </div>
          {priceError && <p role="alert">{amount ? 'Last known price.' : 'Pricing server unavailable.'} <button type="button" className="underline" onClick={retry}>Retry pricing</button></p>}
          <p className="mt-1 text-xs">{trialDays ? 'Free for '+trialDays+' days. Pay to continue afterwards.' : 'Payment via Razorpay required to unlock the POS.'}
            {mode === 'test' && ' Test mode only. No money will be charged.'}</p>
        </div>}
        <BusinessType value={outletType} onChange={type => { setOutletType(type); setError(''); }} />
        <div className="auth-fields">
          <AuthField label="Business name" icon={Storefront} required autoComplete="organization"
            value={form.businessName} placeholder="Your trading name"
            onChange={e => setForm({ ...form, businessName: e.target.value })} />
          <AuthField label="Owner name" icon={User} required autoComplete="name"
            value={form.ownerName} placeholder="Your full name"
            onChange={e => setForm({ ...form, ownerName: e.target.value })} />
          <AuthField label="Login email (optional)" icon={Envelope} type="email" autoComplete="email" maxLength={254}
            value={form.email} placeholder="owner@example.com" onChange={e => setForm({ ...form, email: e.target.value })} />
          <AuthField label="Mobile number (+91 optional)"  icon={Phone} type="tel" required autoComplete="tel"
            value={form.ownerPhone} placeholder="+91 98765 43210"
            onChange={e => setForm({ ...form, ownerPhone: e.target.value })} />
          {!singleUnit && <AuthField label="Main outlet name" icon={Buildings} required
            value={form.outletName} placeholder="e.g. Main Branch"
            onChange={e => setForm({ ...form, outletName: e.target.value })} />}
          <PinField signup value={form.ownerPin} onChange={ownerPin => setForm({ ...form, ownerPin })} />
        </div>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy||loading||priceError}>
          {busy ? 'Creating account…' : <>{trialDays ? 'Start '+trialDays+'-day trial' : 'Create account & review plan'} <ArrowRight size={19} weight="bold" /></>}
        </button>
      </form>
      <p className="auth-help">
        {selected === 'free' ? 'Starting on the free plan.' : 'Want a different plan?'}
        {' '}<a href="/#pricing">View plans</a>
      </p>
    </AuthLayout>
  );
}
