// Standalone in development. Imported by the production offline worker.
self.addEventListener('push', event => {
  if (!event.data) return;
  const payload = event.data.json();
  // Firebase sends data messages in an envelope. Legacy Web Push is flat.
  const alert = payload.data ?? payload;
  if (!['order','kot','ready','served','recalled','test'].includes(alert.kind) || !alert.id) return;
  event.waitUntil(self.registration.showNotification(alert.title, {
    body: alert.body, tag: alert.ticketId || alert.kind + ':' + alert.id, icon: '/pos-192.png',
    data: {kind:alert.kind}, timestamp:Date.now(),
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const path = event.notification.data?.kind === 'test' ? '/' : event.notification.data?.kind === 'kot' ? '/kds' : event.notification.data?.kind === 'order' ? '/orders' : '/pos';
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing = tabs.find(tab => new URL(tab.url).pathname === path);
    if (existing) return existing.focus();
    return self.clients.openWindow(path);
  })());
});
