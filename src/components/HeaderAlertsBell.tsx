import { androidApp, android } from '../services/android';
import { Warning as AlertTriangle, Bell, ArrowsClockwise as RefreshCw, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { activeOutletId, type SessionUser } from '../api/client';
import { alertAccess, restoreLoginAlerts } from '../services/loginAlerts';
import { toast } from 'sonner';
import { checkDevice, testDevice, pushInstructions, toggleDevice, type StaffAlert } from '../services/staffAlerts';
import { getInventoryDashboardSummary } from '../modules/inventory/services/inventoryReportService';
import type { InventoryAlert } from '../modules/inventory/types/inventory';
import { canAccessRoute, navigateTo } from '../routes/appRouter';
import type { SyncSummary } from '../services/offline/syncTypes';

interface Props {
  user: SessionUser;
  syncSummary: SyncSummary;
  onOpenSync: () => void;
}

export function HeaderAlertsBell({ user, syncSummary, onOpenSync }: Props) {
  const [open, setOpen] = useState(false);
  const [invAlerts, setInvAlerts] = useState<InventoryAlert[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const outletId=activeOutletId(user)!;
  const {orders,kitchen,waiter,scope}=alertAccess(user);
  const [events,setEvents]=useState<StaffAlert[]>([]);
  const [unread,setUnread]=useState(0);
  const unreadIds=useRef(new Set<string>());
  const [device,setDevice]=useState<'checking'|'connected'|'off'|'stale'|'unknown'>('checking');
  const [testMessage,setTestMessage]=useState('');
  const [retry,setRetry]=useState(0);
  const enabled=device==='connected';
  const instructions=pushInstructions();
  const eligible=orders||kitchen||waiter;
  const [busy,setBusy]=useState(false);
  const [ask,setAsk]=useState(false);
  const [connecting,setConnecting]=useState(false);
  useEffect(()=>{
    if(!androidApp)return;
    if(!eligible || localStorage.getItem('alerts-off:'+scope)){
      void android('bind','').catch(()=>{});
      return;
    }
    const refresh=()=>{
      if(localStorage.getItem('alerts-off:'+scope))return;
      void restoreLoginAlerts(scope).then(state=>{if(state==='connected')setDevice(state)}).catch(()=>setDevice('unknown'));
    };
    window.addEventListener('online',refresh);
    window.addEventListener('pos-token-refresh',refresh);
    return ()=>{window.removeEventListener('online',refresh);window.removeEventListener('pos-token-refresh',refresh)};
  },[scope,eligible]);
  const startup=useRef<{scope:string; task:ReturnType<typeof restoreLoginAlerts>}>();
  useEffect(()=>{
    if (!eligible || instructions) return;
    let active=true;
    setAsk(false);
    setConnecting(true);
    if (startup.current?.scope!==scope) startup.current={scope,task:restoreLoginAlerts(scope)};
    void startup.current.task.then(result=>{
      if (!active) return;
      if(result==='ask') setAsk(true);
      if(result==='connected') setDevice('connected');
    }).catch(e=>{
      if(active) toast.error(e instanceof Error ? e.message : 'Device alerts unavailable. Check the bell.');
    }).finally(()=>{if(active) setConnecting(false)});
    return ()=>{active=false};
  },[scope,eligible,instructions]);
  useEffect(()=>{
    if(!open || !eligible || instructions || connecting || busy) return;
    let cancelled=false;
    setDevice('checking');
    setError('');
    void checkDevice(scope).then(state=>{
      if(!cancelled) setDevice(state);
    }).catch(e=>{
      if(cancelled) return;
      setDevice('unknown');
      setError(e instanceof Error?e.message:'Unable to check registration.');
    });
    return ()=>{cancelled=true;};
  },[scope,open,eligible,instructions,retry,connecting]);
  const [error,setError]=useState('');
  const seen=useRef(new Set<string>());

  useEffect(() => {
    setEvents([]);
    setUnread(0);
    seen.current.clear();
    unreadIds.current.clear();
    setTestMessage('');
  }, [scope]);

  useEffect(()=>{
    function receive(e:Event) {
      const alert=(e as CustomEvent<StaffAlert>).detail;
      const allowed = alert.kind==='order' ? orders : alert.kind==='kot' ? kitchen : waiter;
      if(!allowed || alert.tenantId!==user.tenantId || alert.outletId!==outletId || seen.current.has(alert.id))return;
      seen.current.add(alert.id);
      if(seen.current.size>100)seen.current.delete(seen.current.values().next().value!);
      setEvents(prev=>[alert,...prev.filter(a=>!alert.ticketId || a.ticketId!==alert.ticketId)].slice(0,15));
      if (!open) {
        const id = alert.ticketId ?? alert.id;
        unreadIds.current.delete(id);
        unreadIds.current.add(id);
        if (unreadIds.current.size > 15) unreadIds.current.delete(unreadIds.current.values().next().value!);
        setUnread(unreadIds.current.size);
      }
      if(!open && !document.hidden)toast(alert.title,{position:'top-center',description:alert.body,id:alert.ticketId ?? alert.id,duration:6500});
    }
    window.addEventListener('staff-alert',receive);
    return ()=>window.removeEventListener('staff-alert',receive);
  },[orders,kitchen,open,waiter,outletId,user.tenantId]);

  async function sendTest(){
    setBusy(true);
    setError('');
    setTestMessage('');
    try {
      const {delaySeconds}=await testDevice();
      setTestMessage('Test scheduled for '+new Date(Date.now()+delaySeconds*1000).toLocaleTimeString()+'. Check your notification tray. Stay signed in.');
    } catch(e) {
      setError(e instanceof Error ? e.message : 'Could not schedule test.');
    } finally { setBusy(false); }
  }

  async function toggle(){
    setTestMessage('');
    setError('');setBusy(true);
    try {
      await toggleDevice(scope,!enabled);
      if (enabled) localStorage.setItem('alerts-off:'+scope,'1');
      else localStorage.removeItem('alerts-off:'+scope);
      setDevice(enabled?'off':'connected');
    }catch(e){
      setError(e instanceof Error?e.message:'Could not update device alerts.');
    }finally{setBusy(false)}
  }

  const loadAlerts = async () => {
    try {
      const sum = await getInventoryDashboardSummary(outletId);
      setInvAlerts(sum.alerts.slice(0, 8));
    } catch {
      setInvAlerts([]);
    }
  };

  useEffect(() => {
    if(canAccessRoute("inventory",user))void loadAlerts();
  }, [outletId, open]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const syncIssueCount = syncSummary.failedOps + syncSummary.unresolvedConflicts;
  const totalCount = unread + invAlerts.length + (syncIssueCount > 0 ? 1 : 0);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="Alerts and notifications"
        onClick={() => {unreadIds.current.clear();setUnread(0);setOpen((v) => !v)}}
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#4B5563] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
      >
        <Bell className="h-4 w-4" />
        {totalCount > 0 && (
          <span className="num absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#1D63ED] px-1 text-[9px] font-bold text-white">
            {totalCount > 9 ? '9+' : totalCount}
          </span>
        )}
      </button>

      {ask && !open && (
        <div role="dialog" aria-label="Device alerts" className="fixed right-3 top-16 z-50 w-[min(21rem,94vw)] rounded-xl border bg-white p-4 text-sm text-[#123c32] shadow-xl">
          <strong>Get {waiter?'KOT ready':kitchen?'kitchen':'new order'} alerts?</strong>
          <p className="my-2">Receive notifications even when the POS tab is closed.</p>
          <button className="rounded-lg bg-[#123c32] px-4 py-2 text-white" onClick={()=>{setAsk(false);setOpen(true);void toggle()}}>Allow notifications</button>
          <button className="ml-3 p-2" onClick={()=>setAsk(false)}>Not now</button>
        </div>
      )}
      {open && (
        <div className="fixed right-3 top-12 z-40 max-h-[calc(100dvh-5rem)] overflow-y-auto mt-2 w-[min(20rem,94vw)] sm:absolute sm:right-0 sm:top-full rounded-xl border border-[#E5E7EB] bg-white p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#111827]">
              Alerts &amp; Action Center
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-1 text-[#6B7280] hover:bg-[#F3F4F6]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {(orders||kitchen||waiter)&&<div className="mb-2 rounded-xl bg-[#fff6e8] p-3 text-xs text-[#123c32]">
            <strong>{waiter?'My kitchen tickets':orders&&kitchen?'Orders & kitchen':kitchen?'Kitchen tickets':'New orders'}</strong>
            {instructions ? <p>{instructions}</p> : <>
              <p className="mt-1" role="status">
                {connecting?'Connecting this device…':device==='checking'?'Checking this device…':enabled?'This device is registered.':
                 device==='stale'?'Registration needs to be restored.':
                 device==='unknown'?'Registration could not be verified.':
                 androidApp?'Enable alerts in Android notification settings.':Notification.permission==='denied'?'Allow notifications in your browser settings first.':'Device alerts are off.'}
              </p>
              {enabled && <button type="button" disabled={busy} onClick={sendTest}
                className="mt-2 w-full rounded-lg bg-[#123c32] p-2 font-semibold text-white">
                Send test push in 15 seconds
              </button>}
              {testMessage && enabled && <p className="mt-2" role="status">{testMessage}</p>}
              {!connecting && device!=='checking' && <button type="button" disabled={busy}
                onClick={device==='unknown'?()=>setRetry(n=>n+1):toggle}
                className={enabled?'mt-2 w-full p-2 font-semibold underline':'mt-2 w-full rounded-lg bg-[#123c32] p-2 font-semibold text-white'}>
                {busy?'Updating…':enabled?'Turn off device alerts':device==='unknown'?'Check again':device==='stale'?'Reconnect device':'Enable device alerts'}
              </button>}
            </>}
            {error&&<p role="alert" className="mt-2 text-red-800">{error}</p>}
          </div>}
          {totalCount === 0 && !events.length ? (
            <div className="rounded-lg bg-[#F8F9FA] py-6 text-center text-xs text-[#6B7280]">
              No alerts right now.
            </div>
          ) : (
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {events.map(alert=><button key={alert.id} type="button" onClick={()=>{
                setOpen(false);navigateTo(alert.kind==='kot'?'/kds':alert.kind==='order'?'/orders':'/pos');
              }} className="block w-full rounded-lg bg-[#edf6ee] p-3 text-left text-xs text-[#123c32]">
                <strong>{alert.title}</strong><span className="block">{alert.body}</span>
              </button>)}
              {syncIssueCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenSync();
                  }}
                  className="flex w-full items-start gap-2 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-3 py-2 text-left text-xs"
                >
                  <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1D63ED]" />
                  <div>
                    <div className="font-semibold text-[#111827]">
                      {syncIssueCount} pending sync / conflict item(s)
                    </div>
                    <div className="text-[11px] text-[#4B5563]">Click to review sync queue</div>
                  </div>
                </button>
              )}

              {invAlerts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigateTo('/inventory');
                  }}
                  className="flex w-full items-start gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-2 text-left text-xs transition hover:border-[#C7D9FD] hover:bg-[#EEF4FF]/50"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1D63ED]" />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#111827]">{a.title}</div>
                    <div className="truncate text-[11px] text-[#6B7280]">{a.detail}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
