import {afterEach, expect, it, vi} from 'vitest';
import {apiFetch} from '../api/client';
import {checkDevice, testDevice} from './staffAlerts';

vi.mock('../api/client',()=>({apiFetch:vi.fn(),apiAction:vi.fn()}));

vi.mock('./firebaseDevice',()=>({registerFirebase:async()=>({endpoint,fcmToken:'changed'})}));
const endpoint='https://fcm.googleapis.com/fcm/send/sample';
function setup(registered:boolean,key='AQI') {
  const sub={endpoint,options:{applicationServerKey:Uint8Array.of(1,2).buffer}};
  vi.stubGlobal('window',{setTimeout,clearTimeout,isSecureContext:true,Notification:{},PushManager:{}});
  vi.stubGlobal('Notification',{permission:'granted'});
  vi.stubGlobal('navigator',{serviceWorker:{getRegistration:async()=>({pushManager:{getSubscription:async()=>sub}})}});
  vi.stubGlobal('localStorage',{setItem:vi.fn()});
  vi.mocked(apiFetch).mockResolvedValue({registered,publicKey:key});
}
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks()});

it('requires matching browser and server registrations',async()=>{
  setup(false);
  expect(await checkDevice('user')).toBe('stale');
  setup(true,'AwQ');
  expect(await checkDevice('user')).toBe('stale');
  setup(true);
  expect(await checkDevice('user')).toBe('connected');
});

it('requests a test only for the current browser endpoint',async()=>{
  setup(true);
  await testDevice();
  expect(apiFetch).toHaveBeenCalledWith('/api/v1/staff-alerts/test',{method:'POST',body:JSON.stringify({endpoint})});
});

it('offers reconnection on legacy servers without masking network failures',async()=>{
  setup(true);
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('Cannot POST /api/v1/staff-alerts/status'));
  expect(await checkDevice('user')).toBe('stale');
  expect(localStorage.setItem).not.toHaveBeenCalled();
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('offline'));
  await expect(checkDevice('user')).rejects.toThrow('offline');
});

it('verifies Firebase device ownership and refreshes a changed token',async()=>{
  setup(true);
  vi.stubGlobal('localStorage',{getItem:()=> 'project',setItem:vi.fn()});
  vi.mocked(apiFetch).mockResolvedValue({registered:true,firebase:{projectId:'project'},tokenHash:'old'});
  expect(await checkDevice('user')).toBe('connected');
  const {apiAction}=await import('../api/client');
  expect(apiAction).toHaveBeenCalledWith('/api/v1/staff-alerts',{
    method:'POST',body:JSON.stringify({endpoint,fcmToken:'changed'}),
  });
});
