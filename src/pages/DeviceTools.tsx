import {useEffect,useState} from 'react';
import {activeOutletId,apiFetch,getSessionUser} from '../api/client';
import {hydrateOutletFromCloud} from '../services/offline/cloudHydrationService';
import {PageMark} from '../components/ui/PageMark';

type Config={tenantId:string;outletId:string;languages:string[];idleTimeoutSeconds:number;tokenOnlyModeSupported:boolean};
export function KioskPage(){
  const [config,setConfig]=useState<Config>();
  const [available,setAvailable]=useState<string[]>([]);
  const [message,setMessage]=useState('');
  const key='kiosk:'+getSessionUser()?.tenantId+':'+activeOutletId();
  useEffect(()=>{
    apiFetch<Config>('/api/v1/kiosk/config').then(c=>{
      setAvailable(c.languages);setConfig(c);
      const saved=JSON.parse(localStorage.getItem(key)||'null');
      if(saved?.outletId===c.outletId)setConfig({...c,idleTimeoutSeconds:saved.idleTimeoutSeconds,languages:c.languages.filter(l=>saved.languages.includes(l))});
    }).catch(e=>setMessage(e.message));
  },[key]);
  return <div className="space-y-4">
    <header className="page-heading"><div><PageMark/><h2>Kiosk configuration</h2><p>Save this outlet’s preferences on this device or export them for kiosk setup.</p></div></header>
    {config&&<form className="max-w-2xl space-y-5 rounded-xl border bg-white p-5" onSubmit={e=>{
      e.preventDefault();
      try{localStorage.setItem(key,JSON.stringify(config));setMessage('Saved on this device.')}catch{setMessage('Device storage unavailable.')}
    }}>
      <label>Idle timeout (seconds)<input className="ml-3 w-24 rounded-lg border p-2" type="number" min={15} max={900} required value={config.idleTimeoutSeconds||''}
        onChange={e=>{setMessage('');setConfig({...config,idleTimeoutSeconds:Number(e.target.value)})}}/></label>
      <fieldset><legend>Languages</legend><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
      {available.map(l=><label key={l}><input type="checkbox" checked={config.languages.includes(l)} onChange={e=>{
        setMessage('');setConfig({...config,languages:e.target.checked?[...config.languages,l]:config.languages.filter(v=>v!==l)});
      }}/> {l}</label>)}</div></fieldset>
      {!config.languages.length&&<p>Choose at least one language.</p>}
      <div className="flex flex-wrap gap-2"><button className="app-primary" disabled={!config.languages.length}>Save preferences</button>
      <button type="button" className="app-secondary" disabled={!config.languages.length} onClick={e=>{
        if(!e.currentTarget.form?.reportValidity())return;
        const a=document.createElement('a');a.href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(config,null,2));
        a.download='kiosk-config.json';a.click();
      }}>Download configuration</button></div>
    </form>}
    <p role="status">{message}</p>
  </div>
}

export function CloudPage(){
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  return <div className="space-y-4"><header className="page-heading"><div><PageMark/><h2>Extended cloud sync</h2><p>Refresh local data for this outlet. Pending edits are preserved.</p></div></header>
    <section className="max-w-xl space-y-4 rounded-xl border bg-white p-5">
      <button disabled={busy} className="app-primary" onClick={async()=>{
        setBusy(true);setMessage('');
        try{
          const result=await hydrateOutletFromCloud(activeOutletId()!,{forceFull:true});
          setMessage(result.ok?'Synced at '+new Date().toLocaleString('en-IN'):result.error||'Sync failed');
        }catch(e){setMessage(e instanceof Error?e.message:'Sync failed')}finally{setBusy(false)}
      }}>{busy?'Syncing…':'Sync now'}</button><p role="status">{message}</p>
    </section></div>
}
