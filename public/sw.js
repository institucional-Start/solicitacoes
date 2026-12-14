// Service worker do site: recebe as notificações e abre a tela certa ao tocar nelas.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { titulo: e.data ? e.data.text() : 'Solicitações Start' }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Solicitações Start', {
    body: d.corpo || '', icon: '/img/icone-192.png', badge: '/img/selo-96.png', tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const painel = url.includes('/painel'), mesma = abertas.find((c) => c.url.includes('/painel') === painel);
    if (mesma) { await mesma.focus(); return mesma.navigate(url).catch(() => {}); }
    return self.clients.openWindow(url);
  })());
});
