import { useEffect, useState } from 'react';
import { Printer } from '@phosphor-icons/react';
import { apiFetch } from '../api/client';
import type { ServerPrinter } from '../utils/printerProfiles';

type Media = Pick<ServerPrinter, 'format' | 'widthMm' | 'heightMm' | 'gapMm' | 'dpi'>;
type Device = { id: string; model: string; queue: string; ready: boolean; media?: Media };
type Scan = { enabled: boolean; devices: Device[] };
const field = 'mt-1 block min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
const label: Media = { format: 'tspl', widthMm: 50.8, heightMm: 25.4, gapMm: 0, dpi: 203 };
const path = '/api/v1/kds/printers/usb';

export function UsbPrinterSetup({ routes, onSaved }: {
  routes: ServerPrinter[] | null; onSaved: (routes: ServerPrinter[]) => void;
}) {
  const [scan, setScan] = useState<Scan>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [device, setDevice] = useState<Device>();
  const [media, setMedia] = useState<Media>();
  const choose = (next?: Device) => {
    setDevice(next);
    const current = routes?.find(p => p.station === '*' && p.queue === next?.queue);
    setMedia(current || next?.media);
    setMessage('');
  };
  const refresh = async (manual = false) => {
    setBusy(true);
    try {
      const result = await apiFetch<Scan>(path);
      setScan(result);
      if (manual) onSaved(await apiFetch<ServerPrinter[]>('/api/v1/kds/printers'));
      const ready = result.devices.filter(p => p.ready);
      choose(ready.length === 1 ? ready[0] : undefined);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not scan the print service.');
    } finally { setBusy(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const save = async () => {
    if (!device || !media || busy) return;
    setBusy(true);
    try {
      const { format, widthMm, heightMm, gapMm, dpi } = media;
      const routes = await apiFetch<ServerPrinter[]>(path, { method: 'POST',
        body: JSON.stringify({ id: device.id, media: { format, widthMm, heightMm, gapMm, dpi } }) });
      onSaved(routes);
      setMessage('Saved for this outlet. Send a test KOT below to check the paper.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not save printer.'); }
    finally { setBusy(false); }
  };
  return <section className="ios-card space-y-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="flex items-center gap-2 font-semibold"><Printer size={20} /> Direct USB printing</h3>
      <button disabled={busy} className="app-secondary" type="button" onClick={() => void refresh(true)}>{busy ? 'Checking…' : 'Scan USB'}</button>
    </div>
    <p className="text-sm text-slate-600">Connect the printer to the computer running the POS backend. A single compatible printer can be selected automatically. Save a choice here to keep it for bills and kitchen tickets.</p>
    {scan && !scan.enabled && <p className="text-sm">USB discovery is unavailable for this outlet. Check the server’s outlet assignment.</p>}
    {scan?.enabled && !scan.devices.some(d => d.ready) && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No ready USB printer. Check power, cable, driver and paused print jobs, then scan again.</p>}
    {!!scan?.devices.length && <div className="grid gap-3 text-xs font-semibold sm:grid-cols-2">
      <label>USB printer<select className={field} value={device?.id || ''} onChange={e => choose(scan.devices.find(d => d.id === e.target.value))}>
        <option value="">Select printer</option>
        {scan.devices.map(d => <option disabled={!d.ready} key={d.id} value={d.id}>{d.queue || d.model} · {d.ready ? d.queue ? d.model : 'New USB printer' : 'Offline or paused'}</option>)}
      </select></label>
      <label>Printer type<select disabled={!device} className={field} value={media?.format || ''} onChange={e => setMedia(e.target.value === 'tspl' ? label : e.target.value === 'text' ? { format:'text', widthMm:210 } : { format:'escpos', widthMm:80 })}>
        <option disabled value="">Choose the supported format</option><option value="escpos">ESC/POS receipt</option>
        <option value="tspl">TSPL label</option><option value="text">System driver · A4</option>
      </select></label>
      {media?.format === 'escpos' && <label>Roll width<select className={field} value={media.widthMm} onChange={e => setMedia({ ...media, widthMm:Number(e.target.value) })}>
        {[58,72,76,80,112].map(n => <option key={n} value={n}>{n} mm</option>)}
      </select></label>}
      {media?.format === 'tspl' && <>
        {(['widthMm','heightMm','gapMm'] as const).map(k => <label key={k}>{{widthMm:'Width',heightMm:'Height',gapMm:'Gap'}[k]} (mm)
          <input type="number" min={0} step="0.01" className={field} value={media[k] ?? 0} onChange={e => setMedia({ ...media, [k]:Number(e.target.value) })} />
        </label>)}
        <label>Resolution<select className={field} value={media.dpi ?? 203} onChange={e => setMedia({ ...media, dpi:Number(e.target.value) })}><option>203</option><option>300</option></select></label>
      </>}
    </div>}
    {device && <button type="button" className="app-primary" disabled={busy || !media} onClick={() => void save()}>Save for KOT &amp; bills</button>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
