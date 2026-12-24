import { Check, CaretDown as ChevronDown, MagnifyingGlass as Search, Storefront as Store } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { getAccessibleOutlets, getActiveOutlet, switchActiveOutlet } from '../services/scopeService';
import type { Outlet } from '../types/multiOutlet';

interface OutletSwitcherProps {
  userId: string;
  onOutletChanged: (outlet: Outlet) => void;
}

export function OutletSwitcher({ userId, onOutletChanged }: OutletSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [active, setActive] = useState<Outlet | null>(null);
  const [search, setSearch] = useState('');
  const [pendingSwitch, setPendingSwitch] = useState<Outlet | null>(null);
  const [error, setError] = useState<string | null>(null);

  const switcher = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!switcher.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const load = async () => {
    const [cur, list] = await Promise.all([getActiveOutlet(), getAccessibleOutlets(userId)]);
    setActive(list.find((o) => o.id === cur.id) ?? null);
    setOutlets(list);
  };

  useEffect(() => {
    const refresh = () => { void load().catch(() => setError('Unable to load outlets')); };
    refresh();
    window.addEventListener('rasoios:outlets-changed', refresh);
    return () => window.removeEventListener('rasoios:outlets-changed', refresh);
  }, [userId]);

  const hasActivePosCart = () => {
    try {
      const cart = JSON.parse(localStorage.getItem('rasoios_active_cart_v2') || '[]');
      return Array.isArray(cart) && cart.length > 0;
    } catch {
      return false;
    }
  };

  const executeSwitch = async (target: Outlet) => {
    try {
      setError(null);
      const switched = await switchActiveOutlet(userId, target.id);
      // Never silently move cart across outlets
      localStorage.setItem('rasoios_active_cart_v2', '[]');
      localStorage.removeItem('rasoios_active_order_ctx_v1');
      setActive(switched);
      setOpen(false);
      setPendingSwitch(null);
      onOutletChanged(switched);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Switch failed');
    }
  };

  const handleSelect = (target: Outlet) => {
    if (target.id === active?.id) {
      setOpen(false);
      return;
    }
    if (hasActivePosCart()) {
      setPendingSwitch(target);
      return;
    }
    void executeSwitch(target);
  };

  const filtered = outlets.filter(
    (o) =>
      (o.name || '').toLowerCase().includes(search.trim().toLowerCase()) ||
      o.outletCode.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div ref={switcher} className="relative shrink-0" onKeyDown={event => {
      if (open && event.key === 'Escape') {
        setOpen(false);
        switcher.current?.querySelector('button')?.focus();
      }
    }}>
      <button
        type="button"
        aria-label={active ? `Switch outlet, current outlet ${active.name}` : 'Select outlet'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="select-trigger inline-flex max-w-[132px] items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:max-w-[230px] sm:px-3"
      >
        <Store className="h-3.5 w-3.5 shrink-0 text-orange-600" />
        <span className="max-w-[74px] truncate sm:max-w-[140px]">{active ? active.name : 'Select Outlet'}</span>
        {active && (
          <span className="hidden max-w-20 truncate rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 sm:inline">
            {active.outletCode}
          </span>
        )}
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>

      {open && (
        <div className="outlet-options absolute right-0 z-50 mt-2 w-[min(18rem,calc(100vw-1.5rem))] rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search outlets..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-2 text-xs outline-none focus:border-orange-500"
            />
          </div>
          {error && <div className="mb-2 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">{error}</div>}
          <div className="max-h-60 space-y-1 overflow-y-auto">
            {!filtered.length && <p className="p-3 text-center text-xs text-slate-600">No matching outlets</p>}
            {filtered.map((o) => (
              <button
                key={o.id}
                aria-current={o.id === active?.id}
                type="button"
                onClick={() => handleSelect(o)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs ${
                  o.id === active?.id ? 'bg-orange-50 text-orange-900' : 'hover:bg-slate-50 text-slate-800'
                }`}
              >
                <div>
                  <div className="font-bold">{o.name}</div>
                  <div className="text-[10px] text-slate-500">
                    {o.outletCode} · {o.city || 'India'} · {o.status.toUpperCase()}
                  </div>
                </div>
                {o.id === active?.id && <Check className="h-4 w-4 text-orange-600" />}
              </button>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingSwitch)}
        title="Unsaved POS Cart Detected"
        description={`You have items in your current POS cart. Switching to ${pendingSwitch?.name} will clear the unsaved cart so items are not billed to the wrong outlet.`}
        confirmLabel="Discard Cart & Switch"
        danger
        onCancel={() => setPendingSwitch(null)}
        onConfirm={() => pendingSwitch && void executeSwitch(pendingSwitch)}
      />
    </div>
  );
}
