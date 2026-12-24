import { androidApp } from '../android';
import { desktopApp } from '../desktop';
export async function registerPosServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  // Skip SW registration in Vite dev mode to avoid HMR caching issues
  if (desktopApp || androidApp || import.meta.env.DEV) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return reg;
  } catch {
    return null;
  }
}

// Run after login, leaving the critical network path free for rendering and hydration.
export function scheduleWorkspaceCache() {
  if (desktopApp || androidApp || import.meta.env.DEV || !('serviceWorker' in navigator)) return;
  let stopped = false;
  let timer: number;
  const warm = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      const worker = (await navigator.serviceWorker.ready).active;
      if (stopped || !worker || !navigator.onLine) return;
      const connection = (navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }).connection;
      const registerOnly = connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType ?? '');
      worker.postMessage({ type: 'cache-workspace', registerOnly });
    }, 1500);
  };
  warm();
  window.addEventListener('online', warm);
  navigator.serviceWorker.addEventListener('controllerchange', warm);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    window.removeEventListener('online', warm);
    navigator.serviceWorker.removeEventListener('controllerchange', warm);
  };
}
