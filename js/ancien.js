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
      var q = +l.quantity || 0, pu = +l.pu || 0, tot = l.total != null ? +l.total : q * pu;
      return '<div class="item"><span class="grow">' + esc(l.name || '') + '<div class="small muted">' + (l.code ? esc(l.code) + ' · ' : '') + a.fmt(q) + (l.unit ? ' ' + esc(l.unit) : '') +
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

  // ---------- La page « Ancien logiciel » : les mêmes listes et les mêmes colonnes que dans l'ancien ----------
  var st = function (v) { return STAT[v] || v || ''; }, M$ = function (v) { return v == null || v === '' ? '' : F(v); }, D$ = function (r) { return fr(r.date) + (String(r.date || '').length > 10 ? ' ' + String(r.date).slice(11, 16) : ''); };
  var payB = function (r) { return r.payment_status ? '<span class="badge ' + (r.payment_status === 'paid' ? 'ok' : r.payment_status === 'partial' ? 'warn' : 'out') + '">' + A().esc(st(r.payment_status)) + '</span>' : ''; };
  /* Colonnes : [titre, valeur(r), 'n' = nombre à droite, 'h' = déjà en HTML] */
  var COLS = {
    sales: [['Date', D$], ['Référence', 'Ref'], ['Ajouté par', 'created_by'], ['Client', 'client_name'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.statut); }], ['Total', function (r) { return M$(r.GrandTotal); }, 'n'], ['Payé', function (r) { return M$(r.paid_amount); }, 'n'], ['Dû', function (r) { return M$(r.due); }, 'n'], ['Paiement', payB, 'h']],
    purchases: [['Date', D$], ['Référence', 'Ref'], ['Fournisseur', 'provider_name'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.statut); }], ['Total', function (r) { return M$(r.GrandTotal); }, 'n'], ['Payé', function (r) { return M$(r.paid_amount); }, 'n'], ['Dû', function (r) { return M$(r.due); }, 'n'], ['Paiement', payB, 'h']],
    rs: [['Date', D$], ['Référence', 'Ref'], ['Client', 'client_name'], ['Facture', 'sale_ref'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.statut); }], ['Total', function (r) { return M$(r.GrandTotal); }, 'n'], ['Payé', function (r) { return M$(r.paid_amount); }, 'n'], ['Dû', function (r) { return M$(r.due); }, 'n'], ['Paiement', payB, 'h']],
    rp: [['Date', D$], ['Référence', 'Ref'], ['Fournisseur', 'provider_name'], ['Achat', 'purchase_ref'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.statut); }], ['Total', function (r) { return M$(r.GrandTotal); }, 'n'], ['Payé', function (r) { return M$(r.paid_amount); }, 'n'], ['Dû', function (r) { return M$(r.due); }, 'n'], ['Paiement', payB, 'h']],
    expenses: [['Date', D$], ['Référence', 'Ref'], ['Détails', 'details'], ['Montant', function (r) { return M$(r.amount); }, 'n'], ['Catégorie', 'category_name'], ['Entrepôt', 'warehouse_name'], ['Payé par', function (r) { return METH[r.payment_method] || r.payment_method || ''; }], ['Compte', 'account_name']],
    quotations: [['Date', D$], ['Référence', 'Ref'], ['Client', 'client_name'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.statut); }], ['Total', function (r) { return M$(r.GrandTotal); }, 'n']],
    adjustments: [['Date', D$], ['Référence', 'Ref'], ['Entrepôt', 'warehouse_name'], ['Articles', function (r) { return r.items != null ? r.items : (r.L || []).length; }, 'n']],
    clients: [['Code', 'code'], ['Nom', 'name'], ['Téléphone', 'phone'], ['Ville', 'city'], ['Total des ventes', function (r) { return M$(r.total_amount); }, 'n'], ['Payé', function (r) { return M$(r.total_paid); }, 'n'], ['Dû', function (r) { return M$(r.due); }, 'n'], ['Dû sur retours', function (r) { return +r.return_Due ? M$(r.return_Due) : ''; }, 'n']],
    accounts: [['Numéro', 'account_num'], ['Nom du compte', 'account_name'], ['Solde', function (r) { return M$(r.balance); }, 'n']],
    payment_methods: [['Nom', 'name'], ['Espèces', function (r) { return r.is_cash ? 'oui' : ''; }], ['Actif', function (r) { return r.is_active ? 'oui' : 'non'; }]],
    shipments: [['Date', D$], ['Référence', 'shipment_ref'], ['Facture', 'sale_ref'], ['Client', 'customer_name'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.status); }]],
    counts: [['Date', D$], ['Entrepôt', 'warehouse_name'], ['Catégorie', 'category_name'], ['Fichier', 'file_stock']],
    employees: [['Prénom', 'firstname'], ['Nom', 'lastname'], ['Téléphone', 'phone'], ['Société', 'company_name'], ['Service', 'department_name'], ['Poste', 'designation_name']],
    users: [['Prénom', 'firstname'], ['Nom', 'lastname'], ['Identifiant', 'username'], ['E-mail', 'email'], ['Téléphone', 'phone'], ['Actif', function (r) { return r.statut ? 'oui' : 'non'; }]],
    categories: [['Code', 'code'], ['Nom', 'name']], brands: [['Nom', 'name'], ['Description', 'description']],
    units: [['Nom', 'name'], ['Abrégé', 'ShortName'], ['Opération', function (r) { return (r.operator || '') + ' ' + (r.operator_value != null ? r.operator_value : ''); }]],
    warehouses: [['Nom', 'name'], ['Ville', 'city'], ['Téléphone', 'mobile'], ['Pays', 'country']], expenses_category: [['Nom', 'name'], ['Description', 'description']]
  };
  var REF = { clients: ['Clients', 'old-ref-clients'], providers: ['Fournisseurs', 'old-ref-providers'], products: ['Produits', 'old-ref-products-'], accounts: ['Comptes', 0], payment_methods: ['Moyens de paiement', 0], shipments: ['Expéditions', 0], counts: ['Inventaires', 0],
    employees: ['Employés', 0], users: ['Utilisateurs', 0], categories: ['Catégories', 0], brands: ['Marques', 0], units: ['Unités', 0], warehouses: ['Entrepôts', 0], expenses_category: ['Catégories de dépenses', 0] };
  var DICT = { id: 'N°', code: 'Code', name: 'Nom', phone: 'Téléphone', email: 'E-mail', city: 'Ville', country: 'Pays', adresse: 'Adresse', due: 'Dû', total_amount: 'Total', total_paid: 'Payé', cost: 'Prix d\'achat', price: 'Prix de vente', category: 'Catégorie', brand: 'Marque', unit: 'Unité', quantity: 'Quantité', type: 'Type', tax_number: 'N° fiscal', total_amount_return: 'Total des retours', total_paid_return: 'Retours payés', return_Due: 'Dû sur retours', created_at: 'Créé le', updated_at: 'Modifié le' };
  var MONEY = /^(total|due|paid|amount|balance|price|cost|GrandTotal|montant|return_Due)/i;
  function autoCols(l) {
    var seen = {}, keys = []; l.slice(0, 40).forEach(function (r) { Object.keys(r).forEach(function (k) { if (!seen[k] && typeof r[k] !== 'object') { seen[k] = 1; keys.push(k); } }); });
    var pref = ['code', 'name', 'phone', 'category', 'brand', 'cost', 'price', 'unit', 'quantity', 'city', 'total_amount', 'total_paid', 'due'];
    keys = pref.filter(function (k) { return seen[k]; }).concat(keys.filter(function (k) { return pref.indexOf(k) < 0 && k !== 'id' && !/_id$|_at$|ecommerce|is_/.test(k); })).slice(0, 9);
    return keys.map(function (k) { return [DICT[k] || k, MONEY.test(k) ? function (r) { return M$(r[k]); } : k, MONEY.test(k) || k === 'quantity' ? 'n' : '']; });
  }
  function refList(kind) {
    var O = A().db.collection('ownerData'), R = REF[kind], get = function (id) { cache[id] = cache[id] || O.doc(id).get().then(function (d) { return d.exists ? d.data() : {}; }).catch(function () { delete cache[id]; return {}; }); return cache[id]; };
    if (!R[1]) return get('old-ref-divers').then(function (d) { return d[kind] || []; });
    if (kind === 'products') return Promise.all([1, 2, 3].map(function (i) { return get(R[1] + i); })).then(function (p) { return [].concat.apply([], p.map(function (x) { return x.list || []; })); });
    return get(R[1]).then(function (d) { return d.list || []; });
  }
  /* Une ligne d'une liste de référence : toutes ses informations, telles qu'elles étaient. */
  function refSheet(kind, r) {
    var a = A(), esc = a.esc;
    a.sheet('<h2>' + esc(REF[kind][0]) + ' · ' + esc(r.name || r.account_name || r.Ref || r.shipment_ref || r.firstname || '') + '</h2><div class="row" style="margin-top:6px"><span class="badge grey">Ancien logiciel</span></div><div class="card list" style="margin-top:10px">' +
      Object.keys(r).filter(function (k) { return typeof r[k] !== 'object'; }).map(function (k) { return '<div class="item"><span class="grow muted">' + esc(DICT[k] || k) + '</span><span style="text-align:right;max-width:60%;overflow-wrap:anywhere">' + esc(MONEY.test(k) ? F(r[k]) : String(r[k])) + '</span></div>'; }).join('') +
      '</div><button class="btn ghost full" id="oOk" style="margin-top:10px">Fermer</button>', function (el, close) { el.querySelector('#oOk').onclick = close; });
  }
  function table(cols, l, max) {
    var esc = A().esc;
    return '<div class="o-tw"><table class="o-tb"><thead><tr>' + cols.map(function (c) { return '<th' + (c[2] === 'n' ? ' class="n"' : '') + '>' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      l.slice(0, max).map(function (r, i) { return '<tr data-o="' + i + '" tabindex="0">' + cols.map(function (c) { var v = typeof c[1] === 'function' ? c[1](r) : r[c[1]]; v = v == null ? '' : v; return '<td' + (c[2] === 'n' ? ' class="n"' : '') + '>' + (c[2] === 'h' ? v : esc(String(v))) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  var cur = { kind: 'sales', ym: '', q: '', max: 200 };
  window.SU_VIEWS.ancien = function (arg) {
    var a = A(), esc = a.esc; if (arg && (KIND[arg] || REF[arg])) { if (cur.kind !== arg) { cur.ym = ''; cur.q = ''; cur.max = 200; } cur.kind = arg; }
    var isRef = !!REF[cur.kind], chip = function (k, label) { return '<a class="chip' + (cur.kind === k ? ' on' : '') + '" href="#/ancien/' + k + '" style="display:inline-flex;align-items:center;text-decoration:none">' + label + '</a>'; };
    a.shell('ancien', '<div class="stack"><div class="head"><div><h1>Ancien logiciel</h1><div class="muted">Tout ce que contenait l\'ancien logiciel, dans les mêmes listes et les mêmes colonnes. C\'est une copie fidèle : rien ne se modifie ici.</div></div></div>' +
      '<div class="o-kh">Les pièces</div><div class="chips">' + ORDER.map(function (k) { return chip(k, KIND[k][0]); }).join('') + '</div>' +
      '<div class="o-kh">Les listes</div><div class="chips">' + Object.keys(REF).map(function (k) { return chip(k, REF[k][0]); }).join('') + '</div>' +
      '<div id="oS" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px"></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' + (isRef ? '' : '<label class="row small muted" style="gap:6px">Mois : <select class="input sm-input" id="oM" style="width:auto;min-width:190px"></select></label>') + '<input class="input grow" id="oQ" type="search" placeholder="Chercher : numéro, nom, téléphone, article" value="' + esc(cur.q) + '" style="min-width:220px"></div>' +
      '<div class="card" id="oL"><div class="empty">Chargement…</div></div></div>');
    var list = [], cols = COLS[cur.kind];
    var draw = function () {
      var el = document.getElementById('oL'); if (!el) return; var q = cur.q.trim().toLowerCase();
      var l = !q ? list : list.filter(function (r) { return JSON.stringify(r).toLowerCase().indexOf(q) >= 0; }), c = cols || autoCols(list);
      el.innerHTML = l.length ? table(c, l, cur.max) + '<div class="o-ft"><span>' + a.fmt(Math.min(l.length, cur.max)) + ' sur ' + a.fmt(l.length) + ' ligne(s)</span>' + (l.length > cur.max ? '<button class="btn ghost sm" id="oMore">Afficher 200 de plus</button>' : '') + '</div>' : '<div class="empty">' + (list.length ? 'Rien ne correspond à la recherche.' : 'Cette liste est vide.') + '</div>';
      el.querySelectorAll('tr[data-o]').forEach(function (n) { var go = function () { var r = l[+n.dataset.o]; if (isRef) refSheet(cur.kind, r); else sheet(cur.kind, r); }; n.onclick = go; n.onkeydown = function (e) { if (e.key === 'Enter') go(); }; });
      var more = document.getElementById('oMore'); if (more) more.onclick = function () { cur.max += 200; draw(); };
    };
    var kpi = function (t, v, s) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v">' + v + '</div>' + (s ? '<div class="small muted">' + s + '</div>' : '') + '</div>'; };
    if (isRef) {
      refList(cur.kind).then(function (l) { var S = document.getElementById('oS'); if (!S) return; list = l; S.innerHTML = kpi(REF[cur.kind][0], a.fmt(l.length), 'tels qu\'ils étaient dans l\'ancien logiciel'); draw(); });
    } else index().then(function (ix) {
      var S = document.getElementById('oS'), M = document.getElementById('oM'), el = document.getElementById('oL'); if (!S) return;
      var K = ix && ix.kinds && ix.kinds[cur.kind];
      if (!K) { S.innerHTML = ''; el.innerHTML = '<div class="empty">La copie de l\'ancien logiciel n\'est pas encore enregistrée ici.</div>'; return; }
      var months = Object.keys(K.months || {}).sort().reverse(); if (cur.ym !== 'tout' && (!cur.ym || months.indexOf(cur.ym) < 0)) cur.ym = months[0] || '';
      S.innerHTML = kpi(KIND[cur.kind][0], a.fmt(K.n), 'du ' + fr(K.first) + ' au ' + fr(K.last)) + (cur.kind === 'adjustments' ? '' : kpi('Total', F(K.g), 'toutes les pièces')) + (K.due ? kpi('Reste à payer', F(K.due), 'au jour de la copie') : '') + kpi('Copie faite le', fr(ix.at || ''), 'ancien logiciel : ' + a.fmt(K.src) + ' pièces');
      M.innerHTML = months.map(function (m) { var x = K.months[m]; return '<option value="' + m + '"' + (m === cur.ym ? ' selected' : '') + '>' + esc(a.cap(ymLabel(m))) + ' · ' + x.n + '</option>'; }).join('') + '<option value="tout"' + (cur.ym === 'tout' ? ' selected' : '') + '>Tous les mois · ' + K.n + '</option>';
      var loadM = function () {
        el.innerHTML = '<div class="empty">Chargement…</div>';
        (cur.ym === 'tout' ? Promise.all(months.map(function (m) { return month(cur.kind, m); })).then(function (ls) { return [].concat.apply([], ls); }) : month(cur.kind, cur.ym)).then(function (l) { list = l.slice().sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); }); draw(); });
      };
      M.onchange = function () { cur.ym = this.value; cur.max = 200; loadM(); };
      if (cur.ym) loadM(); else el.innerHTML = '<div class="empty">Aucune pièce.</div>';
    });
    document.getElementById('oQ').oninput = function () { cur.q = this.value; cur.max = 200; draw(); };
  };
})();
