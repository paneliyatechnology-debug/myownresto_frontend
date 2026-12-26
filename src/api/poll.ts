// Background reconciliation only. Manual refresh and socket events remain immediate.
export function pollVisible(task: () => Promise<unknown>, interval: number, minimumResumeGap = 0) {
  let stopped = false, running = false, failures = 0;
  let lastRun = Date.now();
  let timer: number | undefined;
  function schedule(delay = interval * 2 ** failures) {
    window.clearTimeout(timer);
    if (!stopped && !running && !document.hidden && navigator.onLine) {
      timer = window.setTimeout(run, delay);
    }
  }
  async function run() {
    if (running || stopped || document.hidden || !navigator.onLine) return;
    lastRun = Date.now();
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
  function resume(event: Event) {
    window.clearTimeout(timer);
    const elapsed = Date.now() - lastRun;
    if (event.type === 'visibilitychange' && elapsed >= 0 && elapsed < minimumResumeGap) {
      schedule(Math.max(0, interval * 2 ** failures - elapsed));
      return;
    }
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
