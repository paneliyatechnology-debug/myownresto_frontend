import { useEffect, useState } from 'react';
import { backendUrl } from '../api/client';
import type { PlanPrice } from './PlanChooser';

type Catalog = { trial:{enabled:boolean;days:number}; mode: 'test' | 'live'; plans: PlanPrice[] };
const url = backendUrl('/api/v1/saas/plans');
const key = 'pos-prices-v2:' + url;
const valid = (data: Catalog) => ['test','live'].includes(data?.mode) && Array.isArray(data.plans)
  && typeof data.trial?.enabled==='boolean' && Number.isInteger(data.trial.days)
  && data.plans.every(({prices,planCode,tier,name}) => {
    if(!name || !planCode || !['pro','enterprise'].includes(tier))return false;
    return ['monthly','yearly'].every(c => Number.isSafeInteger(prices?.[c]) && (prices?.[c] ?? 0) > 0);
  });

function cached(): Catalog | undefined {
  try {
    const snapshot = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (snapshot?.until > Date.now() && valid(snapshot.data)) return snapshot.data;
  } catch { /* Session storage may be disabled. */ }
}

export function usePublicPrices(enabled = true) {
  const [catalog, setCatalog] = useState(cached);
  const [phase, setPhase] = useState<'loading'|'ready'|'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let timer: number | undefined;
    let request: AbortController | undefined;
    let freshUntil = 0;
    async function load(index = 0) {
      if (disposed || request) return;
      window.clearTimeout(timer);
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 7000);
      try {
        const response = await fetch(url, { credentials:'omit', cache:'no-store', signal:controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (disposed) return;
        if (!valid(data)) throw new Error();
        setCatalog(data);
        setPhase('ready');
        freshUntil = Date.now() + 30000;
        try {
          sessionStorage.setItem(key, JSON.stringify({data, until: Date.now() + 3600000}));
        } catch { /* Display the network result even without storage. */ }
      } catch {
        if (disposed) return;
        if (index >= 2 || !navigator.onLine) { setPhase('error'); return; }
        timer = window.setTimeout(() => {
          if (!document.hidden) void load(index + 1);
        }, [1000, 3000][index]);
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }
    function refresh() {
      if (!document.hidden && Date.now() >= freshUntil) void load();
    }
    setPhase('loading');
    queueMicrotask(() => { if (!disposed) void load(); });
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      request?.abort();
      window.clearTimeout(timer);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, attempt]);
  return {trial:catalog?.trial,plans:catalog?.plans ?? [], mode:catalog?.mode, loading:phase==='loading',
    priceError:phase==='error', retry:()=>setAttempt(n=>n+1)};
}
