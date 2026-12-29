/* Gestion SU — module Livraisons : les missions des livreurs (aller livrer ou aller récupérer).
   - Le gérant crée une mission (ou « Confier à un livreur » depuis une commande), choisit le livreur, le montant à encaisser.
   - Le livreur voit seulement SES missions : « Je pars » → « C'est fait » (montant reçu) ou « Un problème ».
     Pendant « En route », son téléphone envoie sa position (s'il l'accepte), seulement quand le logiciel est ouvert.
   - Page « Livreurs » : chaque livreur, ses missions en cours, faites, l'argent reçu pas encore remis, sa dernière position.
   Données : « deliveries » (missions, jamais effacées : on annule avec un motif), « driverPos » (dernière position de chaque livreur).
   Les règles de la base disent la même chose : le livreur ne lit et ne change que ses missions, et seulement leur avancement. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var TY = { livrer: 'Livrer', recuperer: 'Récupérer' };
  var ST = { confiee: 'Confiée', enroute: 'En route', faite: 'Faite', probleme: 'Problème', annulee: 'Annulée' };
  var MODES = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', rien: 'Rien reçu' };
  var st = { f: 'cours', drv: '', q: '' };
  var DK = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' });
  function today() { return DK.format(new Date()); }
  function dayOf(ms) { return ms ? DK.format(new Date(ms)) : ''; }
  function hm(ms) { return ms ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)) : ''; }
  function frD(ms) { return ms ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit' }).format(new Date(ms)) + ' ' + hm(ms) : ''; }
  function me() { return A().S.email; }
  function isLiv() { var a = A(); return !!a && !a.S.owner && !!a.S.staff && a.S.staff.role === 'livreur'; }
  function boss() { var a = A(); return !!a && !!a.S.manager; }
  function phoneWa(p) { var d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d; }
  function prettyP(p) { var d = String(p || '').replace(/\D/g, ''); if (d.length === 12 && d.indexOf('221') === 0) d = d.slice(3); return d.length === 9 ? d.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4') : String(p || ''); }
  function stBadge(s) { return '<span class="badge' + (s === 'probleme' || s === 'annulee' ? ' warn' : s === 'faite' ? ' grey' : s === 'enroute' ? ' auto' : '') + '">' + (ST[s] || s) + '</span>'; }
  function inCourse(m) { return m.status === 'confiee' || m.status === 'enroute' || m.status === 'probleme'; }
  function owes(m) { return m.status === 'faite' && (m.collected || 0) > 0 && !m.remitted; }
  function hist(s, extra) { return firebase.firestore.FieldValue.arrayUnion(Object.assign({ st: s, at: Date.now(), by: me() }, extra || {})); }

  /* ---------- Données : une seule lecture en direct, partagée ---------- */
  var M = [], mSubs = [], mLive = null, D = [], P = {};
  function watchMissions(cb) {
    mSubs.push(cb);
    if (!mLive) {
      var a = A(), q = isLiv() ? a.db.collection('deliveries').where('driver', '==', me()).limit(300) : a.db.collection('deliveries').orderBy('createdAt', 'desc').limit(600);
      mLive = q.onSnapshot(function (s) { M = []; s.forEach(function (d) { var x = d.data(); x.id = d.id; M.push(x); }); M.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); }); mSubs.slice().forEach(function (f) { try { f(M); } catch (e) {} }); },
        function () { mSubs.slice().forEach(function (f) { try { f(null); } catch (e) {} }); mLive = null; });
    } else setTimeout(function () { cb(M); }, 0);
    return function () { mSubs = mSubs.filter(function (f) { return f !== cb; }); };
  }
  /* Les livreurs de l'équipe (le gérant lit la liste du personnel). */
  var dP = null;
  function drivers() {
    if (dP) return dP; var a = A();
    dP = a.db.collection('staff').get().then(function (q) { D = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; if (x.role === 'livreur' && x.active !== false) D.push(x); }); D.sort(function (x, y) { return String(x.name || x.id).localeCompare(String(y.name || y.id), 'fr'); }); return D; }).catch(function () { dP = null; return []; });
    setTimeout(function () { dP = null; }, 120000); return dP;
  }
  function dName(id) { var d = D.filter(function (x) { return x.id === id; })[0]; return d ? (d.name || prettyP(d.id)) : prettyP(id); }

  /* ---------- Liste des missions ---------- */
  window.SU_VIEWS.livraisons = function (arg) {
    if (arg === 'livreurs') return boss() ? viewDrivers() : (location.hash = '#/livraisons');
    var a = A(), esc = a.esc, L = isLiv();
    if (L && st.f !== 'faites') st.f = 'cours';
    a.shell('livraisons', '<div class="stack"><div class="head"><div><h1>' + (L ? 'Mes livraisons' : 'Livraisons') + '</h1><div class="muted">' + (L ? 'Vos missions : aller livrer ou aller récupérer. Appuyez sur une mission pour avancer.' : 'Les missions des livreurs : aller livrer ou aller récupérer, qui, quand, et l\'argent reçu.') + '</div></div>' +
      (boss() ? '<div class="row" style="gap:8px"><a class="btn ghost" href="#/livraisons/livreurs">Livreurs</a><button class="btn" id="lvNew">+ Mission</button></div>' : '') + '</div>' +
      '<div class="grid4" id="lvK"></div>' +
      '<label class="search">' + a.I.search + '<input id="lvQ" type="search" placeholder="Numéro, client, lieu, livreur…" aria-label="Chercher une mission" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="lvF"></div>' + (boss() ? '<select class="input sm-input" id="lvD" style="width:auto;max-width:260px"><option value="">Tous les livreurs</option></select>' : '') +
      '<div class="card list" id="lvL"><div class="empty">Chargement…</div></div></div>');
    var draw = function () {
      var el = document.getElementById('lvL'); if (!el) return;
      var F = window.SU_FIND || {}, q = st.q.trim().toLowerCase(), QR = F.qDate ? F.qDate(q) : null; if (QR) q = '';
      var base = M.filter(function (m) { return (!st.drv || m.driver === st.drv) && (!F.dateOk || F.dateOk('livraisons', [m.createdAt, m.doneAt], QR)) && (!q || [m.no, m.name, m.phone, m.place, m.what, m.orderNo, m.driverName].join(' ').toLowerCase().indexOf(q) >= 0); });
      var c = { cours: base.filter(inCourse).length, faites: base.filter(function (m) { return m.status === 'faite'; }).length, argent: base.filter(owes).length, annulees: base.filter(function (m) { return m.status === 'annulee'; }).length, toutes: base.length };
      var chips = [['cours', 'En cours'], ['faites', 'Faites']].concat(L ? [] : [['argent', 'Argent à remettre'], ['annulees', 'Annulées'], ['toutes', 'Toutes']]);
      document.getElementById('lvF').innerHTML = chips.map(function (x) { return '<button class="chip' + (st.f === x[0] ? ' on' : '') + '" data-f="' + x[0] + '">' + x[1] + (c[x[0]] ? ' · ' + c[x[0]] : '') + '</button>'; }).join('');
      var t = today(), doneT = base.filter(function (m) { return m.status === 'faite' && dayOf(m.doneAt) === t; }), cash = base.filter(owes).reduce(function (s, m) { return s + (m.collected || 0); }, 0);
      document.getElementById('lvK').innerHTML = kpi('En cours', a.fmt(c.cours), c.cours ? 'warn' : 'ok', base.filter(function (m) { return m.status === 'enroute'; }).length + ' en route') + kpi('Faites aujourd\'hui', a.fmt(doneT.length), 'ok', doneT.filter(function (m) { return m.type === 'recuperer'; }).length + ' récupération(s)') +
        kpi(L ? 'Argent à remettre' : 'Argent chez les livreurs', a.fmt(cash) + ' F', cash ? 'warn' : 'ok', 'reçu des clients, pas encore remis');
      var rows = base.filter(function (m) { return st.f === 'cours' ? inCourse(m) : st.f === 'faites' ? m.status === 'faite' : st.f === 'argent' ? owes(m) : st.f === 'annulees' ? m.status === 'annulee' : true; });
      if (st.f === 'cours') rows.sort(function (x, y) { return (x.status === 'enroute' ? 0 : 1) - (y.status === 'enroute' ? 0 : 1) || (y.createdAt || 0) - (x.createdAt || 0); });
      el.innerHTML = rows.length ? rows.slice(0, 300).map(function (m) { return row(m); }).join('') : '<div class="empty">' + (M.length ? 'Aucune mission pour ce choix.' : L ? 'Aucune mission pour vous pour le moment.' : 'Aucune mission. Appuyez sur « + Mission », ou ouvrez une commande et « Confier à un livreur ».') + '</div>';
      el.querySelectorAll('[data-m]').forEach(function (b) { b.onclick = function () { openMission(b.dataset.m); }; });
    };
    var row = function (m) {
      return '<button type="button" class="item" data-m="' + esc(m.id) + '" style="width:100%;text-align:left;align-items:flex-start;background:none;border:0;border-bottom:1px solid var(--trait2);cursor:pointer"><div class="grow"><div class="row" style="gap:6px;flex-wrap:wrap"><b>' + esc(m.no || 'Mission') + '</b><span class="badge ' + (m.type === 'recuperer' ? 'grey' : 'auto') + '">' + esc(TY[m.type] || m.type) + '</span>' + stBadge(m.status) + (owes(m) ? '<span class="badge warn">' + a.fmt(m.collected) + ' F à remettre</span>' : '') + '</div>' +
        '<div class="small" style="margin-top:3px">' + esc([m.name, m.place].filter(Boolean).join(' · ')) + '</div><div class="small muted">' + esc([m.what, isLiv() ? '' : 'Livreur : ' + (m.driverName || dName(m.driver)), m.toCollect ? 'à encaisser ' + a.fmt(m.toCollect) + ' F' : '', m.status === 'faite' ? 'faite ' + frD(m.doneAt) : m.status === 'enroute' ? 'partie à ' + hm(m.startAt) : 'confiée ' + frD(m.createdAt)].filter(Boolean).join(' · ')) + '</div></div></button>';
    };
    var kpi = function (t, v, cls, sub) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v ' + cls + '">' + v + '</div><div class="small muted">' + sub + '</div></div>'; };
    document.getElementById('lvQ').oninput = function () { st.q = this.value; draw(); };
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('lvQ', 'livraisons', draw);
    document.getElementById('lvF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; st.f = b.dataset.f; draw(); };
    var nb = document.getElementById('lvNew'); if (nb) nb.onclick = function () { newMission(); };
    var sd = document.getElementById('lvD'); if (sd) { drivers().then(function (l) { sd.innerHTML = '<option value="">Tous les livreurs</option>' + l.map(function (d) { return '<option value="' + esc(d.id) + '"' + (st.drv === d.id ? ' selected' : '') + '>' + esc(d.name || prettyP(d.id)) + '</option>'; }).join(''); draw(); }); sd.onchange = function () { st.drv = this.value; draw(); }; }
    a.sub(watchMissions(function (l) { if (l === null) { var el = document.getElementById('lvL'); if (el) el.innerHTML = '<div class="empty">Lecture refusée. Les règles de la base doivent être publiées.</div>'; return; } draw(); }));
  };

  /* ---------- Une mission ---------- */
  function openMission(id) {
    var a = A(), esc = a.esc, m = M.filter(function (x) { return x.id === id; })[0]; if (!m) return;
    var wa = phoneWa(m.phone), L = isLiv(), mine = L && m.driver === me();
    var h = (m.history || []).map(function (x) { return '<div class="item"><span class="time">' + esc(frD(x.at)) + '</span><span class="grow small">' + esc(ST[x.st] || x.st) + (x.note ? ' · ' + esc(x.note) : '') + (x.amount != null ? ' · ' + a.fmt(x.amount) + ' F' : '') + '</span></div>'; }).join('');
    var btn = '';
    if (mine && m.status === 'confiee') btn += '<button class="btn full" data-do="go">Je pars</button>';
    if (mine && m.status === 'enroute') btn += '<button class="btn full" data-do="done">C\'est fait (' + (m.type === 'recuperer' ? 'récupéré' : 'livré') + ')</button><button class="btn ghost full" data-do="pb">Un problème</button>';
    if (mine && m.status === 'probleme') btn += '<button class="btn full" data-do="go">Je repars</button>';
    if (boss() && inCourse(m)) btn += '<button class="btn ghost full" data-do="drv">Changer de livreur</button><button class="btn ghost danger full" data-do="x">Annuler la mission</button>';
    if (boss() && owes(m)) btn += '<button class="btn full" data-do="cash">Argent reçu du livreur (' + a.fmt(m.collected) + ' F)</button>';
    a.sheet('<h2>' + esc(m.no || 'Mission') + ' · ' + esc(TY[m.type] || '') + '</h2><div class="row" style="gap:6px">' + stBadge(m.status) + (m.orderNo ? '<span class="badge grey">Commande ' + esc(m.orderNo) + '</span>' : '') + '</div>' +
      '<div class="card list" style="margin-top:10px"><div class="item"><div class="grow"><b>' + esc(m.name || '—') + '</b><div class="small muted">' + esc(prettyP(m.phone)) + '</div>' + (m.place ? '<div class="small">' + esc(m.place) + '</div>' : '') + '</div>' +
      (wa ? '<a class="btn sm wa" href="https://wa.me/' + wa + '" target="_blank" rel="noopener">WhatsApp</a><a class="btn sm ghost" href="tel:+' + wa + '">Appeler</a>' : '') + '</div>' +
      (m.place ? '<div class="item"><span class="grow small muted">Trouver le lieu</span><a class="btn sm ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(m.place) + '">Carte</a></div>' : '') +
      (m.what ? '<div class="item"><span class="grow">' + esc(m.what) + '</span></div>' : '') +
      '<div class="item"><span class="grow muted">À encaisser</span><b>' + a.fmt(m.toCollect || 0) + ' F</b></div>' +
      (m.status === 'faite' ? '<div class="item"><span class="grow muted">Reçu du client</span><b>' + a.fmt(m.collected || 0) + ' F' + (m.collectMode ? ' · ' + esc(MODES[m.collectMode] || m.collectMode) : '') + '</b></div><div class="item"><span class="grow muted">Remis à la caisse</span><b>' + (m.remitted ? 'oui · ' + esc(frD(m.remittedAt)) : (m.collected ? 'pas encore' : '—')) + '</b></div>' : '') +
      (!L ? '<div class="item"><span class="grow muted">Livreur</span><b>' + esc(m.driverName || dName(m.driver)) + '</b></div>' : '') + '</div>' +
      (m.note ? '<div class="note">' + esc(m.note) + '</div>' : '') + (m.problem && m.status === 'probleme' ? '<div class="note warn">Problème : ' + esc(m.problem) + '</div>' : '') +
      (h ? '<div class="label">Suivi</div><div class="card list">' + h + '</div>' : '') + btn +
      (mine && m.status === 'enroute' ? '<div class="small muted" style="text-align:center">Votre position est envoyée au gérant tant que la mission est « En route » et que le logiciel reste ouvert.</div>' : ''),
      function (el, close) {
        el.querySelectorAll('[data-do]').forEach(function (b) { b.onclick = function () {
          var d = b.dataset.do, ref = a.db.collection('deliveries').doc(m.id);
          if (d === 'go') { b.disabled = true; askGeo(); return ref.update({ status: 'enroute', startAt: Date.now(), updatedAt: Date.now(), history: hist('enroute') }).then(function () { a.log('vente', a.myName() + ' part pour la mission ' + m.no); close(); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }
          if (d === 'done') { close(); return doneSheet(m); }
          if (d === 'pb') { close(); return noteSheet('Un problème', 'Expliquez le problème (client absent, adresse introuvable…)', function (t) { return ref.update({ status: 'probleme', problem: t, updatedAt: Date.now(), history: hist('probleme', { note: t }) }).then(function () { a.log('vente', a.myName() + ' : problème sur ' + m.no + ' : ' + t); }); }); }
          if (d === 'x') { close(); return noteSheet('Annuler la mission', 'Pourquoi ?', function (t) { return ref.update({ status: 'annulee', cancelReason: t, updatedAt: Date.now(), history: hist('annulee', { note: t }) }).then(function () { a.log('annulation', a.myName() + ' a annulé la mission ' + m.no + ' : ' + t); }); }); }
          if (d === 'drv') { close(); return pickDriver(m.driver, function (dr) { return ref.update({ driver: dr.id, driverName: dr.name || prettyP(dr.id), updatedAt: Date.now(), history: hist(m.status, { note: 'confiée à ' + (dr.name || prettyP(dr.id)) }) }).then(function () { a.log('vente', a.myName() + ' a confié ' + m.no + ' à ' + (dr.name || dr.id)); }); }); }
          if (d === 'cash') { b.disabled = true; return ref.update({ remitted: true, remittedAt: Date.now(), remittedBy: me(), updatedAt: Date.now() }).then(function () { a.log('argent', a.myName() + ' a reçu ' + a.fmt(m.collected) + ' F du livreur ' + (m.driverName || '') + ' (' + m.no + ')'); a.toast('Argent reçu noté'); close(); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }
        }; });
      });
  }
  function noteSheet(title, hint, save) {
    var a = A();
    a.sheet('<h2>' + title + '</h2><label class="field"><span>' + hint + '</span><textarea class="input" id="nT" rows="3" maxlength="300" style="height:auto;padding:10px 12px"></textarea></label><button class="btn full" id="nOk">Enregistrer</button>', function (el, close) {
      el.querySelector('#nOk').onclick = function () { var t = el.querySelector('#nT').value.trim(); if (t.length < 3) return a.toast('Écrivez quelques mots'); this.disabled = true; var b = this; save(t).then(close).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
    });
  }
  /* Le livreur termine : ce qu'il a reçu du client (déjà rempli avec le montant à encaisser). */
  function doneSheet(m) {
    var a = A(), esc = a.esc;
    a.sheet('<h2>' + (m.type === 'recuperer' ? 'Récupéré' : 'Livré') + ' · ' + esc(m.no) + '</h2>' +
      '<label class="field"><span>Argent reçu du client (F)</span><input class="input" id="dA" type="number" inputmode="numeric" min="0" value="' + (m.toCollect || 0) + '"></label>' +
      '<div class="field"><span>Comment ?</span><div class="chips" data-liste="1" id="dM">' + Object.keys(MODES).map(function (k, i) { return '<button type="button" class="chip' + ((m.toCollect ? k === 'especes' : k === 'rien') ? ' on' : '') + '" data-k="' + k + '">' + MODES[k] + '</button>'; }).join('') + '</div></div>' +
      '<button class="btn full" id="dOk">Enregistrer</button>', function (el, close) {
        var mode = m.toCollect ? 'especes' : 'rien';
        el.querySelector('#dM').onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; mode = b.dataset.k; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); if (mode === 'rien') el.querySelector('#dA').value = 0; };
        el.querySelector('#dOk').onclick = function () {
          var am = Math.max(0, Math.round(+el.querySelector('#dA').value || 0)); if (mode === 'rien') am = 0; var b = this; b.disabled = true;
          a.db.collection('deliveries').doc(m.id).update({ status: 'faite', doneAt: Date.now(), collected: am, collectMode: mode, updatedAt: Date.now(), history: hist('faite', { amount: am }) }).then(function () {
            a.log('vente', a.myName() + ' : mission ' + m.no + ' faite' + (am ? ', reçu ' + a.fmt(am) + ' F (' + MODES[mode] + ')' : ''));
            /* Commande du site : elle passe « Livrée » (si elle était « Prête »). */
            if (m.orderId && m.type === 'livrer') { var bt = a.db.batch(); bt.update(a.db.collection('orders').doc(m.orderId), { status: 'livree', statusAt: Date.now(), statusBy: me(), history: firebase.firestore.FieldValue.arrayUnion({ st: 'livree', at: Date.now(), by: me() }) }); if (m.orderNo) bt.update(a.db.collection('track').doc(m.orderNo), { status: 'livree' }); bt.commit().catch(function () {}); }
            stopGeoSoon(); close(); a.toast('Mission faite');
          }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function pickDriver(cur, done) {
    var a = A(), esc = a.esc;
    drivers().then(function (l) {
      if (!l.length) return a.toast('Aucun livreur dans l\'équipe. Invitez-en un (tâche « Livreur ») dans Équipe.');
      a.sheet('<h2>Choisir le livreur</h2><div class="card list">' + l.map(function (d) { return '<button type="button" class="item" data-d="' + esc(d.id) + '" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><span class="grow"><b>' + esc(d.name || prettyP(d.id)) + '</b><div class="small muted">' + esc(prettyP(d.id)) + (d.site ? ' · ' + esc(d.site) : '') + '</div></span>' + (d.id === cur ? '<span class="badge">actuel</span>' : '') + '</button>'; }).join('') + '</div>', function (el, close) {
        el.querySelectorAll('[data-d]').forEach(function (b) { b.onclick = function () { var d = l.filter(function (x) { return x.id === b.dataset.d; })[0]; close(); done(d).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }; });
      });
    });
  }

  /* ---------- Nouvelle mission (gérant) ; pre = { order } depuis une commande ---------- */
  function newMission(pre) {
    var a = A(), esc = a.esc, o = (pre && pre.order) || null;
    drivers().then(function (l) {
      var toC = o && o.status !== 'payee' && !o.paidWith && (o.pay === 'livraison' || o.pay === 'especes') ? Math.round(o.total || 0) : 0;
      a.sheet('<h2>Nouvelle mission</h2>' + (o ? '<div class="small muted">Commande ' + esc(o.no) + '</div>' : '') +
        '<div class="field"><span>Le livreur doit</span><div class="chips" data-liste="1" id="mT"><button type="button" class="chip on" data-t="livrer">Aller livrer</button><button type="button" class="chip" data-t="recuperer">Aller récupérer</button></div></div>' +
        '<label class="field"><span>Livreur *</span><select class="input" id="mD"><option value="">— Choisir —</option>' + l.map(function (d) { return '<option value="' + esc(d.id) + '">' + esc(d.name || prettyP(d.id)) + '</option>'; }).join('') + '</select>' + (l.length ? '' : '<span class="small" style="color:var(--orange)">Aucun livreur : invitez-en un dans Équipe (tâche « Livreur »).</span>') + '</label>' +
        '<div class="grid2f"><label class="field"><span id="mNl">Client *</span><input class="input" id="mN" maxlength="80" value="' + esc(o ? o.name : '') + '"></label><label class="field"><span>Téléphone</span><input class="input" id="mP" inputmode="tel" maxlength="25" value="' + esc(o ? o.phone : '') + '"></label></div>' +
        '<label class="field"><span>Lieu (adresse, quartier, repère) *</span><input class="input" id="mL" maxlength="200" value="' + esc(o ? [o.address, o.zone].filter(Boolean).join(' · ') : '') + '"></label>' +
        '<label class="field"><span id="mWl">Quoi livrer *</span><input class="input" id="mW" maxlength="200" value="' + esc(o ? (o.items || []).map(function (it) { return it.name + ' × ' + it.qty; }).join(', ').slice(0, 200) : '') + '"></label>' +
        '<label class="field"><span>Argent à encaisser chez le client (F)</span><input class="input" id="mA" type="number" inputmode="numeric" min="0" value="' + toC + '"></label>' +
        '<label class="field"><span>Note pour le livreur (facultatif)</span><input class="input" id="mO" maxlength="200"></label>' +
        '<button class="btn full" id="mOk">Confier la mission</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, type = 'livrer', busy = false;
          $('mT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; type = b.dataset.t; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); $('mNl').textContent = type === 'recuperer' ? 'Chez qui (fournisseur, client…) *' : 'Client *'; $('mWl').textContent = type === 'recuperer' ? 'Quoi récupérer *' : 'Quoi livrer *'; };
          $('mOk').onclick = function () {
            var dr = l.filter(function (d) { return d.id === $('mD').value; })[0], d = { type: type, name: $('mN').value.trim(), phone: $('mP').value.trim(), place: $('mL').value.trim(), what: $('mW').value.trim(), toCollect: Math.max(0, Math.round(+$('mA').value || 0)), note: $('mO').value.trim() };
            if (!dr) return a.toast('Choisissez le livreur'); if (d.name.length < 2) return a.toast('Écrivez le nom'); if (d.place.length < 2) return a.toast('Écrivez le lieu'); if (d.what.length < 2) return a.toast('Écrivez quoi ' + (type === 'recuperer' ? 'récupérer' : 'livrer'));
            if (busy) return; busy = true;
            (window.SU_NEXTNO ? window.SU_NEXTNO('LV', 'livraisons-' + new Date().getFullYear()) : Promise.resolve('LV' + Date.now())).then(function (no) {
              var x = Object.assign(d, { no: no, driver: dr.id, driverName: dr.name || prettyP(dr.id), status: 'confiee', createdAt: Date.now(), updatedAt: Date.now(), by: me(), byName: a.myName(), history: [{ st: 'confiee', at: Date.now(), by: me(), note: 'confiée à ' + (dr.name || prettyP(dr.id)) }] });
              if (o) { x.orderId = o.id; x.orderNo = o.no; }
              return a.db.collection('deliveries').add(x).then(function () {
                a.log('vente', a.myName() + ' a confié la mission ' + no + ' (' + TY[type] + ') à ' + x.driverName);
                close(); sendToDriver(x, dr);
              });
            }).catch(function (e) { busy = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    });
  }
  /* Prévenir le livreur sur WhatsApp (il voit aussi la mission dans son logiciel). */
  function sendToDriver(x, dr) {
    var a = A(), wa = phoneWa(dr.id.indexOf('@') < 0 ? dr.id : dr.phone);
    var txt = 'Mission ' + x.no + ' : ' + (x.type === 'recuperer' ? 'aller récupérer' : 'aller livrer') + ' ' + x.what + '\nChez : ' + x.name + (x.phone ? ' (' + x.phone + ')' : '') + '\nLieu : ' + x.place + (x.toCollect ? '\nÀ encaisser : ' + a.fmt(x.toCollect) + ' F' : '') + (x.note ? '\nNote : ' + x.note : '') + '\n\nOuvrez « Mes livraisons » dans le logiciel et appuyez sur « Je pars ». Que Dieu vous guide en route.';
    a.sheet('<h2>Mission confiée</h2><p class="muted" style="margin:0">' + a.esc(x.no) + ' est dans le logiciel de ' + a.esc(x.driverName) + '. Le prévenir aussi sur WhatsApp ?</p>' +
      (wa ? '<a class="btn full wa" target="_blank" rel="noopener" href="https://wa.me/' + wa + '?text=' + encodeURIComponent(txt) + '">Envoyer sur WhatsApp</a>' : '<div class="small muted">Pas de numéro de téléphone pour ce livreur.</div>'), function () {});
  }
  window.SU_LIV = { newMission: newMission };

  /* ---------- Page Livreurs (gérant) ---------- */
  function viewDrivers() {
    var a = A(), esc = a.esc;
    a.shell('livraisons', '<div class="stack"><a href="#/livraisons" class="small">‹ Livraisons</a><div class="head"><div><h1>Livreurs</h1><div class="muted">Chaque livreur : ses missions, l\'argent reçu, et sa dernière position (quand il est en route).</div></div><button class="btn" id="lvNew">+ Mission</button></div><div id="lvP"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    document.getElementById('lvNew').onclick = function () { newMission(); };
    var draw = function () {
      var el = document.getElementById('lvP'); if (!el) return;
      if (!D.length) { el.innerHTML = '<div class="card"><div class="empty">Aucun livreur dans l\'équipe. Dans Équipe, « Inviter une personne » et choisissez la tâche « Livreur ».</div></div>'; return; }
      var t = today(), w7 = Date.now() - 7 * 864e5;
      el.innerHTML = '<div class="stack">' + D.map(function (d) {
        var mm = M.filter(function (m) { return m.driver === d.id; }), cur = mm.filter(inCourse), on = mm.filter(function (m) { return m.status === 'enroute'; })[0];
        var dt = mm.filter(function (m) { return m.status === 'faite' && dayOf(m.doneAt) === t; }).length, d7 = mm.filter(function (m) { return m.status === 'faite' && (m.doneAt || 0) >= w7; }).length, cash = mm.filter(owes).reduce(function (s, m) { return s + (m.collected || 0); }, 0);
        var p = P[d.id], fresh = p && p.at && Date.now() - p.at < 3 * 3600e3, wa = phoneWa(d.id.indexOf('@') < 0 ? d.id : d.phone);
        return '<div class="card"><div class="item it-solo"><span class="avatar">' + esc(String(d.name || '?').slice(0, 2).toUpperCase()) + '</span><div class="grow"><b>' + esc(d.name || prettyP(d.id)) + '</b><div class="small muted">' + esc(prettyP(d.id)) + (d.site ? ' · ' + esc(d.site) : '') + '</div></div>' +
          (on ? '<span class="badge auto">En route · ' + esc(on.no) + '</span>' : cur.length ? '<span class="badge">' + cur.length + ' à faire</span>' : '<span class="badge grey">Libre</span>') + (wa ? '<a class="btn sm ghost" href="tel:+' + wa + '">Appeler</a>' : '') + '</div>' +
          '<div class="grid4" style="padding:0 12px 10px">' + [['En cours', cur.length], ['Faites aujourd\'hui', dt], ['Faites (7 jours)', d7], ['Argent à remettre', a.fmt(cash) + ' F']].map(function (k) { return '<div class="card kpi"><div class="t">' + k[0] + '</div><div class="v">' + k[1] + '</div></div>'; }).join('') + '</div>' +
          (fresh ? '<div style="padding:0 12px 12px"><div class="small muted" style="margin-bottom:6px">Dernière position : ' + esc(frD(p.at)) + (p.acc ? ' · à ' + Math.round(p.acc) + ' m près' : '') + (p.mission ? ' · mission ' + esc(p.mission) : '') + ' · <a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lng + '">Ouvrir la carte</a></div>' +
            '<iframe title="Position du livreur" loading="lazy" style="width:100%;height:220px;border:0;border-radius:10px" src="https://www.openstreetmap.org/export/embed.html?bbox=' + (p.lng - 0.01) + ',' + (p.lat - 0.006) + ',' + (p.lng + 0.01) + ',' + (p.lat + 0.006) + '&layer=mapnik&marker=' + p.lat + ',' + p.lng + '"></iframe></div>'
            : '<div class="small muted" style="padding:0 14px 12px">' + (p && p.at ? 'Dernière position : ' + esc(frD(p.at)) + ' (ancienne).' : 'Pas encore de position : elle arrive quand il appuie sur « Je pars » et accepte la localisation.') + '</div>') +
          '<div style="padding:0 12px 12px"><button class="btn sm ghost" data-drv="' + esc(d.id) + '">Voir ses missions (' + mm.length + ')</button></div></div>';
      }).join('') + '</div>';
      el.querySelectorAll('[data-drv]').forEach(function (b) { b.onclick = function () { st.drv = b.dataset.drv; st.f = 'toutes'; location.hash = '#/livraisons'; }; });
    };
    drivers().then(draw);
    a.sub(watchMissions(function () { draw(); }));
    a.sub(a.db.collection('driverPos').onSnapshot(function (q) { P = {}; q.forEach(function (d) { P[d.id] = d.data(); }); draw(); }, function () {}));
  }

  /* ---------- Position du livreur pendant « En route » ----------
     Elle part seulement quand une de ses missions est « En route », toutes les 30 secondes au plus, et s'arrête quand c'est fait. */
  var geoW = null, lastSent = 0, myLive = null, stopT = null;
  function askGeo() { if (navigator.geolocation) navigator.geolocation.getCurrentPosition(function (p) { send(p, true); }, function () { A().toast('Localisation refusée : le gérant ne verra pas votre position.'); }, { enableHighAccuracy: true, timeout: 15000 }); }
  function enrouteNo() { var m = M.filter(function (x) { return x.status === 'enroute' && x.driver === me(); })[0]; return m ? m.no : ''; }
  function send(p, force) {
    var no = enrouteNo(); if (!no && !force) return; if (!force && Date.now() - lastSent < 30000) return; lastSent = Date.now();
    var a = A(); a.db.collection('driverPos').doc(me()).set({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy || 0), at: Date.now(), mission: no || '', name: a.myName() }).catch(function () {});
  }
  function syncGeo() {
    var on = !!enrouteNo();
    if (on && geoW === null && navigator.geolocation) geoW = navigator.geolocation.watchPosition(function (p) { send(p); }, function () {}, { enableHighAccuracy: true, maximumAge: 20000, timeout: 30000 });
    if (!on && geoW !== null) { navigator.geolocation.clearWatch(geoW); geoW = null; }
  }
  function stopGeoSoon() { clearTimeout(stopT); stopT = setTimeout(syncGeo, 1500); }
  /* Dès que le livreur est connecté : on suit ses missions (pour l'accueil, et pour la position). */
  setInterval(function () {
    var a = A(); if (!a || !a.db || !a.S) return;
    if (!isLiv()) { if (myLive) { myLive(); myLive = null; } return; }
    if (!myLive) myLive = watchMissions(function (l) { if (l) syncGeo(); });
  }, 5000);
})();
