import { androidApp, android } from './android';
import { desktopApp } from './desktop';
import type { FirebaseOptions } from 'firebase/app';
import {apiAction, apiFetch, activeOutletId, getSessionUser} from '../api/client';

export interface StaffAlert {
  id:string;
  tenantId:string;
  outletId:string;
  kind:'order'|'kot'|'ready'|'served'|'recalled';
  ticketId?:string;
  title:string;
  body:string;
}

export const deviceKey='rasoios:push-scope';
export const canPush = () => androidApp || !desktopApp && window.isSecureContext && 'Notification' in window &&
  'serviceWorker' in navigator && 'PushManager' in window;

export function pushInstructions() {
  if (androidApp) return window.PosAndroid ? '' : 'Update Android System WebView to enable alerts.';
  if (desktopApp) return "Live alerts are available while the app is open. Enable phone alerts on your mobile device.";
  if (!window.isSecureContext) return 'Open the trusted HTTPS address to enable device alerts.';
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (apple && !window.matchMedia('(display-mode: standalone)').matches &&
      !(navigator as Navigator & {standalone?:boolean}).standalone) {
    return 'On iOS 16.4 or later, open in Safari, tap Share → Add to Home Screen, then open MyOwnResto from the Home Screen and enable alerts here.';
  }
  return canPush() ? '' : 'Use a browser that supports Web Push. In-app alerts are still on.';
}

function decodeKey(publicKey:string) {
  return Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
}

function matchesKey(sub:PushSubscription, key:Uint8Array) {
  const buffer = sub.options.applicationServerKey;
  if (!buffer) return true;
  const existing = new Uint8Array(buffer);
  return existing.length === key.length && key.every((byte,i)=>existing[i]===byte);
}

async function subscription() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg?.pushManager.getSubscription();
}

type PushConfig = {firebase: FirebaseOptions; publicKey?: never} | {firebase?: never; publicKey:string};
const firebaseKey = 'myownresto:firebase-project';

async function tokenHash(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
}

async function connectFirebase(config: FirebaseOptions, reg: ServiceWorkerRegistration) {
  const {registerFirebase} = await import('./firebaseDevice');
  const payload = await withDeviceTimeout(registerFirebase(config, reg)).catch(error => {
    if (error instanceof Error && error.message.includes('timed out')) throw error;
    throw new Error('Firebase registration failed. Open POS in a regular Chrome tab with notifications allowed and retry.');
  });
  await apiAction('/api/v1/staff-alerts',{method:'POST',body:JSON.stringify(payload)});
  localStorage.setItem(firebaseKey,config.projectId!);
}

function currentScope() {
  const user=getSessionUser();
  return user && [user.tenantId,activeOutletId(user),user.id].join(':');
}

async function registerAndroid(scope:string,endpoint:string,expectedHash?:string) {
  const fcmToken=await android('token');
  if(!fcmToken) throw new Error('Could not get an Android FCM token. Check internet and Google Play services.');
  if(currentScope()!==scope) return;
  if(!expectedHash || expectedHash!==await tokenHash(fcmToken)){
    if(currentScope()!==scope)return;
    await apiAction('/api/v1/staff-alerts',{method:'POST',body:JSON.stringify({endpoint,fcmToken})});
  }
  if(currentScope()!==scope)return;
  await android('bind',scope);
  localStorage.setItem(deviceKey,scope);
}

export async function checkDevice(scope:string) {
  if(androidApp){
    if(await android('status')!=='granted'||localStorage.getItem('alerts-off:'+scope))return 'off';
    const endpoint=await android('endpoint');
    const status=await apiFetch<{registered:boolean;tokenHash?:string}>('/api/v1/staff-alerts/status',{
      method:'POST',body:JSON.stringify({endpoint}),
    });
    if(!status.registered)return 'stale';
    await registerAndroid(scope,endpoint,status.tokenHash);
    return 'connected';
  }
  if (!canPush() || Notification.permission !== 'granted') return 'off';
  const sub = await subscription();
  if (!sub) return localStorage.getItem(deviceKey)===scope ? 'stale' : 'off';
  const status = await apiFetch<PushConfig & {registered:boolean; tokenHash?:string}>('/api/v1/staff-alerts/status',{
    method:'POST',body:JSON.stringify({endpoint:sub.endpoint}),
  }).catch(error => {
    // An older server can still accept explicit registration. Never assume it is active.
    if (error instanceof Error && error.message === 'Cannot POST /api/v1/staff-alerts/status') return null;
    throw error;
  });
  if (!status?.registered) return 'stale';
  if (status.firebase) {
    if (localStorage.getItem(firebaseKey) !== status.firebase.projectId) return 'stale';
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return 'stale';
    const {registerFirebase} = await import('./firebaseDevice');
    const payload = await withDeviceTimeout(registerFirebase(status.firebase, reg));
    if (payload.endpoint !== sub.endpoint || status.tokenHash !== await tokenHash(payload.fcmToken)) {
      await apiAction('/api/v1/staff-alerts',{method:'POST',body:JSON.stringify(payload)});
    }
  } else if (!matchesKey(sub,decodeKey(status.publicKey))) return 'stale';
  localStorage.setItem(deviceKey,scope);
  return 'connected';
}

export async function testDevice() {
  const sub=androidApp?{endpoint:await android('endpoint')}:await subscription();
  if (!sub) throw new Error('Reconnect this device before testing.');
  return apiFetch<{delaySeconds:number}>('/api/v1/staff-alerts/test',{
    method:'POST',body:JSON.stringify({endpoint:sub.endpoint}),
  });
}

async function withDeviceTimeout<T>(task: Promise<T>) {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('Device setup timed out. Check your internet connection and retry in a regular browser tab.')), 60000);
  });
  try { return await Promise.race([task, timeout]); }
  finally { window.clearTimeout(timer); }
}

export async function toggleDevice(scope:string, enable:boolean) {
  if(androidApp){
    const endpoint=await android('endpoint');
    if(enable){
      if(await android('permission')!=='granted')throw new Error('Allow MyOwnResto notifications in Android Settings.');
      await registerAndroid(scope,endpoint);
    }else{
      await android('bind','');
      localStorage.removeItem(deviceKey);
      localStorage.setItem('alerts-off:'+scope,'1');
      await apiAction('/api/v1/staff-alerts',{method:'DELETE',body:JSON.stringify({endpoint})});
    }
    return;
  }
  if(!canPush()) throw new Error('Use HTTPS or localhost for device notifications.');
  if(enable && Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted')
    throw new Error('Allow notifications in browser settings. In-app alerts are still on.');
  const registration = await navigator.serviceWorker.register(import.meta.env.DEV?'/staff-push.js':'/sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>{
    throw new Error('Chrome could not load the notification worker. Check that HTTPS is trusted with no certificate warning, then reload POS and retry.');
  });
  await withDeviceTimeout(navigator.serviceWorker.ready);
  let sub=await registration.pushManager.getSubscription();
  if(!enable) {
    if(sub) {
      await apiAction('/api/v1/staff-alerts',{method:'DELETE',body:JSON.stringify({endpoint:sub.endpoint})});
      if (localStorage.getItem(firebaseKey)) {
        const {firebase} = await apiFetch<PushConfig>('/api/v1/staff-alerts/key');
        if (firebase) {
          const {forgetFirebase} = await import('./firebaseDevice');
          await forgetFirebase(firebase).catch(() => false);
        }
      }
      await sub.unsubscribe();
    }
    localStorage.removeItem(firebaseKey);
    localStorage.removeItem(deviceKey);
    return;
  }
  const {publicKey, firebase} = await apiFetch<PushConfig>('/api/v1/staff-alerts/key');
  if (firebase) {
    // Firebase must create its own subscription when migrating from legacy VAPID.
    if (sub && localStorage.getItem(firebaseKey) !== firebase.projectId) {
      await apiAction('/api/v1/staff-alerts',{method:'DELETE',body:JSON.stringify({endpoint:sub.endpoint})});
      await sub.unsubscribe();
    }
    await connectFirebase(firebase, registration);
    localStorage.setItem(deviceKey,scope);
    return;
  }
  const key = decodeKey(publicKey);
  if(sub && !matchesKey(sub,key)) {
    await sub.unsubscribe();
    sub=null;
  }
  if (!sub) {
    try {
      sub = await withDeviceTimeout(registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key}));
    } catch (error) {
      if (error instanceof DOMException && error.name==='NotAllowedError') {
        throw new Error('Open a regular browser tab and allow notifications for this site and browser.');
      }
      throw error;
    }
  }
  const {endpoint,keys}=sub.toJSON();
  await apiAction('/api/v1/staff-alerts',{method:'POST',body:JSON.stringify({endpoint,keys})});
  localStorage.setItem(deviceKey,scope);
}
