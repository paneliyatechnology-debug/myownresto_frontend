import { androidApp } from '../services/android';
import { WindowsDownload } from './WindowsDownload';
import { desktopApp } from '../services/desktop';
import { useEffect, useState } from 'react';
import { AndroidLogo, AppleLogo, Copy, DownloadSimple, LinuxLogo, WindowsLogo, type Icon } from '@phosphor-icons/react';
import { QRCodeSVG } from 'qrcode.react';
import { installHere, installState } from '../services/installPrompt';

const androidVersion = '2.17.0';
const packages: [string,Icon,string,string][] = [
  ['Windows',WindowsLogo,'64-bit · Setup EXE','MyOwnResto-Setup.exe'],
  ['Linux',LinuxLogo,'Ubuntu / Debian · 64-bit','myownresto-amd64.deb'],
  ['macOS',AppleLogo,'Apple silicon · ZIP with .app','MyOwnResto-mac-apple.zip'],
  ['macOS',AppleLogo,'Intel · ZIP with .app','MyOwnResto-mac-intel.zip'],
  ['Android',AndroidLogo,`MyOwnResto ${androidVersion} · Android 7+ · Signed Flutter APK (AI Copilot, Order Draft & KOT, 30-day chat history). Sync all pending bills before updating.`,'MyOwnResto-Flutter.apk'],
];

export function AppDownloads() {
  const [state,setState]=useState(installState);
  const [message,setMessage]=useState('');
  const [worker,setWorker]=useState(false);
  const [help,setHelp]=useState(false);
  const address=location.origin+'/login';
  const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const temporary=location.hostname.endsWith('.trycloudflare.com');
  const shareable=!local && location.protocol==='https:';
  useEffect(()=>{
    const update=()=>setState(installState());
    const check=()=>{void navigator.serviceWorker?.getRegistration('/').then(reg=>{
      setWorker(!!reg?.active?.scriptURL.endsWith('/sw.js'));
    }).catch(()=>setWorker(false))};
    check();
    navigator.serviceWorker?.addEventListener('controllerchange',check);
    window.addEventListener('pos-install-change',update);
    return ()=>{
      navigator.serviceWorker?.removeEventListener('controllerchange',check);
      window.removeEventListener('pos-install-change',update);
    };
  },[]);
  async function copy() {
    try {await navigator.clipboard.writeText(address);setMessage('Login address copied.');}
    catch {setMessage('Select the address above and copy it manually.');}
  }
  return <div className="space-y-4 text-sm text-[#103b31]">
    <section className="rounded-2xl bg-[#103b31] p-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img src="/pos-192.png" width="48" height="48" alt="" className="h-12 w-12 rounded-xl ring-1 ring-white/30"/>
          <div><h2 className="text-xl font-semibold">MyOwnResto POS</h2>
            <p className="text-sm text-white/80">Open your workspace from your desktop or home screen.</p>
          </div>
        </div>
        {androidApp || desktopApp || state==='installed'?<strong>Installed on this device</strong>:
        <button type="button" className="rounded-xl bg-[#ffbd87] px-4 py-3 font-bold text-[#103b31]" aria-expanded={help}
          onClick={async()=>{
            if(state==='manual') return setHelp(v=>!v);
            try{if(await installHere()==='dismissed')setHelp(true)}catch{setHelp(true)}
          }}>{state==='available'?'Install on this device':'How to install'}</button>}
      </div>
      {help && <div className="mt-4 space-y-2 border-t border-white/20 pt-3">
        <p>Chrome or Edge · Open the browser menu and select Install MyOwnResto or Install this site as an app.</p>
        <p>Safari · On Mac choose File → Add to Dock. On iPhone or iPad choose Share → Add to Home Screen.</p>
        <p>Use trusted HTTPS for installation and notifications.</p>
      </div>}
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/20 pt-3 text-xs text-white/90">
        <span>{window.isSecureContext?'Secure browser context':'HTTPS required'}</span>
        <span>{androidApp || desktopApp?'Offline billing built in':worker?'Offline worker active':'Offline worker inactive'}</span>
        <span>Notifications · {androidApp?'Android':desktopApp?'in-app':'Notification' in window ? Notification.permission : 'unsupported'}</span>
      </div>
    </section>
    <section className="ios-card rounded-2xl border bg-white p-5">
      <h2 className="text-xl font-semibold">Download MyOwnResto</h2>
      <p className="mt-1 text-sm text-slate-600">Run Setup on Windows, install the DEB on Linux or unzip and drag MyOwnResto to Applications on Mac. Your desktop app connects automatically. Sign in online and load the menu once. Keep the same workspace and stay signed in to bill offline. Reopen the app online to sync saved bills. On Android, install the APK for offline billing and native notifications.</p>
      <div className="mt-4 divide-y">
        {packages.map(([name,Logo,detail,file])=><div key={file} className="flex flex-wrap items-center gap-3 py-3">
          <span className="rounded-xl bg-[#edf4ec] p-2"><Logo weight="fill" size={24}/></span>
          <div className="min-w-0 flex-1"><strong>{name}</strong><p className="text-xs text-slate-600">{detail}</p></div>
          {name==='Windows' && !desktopApp ? <WindowsDownload/> : <a className="app-secondary inline-flex items-center gap-2" download={file} href={'/downloads/'+file+(file.endsWith('.apk')?`?apk=1&v=${androidVersion}`:'')} aria-label={'Download '+name+' '+detail}>
            <DownloadSimple size={17}/>{file.endsWith('.apk')?'Download APK':'Download'}
          </a>}
        </div>)}
      </div>
      <p className="mt-2 text-xs text-slate-600">Desktop builds are not publisher-signed or notarized. If your computer blocks them, use the browser install option above.</p>
    </section>
    <section className="ios-card flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-5">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold">{shareable?'Connect another device':'POS address'}</h2>
        <p className="my-2 select-all break-all font-mono text-xs">{address}</p>
        <p className="mb-3 text-xs text-slate-600">{local?'Local address. Works only on this computer.':!shareable?'Open the trusted HTTPS site to share a login QR.':temporary?'Temporary link. It stops working when the tunnel closes.':'Scan to sign in with your own staff account. Only share with trusted staff.'}</p>
        <button type="button" className="app-secondary" onClick={copy}><Copy size={16}/> Copy address</button>
        <p role="status" className="mt-1 text-xs">{message}</p>
      </div>
      {shareable && <QRCodeSVG value={address} size={118} marginSize={3} title="Staff login address"/>}
    </section>
  </div>;
}
