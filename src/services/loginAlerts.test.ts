import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {requestLoginAlerts,restoreLoginAlerts} from './loginAlerts';
import {checkDevice,toggleDevice} from './staffAlerts';
const user={tenantId:'hotel',outletId:'branch',id:'staff',role:'waiter',permissions:['create_order'],name:'QA'};
const scope='hotel:branch:staff';
vi.mock('../api/client',()=>({getSessionUser:()=>user,activeOutletId:()=> 'branch'}));
vi.mock('../routes/appRouter',()=>({canAccessRoute:()=>true}));
vi.mock('./staffAlerts',()=>({pushInstructions:()=>'',checkDevice:vi.fn(),toggleDevice:vi.fn()}));
beforeEach(()=>{
  vi.stubGlobal('localStorage',{getItem:vi.fn()});
  vi.stubGlobal('navigator',{userActivation:{isActive:true}});
  vi.stubGlobal('Notification',{permission:'default',requestPermission:vi.fn().mockResolvedValue('granted')});
  vi.mocked(checkDevice).mockResolvedValue('off');
});
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks()});
it('asks during login and connects after approval without opening the bell',async()=>{
  requestLoginAlerts(user);
  expect(Notification.requestPermission).toHaveBeenCalledTimes(1);
  expect(await restoreLoginAlerts(scope)).toBe('connected');
  expect(toggleDevice).toHaveBeenCalledWith(scope,true);
});
it('shows an allow action if the browser requires another tap',async()=>{
  vi.stubGlobal('navigator',{userActivation:{isActive:false}});
  requestLoginAlerts(user);
  expect(await restoreLoginAlerts(scope)).toBe('ask');
  expect(toggleDevice).not.toHaveBeenCalled();
});
it('respects opt out and denied permissions',async()=>{
  vi.mocked(localStorage.getItem).mockReturnValueOnce('1');
  requestLoginAlerts(user);
  vi.stubGlobal('Notification',{permission:'denied',requestPermission:vi.fn()});
  requestLoginAlerts(user);
  await restoreLoginAlerts(scope);
  expect(Notification.requestPermission).not.toHaveBeenCalled();
  expect(toggleDevice).not.toHaveBeenCalled();
});
it('restores stale registrations but does not re-register a connected device',async()=>{
  vi.stubGlobal('Notification',{permission:'granted'});
  vi.mocked(checkDevice).mockResolvedValueOnce('stale').mockResolvedValueOnce('connected');
  await restoreLoginAlerts(scope);
  await restoreLoginAlerts(scope);
  expect(toggleDevice).toHaveBeenCalledTimes(1);
});

it('uses native Android permission without browser Notification and joins token refresh during login',async()=>{
  vi.stubGlobal('navigator',{onLine:true});
  vi.stubGlobal('Notification',undefined);
  const android=vi.fn().mockResolvedValue('granted');
  vi.doMock('./android',()=>({androidApp:true,android}));
  vi.resetModules();
  try {
    const alerts=await import('./loginAlerts');
    alerts.requestLoginAlerts(user);
    expect(await Promise.all([alerts.restoreLoginAlerts(scope),alerts.restoreLoginAlerts(scope)])).toEqual(['connected','connected']);
    expect(android).toHaveBeenCalledWith('permission');
    expect(toggleDevice).toHaveBeenCalledTimes(1);
    android.mockResolvedValue('denied');
    await alerts.restoreLoginAlerts(scope);
    expect(toggleDevice).toHaveBeenCalledTimes(1);
  } finally {
    vi.doUnmock('./android');
    vi.resetModules();
  }
});
