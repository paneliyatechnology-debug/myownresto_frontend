import { androidApp, android } from './android';
import { activeOutletId, getSessionUser, type SessionUser } from '../api/client';
import { canAccessRoute } from '../routes/appRouter';
import { checkDevice, pushInstructions, toggleDevice } from './staffAlerts';

export function alertAccess(user: SessionUser) {
  const head = user.role === 'owner' || user.role === 'manager';
  const orders = head && canAccessRoute('orders',user);
  const kitchen = (head || user.role === 'kitchen') && canAccessRoute('kds',user);
  const waiter = user.role === 'waiter' && canAccessRoute('pos',user) && user.permissions.includes('create_order');
  const scope = [user.tenantId,activeOutletId(user),user.id].join(':');
  return {orders,kitchen,waiter,scope};
}

let prompt: {scope:string; permission:Promise<NotificationPermission>} | undefined;

// Start while the sign-in gesture is still active. Never delay navigation on a prompt.
export function requestLoginAlerts(user:SessionUser) {
  prompt = undefined;
  const {scope,orders,kitchen,waiter} = alertAccess(user);
  if (!(orders || kitchen || waiter) || pushInstructions() || localStorage.getItem('alerts-off:'+scope)) return;
  if (androidApp) return;
  if (Notification.permission === 'default') {
    const permission = navigator.userActivation?.isActive === false
      ? Promise.resolve('default' as const)
      : Notification.requestPermission().catch(()=>'default' as const);
    prompt = {scope,permission};
  }
}

let registration: {scope:string; task:Promise<'connected'|undefined>} | undefined;

async function restoreAndroid(scope:string):Promise<'connected'|undefined> {
  if (!navigator.onLine || await android('permission') !== 'granted') return;
  const user=getSessionUser();
  if (!user || alertAccess(user).scope!==scope) return;
  if (await checkDevice(scope)!=='connected') await toggleDevice(scope,true);
  return 'connected';
}

export async function restoreLoginAlerts(scope:string) {
  if (pushInstructions() || localStorage.getItem('alerts-off:'+scope)) return;
  if (androidApp) {
    if (registration?.scope===scope) return registration.task;
    const task=restoreAndroid(scope).finally(()=>{
      if(registration?.task===task) registration=undefined;
    });
    registration={scope,task};
    return task;
  }
  const login = prompt;
  if (login?.scope === scope) prompt = undefined;
  const permission = login?.scope === scope ? await login.permission : Notification.permission;
  const current=getSessionUser();
  if (!current || alertAccess(current).scope !== scope) return;
  if (permission==='default') return login?.scope===scope ? 'ask' : undefined;
  if (permission!=='granted') return;
  const state = await checkDevice(scope);
  if (state!=='connected') await toggleDevice(scope,true);
  return 'connected';
}
