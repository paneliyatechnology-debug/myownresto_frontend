import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../api/client';
import { parsePublicRoute } from '../modules/onlineOrdering/utils/publicRouteParser';
import { APP_ROUTES, canAccessRoute, getDefaultAllowedRoute, resolveAppRoute } from './appRouter';

const ownerUser: SessionUser = {
  id: 'u1',
  tenantId: 't1',
  outletId: 'o1',
  name: 'Jay',
  role: 'owner',
  permissions: [],
};

const kitchenUser: SessionUser = {
  id: 'u2',
  tenantId: 't1',
  outletId: 'o1',
  name: 'Chef',
  role: 'kitchen',
  permissions: ['update_kds'],
};

describe('appRouter', () => {
  it('lands kitchen staff on KDS and keeps waiter, cashier and kitchen controls separate', () => {
    expect(getDefaultAllowedRoute(kitchenUser).id).toBe('kds');
    expect(APP_ROUTES.filter(r => canAccessRoute(r.id, kitchenUser)).map(r => r.id)).toEqual(['kds']);
    for (const role of ['waiter','cashier']) {
      const user = { ...kitchenUser, role, permissions: role === 'cashier' ? ['create_order','settle_bill'] : ['create_order'] };
      expect(getDefaultAllowedRoute(user).id).toBe('pos');
      expect(canAccessRoute('orders',user)).toBe(role === 'cashier');
      expect(canAccessRoute('kds',user)).toBe(false);
    }
  });
  it('defines unique page-wise paths without colliding with public customer routes', () => {
    const paths = APP_ROUTES.map((r) => r.path);
    expect(new Set(paths).size).toBe(APP_ROUTES.length);
    for (const route of APP_ROUTES) {
      expect(parsePublicRoute(route.path, '')).toEqual({ kind: 'none' });
    }
  });

  it('redirects unauthenticated users to login while preserving valid returnTo path', () => {
    expect(resolveAppRoute('/accounting', null)).toEqual({
      kind: 'login',
      returnTo: '/accounting',
    });
    expect(resolveAppRoute('/unknown-page', null)).toEqual({
      kind: 'login',
      returnTo: null,
    });
  });

  it('resolves valid routes directly and normalizes root/unknown paths for authenticated users', () => {
    const accounting = resolveAppRoute('/accounting/', ownerUser);
    expect(accounting.kind).toBe('page');
    if (accounting.kind === 'page') {
      expect(accounting.route.id).toBe('accounting');
      expect(accounting.shouldReplaceUrl).toBe(true);
    }

    const exact = resolveAppRoute('/orders', ownerUser);
    expect(exact).toMatchObject({
      kind: 'page',
      shouldReplaceUrl: false,
    });

    const root = resolveAppRoute('/', ownerUser);
    expect(root.kind).toBe('page');
    if (root.kind === 'page') {
      expect(root.route.path).toBe('/pos');
      expect(root.shouldReplaceUrl).toBe(true);
    }
  });

  it('enforces RBAC and redirects unauthorized users to their first allowed route', () => {
    const res = resolveAppRoute('/accounting', kitchenUser);
    expect(res.kind).toBe('page');
    if (res.kind === 'page') {
      expect(res.route.id).toBe('kds');
      expect(res.route.path).toBe('/kds');
      expect(res.shouldReplaceUrl).toBe(true);
    }
  });
});

describe('plan and role intersection',()=>{
  it('keeps owner billing available and rejects direct links to disabled modules',()=>{
    const user={...ownerUser,planFeatures:['inventory']};
    expect(canAccessRoute('growth',user)).toBe(true);
    expect(resolveAppRoute('/reports',user)).toMatchObject({route:{id:'inventory'},shouldReplaceUrl:true});
  });
  it('cannot turn a kitchen account into a cashier',()=>{
    expect(canAccessRoute('pos',{...kitchenUser,planFeatures:['pos']})).toBe(false);
    expect(canAccessRoute('kds',{...kitchenUser,planFeatures:[]})).toBe(false);
  });
});

it('keeps subscription history available to owners only across plans', () => {
  expect(resolveAppRoute('/subscription', {...ownerUser,planFeatures:[]})).toMatchObject({
    kind:'page',route:{id:'subscription'},shouldReplaceUrl:false,
  });
  expect(canAccessRoute('subscription',{...kitchenUser,permissions:['view_reports']})).toBe(false);
  expect(resolveAppRoute('/subscription',null)).toEqual({kind:'login',returnTo:'/subscription'});
});

describe('Superadmin features intersect staff permissions',()=>{
  const matrix=[
    ['home','home','view_reports'],['pos','pos','create_order'],['orders','orders','settle_bill'],
    ['kds','kds','update_kds'],['online_orders','online_orders','create_order'],['menu','menu','edit_menu'],
    ['tables','tables','manage_outlets'],['inventory','inventory','manage_stock'],['loyalty','crm','view_reports'],
    ['accounting','accounting','view_reports'],['reports','reports','view_reports'],['expenses','expenses','view_reports'],
    ['multi_outlet','multi_outlet','manage_outlets'],['aggregators','growth','create_order'],['adstudio','growth','view_reports'],
    ['bookings','bookings','manage_bookings'],['ai','growth','view_reports'],['settings','settings','manage_devices'],
    ['staff','staff','manage_staff'],['roles','roles','manage_staff'],['kiosk','kiosk','manage_devices'],
    ['cloud_backup','cloud_backup','manage_devices']
  ] as const;
  for(const [feature,id,permission] of matrix)it(feature,()=>{
    const user={...kitchenUser,planFeatures:[feature],permissions:[permission]};
    const route=APP_ROUTES.find(r=>r.id===id)!;
    expect(resolveAppRoute(route.path,user)).toMatchObject({kind:'page',route:{id},shouldReplaceUrl:false});
    expect(canAccessRoute(id,{...user,permissions:[]})).toBe(false);
    expect(canAccessRoute(id,{...user,planFeatures:[]})).toBe(false);
  });
});

it('requires financial permission even for direct dashboard and report URLs', () => {
  for (const user of [kitchenUser, {...kitchenUser, role:'waiter', permissions:['create_order']},
      {...kitchenUser, role:'cashier', permissions:['create_order','settle_bill']}]) {
    for(const id of ['home','reports','accounting','expenses'] as const){
      const route=APP_ROUTES.find(r=>r.id===id)!;
      expect(canAccessRoute(id,user)).toBe(false);
      expect(resolveAppRoute(route.path,user)).toMatchObject({route:{id:user.role==='kitchen'?'kds':'pos'}});
    }
  }
});
