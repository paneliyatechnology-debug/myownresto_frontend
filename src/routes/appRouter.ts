import type { SessionUser } from '../api/client';

export type AppRouteId =
  | 'home'
  | 'pos'
  | 'orders'
  | 'online_orders'
  | 'kds'
  | 'menu'
  | 'tables'
  | 'inventory'
  | 'crm'
  | 'accounting'
  | 'reports'
  | 'expenses'
  | 'multi_outlet'
  | 'bookings' | 'cloud_backup' | 'kiosk'
  | 'growth'
  | 'subscription'
  | 'settings'
  | 'staff'
  | 'roles';

export type NavSection =
  | 'Operations'
  | 'Restaurant Setup'
  | 'Business'
  | 'Growth'
  | 'Administration';

export interface AppRouteMeta {
  id: AppRouteId;
  path: string;
  label: string;
  section: NavSection;
  title: string;
}

export const APP_ROUTES: AppRouteMeta[] = [
  { id: 'home', path: '/home', label: 'Home', section: 'Operations', title: 'Home — MyOwnResto' },
  { id: 'pos', path: '/pos', label: 'Billing POS', section: 'Operations', title: 'Billing POS — MyOwnResto' },
  { id: 'orders', path: '/orders', label: 'Orders & EOD', section: 'Operations', title: 'Orders & EOD — MyOwnResto' },
  { id: 'kds', path: '/kds', label: 'Kitchen Display', section: 'Operations', title: 'Kitchen Display — MyOwnResto' },
  { id: 'online_orders', path: '/online-orders', label: 'Online & QR', section: 'Operations', title: 'Online & QR — MyOwnResto' },
  { id: 'menu', path: '/menu', label: 'Menu & Items', section: 'Restaurant Setup', title: 'Menu & Items — MyOwnResto' },
  { id: 'tables', path: '/tables', label: 'Tables & Floor', section: 'Restaurant Setup', title: 'Tables & Floor — MyOwnResto' },
  { id: 'inventory', path: '/inventory', label: 'Inventory & Shifts', section: 'Restaurant Setup', title: 'Inventory & Shifts — MyOwnResto' },
  { id: 'crm', path: '/crm', label: 'CRM & Loyalty', section: 'Restaurant Setup', title: 'CRM & Loyalty — MyOwnResto' },
  { id: 'accounting', path: '/accounting', label: 'Accounting & GST', section: 'Business', title: 'Accounting & GST — MyOwnResto' },
  { id: 'reports', path: '/reports', label: 'Business Reports', section: 'Business', title: 'Business Reports — MyOwnResto' },
  { id: 'expenses', path: '/expenses', label: 'Expenses & Cash', section: 'Business', title: 'Expenses & Cash — MyOwnResto' },
  { id: 'multi_outlet', path: '/multi-outlet', label: 'Multi-Outlet HQ', section: 'Business', title: 'Multi-Outlet HQ — MyOwnResto' },
  { id:'bookings', path:'/bookings', label:'Waitlist & bookings',section:'Operations',title:'Waitlist & bookings — MyOwnResto' },
  { id: 'growth', path: '/growth', label: 'Channels & Growth', section: 'Growth', title: 'Channels & Growth — MyOwnResto' },
  { id: 'subscription', path: '/subscription', label: 'History & invoices', section: 'Growth', title: 'Subscription history — MyOwnResto' },
  { id:'kiosk',path:'/kiosk',label:'Kiosk configuration',section:'Administration',title:'Kiosk — MyOwnResto' },
  { id:'cloud_backup',path:'/cloud-sync',label:'Extended cloud sync',section:'Administration',title:'Cloud sync — MyOwnResto' },
  { id: 'settings', path: '/settings', label: 'Outlets & Settings', section: 'Administration', title: 'Outlets & Settings — MyOwnResto' },
  { id: 'staff', path: '/staff', label: 'Staff Management', section: 'Administration', title: 'Staff Management — MyOwnResto' },
  { id: 'roles', path: '/roles', label: 'Roles & Permissions', section: 'Administration', title: 'Roles & Permissions — MyOwnResto' },
];

export const NAV_SECTIONS: readonly NavSection[] = [
  'Operations',
  'Restaurant Setup',
  'Business',
  'Growth',
  'Administration',
] as const;

export const LOGIN_PATH = '/login';

export function normalizePathname(pathname: string): string {
  const trimmed = (pathname || '/').trim().replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed.toLowerCase();
}

export function findRouteByPath(pathname: string): AppRouteMeta | undefined {
  const normalized = normalizePathname(pathname);
  return APP_ROUTES.find((r) => r.path === normalized);
}

// Each entry lists alternative task permissions. A menu restriction never grants a task.
export const featurePermissions:Record<string,string[]>={
  home:['view_reports','create_order','settle_bill'],
  pos:['create_order','settle_bill'], orders:['settle_bill','view_reports'],
  online_orders:['create_order','settle_bill'], kds:['update_kds'],
  menu:['edit_menu'], tables:['manage_outlets','edit_menu'], inventory:['manage_stock'],
  bookings:['manage_bookings'], kiosk:['manage_devices'], cloud_backup:['manage_devices'],
  aggregators:['create_order'], adstudio:['view_reports'], ai:['view_reports'],
  loyalty:['view_reports'], accounting:['view_reports'], reports:['view_reports'],
  expenses:['view_reports'], multi_outlet:['manage_outlets'],
  settings:['manage_staff','manage_outlets','manage_devices','view_audit_logs'],
  roles:['manage_staff'], staff:['manage_staff'],
};

export function canUseFeature(key:string,user:SessionUser|null){
  if(!user || (user.planFeatures && !user.planFeatures.includes(key)))return false;
  return user.role.toLowerCase()==='owner' || !!featurePermissions[key]?.some(p=>user.permissions?.includes(p));
}

export function canAccessRoute(routeId: AppRouteId, user: SessionUser | null): boolean {
  if (!user) return false;
  const owner = user.role.toLowerCase()==='owner';
  if(routeId==='subscription')return owner;
  // Owners must retain the plan management screen even on an empty plan.
  if(routeId==='growth')return owner || ['ai','adstudio','aggregators'].some(key=>canUseFeature(key,user));
  return canUseFeature(routeId==='crm'?'loyalty':routeId,user);
}

export function getDefaultAllowedRoute(user: SessionUser | null): AppRouteMeta {
  const posRoute = APP_ROUTES.find((r) => r.id === 'pos' && canAccessRoute('pos', user));
  if (posRoute) return posRoute;
  const allowed = APP_ROUTES.find((r) => r.id !== 'home' && canAccessRoute(r.id, user));
  return allowed || APP_ROUTES[0];
}

export type ResolvedAppRoute =
  | { kind: 'login'; returnTo: string | null }
  | { kind: 'page'; route: AppRouteMeta; shouldReplaceUrl: boolean };

export function resolveAppRoute(
  pathname: string,
  user: SessionUser | null,
): ResolvedAppRoute {
  const normalized = normalizePathname(pathname);

  if (!user) {
    const matched = findRouteByPath(normalized);
    return {
      kind: 'login',
      returnTo: matched ? matched.path : null,
    };
  }

  const rawPathname = pathname || '/';
  const matched = findRouteByPath(normalized);
  if (matched && canAccessRoute(matched.id, user)) {
    return {
      kind: 'page',
      route: matched,
      shouldReplaceUrl: rawPathname !== matched.path,
    };
  }

  const fallback = getDefaultAllowedRoute(user);
  return {
    kind: 'page',
    route: fallback,
    shouldReplaceUrl: rawPathname !== fallback.path,
  };
}

export function navigateTo(path: string, replace: boolean = false): void {
  if (typeof window === 'undefined') return;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === path) return;
  if (replace) {
    window.history.replaceState({}, '', path);
  } else {
    window.history.pushState({}, '', path);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}
