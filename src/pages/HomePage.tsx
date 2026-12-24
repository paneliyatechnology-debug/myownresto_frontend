import {SubscriptionPanel} from './SubscriptionPanel';
import type { ServiceProfile } from '../modules/multiOutlet/services/serviceProfiles';
import { Package, Storefront, Users, Bread, Coffee, Truck } from '@phosphor-icons/react';
import {
  ArrowUpRight, ChefHat, ChartLineUp, ForkKnife as UtensilsCrossed, Moped, Plus,
  SquaresFour as LayoutGrid, Receipt, ArrowsClockwise as RefreshCw, ShoppingBag, Wallet,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { activeOutletId, apiFetch, formatRupees, type SessionUser } from '../api/client';
import { APP_ROUTES, canAccessRoute, navigateTo } from '../routes/appRouter';
import { localDb } from '../services/offline/localDatabase';

interface OrderItemSummary {
  itemName?: string;
  name?: string;
  itemNameSnapshot?: string;
  variantName?: string | null;
  quantity?: number;
  totalPaise?: number;
  lineTotalPaise?: number;
  unitPricePaise?: number;
  pricePaise?: number;
  isVoided?: boolean;
}

interface DashboardOrder {
  id: string;
  orderNumber: string;
  orderType?: string;
  status: string;
  paymentStatus?: string;
  totalPaise: number;
  paidPaise?: number;
  createdAt: string;
  items?: OrderItemSummary[];
}

type ChartMetric = 'sales' | 'orders' | 'aov';

const VOID_STATUSES = new Set(['void', 'cancelled']);
const SETTLED_STATUSES = new Set(['settled', 'completed']);
const RUNNING_STATUSES = new Set([
  'open',
  'kot_sent',
  'billed',
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
]);

function toLocalDateKey(input: string | Date): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeNiceMax(rawMax: number, isCount: boolean): number {
  if (rawMax <= 0) return isCount ? 4 : 100;
  const target = rawMax * 1.15;
  const exp = Math.pow(10, Math.floor(Math.log10(target)));
  const frac = target / exp;
  let niceFrac = 10;
  if (frac <= 1) niceFrac = 1;
  else if (frac <= 2) niceFrac = 2;
  else if (frac <= 4) niceFrac = 4;
  else if (frac <= 5) niceFrac = 5;
  else if (frac <= 8) niceFrac = 8;
  const result = niceFrac * exp;
  return isCount ? Math.max(4, Math.ceil(result / 4) * 4) : Math.max(40, result);
}

function formatAxisLabel(val: number, metric: ChartMetric): string {
  if (metric === 'orders') return String(Math.round(val));
  if (val >= 100000) return `₹${(val / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (val >= 1000) return `₹${Math.round(val).toLocaleString('en-IN')}`;
  return `₹${Math.round(val)}`;
}

function formatStatusLabel(status: string): string {
  switch (status) {
    case 'open':
      return 'Open';
    case 'kot_sent':
      return 'KOT Sent';
    case 'billed':
      return 'Billed';
    case 'preparing':
      return 'Preparing';
    case 'ready':
      return 'Ready';
    case 'served':
      return 'Served';
    case 'settled':
    case 'completed':
      return 'Settled';
    default:
      return status.replace(/_/g, ' ');
  }
}

function formatOrderType(orderType?: string, pickupLabel = 'Takeaway'): string {
  switch (orderType) {
    case 'dine_in':
      return 'Dine In';
    case 'takeout':
    case 'takeaway':
    case 'pickup':
      return pickupLabel;
    case 'delivery':
      return 'Delivery';
    default:
      return 'Order';
  }
}

function formatTimeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

const shortcuts = {
  tables: [LayoutGrid, 'Floor plan'], orders: [Receipt, 'Orders'], kds: [ChefHat, 'Kitchen'],
  crm: [Users, 'Customers'], inventory: [Package, 'Stock'], menu: [Storefront, 'Products'],
  online_orders: [Moped, 'Online orders'],
} as const;

export function HomePage({ user, profile }: { user: SessionUser; profile: ServiceProfile }) {
  const [orders, setOrders] = useState<DashboardOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [daysRange, setDaysRange] = useState<7 | 14 | 30>(7);
  const [metric, setMetric] = useState<ChartMetric>('sales');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const outlet = activeOutletId();
      const [deviceOrders, serverList] = await Promise.all([
        localDb.orders.filter((row) => !outlet || row.outletId === outlet).toArray().catch(() => []),
        apiFetch<DashboardOrder[] | { items?: DashboardOrder[] }>(
          '/api/v1/orders?limit=250&includeItems=true&view=dashboard',
        ).then(res => Array.isArray(res) ? res : res.items ?? []).catch(() => []),
      ]);
      const serverIds = new Set(serverList.map(o => o.id));
      const localOrders = deviceOrders.filter(o => !serverIds.has(o.id) &&
        !(o.serverOrderId && serverIds.has(o.serverOrderId)));
      // Fetch lines only for orders absent from the server page (including offline bills).
      const localItems = localOrders.length
        ? await localDb.orderItems.where('orderId').anyOf(localOrders.map(o => o.id)).toArray().catch(() => [])
        : [];

      const localItemsByOrder = new Map<string, OrderItemSummary[]>();
      for (const it of localItems) {
        const list = localItemsByOrder.get(it.orderId) ?? [];
        list.push({
          itemName: it.itemNameSnapshot || 'Item',
          quantity: it.quantity,
          totalPaise: it.totalPaise,
          unitPricePaise: it.pricePaise,
        });
        localItemsByOrder.set(it.orderId, list);
      }

      const localMapped: DashboardOrder[] = localOrders.map((o) => ({
        id: o.id,
        orderNumber: o.serverOrderNumber || o.orderNumber,
        orderType: o.orderType,
        status: o.orderStatus,
        paymentStatus: o.paymentStatus,
        totalPaise: o.totalPaise,
        paidPaise: o.paidPaise,
        createdAt: o.createdAt,
        items: localItemsByOrder.get(o.id) ?? [],
      }));

      setOrders([...localMapped, ...serverList]);
    } catch {
      setOrders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrders();
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    const todayKey = toLocalDateKey(now);
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const yesterdayKey = toLocalDateKey(yesterday);

    const nonVoid = orders.filter((o) => !VOID_STATUSES.has(o.status));
    const todayOrders = nonVoid.filter((o) => toLocalDateKey(o.createdAt) === todayKey);
    const yesterdayOrders = nonVoid.filter((o) => toLocalDateKey(o.createdAt) === yesterdayKey);

    const todaySalesPaise = todayOrders.reduce((s, o) => s + (o.totalPaise || 0), 0);
    const yesterdaySalesPaise = yesterdayOrders.reduce((s, o) => s + (o.totalPaise || 0), 0);
    const todayPaidPaise = todayOrders.reduce((s, o) => s + (o.paidPaise || 0), 0);

    const runningOrders = nonVoid.filter((o) => {
      if (SETTLED_STATUSES.has(o.status)) return false;
      if (RUNNING_STATUSES.has(o.status)) return true;
      return (o.paidPaise || 0) < (o.totalPaise || 0);
    });

    const toCollectPaise = runningOrders.reduce(
      (s, o) => s + Math.max(0, (o.totalPaise || 0) - (o.paidPaise || 0)),
      0,
    );

    const avgOrderPaise =
      todayOrders.length > 0 ? Math.round(todaySalesPaise / todayOrders.length) : 0;

    const recentOrders = [...nonVoid]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 6);

    return {
      todayCount: todayOrders.length,
      yesterdayCount: yesterdayOrders.length,
      todaySalesPaise,
      yesterdaySalesPaise,
      todayPaidPaise,
      runningOrders,
      toCollectPaise,
      avgOrderPaise,
      recentOrders,
    };
  }, [orders]);

  const chartSeries = useMemo(() => {
    const now = new Date();
    const buckets: Array<{
      dateKey: string;
      label: string;
      fullDate: string;
      salesPaise: number;
      ordersCount: number;
      aovPaise: number;
    }> = [];

    for (let i = daysRange - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = toLocalDateKey(d);
      const label =
        i === 0
          ? 'Today'
          : daysRange <= 14
          ? d.toLocaleDateString('en-IN', { weekday: 'short' })
          : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      const fullDate = d.toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      buckets.push({ dateKey: key, label, fullDate, salesPaise: 0, ordersCount: 0, aovPaise: 0 });
    }

    const map = new Map(buckets.map((b) => [b.dateKey, b]));
    for (const o of orders) {
      if (VOID_STATUSES.has(o.status)) continue;
      const key = toLocalDateKey(o.createdAt);
      const bucket = map.get(key);
      if (!bucket) continue;
      bucket.salesPaise += o.totalPaise || 0;
      bucket.ordersCount += 1;
    }
    for (const b of buckets) {
      b.aovPaise = b.ordersCount > 0 ? Math.round(b.salesPaise / b.ordersCount) : 0;
    }
    return buckets;
  }, [orders, daysRange]);

  const periodSummary = useMemo(() => {
    const totalSalesPaise = chartSeries.reduce((s, b) => s + b.salesPaise, 0);
    const totalOrders = chartSeries.reduce((s, b) => s + b.ordersCount, 0);
    const avgOrderPaise = totalOrders > 0 ? Math.round(totalSalesPaise / totalOrders) : 0;
    return { totalSalesPaise, totalOrders, avgOrderPaise };
  }, [chartSeries]);

  const channelMix = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (daysRange - 1));
    const cutoffKey = toLocalDateKey(cutoff);

    let dineIn = 0;
    let takeaway = 0;
    let delivery = 0;
    for (const o of orders) {
      if (VOID_STATUSES.has(o.status)) continue;
      const k = toLocalDateKey(o.createdAt);
      if (k && k < cutoffKey) continue;
      if (o.orderType === 'dine_in') dineIn += 1;
      else if (o.orderType === 'delivery') delivery += 1;
      else takeaway += 1;
    }
    const total = dineIn + takeaway + delivery;
    return { dineIn, takeaway, delivery, total };
  }, [orders, daysRange]);

  const topItems = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (daysRange - 1));
    const cutoffKey = toLocalDateKey(cutoff);

    const itemMap = new Map<string, { name: string; qty: number; revenuePaise: number }>();
    for (const o of orders) {
      if (VOID_STATUSES.has(o.status)) continue;
      const orderKey = toLocalDateKey(o.createdAt);
      if (orderKey && orderKey < cutoffKey) continue;
      for (const it of o.items || []) {
        if (it.isVoided) continue;
        const baseName = it.itemName || it.itemNameSnapshot || it.name || 'Item';
        const name = it.variantName ? `${baseName} (${it.variantName})` : baseName;
        const qty = it.quantity || 1;
        const unit = it.unitPricePaise ?? it.pricePaise ?? 0;
        const rev = it.totalPaise ?? it.lineTotalPaise ?? unit * qty;
        const cur = itemMap.get(name) || { name, qty: 0, revenuePaise: 0 };
        cur.qty += qty;
        cur.revenuePaise += rev;
        itemMap.set(name, cur);
      }
    }
    return Array.from(itemMap.values())
      .sort((a, b) => b.revenuePaise - a.revenuePaise || b.qty - a.qty)
      .slice(0, 7);
  }, [orders, daysRange]);

  const totalTopUnits = useMemo(() => topItems.reduce((s, i) => s + i.qty, 0), [topItems]);
  const maxItemRevenue = topItems[0]?.revenuePaise || 1;

  const rawValues = chartSeries.map((b) =>
    metric === 'sales' ? b.salesPaise / 100 : metric === 'orders' ? b.ordersCount : b.aovPaise / 100,
  );
  const maxVal = computeNiceMax(Math.max(0, ...rawValues), metric === 'orders');
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const [selectedActivity, setActivity] = useState<'running' | 'recent'>();
  const activity = selectedActivity ?? (stats.runningOrders.length ? 'running' : 'recent');
  const labelCount = daysRange === 7 ? 7 : daysRange === 14 ? 6 : 5;
  const labelIndexes = new Set(Array.from({ length: labelCount }, (_, i) => Math.round(i * (daysRange - 1) / (labelCount - 1))));
  const points = rawValues.map((value, i) => `${(i + 0.5) * 100 / rawValues.length},${100 - value / maxVal * 100}`);
  const Artwork = { dine_in: null, shop: Storefront, food_truck: Truck, cloud_kitchen: Moped,
    bakery: Bread, cafe: Coffee, other: UtensilsCrossed, qsr: ShoppingBag }[profile.type];
  const [service, setService] = useState('all');
  useEffect(() => { setService('all'); setActivity(undefined); }, [profile.type]);
  const shownOrders = activity === 'running' ? stats.runningOrders : stats.recentOrders;
  const activityOrders = shownOrders.filter(o => service === 'all' || o.orderType === service ||
    (service === 'takeout' && ['takeaway', 'pickup'].includes(o.orderType || '')));
  const channels = [
    { name: 'Dine-in', count: channelMix.dineIn, color: '#266553', Icon: UtensilsCrossed },
    { name: profile.pickupLabel, count: channelMix.takeaway, color: '#df8658', Icon: ShoppingBag },
    { name: 'Delivery', count: channelMix.delivery, color: '#d4b361', Icon: Moped },
  ];
  const dineEnd = channelMix.dineIn / (channelMix.total || 1) * 100;
  const pickupEnd = dineEnd + channelMix.takeaway / (channelMix.total || 1) * 100;
  const overview = [
    { label: 'Orders today', value: stats.todayCount, caption: `${stats.yesterdayCount} yesterday`, Icon: Receipt },
    { label: 'To collect', value: formatRupees(stats.toCollectPaise), caption: `${stats.runningOrders.length} running orders`, Icon: Wallet },
    { label: 'Avg. ticket', value: formatRupees(stats.avgOrderPaise), caption: 'Per order today', Icon: ChartLineUp },
  ];
  const chartTotal = metric === 'sales' ? formatRupees(periodSummary.totalSalesPaise)
    : metric === 'orders' ? periodSummary.totalOrders : formatRupees(periodSummary.avgOrderPaise);
  const canViewOrders = canAccessRoute('orders', user);

  return (
    <div className="overview" data-priority={profile.tables ? 'sales' : 'orders'}>
      <header className="page-heading">
        <div>
          <h2>{greeting}, <em>{user.name.split(' ')[0]}</em></h2>
          <p>{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="page-actions">
          <button aria-label="Refresh dashboard" title="Refresh dashboard" onClick={() => void loadOrders()} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : ''} />
          </button>
          {profile.workflow.shortcuts.map(id => {
            if (!canAccessRoute(id, user) || (id === 'tables' && !profile.tables)) return null;
            const route = APP_ROUTES.find(r => r.id === id);
            const [Icon, label] = shortcuts[id];
            return route && <button key={id} onClick={() => navigateTo(route.path)}>
              <Icon />{id === 'kds' && profile.type === 'bakery' ? 'Production' : label}
            </button>;
          })}
          {canAccessRoute('pos', user) && <button className="emphasis" onClick={() => navigateTo('/pos')}><Plus /> New bill</button>}
        </div>
      </header>

      {user.role === 'owner' && <SubscriptionPanel />}
      <section className="day-summary num" data-tour="home-kpis" aria-label="Today's overview">
        <div className="day-sales">
          {Artwork ? <Artwork size={180} weight="duotone" className="business-art" /> : <img className="sales-print" src="/service-pos.webp" alt="" />}
          <span>Today's sales</span>
          <strong>{formatRupees(stats.todaySalesPaise)}</strong>
          <small>Collected · {formatRupees(stats.todayPaidPaise)}</small>
          <small>Yesterday · {formatRupees(stats.yesterdaySalesPaise)}</small>
        </div>
        <div className="day-figures">
          {overview.map(({ label, value, caption, Icon }) => (
            <div key={label}>
              <Icon weight="duotone" size={23} />
              <span>{label}</span><strong>{value}</strong><small>{caption}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="overview-analytics sales-analysis">
        <div className="dash-panel">
          <div className="panel-title">
            <h3>Sales & orders</h3>
            <div className="switch-set">
              {([['sales', 'Sales'], ['orders', 'Orders'], ['aov', 'Avg. ticket']] as const).map(([key, name]) => (
                <button key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>{name}</button>
              ))}
            </div>
          </div>
          <div className="panel-title">
            <strong className="trend-total num">{chartTotal}</strong>
            <select aria-label="Chart date range" value={daysRange} onChange={(e) => {
              setHoverIdx(null);
              setDaysRange(Number(e.target.value) as 7 | 14 | 30);
            }}>
              {[7, 14, 30].map((days) => <option key={days} value={days}>Last {days} days</option>)}
            </select>
          </div>
          <div className="sales-chart" onMouseLeave={() => setHoverIdx(null)}>
            {[0, 1, 2, 3, 4].map((tick) => (
              <div className="chart-guide" key={tick} style={{ bottom: `${tick * 25}%` }}>
                <span>{formatAxisLabel(maxVal * tick / 4, metric)}</span>
              </div>
            ))}
            <svg className="trend-area" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <defs><linearGradient id="sales-fill" x2="0" y2="1">
                <stop stopColor="#46a780" stopOpacity=".34" />
                <stop offset="1" stopColor="#46a780" stopOpacity=".04" />
              </linearGradient></defs>
              <polygon points={`${points.join(' ')} ${100 - 50 / points.length},100 ${50 / points.length},100`} fill="url(#sales-fill)" />
              <polyline points={points.join(' ')} stroke="var(--jade)" strokeWidth="3" strokeLinejoin="round" fill="none" vectorEffect="non-scaling-stroke" />
            </svg>
            {chartSeries.map((day, idx) => {
              const value = metric === 'orders' ? day.ordersCount : formatRupees(metric === 'sales' ? day.salesPaise : day.aovPaise);
              return (
                <button key={day.dateKey} aria-label={`${day.fullDate}, ${value}`} className="chart-column"
                  onFocus={() => setHoverIdx(idx)} onBlur={() => setHoverIdx(null)}
                  onMouseEnter={() => setHoverIdx(idx)} onClick={() => setHoverIdx(idx)}>
                  <span style={{ bottom: `${rawValues[idx] / maxVal * 100}%` }} />
                  {labelIndexes.has(idx)
                    && <small>{day.label}</small>}
                  {hoverIdx === idx && <b style={{ left: idx < daysRange / 3 ? '0' : undefined, right: idx > daysRange * 2 / 3 ? '0' : undefined }}>
                    {day.fullDate} · {value}
                  </b>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="dash-panel mix-panel">
          <div className="panel-title"><h3>Order mix</h3><span>Last {daysRange} days</span></div>
          <div className="mix-ring" style={{ background: channelMix.total
            ? `conic-gradient(${channels[0].color} 0 ${dineEnd}%, ${channels[1].color} ${dineEnd}% ${pickupEnd}%, ${channels[2].color} 0)`
            : 'var(--soft)' }}>
            <div><strong>{channelMix.total}</strong>Orders</div>
          </div>
          {channels.filter((channel, index) => index !== 0 || profile.tables || channel.count > 0).map(({ name, count, color, Icon }) => (
            <div key={name} className="mix-row">
              <Icon weight="fill" color={color} size={18} />{name}<strong>{count}</strong>
              <span>{Math.round(count / (channelMix.total || 1) * 100)}%</span>
            </div>
          ))}
        </div>
      </section>

      <section className="overview-analytics">
        <div className="dash-panel">
          <div className="panel-title">
            <h3>Orders</h3>
            <div className="switch-set">
              <button aria-pressed={activity === 'running'} onClick={() => setActivity('running')}>Running ({stats.runningOrders.length})</button>
              <button aria-pressed={activity === 'recent'} onClick={() => setActivity('recent')}>Recent</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pb-3 text-xs">
            {[{ id: 'all', label: 'All' }, ...(profile.tables ? [{ id: 'dine_in', label: 'Dine-in' }] : []),
              { id: 'takeout', label: profile.pickupLabel }, { id: 'delivery', label: 'Delivery' }].map(option =>
              <button key={option.id} aria-pressed={service === option.id}
                className="rounded-lg border px-3 py-2 aria-pressed:bg-[#dfefe5]" onClick={() => setService(option.id)}>
                {option.label}
              </button>)}
          </div>
          <div className="activity-list">
            {activityOrders.length === 0 && <p className="panel-empty">{activity === 'running' ? 'No running orders' : 'No recent orders'}</p>}
            {activityOrders.map((order) => (
              <button className="activity-line" key={order.id} disabled={!canViewOrders}
                onClick={() => navigateTo(`/orders?order=${encodeURIComponent(order.orderNumber)}`)}>
                <Receipt weight="duotone" size={20} />
                <span><strong>{order.orderNumber}</strong><small>{formatOrderType(order.orderType, profile.pickupLabel)} · {formatTimeAgo(order.createdAt)}</small></span>
                <span>{formatStatusLabel(order.status)}</span>
                <strong className="num">{formatRupees(activity === 'running'
                  ? Math.max(0, order.totalPaise - (order.paidPaise || 0)) : order.totalPaise)}
                  <small>{activity === 'running' ? 'Due' : 'Total'}</small>
                </strong>
              </button>
            ))}
          </div>
          {canViewOrders && <button className="dash-link" onClick={() => navigateTo('/orders')}>All orders <ArrowUpRight /></button>}
        </div>
        <div className="dash-panel">
          <div className="panel-title"><h3>{profile.kitchen ? 'Top dishes' : 'Top products'}</h3><span>{totalTopUnits} sold · {daysRange} days</span></div>
          {!topItems.length && <p className="panel-empty">No items sold in this period</p>}
          {topItems.map((item, idx) => (
            <div key={item.name} className="rank-line">
              <span>{idx + 1}</span>
              <div><strong>{item.name}</strong> × {item.qty}
                <div><div style={{ width: `${item.revenuePaise / maxItemRevenue * 100}%` }} /></div>
              </div>
              <strong className="num">{formatRupees(item.revenuePaise)}</strong>
            </div>
          ))}
          {canAccessRoute('reports', user) && <button className="dash-link" onClick={() => navigateTo('/reports')}>{profile.kitchen ? 'Business reports' : 'Sales & stock reports'} <ArrowUpRight /></button>}
        </div>
      </section>
    </div>
  );
}
