import {SubscriptionPanel} from './SubscriptionPanel';
import type { ServiceProfile } from '../modules/multiOutlet/services/serviceProfiles';
import { Package, Storefront, Users, CurrencyInr } from '@phosphor-icons/react';
import {
  ArrowUpRight, ChefHat, ChartLineUp, ForkKnife, Moped, Plus,
  SquaresFour as LayoutGrid, Receipt, ArrowsClockwise as RefreshCw, ShoppingBag, Wallet,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useState, useRef } from 'react';
import { activeOutletId, formatRupees, type SessionUser } from '../api/client';
import { APP_ROUTES, canAccessRoute, navigateTo } from '../routes/appRouter';
import { dashboardStats, subscribeDashboard, toLocalDateKey, VOID_STATUSES, SETTLED_STATUSES, type DashboardOrder } from './dashboardOrders';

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
  const [localOnly, setLocalOnly] = useState(false);
  const [orders, setOrders] = useState<DashboardOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [daysRange, setDaysRange] = useState<7 | 14 | 30>(7);
  const outlet = activeOutletId(user);
  const refresh = useRef<() => void>();
  const [disconnected, setDisconnected] = useState(false);
  useEffect(() => {
    const feed = subscribeDashboard(outlet, {
      update: setOrders,
      loading: setLoading,
      localOnly: setLocalOnly,
      connected: online => setDisconnected(!online),
    });
    refresh.current = feed.refresh;
    return feed.stop;
  }, [outlet, user.id, user.tenantId]);

  const stats = useMemo(() => dashboardStats(orders), [orders]);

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

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const [selectedActivity, setActivity] = useState<'running' | 'recent'>();
  const activity = selectedActivity ?? (stats.runningOrders.length ? 'running' : 'recent');
  const [service, setService] = useState('all');
  useEffect(() => { setService('all'); setActivity(undefined); }, [profile.type]);
  const shownOrders = activity === 'running' ? stats.runningOrders : stats.recentOrders;
  const matchingOrders = shownOrders.filter(o => service === 'all' || o.orderType === service ||
    (service === 'takeout' && ['takeaway', 'pickup'].includes(o.orderType || '')));
  const activityOrders = activity === 'recent' ? matchingOrders.slice(0, 6) : matchingOrders;
  const overview = [
    { label: "Today's sales", value: formatRupees(stats.todaySalesPaise), caption: `Collected · ${formatRupees(stats.todayPaidPaise)}`, Icon: CurrencyInr },
    { label: 'Orders today', value: stats.todayCount, caption: `${stats.yesterdayCount} yesterday`, Icon: Receipt },
    { label: 'To collect', value: formatRupees(stats.toCollectPaise), caption: `${stats.runningOrders.length} running order${stats.runningOrders.length === 1 ? '' : 's'}`, Icon: Wallet },
    { label: 'Avg. ticket', value: formatRupees(stats.avgOrderPaise), caption: 'Per order today', Icon: ChartLineUp },
  ];
  const canViewOrders = canAccessRoute('orders', user);

  return (
    <div className="shift-home">
      <header className="shift-welcome">
        <img src="/restaurant-counter-sm.webp" alt="" />
        <div>
          <h2>{greeting}, <em>{user.name.split(' ')[0]}</em></h2>
          <p>{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="shift-actions">
          <button aria-label="Refresh dashboard" title="Refresh dashboard" onClick={() => refresh.current?.()} disabled={loading}>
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

      {(localOnly || disconnected) && <p role="status">{localOnly
        ? 'Server totals unavailable. Showing saved orders.'
        : 'Live updates paused. Waiting for reconnection.'}</p>}
      <section className="shift-summary" data-tour="home-kpis" aria-label="Today's overview" aria-busy={loading}>
        {overview.map(({label, value, caption, Icon}) => (
          <div key={label}>
            <span><Icon size={18} weight="bold" />{label}</span>
            <strong>{loading && !orders.length ? '…' : value}</strong>
            <small>{caption}</small>
          </div>
        ))}
      </section>

      <div className="shift-panels">
        <section>
          <div className="shift-title">
            <h3>Orders</h3>
            <div className="shift-tabs">
              <button aria-pressed={activity === 'running'} onClick={() => setActivity('running')}>Running ({stats.runningOrders.length})</button>
              <button aria-pressed={activity === 'recent'} onClick={() => setActivity('recent')}>Recent</button>
            </div>
          </div>
          <div className="shift-filters">
            {[{ id: 'all', label: 'All' }, ...(profile.tables ? [{ id: 'dine_in', label: 'Dine-in' }] : []),
              { id: 'takeout', label: profile.pickupLabel }, { id: 'delivery', label: 'Delivery' }].map(option =>
              <button key={option.id} aria-pressed={service === option.id} onClick={() => setService(option.id)}>
                {option.label}
              </button>)}
          </div>
          {!activityOrders.length && <p>{loading ? 'Loading orders…' : activity === 'running' ? 'No running orders' : 'No recent orders'}</p>}
          {activityOrders.map(order => {
            const Icon = order.orderType === 'delivery' ? Moped : order.orderType === 'dine_in' ? ForkKnife : ShoppingBag;
            const settled = SETTLED_STATUSES.has(order.status);
            return (
              <button className="shift-order" key={order.id} disabled={!canViewOrders}
                onClick={() => navigateTo(`/orders?order=${encodeURIComponent(order.orderNumber)}`)}>
                <Icon size={18} weight="duotone" />
                <span><strong>{order.orderNumber}</strong><small>{formatOrderType(order.orderType, profile.pickupLabel)} · {formatTimeAgo(order.createdAt)}</small></span>
                <span className={settled ? 'paid' : 'open'}>{formatStatusLabel(order.status)}</span>
                <strong>{formatRupees(activity === 'running' ? Math.max(0, order.totalPaise - (order.paidPaise || 0)) : order.totalPaise)}
                  <small>{activity === 'running' ? 'Due' : 'Total'}</small>
                </strong>
              </button>
            );
          })}
          {canViewOrders && <button className="shift-link" onClick={() => navigateTo('/orders')}>All orders <ArrowUpRight /></button>}
        </section>
        <section>
          <div className="shift-title">
            <h3>{profile.kitchen ? 'Top dishes' : 'Top products'}</h3>
            <select aria-label="Sales period" value={daysRange} onChange={e => setDaysRange(Number(e.target.value) as 7 | 14 | 30)}>
              {[7,14,30].map(days => <option key={days} value={days}>Last {days} days</option>)}
            </select>
          </div>
          {!topItems.length && <p>{loading ? 'Loading sales…' : 'No items sold in this period'}</p>}
          {topItems.map((item, idx) => (
            <div key={item.name} className="shift-rank">
              <span>{idx + 1}</span>
              <div>{item.name}<small>{item.qty} sold</small></div>
              <strong>{formatRupees(item.revenuePaise)}</strong>
            </div>
          ))}
          {canAccessRoute('reports', user) && <button className="shift-link" onClick={() => navigateTo('/reports')}>{profile.kitchen ? 'Business reports' : 'Sales & stock reports'} <ArrowUpRight /></button>}
        </section>
      </div>
      {user.role === 'owner' && <SubscriptionPanel />}
    </div>
  );
}
