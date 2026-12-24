import { activeOutletId, apiFetch, getSessionUser } from '../api/client';

function waitForConnection(signal: AbortSignal, delay: number) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', ready);
      signal.removeEventListener('abort', cancel);
    };
    const ready = () => { cleanup(); resolve(); };
    const cancel = () => { cleanup(); reject(new Error('Check order history before collecting payment again.')); };
    const timer = navigator.onLine ? window.setTimeout(ready, delay) : undefined;
    window.addEventListener('online', ready);
    signal.addEventListener('abort', cancel);
    if (signal.aborted) cancel();
  });
}

// Only replay a confirmed checkout intent. Preserve the exact split keys and
// reviewed bill version whether the original POST was lost or already committed.
export async function submitSharedSettlement<T>(
  path: string, body: string, signal: AbortSignal, onInterrupted: () => void,
): Promise<T> {
  const user = getSessionUser();
  const outlet = activeOutletId();
  for (let attempt = 0; ; attempt++) {
    if (attempt || !navigator.onLine) {
      onInterrupted();
      await waitForConnection(signal, attempt * 800);
    }
    const current = getSessionUser();
    if (signal.aborted || !user || user.id !== current?.id || user.tenantId !== current.tenantId || outlet !== activeOutletId()) {
      throw new Error('Session changed. Check order history before collecting payment again.');
    }
    try {
      return await apiFetch<T>(path, { method: 'POST', body, signal: AbortSignal.timeout(20000) });
    } catch (error) {
      // Business conflicts and authentication failures must never be retried here.
      if (!(error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError'))) throw error;
      if (attempt >= 2) throw new Error('Payment status unknown. Check order history before collecting payment again.');
    }
  }
}
