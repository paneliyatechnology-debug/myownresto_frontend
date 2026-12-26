import { CustomerDisplay } from './components/CustomerDisplay';
import { BillingGate } from './BillingGate';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  logoutSession, getSessionUser, getToken, type SessionUser, UNAUTHORIZED_EVENT,
} from './api/client';
import { PageLoading, PageUnavailable } from './components/PageLoading';
import { parsePublicRoute, type PublicRouteMatch } from './modules/onlineOrdering/utils/publicRouteParser';
import {
  APP_ROUTES, canAccessRoute, getDefaultAllowedRoute, LOGIN_PATH, navigateTo, normalizePathname, resolveAppRoute,
} from './routes/appRouter';
import { pages, preloadPage } from './routes/pages';

const Workspace = lazy(() => import('./Workspace').catch(() => ({ default: PageUnavailable })));
const { PublicMenuPage, CustomerOrderTrackingPage, PublicHomePage, SignupPage, LoginPage } = pages;

export default function App() {
  return <Suspense fallback={<PageLoading />}><Router /></Suspense>;
}

function Router() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/',
  );
  const [routeSearch, setRouteSearch] = useState(() =>
    typeof window !== 'undefined' ? window.location.search : '',
  );
  const [publicRoute, setPublicRoute] = useState<PublicRouteMatch>(() =>
    typeof window !== 'undefined'
      ? parsePublicRoute(window.location.pathname, window.location.search)
      : { kind: 'none' },
  );
  const [user, setUser] = useState<SessionUser | null>(() =>
    getToken() ? getSessionUser() : null,
  );
  const pendingReturnToRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      navigateTo(LOGIN_PATH, true);
    };
    const sessionChanged = (event: StorageEvent) => {
      if (!user || (event.key && event.key !== 'rasoios_access_token' && event.key !== 'rasoios_user')) return;
      const current = getSessionUser();
      if (!getToken() || current?.id !== user.id || current?.tenantId !== user.tenantId) location.reload();
    };
    window.addEventListener('storage', sessionChanged);
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => {
      window.removeEventListener('storage', sessionChanged);
      window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, [user?.id,user?.tenantId]);

  useEffect(() => {
    const onPop = () => {
      setPathname(window.location.pathname);
      setRouteSearch(window.location.search);
      setPublicRoute(parsePublicRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const publicHome = !user && ['/', '/signup', '/plans'].includes(normalizePathname(pathname));
  const displayOnly = user?.role === 'qr_display';
  const resolvedRoute = !displayOnly && publicRoute.kind === 'none' && !publicHome ? resolveAppRoute(pathname, user) : null;

  // Start the requested screen alongside the staff workspace on a cold deep link.
  const pageId = resolvedRoute?.kind === 'page' ? resolvedRoute.route.id : undefined;
  useEffect(() => {
    if (pageId) preloadPage(pageId);
  }, [pageId]);

  useEffect(() => {
    if (displayOnly) {
      document.title='Customer QR Display — MyOwnResto';
      if(pathname!=='/display')navigateTo('/display',true);
      return;
    }
    if (publicRoute.kind !== 'none') {
      document.title =
        publicRoute.kind === 'track' ? 'Track Order — MyOwnResto' : 'Order Online — MyOwnResto';
      return;
    }
    if (!resolvedRoute) {
      document.title = normalizePathname(pathname) === '/signup' ? 'Create Account — MyOwnResto' : normalizePathname(pathname) === '/plans' ? 'Plans — MyOwnResto' : 'MyOwnResto — Restaurant POS';
      return;
    }
    if (resolvedRoute.kind === 'login') {
      if (resolvedRoute.returnTo && !pendingReturnToRef.current) {
        pendingReturnToRef.current = resolvedRoute.returnTo;
      }
      document.title = 'Sign In — MyOwnResto';
      if (normalizePathname(pathname) !== LOGIN_PATH) {
        navigateTo(LOGIN_PATH, true);
      }
      return;
    }
    document.title = resolvedRoute.route.title;
    if (resolvedRoute.shouldReplaceUrl) {
      navigateTo(resolvedRoute.route.path, true);
    }
  }, [pathname, publicRoute.kind, resolvedRoute,displayOnly]);

  if(displayOnly)return <CustomerDisplay signedIn/>;
  if (publicRoute.kind === 'menu') {
    return (
      <PublicMenuPage
        outletSlug={publicRoute.outletSlug}
        tableCode={publicRoute.tableCode}
      />
    );
  }
  if (publicRoute.kind === 'qr') {
    return <PublicMenuPage qrToken={publicRoute.qrToken} />;
  }
  if (publicRoute.kind === 'track') {
    return (
      <CustomerOrderTrackingPage
        orderId={publicRoute.orderId}
        initialToken={publicRoute.token}
      />
    );
  }
  if (publicHome && normalizePathname(pathname) !== '/signup') return <PublicHomePage plansOnly={normalizePathname(pathname) === '/plans'} />;
  if (publicHome) return <SignupPage onSignup={(u) => { setUser(u); navigateTo('/growth', true); }} />;

  if (!user || !resolvedRoute || resolvedRoute.kind === 'login') {
    return (
      <LoginPage
        onLogin={(u) => {
          const returnTo = pendingReturnToRef.current;
          pendingReturnToRef.current = null;
          setUser(u);
          if(u.role==='qr_display'){navigateTo('/display',true);return;}
          const nextRoute = resolveAppRoute(returnTo || '/', u);
          const targetPath =
            nextRoute.kind === 'page' ? nextRoute.route.path : getDefaultAllowedRoute(u).path;
          navigateTo(targetPath, true);
        }}
      />
    );
  }

  return (
    <Suspense fallback={<PageLoading />}>
      <BillingGate onUser={setUser} showHistory={resolvedRoute.route.id === 'subscription'} key={user.tenantId+user.id} user={user}>{licensed=>{
        if(!APP_ROUTES.some(route=>canAccessRoute(route.id,licensed)))return <main className="p-6">No features are assigned to your role on this plan. Contact your owner. <button className="underline" onClick={()=>{logoutSession();location.assign('/login')}}>Sign out</button></main>;
        return <Workspace user={licensed} setUser={setUser} activeNav={canAccessRoute(resolvedRoute.route.id,licensed) ? resolvedRoute.route : getDefaultAllowedRoute(licensed)} routeSearch={routeSearch}/>;
      }}</BillingGate>
    </Suspense>
  );
}
