import './kds.css';
import { pollVisible } from '../api/poll';
import { PageMark } from '../components/ui/PageMark';
import { prepTotals } from '../utils/prepTotals';
import { localDay } from '../utils/calendar';
import { DatePicker } from '../components/DatePicker';
import { useBusiness } from '../modules/multiOutlet/services/businessView';
import {
  MagnifyingGlass, CaretDown, CaretUp, CheckCircle, Rows,
  Clock,
  Printer,
  ArrowsClockwise as RefreshCw,
  ArrowCounterClockwise as RotateCcw,
  Users,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { io } from 'socket.io-client';
import { apiFetch, backendUrl, socketAuth, activeOutletId } from '../api/client';
import { CookingPulseLottie } from '../components/animations/LottieAnimations';
import { submitKot } from '../services/directPrint';
import { stationPrinter, type ServerPrinter } from '../utils/printerProfiles';
import { KotPrintModal, type PrintableKotTicket } from '../components/KotPrintModal';
import { Pagination, usePagination } from '../components/Pagination';

interface KotLineItem {
  orderItemId: string;
  itemName: string;
  variantName?: string | null;
  quantity: number;
  notes?: string | null;
  isVoid: boolean;
  struckOff?: boolean;
}

interface KotCard {
  id: string;
  orderId?: string;
  orderType?: string | null;
  isPickup?: boolean;
  kotNumber: string;
  kitchenStation: string;
  paymentMode?: 'test' | 'live';
  status: 'new' | 'preparing' | 'ready' | 'served';
  isVoidKot: boolean;
  items: KotLineItem[];
  createdAt: string;
  /** These fields are returned by the KDS API when the ticket belongs to a dine-in order. */
  orderNumber?: string | null;
  tableId?: string | null;
  tableCode?: string | null;
  tableName?: string | null;
  guestCount?: number | null;
  table?: { code?: string | null; name?: string | null } | null;
  order?: {
    orderNumber?: string | null;
    guestCount?: number | null;
    table?: { code?: string | null; name?: string | null } | null;
  } | null;
}

function isOnDate(timestamp: string, dateValue: string) {
  if (!timestamp || !dateValue) return true;
  const date = new Date(timestamp);
  return !Number.isNaN(date.getTime()) && localDay(date) === dateValue;
}

function playNewOrderChime() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.frequency.value = 880;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // Ignore autoplay restriction
  }
}

export function KdsPage() {
  const biz = useBusiness();
  const [kots, setKots] = useState<KotCard[]>([]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(tick);
  }, []);
  const [stationFilter, setStationFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'preparing' | 'ready' | 'served'>('all');
  const [selectedDate, setSelectedDate] = useState(() => localDay());
  const [error, setError] = useState<string | null>(null);
  const [printers, setPrinters] = useState<ServerPrinter[]>([]);
  useEffect(() => {
    void apiFetch<ServerPrinter[]>('/api/v1/kds/printers').then(setPrinters).catch(() => setPrinters([]));
  }, []);
  const [printing, setPrinting] = useState(false);
  const [printMessage, setPrintMessage] = useState('');
  const [printTarget, setPrintTarget] = useState<PrintableKotTicket | null>(null);

  const loadId = useRef(0);
  const loadKots = async () => {
    const request = ++loadId.current;
    try {
      setError(null);
      const start = new Date(`${selectedDate}T00:00:00`);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      const params = new URLSearchParams({ from: start.toISOString(), to: end.toISOString() });
      const data = await apiFetch<KotCard[]>(`/api/v1/kds/kots?${params}`);
      if (request === loadId.current) setKots(data);
    } catch (e) {
      if (request === loadId.current) setError(e instanceof Error ? e.message : 'Failed to load KDS');
      return false;
    }
  };

  useEffect(() => {
    const socket = io(backendUrl('/ws/kds'), {
      transports: ['websocket', 'polling'],
      auth: socketAuth(activeOutletId()),
    });
    // Load after subscribing so a ticket arriving during sign-in cannot be lost.
    let missed = false;
    const refreshBoard = async () => {
      if (document.hidden || !navigator.onLine) {
        missed = true;
        return;
      }
      missed = false;
      const ok = await loadKots();
      if (ok === false) missed = true;
      return ok;
    };
    const fallback = window.setTimeout(() => { if (!socket.connected) void refreshBoard(); }, 1200);
    const stopReconcile = pollVisible(async () => {
      if (!socket.active) socket.connect();
      if (!socket.connected || missed) return refreshBoard();
    }, 15000);
    socket.on('connect', () => { window.clearTimeout(fallback); void refreshBoard(); });
    // Combine a burst of tickets into one board read and one chime.
    let incoming: number | undefined;
    socket.on('kot.created', (kot: KotCard) => {
      if (isOnDate(kot.createdAt, selectedDate)) {
        if (incoming !== undefined) return;
        incoming = window.setTimeout(() => {
          incoming = undefined;
          playNewOrderChime();
          void refreshBoard();
        }, 120);
      }
    });
    const mergeTicket = (kot: KotCard) => {
      setKots((prev) => prev.map((k) => (k.id === kot.id ? { ...k, ...kot } : k)));
    };
    socket.on('kot.updated', mergeTicket);
    socket.on('kot.recalled', mergeTicket);
    return () => {
      ++loadId.current;
      window.clearTimeout(fallback);
      stopReconcile();
      window.clearTimeout(incoming);
      socket.disconnect();
    };
  }, [selectedDate]);

  const dateKots = useMemo(
    () => kots.filter((k) => isOnDate(k.createdAt, selectedDate)),
    [kots, selectedDate],
  );

  const stations = useMemo(
    () => ['all', ...Array.from(new Set(dateKots.map((k) => k.kitchenStation)))],
    [dateKots],
  );
  const [channel, setChannel] = useState('all');
  const dispatch = biz.type === 'cloud_kitchen';
  const batch = ['bakery', 'food_truck', 'qsr', 'cafe'].includes(biz.type);
  useEffect(() => setChannel('all'), [biz.type, selectedDate]);
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('order') ?? '');
  const [compact, setCompact] = useState(() => localStorage.getItem('kds:compact') === 'yes');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const needle = search.trim().toLowerCase();
  const stationKots = dateKots.filter(kot =>
    (stationFilter === 'all' || kot.kitchenStation === stationFilter) &&
    (!dispatch || channel === 'all' || kot.orderType === channel) &&
    (!needle || [kot.tableName, kot.tableCode, kot.table?.name, kot.table?.code, kot.order?.table?.name,
      kot.order?.table?.code, kot.orderNumber, kot.order?.orderNumber, kot.kotNumber, ...kot.items.map(i => i.itemName)]
      .some(value => value?.toLowerCase().includes(needle))),
  );
  const outstanding = stationKots.filter(k => k.status !== 'served').length;
  const statuses = ['preparing', 'ready'] as const;
  const normalizeStage = (s: KotCard['status']) => s === 'new' ? 'preparing' : s;
  const visibleKots = stationKots.filter(
    kot => statusFilter === 'all' ? kot.status !== 'served' : normalizeStage(kot.status) === statusFilter,
  ).sort((a,b) => (statusFilter === 'served' ? -1 : 1) * (Date.parse(a.createdAt) - Date.parse(b.createdAt)));
  const remaining = batch ? prepTotals(visibleKots) : [];
  const kotPages = usePagination(visibleKots, JSON.stringify([selectedDate, stationFilter, statusFilter, channel, needle]));
  const tickets = statusFilter === 'served' ? kotPages.items : visibleKots;
  const limit = compact ? 2 : 4;

  const updateStatus = async (id: string, status: KotCard['status']) => {
    try {
      const updated = await apiFetch<Pick<KotCard, 'id' | 'status' | 'items'>>(`/api/v1/kds/kots/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setKots((prev) => prev.map((k) => k.id === id ? { ...k, ...updated } : k));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update ticket');
    }
  };

  const strikeItem = async (kotId: string, orderItemId: string) => {
    try {
      const updated = await apiFetch<Pick<KotCard, 'id' | 'status' | 'items'>>(`/api/v1/kds/kots/${kotId}/strike/${orderItemId}`, { method: 'PATCH' });
      setKots((prev) => prev.map((k) => k.id === kotId ? { ...k, ...updated } : k));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update item');
    }
  };

  const recall = async (kotId: string) => {
    try {
      const updated = await apiFetch<Pick<KotCard, 'id' | 'status' | 'items'>>(`/api/v1/kds/kots/${kotId}/recall`, { method: 'POST' });
      setKots((prev) => prev.map((k) => k.id === kotId ? { ...k, ...updated } : k));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to recall ticket');
    }
  };

  const reprint = async (kot: KotCard, preview = false) => {
    const route = stationPrinter(printers, kot.kitchenStation);
    if (!preview && route) {
      if (printing) return;
      setPrinting(true);
      setError(null);
      setPrintMessage('');
      try {
        await submitKot(kot.id);
        setPrintMessage(kot.kotNumber + ' submitted to ' + route.queue);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Check the print queue before retrying.');
      } finally { setPrinting(false); }
      return;
    }
    setPrintTarget({
      id: kot.id,
      kotNumber: kot.kotNumber,
      kitchenStation: kot.kitchenStation,
      orderNumber: kot.orderNumber || kot.order?.orderNumber,
      orderType: kot.orderType,
      tableName: kot.tableName || kot.table?.name || kot.order?.table?.name,
      tableCode: kot.tableCode || kot.table?.code || kot.order?.table?.code,
      guestCount: kot.guestCount ?? kot.order?.guestCount,
      isVoidKot: kot.isVoidKot,
      status: kot.status,
      createdAt: kot.createdAt,
      items: kot.items,
    });
  };

  return (
    <div className="cook-board space-y-4">
      {printMessage && <p role="status" className="text-sm text-emerald-800">{printMessage}</p>}
      <header className="page-heading">
        <div><PageMark /><h2>{biz.label('kds', 'Kitchen display')}</h2><p>{outstanding} outstanding {outstanding === 1 ? 'ticket' : 'tickets'} · {stationFilter === 'all' ? 'All stations' : stationFilter}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <DatePicker label="KDS date" compact
            value={selectedDate}
            max={localDay()}
            onChange={(day) => { setSelectedDate(day || localDay()); setStationFilter('all'); }}
          />
          {selectedDate !== localDay() && (
            <button
              onClick={() => { setSelectedDate(localDay()); setStationFilter('all'); }}
              className="rounded-full bg-[#EBF4FF] px-3 py-1.5 text-xs font-semibold text-[#0066CC] transition hover:bg-[#DCEEFF]"
            >
              Today
            </button>
          )}
          <button
            onClick={loadKots}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-1.5 text-xs font-semibold text-[#1C1C1E] transition hover:bg-[#E5E5EA]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#0066CC]" /> Refresh
          </button>
        </div>
      </header>
      <div className="kitchen-filters">
        <div className="kds-stages" role="group" aria-label="Ticket status">
          {(['all', ...statuses, 'served'] as const).map((status) => (
            <button key={status} data-filter={status} aria-pressed={statusFilter === status} onClick={() => setStatusFilter(status)}>
              {status === 'all' ? 'Active' : status}
              <span>
                {status === 'all'
                  ? outstanding
                  : stationKots.filter((k) => normalizeStage(k.status) === status).length}
              </span>
            </button>
          ))}
        </div>
        <label className="kot-search">
          <MagnifyingGlass size={17}/>
          <input type="search" aria-label="Find ticket" placeholder="Table, KOT or dish" value={search} onChange={e => setSearch(e.target.value)} />
        </label>
        <button className="kot-density" aria-pressed={compact} onClick={() => {
          localStorage.setItem('kds:compact', compact ? 'no' : 'yes');
          setCompact(!compact);
        }}><Rows size={18}/> Compact</button>
        {dispatch && <select aria-label="Dispatch channel" className="app-control" value={channel}
          onChange={event => setChannel(event.target.value)}>
          <option value="all">All channels</option>
          <option value="delivery">Delivery</option>
          <option value="takeout">Pickup</option>
        </select>}
        <select className="app-control" aria-label="Kitchen station" value={stationFilter} onChange={(e) => setStationFilter(e.target.value)}>
          {stations.map((st) => <option value={st} key={st}>{st === 'all' ? 'All stations' : st}</option>)}
        </select>
      </div>

      {error && (
        <div className="rounded-[16px] border border-[#FEE4E2] bg-[#FEE4E2]/70 px-4 py-3 text-sm font-medium text-[#D92D20]">
          {error}
        </div>
      )}

      {remaining.length > 0 && (
        <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[#ccded3] bg-white p-3 text-sm" aria-label="Preparation totals">
          <h3 className="mr-2 font-semibold">{biz.type === 'bakery' ? 'Batch quantities' : 'Left to prepare'}</h3>
          {remaining.map(([name, quantity]) => (
            <span key={name} className="rounded-lg bg-[#e7f1ea] px-3 py-2 text-[#153e32]">
              <strong>{quantity} × </strong>{name}
            </span>
          ))}
        </section>
      )}
      {visibleKots.length === 0 ? (
        <div className="ios-card flex flex-col items-center justify-center rounded-[22px] border border-dashed border-[#D1D1D6] py-14 text-center">
          <CookingPulseLottie className="mb-2 h-16 w-16" />
          <p className="text-sm font-semibold text-[#1C1C1E]">{needle ? 'No matching tickets' : 'Kitchen queue is clear'}</p>
          <p className="mt-1 text-xs text-[#8E8E93]">
            {stationKots.length ? 'No tickets match this filter.' : 'No tickets for this date and station.'}
          </p>
        </div>
      ) : (
        <section className="kot-grid" aria-label="Kitchen tickets" data-compact={compact}>
          <AnimatePresence mode="popLayout">
            {tickets.map((kot) => {
              const mins = Math.max(0, Math.floor((now - new Date(kot.createdAt).getTime()) / 60000));
              const totalItems = kot.items.length;
              const open = expanded.has(kot.id);
              const quantity = kot.items.reduce((sum, it) => sum + it.quantity, 0);
              const struckCount = kot.items.filter((it) => it.struckOff).length;
              const progressPct = Math.round((struckCount / Math.max(1,totalItems)) * 100);
              const tableCode = kot.tableCode || kot.table?.code || kot.order?.table?.code;
              const tableName = kot.tableName || kot.table?.name || kot.order?.table?.name;
              const guestCount = kot.guestCount ?? kot.order?.guestCount;
              const orderNumber = kot.orderNumber || kot.order?.orderNumber;
              const createdTime = new Date(kot.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              const stage = normalizeStage(kot.status);
              const destination = tableName || tableCode || (kot.isPickup ? 'Pickup' : kot.orderType === 'takeout' ? biz.pickupLabel : kot.orderType === 'delivery' ? 'Delivery' : 'Table unavailable');
              return (
                <motion.article key={kot.id} layout="position" initial={false} transition={{ duration: 0.15 }}
                  className="cook-ticket" data-stage={stage} data-void={kot.isVoidKot}>
                  <header>
                    <div className="kot-band">
                      <span>{kot.isVoidKot ? 'Void KOT' : stage}</span>
                      <b>{kot.kitchenStation}</b>
                      {stage !== 'served' && <time data-late={stage === 'preparing' && mins >= 12}><Clock size={15}/>{mins}m</time>}
                    </div>
                    <strong>{destination}</strong>
                    {tableName && tableCode && tableName !== tableCode && <small>{tableCode}</small>}
                    {kot.isVoidKot && <b>{stage}</b>}
                    {kot.paymentMode === 'test' && <b>TEST</b>}
                    <small className="kot-count">{quantity} {quantity === 1 ? 'item' : 'items'}</small>
                  </header>
                  <div className="cook-meta">
                    <span>{orderNumber}</span><span>{kot.kotNumber}</span>
                    {guestCount && (tableName || tableCode) ? <span><Users size={15}/> {guestCount}</span> : null}
                    <span>{createdTime}</span>
                  </div>
                  <ul>
                    {(open ? kot.items : kot.items.slice(0, limit)).map(it => <li key={it.orderItemId}>
                      <button disabled={stage === 'served'} aria-pressed={!!it.struckOff}
                        onClick={() => strikeItem(kot.id, it.orderItemId)}>
                        <b>{it.quantity}×</b>
                        <span><span className="kot-item-name">{it.isVoid && 'VOID '}{it.itemName}{it.variantName && ' · ' + it.variantName}</span>{it.notes && <em>{it.notes}</em>}
                        </span>
                        <i aria-hidden="true">{it.struckOff ? '✓' : ''}</i>
                      </button>
                    </li>)}
                  </ul>
                  {totalItems > limit && <button className="kot-expand" aria-expanded={open}
                    onClick={() => setExpanded(prev => {
                      const next = new Set(prev);
                      if (open) next.delete(kot.id); else next.add(kot.id);
                      return next;
                    })}>
                    {open ? <><CaretUp/> Show less</> : <><CaretDown/> Show {totalItems - limit} more</>}
                    <span>{struckCount}/{totalItems} checked</span>
                  </button>}
                  <div className="cook-meter" hidden={!struckCount} aria-label={struckCount + ' of ' + totalItems + ' items checked'}>
                    <div style={{width: progressPct + '%'}} />
                  </div>
                  <footer>
                    {stage === 'served'
                      ? <button className="cook-action" onClick={() => recall(kot.id)}><RotateCcw size={17}/> Recall Ticket</button>
                      : <button className="cook-action" onClick={() => updateStatus(kot.id, stage === 'ready' ? 'served' : 'ready')}>
                        <CheckCircle size={18}/> {stage === 'ready' ? 'Mark Served' : 'Mark Ready'}
                      </button>}
                    {stage === 'ready' && <button title="Back to preparing" aria-label="Back to preparing" onClick={() => updateStatus(kot.id,'preparing')}><RotateCcw size={19}/></button>}
                    {stationPrinter(printers, kot.kitchenStation) && <button onClick={() => void reprint(kot,true)}>Preview</button>}
                    <button disabled={printing} title="Print KOT" aria-label={'Print ' + kot.kotNumber} onClick={() => void reprint(kot)}><Printer size={20}/></button>
                  </footer>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </section>
      )}
      {statusFilter === 'served' && <Pagination state={kotPages} label="tickets" />}
      {printTarget && <KotPrintModal printers={printers} ticket={printTarget} onClose={() => setPrintTarget(null)} />}
    </div>
  );
}
