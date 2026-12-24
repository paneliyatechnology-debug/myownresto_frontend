import { Printer, Usb } from '@phosphor-icons/react';
import { useRef, useState, type RefObject } from 'react';
import { type DocumentKind, type Paper, type PrintProfile, loadProfile, paperLayout, papers,
  saveProfile, systemPrint, thermal } from '../utils/printerProfiles';
import { isWebSerialSupported, printViaWebSerial, type ThermalPaperWidth } from '../utils/thermalPrint';

export function usePaper(kind: DocumentKind) {
  const slip = useRef<HTMLDivElement>(null);
  const [profile, setProfile] = useState(() => loadProfile(kind));
  const [temporary, setTemporary] = useState(false);
  const sizeSpec = paperLayout(profile);
  const picker = (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <label className="flex items-center gap-2 font-semibold">
        Paper
        <select className="rounded-lg border border-slate-200 bg-white px-3 py-2"
          value={profile.paper} onChange={e => {
            const paper = e.target.value as Paper;
            const next: PrintProfile = { ...profile, paper, method: thermal(paper) ? profile.method : 'system' };
            setProfile(next);
            setTemporary(!saveProfile(kind, next));
          }}>
          {papers.map(p => <option key={p} value={p}>{p === 'Custom' ? profile.width + ' × ' + profile.height + ' mm' : p}</option>)}
        </select>
      </label>
      <span className="max-w-full break-words text-slate-500">{temporary ? 'This job only' :
        profile.hint ? 'Choose ' + profile.hint + ' in the dialog' : 'Match the paper in the print dialog'}</span>
    </div>
  );
  return { profile, sizeSpec, picker, slip };
}

interface Props {
  slip: RefObject<HTMLDivElement | null>;
  profile: PrintProfile;
  title: string;
  payload: (width: ThermalPaperWidth) => Uint8Array;
  onPrinted?: () => Promise<unknown>;
  queue?: { label: string; submit: () => Promise<unknown> };
}

export function PrintActions({ slip, profile, title, payload, onPrinted, queue }: Props) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const serial = thermal(profile.paper) && isWebSerialSupported();
  const preferred = profile.method === 'serial' && serial;
  const primary = 'app-primary min-h-10';
  const secondary = 'inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800';
  const perform = async (action: 'system' | 'serial' | 'queue' | 'record') => {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      if (action === 'system') {
        if (!slip.current) throw new Error('Print preview is not ready');
        systemPrint(slip.current, profile, title);
        setConfirm(!!onPrinted);
      } else if (action === 'queue' && queue) {
        await queue.submit();
        setNote('Submitted to ' + queue.label + '. Check the printer for output.');
      } else if (action === 'serial' && thermal(profile.paper)) {
        await printViaWebSerial(payload(profile.paper), profile.baud);
        setConfirm(!!onPrinted);
        setNote('Data sent to the serial port. Check the printer for output.');
      } else if (action === 'record') {
        await onPrinted?.();
        setNote('Reprint recorded.');
      }
    } catch (error) {
      setNote(action === 'record' ? 'Could not confirm the reprint count. Check history before printing again.' :
        error instanceof DOMException && error.name === 'NotFoundError' ? 'No serial port selected.' :
        error instanceof Error ? error.message : 'Could not submit this print job.');
    } finally {
      if (action === 'record') setConfirm(false);
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center justify-end gap-2 text-xs">
      {note && <p role="status" className="w-full break-words rounded-lg bg-slate-100 p-2 text-slate-800">{note}</p>}
      {confirm ? <>
        <span className="mr-auto font-semibold">Did the ticket print?</span>
        <button type="button" disabled={busy} className={secondary} onClick={() => { setConfirm(false); setNote(''); }}>No</button>
        <button type="button" disabled={busy} className={primary} onClick={() => void perform('record')}>Yes, printed</button>
      </> : <>
        {serial && !queue && <button type="button" disabled={busy} className={preferred ? primary : secondary} onClick={() => void perform('serial')}>
          <Usb size={16} /> ESC/POS serial
        </button>}
        <button type="button" disabled={busy} className={queue || preferred ? secondary : primary} onClick={() => void perform('system')}>
          <Printer size={16} /> System print
        </button>
        {queue && <button type="button" disabled={busy} className={primary + ' max-w-full flex-wrap'} onClick={() => void perform('queue')}>
          <Printer size={16} /> {busy ? 'Sending…' : 'Print · ' + queue.label}
        </button>}
      </>}
    </div>
  );
}
