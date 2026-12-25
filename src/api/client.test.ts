import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_BASE_URL, apiAction, apiFetch, backendUrl, clearSession, getToken, setSession, UNAUTHORIZED_EVENT } from './client';

describe('apiFetch auth refresh & unauthorized handling', () => {
  const store = new Map<string, string>();
  const dispatched: string[] = [];

  beforeEach(() => {
    store.clear();
    dispatched.length = 0;
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    if (typeof window === 'undefined') {
      vi.stubGlobal('window', {
        dispatchEvent: (ev: Event) => {
          dispatched.push(ev.type);
          return true;
        },
      });
    } else {
      vi.spyOn(window, 'dispatchEvent').mockImplementation((ev: Event) => {
        dispatched.push(ev.type);
        return true;
      });
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('requests an empty acknowledgement, keeps other headers and propagates write errors', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Invalid category' }), { status: 400 }));
    vi.stubGlobal('fetch', request);
    const path = '/api/v1/menu/categories';
    await expect(apiAction(path, { method: 'POST', headers: { 'X-Outlet-Id': 'branch' }, body: '{}' })).resolves.toBeUndefined();
    const headers = request.mock.calls[0][1].headers;
    expect(headers.get('prefer')).toBe('return=minimal');
    expect(headers.get('x-outlet-id')).toBe('branch');
    await expect(apiAction(path, { method: 'POST', body: '{}' })).rejects.toThrow('Invalid category');
  });

  it('refreshes expired access token once and retries request transparently', async () => {
    setSession(
      'expired-access',
      { id: 'u1', tenantId: 't1', outletId: 'o1', name: 'Jay', role: 'owner', permissions: [] },
      'valid-refresh',
    );

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ accessToken: 'fresh-access', refreshToken: 'fresh-refresh' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 'cat-1' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiFetch<Array<{ id: string }>>('/api/v1/menu/categories');
    expect(res).toEqual([{ id: 'cat-1' }]);
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_BASE_URL}/api/v1/menu/categories`);
    expect(fetchMock.mock.calls[1][0]).toBe(`${API_BASE_URL}/api/v1/auth/refresh`);
    expect(fetchMock.mock.calls[2][0]).toBe(`${API_BASE_URL}/api/v1/menu/categories`);
    expect(getToken()).toBe('fresh-access');
    expect(dispatched).toEqual([]);
  });

  it('uses the configured backend for health and socket paths and rejects external paths', () => {
    expect(backendUrl('/api/v1/health')).toBe(`${API_BASE_URL}/api/v1/health`);
    expect(backendUrl('/ws/kds')).toBe(`${API_BASE_URL}/ws/kds`);
    expect(() => backendUrl('//other.example/path')).toThrow();
  });

  it('clears session and dispatches unauthorized event when refresh fails', async () => {
    setSession('bad-access', {
      id: 'u1',
      tenantId: 't1',
      outletId: 'o1',
      name: 'Jay',
      role: 'owner',
      permissions: [],
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Unauthorized', { status: 401 })),
    );

    await expect(apiFetch('/api/v1/menu/categories')).rejects.toThrow(
      'Session expired. Please sign in again.',
    );
    expect(getToken()).toBeNull();
    expect(dispatched).toContain(UNAUTHORIZED_EVENT);
    clearSession();
  });

  it('shares only concurrent identical GETs and keeps results independent', async () => {
    const fetchMock = vi.fn(async () => Response.json([{ id: 1 }]));
    vi.stubGlobal('fetch', fetchMock);
    const read = () => apiFetch<{ id: number }[]>('/api/v1/tables');
    const [a, b] = await Promise.all([read(), read()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    a[0].id = 2;
    expect(b[0].id).toBe(1);
    await read();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps scopes, request options and mutations separate', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const url = '/api/v1/menu/items';
    const reads = [
      apiFetch(url), apiFetch(url + '?outletId=2'),
      apiFetch(url, { headers: { 'Accept-Language': 'gu' } }),
      apiFetch(url, { signal: new AbortController().signal }),
    ];
    setSession('b', { id: 'b', tenantId: 't', outletId: 'o', name: 'B', role: 'owner', permissions: [] });
    const write = () => apiFetch(url, { method: 'POST', body: '{}' });
    await Promise.all([...reads, apiFetch(url), write(), write(), apiFetch(url)]);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it('combines concurrent equivalent filters without changing the sent URL or grouping different arrays', async () => {
    const send = vi.fn(async () => Response.json([]));
    vi.stubGlobal('fetch', send);
    const path = '/api/v1/orders?';
    await Promise.all(['view=history&limit=20', 'limit=20&view=history', 'id=1&id=2', 'id=2&id=1']
      .map(query => apiFetch(path + query)));
    expect(send).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenCalledWith(expect.stringContaining('view=history&limit=20'), expect.anything());
  });

  it('drops failed reads and accepts empty delete responses', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const read = () => apiFetch('/api/v1/orders');
    const failed = await Promise.allSettled([read(), read()]);
    expect(failed.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    await expect(read()).resolves.toEqual([]);
    await expect(apiFetch('/api/v1/orders/id', { method: 'DELETE' })).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  const account = {id:'u1',tenantId:'t1',outletId:'o1',name:'QA',role:'owner',permissions:[]};
  const stale = 'test.' + btoa(JSON.stringify({exp:1,iat:0})) + '.test';

  it('renews before sending simultaneous reads and a write, sends the write only once',async()=>{
    setSession(stale,account,'first');
    const request=vi.fn(async (url:string,options:RequestInit)=>{
      if(url.endsWith('/refresh')) return Response.json({accessToken:'new',refreshToken:'second'});
      expect(new Headers(options.headers).get('Authorization')).toBe('Bearer new');
      return Response.json({});
    });
    vi.stubGlobal('fetch',request);
    await Promise.all([apiFetch('/api/v1/orders'),apiFetch('/api/v1/tables'),apiAction('/api/v1/payments',{method:'POST'})]);
    expect(request.mock.calls.map(([url])=>url.split('/').pop())).toEqual(['refresh','orders','tables','payments']);
  });

  it('keeps credentials on a temporary refresh outage and does not send payment',async()=>{
    setSession(stale,account,'first');
    const request=vi.fn(async()=>new Response(null,{status:503}));
    vi.stubGlobal('fetch',request);
    await expect(apiAction('/api/v1/payments',{method:'POST'})).rejects.toThrow('refresh unavailable');
    expect(request).toHaveBeenCalledTimes(1);
    expect(getToken()).toBe(stale);
    expect(dispatched).toEqual([]);
  });

  it('never applies an old refresh to a different login',async()=>{
    setSession(stale,account,'first');
    vi.stubGlobal('fetch',vi.fn(async()=>{
      setSession('different',{...account,id:'another'},'different-refresh');
      return Response.json({accessToken:'old-user',refreshToken:'rotated'});
    }));
    await expect(apiFetch('/api/v1/orders')).rejects.toThrow('Sign-in changed');
    expect(getToken()).toBe('different');
  });

  it('keeps public requests anonymous and sends a single licence event',async()=>{
    setSession('valid',account,'first');
    const request=vi.fn().mockResolvedValueOnce(new Response(null,{status:401})).mockResolvedValueOnce(new Response(null,{status:402}));
    vi.stubGlobal('fetch',request);
    await expect(apiFetch('/api/v1/public/menu/test')).rejects.toThrow();
    expect(request.mock.calls[0][1].headers.has('Authorization')).toBe(false);
    await expect(apiFetch('/api/v1/orders')).rejects.toThrow();
    expect(dispatched).toEqual(['billing-update']);
    expect(getToken()).toBe('valid');
  });
});
