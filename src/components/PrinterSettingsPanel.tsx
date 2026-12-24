import { UsbPrinterSetup } from './UsbPrinterSetup';
import { CookingPot, Printer, Receipt } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { apiFetch, getSessionUser } from '../api/client';
import { submitBill } from '../services/directPrint';
import { calculateBill } from '../services/billing';
import type { CartLine } from '../types/pos';
import { baudRates, loadProfile, papers, saveProfile, thermal, validProfile,
  type DocumentKind, type Paper, type PrintProfile, type ServerPrinter } from '../utils/printerProfiles';
import { isWebSerialSupported } from '../utils/thermalPrint';
import { KotPrintModal } from './KotPrintModal';
import { ReceiptModal } from './ReceiptModal';

const input = 'mt-1 block min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal';
const example: CartLine[] = [{
  lineId: 'test', quantity: 2, unitPricePaise: 10000, itemDiscountPaise: 0, notes: '', kotSentQty: 0, addons: [],
  item: { id: 'test', categoryId: 'test', name: 'Sample dish', dietaryType: 'veg', basePricePaise: 10000,
    gstRate: 5, gstMode: 'exclusive', kitchenStation: 'Test', isAvailable: true },
}];

function DevicePrinter({ kind }: { kind: DocumentKind }) {
  const [profile, setProfile] = useState(() => loadProfile(kind));
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState(false);
  const kitchen = kind === 'kot';
  const Icon = kitchen ? CookingPot : Receipt;
  const change = (update: Partial<PrintProfile>) => {
    setProfile(p => ({ ...p, ...update }));
    setStatus('');
  };
  const save = (test: boolean) => {
    if (!validProfile(profile)) {
      setStatus('Use a width of 25–216 mm and a height of 20–500 mm.');
      return;
    }
    if (!saveProfile(kind, profile)) {
      setStatus('Allow storage in this browser to save printer settings.');
      return;
    }
    setStatus('Saved on this device.');
    setPreview(test);
  };
  const close = () => { setPreview(false); setProfile(loadProfile(kind)); };
  return (
    <section className="ios-card flex flex-col gap-4 p-4 sm:p-5">
      <header className="flex items-center gap-3">
        <span className="rounded-xl bg-[#e4eee9] p-2 text-[#215d48]"><Icon size={22} /></span>
        <h3 className="font-semibold">{kitchen ? 'Kitchen tickets' : 'Customer bills'}</h3>
      </header>
      <div className="grid gap-3 text-xs font-semibold">
        <label>Printer reminder
          <input className={input} maxLength={60} value={profile.hint} placeholder={kitchen ? 'e.g. Kitchen USB' : 'e.g. Front desk'}
            onChange={e => change({ hint: e.target.value })} />
        </label>
        <label>Paper size
          <select className={input} value={profile.paper} onChange={e => {
            const paper = e.target.value as Paper;
            change({ paper, method: thermal(paper) ? profile.method : 'system' });
          }}>
            {papers.map(p => <option value={p} key={p}>{p === 'Custom' ? 'Custom sheet or label' : p}</option>)}
          </select>
        </label>
        {profile.paper === 'Custom' && <div className="grid grid-cols-2 gap-2">
          <label>Width (mm)<input className={input} type="number" step="0.01" min={25} max={216} value={profile.width || ''}
            onChange={e => change({ width: Number(e.target.value) })} /></label>
          <label>Height (mm)<input className={input} type="number" step="0.01" min={20} max={500} value={profile.height || ''}
            onChange={e => change({ height: Number(e.target.value) })} /></label>
        </div>}
        <label>Preferred method
          <select className={input} value={profile.method} onChange={e => change({ method: e.target.value as PrintProfile['method'] })}>
            <option value="system">System print dialog</option>
            <option value="serial" disabled={!thermal(profile.paper) || !isWebSerialSupported()}>ESC/POS serial</option>
          </select>
        </label>
        {profile.method === 'serial' && <label>Serial baud rate
          <select className={input} value={profile.baud} onChange={e => change({ baud: Number(e.target.value) })}>
            {baudRates.map(rate => <option key={rate}>{rate}</option>)}
          </select>
        </label>}
      </div>
      <p className="text-xs leading-5 text-slate-600">{profile.method === 'serial'
        ? 'Choose a compatible serial port each time. For local scripts or logos, use system print.'
        : 'Choose the installed printer and matching paper size in the dialog. The reminder does not select a printer.'}</p>
      <div className="mt-auto space-y-2">
        {status && <p role="status" className="text-xs">{status}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="app-primary" onClick={() => save(false)}>Save</button>
          <button type="button" className="app-secondary" onClick={() => save(true)}>
            <Printer size={16} /> Save &amp; test {kitchen ? 'KOT' : 'bill'}
          </button>
        </div>
      </div>
      {preview && (kitchen
        ? <KotPrintModal sample onClose={close} ticket={{
            id: 'sample', kotNumber: 'TEST KOT', kitchenStation: 'TEST', tableName: 'TEST', status: 'test',
            isVoidKot: false, createdAt: new Date().toISOString(), items: [{
              orderItemId: 'sample', itemName: 'DO NOT PREPARE', notes: 'Printer test only', quantity: 2, isVoid: false,
            }],
          }} />
        : <ReceiptModal sample open orderNumber="TEST ONLY" lines={example} onClose={close}
            breakdown={calculateBill(example, { discountType: 'flat', discountValue: 0 })} paymentSummary="TEST ONLY" />)}
    </section>
  );
}

export function PrinterSettingsPanel({ outlet }: { outlet?: string }) {
  const [routes, setRoutes] = useState<ServerPrinter[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const canTest = getSessionUser()?.permissions.includes('manage_devices');
  useEffect(() => {
    void apiFetch<ServerPrinter[]>('/api/v1/kds/printers').then(setRoutes)
      .catch(e => setMessage(e instanceof Error ? e.message : 'Cannot check kitchen queues.'));
  }, [outlet]);
  const test = async (p: ServerPrinter, bill = false) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (bill) {
        await submitBill(p, { sample:true, lines:example, orderNumber:'TEST ONLY', paymentSummary:'TEST ONLY',
          breakdown:calculateBill(example, { discountType:'flat', discountValue:0 }) });
      } else await apiFetch('/api/v1/kds/printers/test', { method: 'POST', body: JSON.stringify({ station: p.station }) });
      setMessage('Test submitted to ' + p.queue + '. Check the paper output.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not submit the test.');
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold">Printers for {outlet || 'this outlet'}</h3>
        <p className="mt-1 text-sm text-slate-600">Direct printing applies to the outlet. Manual preview preferences apply to this browser. Sample prints create no orders or payments.</p>
      </div>
      {canTest && <UsbPrinterSetup key={outlet} routes={routes} onSaved={list => { setRoutes(list); setMessage(''); }} />}
      <h3 className="font-semibold">Manual preview preferences</h3>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <DevicePrinter kind="kot" />
        <DevicePrinter kind="bill" />
      </div>
      <section className="ios-card space-y-3 p-4 sm:p-5">
        <h3 className="font-semibold">Kitchen print queues</h3>
        {routes?.length === 0 && <p className="text-sm text-slate-600">
          No direct printer assigned. Connect a compatible printer or choose one above.
        </p>}
        {routes?.map(p => <div key={p.station} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
          <div><strong>{p.station === '*' ? 'Default kitchen' : p.station} · {p.queue}{p.offline ? ' · Offline or paused' : ''}</strong>
            <p className="text-xs text-slate-600">{p.format.toUpperCase()} · {p.widthMm}{p.heightMm ? ' × ' + p.heightMm : ''} mm · {p.autoPrint ? 'Automatic KOT' : 'Print on Send KOT'}{p.bills ? ' + direct bills' : ''}</p>
          </div>
          {canTest && p.bills && getSessionUser()?.permissions.includes('settle_bill') &&
            <button className="app-secondary" type="button" onClick={() => void test(p,true)} disabled={busy || p.offline}>Send test bill</button>}
          {canTest && <button className="app-secondary" type="button" onClick={() => void test(p)} disabled={busy || p.offline}>Send test KOT</button>}
        </div>)}
        {message && <p role="status" className="text-sm">{message}</p>}
      </section>
    </div>
  );
}
