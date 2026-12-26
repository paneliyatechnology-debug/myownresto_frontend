import { QRCodeSVG } from 'qrcode.react';
import { DirectUpiSettings } from './DirectUpiSettings';
import { openTestRazorpayCheckout } from '../modules/onlineOrdering/services/razorpayCheckout';
import { useEffect, useState } from 'react';
import { CreditCard } from '@phosphor-icons/react';
import { rupeesInput } from '../utils/rupeesInput';
import { apiFetch } from '../api/client';

type Preview = {expiresAt:number} & ({imageUrl:string}|{linkId:string;checkoutUrl:string});
interface PaymentSettings { configured: boolean; enabled: boolean; keyId: string | null; mode: 'test' | 'live' | null; lastVerifiedAt: string | null; updatedAt: string | null }

export function RazorpaySettingsPanel({outlet}:{outlet?:string}) {
  const [status, setStatus] = useState<PaymentSettings | null>(null);
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [mode, setMode] = useState<'test' | 'live'>('test');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiFetch<PaymentSettings>('/api/v1/payments/razorpay/settings')
      .then((data) => { if (active) setStatus(data); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : 'Unable to load payment settings'); });
    return () => { active = false; };
  }, []);

  const [testAmount, setTestAmount] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  useEffect(() => {
    if (!preview) return;
    const expiry = window.setTimeout(() => setPreview(null), Math.max(0, preview.expiresAt - Date.now()));
    return () => window.clearTimeout(expiry);
  }, [preview]);

  const checkout = async () => {
    const amountPaise=rupeesInput(testAmount);
    if (!Number.isSafeInteger(amountPaise)||amountPaise<100||amountPaise>10000000) {
      setError('Enter a test amount between ₹1 and ₹1,00,000.');
      return;
    }
    setBusy(true);setMessage('');setError('');
    const path='/api/v1/payments/razorpay/settings/test-checkout';
    try {
      const order=await apiFetch<{key:string;order_id:string;amount:number;currency:string}>(path,{method:'POST',body:JSON.stringify({amountPaise})});
      const result=await openTestRazorpayCheckout({...order,name:outlet||'Test payment',prefill:{name:'',contact:''}});
      if(result.razorpay_order_id!==order.order_id)throw new Error('Test order mismatch');
      await apiFetch(path,{method:'POST',body:JSON.stringify({...result,amountPaise})});
      setMessage('Razorpay test payment verified. No POS bill was changed.');
    } catch(e) {setError(e instanceof Error?e.message:'Test checkout failed');}
    finally {setBusy(false);}
  };

  const checkTestPayment = async (linkId:string) => {
    setBusy(true);setError('');setMessage('');
    try {
      const result = await apiFetch<{paid:boolean;status:string}>('/api/v1/payments/razorpay/settings/test-qr/status',{
        method:'POST',body:JSON.stringify({amountPaise:rupeesInput(testAmount),linkId}),
      });
      if(result.paid) setPreview(null);
      setMessage(result.paid?'Test payment verified. No POS bill changed.':'Test checkout status · '+result.status);
    } catch(e) {setError(e instanceof Error?e.message:'Unable to verify test checkout');}
    finally {setBusy(false);}
  };

  const generateTestQr = async () => {
    const amountPaise = rupeesInput(testAmount);
    setMessage('');
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 10000000) {
      setError('Enter a test amount between ₹1 and ₹1,00,000 with up to two decimals.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setPreview(await apiFetch<Preview>('/api/v1/payments/razorpay/settings/test-qr', {
        method:'POST', body:JSON.stringify({amountPaise}),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to generate test QR');
    } finally {
      setBusy(false);
    }
  };

  const run = async (path: string, body: object, success: string) => {
    setPreview(null); setBusy(true); setError(''); setMessage('');
    try {
      const updated = await apiFetch<PaymentSettings>(path, { method: 'POST', body: JSON.stringify(body) });
      setStatus(updated); setMessage(success);
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to update payment settings'); return false; }
    finally { setBusy(false); }
  };
  return <><DirectUpiSettings outlet={outlet}/><section className="rounded-2xl border border-[#e4dac9] bg-white p-4 sm:p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex gap-3"><span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-900"><CreditCard className="h-5 w-5" /></span><div><h3 className="font-bold text-slate-900">Razorpay · {outlet || 'Selected outlet'}</h3><p className="mt-1 text-xs text-slate-500">Payments go to the Razorpay account you connect for this outlet. No default account is used.</p></div></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{status ? status.enabled ? 'Enabled' : status.configured ? 'Configured' : 'Not connected' : 'Loading'}</span></div>
    {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    {status?.configured && <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Key ID: {status.keyId} · {status.mode === 'live' ? 'Live' : 'Test'} mode · Last successful test: {status.lastVerifiedAt ? new Date(status.lastVerifiedAt).toLocaleString() : 'Not tested'} · Updated: {status.updatedAt ? new Date(status.updatedAt).toLocaleString() : '—'}<br />Key secret and webhook secret: saved securely ••••••••</div>}
    {status && <div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => {setKeySecret('');setWebhookSecret('');setKeyId('');setMode(status.mode || 'test');setEditing(v => !v)}} className="rounded-xl bg-[#123d32] px-4 py-2 text-xs font-semibold text-white">{editing ? 'Cancel' : status.configured ? 'Update credentials' : 'Connect account'}</button>{status.configured && <><button type="button" disabled={busy} onClick={() => void run('/api/v1/payments/razorpay/settings/test', {}, 'Connection verified.')} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold disabled:opacity-50">Test connection</button><button type="button" disabled={busy || (!status.enabled && !status.lastVerifiedAt)} onClick={() => void run('/api/v1/payments/razorpay/settings/enabled', { enabled: !status.enabled }, status.enabled ? 'Online payments disabled.' : 'Payment account enabled.')} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold disabled:opacity-50">{status.enabled ? 'Disable' : 'Enable'}</button></>}</div>}
    {status?.mode === 'test' && !editing && (
      <section className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <h4 className="font-bold">Test mode · No real payments</h4>
        <p className="mt-1 text-xs">Connection verification checks your keys. Enabling Test mode will not settle live POS bills. Use verified Live keys for customer payments.</p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold">Test amount (₹)
            <input className="app-control mt-1 block w-36" inputMode="decimal" value={testAmount}
              disabled={busy} onChange={e=>{setTestAmount(e.target.value);setPreview(null);}} />
          </label>
          <button type="button" disabled={busy || !status.lastVerifiedAt || !!preview} className="app-secondary" onClick={generateTestQr}>Generate test QR</button>
          <button type="button" disabled={busy || !status.lastVerifiedAt} className="app-secondary" onClick={checkout}>Test checkout</button>
        </div>
        {preview && <figure className="mt-3">
          {'checkoutUrl' in preview ? <>
            <p className="mb-2 text-sm font-semibold">Test checkout · ₹{testAmount}</p>
            <p className="mb-2 text-xs">Razorpay UPI QR is unavailable. Scan with your phone camera to open a sandbox checkout in your browser.</p>
            <QRCodeSVG value={preview.checkoutUrl} size={208} marginSize={4} className="max-w-full" />
            <div className="my-2 flex flex-wrap items-center gap-3">
              <a href={preview.checkoutUrl} target="_blank" rel="noopener noreferrer" className="underline">Open test payment</a>
              <button type="button" className="app-secondary" disabled={busy} onClick={()=>checkTestPayment(preview.linkId)}>Check payment</button>
            </div>
          </> : <img src={preview.imageUrl} alt="Sandbox UPI QR" referrerPolicy="no-referrer" className="w-52 max-w-full" />}
          <figcaption className="mt-1 text-xs">Sandbox only · Expires at {new Date(preview.expiresAt).toLocaleTimeString()}. Do not use a real payment app.</figcaption>
        </figure>}
      </section>
    )}
    {editing && <form className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); if (!keyId.trim().startsWith(`rzp_${mode}_`)) { setError(`Enter a Razorpay ${mode} mode key ID.`); return; } if (await run('/api/v1/payments/razorpay/settings', { keyId: keyId.trim(), keySecret, webhookSecret }, 'Connection verified. Enable payments when ready.')) { setKeyId(''); setKeySecret(''); setWebhookSecret(''); setEditing(false); } }}>
      <label className="text-xs font-semibold text-slate-700 sm:col-span-2">Environment<select value={mode} onChange={(e) => setMode(e.target.value as 'test' | 'live')} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"><option value="test">Test mode</option><option value="live">Live mode</option></select></label>
      <label className="text-xs font-semibold text-slate-700">Key ID<input required value={keyId} onChange={(e) => setKeyId(e.target.value)} autoComplete="off" placeholder="Enter your own key ID" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></label>
      <label className="text-xs font-semibold text-slate-700">Key secret<input required type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} autoComplete="new-password" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></label>
      <label className="text-xs font-semibold text-slate-700 sm:col-span-2">Webhook secret<input required type="password" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} autoComplete="new-password" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" /></label>
      <button disabled={busy} className="rounded-xl bg-[#123d32] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 sm:col-span-2">{busy ? 'Saving…' : 'Verify & save'}</button>
    </form>}
    <div className="mt-4 rounded-xl bg-[#fff7e8] p-3 text-xs leading-5 text-[#123d32]">
      <strong>Advance bookings &amp; refunds</strong>
      <p>Enable advance payments and customer cancellation in Online &amp; QR → Menu &amp; Online Settings. Cancelling before arrival and before check-in or preparation starts a full refund to the original payment method.</p>
      <p>Disabling new payments keeps existing refunds active. Keep the original keys valid until refunds finish.</p>
    </div>
    <p className="mt-4 text-xs text-slate-500 break-words">Connect your own Razorpay account to receive online payments. Manage API keys and webhook settings in the <a className="text-emerald-900 underline" href="https://dashboard.razorpay.com/" target="_blank" rel="noreferrer">Razorpay dashboard</a>. Enable advance payment in Online & QR settings. Configure payment.captured and refund.processed webhooks at your public API host under /api/v1/public/booking-webhook.</p>
  </section></>;
}
