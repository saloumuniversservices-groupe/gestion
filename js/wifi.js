/* Gestion SU — module Tickets Wi-Fi (demande du propriétaire Cheikh, 10/12/2026 : « pour le Wi-Fi, je veux pouvoir vendre à partir du logiciel
   et héberger le tableau de bord chez Cloudflare, tickets.saloumuniversservices-groupe.com » ; vendeurs : « moi et des personnes que je choisis » ;
   « le routeur vient chercher »). Page `#/wifi`. On choisit un forfait, le relais fabrique le ticket (nom et mot de passe de 6 chiffres, comme
   l'application Wi-Fi Natif) et le met en attente ; le routeur MikroTik vient le chercher toutes les 30 secondes et le crée dans User Manager.
   Le ticket s'imprime (papier de 80 mm) ou part sur WhatsApp. L'argent entre dans « Mon espace privé › Wi-Fi Ngayen Daour ».
   Qui peut vendre : le responsable (variable WF_BOSS du relais) et les vendeurs qu'il choisit (touche « Vendeurs »). Rien n'est gardé dans Firestore
   sauf l'entrée d'argent : tout passe par le relais (R2 ai/wifi.json). */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  window.SU_VIEWS = window.SU_VIEWS || {};
  var call = function (p, b) { return window.SU_CLIENTS.waCall(p, b); };
  var SSID = 'Ngayen daour souniou fierté', LOGIN = 'wifi.saloumuniversservices-groupe.com';
  /* Le menu montre « Tickets Wi-Fi » à ceux qui ont le droit : vérifié une fois toutes les 12 heures (su_wf_ok). */
  var KEY = function () { var S = (A() || {}).S || {}; return 'su_wf_ok_' + String(S.email || ''); };
  function can() { try { var o = JSON.parse(localStorage.getItem(KEY()) || 'null'); return !!(o && o.ok); } catch (e) { return false; } }
  function check() {
    try { var o = JSON.parse(localStorage.getItem(KEY()) || 'null'); if (o && Date.now() - o.at < 432e5) return; } catch (e) {}
    if (!window.firebase || !firebase.auth().currentUser || !window.SU_CLIENTS) return;
    call('/wf/info').then(function (j) { var was = can(); try { localStorage.setItem(KEY(), JSON.stringify({ ok: !!(j && j.ok), at: Date.now() })); } catch (e) {} }).catch(function () {});
  }
  setTimeout(check, 6000);
  window.SU_WIFI = { can: can, check: check };

  function ago(t) { if (!t) return 'jamais'; var m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : m < 1440 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' j'; }
  function when(t) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t)); }
  function stTxt(x) { return x.st === 'cree' ? '✅ Prêt à utiliser' : x.st === 'refuse' ? '❌ Refusé par le routeur' : '⏳ En attente du routeur'; }

  /* Ticket pour l'imprimante thermique (80 mm), noir et blanc, comme les reçus d'eau. */
  function ticketPdf(x) {
    var J = window.jspdf && window.jspdf.jsPDF; if (!J) return null;
    var d = new J({ unit: 'mm', format: [80, 120] }), W = 72, X = 4, y = 8, c = X + W / 2;
    d.setLineWidth(0.6); d.roundedRect(X, 3, W, 114, 3, 3);
    d.setFillColor(0, 0, 0); d.rect(X, 3, W, 13, 'F'); d.setTextColor(255, 255, 255); d.setFont('helvetica', 'bold'); d.setFontSize(14); d.text('TICKET WI-FI', c, 11.5, { align: 'center' });
    d.setTextColor(0, 0, 0); y = 22; d.setFontSize(11); d.text('Ngayen Daour', c, y, { align: 'center' }); y += 6;
    d.setFont('helvetica', 'normal'); d.setFontSize(9.5); d.text('Forfait : ' + x.prof + (x.validity ? ' (' + x.validity + ')' : ''), c, y, { align: 'center' }); y += 9;
    var box = function (lab, val) { d.setFontSize(9.5); d.setFont('helvetica', 'normal'); d.text(lab, c, y, { align: 'center' }); y += 2; d.setLineWidth(0.8); d.roundedRect(X + 8, y, W - 16, 12, 2, 2); d.setFont('helvetica', 'bold'); d.setFontSize(20); d.text(String(val), c, y + 8.8, { align: 'center' }); y += 18; };
    box('Nom d\'utilisateur', x.u); box('Mot de passe', x.p);
    d.setFont('helvetica', 'normal'); d.setFontSize(9); d.text('Réseau : ' + SSID, c, y, { align: 'center' }); y += 5; d.text('Page : ' + LOGIN, c, y, { align: 'center' }); y += 6;
    d.setFont('helvetica', 'bold'); d.setFontSize(11.5); d.text(x.price ? A().fmt(x.price) + ' FCFA' : 'Gratuit', c, y, { align: 'center' }); y += 6;
    d.setFont('helvetica', 'normal'); d.setFontSize(8.5); if (x.client) { d.text('Client : ' + x.client, c, y, { align: 'center' }); y += 4.5; } d.text(when(x.at), c, y, { align: 'center' }); y += 5;
    d.text('Un ticket = un seul appareil. Jërëjëf !', c, y, { align: 'center' });
    return d;
  }
  function waText(x) { return 'Votre ticket Wi-Fi Ngayen Daour\nForfait : ' + x.prof + '\nNom d\'utilisateur : ' + x.u + '\nMot de passe : ' + x.p + '\nRéseau : ' + SSID + '\nUn ticket = un seul appareil. Jërëjëf !'; }

  window.SU_VIEWS.wifi = function () {
    var a = A(), esc = a.esc, I = { st: null, q: [] }, prof = null, timer = null;
    a.shell('wifi', '<div class="stack"><div class="head"><div><h1>Tickets Wi-Fi</h1><div class="muted">Wi-Fi Ngayen Daour · vendre un ticket, le routeur le crée tout seul.</div></div><div class="row" id="wfB" style="gap:6px"></div></div>' +
      '<div id="wfK"></div><div class="card" id="wfVt"></div><div class="card" id="wfS"><div class="empty">Chargement…</div></div>' +
      '<div class="card"><h3>Tickets vendus</h3><input class="input" id="wfQ" placeholder="Chercher un ticket, un client…" autocomplete="off"><div class="list" id="wfL"></div></div>' +
      '<div class="card" id="wfOn" style="display:none"></div></div>');
    var q = '';
    var draw = function () {
      var st = I.st || {}, k = document.getElementById('wfK'); if (!k) { clearInterval(timer); return; }
      var late = !I.seen || Date.now() - I.seen > 3 * 60000, todayK = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
      var today = I.q.filter(function (x) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(x.at)) === todayK; });
      k.innerHTML = '<div class="grid2f"><div class="kpi"><div class="muted small">Vendus aujourd\'hui</div><b>' + today.length + '</b></div><div class="kpi"><div class="muted small">Argent aujourd\'hui</div><b>' + a.fmt(today.reduce(function (t, x) { return t + (+x.price || 0); }, 0)) + ' F</b></div>' +
        '<div class="kpi"><div class="muted small">Clients en ligne</div><b>' + (st.active ? st.active.length : '—') + '</b></div><div class="kpi"><div class="muted small">Tickets dans le routeur</div><b>' + (st.users || '—') + '</b></div></div>' +
        '<div class="note">' + (late ? '⚠️ Le routeur n\'est pas venu ' + (I.seen ? 'depuis ' + ago(I.seen).replace('il y a ', '') : 'encore') + ' : les tickets vendus attendent et seront créés dès qu\'il revient.' : '🟢 Routeur relié (vu ' + ago(I.seen) + ')' + (st.up ? ' · en marche depuis ' + esc(st.up) : '') + (st.cpu ? ' · processeur ' + esc(st.cpu) + ' %' : '')) + '</div>';
      ventes();
      var P = st.profiles || [], s = document.getElementById('wfS');
      if (!s.dataset.on) { s.dataset.on = 1;
        s.innerHTML = '<h3>Vendre un ticket</h3>' + (P.length ? '<div class="chips" id="wfP">' + P.map(function (p, i) { return '<button type="button" class="chip" data-i="' + i + '">' + esc(p.name) + (p.price ? ' · ' + a.fmt(p.price) + ' F' : '') + '</button>'; }).join('') + '</div>' : '<div class="empty">Les forfaits arrivent dès que le routeur est relié.</div>') +
          '<div class="grid2f"><label>Prix (F)<input class="input" id="wfPx" inputmode="numeric"></label><label>Nombre de tickets<input class="input" id="wfN" type="number" min="1" max="20" value="1"></label></div>' +
          '<label>Client (facultatif)<input class="input" id="wfC" autocomplete="off"></label><label>WhatsApp du client (facultatif)<input class="input" id="wfT" type="tel" data-ctcname="wfC"></label>' +
          '<label>Payé par<select class="input" id="wfM"><option>Espèces</option><option>Wave</option><option>Orange Money</option><option value="Gratuit">Gratuit (offert)</option></select></label>' +
          '<button class="btn" id="wfGo" style="margin-top:8px">Vendre le ticket</button><div id="wfR"></div>';
        [].forEach.call(s.querySelectorAll('#wfP [data-i]'), function (b) { b.onclick = function () { prof = P[+b.dataset.i]; [].forEach.call(s.querySelectorAll('#wfP .chip'), function (c) { c.classList.toggle('on', c === b); }); document.getElementById('wfPx').value = prof.price || 0; }; });
        document.getElementById('wfM').onchange = function () { if (this.value === 'Gratuit') document.getElementById('wfPx').value = 0; else if (prof) document.getElementById('wfPx').value = prof.price || 0; };
        document.getElementById('wfGo').onclick = sell;
      }
      var L = I.q.filter(function (x) { return !q || JSON.stringify([x.u, x.client, x.prof, x.byName]).toLowerCase().indexOf(q) >= 0; });
      document.getElementById('wfL').innerHTML = L.length ? L.slice(0, 80).map(function (x) { return '<button type="button" class="item" data-id="' + esc(x.id) + '"><div class="grow"><b>' + esc(x.u) + ' · ' + esc(x.prof) + (x.price ? ' · ' + a.fmt(x.price) + ' F' : ' · gratuit') + '</b><div class="small">' + stTxt(x) + (x.client ? ' · ' + esc(x.client) : '') + '</div><div class="small muted">' + when(x.at) + ' · ' + esc(x.by ? nameOf(x.by) : (x.byName || '')) + '</div></div></button>'; }).join('') : '<div class="empty">Aucun ticket vendu pour l\'instant.</div>';
      [].forEach.call(document.querySelectorAll('#wfL [data-id]'), function (b) { b.onclick = function () { open(I.q.filter(function (x) { return x.id === b.dataset.id; })[0]); }; });
      var on = document.getElementById('wfOn');
      if (I.boss && st.active && st.active.length) { on.style.display = ''; on.innerHTML = '<h3>Clients en ligne (' + st.active.length + ')</h3><div class="list">' + st.active.map(function (x) { return '<div class="item"><div class="grow"><b>' + esc(x.u) + '</b><div class="small muted">' + esc(x.mac) + (x.up ? ' · connecté depuis ' + esc(x.up) : '') + '</div></div></div>'; }).join('') + '</div>'; } else on.style.display = 'none';
      document.getElementById('wfB').innerHTML = I.boss ? '<button class="btn ghost" id="wfV">Vendeurs (' + (I.sellers || []).length + ')</button>' : '';
      if (I.boss) document.getElementById('wfV').onclick = sellers;
    };
    /* Ventes du jour et de chaque mois, qui a vendu quoi, et la commission de chaque vendeur sur SES ventes (% réglé par le responsable dans « Vendeurs »). */
    var who = 'tous', MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    var dk = function (t) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(t || Date.now())); };
    var mName = function (m) { return MOIS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); };
    var dName = function (d) { return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4); };
    var sum = function (L) { return L.reduce(function (t, x) { return t + (+x.price || 0); }, 0); };
    var nameOf = function (e) { if ((I.names || {})[e]) return I.names[e]; var x = (I.ventes || []).filter(function (v) { return v.by === e && v.byName; })[0]; return x ? x.byName : e; };
    var rate = function (e) { return +((I.rates || {})[e]) || 0; };
    var byWho = function (L) { var o = {}; L.forEach(function (x) { (o[x.by] = o[x.by] || []).push(x); }); return o; };
    var ventes = function () {
      var box = document.getElementById('wfVt'); if (!box) return;
      var V = (I.ventes || []).filter(function (x) { return who === 'tous' || x.by === who; }), td = dk(), m0 = td.slice(0, 7);
      var people = Object.keys(byWho(I.ventes || []));
      var tday = V.filter(function (x) { return x.d === td; }), tmon = V.filter(function (x) { return x.d.slice(0, 7) === m0; });
      var months = {}; V.forEach(function (x) { (months[x.d.slice(0, 7)] = months[x.d.slice(0, 7)] || []).push(x); });
      var com = function (L) { var o = byWho(L), t = 0; Object.keys(o).forEach(function (e) { t += Math.round(sum(o[e]) * rate(e) / 100); }); return t; };
      box.innerHTML = '<h3>Ventes et commissions</h3>' +
        (I.boss && people.length > 1 ? '<div class="chips" id="wfWho"><button type="button" class="chip' + (who === 'tous' ? ' on' : '') + '" data-w="tous">Tous</button>' + people.map(function (e) { return '<button type="button" class="chip' + (who === e ? ' on' : '') + '" data-w="' + esc(e) + '">' + esc(nameOf(e)) + '</button>'; }).join('') + '</div>' : '') +
        '<div class="grid2f"><div class="kpi" data-d="' + td + '"><div class="muted small">Aujourd\'hui</div><b>' + a.fmt(sum(tday)) + ' F</b><div class="small muted">' + tday.length + ' ticket(s)</div></div>' +
        '<div class="kpi" data-m="' + m0 + '"><div class="muted small">Ce mois (' + mName(m0) + ')</div><b>' + a.fmt(sum(tmon)) + ' F</b><div class="small muted">' + tmon.length + ' ticket(s)' + (com(tmon) ? ' · commission ' + a.fmt(com(tmon)) + ' F' : '') + '</div></div></div>' +
        '<div class="list">' + (Object.keys(months).sort().reverse().map(function (m) { var L = months[m], c = com(L); return '<button type="button" class="item" data-m="' + m + '"><div class="grow"><b>' + mName(m) + '</b><div class="small muted">' + L.length + ' ticket(s)' + (c ? ' · commission à payer : ' + a.fmt(c) + ' F' : '') + '</div></div><b>' + a.fmt(sum(L)) + ' F</b></button>'; }).join('') || '<div class="empty">Aucune vente dans le logiciel pour l\'instant.</div>') + '</div>';
      [].forEach.call(box.querySelectorAll('[data-w]'), function (b) { b.onclick = function () { who = b.dataset.w; ventes(); }; });
      [].forEach.call(box.querySelectorAll('[data-m]'), function (b) { b.onclick = function (e) { e.stopPropagation(); month(b.dataset.m); }; });
      [].forEach.call(box.querySelectorAll('[data-d]'), function (b) { b.onclick = function (e) { e.stopPropagation(); month(b.dataset.d.slice(0, 7), b.dataset.d); }; });
    };
    /* Détail d'un mois : chaque vendeur (ventes, %, commission), puis chaque jour avec ses tickets. */
    var month = function (m, only) {
      var V = (I.ventes || []).filter(function (x) { return x.d.slice(0, 7) === m && (who === 'tous' || x.by === who) && (!only || x.d === only); }), o = byWho(V), days = {};
      V.forEach(function (x) { (days[x.d] = days[x.d] || []).push(x); });
      a.sheet('<h2>' + (only ? 'Ventes du ' + dName(only) : 'Ventes de ' + mName(m)) + '</h2><div class="kpi"><div class="muted small">Total</div><b>' + a.fmt(sum(V)) + ' F</b><div class="small muted">' + V.length + ' ticket(s)</div></div>' +
        '<h3>Qui a vendu quoi</h3><div class="list">' + Object.keys(o).map(function (e) { var t = sum(o[e]), r = rate(e); return '<div class="item"><div class="grow"><b>' + esc(nameOf(e)) + '</b><div class="small muted">' + o[e].length + ' ticket(s) · ' + a.fmt(t) + ' F' + (r ? ' · ' + r + ' %' : '') + '</div></div>' + (r ? '<div style="text-align:right"><div class="small muted">Sa commission</div><b>' + a.fmt(Math.round(t * r / 100)) + ' F</b></div>' : '') + '</div>'; }).join('') + '</div>' +
        '<h3>Jour par jour</h3>' + Object.keys(days).sort().reverse().map(function (d) { var L = days[d]; return '<div class="card"><div class="row" style="justify-content:space-between"><b>' + dName(d) + '</b><b>' + a.fmt(sum(L)) + ' F · ' + L.length + ' ticket(s)</b></div><div class="list">' + L.slice().sort(function (x, y) { return y.at - x.at; }).map(function (x) { return '<div class="item"><div class="grow"><b>' + esc(x.prof) + ' · ' + (x.price ? a.fmt(x.price) + ' F' : 'gratuit') + '</b><div class="small muted">' + when(x.at).slice(-5) + ' · ticket ' + esc(x.u) + (x.client ? ' · ' + esc(x.client) : '') + ' · ' + esc(x.mode || '') + ' · vendu par ' + esc(nameOf(x.by)) + '</div></div></div>'; }).join('') + '</div></div>'; }).join(''));
    };
    var load = function () { return call('/wf/info').then(function (j) {
      if (!j || !j.ok) { if ((a.S || {}).wifiOnly && window.SU_WIFI_OUT) { window.SU_WIFI_OUT(); return; } document.getElementById('wfS').innerHTML = '<div class="empty">Vous n\'avez pas accès à la vente des tickets Wi-Fi. Demandez-le au responsable.</div>'; clearInterval(timer); return; }
      I = { st: j.st, q: j.q || [], seen: j.seen, boss: j.boss, me: j.me, sellers: j.sellers || [], rates: j.rates || {}, names: j.names || {}, ventes: j.ventes || [] }; draw(); }).catch(function () { var s = document.getElementById('wfS'); if (s && !s.dataset.on) s.innerHTML = '<div class="empty">Connexion impossible. <button class="btn ghost" id="wfRe">Réessayer</button></div>'; var r = document.getElementById('wfRe'); if (r) r.onclick = load; }); };
    var sell = function () {
      if (!prof) { a.toast('Choisissez un forfait'); return; }
      var b = document.getElementById('wfGo'); b.disabled = true;
      var S = a.S || {}, tel = (document.getElementById('wfT').value || '').replace(/\D/g, '');
      call('/wf/sell', { profil: prof.name, prix: document.getElementById('wfPx').value, nombre: document.getElementById('wfN').value, client: document.getElementById('wfC').value, mode: document.getElementById('wfM').value, byName: S.name || S.displayName || '' }).then(function (j) {
        b.disabled = false; if (!j || !j.ok) { a.toast((j && j.error) || 'Vente refusée'); return; }
        (j.t || []).forEach(function (x) { x.tel = tel; I.q.unshift(x); (I.ventes = I.ventes || []).push({ id: x.id, u: x.u, prof: x.prof, price: +x.price || 0, mode: x.mode, client: x.client, by: x.by, byName: x.byName, at: x.at, d: dk(x.at) }); }); document.getElementById('wfC').value = ''; document.getElementById('wfT').value = ''; document.getElementById('wfN').value = 1;
        draw(); open(j.t[0], j.t);
      }).catch(function (e) { b.disabled = false; a.toast((e && e.error) || 'Connexion impossible, réessayez'); });
    };
    /* Fiche d'un ticket : nom et mot de passe en gros, état, Imprimer, WhatsApp, Copier. */
    var open = function (x, all) {
      if (!x) return; all = all || [x];
      a.sheet('<h2>Ticket Wi-Fi</h2>' + all.map(function (t) { return '<div class="card" style="text-align:center"><div class="muted small">' + esc(t.prof) + (t.validity ? ' · ' + esc(t.validity) : '') + ' · ' + (t.price ? a.fmt(t.price) + ' F' : 'gratuit') + '</div>' +
        '<div class="muted small" style="margin-top:6px">Nom d\'utilisateur</div><div style="font-size:30px;font-weight:800;letter-spacing:3px">' + esc(t.u) + '</div><div class="muted small">Mot de passe</div><div style="font-size:30px;font-weight:800;letter-spacing:3px">' + esc(t.p) + '</div>' +
        '<div class="small" data-st="' + esc(t.id) + '">' + stTxt(t) + '</div>' + (t.client ? '<div class="small muted">Client : ' + esc(t.client) + '</div>' : '') +
        '<div class="row" style="gap:6px;justify-content:center;flex-wrap:wrap;margin-top:8px"><button class="btn" data-pr="' + esc(t.id) + '">Imprimer le ticket</button><button class="btn ghost" data-wa="' + esc(t.id) + '">Envoyer sur WhatsApp</button><button class="btn ghost" data-cp="' + esc(t.id) + '">Copier</button></div></div>'; }).join('') +
        '<div class="note small">Le routeur crée le ticket en moins d\'une minute. Le client peut se connecter dès que c\'est marqué « Prêt à utiliser ».</div>', function (sh) {
      var get = function (id) { return all.filter(function (t) { return t.id === id; })[0]; };
      [].forEach.call(sh.querySelectorAll('[data-pr]'), function (b) { b.onclick = function () { var t = get(b.dataset.pr), d = ticketPdf(t); if (d) window.SU_FIND.printPdf(d, 'ticket-wifi-' + t.u + '.pdf'); }; });
      [].forEach.call(sh.querySelectorAll('[data-wa]'), function (b) { b.onclick = function () { var t = get(b.dataset.wa), n = String(t.tel || '').replace(/\D/g, ''); if (n.length === 9) n = '221' + n; window.open('https://wa.me/' + n + '?text=' + encodeURIComponent(waText(t)), '_blank'); }; });
      [].forEach.call(sh.querySelectorAll('[data-cp]'), function (b) { b.onclick = function () { var t = get(b.dataset.cp); try { navigator.clipboard.writeText(waText(t)); a.toast('Copié'); } catch (e) {} }; });
      /* L'état se met à jour tout seul pendant que la fiche est ouverte. */
      var tk = setInterval(function () { if (!document.body.contains(sh)) { clearInterval(tk); return; } if (all.every(function (t) { return t.st !== 'attente'; })) { clearInterval(tk); return; }
        call('/wf/info').then(function (j) { (j.q || []).forEach(function (n) { all.forEach(function (t) { if (t.id === n.id) { t.st = n.st; var e = sh.querySelector('[data-st="' + t.id + '"]'); if (e) e.textContent = stTxt(t); } }); }); }).catch(function () {}); }, 8000);
      });
    };
    /* Vendeurs choisis par le responsable : adresse de connexion (e-mail) ou numéro (+221…). */
    var sellers = function () {
      var L = (I.sellers || []).slice(), R = JSON.parse(JSON.stringify(I.rates || {})), N = JSON.parse(JSON.stringify(I.names || {}));
      a.sheet('<h2>Vendeurs des tickets Wi-Fi</h2><div class="muted small">Ces personnes peuvent vendre des tickets dans le logiciel. Écrivez leur <b>numéro de téléphone</b> (ou leur adresse Gmail). Ils se connectent au logiciel avec ce numéro (code SMS) et ne voient que les Tickets Wi-Fi. « Retirer » leur enlève l\'accès. « Commission » : le pourcentage qu\'il reçoit sur ses propres ventes de chaque mois (ex. 10).</div><div class="list" id="svL"></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap"><input class="input" id="svNm" placeholder="Nom du vendeur" autocomplete="off" style="flex:1 1 160px"><input class="input" id="svI" data-ctcname="svNm" placeholder="77 123 45 67 ou adresse Gmail" autocomplete="off" inputmode="tel"><button class="btn ghost" id="svA">Ajouter</button></div><button class="btn" id="svOk" style="margin-top:8px">Enregistrer</button>', function (sh, close) {
      var dr = function () { sh.querySelector('#svL').innerHTML = L.length ? L.map(function (e, i) { return '<div class="item"><div class="grow"><input class="input" data-n="' + esc(e) + '" placeholder="Nom du vendeur" value="' + esc(N[e] || '') + '" autocomplete="off"><div class="small muted">' + esc(e) + '</div></div><label class="small" style="display:flex;align-items:center;gap:4px">Commission <input class="input" data-r="' + esc(e) + '" inputmode="decimal" style="width:64px" value="' + (R[e] || '') + '"> %</label><button class="btn ghost" data-x="' + i + '">Retirer</button></div>'; }).join('') : '<div class="empty">Personne pour l\'instant : vous seul vendez.</div>';
        [].forEach.call(sh.querySelectorAll('[data-x]'), function (b) { b.onclick = function () { L.splice(+b.dataset.x, 1); dr(); }; });
        [].forEach.call(sh.querySelectorAll('[data-n]'), function (n) { n.oninput = function () { N[n.dataset.n] = n.value; }; });
        [].forEach.call(sh.querySelectorAll('[data-r]'), function (n) { n.oninput = function () { R[n.dataset.r] = +String(n.value).replace(',', '.') || 0; }; }); };
      dr();
      sh.querySelector('#svA').onclick = function () { var v = sh.querySelector('#svI').value.trim().toLowerCase().replace(/\s/g, ''); if (v.indexOf(String.fromCharCode(64)) < 0) { v = v.replace(/[^\d+]/g, '').replace(/^00/, '+'); if (/^\d{9}$/.test(v)) v = '+221' + v; else if (/^221\d{9}$/.test(v)) v = '+' + v; } if (v && L.indexOf(v) < 0) L.push(v); var nm = sh.querySelector('#svNm').value.trim(); if (v && nm) N[v] = nm; sh.querySelector('#svI').value = ''; sh.querySelector('#svNm').value = ''; dr(); };
      sh.querySelector('#svOk').onclick = function () { call('/wf/sellers', { sellers: L, rates: R, names: N }).then(function (j) { I.sellers = j.sellers || L; I.rates = j.rates || R; I.names = j.names || N; a.toast('Vendeurs enregistrés'); close(); draw(); }).catch(function () { a.toast('Enregistrement impossible'); }); };
      });
    };
    document.getElementById('wfQ').oninput = function () { q = this.value.toLowerCase(); draw(); };
    load(); timer = setInterval(function () { if (!document.getElementById('wfK')) { clearInterval(timer); return; } load(); }, 30000);
  };
})();
