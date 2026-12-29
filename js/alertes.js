/* Gestion SU — Alertes : tout ce qui demande une action, au même endroit (cloche en haut). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  window.SU_VIEWS.alertes = function () {
    var a = A(), esc = a.esc, box = {};
    a.shell('alertes', '<div class="stack"><div class="head"><div><h1>Alertes</h1><div class="muted">Ce qui demande une action aujourd\'hui.</div></div></div><div class="stack" id="alL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var order = ['rets', 'cc', 'avc', 'orders', 'repairs', 'rdv', 'quotes', 'stock', 'debts', 'supp'];
    var draw = function () {
      var el = document.getElementById('alL'); if (!el) return;
      var html = order.map(function (k) { return box[k]; }).filter(Boolean).join('');
      el.innerHTML = html || (Object.keys(box).length >= order.length ? '<div class="card"><div class="empty">Rien d\'urgent. Tout est à jour.</div></div>' : '<div class="card"><div class="empty">Chargement…</div></div>');
    };
    var card = function (k, title, rows, link, kind) {
      box[k] = rows.length ? '<div class="card"><div class="card-h"><span>' + title + ' <span class="badge ' + (kind || 'warn') + '">' + rows.length + '</span></span><a href="' + link + '">Voir ›</a></div><div class="list">' + rows.slice(0, 6).join('') + (rows.length > 6 ? '<a class="item muted" href="' + link + '">… et ' + (rows.length - 6) + ' autres</a>' : '') + '</div></div>' : '';
      if (!rows.length) box[k] = box[k] || '';
      draw();
    };
    var can = a.can;
    if (a.S.owner || can(['agro', 'comptable']))
      a.sub(a.db.collection('orders').where('status', '==', 'nouvelle').onSnapshot(function (q) { var r = []; q.forEach(function (d) { var o = d.data(); if (a.agroOnly && a.agroOnly() && !SU_IS_AGRO(o.cat)) return; r.push('<a class="item" href="#/commandes/' + d.id + '"><span class="grow"><b>' + esc(o.no) + '</b> · ' + esc(o.name) + '</span><b>' + a.fmt(o.total) + ' F</b></a>'); }); card('orders', 'Nouvelles commandes du site', r, '#/commandes', ''); }, function () { box.orders = ''; draw(); }));
    else box.orders = '';
    if (a.S.owner || can(['atelier', 'comptable'])) a.sub(a.db.collection('repairs').where('status', '==', 'terminee').onSnapshot(function (q) { var r = []; q.forEach(function (d) { var x = d.data(); r.push('<a class="item" href="#/atelier/' + d.id + '"><span class="plate">' + esc(x.plate) + '</span><span class="grow">' + esc(x.model || '') + ' · ' + esc(x.clientName) + '</span><span class="small muted">à facturer</span></a>'); }); card('repairs', 'Véhicules prêts', r, '#/atelier', ''); }, function () { box.repairs = ''; draw(); })); else box.repairs = '';
    if (a.S.owner || can(['atelier'])) a.sub(a.db.collection('appointments').where('date', '==', today()).onSnapshot(function (q) { var r = []; q.forEach(function (d) { var x = d.data(); if (x.status === 'prevu') r.push('<a class="item" href="#/atelier/rdv/' + encodeURIComponent(d.id) + '"><span class="time">' + esc(x.time || '') + '</span><span class="grow">' + esc(x.clientName) + ' · ' + esc(x.plate || '') + ' · ' + esc(x.motif || '') + '</span></a>'); }); card('rdv', 'Rendez-vous d\'aujourd\'hui', r, '#/atelier/rdv', 'grey'); }, function () { box.rdv = ''; draw(); })); else box.rdv = '';
    /* Devis à décider : dépassés (plus de 15 jours) ou repris de l'ancien logiciel et pas encore triés. */
    if (window.SU_QUOTES && (a.S.owner || can(['comptable'])))
      a.sub(a.db.collection('quotes').where('status', 'in', ['attente', 'accepte', 'ancien']).onSnapshot(function (q) {
        var late = [], tri = 0; q.forEach(function (d) { var x = d.data(); if (x.status === 'ancien') { tri++; return; } if (window.SU_QUOTES.isLate(x)) late.push('<a class="item" href="#/devis/' + encodeURIComponent(d.id) + '"><span class="grow"><b>' + esc(x.no) + '</b> · ' + esc((x.client && x.client.name) || 'Client') + '</span><span class="badge out">dépassé · ' + a.fmt(x.total) + ' F</span></a>'); });
        if (tri) late.unshift('<a class="item" href="#/devis"><span class="grow"><b>' + tri + ' devis à trier</b><div class="small muted">exécuté ou non exécuté</div></span><span class="badge warn">à trier</span></a>');
        card('quotes', 'Devis à décider', late, '#/devis');
      }, function () { box.quotes = ''; draw(); }));
    else box.quotes = '';
    a.sub(SU_DATA.products.onSnapshot(function (q) {
      var r = [], ao = a.agroOnly && a.agroOnly(); q.forEach(function (d) { if (d.data().hasVariants) return; if (ao && !SU_IS_AGRO(d.data().cat)) return; if (!window.SU_IS_RECENT(Object.assign({ id: d.id }, d.data()))) return; var p = d.data(), al = typeof p.alertAt === 'number' ? p.alertAt : (window.SU_DEFAULT_ALERT || 0); if (typeof p.qty === 'number' && p.qty <= al && !(p.own && p.qty <= 0)) r.push('<a class="item" href="#/stock/' + d.id + '"><span class="grow">' + esc(p.name) + '</span><span class="badge ' + (p.qty <= 0 ? 'out' : 'warn') + '">' + (p.qty <= 0 ? 'rupture' : a.fmt(p.qty) + ' · seuil ' + al) + '</span></a>'); });
      card('stock', 'Stock à commander', r, '#/achats/commander');
      box.stock += '<div class="small" style="padding:4px 2px"><a href="#/stock" data-stockf="commander">Voir toutes les pièces à commander ›</a></div>';
      draw();
    }, function () { box.stock = ''; draw(); }));
    /* Remboursements à confirmer (v840) : un retour noté attend que le vendeur confirme le remboursement ; il reste ici tant que ce n'est pas fait. */
    var RV = {};
    if (window.SU_CLIENTS && window.SU_CLIENTS.returnView && (a.S.owner || can(['comptable'])))
      a.sub(a.db.collection('returns').where('st', '==', 'attente').onSnapshot(function (q) { var r = []; RV = {}; q.forEach(function (d) { var x = d.data(); x._id = d.id; RV[d.id] = x; r.push('<div class="item" role="button" tabindex="0" data-rv="' + esc(d.id) + '" style="cursor:pointer"><span class="grow"><b>' + esc(x.clientName || 'Client') + '</b> · ' + esc(x.no || x.saleNo || '') + '<div class="small muted">' + esc(window.SU_CLIENTS.retWhat(x)) + (x.byName ? ' · noté par ' + esc(x.byName) : '') + '</div></span><span class="badge warn">' + a.fmt(x.amount) + ' F</span></div>'); }); card('rets', 'Remboursements à confirmer', r, '#/ventes'); }, function () { box.rets = ''; draw(); }));
    else box.rets = '';
    var alL = document.getElementById('alL'); if (alL) alL.addEventListener('click', function (e) { var x = e.target.closest('[data-stockf]'); if (x) window.SU_STOCK_F = x.dataset.stockf; var v = e.target.closest('[data-rv]'); if (v && RV[v.dataset.rv]) window.SU_CLIENTS.returnView(RV[v.dataset.rv]); });
    /* Avances de clients (v1007) : l'argent reçu sans savoir pour quoi reste ici tant qu'il n'est pas utilisé ou rendu. */
    if (window.SU_AVANCE && window.SU_AVANCE.canNote()) window.SU_AVANCE.alerts().then(function (L) { card('avc', 'Avances de clients à utiliser', window.SU_NEUF(L, function (x) { return x.t; }).map(function (x) { return '<a class="item" href="' + x.href + '"><span class="grow"><b>' + esc(x.title) + '</b><div class="small muted">' + esc(x.sub) + '</div></span><span class="badge warn">' + a.fmt(x.left) + ' F</span></a>'; }), '#/clients'); }, function () { box.avc = ''; draw(); });
    else box.avc = '';
    /* Commandes de clients (v1030) : pièce arrivée à remettre, en retard, ou pas encore commandée. */
    if (window.SU_CCLI && (a.S.owner || can(['comptable', 'atelier']))) window.SU_CCLI.alerts().then(function (L) { card('cc', 'Commandes clients', window.SU_NEUF(L, function (x) { return x.t; }).map(function (x) { return '<a class="item" href="' + x.href + '"><span class="grow"><b>' + esc(x.title) + '</b><div class="small muted">' + esc(x.sub) + '</div></span></a>'; }), window.SU_CCLI.URL); }, function () { box.cc = ''; draw(); });
    else box.cc = '';
    if (window.SU_CLIENTS && (a.S.owner || can(['comptable'])))
      window.SU_CLIENTS.watchDebts(function (D) {
        var r = window.SU_NEUF(D.sales.filter(function (s) { var t = a.toDate(s.at); return s.status !== 'annulee' && s.left > 0 && t && Date.now() - t > 30 * 86400000; }), function (s) { return s.at; })
          .map(function (s) { return '<a class="item" href="#/clients/' + esc(s.clientKey || '') + '"><span class="grow"><b>' + esc((s.client && s.client.name) || 'Client') + '</b> · ' + esc(s.no) + '</span><span class="badge out">' + a.fmt(s.left) + ' F</span></a>'; });
        card('debts', 'Clients en retard de paiement (+30 jours)', r, '#/clients');
      });
    else box.debts = '';
    if (window.SU_PURCH && (a.S.owner || can(['comptable'])))
      window.SU_PURCH.watch(function (D) {
        var r = window.SU_NEUF(D.pur.filter(function (p) { return p.left > 0 && p.status === 'recue'; }), function (p) { return p.createdAt; }).map(function (p) { return '<a class="item" href="#/achats/' + esc(p.id) + '"><span class="grow"><b>' + esc(p.supplierName || '') + '</b> · ' + esc(p.no) + '</span><span class="badge warn">' + a.fmt(p.left) + ' F</span></a>'; });
        card('supp', 'Factures fournisseurs à payer', r, '#/achats');
      });
    else box.supp = '';
  };
})();
