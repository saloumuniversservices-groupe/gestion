/* Notifications du logiciel Gestion SU : messages de l'équipe et alertes.
   La notification ne transporte rien : le téléphone reprend le message au relais. Aucune mise en cache. */
var RELAY = 'https://saloum-envoi.mbow72816.workers.dev';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  e.waitUntil(self.registration.pushManager.getSubscription().then(function (s) {
    if (!s) return [];
    return fetch(RELAY + '/push/pull?e=' + encodeURIComponent(s.endpoint)).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
  }).then(function (list) {
    if (!list || !list.length) list = [{ title: 'Saloum Univers Services Groupe', body: 'Vous avez un nouveau message dans le logiciel.', url: '/#/accueil', tag: 'su' }];
    return Promise.all(list.map(function (m) {
      return self.registration.showNotification(m.title || 'Gestion SU', { body: m.body || '', icon: '/img/icon-192.png', badge: '/img/icon-192.png', tag: m.tag || 'su', renotify: true, data: { url: m.url || '/#/accueil' } });
    }));
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || '/#/accueil';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) {
    for (var i = 0; i < l.length; i++) { if ('focus' in l[i]) { l[i].navigate(url).catch(function () {}); return l[i].focus(); } }
    return self.clients.openWindow(url);
  }));
});
