// Background reconciliation only. Manual refresh and socket events remain immediate.
export function pollVisible(task: () => Promise<unknown>, interval: number) {
  let stopped = false, running = false, failures = 0;
  let timer: number | undefined;
  function schedule() {
    window.clearTimeout(timer);
    if (!stopped && !running && !document.hidden && navigator.onLine) {
      timer = window.setTimeout(run, interval * 2 ** failures);
    }
  }
  async function run() {
    if (running || stopped || document.hidden || !navigator.onLine) return;
    running = true;
    try {
      const ok = await task();
      failures = ok === false ? Math.min(3, failures + 1) : 0;
    } catch {
      failures = Math.min(3, failures + 1);
    } finally {
      running = false;
      schedule();
    }
  }
  function resume() {
    window.clearTimeout(timer);
    void run();
  }
  schedule();
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('online', resume);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('online', resume);
  };
}
