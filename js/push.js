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
  function motivHtml(j, slot) {
    var esc = A().esc, m = j[slot], need = ok && Notification.permission === 'default';
    return '<div class="motiv motiv-' + slot + '"><div class="motiv-t">' + esc(m.title) + '</div><div class="motiv-b">' + esc(m.text) + '</div><div class="motiv-s">' + esc(j.sign).replace(/\n/g, '<br>') + '</div>' +
      (need ? '<button class="btn sm" data-mv-on type="button">Recevoir ces messages et les alertes sur ce téléphone</button>' : '') +
      (!ok && iOS && !standalone ? '<div class="small" style="margin-top:6px">Sur iPhone : touchez Partager puis « Sur l\'écran d\'accueil », ouvrez le logiciel depuis l\'icône, et vous pourrez recevoir les notifications.</div>' : '') + '</div>';
  }
  function slotNow() { var h = new Date().getUTCHours(); return h < 12 ? 'matin' : h < 18 ? 'aprem' : 'soir'; }
  function bindOn(root) {
    var a = A(), b = root.querySelector('[data-mv-on]'); if (!b) return;
    b.onclick = function () { b.disabled = true; enable().then(function () { a.toast('Notifications activées sur cet appareil'); b.remove(); }).catch(function (e) { b.disabled = false; a.toast(e.message === 'refusé' ? 'Notifications refusées. Autorisez-les dans les réglages du navigateur.' : 'Activation impossible (' + e.message + ')'); }); };
  }
  /* Carte flottante : par-dessus la page, sans rien pousser ; 15 secondes puis elle s'en va.
     Chaque message ne s'affiche qu'une fois sur cet appareil : elle ne revient qu'avec un nouveau message. */
  function seen(k) { try { return localStorage.getItem('su_seen_' + k) === '1'; } catch (e) { return false; } }
  function setSeen(k) { try { localStorage.setItem('su_seen_' + k, '1'); } catch (e) {} }
  function floatCard(html) {
    var box = document.getElementById('suFloat');
    if (!box) { box = document.createElement('div'); box.id = 'suFloat'; document.body.appendChild(box); }
    var c = document.createElement('div'); c.className = 'su-float'; c.innerHTML = '<button type="button" class="su-fx" aria-label="Fermer">×</button>' + html;
    box.appendChild(c); bindOn(c);
    var gone = function () { if (!c.parentNode) return; c.classList.add('su-gone'); setTimeout(function () { if (c.parentNode) c.parentNode.removeChild(c); }, 450); };
    c.querySelector('.su-fx').onclick = gone;
    var mb = c.querySelector('[data-su]'); if (mb) mb.addEventListener('click', gone);
    setTimeout(gone, 15000);
  }
  function who() { var S = A().S; return S && S.email ? S.email : ''; }
  /* Vérifié à l'ouverture et chaque minute : un nouveau message (matin, après-midi, soir) ou le repas appelé. */
  function tick() {
    if (!who() || document.hidden) return;
    var d = new Date().toISOString().slice(0, 10), slot = slotNow(), km = who() + '_' + d + '_' + slot;
    if (!seen(km)) motiv().then(function (j) { if (seen(km)) return; setSeen(km); floatCard(motivHtml(j, slot)); }).catch(function () {});
    if (MS && MS.done) { var kr = who() + '_' + d + '_repas'; if (!seen(kr)) { setSeen(kr); floatCard(mealHtml(MS)); } }
  }
  function mealHtml(j) {
    var esc = A().esc, d = j.done;
    return '<div class="meal' + (d ? '' : ' on') + '"><div class="meal-b"' + (d ? '' : ' data-su="meal"') + '><span class="meal-i">🍽️</span><span class="grow"><b>Le repas est prêt</b><small>' + (d ? 'Appelé par ' + esc(d.name || '') + ' à ' + hm(d.at) + '. Bon appétit !' : 'Touchez pour prévenir toute l\'équipe') + '</small></span></div></div>';
  }
  /* Bouton du haut « Message du jour » : le message du moment, avec ceux du matin, de l'après-midi et du soir. */
  function motivSheet() {
    var a = A();
    motiv().then(function (j) {
      var now = slotNow(), order = ['matin', 'aprem', 'soir'].filter(function (s) { return s !== now; });
      a.sheet(motivHtml(j, now) + order.map(function (s) { return '<div class="motiv-small"><b>' + a.esc(j[s].title) + (s === 'matin' ? ' (matin)' : s === 'aprem' ? ' (après-midi)' : ' (soir)') + '</b><div>' + a.esc(j[s].text) + '</div></div>'; }).join('') + '<button class="btn ghost full" data-x>Fermer</button>', function (el, close) { bindOn(el); el.querySelector('[data-x]').onclick = close; });
    }).catch(function () { a.toast('Message indisponible pour le moment'); });
  }
  /* Bouton « Le repas est prêt » : pour toute l'équipe, de 14 h à 17 h, une seule fois par jour. Après l'appel, il est grisé pour tous. */
  function hm(t) { return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(new Date(t)).replace(':', ' h '); }
  var MS = null, mTimer = null;
  function mealLoad() { return api('/push/meal').then(function (j) { MS = j; paintTb(); tick(); return j; }); }
  function mealLabel(j) { return !j ? 'Repas' : j.done ? 'Repas appelé par ' + (j.done.name || '') + ' à ' + hm(j.done.at) : j.open ? 'Le repas est prêt : prévenir toute l\'équipe' : 'Repas : disponible de 14 h à 17 h'; }
  function tbHtml() {
    var on = MS && MS.open && !MS.done;
    return '<button type="button" class="tb-su tb-motiv" data-su="motiv" title="Message du jour"><img src="img/logo-su.png" alt=""><span>Message du jour</span></button>' +
      '<button type="button" class="tb-su tb-meal' + (on ? ' on' : '') + '" data-su="meal" title="' + A().esc(mealLabel(MS)) + '"><span class="tb-mi">🍽️</span><span>Repas</span></button>';
  }
  function paintTb() {
    var b = document.querySelector('.tb-meal'); if (!b) return;
    var on = MS && MS.open && !MS.done; b.classList.toggle('on', !!on); b.title = mealLabel(MS);
    if (!mTimer) { mTimer = setInterval(function () { mealLoad().catch(function () {}); }, 60000); mealLoad().catch(function () { tick(); }); }
  }
  function mealCall() {
    var a = A();
    a.sheet('<h2>Le repas est prêt ?</h2><p class="muted">Toute l\'équipe va recevoir le message en même temps. Une seule fois par jour.</p><button class="btn full" id="mlGo">Oui, prévenir toute l\'équipe</button><button class="btn ghost full" id="mlNo">Annuler</button>', function (s, close) {
      s.querySelector('#mlNo').onclick = close;
      s.querySelector('#mlGo').onclick = function () {
        var g = this; g.disabled = true;
        tok().then(function (t) { return fetch(RELAY + '/push/meal', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: a.myName() }) }); })
          .then(function (r) { return r.json().then(function (x) { close(); MS = x; paintTb(); a.toast(r.ok ? 'Toute l\'équipe est prévenue. Bon appétit !' : (x.error || 'Impossible')); }); })
          .catch(function () { g.disabled = false; a.toast('Envoi impossible pour le moment'); });
      };
    });
  }
  function mealTb() {
    var a = A();
    mealLoad().then(function (j) {
      if (j.open && !j.done) return mealCall();
      a.toast(mealLabel(j));
    }).catch(function () { a.toast('Repas : lecture impossible pour le moment'); });
  }
  function meal() {}
  function card() {}
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-su]'); if (!b) return;
    if (b.dataset.su === 'motiv') motivSheet(); else if (b.dataset.su === 'meal') mealTb();
  });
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
  window.SU_PUSH = { meal: meal, tbHtml: tbHtml, paintTb: paintTb, ok: ok, enable: enable, ensure: ensure, card: card, welcome: welcome, send: send, test: test, register: register };
})();
