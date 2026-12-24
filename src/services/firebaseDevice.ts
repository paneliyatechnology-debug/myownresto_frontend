import { getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';

const name = 'pos-alerts';
export async function registerFirebase(config: FirebaseOptions, registration: ServiceWorkerRegistration) {
  if (!await isSupported()) throw new Error('Open POS in Chrome or Safari to enable Firebase alerts.');
  const app = getApps().find(a => a.name === name) ?? initializeApp(config, name);
  const messaging = getMessaging(app);
  // Reuse the offline worker so two workers never compete for the root scope.
  const token = await getToken(messaging, {serviceWorkerRegistration: registration});
  const subscription = await registration.pushManager.getSubscription();
  if (!token || !subscription) throw new Error('No Firebase subscription. Please reconnect.');
  return {endpoint: subscription.endpoint, fcmToken: token};
}

export async function forgetFirebase(config: FirebaseOptions) {
  const app = getApps().find(a => a.name === name) ?? initializeApp(config, name);
  return deleteToken(getMessaging(app));
}
