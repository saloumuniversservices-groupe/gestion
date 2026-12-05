/* Gestion SU — module Suivi des employés (demande du propriétaire, 05/12/2026).
   1. Chaque employé est suivi pendant le travail, entre 9 h et 20 h — sauf le gérant, les propriétaires, les chefs d'entreprise et les responsables agro :
      – présence : le logiciel note tout seul la première et la dernière heure où il l'utilise dans la journée ;
      – position : seulement s'il l'accepte (il voit un message clair), et seulement quand le logiciel est ouvert sur son téléphone
        (un logiciel web ne peut pas lire la position quand le téléphone est en veille) ;
      – travail : ce qu'il a fait (journal du logiciel, ventes, missions, réparations).
   2. Le gérant voit le suivi dans le lieu d'activité de chacun : Atelier (ouvriers), Livraisons (livreurs), Ventes (vendeurs),
      Produits (magasiniers), Argent (comptable). Route : #/suivi/<lieu>.
   Données : « presence », une fiche par personne et par jour (première heure, dernière heure, dernière position). Jamais effacée.
   Règles de la base : chacun écrit seulement sa fiche du jour ; seuls les propriétaires (dont le gérant) lisent. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var H0 = 9, H1 = 20, BEAT = 5 * 60000, NO = { agro: 1, direction: 1 }, TZ = 'Africa/Dakar';
  function dk(ms) { return new Intl.DateTimeFormat('fr-CA', { timeZone: TZ }).format(new Date(ms)); }
  function hm(ms) { return new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(ms)); }
  function hr(ms) { return +new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date(ms)) % 24; }
  function frDay(k) { var p = String(k).split('-'); return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(+p[0], +p[1] - 1, +p[2], 12)); }
  /* Dakar est à l'heure universelle toute l'année : le début d'un jour se calcule directement. */
  function dayStart(k) { var p = String(k).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }

  /* ---------- 1. Ce que le logiciel note pour l'employé ---------- */
  function tracked() { var a = A(), S = a && a.S; return !!S && !!S.staff && S.staff.active === true && !S.manager && !(a.OWNERS || {})[S.email] && !NO[S.staff.role || '']; }
  function consent() { try { return localStorage.getItem('su_suivi_pos') || ''; } catch (e) { return ''; } }
  function setConsent(v) { try { localStorage.setItem('su_suivi_pos', v); } catch (e) {} }
  var lastBeat = 0;
  function beat(force) {
    if (!tracked() || document.visibilityState !== 'visible') return;
    var now = Date.now(), h = hr(now); if (h < H0 || h >= H1) return;
    if (!force && now - lastBeat < BEAT - 5000) return; lastBeat = now;
    var a = A(), S = a.S, day = dk(now), ref = a.db.collection('presence').doc(S.email + '_' + day), ok = consent();
    var write = function (pos) {
      var up = { who: S.email, day: day, name: a.myName(), role: S.staff.role || '', last: now, geo: ok, n: firebase.firestore.FieldValue.increment(1) }; if (pos) up.pos = pos;
      ref.update(up).catch(function (e) {
        /* La fiche du jour n'existe pas encore : on la crée (la première heure de la journée est notée une seule fois). */
        if (!e || (e.code !== 'not-found' && e.code !== 'permission-denied')) return;
        var d = { who: S.email, day: day, name: up.name, role: up.role, first: now, last: now, geo: ok, n: 1 }; if (pos) d.pos = pos;
        return ref.set(d);
      }).catch(function () {});
    };
    if (ok === '1' && navigator.geolocation) navigator.geolocation.getCurrentPosition(function (p) { write({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5), acc: Math.round(p.coords.accuracy || 0), at: Date.now() }); }, function () { write(null); }, { enableHighAccuracy: false, maximumAge: 120000, timeout: 20000 });
    else write(null);
  }
  /* Le message clair, une seule fois : la personne sait ce qui est noté, et choisit pour sa position. */
  var asked = 0;
  function askConsent() {
    if (!tracked() || consent() || asked > 6) return;
    if (document.querySelector('.sheet-bg') || document.getElementById('suLock')) { asked++; return setTimeout(askConsent, 30000); }
    asked = 99;
    A().sheet('<h2>Suivi pendant le travail</h2><p>Entre 9 h et 20 h, le logiciel note l\'heure où vous l\'utilisez : c\'est votre présence.</p>' +
      '<p>Si vous acceptez, il note aussi votre position, seulement quand le logiciel est ouvert sur votre téléphone.</p>' +
      '<p class="small muted">Seuls le gérant et les propriétaires voient ces informations. Vous pouvez changer d\'avis dans « Mon compte ».</p>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:14px"><button class="btn" id="svYes">J\'accepte de partager ma position</button><button class="btn ghost" id="svNo">Non merci</button></div>', function (el, close) {
        el.querySelector('#svYes').onclick = function () { setConsent('1'); close(); beat(true); };
        el.querySelector('#svNo').onclick = function () { setConsent('0'); close(); beat(true); };
      });
  }
  /* Dans « Mon compte » : la personne revoit ce qui est noté et peut changer d'avis pour sa position. */
  function accountCard() {
    if (location.hash.indexOf('#/compte') !== 0) return;
    setTimeout(function () {
      if (!tracked() || document.getElementById('svAcc')) return; var m = document.querySelector('main .stack') || document.querySelector('main'); if (!m) return;
      var c = document.createElement('div'); c.className = 'card'; c.id = 'svAcc'; c.style.padding = '14px';
      var paint = function () {
        var on = consent() === '1';
        c.innerHTML = '<b>Suivi pendant le travail</b><div class="small muted" style="margin:4px 0 10px">Entre 9 h et 20 h, le logiciel note votre présence (l\'heure où vous l\'utilisez). Votre position est notée seulement si vous l\'acceptez, et seulement quand le logiciel est ouvert. Seuls le gérant et les propriétaires voient ces informations.</div>' +
          '<div class="row" style="gap:10px;align-items:center;flex-wrap:wrap"><span class="badge' + (on ? '' : ' grey') + '">Position : ' + (on ? 'partagée' : 'non partagée') + '</span><button type="button" class="btn sm ghost" id="svAccB">' + (on ? 'Ne plus partager ma position' : 'Partager ma position') + '</button></div>';
        c.querySelector('#svAccB').onclick = function () { setConsent(on ? '0' : '1'); paint(); beat(true); };
      };
      paint(); m.appendChild(c);
    }, 500);
  }
  window.addEventListener('hashchange', accountCard);
  setInterval(function () { beat(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') beat(); });
  (function () {
    var n = 0, iv = setInterval(function () {
      if (++n > 180) return clearInterval(iv);
      var a = A(); if (!a || !a.S || !a.S.user || !document.getElementById('lay')) return;
      clearInterval(iv); if (tracked()) { beat(true); setTimeout(askConsent, 5000); accountCard(); }
    }, 1000);
  })();

  /* ---------- 2. La page de suivi du gérant, dans chaque lieu d'activité ---------- */
  var AREAS = {
    atelier: { t: 'Suivi des ouvriers', roles: ['ouvrier', 'atelier'], who: 'ouvrier ou chef d\'atelier' },
    livraisons: { t: 'Suivi des livreurs', roles: ['livreur'], who: 'livreur' },
    ventes: { t: 'Suivi des vendeurs', roles: ['vendeur'], who: 'vendeur' },
    stock: { t: 'Suivi des magasiniers', roles: ['magasinier'], who: 'magasinier' },
    argent: { t: 'Suivi du comptable', roles: ['comptable'], who: 'comptable' }
  };
  var KIND = { vente: 'ventes', argent: 'argent', atelier: 'atelier', stock: 'stock', achat: 'achats', annulation: 'annulations', relance: 'relances', reglage: 'réglages', notes: 'notes', equipe: 'équipe' };
  function list(q) { var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }
  function soft(p) { return p.then(function (l) { return { l: l }; }, function (e) { return { l: [], err: (e && e.code) || 'erreur' }; }); }
  function atMs(x) { var t = x && x.at; return t && t.toMillis ? t.toMillis() : (+t || 0); }
  function mapUrl(p) { return 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lng; }

  window.SU_VIEWS.suivi = function (arg) {
    var a = A(), esc = a.esc, ar = AREAS[arg] ? arg : 'atelier', AR = AREAS[ar];
    if (!a.S.manager) { a.shell('suivi', '<div class="card"><div class="empty">Cette page est réservée au gérant.</div></div>'); return; }
    var per = 'jour', staff = null, D = null, token = 0, lastHtml = '';
    a.shell('suivi', '<div class="stack"><div class="head"><div><h1>' + AR.t + '</h1><div class="muted">Présence, position et travail de chaque personne, entre 9 h et 20 h. La position arrive seulement si la personne l\'a acceptée et quand elle a le logiciel ouvert.</div></div></div>' +
      '<div class="chips" id="svP"><button class="chip on" data-p="jour">Aujourd\'hui</button><button class="chip" data-p="hier">Hier</button><button class="chip" data-p="mois">Ce mois</button></div>' +
      '<div id="svL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var range = function () { var now = Date.now(), t = dk(now); if (per === 'jour') return [t, t]; if (per === 'hier') { var y = dk(now - 864e5); return [y, y]; } return [t.slice(0, 8) + '01', t]; };
    var people = function () { return (staff || []).filter(function (p) { return p.active !== false && AR.roles.indexOf(p.role) >= 0 && !(a.OWNERS || {})[p.id]; }).sort(function (x, y) { return String(x.name || x.id).localeCompare(String(y.name || y.id), 'fr'); }); };
    var kpi = function (t, v, sub) { return '<div class="card kpi sv-k"><div class="t">' + t + '</div><div class="v">' + v + '</div>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div>'; };
    /* Tout ce qu'on sait d'une personne sur la période choisie. */
    var facts = function (p) {
      var r = range(), t0 = dayStart(r[0]), t1 = dayStart(r[1]) + 864e5, now = Date.now(), f = { p: p };
      f.days = D.pres.l.filter(function (x) { return x.who === p.id; }).sort(function (x, y) { return x.day < y.day ? 1 : -1; });
      f.day = f.days[0] || null;
      f.pos = null; f.days.forEach(function (x) { if (x.pos && x.pos.at && (!f.pos || x.pos.at > f.pos.at)) f.pos = x.pos; });
      f.lines = D.jour.l.filter(function (x) { return x.by === p.id; });
      var by = {}; f.lines.forEach(function (x) { var k = KIND[x.type] || x.type || 'autres'; by[k] = (by[k] || 0) + 1; });
      f.kinds = Object.keys(by).sort(function (x, y) { return by[y] - by[x]; }).map(function (k) { return by[k] + ' ' + k; });
      f.now = per === 'jour' && f.day && now - (f.day.last || 0) < 12 * 60000;
      if (ar === 'ventes') { var s = D.x.l.filter(function (x) { return x.by === p.id && x.status !== 'annulee'; }); f.x = [['Ventes', s.length, a.fmt(s.reduce(function (t, x) { return t + (+x.total || 0); }, 0)) + ' F']]; }
      if (ar === 'livraisons') {
        var mm = D.x.l.filter(function (m) { return m.driver === p.id; }), cur = mm.filter(function (m) { return m.status === 'confiee' || m.status === 'enroute' || m.status === 'probleme'; }).length;
        var done = mm.filter(function (m) { return m.status === 'faite' && (m.doneAt || 0) >= t0 && (m.doneAt || 0) < t1; }).length, cash = mm.filter(function (m) { return m.status === 'faite' && (m.collected || 0) > 0 && !m.remitted; }).reduce(function (t, m) { return t + (m.collected || 0); }, 0);
        f.x = [['Missions faites', done, cur + ' en cours'], ['Argent à remettre', a.fmt(cash) + ' F', '']];
      }
      if (ar === 'atelier') {
        var names = (D.mech.l || []).filter(function (m) { return m.email === p.id; }).map(function (m) { return m.name; });
        var mine = D.x.l.filter(function (rp) { if (!names.length) return false; if (rp.lead && names.indexOf(rp.lead.name) >= 0) return true; return (rp.parts || []).concat(rp.labor || []).some(function (x) { return (x.mech || []).some(function (n) { return names.indexOf(n) >= 0; }); }); });
        var open = mine.filter(function (rp) { return rp.status !== 'facturee' && rp.status !== 'annulee'; }).length, fin = mine.filter(function (rp) { return rp.status === 'facturee' && (rp.closedAt || 0) >= t0 && (rp.closedAt || 0) < t1; }).length;
        f.x = [['Véhicules en cours', names.length ? open : '—', names.length ? fin + ' terminé(s)' : 'pas encore relié à un intervenant']];
      }
      return f;
    };
    var card = function (f) {
      var p = f.p, d = f.day, month = per === 'mois', role = (a.ROLES[p.role] || {}).label || p.role || '';
      var st = per !== 'jour' ? '' : f.now ? '<span class="badge">Dans le logiciel</span>' : d ? '<span class="badge grey">Vu à ' + esc(hm(d.last)) + '</span>' : '<span class="badge warn">Pas vu aujourd\'hui</span>';
      var pres = month ? kpi('Présence', f.days.length + ' jour' + (f.days.length > 1 ? 's' : ''), 'vu dans le logiciel') : kpi('Présence', d ? esc(hm(d.first)) + ' → ' + esc(hm(d.last)) : 'Pas vu', d ? 'arrivée → dernier signe' : '');
      var geo = d && d.geo === '0' ? 'refusée par la personne' : 'pas partagée';
      var pos = f.pos ? kpi('Position', '<a target="_blank" rel="noopener" href="' + mapUrl(f.pos) + '">Voir la carte</a>', 'vue ' + (month ? esc(frDay(dk(f.pos.at))) + ' ' : '') + 'à ' + esc(hm(f.pos.at)) + (f.pos.acc ? ' · à ' + f.pos.acc + ' m près' : '')) : kpi('Position', '—', geo);
      var work = kpi('Travail noté', f.lines.length, f.lines.length ? esc(f.kinds.slice(0, 3).join(' · ')) : 'rien dans le journal');
      var extra = (f.x || []).map(function (k) { return kpi(k[0], k[1], esc(k[2] || '')); }).join('');
      return '<div class="card sv-c"><div class="item"><span class="avatar">' + esc(String(p.name || '?').slice(0, 2).toUpperCase()) + '</span><div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">' + esc(p.name || p.id) + '</b><div class="small muted">' + esc(role) + (p.site ? ' · ' + esc(p.site) : '') + '</div></div>' + st + '</div>' +
        '<div class="grid4 sv-g">' + pres + pos + work + extra + '</div><div class="sv-f"><button type="button" class="btn sm ghost" data-e="' + esc(p.id) + '">Voir le détail</button></div></div>';
    };
    var draw = function () {
      var el = document.getElementById('svL'); if (!el || !D) return;
      var l = people(), html;
      if (!l.length) html = '<div class="card"><div class="empty">Aucun ' + AR.who + ' dans l\'équipe. Dans Équipe, « Inviter une personne » et choisissez cette tâche.</div></div>';
      else {
        var F = l.map(facts), seen = F.filter(function (f) { return f.days.length; }).length, warn = [];
        if (D.pres.err) warn.push('La présence et la position ne sont pas encore lisibles (' + D.pres.err + ').');
        if (D.jour.err) warn.push('Le journal n\'est pas lisible (' + D.jour.err + ').');
        if (D.jour.l.length >= 3000) warn.push('Beaucoup d\'actions sur cette période : seules les 3 000 dernières sont comptées.');
        html = '<div class="small muted sv-s">' + l.length + ' personne' + (l.length > 1 ? 's' : '') + ' · ' + seen + ' vue' + (seen > 1 ? 's' : '') + ' dans le logiciel ' + (per === 'jour' ? 'aujourd\'hui' : per === 'hier' ? 'hier' : 'ce mois') + '</div>' +
          (warn.length ? '<div class="note" style="display:block">' + esc(warn.join(' ')) + '</div>' : '') + '<div class="stack">' + F.map(card).join('') + '</div>';
      }
      if (html === lastHtml) return; lastHtml = html; el.innerHTML = html;
      el.querySelectorAll('[data-e]').forEach(function (b) { b.onclick = function () { var p = l.filter(function (x) { return x.id === b.dataset.e; })[0]; if (p) detail(facts(p)); }; });
    };
    var detail = function (f) {
      var p = f.p, pos = f.pos, month = per === 'mois';
      var days = f.days.length ? '<div class="card list">' + f.days.map(function (x) { return '<div class="item"><span class="grow">' + esc(frDay(x.day)) + '</span><b>' + esc(hm(x.first)) + ' → ' + esc(hm(x.last)) + '</b></div>'; }).join('') + '</div>' : '<div class="small muted">Pas vu dans le logiciel sur cette période.</div>';
      var map = pos ? '<div class="small muted" style="margin:10px 0 6px">Dernière position : ' + esc(frDay(dk(pos.at))) + ' à ' + esc(hm(pos.at)) + (pos.acc ? ' · à ' + pos.acc + ' m près' : '') + ' · <a target="_blank" rel="noopener" href="' + mapUrl(pos) + '">Ouvrir la carte</a></div>' +
        '<iframe title="Position" loading="lazy" style="width:100%;height:220px;border:0;border-radius:10px" src="https://www.openstreetmap.org/export/embed.html?bbox=' + (pos.lng - 0.01) + ',' + (pos.lat - 0.006) + ',' + (pos.lng + 0.01) + ',' + (pos.lat + 0.006) + '&layer=mapnik&marker=' + pos.lat + ',' + pos.lng + '"></iframe>'
        : '<div class="small muted" style="margin-top:10px">Pas de position sur cette période : la personne ne l\'a pas acceptée, ou elle n\'a pas ouvert le logiciel sur son téléphone.</div>';
      var lines = f.lines.length ? '<div class="card list">' + f.lines.slice(0, 150).map(function (x) { var t = atMs(x); return '<div class="item"><span class="small muted sv-h">' + (t ? (month ? esc(frDay(dk(t))) + ' ' : '') + esc(hm(t)) : '') + '</span><span class="grow">' + esc(x.text || '') + '</span></div>'; }).join('') + '</div>' + (f.lines.length > 150 ? '<div class="small muted">Les 150 dernières actions sur ' + f.lines.length + '.</div>' : '') : '<div class="small muted">Rien dans le journal sur cette période.</div>';
      a.sheet('<h2>' + esc(p.name || p.id) + '</h2><div class="small muted" style="margin-bottom:8px">' + (per === 'jour' ? 'Aujourd\'hui' : per === 'hier' ? 'Hier' : 'Ce mois') + '</div>' +
        '<h3 class="sv-t">Présence</h3>' + days + '<h3 class="sv-t">Position</h3>' + map + '<h3 class="sv-t">Travail noté dans le journal</h3>' + lines, function () {});
    };
    var load = function (quiet) {
      var my = ++token, r = range(), t0 = dayStart(r[0]), t1 = dayStart(r[1]) + 864e5, db = a.db, T = firebase.firestore.Timestamp, el = document.getElementById('svL');
      if (!quiet && el) { lastHtml = ''; el.innerHTML = '<div class="card"><div class="empty">Chargement…</div></div>'; }
      var qs = [
        staff ? Promise.resolve(staff) : db.collection('staff').get().then(function (q) { staff = list(q).map(function (x) { x.id = String(x.id); return x; }); return staff; }),
        soft(db.collection('presence').where('day', '>=', r[0]).where('day', '<=', r[1]).get().then(list)),
        soft(db.collection('journal').where('at', '>=', T.fromMillis(t0)).where('at', '<', T.fromMillis(t1)).orderBy('at', 'desc').limit(3000).get().then(list)),
        ar === 'ventes' ? soft(db.collection('sales').where('day', '>=', r[0]).where('day', '<=', r[1]).get().then(list)) : ar === 'livraisons' ? soft(db.collection('deliveries').orderBy('createdAt', 'desc').limit(600).get().then(list)) : ar === 'atelier' ? soft(db.collection('repairs').orderBy('createdAt', 'desc').limit(500).get().then(list)) : Promise.resolve({ l: [] }),
        ar === 'atelier' ? soft(db.collection('mechanics').get().then(list)) : Promise.resolve({ l: [] })
      ];
      Promise.all(qs).then(function (res) { if (my !== token) return; D = { pres: res[1], jour: res[2], x: res[3], mech: res[4] }; draw(); })
        .catch(function (e) { if (my !== token || quiet) return; var el2 = document.getElementById('svL'); if (el2) el2.innerHTML = '<div class="card"><div class="empty">Le suivi ne se charge pas (' + esc((e && e.code) || 'erreur') + '). Vérifiez la connexion puis rouvrez la page.</div></div>'; });
    };
    document.getElementById('svP').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b || b.dataset.p === per) return; per = b.dataset.p; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); load(); };
    load();
    /* Aujourd'hui : la page se met à jour toute seule toutes les 2 minutes (sans clignoter). */
    var myL = document.getElementById('svL'), iv = setInterval(function () { if (!myL || !myL.isConnected) return clearInterval(iv); if (per === 'jour' && !document.hidden && !document.querySelector('.sheet-bg')) load(true); }, 120000);
  };
})();
