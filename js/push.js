/* Messages de l'équipe (bienvenue, matin, après-midi, soir) et notifications sur le téléphone.
   Les messages viennent du relais (le même texte dans le logiciel et en notification). */
(function () {
  'use strict';
  var RELAY = 'https://saloum-envoi.mbow72816.workers.dev';
  function A() { return window.SU; }
  function tok() { return firebase.auth().currentUser ? firebase.auth().currentUser.getIdToken() : Promise.reject(new Error('connexion')); }
  function api(path, body) {
    return tok().then(function (t) { return fetch(RELAY + path, body ? { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { Authorization: 'Bearer ' + t } }); })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; }); });
  }
  var ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  var reg = null;
  function register() { if (!ok) return Promise.resolve(null); if (reg) return Promise.resolve(reg); return navigator.serviceWorker.register('/sw.js').then(function (r) { reg = r; return r; }).catch(function () { return null; }); }
  function key64(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  /* Abonne ce téléphone (ou cet ordinateur) et l'enregistre au relais avec le nom de la personne. */
  function subscribe() {
    return register().then(function (r) {
      if (!r) throw new Error('non pris en charge');
      return fetch(RELAY + '/push/key').then(function (x) { return x.json(); }).then(function (k) {
        if (!k.key) throw new Error('clé');
        return r.pushManager.getSubscription().then(function (s) { return s || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key64(k.key) }); });
      });
    }).then(function (s) { return api('/push/sub', { sub: s.toJSON(), name: A().myName() }); });
  }
  function enable() {
    if (!ok) return Promise.reject(new Error('non pris en charge'));
    return Notification.requestPermission().then(function (p) { if (p !== 'granted') throw new Error('refusé'); return subscribe(); });
  }
  /* Au démarrage : si la personne a déjà accepté, on garde l'abonnement à jour (nom, appareil). */
  function ensure() { if (ok && Notification.permission === 'granted') subscribe().catch(function () {}); }
  var M = null, Mday = '';
  function motiv() {
    var d = new Date().toISOString().slice(0, 10);
    if (M && Mday === d) return Promise.resolve(M);
    return api('/push/motiv?name=' + encodeURIComponent(A().myName())).then(function (j) { M = j; Mday = d; return j; });
  }
  var iOS = /iPhone|iPad|iPod/.test(navigator.userAgent), standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  /* Les cartes restent 15 secondes puis disparaissent ; un petit bouton permet de les revoir. */
  function hideLater(el, reopen, label) {
    clearTimeout(el._suT);
    el._suT = setTimeout(function () {
      var c = el.firstElementChild; if (!c || !document.body.contains(el)) return;
      c.classList.add('su-gone');
      setTimeout(function () {
        if (!document.body.contains(el)) return;
        el.innerHTML = '<button type="button" class="su-mini">' + label + '</button>';
        el.firstChild.onclick = reopen;
        var bar = document.getElementById('suMini'); if (bar) bar.appendChild(el);
      }, 450);
    }, 15000);
  }
  /* Carte en haut de l'accueil : le message du moment, et le bouton pour les notifications. */
  function card(el) {
    if (!el) return; var a = A(), esc = a.esc;
    motiv().then(function (j) {
      var h = new Date().getUTCHours(), slot = h < 12 ? 'matin' : h < 18 ? 'aprem' : 'soir', m = j[slot];
      var need = ok && Notification.permission !== 'granted' && Notification.permission !== 'denied';
      el.innerHTML = '<div class="motiv motiv-' + slot + '"><img class="motiv-logo" src="img/logo-su.png" alt="Saloum Univers Services Groupe"><div class="motiv-t">' + esc(m.title) + '</div><div class="motiv-b">' + esc(m.text) + '</div><div class="motiv-s">' + esc(j.sign).replace(/\n/g, '<br>') + '</div>' +
        (need ? '<button class="btn sm" id="mvOn" type="button">Recevoir ces messages et les alertes sur ce téléphone</button>' : '') +
        (!ok && iOS && !standalone ? '<div class="small" style="margin-top:6px">Sur iPhone : touchez Partager puis « Sur l\'écran d\'accueil », ouvrez le logiciel depuis l\'icône, et vous pourrez recevoir les notifications.</div>' : '') + '</div>';
      hideLater(el, function () { card(el, true); }, '<img src="img/logo-su.png" alt="">Message du jour');
      var b = el.querySelector('#mvOn'); if (b) b.onclick = function () { b.disabled = true; enable().then(function () { a.toast('Notifications activées sur cet appareil'); b.remove(); }).catch(function (e) { b.disabled = false; a.toast(e.message === 'refusé' ? 'Notifications refusées. Autorisez-les dans les réglages du navigateur.' : 'Activation impossible (' + e.message + ')'); }); };
    }).catch(function () { el.innerHTML = ''; });
  }
  /* Bouton « Le repas est prêt » : pour toute l'équipe, de 14 h à 17 h, une seule fois par jour. Après l'appel, il est grisé pour tous. */
  function hm(t) { return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(new Date(t)).replace(':', ' h '); }
  function meal(el) {
    if (!el) return; var a = A(), esc = a.esc, reopen = false;
    var draw = function (j) {
      if (!document.body.contains(el)) return;
      var d = j.done, on = j.open && !d;
      if (el.querySelector('.su-mini') && !reopen) { el.innerHTML = on ? '<button type="button" class="su-mini meal-mini">🍽️ Le repas est prêt</button>' : ''; if (on) el.firstChild.onclick = function () { reopen = true; draw(j); }; return; }
      reopen = false;
      el.innerHTML = '<div class="meal' + (on ? ' on' : '') + '"><button type="button" class="meal-b" id="mlB"' + (on ? '' : ' disabled') + '><span class="meal-i">🍽️</span><span class="grow"><b>Le repas est prêt</b><small>' +
        (d ? 'Appelé par ' + esc(d.name || '') + ' à ' + hm(d.at) : j.open ? 'Touchez pour prévenir toute l\'équipe' : 'Disponible de 14 h à 17 h') + '</small></span><img class="meal-logo" src="img/logo-su.png" alt=""></button></div>';
      hideLater(el, function () { reopen = true; draw(j); }, on ? '🍽️ Le repas est prêt' : '🍽️ Repas');
      if (!on) { clearTimeout(el._suT); el._suT = setTimeout(function () { var c = el.firstElementChild; if (c) c.classList.add('su-gone'); setTimeout(function () { if (document.body.contains(el)) el.innerHTML = ''; }, 450); }, 15000); }
      var b = el.querySelector('#mlB'); if (b && on) b.onclick = function () {
        a.sheet('<h2>Le repas est prêt ?</h2><p class="muted">Toute l\'équipe va recevoir le message en même temps. Une seule fois par jour.</p><button class="btn full" id="mlGo">Oui, prévenir toute l\'équipe</button><button class="btn ghost full" id="mlNo">Annuler</button>', function (s, close) {
          s.querySelector('#mlNo').onclick = close;
          s.querySelector('#mlGo').onclick = function () {
            var g = this; g.disabled = true;
            tok().then(function (t) { return fetch(RELAY + '/push/meal', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: a.myName() }) }); })
              .then(function (r) { return r.json().then(function (x) { close(); draw(x); a.toast(r.ok ? 'Toute l\'équipe est prévenue. Bon appétit !' : (x.error || 'Impossible')); }); })
              .catch(function () { g.disabled = false; a.toast('Envoi impossible pour le moment'); });
          };
        });
      };
    };
    var load = function () { if (!document.body.contains(el)) return clearInterval(tm); api('/push/meal').then(draw).catch(function () {}); };
    var tm = setInterval(load, 60000); load();
  }
  /* Bienvenue : à la première connexion d'une personne invitée. */
  function welcome() {
    var a = A();
    motiv().then(function (j) {
      a.sheet('<div class="motiv motiv-matin" style="margin:0"><div class="motiv-t">Bienvenue</div><div class="motiv-b">' + a.esc(j.welcome) + '</div><div class="motiv-s">' + a.esc(j.sign).replace(/\n/g, '<br>') + '</div></div>' +
        (ok && Notification.permission === 'default' ? '<button class="btn full" id="wOn">Recevoir les messages et les alertes sur ce téléphone</button>' : '') + '<button class="btn ghost full" id="wOk">Merci, commencer</button>', function (el, close) {
          el.querySelector('#wOk').onclick = close;
          var b = el.querySelector('#wOn'); if (b) b.onclick = function () { b.disabled = true; enable().then(function () { a.toast('Notifications activées'); close(); }).catch(function () { b.disabled = false; a.toast('Activation impossible'); }); };
        });
    }).catch(function () {});
  }
  /* Alerte envoyée aux téléphones : to = 'boss' (le gérant) ou 'ech' (le gérant et le chef d'entreprise). */
  function send(to, title, body, url) { return api('/push/send', { to: to, title: title, body: body, url: url || '/#/accueil' }).catch(function () {}); }
  function test() { return api('/push/test', {}); }
  window.SU_PUSH = { meal: meal, ok: ok, enable: enable, ensure: ensure, card: card, welcome: welcome, send: send, test: test, register: register };
})();
