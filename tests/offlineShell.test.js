import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const source = readFileSync(new URL('../build/sw.js', import.meta.url), 'utf8');
const manifest = {
  version: 'test',
  shell: ['/assets/main.js'],
  register: ['/assets/PosBillingPage-1.js', '/assets/OrdersPage-1.js'],
  staff: ['/assets/InventoryPage-1.js'],
  onDemand: ['/assets/PublicMenuPage-1.js'],
};

function setup() {
  const origin = 'https://example.test';
  const files = new Map();
  const handlers = {};
  const fetch = vi.fn(async path => new Response(path));
  const cache = {
    match: path => files.get(path),
    put: (path, response) => files.set(path, response),
    add: req => files.set(req.path, new Response('app shell')),
  };
  const caches = {
    open: () => cache,
    match: cache.match,
    keys: () => ['unrelated', 'rasoios-shell-old', 'rasoios-shell-test'],
    delete: vi.fn(),
  };
  cache.keys = () => [];
  const self = {
    registration: { showNotification: vi.fn() }, location: { origin }, clients: { claim: vi.fn() },
    addEventListener: (name, run) => { handlers[name] = run; },
  };
  class Request {
    constructor(path) { this.path = path; }
  }
  const context = { manifest, self, fetch, caches, URL, Request, Response,
    importScripts(path) {
      expect(path).toBe('/staff-push.js');
      runInNewContext(readFileSync(new URL('../public/staff-push.js', import.meta.url), 'utf8'), context);
    },
  };
  runInNewContext(source, context);
  function send(type, data) {
    let pending;
    handlers[type]({ data, waitUntil: work => { pending = work; } });
    return pending;
  }
  function request(path, options) {
    let response;
    handlers.fetch({
      request: { method: 'GET', url: new URL(path, origin).href, ...options },
      respondWith: work => { response = work; },
    });
    return response;
  }
  return { send, request, files, fetch, caches, show: self.registration.showNotification };
}

it('keeps guest installs small and warms the register separately from management screens', async () => {
  const { send, files, fetch, request } = setup();
  await send('install');
  expect([...files.keys()]).toEqual([...manifest.shell, '/index.html']);
  await send('message', { type: 'cache-workspace', registerOnly: true });
  expect(files.has(manifest.register[0])).toBe(true);
  expect(files.has(manifest.staff[0])).toBe(false);
  await send('message', { type: 'cache-workspace' });
  expect(files.has(manifest.staff[0])).toBe(true);
  expect(files.has(manifest.onDemand[0])).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(4);
  fetch.mockRejectedValue(new Error('offline'));
  expect(await (await request('/pos', { mode: 'navigate' })).text()).toBe('app shell');
  expect(await (await request(manifest.register[0])).text()).toBe(manifest.register[0]);
});

it('excludes transactions, server data and foreign origins and preserves other caches', async () => {
  const { send, request, caches } = setup();
  await send('activate');
  expect(caches.delete.mock.calls).toEqual([['rasoios-shell-old']]);
  for (const url of ['/api/v1/payments', '/ws/orders', 'https://other.test/assets/main.js', '/assets/main.js?token=test']) {
    expect(request(url)).toBeUndefined();
  }
  expect(request('/assets/main.js', { method: 'POST' })).toBeUndefined();
});

it('deduplicates simultaneous requests for one lazy module', async () => {
  const { request, fetch } = setup();
  const path = manifest.onDemand[0];
  const [a, b] = await Promise.all([request(path), request(path)]);
  expect(await a.text()).toBe(path);
  expect(await b.text()).toBe(path);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('shows a single tagged device notification for a kitchen ticket and ignores unrelated pushes', async () => {
  const {send, show} = setup();
  await send('push', {json:()=>({kind:'other',id:'1'})});
  await send('push', {json:()=>({kind:'kot',id:'2',title:'New KOT',body:'T1'})});
  expect(show).toHaveBeenCalledTimes(1);
  expect(show).toHaveBeenCalledWith('New KOT',expect.objectContaining({tag:'kot:2', body:'T1'}));
});
