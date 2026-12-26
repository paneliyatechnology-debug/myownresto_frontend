import { androidApp, android } from '../services/android';
const TOKEN_KEY = 'rasoios_access_token';
const REFRESH_TOKEN_KEY = 'rasoios_refresh_token';
const USER_KEY = 'rasoios_user';

// Set VITE_API_URL to the backend origin for each deployment.
const configuredApi = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
// A LAN browser's localhost is the phone itself. Use Vite's same-origin proxy.
export const API_BASE_URL = import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1):3005$/i.test(configuredApi)
  ? ''
  : configuredApi;

let lastApiSuccess = 0;
export function recentlyReachedApi() {
  const age = Date.now() - lastApiSuccess;
  return lastApiSuccess > 0 && age >= 0 && age < 10000;
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('offline', () => { lastApiSuccess = 0; });
}

export function backendUrl(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new Error('Backend paths must start with a single /');
  }
  return `${API_BASE_URL}${path}`;
}

export interface SessionUser {
  planFeatures?:string[];
  id: string;
  tenantId: string;
  outletId: string;
  name: string;
  role: string;
  permissions: string[];
}

export function getToken(): string | null {
  return typeof localStorage === 'undefined' ? null : localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return typeof localStorage === 'undefined' ? null : localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function getSessionUser(): SessionUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

export function activeOutletId(user = getSessionUser()): string | undefined {
  if (!user) return undefined;
  const selected = localStorage.getItem('rasoios_active_outlet_id');
  return selected && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(selected) &&
    user.permissions.includes('manage_outlets') ? selected : user.outletId;
}

export function setSession(token: string, user: SessionUser, refreshToken?: string) {
  const previous = getSessionUser();
  if (previous?.id !== user.id || previous?.tenantId !== user.tenantId || previous?.outletId !== user.outletId ||
      !user.permissions.includes('manage_outlets')) {
    localStorage.setItem('rasoios_active_outlet_id', user.outletId);
    if (!refreshToken && previous?.id !== user.id) localStorage.removeItem(REFRESH_TOKEN_KEY);
  }
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  if (refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
}

export function clearSession() {
  if (androidApp) void android('bind','').catch(()=>{});
  pendingReads.clear();
  if (localStorage.getItem('rasoios:push-scope') && typeof navigator !== 'undefined' && navigator.serviceWorker) {
    // Also stop delivery on shared devices when signing out offline.
    void navigator.serviceWorker.getRegistration('/')
      .then(reg => reg?.pushManager?.getSubscription())
      .then(sub => {
        if (!localStorage.getItem('rasoios:push-scope')) return sub?.unsubscribe();
      }).catch(() => { /* Online logout also revokes the server session. */ });
  }
  localStorage.removeItem('rasoios:push-scope');
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem('rasoios_active_outlet_id');
}

export const UNAUTHORIZED_EVENT = 'rasoios:unauthorized';

let onUnauthorized: (() => void) | null = null;
export function setOnUnauthorized(cb: () => void) {
  onUnauthorized = cb;
}

function notifyUnauthorized() {
  onUnauthorized?.();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  }
}

// Build a stable key without rewriting the actual URL or reordering repeated values.
function readKey(url: string, headers: Headers) {
  const split = url.indexOf('?');
  if (split >= 0) {
    const params = new URLSearchParams(url.slice(split + 1));
    params.sort();
    url = url.slice(0, split) + '?' + params.toString();
  }
  return JSON.stringify([url, Array.from(headers.entries())]);
}

// Only share work while a read is running. Completed responses are never cached.
const pendingReads = new Map<string, Promise<unknown>>();
const refreshes = new Map<string, Promise<string | null>>();

function expiresSoon(token: string) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const {exp, iat} = JSON.parse(atob(payload));
    // Scheduling hint only. The server verifies each access token.
    return Number.isFinite(exp) && exp - Date.now()/1000 <= Math.min(30, (exp - (iat ?? 0))/5);
  } catch { return false; }
}

function sameSession(user: SessionUser | null) {
  const current = getSessionUser();
  return user?.id === current?.id && user?.tenantId === current?.tenantId &&
    user?.outletId === current?.outletId;
}

function expireSession(token: string) {
  if (getToken() === token) {
    clearSession();
    notifyUnauthorized();
  }
  throw new Error('Session expired. Please sign in again.');
}

async function tryRefreshAccessToken(original: string): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  const active = refreshes.get(refreshToken);
  if (active) return active;
  const user = getSessionUser();
  const rotate = async () => {
    if (!sameSession(user)) return null;
    if (getToken() !== original || getRefreshToken() !== refreshToken) return getToken();
    const response = await fetch(backendUrl('/api/v1/auth/refresh'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    const data = response.ok ? await response.json() : null;
    if (!sameSession(user)) return null;
    if (getToken() !== original || getRefreshToken() !== refreshToken) return getToken();
    if (response.status === 401 || response.status === 403) return null;
    // A temporary outage must not discard the session or replay a write.
    if (!data?.accessToken || !data.refreshToken || !(data.user || user)) {
      throw new Error('Session refresh unavailable. Please retry.');
    }
    setSession(data.accessToken, data.user || user, data.refreshToken);
    return data.accessToken as string;
  };
  async function coordinatedRefresh() {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return navigator.locks.request('rasoios:rotate', async () => {
        // A different renderer can receive the lock before its storage event arrives.
        // Yield a task on both sides of the rotation so queued tabs see the new pair.
        await new Promise(resolve => setTimeout(resolve, 25));
        const next = await rotate();
        if (next && next !== original) await new Promise(resolve => setTimeout(resolve, 25));
        return next;
      });
    }
    if (typeof window === 'undefined' || !window.addEventListener) return rotate();
    // HTTP LAN origins may lack Web Locks. Share a short, non-secret lease.
    const key = 'rasoios_refresh_lease';
    const owner = Date.now() + ':' + Math.random();
    const until = Date.now() + 15000;
    while (Date.now() < until) {
      if (!sameSession(user)) return null;
      if (getToken() !== original) return getToken();
      const lease = localStorage.getItem(key);
      if (!lease || Number(lease.split(':')[0]) + 15000 <= Date.now()) {
        localStorage.setItem(key, owner);
        await new Promise(resolve => setTimeout(resolve, 60));
        if (localStorage.getItem(key) !== owner) continue;
        try { return await rotate(); }
        finally { if (localStorage.getItem(key) === owner) localStorage.removeItem(key); }
      }
      await new Promise(resolve => setTimeout(resolve, 125));
    }
    throw new Error('Session refresh still in progress. Please retry.');
  }
  const pending = coordinatedRefresh();
  refreshes.set(refreshToken, pending);
  try { return await pending; }
  finally { refreshes.delete(refreshToken); }
}

// Socket reconnects can precede the first API read after the browser wakes.
export function socketAuth(outletId?: string) {
  return async (send: (credentials: {token:string | null; outletId?:string}) => void) => {
    const original = getToken();
    const user = getSessionUser();
    let token = original;
    if (original && expiresSoon(original) && getRefreshToken()) {
      try {
        token = await tryRefreshAccessToken(original);
        if (!token && getToken() === original) expireSession(original);
      } catch { token = null; }
    }
    send({token: sameSession(user) && token === getToken() ? token : null, outletId});
  };
}

export function logoutSession() {
  const token = getToken(), refreshToken = getRefreshToken();
  clearSession();
  if (token && refreshToken) {
    void fetch(backendUrl('/api/v1/auth/logout'), {
      method:'POST', keepalive:true, body:JSON.stringify({refreshToken}),
      headers:{Authorization:'Bearer '+token, 'Content-Type':'application/json', Prefer:'return=minimal'},
    }).catch(() => { /* Local sign-out must work offline. */ });
  }
}

/** Request an acknowledgement when the caller deliberately ignores the returned entity. */
export async function apiAction(
  path: string,
  options: RequestInit & { method: 'POST' | 'PATCH' | 'PUT' | 'DELETE' },
): Promise<void> {
  const headers = new Headers(options.headers);
  headers.set('Prefer', 'return=minimal');
  await apiFetch<void>(path, { ...options, headers });
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const anonymous = /^\/api\/v1\/(?:public\/|saas\/plans(?:\?|$)|auth\/(?:signup|phone-pin-login|pin-login|otp\/(?:request|verify)|refresh)(?:\?|$))/.test(path);
  const token = anonymous ? null : getToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    const user = getSessionUser();
    const outlet = activeOutletId(user);
    if (outlet && outlet !== user?.outletId && !headers.has('X-Outlet-Id') && path !== '/api/v1/saas/access' && !path.startsWith('/api/v1/auth/')) {
      headers.set('X-Outlet-Id', outlet);
    }
  }
  if (options.body != null && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const url = backendUrl(path);
  const method = (options.method ?? 'GET').toUpperCase();
  const request = () => requestJson<T>(path, url, options, headers, token);
  if (method !== 'GET' && method !== 'HEAD') {
    // A read either side of a write may represent a different database state.
    pendingReads.clear();
    try {
      return await request();
    } finally {
      pendingReads.clear();
    }
  }

  // Aborts, reloads and custom fetch policies must stay independent.
  if (method !== 'GET' || Object.keys(options).some((key) => key !== 'headers' && key !== 'method')) {
    return request();
  }
  const key = readKey(url, headers);
  const active = pendingReads.get(key);
  if (active) return structuredClone(await active) as T;

  const pending = request();
  pendingReads.set(key, pending);
  try {
    return await pending;
  } finally {
    if (pendingReads.get(key) === pending) pendingReads.delete(key);
  }
}

async function requestJson<T>(
  path: string, url: string, options: RequestInit, headers: Headers, token: string | null,
): Promise<T> {
  const initialUser = getSessionUser();
  const outlet = activeOutletId(initialUser);
  const renew = async () => {
    if (!token) return;
    const current = getToken();
    const next = current !== token ? current : await tryRefreshAccessToken(token);
    if (!sameSession(initialUser) || outlet !== activeOutletId() || (next && getToken() !== next)) {
      throw new Error('Sign-in changed while the request was running.');
    }
    if (!next) return expireSession(token);
    token = next;
    headers.set('Authorization', 'Bearer ' + next);
  };
  const proactive = !!token && !!getRefreshToken() && expiresSoon(token);
  if (proactive) await renew();
  let res = await fetch(url, { ...options, headers }).catch(error => { lastApiSuccess = 0; throw error; });
  if (res.status === 401 && token && !proactive) {
    await renew();
    res = await fetch(url, { ...options, headers });
  }
  if (res.status === 401 && token) expireSession(token);
  if (res.status === 402 && token && !path.startsWith('/api/v1/saas/access')) {
    window.dispatchEvent(new Event('billing-update'));
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    const msg = Array.isArray(err.message) ? err.message.join(', ') : err.message;
    throw new Error(msg || `Request failed (${res.status})`);
  }
  lastApiSuccess = Date.now();
  if (res.status === 204 || res.status === 205 || options.method?.toUpperCase() === 'HEAD') return undefined as T;
  return res.json() as Promise<T>;
}

export const formatRupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`;
