/* Notifications du logiciel Gestion SU : messages de l'équipe et alertes.
   La notification ne transporte rien : le téléphone reprend le message au relais.
   Démarrage instantané : les fichiers du logiciel (avec leur numéro de version) sont gardés dans le téléphone ;
   la page d'accueil est toujours redemandée au réseau d'abord, pour recevoir chaque nouvelle version. Les données ne passent jamais par ici. */
var CACHE = 'su-app-v2';
var RELAY = 'https://saloum-envoi.mbow72816.workers.dev';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var r = e.request, u = new URL(r.url);
  /* Photo partagée depuis WhatsApp ou la galerie (« Partager › Gestion SU », manifest.json share_target) : gardée dans le téléphone, puis la page #/partage la lit. */
  if (r.method === 'POST' && u.origin === self.location.origin && /\/partage$/.test(u.pathname)) {
    e.respondWith(r.formData().then(function (fd) {
      var f = fd.get('photo'); if (!f || typeof f === 'string') return null;
      return caches.open(CACHE).then(function (ca) { return ca.put('/_partage/photo', new Response(f, { headers: { 'Content-Type': f.type || 'image/jpeg' } })); });
    }).catch(function () { return null; }).then(function () { return Response.redirect('/#/partage', 303); }));
    return;
  }
  if (r.method !== 'GET') return;
  var same = u.origin === self.location.origin, fb = u.hostname === 'www.gstatic.com' && /\/firebasejs\//.test(u.pathname);
  if (!same && !fb) return; /* Firestore, connexion, relais : jamais touchés */
  if (same && /version\.json$/.test(u.pathname)) return;
  if (same && u.pathname === '/_partage/photo') return;
  if (r.mode === 'navigate' || (same && /\/(index\.html)?$/.test(u.pathname))) {
    /* Page d'accueil : réseau d'abord (nouvelle version), sinon la copie du téléphone (sans réseau). */
    e.respondWith(fetch(r.url, { cache: 'no-store', credentials: 'same-origin' }).then(function (res) { var c = res.clone(); if (res.ok) caches.open(CACHE).then(function (ca) { ca.put('/', c); }); return res; }).catch(function () { return caches.match('/').then(function (m) { return m || caches.match(r); }); }));
    return;
  }
  if (fb || u.search.indexOf('v=') >= 0 || /\.(png|jpg|jpeg|svg|webp|ico|woff2?)$/.test(u.pathname)) {
    /* Fichiers avec numéro de version, images, Firebase : copie du téléphone d'abord (instantané). */
    e.respondWith(caches.match(r).then(function (m) { return m || fetch(r).then(function (res) { if (res.ok || res.type === 'opaque') { var c = res.clone(); caches.open(CACHE).then(function (ca) { ca.put(r, c); }); } return res; }); }));
  }
});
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
