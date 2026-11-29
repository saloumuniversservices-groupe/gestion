/* Gestion SU — Tableau de bord par période (comme l'ancien logiciel) : ventes, achats, retours, dus, factures, bénéfice.
   Chaque chiffre = ancien logiciel (recopié jour par jour, jusqu'au jour du passage) + nouveau logiciel (calculé tout seul).
   Traçabilité : toucher une case montre d'où vient le chiffre, mois par mois et pièce par pièce. Réservé au gérant et à l'entreprise. */
(function () {
  'use strict';
  function A() { return window.SU; }
  var DK = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' });
  function key(d) { return DK.format(d); }
  function addDays(k, n) { var d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function fr(k) { return k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4); }
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var st = { p: 'mtd', from: '', to: '' }, legacy = null, legacyAt = 0;
  var TILES = [
    ['v', 'Ventes', 'cart'], ['a', 'Achats', 'box'], ['rv', 'Retours des ventes', 'log'], ['ra', 'Retours des achats', 'truck'],
    ['dv', 'Ventes dues', 'cash'], ['da', 'Restant dû sur achats', 'doc'], ['f', 'Factures', 'grid'], ['p', 'Bénéfice', 'shield']
  ];
  function range() {
    var t = key(new Date());
    if (st.p === 'jour') return [t, t];
    if (st.p === '7') return [addDays(t, -6), t];
    if (st.p === '30') return [addDays(t, -29), t];
    if (st.p === 'ytd') return [t.slice(0, 4) + '-01-01', t];
    if (st.p === 'perso' && st.from && st.to) return st.from <= st.to ? [st.from, st.to] : [st.to, st.from];
    return [t.slice(0, 8) + '01', t];
  }
  function loadLegacy() {
    if (legacy && Date.now() - legacyAt < 10 * 60e3) return Promise.resolve(legacy);
    return A().db.collection('settings').doc('legacyStats').get().then(function (d) { legacy = d.exists ? d.data() : { days: {} }; legacyAt = Date.now(); return legacy; }).catch(function () { return { days: {} }; });
  }
  function all(q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { return []; }); }
  /* Chiffres du nouveau logiciel sur la période, avec la liste des pièces qui les composent. */
  function fresh(f, t) {
    var a = A(), db = a.db, T = a.toDate;
    return Promise.all([all(db.collection('sales').where('day', '>=', f)), all(db.collection('payments')), all(db.collection('returns')), all(db.collection('purchases')), all(db.collection('supplierPayments')), all(db.collection('productsPrivate')), all(db.collection('products'))]).then(function (r) {
      var cost = {}, svc = {}; r[5].forEach(function (p) { cost[p.id] = p.cost || 0; }); r[6].forEach(function (p) { if (p.unit === 'service') svc[p.id] = 1; });
      var inR = function (k) { return k && k >= f && k <= t; };
      var paid = {}; r[1].forEach(function (p) { paid[p.saleId] = (paid[p.saleId] || 0) + (p.amount || 0); });
      var avoir = {}; r[2].forEach(function (x) { if (x.refundMode === 'avoir') avoir[x.saleId] = (avoir[x.saleId] || 0) + (x.amount || 0); });
      var o = { v: 0, a: 0, rv: 0, ra: 0, dv: 0, da: 0, f: 0, p: 0, L: { v: [], a: [], rv: [], ra: [], dv: [], da: [], f: [], p: [] } };
      r[0].forEach(function (s) {
        if (s.status === 'annulee' || s.legacy || !inR(s.day)) return;
        var c = 0; (s.items || []).forEach(function (i) { if (i.pid && !svc[i.pid] && i.kind !== 'mo' && i.kind !== 'diag') c += Math.round((i.qty || 0) * (cost[i.pid] || 0)); });
        var tot = s.total || 0, pr = tot - c, who = (s.client && s.client.name) || 'Client au comptoir', row = { no: s.no, d: s.day, who: who, k: s.clientKey || '', id: s.id };
        o.v += tot; o.f++; o.p += pr;
        o.L.v.push(Object.assign({ m: tot }, row)); o.L.f.push(Object.assign({ m: tot }, row)); o.L.p.push(Object.assign({ m: pr, x: 'vente ' + a.fmt(tot) + ' F − coût ' + a.fmt(c) + ' F' }, row));
        if (s.pay === 'credit') { var left = Math.max(0, tot - (paid[s.id] || 0) - (avoir[s.id] || 0)); if (left > 0) { o.dv += left; o.L.dv.push(Object.assign({ m: left, x: 'payé ' + a.fmt(paid[s.id] || 0) + ' F' }, row)); } }
      });
      r[2].forEach(function (x) {
        var k = x.at ? key(T(x.at) || new Date(0)) : ''; if (!inR(k)) return;
        var back = 0; (x.items || []).forEach(function (i) { if (i.pid && !svc[i.pid]) back += Math.round((i.qty || 0) * (cost[i.pid] || 0)); });
        o.rv += x.amount || 0; o.p -= (x.amount || 0) - back;
        o.L.rv.push({ no: x.no || x.saleNo || 'Retour', d: k, who: x.clientName || (x.client && x.client.name) || '', k: x.clientKey || '', m: x.amount || 0, x: 'facture ' + (x.saleNo || '') });
        o.L.p.push({ no: x.no || 'Retour', d: k, who: 'retour sur ' + (x.saleNo || ''), m: -((x.amount || 0) - back) });
      });
      var spaid = {}; r[4].forEach(function (p) { spaid[p.purchaseId] = (spaid[p.purchaseId] || 0) + (p.amount || 0); });
      r[3].forEach(function (p) {
        if (/^saau-/.test(p.id) || p.status === 'annulee') return;
        var d = p.date || (p.createdAt ? key(new Date(p.createdAt)) : ''); if (!inR(d)) return;
        var row = { no: p.no, d: d, who: p.supplierName || (p.supplier && p.supplier.name) || '', pid: p.id };
        o.a += p.total || 0; o.L.a.push(Object.assign({ m: p.total || 0 }, row));
        if (p.avoir) { o.ra += p.avoir; o.L.ra.push(Object.assign({ m: p.avoir }, row)); }
        var left = Math.max(0, (p.total || 0) - (p.avoir || 0) - (spaid[p.id] || 0) - (p.oldPaid || 0)); if (left > 0) { o.da += left; o.L.da.push(Object.assign({ m: left }, row)); }
      });
      return o;
    });
  }
  function old(f, t) {
    var L = (legacy && legacy.days) || {}, o = { v: 0, a: 0, rv: 0, ra: 0, dv: 0, da: 0, f: 0, p: 0, M: {} };
    Object.keys(L).forEach(function (k) {
      if (k < f || k > t) return; var x = L[k], m = k.slice(0, 7), M = o.M[m] = o.M[m] || { v: 0, a: 0, rv: 0, ra: 0, dv: 0, da: 0, f: 0, p: 0, n: 0 };
      ['v', 'a', 'rv', 'ra', 'dv', 'da', 'f', 'p'].forEach(function (c) { o[c] += +x[c] || 0; M[c] += +x[c] || 0; }); M.n++;
    });
    return o;
  }
  var last = null;
  function render(el) {
    var a = A(), esc = a.esc, I = a.I || {};
    var P = [['jour', 'Aujourd\'hui'], ['7', '7 jours'], ['30', '30 jours'], ['mtd', 'Ce mois'], ['ytd', 'Cette année'], ['perso', 'Choisir']];
    var rg = range();
    el.innerHTML = '<div class="card-h"><span>Tableau de bord</span><span class="small muted" id="tbR">du ' + fr(rg[0]) + ' au ' + fr(rg[1]) + '</span></div>' +
      '<div class="chips tb-p" style="padding:10px 14px 0">' + P.map(function (p) { return '<button class="chip' + (st.p === p[0] ? ' on' : '') + '" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      (st.p === 'perso' ? '<div class="grid2f" style="padding:8px 14px 0"><label class="field"><span>Du</span><input class="input" type="date" id="tbF" value="' + (st.from || rg[0]) + '"></label><label class="field"><span>Au</span><input class="input" type="date" id="tbT" value="' + (st.to || rg[1]) + '"></label></div>' : '') +
      '<div class="tb-g" id="tbG">' + TILES.map(function (x) { return '<button class="tb-t' + (x[0] === 'p' ? ' pro' : '') + '" data-t="' + x[0] + '"><span class="tb-i">' + (I[x[2]] || '') + '</span><span class="tb-l">' + x[1] + '</span><b>…</b></button>'; }).join('') + '</div>' +
      '<div class="small muted" style="padding:0 14px 12px" id="tbN"></div>';
    el.querySelector('.tb-p').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; st.p = b.dataset.p; render(el); };
    var fi = el.querySelector('#tbF'), ti = el.querySelector('#tbT');
    if (fi) fi.onchange = ti.onchange = function () { st.from = fi.value; st.to = ti.value; render(el); };
    Promise.all([loadLegacy(), fresh(rg[0], rg[1])]).then(function (r) {
      var O = old(rg[0], rg[1]), N = r[1]; last = { O: O, N: N, rg: rg };
      TILES.forEach(function (x) {
        var b = el.querySelector('[data-t="' + x[0] + '"] b'); if (!b) return;
        var v = Math.round(O[x[0]] + N[x[0]]); b.textContent = x[0] === 'f' ? a.fmt(v) : a.fmt(v) + ' F';
        if (x[0] === 'p') b.style.color = v < 0 ? 'var(--orange)' : '';
      });
      var up = legacy && legacy.upTo;
      el.querySelector('#tbN').textContent = up ? 'Ancien logiciel recopié jusqu\'au ' + fr(up) + ', puis nouveau logiciel. Touchez un chiffre pour voir d\'où il vient.' : 'Touchez un chiffre pour voir d\'où il vient.';
      el.querySelectorAll('[data-t]').forEach(function (b) { b.onclick = function () { detail(b.dataset.t); }; });
    });
  }
  /* Traçabilité : d'où vient le chiffre. */
  function detail(t) {
    var a = A(), esc = a.esc, x = last; if (!x) return;
    var name = TILES.filter(function (y) { return y[0] === t; })[0][1], money = function (v) { return t === 'f' ? a.fmt(v) : a.fmt(v) + ' F'; };
    var months = Object.keys(x.O.M).sort().reverse(), list = (x.N.L[t] || []).slice().sort(function (p, q) { return p.d < q.d ? 1 : -1; });
    var link = function (r) { return r.pid ? '#/achats/' + encodeURIComponent(r.pid) : r.k ? '#/clients/' + encodeURIComponent(r.k) : ''; };
    a.sheet('<h2>' + esc(name) + '</h2><div class="muted small">Du ' + fr(x.rg[0]) + ' au ' + fr(x.rg[1]) + '</div>' +
      '<div class="card list" style="margin-top:10px"><div class="item"><span class="grow">Ancien logiciel</span><b>' + money(Math.round(x.O[t])) + '</b></div><div class="item"><span class="grow">Nouveau logiciel</span><b>' + money(Math.round(x.N[t])) + '</b></div><div class="item"><b class="grow">Total</b><b style="font-size:18px">' + money(Math.round(x.O[t] + x.N[t])) + '</b></div></div>' +
      (t === 'p' ? '<div class="note small">Bénéfice = prix de vente − prix d\'achat des pièces (la main d\'œuvre compte entièrement), moins les retours. Les dépenses (loyer, salaires…) ne sont pas retirées : elles sont dans Comptabilité.</div>' : '') +
      (months.length ? '<div class="card"><div class="card-h">Ancien logiciel, mois par mois</div><div class="list">' + months.map(function (m) { var M = x.O.M[m]; return '<div class="item"><span class="grow">' + a.cap(MOIS[+m.slice(5) - 1]) + ' ' + m.slice(0, 4) + '<div class="small muted">' + M.n + ' jour(s) avec activité' + (t !== 'f' ? ' · ' + a.fmt(M.f) + ' facture(s)' : '') + '</div></span><b>' + money(Math.round(M[t])) + '</b></div>'; }).join('') + '</div></div>' : '') +
      '<div class="card"><div class="card-h">Nouveau logiciel, pièce par pièce <span class="muted small">' + list.length + '</span></div><div class="list">' + (list.length ? list.slice(0, 300).map(function (r) { var h = link(r); return (h ? '<a class="item" href="' + h + '">' : '<div class="item">') + '<span class="grow"><b>' + esc(r.no || '') + '</b> · ' + esc(r.who || '') + '<div class="small muted">' + fr(r.d) + (r.x ? ' · ' + esc(r.x) : '') + '</div></span><b>' + money(Math.round(r.m)) + '</b>' + (h ? '</a>' : '</div>'); }).join('') : '<div class="empty">Rien dans le nouveau logiciel sur cette période.</div>') + '</div></div>' +
      '<button class="btn ghost full" id="dOk">Fermer</button>', function (el, close) { el.querySelector('#dOk').onclick = close; el.querySelectorAll('a.item').forEach(function (l) { l.addEventListener('click', close); }); });
  }
  window.SU_DASH = { render: render };
})();
