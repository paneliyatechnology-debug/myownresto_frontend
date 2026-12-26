import { Sparkle } from '@phosphor-icons/react';
import { RestoAssistant } from './components/RestoAssistant';
import { CashSessions, Hierarchy, StaffTasks, OutletLedger, Reconciliation } from './components/AppPanels';
import { AppDirectory } from './components/AppDirectory';
import { desktopApp } from './services/desktop';
import { recoverSaleJournals } from './services/offline/syncQueueRepository';
import { SiteLogo } from './components/SiteLogo';
import { PageIconContext } from './components/ui/PageMark';
import { BusinessContext, businessView } from './modules/multiOutlet/services/businessView';
import { liveQuery } from 'dexie';
import { localDb } from './services/offline/localDatabase';
import { businessTypes, serviceProfile } from './modules/multiOutlet/services/serviceProfiles';
import type { OutletType } from './modules/multiOutlet/types/multiOutlet';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowUpRight,
  CaretDown,
  Clock,
  MagnifyingGlass,
  Bank,
  Buildings,
  ChartBar,
  ChefHat,
  ClipboardText,
  Compass,
  FileText,
  ForkKnife,
  Gear,
  House,
  List,
  Package,
  QrCode,
  Receipt,
  ClockCounterClockwise,
  ShieldCheck,
  SidebarSimple,
  SignOut,
  SquaresFour,
  TrendUp,
  Users,
  Wallet,
  X,
} from '@phosphor-icons/react';
import { Toaster } from 'sonner';
import { io } from 'socket.io-client';
import { Suspense, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  activeOutletId,
  logoutSession,
  apiFetch,
  backendUrl,
  formatRupees,
  getSessionUser,
  socketAuth, getToken,
  SessionUser,
} from './api/client';
import { OutletSwitcher } from './modules/multiOutlet/components/OutletSwitcher';
import { HeaderAlertsBell } from './components/HeaderAlertsBell';
import { SyncDrawer } from './components/SyncDrawer';
import { SyncStatusBadge } from './components/SyncStatusBadge';
import { AppGuidedTour } from './components/tour/AppGuidedTour';
import { markTourCompleted, shouldAutoStartTour } from './components/tour/tourSteps';
import { ensureDeviceIdentity } from './services/offline/deviceIdentity';
import { networkStatusService, syncEngine, syncScheduler } from './services/offline/offlineRuntime';
import { hydrateOutletFromCloud } from './services/offline/cloudHydrationService';
import { scheduleWorkspaceCache } from './services/offline/swRegistration';
import { runStartupRecovery } from './services/offline/recoveryService';
import type { NetworkConnectivityState, SyncSummary } from './services/offline/syncTypes';

import {
  APP_ROUTES,
  type AppRouteId,
  type AppRouteMeta,
  canAccessRoute, canUseFeature,
  LOGIN_PATH,
  NAV_SECTIONS,
  navigateTo,
} from './routes/appRouter';

import { PageLoading } from './components/PageLoading';
import { pages } from './routes/pages';

const APP_TABS = [
  ['pos', 'Billing'], ['orders', 'Orders'], ['kds', 'Kitchen'], ['reports', 'Reports'],
] as const;

const ROUTE_ICONS: Record<AppRouteId, typeof Receipt> = {
  home: House,
  pos: Receipt,
  orders: ClipboardText,
  online_orders: QrCode,
  kds: ChefHat,
  menu: ForkKnife,
  tables: SquaresFour,
  inventory: Package,
  crm: ChartBar,
  accounting: Bank,
  reports: FileText,
  expenses: Wallet,
  multi_outlet: Buildings,
  bookings:Clock,kiosk:QrCode,cloud_backup:ArrowUpRight,
  growth: TrendUp,
  subscription: ClockCounterClockwise,
  settings: Gear,
  staff: Users,
  roles: ShieldCheck,
};

function ServiceClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);
  return <time className="service-clock" dateTime={now.toISOString()}>
    <Clock size={16} />{now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
    <strong>{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</strong>
  </time>;
}

interface WorkspaceProps {
  user: SessionUser;
  setUser: Dispatch<SetStateAction<SessionUser | null>>;
  activeNav: AppRouteMeta;
  routeSearch: string;
}

export default function Workspace({ user, setUser, activeNav, routeSearch }: WorkspaceProps) {
  useEffect(scheduleWorkspaceCache, []);
  const tab = activeNav.id;
  const {
    AccountingPage,
    ChannelsGrowthPage,
    SubscriptionPage,
    CrmReportsPage,
    ExpensesPage,
    InventoryPage,
    KdsPage,
    HomePage,
    MenuAdminPage,
    MultiOutletPage,
    OnlineOrdersAdminPage,
    OrdersPage,
    PosBillingPage,
    ReportsPage,
    SettingsPage,
    RolesPermissionsPage,
    TablesAdminPage,
  } = pages;
  const [outletEpoch, setOutletEpoch] = useState(0);
  const [networkState, setNetworkState] = useState<NetworkConnectivityState>(
    () => networkStatusService.getState(),
  );
  const [syncSummary, setSyncSummary] = useState<SyncSummary>({
    pendingOrders: 0,
    pendingPayments: 0,
    pendingKots: 0,
    failedOps: 0,
    queuedOps: 0,
    unresolvedConflicts: 0,
    lastSyncAt: null,
    isSimulated: false,
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [navQuery, setNavQuery] = useState('');
  const [folded, setFolded] = useState<string[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('pos:sidebar:compact') === 'true',
  );
  const sidebar = useRef<HTMLElement>(null);
  useEffect(() => {
    localStorage.setItem('pos:sidebar:compact', String(sidebarCollapsed));
  }, [sidebarCollapsed]);
  const revealSection = (section: string) => {
    setFolded(previous => previous.includes(section)
      ? previous.filter(value => value !== section)
      : previous);
  };
  useEffect(() => {
    revealSection(activeNav.section);
  }, [tab, activeNav.section]);
  const navDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const drawer = navDialog.current;
    if (!drawer) return;
    const desktop = window.matchMedia('(min-width: 1280px)');
    const close = () => { setNavQuery(''); setMobileNavOpen(false); };
    drawer.showModal();
    desktop.addEventListener('change', close);
    return () => {
      desktop.removeEventListener('change', close);
      drawer.close();
    };
  }, [mobileNavOpen]);
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [deviceId, setDeviceId] = useState<string | undefined>(undefined);
  const [posPill, setPosPill] = useState<{ label: string; totalPaise: number; hasItems: boolean } | null>(null);

  const isOnline = networkState === 'online' || networkState === 'syncing';

  useEffect(() => {
    const closeNavigation = () => {
      setNavQuery('');
      setMobileNavOpen(false);
    };
    window.addEventListener('popstate', closeNavigation);
    return () => window.removeEventListener('popstate', closeNavigation);
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const refreshAccess = () => window.dispatchEvent(new Event('billing-update'));
    const socket = io(backendUrl('/ws/access'), {
      transports: ['websocket'],
      autoConnect: false,
      auth: socketAuth(),
    });
    // BillingGate already checked the session on mount.
    let connectedBefore = false;
    if (getToken()) socket.connect();
    const applyType = async ({ id, outletType }: { id: string; outletType: OutletType }) => {
      if (cancelled || !Object.prototype.hasOwnProperty.call(businessTypes, outletType)) return;
      try {
        await localDb.transaction('rw', localDb.moOutlets, async () => {
          const cached = await localDb.moOutlets.get(id);
          if (!cancelled && cached && cached.tenantId === user.tenantId && cached.outletType !== outletType) {
            await localDb.moOutlets.update(id, { outletType });
          }
        });
      } catch (error) {
        console.warn('Could not update outlet type', error);
      }
    };
    socket.on('outlet.type.changed', applyType);
    socket.on('connect', () => {
      if (desktopApp && networkStatusService.getState() === "server_unavailable") void networkStatusService.refreshStatus();
      if (connectedBefore) {
        void refreshAccess();
        // Recover profile updates missed during a network interruption.
        void apiFetch<{ id: string; outletType: OutletType }[]>('/api/v1/outlets')
          .then(rows => rows.forEach(row => void applyType(row)))
          .catch(() => { /* Keep the last synced outlet while offline. */ });
      }
      connectedBefore = true;
    });
    socket.on('access.changed', refreshAccess);
    socket.on('staff.alert', alert => {
      if(!cancelled && alert.tenantId===user.tenantId && alert.outletId===activeOutletId())
        window.dispatchEvent(new CustomEvent('staff-alert',{detail:alert}));
    });
    let reconnect: number | undefined;
    socket.on('disconnect', reason => {
      if (desktopApp && !cancelled && reason !== 'io client disconnect') void networkStatusService.refreshStatus();
      if (reason !== 'io server disconnect' || cancelled) return;
      connectedBefore = false;
      refreshAccess();
      // Avoid a tight disconnect loop while the server rejects a stale token.
      reconnect = window.setTimeout(() => {
        if (!cancelled && getToken() && !socket.connected) socket.connect();
      }, 15000);
    });
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'rasoios_user' && getToken()) {
        const latest = getSessionUser();
        if (latest) setUser((current) => current?.id === latest.id ? latest : current);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => { cancelled = true; window.clearTimeout(reconnect); socket.disconnect(); window.removeEventListener('storage', onStorage); };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || !user.outletId || !user.tenantId) return;
    const outletId = activeOutletId(user) ?? user.outletId;
    let cancelled = false;
    networkStatusService.start(desktopApp ? 15000 : 60000);
    syncScheduler.start();
    const unsubNet = networkStatusService.subscribe(setNetworkState);
    const liveSync = liveQuery(() => syncEngine.getSummary()).subscribe({
      next: summary => { if (!cancelled) setSyncSummary(summary); },
      error: () => { if (!cancelled) setNetworkState('server_unavailable'); },
    });

    void runStartupRecovery({
      outletId,
      tenantId: user.tenantId,
    })
      .then(() => syncEngine.notifyListeners())
      .then(async () => {
        if (cancelled) return;
        const dev = await ensureDeviceIdentity({
          outletId,
          tenantId: user?.tenantId,
        }).catch(() => null);
        if (!cancelled && dev?.maxRetryAttempts) syncEngine.setRetryPolicy({ maxAttempts: dev.maxRetryAttempts });
        if (!cancelled && syncEngine.getAdapterMode() === 'http' && user.permissions.includes('settle_bill')) {
          const repaired = await recoverSaleJournals(user.tenantId, outletId);
          if (repaired && !cancelled) void syncEngine.syncNow({ waitIfRunning: true });
        }
        const resolvedDevId = dev?.deviceId;
        if (!cancelled && resolvedDevId) setDeviceId(resolvedDevId);
        if (!cancelled && user?.id && shouldAutoStartTour(user.id, resolvedDevId)) {
          setTourOpen(true);
        }
        if (!cancelled) {
          const profile = ['/pos', '/menu'].includes(window.location.pathname) ? 'register' : 'workspace';
          const result = await hydrateOutletFromCloud(outletId, { profile });
          if (!result.ok && result.error === 'Outlet is unavailable' && user.outletId !== outletId) {
            localStorage.setItem('rasoios_active_outlet_id', user.outletId);
            setOutletEpoch((e) => e + 1);
          }
        }
      }).catch((error) => {
        if (!cancelled) console.warn('Offline recovery failed', error);
      });

    return () => {
      cancelled = true;
      unsubNet();
      liveSync.unsubscribe();
      syncScheduler.stop();
      networkStatusService.stop();
    };
  }, [user?.id, user?.outletId, user?.tenantId, outletEpoch]);

  useEffect(() => {
    const onPosPill = (ev: Event) => {
      const detail = (ev as CustomEvent<{ label: string; totalPaise: number; hasItems: boolean }>).detail;
      if (detail) setPosPill(detail);
    };
    window.addEventListener('rasoios:pos-pill', onPosPill);
    return () => window.removeEventListener('rasoios:pos-pill', onPosPill);
  }, []);

  const PageIcon = ROUTE_ICONS[tab];
  const currentOutletId = activeOutletId(user) ?? user.outletId;
  const [business, setBusiness] = useState<{ id: string; type: OutletType }>();
  useEffect(() => {
    const subscription = liveQuery(() => localDb.moOutlets.get(currentOutletId)).subscribe({
      next: outlet => setBusiness({ id: currentOutletId, type: outlet?.outletType ?? 'dine_in' }),
      error: () => setBusiness({ id: currentOutletId, type: 'dine_in' }),
    });
    return () => subscription.unsubscribe();
  }, [currentOutletId]);
  const profile = serviceProfile(business?.id === currentOutletId ? business.type : undefined);
  const view = useMemo(() => businessView(serviceProfile(profile.type)), [profile.type]);
  const panel = new URLSearchParams(routeSearch).get('panel');
  const aiAllowed = canUseFeature('ai',user) && user.permissions.includes('view_reports');
  const aiPage = aiAllowed && tab==='growth' && panel==='ai';
  const activeLabel = aiPage ? 'MyOwnResto AI' : view.label(tab, activeNav.label);
  useEffect(() => { document.title = activeLabel + ' — MyOwnResto'; }, [activeLabel, tab]);
  const initials = user.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const query = navQuery.trim().toLowerCase();
  const allowed = APP_ROUTES.filter(route => canAccessRoute(route.id, user));
  const relevant = allowed.filter(route => (!['tables','bookings'].includes(route.id) || profile.tables) && (route.id !== 'kds' || profile.kitchen));
  const growthAccess=user.planFeatures?.some(key=>['ai','adstudio','aggregators'].includes(key))??true;
  const visibleRoutes = relevant.map(r=>r.id==='growth'&&!growthAccess?{...r,label:'Plan & billing'}:r);
  const unavailable = !visibleRoutes.some(route => route.id === tab);
  const redirect = unavailable && business?.id === currentOutletId ? visibleRoutes[0]?.path : undefined;
  useEffect(() => {
    if (redirect) navigateTo(redirect, true);
  }, [redirect, tab]);
  const links = visibleRoutes.filter((route) =>
    (view.label(route.id, route.label) + ' ' + view.section(route.section) + ' ' + route.label + (route.id === 'home' ? ' Dashboard' : '')).toLowerCase().includes(query));


  const appTabs = APP_TABS.flatMap(([id, label]) => {
    const route = visibleRoutes.find(item => item.id === id);
    return route ? [{ route, label, Icon: ROUTE_ICONS[id] }] : [];
  });
  const moreActive = mobileNavOpen || !appTabs.some(({ route }) => route.id === tab);
  const kitchenOnly = tab === 'kds' && !APP_ROUTES.some(r => r.id !== 'kds' && canAccessRoute(r.id, user));
  const signOut = () => {
    if ((syncSummary.queuedOps || syncSummary.failedOps || syncSummary.unresolvedConflicts) &&
        !window.confirm('Some changes are not synced. Sign out anyway?')) {
      setMobileNavOpen(false);
      setSyncDrawerOpen(true);
      return;
    }
    logoutSession();
    setUser(null);
    navigateTo(LOGIN_PATH, true);
  };

  const activeFolded = folded.includes(activeNav.section);
  useEffect(() => {
    if (query || unavailable) return;
    const root = mobileNavOpen ? navDialog.current : sidebar.current;
    const active = root?.querySelector<HTMLElement>('[aria-current="page"]');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab, mobileNavOpen, sidebarCollapsed, activeFolded, query, unavailable, business]);

  const openPage = (item: AppRouteMeta) => {
    revealSection(item.section);
    setNavQuery('');
    setMobileNavOpen(false);
    navigateTo(item.path);
  };

  const showAI = aiAllowed && visibleRoutes.some(r=>r.id==='growth');
  const matchesAI = showAI && 'myownresto ai assistant સહાયક'.includes(query);
  const openAI = () => {
    setMobileNavOpen(false);
    setNavQuery('');
    navigateTo('/growth?panel=ai');
  };

  const sidebarBody = (compact: boolean) => (
    <>
      <div className="station-brand">
        <SiteLogo workspace compact={compact} />
        <button aria-label="Close navigation" className="ml-auto xl:hidden" onClick={() => { setNavQuery(''); setMobileNavOpen(false); }}>
          <X size={19} />
        </button>
      </div>
      {!compact && (
        <label className="station-find">
          <MagnifyingGlass size={17} />
          <input type="search" aria-label="Find a page" placeholder="Find a page…" value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)} onKeyDown={(e) => {
              if (e.key === 'Escape' && navQuery) {
                e.preventDefault();
                e.stopPropagation();
                setNavQuery('');
              }
              if (e.key === 'Enter' && matchesAI && (query==='ai' || !links.length)) { e.preventDefault(); openAI(); } else if (e.key === 'Enter' && links.length === 1) {
                e.preventDefault();
                openPage(links[0]);
              }
            }} />
        </label>
      )}
      <nav aria-label="Restaurant workspace" className="station-nav">
        {matchesAI && <button type="button" onClick={openAI} title="MyOwnResto AI" aria-label="MyOwnResto AI"
          aria-current={aiPage?'page':undefined} className="resto-ai-launch">
          <Sparkle size={19} weight="fill"/>{!compact && <span>MyOwnResto AI</span>}
        </button>}
        {!matchesAI && !links.length && <p className="station-empty" role="status">No matching pages</p>}
        {NAV_SECTIONS.map((section) => {
          const items = links.filter((item) => item.section === section);
          if (!items.length) return null;
          const shortcuts = section === 'Operations';
          const open = shortcuts || compact || Boolean(query) || !folded.includes(section);
          return (
            <div className="station-group" key={section}>
              {!compact && !shortcuts && (
                <button aria-expanded={open} className="station-section" type="button" disabled={Boolean(query)}
                  onClick={() => setFolded((prev) => open ? [...prev, section] : prev.filter((v) => v !== section))}>
                  {view.section(section)}<CaretDown size={13} />
                </button>
              )}
              {open && <div className={shortcuts && !compact ? 'station-links station-shortcuts' : 'station-links'}>
                {items.map((item) => {
                  const Icon = ROUTE_ICONS[item.id];
                  const label = view.label(item.id, item.label);
                  return (
                    <a key={item.id} href={item.path} data-tour={`nav-${item.id}`}
                      aria-current={!aiPage && tab === item.id ? 'page' : undefined}
                      title={compact ? label : undefined} aria-label={label}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        openPage(item);
                      }}>
                      <Icon aria-hidden weight={tab === item.id ? 'fill' : 'duotone'} />
                      {!compact && <span>{label}</span>}
                    </a>
                  );
                })}
              </div>}
            </div>
          );
        })}
      </nav>
      {tab !== 'orders' && canAccessRoute('orders', user) && (
        <button className="station-running" aria-label="Running orders" title="Running orders"
          onClick={() => { setNavQuery(''); setMobileNavOpen(false); navigateTo('/orders?view=running'); }}>
          <Clock size={18} />
          {!compact && <>Running orders <ArrowUpRight size={16} className="ml-auto" /></>}
        </button>
      )}
      <div className="station-user">
        {!compact && <><span>{initials}</span><div><strong>{user.name}</strong><small>{user.role}</small></div></>}
        <button title="Sign out" aria-label="Sign Out" onClick={signOut}><SignOut size={19} /></button>
      </div>
    </>
  );

  if (business?.id !== currentOutletId || redirect) return <PageLoading />;
  if(unavailable)return <main className="p-6">No pages are available for your role at this outlet. <button onClick={signOut} className="underline">Sign out</button></main>;
  return (
    <BusinessContext.Provider value={view}>
    <MotionConfig reducedMotion="user">
    <div className="workspace" data-screen={tab}>
      <Toaster position="top-right" />
      {!kitchenOnly && <aside ref={sidebar} className={`station-sidebar hidden xl:flex ${sidebarCollapsed ? 'is-compact' : ''}`}>
        {sidebarBody(sidebarCollapsed)}
      </aside>}
      {!kitchenOnly && mobileNavOpen && (
        <dialog ref={navDialog} aria-label="Navigation" className="station-drawer"
          onCancel={() => { setNavQuery(''); setMobileNavOpen(false); }}
          onClick={e => { if (e.target === e.currentTarget) { setNavQuery(''); setMobileNavOpen(false); } }}>
          <AppDirectory routes={visibleRoutes} user={user} icons={ROUTE_ICONS} open={openPage}
            close={() => setMobileNavOpen(false)} logout={signOut}
            sync={() => { setMobileNavOpen(false); setSyncDrawerOpen(true); }} />
        </dialog>
      )}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className={kitchenOnly ? 'station-bar cook-bar' : 'station-bar'}>
          {kitchenOnly ? <div className="cook-brand"><SiteLogo workspace /><b>Kitchen</b></div> : <>
          <button type="button" aria-label="Open navigation" aria-expanded={mobileNavOpen} aria-haspopup="dialog" onClick={() => setMobileNavOpen(true)} className="station-tool xl:hidden">
            <List size={21} />
          </button>
          <button type="button" aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => { setSidebarCollapsed((c) => !c); setNavQuery(''); }}
            className="station-tool hidden xl:inline-flex">
            <SidebarSimple size={20} />
          </button>
          <div className="station-title">
            <PageIcon size={22} weight="duotone" /><span>{view.section(activeNav.section)}</span><h1>{activeLabel}</h1>
          </div>
          </>}
          <div className="station-tools">
            {tab === 'pos' && posPill?.hasItems
              ? <div className="station-sum num">{posPill.label} · {formatRupees(posPill.totalPaise)}</div>
              : <ServiceClock />}
            {showAI && <button className="resto-ai-launch resto-ai-quick" title="MyOwnResto AI" aria-label="Open MyOwnResto AI" type="button" onClick={openAI}>
              <Sparkle size={16} weight="fill"/>AI
            </button>}
            <div data-tour="sync-status">
              <SyncStatusBadge
                networkState={networkState}
                summary={syncSummary}
                onClick={() => setSyncDrawerOpen(true)}
              />
            </div>
            <button type="button" onClick={() => setTourOpen(true)} title="Open interactive feature tour"
              aria-label="Open tour" className="station-tool">
              <Compass size={19} />
            </button>
            <HeaderAlertsBell
              key={[user.id,currentOutletId,user.role,...user.permissions,...user.planFeatures||[]].join()}
              user={user}
              syncSummary={syncSummary}
              onOpenSync={() => setSyncDrawerOpen(true)}
            />
            <div data-tour="outlet-switcher">
              <OutletSwitcher userId={user.id} onOutletChanged={() => setOutletEpoch((e) => e + 1)} />
            </div>
            {kitchenOnly && <div className="cook-account">
              <span title={user.name}>{initials}</span><strong>{user.name}</strong>
              <button aria-label="Sign Out" title="Sign out" onClick={signOut}><SignOut size={20} /></button>
            </div>}
          </div>
        </header>
        <main key={tab + (panel ?? '')} className="station-main">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${tab}-${outletEpoch}`}
              initial={tab === 'pos' ? false : { opacity: 0, y: 4 }}
              animate={tab === 'pos' ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={tab === 'pos' ? { opacity: 1 } : { opacity: 0, y: -3 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className={tab === 'pos' || aiPage ? 'station-pos' : 'station-page'}
            >
              <PageIconContext.Provider value={PageIcon}>
              <Suspense fallback={<PageLoading />}>
                {tab === 'home' && <HomePage user={user} profile={profile} />}
                {tab === 'pos' && <PosBillingPage isOnline={isOnline} businessType={business.type} />}
                {tab === 'orders' && <OrdersPage pickupLabel={profile.pickupLabel} key={routeSearch} params={new URLSearchParams(routeSearch)} />}
                {tab === 'online_orders' && <OnlineOrdersAdminPage />}
                {tab === 'kds' && !redirect && <KdsPage />}
                {tab === 'menu' && <MenuAdminPage />}
                {tab === 'tables' && !redirect && <TablesAdminPage />}
                {tab === 'inventory' && <InventoryPage />}
                {tab === 'crm' && <CrmReportsPage />}
                {tab === 'accounting' && (panel==='cash'?<CashSessions outlet={currentOutletId}/>:panel==='outlet-ledger'?<OutletLedger/>:panel==='reconcile'?<Reconciliation/>:<AccountingPage />)}
                {tab === 'reports' && <ReportsPage />}
                {tab === 'expenses' && <ExpensesPage />}
                {tab === 'multi_outlet' && (panel==='hierarchy'?<Hierarchy/>:<MultiOutletPage />)}
                {tab === 'bookings' && <pages.BookingsPage/>}
                {tab === 'kiosk' && <pages.KioskPage/>}
                {tab === 'cloud_backup' && <pages.CloudPage/>}
                {aiPage && <div className="flex h-full min-h-0 w-full flex-col p-2 sm:p-3 lg:p-4"><RestoAssistant fullHeight key={currentOutletId+user.id} identity={user.id} has={key=>canUseFeature(key,user)} editMenu={canUseFeature('menu',user) && user.permissions.includes('edit_menu')} canCreateOrder={canUseFeature('pos',user) && user.permissions.includes('create_order')}/></div>}
                {tab === 'growth' && !aiPage && <ChannelsGrowthPage key={[user.role,...user.permissions,...user.planFeatures||[]].join()} features={user.planFeatures} />}
                {tab === 'subscription' && <SubscriptionPage />}
                {tab === 'settings' && <SettingsPage />}
                {tab === 'staff' && (panel==='tasks'?<StaffTasks/>:<SettingsPage section="staff" />)}
                {tab === 'roles' && <RolesPermissionsPage user={user} />}
              </Suspense>
              </PageIconContext.Provider>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {!kitchenOnly && (
        <nav className="app-tabs" aria-label="Quick navigation">
          {appTabs.map(({ route, label, Icon }) => (
            <a key={route.id} href={route.path}
              aria-current={route.id === tab && !mobileNavOpen ? 'page' : undefined}
              onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                if (route.id !== tab) openPage(route);
                else event.currentTarget.closest('.workspace')?.querySelector('.station-main')?.scrollTo({ top: 0 });
              }}>
              <Icon size={23} weight={route.id === tab ? 'fill' : 'regular'} />
              {label}
            </a>
          ))}
          <button type="button" aria-haspopup="dialog" aria-expanded={mobileNavOpen}
            data-active={moreActive} onClick={() => setMobileNavOpen(true)}>
            <SquaresFour size={23} weight={moreActive ? 'fill' : 'regular'} />
            More
          </button>
          <button type="button" className="quick-logout" onClick={signOut}>
            <SignOut size={22} />Logout
          </button>
        </nav>
      )}
      <SyncDrawer
        open={syncDrawerOpen}
        onClose={() => setSyncDrawerOpen(false)}
        networkState={networkState}
        summary={syncSummary}
      />

      <AppGuidedTour
        open={tourOpen}
        user={user}
        onClose={(markDone) => {
          setTourOpen(false);
          if (markDone && user?.id) {
            markTourCompleted(user.id, deviceId);
          }
        }}
      />
    </div>
    </MotionConfig>
    </BusinessContext.Provider>
  );
}
