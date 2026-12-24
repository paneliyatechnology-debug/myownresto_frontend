import { useEffect, useRef, useState } from 'react';
import { DownloadSimple } from '@phosphor-icons/react';

const file = 'MyOwnResto-Setup.exe';
const url = '/downloads/' + file;
const block = 4 * 1024 * 1024;

export function WindowsDownload() {
  const active = useRef<AbortController>();
  const parts = useRef<Blob[]>([]);
  const version = useRef('');
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { active.current?.abort(); }, []);

  async function download() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const {signal} = controller;
    setBusy(true);
    setProgress('Checking installer…');
    try {
      const meta = await fetch(url+'.json', {cache:'no-store', signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
      if (!meta.ok) throw Error();
      const {bytes,sha256} = await meta.json();
      if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > 512*1024*1024 || !/^[a-f0-9]{64}$/.test(sha256)) throw Error();
      if (version.current !== sha256) parts.current = [];
      version.current = sha256;
      let offset = parts.current.reduce((size,part)=>size+part.size,0);
      let failures = 0;
      while (offset < bytes) {
        signal.throwIfAborted();
        const last = Math.min(bytes,offset+block)-1;
        setProgress((failures ? 'Retrying · ' : '') + Math.floor(offset*100/bytes)+'% of '+Math.ceil(bytes/1048576)+' MB');
        try {
          const res = await fetch(url,{
            headers:{Range:'bytes='+offset+'-'+last},cache:'no-store',
            signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])
          });
          if (res.status!==206 || res.headers.get('Content-Range')!=='bytes '+offset+'-'+last+'/'+bytes) {
            await res.body?.cancel();
            throw Error();
          }
          const part = await res.blob();
          if (part.size!==last-offset+1) throw Error();
          parts.current.push(part);
          offset+=part.size;
          failures=0;
        } catch (error) {
          if (signal.aborted || ++failures>3) throw error;
          await new Promise(resolve=>setTimeout(resolve,500*2**failures));
        }
      }
      setProgress('Verifying installer…');
      const installer = new Blob(parts.current,{type:'application/octet-stream'});
      const digest = await crypto.subtle.digest('SHA-256',await installer.arrayBuffer());
      signal.throwIfAborted();
      parts.current = [];
      if (Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==sha256) {
        setProgress('File mismatch. Download again.');
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(installer);
      link.download = file;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      setProgress('File verified. Check browser downloads.');
    } catch {
      if (!signal.aborted) setProgress('Interrupted. Check Wi-Fi and trusted HTTPS, then retry here.');
    } finally {
      active.current = undefined;
      if (!signal.aborted) setBusy(false);
    }
  }

  const supported = window.isSecureContext && crypto.subtle && typeof AbortSignal.any === 'function';
  return <div className="flex max-w-full flex-col items-end gap-1">
    {supported && <button type="button" className="app-secondary inline-flex items-center gap-2"
      onClick={download} disabled={busy} aria-label="Download Windows installer">
      <DownloadSimple size={17}/>{busy?'Downloading…':parts.current.length?'Resume':'Download'}
    </button>}
    <span role="status" className="max-w-56 text-right text-xs">{progress}</span>
    <a href={url} download={file} className="text-xs underline">Direct download (.exe)</a>
  </div>;
}
