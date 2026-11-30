/* Gestion SU — Ancien logiciel : tout ce qui a été copié de saau.seneges.com, pièce par pièce
   (ventes avec leurs articles et leurs paiements, achats, retours, dépenses, devis, ajustements de stock).
   Rangé par mois dans « ownerData/old-<sorte>-<AAAA-MM> » : on ne lit que le mois demandé (1 lecture), jamais tout.
   « ownerData/old-index » : la liste des mois, le nombre de pièces et les totaux de chaque sorte.
   Rien ne se modifie ici : c'est une archive, en lecture seule. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var KIND = {
    sales: ['Ventes', 'Vente', 'client_name', 'client_tele'], purchases: ['Achats', 'Achat', 'provider_name', 'provider_tele'],
    rs: ['Retours de ventes', 'Retour de vente', 'client_name', 'client_tele'], rp: ['Retours d\'achats', 'Retour d\'achat', 'provider_name', 'provider_tele'],
    expenses: ['Dépenses', 'Dépense', 'category_name', ''], quotations: ['Devis', 'Devis', 'client_name', 'client_tele'], adjustments: ['Ajustements de stock', 'Ajustement', 'warehouse_name', '']
  };
  var ORDER = ['sales', 'purchases', 'rs', 'rp', 'expenses', 'quotations', 'adjustments'];
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var STAT = { paid: 'Payée', unpaid: 'Non payée', partial: 'Payée en partie', completed: 'Terminée', received: 'Reçue', pending: 'En attente', ordered: 'Commandée', sent: 'Envoyé', canceled: 'Annulée' };
  var METH = { Cash: 'Espèces', cash: 'Espèces', 'Credit Card': 'Carte bancaire', Check: 'Chèque', cheque: 'Chèque', 'bank transfer': 'Virement', 'Bank transfer': 'Virement', other: 'Autre', Other: 'Autre', 'Western Union': 'Western Union', TPE: 'TPE' };
  function fr(d) { d = String(d || ''); return d.length >= 10 ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : d; }
  function ymLabel(ym) { return MOIS[+ym.slice(5) - 1] + ' ' + ym.slice(0, 4); }
  function amt(r) { return +(r.GrandTotal != null ? r.GrandTotal : r.amount) || 0; }
  function F(v) { return A().fmt(Math.round(+v || 0)) + ' F'; }

  var cache = {}, idxP = null;
  function index(force) {
    if (idxP && !force) return idxP;
    idxP = A().db.collection('ownerData').doc('old-index').get().then(function (d) { return d.exists ? d.data() : null; }).catch(function () { idxP = null; return null; });
    return idxP;
  }
  function month(kind, ym) {
    var k = kind + '-' + ym; if (cache[k]) return cache[k];
    cache[k] = A().db.collection('ownerData').doc('old-' + k).get().then(function (d) { return d.exists ? (d.data().list || []) : []; }).catch(function () { delete cache[k]; return []; });
    return cache[k];
  }
  /* Les pièces d'une sorte entre deux dates (AAAA-MM-JJ). On ne lit que les mois qui existent dans la période. */
  function rows(kind, from, to) {
    return index().then(function (ix) {
      var ms = ix && ix.kinds && ix.kinds[kind] ? Object.keys(ix.kinds[kind].months || {}) : [];
      ms = ms.filter(function (m) { return m >= from.slice(0, 7) && m <= to.slice(0, 7); });
      return Promise.all(ms.map(function (m) { return month(kind, m); })).then(function (ls) {
        var out = []; ls.forEach(function (l) { l.forEach(function (r) { var d = String(r.date || '').slice(0, 10); if (d >= from && d <= to) out.push(r); }); });
        return out.sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); });
      });
    });
  }

  /* La fiche complète d'une pièce de l'ancien logiciel. */
  function sheet(kind, r) {
    var a = A(), esc = a.esc, K = KIND[kind], who = r[K[2]] || '', tel = K[3] ? r[K[3]] : '';
    var line = function (l, v, b) { return '<div class="item"><span class="grow' + (b ? '' : ' muted') + '">' + (b ? '<b>' + l + '</b>' : l) + '</span>' + (b ? '<b style="font-size:17px">' + v + '</b>' : '<span>' + v + '</span>') + '</div>'; };
    var h = '<h2>' + esc(K[1]) + ' ' + esc(r.Ref || '') + '</h2><div class="muted small">' + esc(fr(r.date)) + (String(r.date || '').length > 10 ? ' à ' + esc(String(r.date).slice(11, 16)) : '') +
      (who ? ' · ' + esc(who) : '') + (tel ? ' · ' + esc(tel) : '') + (r.warehouse_name && kind !== 'adjustments' ? ' · ' + esc(r.warehouse_name) : '') + (r.created_by ? ' · par ' + esc(r.created_by) : '') + '</div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px"><span class="badge grey">Ancien logiciel</span>' + (r.statut ? '<span class="badge info">' + esc(STAT[r.statut] || r.statut) + '</span>' : '') +
      (r.payment_status ? '<span class="badge ' + (r.payment_status === 'paid' ? 'ok' : 'out') + '">' + esc(STAT[r.payment_status] || r.payment_status) + '</span>' : '') +
      (r.sale_ref ? '<span class="badge">facture ' + esc(r.sale_ref) + '</span>' : '') + (r.purchase_ref ? '<span class="badge">achat ' + esc(r.purchase_ref) + '</span>' : '') +
      (r.sale_has_return === 'yes' || r.purchase_has_return === 'yes' ? '<span class="badge warn">a un retour</span>' : '') + '</div>';
    var L = r.L || [];
    if (L.length) h += '<div class="card list" style="margin-top:10px">' + L.map(function (l) {
      var q = +l.quantity || 0, pu = +(l.Unit_price != null ? l.Unit_price : (l.Net_price != null ? l.Net_price : l.price)) || 0, tot = l.total != null ? +l.total : q * pu;
      return '<div class="item"><span class="grow">' + esc(l.name || '') + '<div class="small muted">' + (l.code ? esc(l.code) + ' · ' : '') + a.fmt(q) + (l.unit_sale || l.unit_purchase || l.unit ? ' ' + esc(l.unit_sale || l.unit_purchase || l.unit) : '') +
        (kind === 'adjustments' ? ' · ' + (l.type === 'sub' ? 'retiré du stock' : 'ajouté au stock') : ' × ' + F(pu)) + (+l.discount ? ' · remise ' + a.fmt(l.discount) : '') + '</div></span>' + (kind === 'adjustments' ? '' : '<b>' + F(tot) + '</b>') + '</div>';
    }).join('') + '</div>';
    if (kind === 'expenses') h += '<div class="card list" style="margin-top:10px">' + line('Catégorie', esc(r.category_name || '')) + (r.details ? line('Détail', esc(r.details)) : '') + line('Payé par', esc(METH[r.payment_method] || r.payment_method || '')) + (r.account_name && r.account_name !== 'N/D' ? line('Compte', esc(r.account_name)) : '') + line('Montant', F(r.amount), true) + '</div>';
    else if (kind !== 'adjustments') h += '<div class="card list" style="margin-top:10px">' + (+r.discount ? line('Remise', '− ' + F(r.discount)) : '') + (+r.shipping ? line('Livraison', F(r.shipping)) : '') + (+r.TaxNet ? line('Taxe', F(r.TaxNet)) : '') +
      line('Total', F(r.GrandTotal), true) + (r.paid_amount != null ? line('Payé', F(r.paid_amount)) : '') + (+r.due ? line('Reste à payer', '<b style="color:#c1502a">' + F(r.due) + '</b>') : '') + '</div>';
    var P = r.P || [];
    if (P.length) h += '<div class="card"><div class="card-h">Paiements <span class="muted small">' + P.length + '</span></div><div class="list">' + P.map(function (p) { return '<div class="item"><span class="grow">' + esc(fr(p.date)) + ' · ' + esc(METH[p.payment_method] || p.payment_method || '') + '<div class="small muted">' + esc(p.Ref || '') + (p.account_name && p.account_name !== 'N/D' ? ' · ' + esc(p.account_name) : '') + (p.user_name ? ' · ' + esc(p.user_name) : '') + '</div></span><b>' + F(p.montant) + '</b></div>'; }).join('') + '</div></div>';
    if (r.note || r.notes) h += '<div class="note small" style="margin-top:10px">Note : ' + esc(r.note || r.notes) + '</div>';
    a.sheet(h + '<button class="btn ghost full" id="oOk" style="margin-top:10px">Fermer</button>', function (el, close) { el.querySelector('#oOk').onclick = close; });
  }
  function rowHTML(kind, r, i, showAmt) {
    var esc = A().esc, K = KIND[kind];
    return '<button type="button" class="item" data-o="' + i + '"><span class="grow"><b>' + esc(r.Ref || K[1]) + '</b> · ' + esc(r[K[2]] || '') + '<div class="small muted">' + esc(fr(r.date)) + (r.details ? ' · ' + esc(String(r.details).slice(0, 60)) : '') + (L(r) ? ' · ' + L(r) + ' article(s)' : '') +
      (+r.due ? ' · reste ' + F(r.due) : '') + '</div></span>' + (showAmt === false ? '' : '<b>' + F(showAmt === 'due' ? r.due : amt(r)) + '</b>') + '<span class="db-go">›</span></button>';
  }
  function L(r) { return (r.L || []).length; }

  window.SU_OLD = { index: index, month: month, rows: rows, sheet: sheet, rowHTML: rowHTML, KIND: KIND, F: F };

  // ---------- La page « Ancien logiciel » ----------
  var cur = { kind: 'sales', ym: '', q: '' };
  window.SU_VIEWS.ancien = function (arg) {
    var a = A(), esc = a.esc; if (arg && KIND[arg]) { if (cur.kind !== arg) cur.ym = ''; cur.kind = arg; }
    a.shell('ancien', '<div class="stack"><div class="head"><div><h1>Ancien logiciel</h1><div class="muted">Tout ce qui a été copié de l\'ancien logiciel, pièce par pièce. C\'est une archive : rien ne se modifie ici.</div></div></div>' +
      '<div class="chips" id="oK">' + ORDER.map(function (k) { return '<a class="chip' + (cur.kind === k ? ' on' : '') + '" href="#/ancien/' + k + '" style="display:inline-flex;align-items:center;text-decoration:none">' + KIND[k][0] + '</a>'; }).join('') + '</div>' +
      '<div id="oS" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px"></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap"><label class="row small muted" style="gap:6px">Mois : <select class="input sm-input" id="oM" style="width:auto;min-width:170px"></select></label><input class="input grow" id="oQ" type="search" placeholder="Chercher dans ce mois : numéro, nom, téléphone, article" value="' + esc(cur.q) + '" style="min-width:220px"></div>' +
      '<div class="card list" id="oL"><div class="empty">Chargement…</div></div></div>');
    var list = [];
    var draw = function () {
      var el = document.getElementById('oL'); if (!el) return; var q = cur.q.trim().toLowerCase();
      var l = !q ? list : list.filter(function (r) { return JSON.stringify(r).toLowerCase().indexOf(q) >= 0; });
      el.innerHTML = l.length ? l.slice(0, 400).map(function (r, i) { return rowHTML(cur.kind, r, i, cur.kind === 'adjustments' ? false : undefined); }).join('') + (l.length > 400 ? '<div class="empty">Encore ' + (l.length - 400) + ' pièces : précisez la recherche.</div>' : '') : '<div class="empty">' + (list.length ? 'Rien ne correspond à la recherche.' : 'Aucune pièce pour ce mois.') + '</div>';
      el.querySelectorAll('[data-o]').forEach(function (n) { n.onclick = function () { sheet(cur.kind, l[+n.dataset.o]); }; });
    };
    index().then(function (ix) {
      var S = document.getElementById('oS'), M = document.getElementById('oM'), el = document.getElementById('oL'); if (!S) return;
      var K = ix && ix.kinds && ix.kinds[cur.kind];
      if (!K) { S.innerHTML = ''; el.innerHTML = '<div class="empty">La copie de l\'ancien logiciel n\'est pas encore enregistrée ici.</div>'; return; }
      var months = Object.keys(K.months || {}).sort().reverse(); if (!cur.ym || months.indexOf(cur.ym) < 0) cur.ym = months[0] || '';
      var kpi = function (t, v, s) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v">' + v + '</div>' + (s ? '<div class="small muted">' + s + '</div>' : '') + '</div>'; };
      S.innerHTML = kpi(KIND[cur.kind][0] + ' copiés', a.fmt(K.n), 'du ' + fr(K.first) + ' au ' + fr(K.last)) + (cur.kind === 'adjustments' ? '' : kpi('Total', F(K.g), 'toutes les pièces')) + (K.due ? kpi('Reste à payer', F(K.due), 'au jour de la copie') : '') + kpi('Copie faite le', fr(ix.at || ''), 'ancien logiciel : ' + a.fmt(K.src) + ' pièces');
      M.innerHTML = months.map(function (m) { var x = K.months[m]; return '<option value="' + m + '"' + (m === cur.ym ? ' selected' : '') + '>' + esc(a.cap(ymLabel(m))) + ' · ' + x.n + '</option>'; }).join('');
      var loadM = function () { el.innerHTML = '<div class="empty">Chargement…</div>'; month(cur.kind, cur.ym).then(function (l) { list = l.slice().sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); }); draw(); }); };
      M.onchange = function () { cur.ym = this.value; loadM(); };
      if (cur.ym) loadM(); else el.innerHTML = '<div class="empty">Aucune pièce.</div>';
    });
    document.getElementById('oQ').oninput = function () { cur.q = this.value; draw(); };
  };
})();
