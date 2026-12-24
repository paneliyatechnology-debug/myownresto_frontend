interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{outcome:'accepted'|'dismissed'}>;
}
let deferred: InstallPrompt | undefined;
let installed = window.matchMedia('(display-mode: standalone)').matches ||
  !!(navigator as Navigator & {standalone?: boolean}).standalone;
const notify = () => window.dispatchEvent(new Event('pos-install-change'));
window.addEventListener('beforeinstallprompt', e => {
  // Preserve the browser's own install affordance.
  deferred = e as InstallPrompt;
  notify();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  deferred = undefined;
  notify();
});
export const installState = () => installed ? 'installed' : deferred ? 'available' : 'manual';
export async function installHere() {
  const event = deferred;
  if (!event) return;
  deferred = undefined;
  notify();
  await event.prompt();
  return (await event.userChoice).outcome;
}
