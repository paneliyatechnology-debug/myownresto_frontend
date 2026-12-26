import { apiFetch, logoutSession } from '../api/client';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';

function keyFor(storage: Storage, name: string) {
  let key = storage.getItem(name);
  if (!key) {
    key = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
    storage.setItem(name, key);
  }
  return key;
}

export function registerKey() {
  return keyFor(sessionStorage, 'pos.upi.origin');
}

type Ticket = {orderNumber:string;tableCode?:string;amountPaise:number;upiUri?:string;imageUrl?:string};
export function CustomerDisplay({signedIn=false}:{signedIn?:boolean}) {
  const [tickets,setTickets] = useState<Ticket[]>([]);
  const [message,setMessage] = useState('Connecting…');
  useEffect(()=>{
    const key=location.hash.slice(1);
    if(!signedIn && !/^[a-f0-9]{64}$/.test(key)){setMessage('Sign in with your QR Display account');return;}
    let stopped=false;
    let timer:number;
    const controller=new AbortController();
    async function refresh() {
      try {
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(7000)]);
        const data=signedIn ? await apiFetch<Ticket[]>('/api/v1/payments/display',{signal,cache:'no-store'}) : await fetch('/api/v1/payments/customer-display',{
          method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({key}),signal
        }).then(res=>res.ok?res.json():null);
        if(!Array.isArray(data))throw Error();
        if(stopped)return;
        setTickets(data);
        setMessage('Waiting for the next bill');
      }catch{
        if(stopped)return;
        setTickets([]);
        setMessage('Reconnecting… Please wait');
      }
      timer=window.setTimeout(refresh,3500);
    }
    void refresh();
    return ()=>{stopped=true;controller.abort();clearTimeout(timer)};
  },[signedIn]);
  return <main className="grid h-dvh content-center gap-5 overflow-auto bg-[#073c32] p-5 pt-12 text-center text-white" style={{alignContent:'safe center',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,310px),1fr))'}}>
    {signedIn && <button type="button" className="fixed top-1 right-2 rounded-lg bg-[#073c32] px-3 py-1 text-sm text-white" onClick={()=>{if(confirm('Sign out of this QR display?')){logoutSession();location.replace('/login')}}}>Sign out</button>}
    {!tickets.length && <p className="text-xl">{message}</p>}
    {tickets.map(t=><article key={t.orderNumber} className="mx-auto w-full max-w-md rounded-3xl bg-white p-5 text-[#073c32]">
      <strong className="text-xl">{t.tableCode || 'Scan to pay'}</strong>
      <p className="break-all text-sm">{t.orderNumber}</p>
      <h1 className="my-2 text-4xl font-bold">₹{(t.amountPaise/100).toFixed(2)}</h1>
      {t.upiUri ? <QRCodeSVG value={t.upiUri} size={360} marginSize={4} className="mx-auto h-auto w-full"/> :
        <img alt="UPI QR" src={t.imageUrl} referrerPolicy="no-referrer" className="mx-auto w-full"/>}
    </article>)}
  </main>;
}
