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
  var STAT = { paid: 'Payée', unpaid: 'Non payée', partial: 'Payée en partie', completed: 'Terminée', received: 'Reçue', pending: 'En attente', ordered: 'Commandée', sent: 'Envoyé', canceled: 'Annulée', joined: 'Réunie dans une autre facture' }; /* joined : vente de la caisse payée avec la facture de sortie de l'atelier (v1029) */
  var METH = { Cash: 'Espèces', cash: 'Espèces', 'Credit Card': 'Carte bancaire', Check: 'Chèque', cheque: 'Chèque', 'bank transfer': 'Virement', 'Bank transfer': 'Virement', other: 'Autre', Other: 'Autre', 'Western Union': 'Western Union', TPE: 'TPE' };
  function fr(d) { d = String(d || ''); return d.length >= 10 ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : d; }
  function ymLabel(ym) { return MOIS[+ym.slice(5) - 1] + ' ' + ym.slice(0, 4); }
  function amt(r) { return +(r.GrandTotal != null ? r.GrandTotal : r.amount) || 0; }
  function F(v) { return A().fmt(Math.round(+v || 0)) + ' F'; }

  var cache = {}, idxP = null;
  /* Rapide (demande du propriétaire, 12/12/2026) : la copie de l'appareil d'abord, puis le serveur ; s'il a du nouveau, la liste se redessine (HR). */
  var HR = null;
  function fget(q, onFresh) { var a = A(); return a.fastGet ? a.fastGet(q, function () { if (onFresh) onFresh(); if (HR) HR(); }) : q.get(); }
  /* Une facture vient d'être modifiée (js/factedit.js) : la liste affichée se relit toute seule, sans « Chargement… » (v830). */
  window.addEventListener('su-facture', function () { if (HR) setTimeout(function () { if (HR) HR(); }, 250); });
  function index(force) {
    if (idxP && !force) return idxP;
    idxP = fget(A().db.collection('ownerData').doc('old-index'), function () { idxP = null; }).then(function (d) { return d.exists ? d.data() : null; }).catch(function () { idxP = null; return null; });
    return idxP;
  }
  function month(kind, ym) {
    var k = kind + '-' + ym;
    if (!cache[k]) cache[k] = fget(A().db.collection('ownerData').doc('old-' + k), function () { delete cache[k]; }).then(function (d) { return d.exists ? (d.data().list || []) : []; }).catch(function () { delete cache[k]; return []; });
    return kind === 'sales' ? cache[k].then(withNewPays) : cache[k];
  }
  /* Règle : on respecte ce qui est enregistré. Une facture de l'ancien logiciel payée ensuite dans le nouveau
     (paiement ou avoir enregistré par le gérant) n'est plus « due » : la copie de l'ancien logiciel ne bouge pas,
     on ajoute seulement par-dessus ce qui a été encaissé depuis. Même calcul que la page Clients. */
  var npP = null, npAt = 0;
  function newPays() {
    if (npP && Date.now() - npAt < 60e3) return npP;
    var db = A().db, rg = function (c) { return db.collection(c).where('saleId', '>=', 'saau-').where('saleId', '<', 'saau-~').get(); };
    npAt = Date.now();
    npP = Promise.all([rg('payments'), rg('returns')]).then(function (r) {
      var m = {};
      var K = function (id) { return 'saau-' + window.SU_REF0(id); };
      r[0].forEach(function (d) { var p = d.data(), k = K(p.saleId); m[k] = (m[k] || 0) + (+p.amount || 0); });
      r[1].forEach(function (d) { var x = d.data(), k = K(x.saleId); if (x.refundMode === 'avoir') m[k] = (m[k] || 0) + (+x.amount || 0); });
      return m;
    }).catch(function () { npP = null; return {}; });
    return npP;
  }
  function withNewPays(list) {
    return newPays().then(function (m) {
      return list.map(function (r) {
        var got = m['saau-' + window.SU_REF0(r.Ref)] || 0, due = +r.due || 0; if (!(got > 0) || !(due > 0)) return r;
        var cut = Math.min(got, due), x = {}; Object.keys(r).forEach(function (k) { x[k] = r[k]; });
        x.paid_amount = (+r.paid_amount || 0) + cut; x.due = due - cut; x.payment_status = x.due > 0 ? 'partial' : 'paid'; x._newPaid = cut;
        return x;
      });
    });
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
      '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">' + (r.statut ? '<span class="badge info">' + esc(STAT[r.statut] || r.statut) + '</span>' : '') +
      (r.payment_status ? '<span class="badge ' + (r.payment_status === 'paid' ? 'ok' : 'out') + '">' + esc(STAT[r.payment_status] || r.payment_status) + '</span>' : '') +
      (r.sale_ref ? '<span class="badge">facture ' + esc(r.sale_ref) + '</span>' : '') + (r.purchase_ref ? '<span class="badge">achat ' + esc(r.purchase_ref) + '</span>' : '') +
      (r.sale_has_return === 'yes' || r.purchase_has_return === 'yes' ? '<span class="badge warn">a un retour</span>' : '') + '</div>';
    /* Une facture : les quatre petits boutons PDF, Imprimer, WhatsApp, Partager. */
    var FD = kind === 'sales' && window.SU_FIND && window.SU_DOCS ? window.SU_FIND : null; if (FD) h += FD.docBar();
    var L = r.L || [];
    if (L.length) h += '<div class="card list" style="margin-top:10px">' + L.map(function (l) {
      var q = +l.quantity || 0, pu = +l.pu || 0, tot = l.total != null ? +l.total : q * pu;
      return '<div class="item"><span class="grow">' + esc(l.name || '') + '<div class="small muted">' + (l.code ? esc(l.code) + ' · ' : '') + a.fmt(q) + (l.unit ? ' ' + esc(l.unit) : '') +
        (kind === 'adjustments' ? ' · ' + (l.type === 'sub' ? 'retiré du stock' : 'ajouté au stock') : ' × ' + F(pu)) + (+l.discount ? ' · remise ' + a.fmt(l.discount) : '') + '</div></span>' + (kind === 'adjustments' ? '' : '<b>' + F(tot) + '</b>') + '</div>';
    }).join('') + '</div>';
    if (kind === 'expenses') h += '<div class="card list" style="margin-top:10px">' + line('Catégorie', esc(r.category_name || '')) + (r.details ? line('Détail', esc(r.details)) : '') + line('Payé par', esc(METH[r.payment_method] || r.payment_method || '')) + (r.account_name && r.account_name !== 'N/D' ? line('Compte', esc(r.account_name)) : '') + line('Montant', F(r.amount), true) + '</div>';
    else if (kind !== 'adjustments') h += '<div class="card list" style="margin-top:10px">' + (+r.discount ? line('Remise', '− ' + F(r.discount)) : '') + (+r.shipping ? line('Livraison', F(r.shipping)) : '') + (+r.TaxNet ? line('Taxe', F(r.TaxNet)) : '') +
      line('Total', F(r.GrandTotal), true) + (r.paid_amount != null ? line('Payé', F(r.paid_amount)) : '') + (r._newPaid ? line('dont payé depuis', F(r._newPaid)) : '') + (+r.due ? line('Reste à payer', '<b style="color:#c1502a">' + F(r.due) + '</b>') : '') + '</div>';
    var P = r.P || [];
    if (P.length) h += '<div class="card"><div class="card-h">Paiements <span class="muted small">' + P.length + '</span></div><div class="list">' + window.SU_NEUF(P).map(function (p) { return '<div class="item"><span class="grow">' + esc(fr(p.date)) + ' · ' + esc(METH[p.payment_method] || p.payment_method || '') + '<div class="small muted">' + esc(p.Ref || '') + (p.account_name && p.account_name !== 'N/D' ? ' · ' + esc(p.account_name) : '') + (p.user_name ? ' · ' + esc(p.user_name) : '') + '</div></span><b>' + F(p.montant) + '</b></div>'; }).join('') + '</div></div>';
    if (r.note || r.notes) h += '<div class="note small" style="margin-top:10px">Note : ' + esc(r.note || r.notes) + '</div>';
    var canE = kind === 'sales' && window.SU_FACTEDIT && window.SU_FACTEDIT.can() && r.Ref && !r._native;
    if ((r._edits || []).length) h += '<div class="small muted" style="margin-top:6px">Modifiée ' + r._edits.length + ' fois · dernière : ' + esc(r._edits[r._edits.length - 1].byName || '') + ' (' + esc(r._edits[r._edits.length - 1].why || '') + ')</div>';
    a.sheet(h + (canE ? '<button class="btn ghost full" id="oEd" style="margin-top:10px">Modifier la facture</button>' : '') + '<button class="btn ghost full" id="oOk" style="margin-top:10px">Fermer</button>', function (el, close) { el.querySelector('#oOk').onclick = close;
      var ed = el.querySelector('#oEd'); if (ed) ed.onclick = function () { window.SU_FACTEDIT.editOld(r, function () { close(); }); }; /* par-dessus (règle du Retour, v955) : le Retour ramène à cette facture ; modifiée, elle se ferme et la liste se relit */
      if (FD) { var C = window.SU_COMPANY || {}; FD.bindDocBar(el, function () { return FD.oldPdf(r); }, 'Facture-' + String(r.Ref || 'vente').replace(/[^\w-]+/g, '_') + '.pdf', 'Bonjour' + (who ? ' ' + who : '') + ', voici votre facture ' + (r.Ref || '') + ' (' + a.fmt(+r.GrandTotal || 0) + ' F). Merci de votre confiance.\n' + (C.name || 'Saloum Univers Services Groupe'), tel); }
    });
  }
  function rowHTML(kind, r, i, showAmt) {
    var esc = A().esc, K = KIND[kind];
    return '<button type="button" class="item" data-o="' + i + '"><span class="grow"><b>' + esc(r.Ref || K[1]) + '</b> · ' + esc(r[K[2]] || '') + '<div class="small muted">' + esc(fr(r.date)) + (r.details ? ' · ' + esc(String(r.details).slice(0, 60)) : '') + (L(r) ? ' · ' + L(r) + ' article(s)' : '') +
      (+r.due ? ' · reste ' + F(r.due) : '') + '</div></span>' + (showAmt === false ? '' : '<b>' + F(showAmt === 'due' ? r.due : amt(r)) + '</b>') + '<span class="db-go">›</span></button>';
  }
  function L(r) { return (r.L || []).length; }

  /* Après une modification d'une ancienne facture : on relit les mois et l'index. */
  function clear() { cache = {}; idxP = null; npP = null; }
  window.SU_OLD = { index: index, month: month, newPays: newPays, rows: rows, sheet: sheet, rowHTML: rowHTML, KIND: KIND, F: F, clear: clear };

  // ---------- La page « Ancien logiciel » : les mêmes listes et les mêmes colonnes que dans l'ancien ----------
  var st = function (v) { return STAT[v] || v || ''; }, M$ = function (v) { return v == null || v === '' ? '' : F(v); }, D$ = function (r) { return fr(r.date) + (String(r.date || '').length > 10 ? ' ' + String(r.date).slice(11, 16) : ''); };
  var payB = function (r) { return r.payment_status ? '<span class="badge ' + (r.payment_status === 'paid' ? 'ok' : r.payment_status === 'partial' ? 'warn' : 'out') + '">' + A().esc(st(r.payment_status)) + '</span>' : ''; };
  /* Colonnes : [titre, valeur(r), 'n' = nombre à droite, 'h' = déjà en HTML]
     Ventes : « Paiement » (Payée / Non payée) juste après la référence, toujours visible sans glisser (demande du propriétaire, 13/12/2026). */
  var COLS = {
    sales: [['Date', D$], ['Référence', 'Ref'], ['Paiement', payB, 'h'], ['Ajouté par', 'created_by'], ['Client', 'client_name'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.statut); }], ['Total', function (r) { return M$(r.GrandTotal); }, 'n'], ['Payé', function (r) { return M$(r.paid_amount); }, 'n'], ['Dû', function (r) { return M$(r.due); }, 'n']],
    purchases: [['Date', D$], ['Référence', 'Ref'], ['Fournisseur', 'provider_name'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.statut); }], ['Total', function (r) { return M$(r.GrandTotal); }, 'n'], ['Payé', function (r) { return M$(r.paid_amount); }, 'n'], ['Dû', function (r) { return M$(r.due); }, 'n'], ['Paiement', payB, 'h']],
    /* Retours de ventes : la facture et les pièces exactes rendues, le montant écrit en moins (demande du propriétaire, 16/12/2026 : « ça devrait être moins, pas plus », « où on voit les articles retournés et quelle facture ») */
    rs: [['Date', D$], ['Référence', 'Ref'], ['Client', 'client_name'], ['Facture', 'sale_ref'], ['Articles rendus', 'articles'], ['Entrepôt', 'warehouse_name'], ['Statut', function (r) { return st(r.statut); }], ['Total', function (r) { return +r.GrandTotal ? '− ' + F(r.GrandTotal) : M$(r.GrandTotal); }, 'n'], ['Payé', function (r) { return M$(r.paid_amount); }, 'n'], ['Dû', function (r) { return M$(r.due); }, 'n'], ['Paiement', payB, 'h']],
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
    a.sheet('<h2>' + esc(REF[kind][0]) + ' · ' + esc(r.name || r.account_name || r.Ref || r.shipment_ref || r.firstname || '') + '</h2><div class="card list" style="margin-top:10px">' +
      Object.keys(r).filter(function (k) { return typeof r[k] !== 'object'; }).map(function (k) { return '<div class="item"><span class="grow muted">' + esc(DICT[k] || k) + '</span><span style="text-align:right;max-width:60%;overflow-wrap:anywhere">' + esc(MONEY.test(k) ? F(r[k]) : String(r[k])) + '</span></div>'; }).join('') +
      '</div><button class="btn ghost full" id="oOk" style="margin-top:10px">Fermer</button>', function (el, close) { el.querySelector('#oOk').onclick = close; });
  }
  /* Sur téléphone, chaque ligne d'un tableau de pièces (Date + Référence) devient 2 petites lignes sans glisser (demande du propriétaire, 13/12/2026 :
     « est-ce qu'on peut tout voir sans glisser », choix « 2 petites lignes ») : 1) date, numéro, paiement ; 2) client, total, reste dû ;
     puis le reste en petit gris (`.o-m`, caché sur ordinateur). Le rôle de chaque case est dans `data-ro` (CSS de fin de `css/app.css`). */
  var YR = String(new Date().getFullYear());
  var ROLE = { 'Date': 'd', 'Référence': 'r', 'Paiement': 'p', 'Client': 'c', 'Fournisseur': 'c', 'Total': 't', 'Montant': 't', 'Dû': 'du' };
  function table(cols, l, max) {
    var esc = A().esc, has = function (t) { return cols.some(function (c) { return c[0] === t; }); }, card = has('Date') && has('Référence');
    return '<div class="o-tw"><table class="o-tb' + (card ? ' o-cards' : '') + '"><thead><tr>' + cols.map(function (c) { return '<th' + (c[2] === 'n' ? ' class="n"' : '') + '>' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      l.slice(0, max).map(function (r, i) {
        var more = [];
        var tds = cols.map(function (c) {
          var v = typeof c[1] === 'function' ? c[1](r) : r[c[1]]; v = v == null ? '' : v;
          var ro = ROLE[c[0]] || 'x', h = c[2] === 'h' ? v : esc(String(v)), z = !String(v).replace(/[0\s F]/g, '');
          if (card && ro === 'd') h = h.replace('/' + YR, '<span class="o-yr">/' + YR + '</span>'); /* sur téléphone, l'année en cours est cachée (place gagnée) ; les autres années restent écrites */
          if (card && ro === 'x' && String(v).trim()) more.push(c[2] === 'n' ? esc(c[0]) + ' ' + h : h);
          return '<td' + (c[2] === 'n' ? ' class="n"' : '') + (card ? ' data-ro="' + ro + '"' + (z ? ' data-z="1"' : '') : '') + '>' + h + '</td>';
        }).join('');
        return '<tr data-o="' + i + '" tabindex="0">' + tds + (card ? '<td class="o-m">' + more.join(' · ') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  var cur = { kind: 'sales', ym: '', q: '', max: 200 };
  window.SU_VIEWS.ancien = function (arg) {
    var a = A(), esc = a.esc; if (arg && (KIND[arg] || REF[arg])) { if (cur.kind !== arg) { cur.ym = ''; cur.q = ''; cur.max = 200; } cur.kind = arg; }
    var isRef = !!REF[cur.kind], chip = function (k, label) { return '<a class="chip' + (cur.kind === k ? ' on' : '') + '" href="#/ancien/' + k + '" style="display:inline-flex;align-items:center;text-decoration:none">' + label + '</a>'; };
    a.shell('ancien', '<div class="stack"><div class="head"><div><h1>Toutes les listes</h1><div class="muted">Ventes, achats, retours, dépenses, devis et ajustements, dans les mêmes listes et les mêmes colonnes.</div></div></div>' +
      '<div class="o-kh">Les pièces</div><div class="chips">' + ORDER.map(function (k) { return chip(k, KIND[k][0]); }).join('') + '</div>' +
      '<div class="o-kh">Les listes</div><div class="chips">' + Object.keys(REF).map(function (k) { return chip(k, REF[k][0]); }).join('') + '</div>' +
      '<div id="oS" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px"></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' + (isRef ? '' : '<label class="row small muted" style="gap:6px">Mois : <select class="input sm-input" id="oM" style="width:auto;min-width:190px"></select></label>') + '<input class="input grow" id="oQ" type="search" placeholder="Chercher : numéro, nom, téléphone, article" value="' + esc(cur.q) + '" style="min-width:220px"></div>' +
      '<div class="card" id="oL"><div class="empty">Chargement…</div></div></div>');
    var list = [], cols = COLS[cur.kind], opf = null;
    var draw = function () {
      var el = document.getElementById('oL'); if (!el) return; var q = cur.q.trim().toLowerCase();
      /* Filtre « Tout ▾ » : on cherche dans les colonnes qui ressemblent au choix (numéro, nom, téléphone, article). */
      var part = function (r, rx) { return Object.keys(r).filter(function (k) { return rx.test(k); }).map(function (k) { return typeof r[k] === 'object' ? JSON.stringify(r[k]) : r[k]; }).join(' '); };
      var l = !q ? list : list.filter(function (r) { return (opf ? opf.hay({ no: part(r, /^(no|num|numero|ref|facture|invoice|code)/i), nom: part(r, /(nom|name|client|fourn|supplier)/i), tel: part(r, /(tel|phone|mobile|contact)/i), art: part(r, /(art|produit|product|item|lign|line|desig|libel)/i) }, [JSON.stringify(r)]) : JSON.stringify(r)).toLowerCase().indexOf(q) >= 0; }), c = cols || autoCols(list);
      el.innerHTML = l.length ? table(c, l, cur.max) + '<div class="o-ft"><span>' + a.fmt(Math.min(l.length, cur.max)) + ' sur ' + a.fmt(l.length) + ' ligne(s)</span>' + (l.length > cur.max ? '<button class="btn ghost sm" id="oMore">Afficher 200 de plus</button>' : '') + '</div>' : '<div class="empty">' + (list.length ? 'Rien ne correspond à la recherche.' : 'Cette liste est vide.') + '</div>';
      el.querySelectorAll('tr[data-o]').forEach(function (n) { var go = function () { var r = l[+n.dataset.o]; if (isRef) refSheet(cur.kind, r); else sheet(cur.kind, r); }; n.onclick = go; n.onkeydown = function (e) { if (e.key === 'Enter') go(); }; });
      var more = document.getElementById('oMore'); if (more) more.onclick = function () { cur.max += 200; draw(); };
    };
    var kpi = function (t, v, s) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v">' + v + '</div>' + (s ? '<div class="small muted">' + s + '</div>' : '') + '</div>'; };
    if (isRef) {
      refList(cur.kind).then(function (l) { var S = document.getElementById('oS'); if (!S) return; list = l; S.innerHTML = kpi(REF[cur.kind][0], a.fmt(l.length), ''); draw(); });
    } else index().then(function (ix) {
      var S = document.getElementById('oS'), M = document.getElementById('oM'), el = document.getElementById('oL'); if (!S) return;
      var K = ix && ix.kinds && ix.kinds[cur.kind];
      if (!K) { S.innerHTML = ''; el.innerHTML = '<div class="empty">Rien à afficher pour le moment.</div>'; return; }
      var months = Object.keys(K.months || {}).sort().reverse(); if (cur.ym !== 'tout' && (!cur.ym || months.indexOf(cur.ym) < 0)) cur.ym = months[0] || '';
      S.innerHTML = kpi(KIND[cur.kind][0], a.fmt(K.n), 'du ' + fr(K.first) + ' au ' + fr(K.last)) + (cur.kind === 'adjustments' ? '' : kpi('Total', F(K.g), 'toutes les pièces')) + (K.due ? kpi('Reste à payer', F(K.due), 'au jour de la copie') : '') + kpi('Données reprises le', fr(ix.at || ''), a.fmt(K.src) + ' pièces');
      M.innerHTML = months.map(function (m) { var x = K.months[m]; return '<option value="' + m + '"' + (m === cur.ym ? ' selected' : '') + '>' + esc(a.cap(ymLabel(m))) + ' · ' + x.n + '</option>'; }).join('') + '<option value="tout"' + (cur.ym === 'tout' ? ' selected' : '') + '>Tous les mois · ' + K.n + '</option>';
      var loadM = function () {
        el.innerHTML = '<div class="empty">Chargement…</div>';
        (cur.ym === 'tout' ? Promise.all(months.map(function (m) { return month(cur.kind, m); })).then(function (ls) { return [].concat.apply([], ls); }) : month(cur.kind, cur.ym)).then(function (l) { list = l.slice().sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); }); draw(); });
      };
      M.onchange = function () { cur.ym = this.value; cur.max = 200; loadM(); };
      if (cur.ym) loadM(); else el.innerHTML = '<div class="empty">Aucune pièce.</div>';
    });
    opf = window.SU_FIND ? window.SU_FIND.pageFilter('oQ', 'ancien', [['tout', 'Tout'], ['no', 'Numéro', 'Numéro de la facture ou du document'], ['nom', 'Nom', 'Nom du client ou du fournisseur'], ['tel', 'Téléphone', 'Numéro de téléphone'], ['art', 'Article', 'Article ou produit']], function () { cur.max = 200; draw(); }) : null;
    document.getElementById('oQ').oninput = function () { cur.q = this.value; cur.max = 200; draw(); };
  };

  // ---------- L'historique dans les pages normales : l'ancien et le nouveau dans une seule liste, depuis 2024 ----------
  var hist = {};
  function curYm() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()).slice(0, 7); }
  /* el : là où dessiner ; kinds : [['sales','Ventes'], ['rs','Retours de ventes']] ; opt.native(kind, ym) → lignes du nouveau logiciel au même format (avec _open) ; opt.title */
  function history(el, kinds, opt) {
    var a = A(), esc = a.esc; opt = opt || {}; if (!el) return;
    var id = kinds.map(function (k) { return k[0]; }).join('+'), S = hist[id] = hist[id] || { kind: kinds[0][0], ym: '', q: '', max: 200 };
    if (!kinds.some(function (k) { return k[0] === S.kind; })) S.kind = kinds[0][0];
    /* Responsable agro : il ne lit pas les archives ; la liste se fait avec les mois de l'année (ses ventes viennent du logiciel). */
    var agroIx = function () { var o = { kinds: {} }, d = new Date(), ms = {}; for (var i = 0; i < 12; i++) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); ms[x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2)] = {}; } var f0 = Object.keys(ms).sort()[0] + '-01'; kinds.forEach(function (k) { o.kinds[k[0]] = { months: ms, first: f0 }; }); return o; };
    (opt.agro ? Promise.resolve(agroIx()) : index()).then(function (ix) {
      if (!el.isConnected) return;
      if (!ix || !ix.kinds) { el.innerHTML = ''; return; } /* pas d'accès aux chiffres, ou pas de copie : la page reste comme avant */
      var list = [];
      var frame = function () {
        var K = ix.kinds[S.kind] || { months: {} }, months = Object.keys(K.months || {}), now = curYm(); if (months.indexOf(now) < 0) months.push(now); months.sort().reverse();
        if (!S.ym || (S.ym !== 'tout' && months.indexOf(S.ym) < 0)) S.ym = months[0];
        el.innerHTML = '<div class="card o-h"><div class="card-h o-hh"><span>' + esc(opt.title || 'Historique') + ' <span class="muted small">depuis ' + esc(fr(K.first || '').slice(3)) + '</span></span></div>' +
          '<div class="o-hb">' + (kinds.length > 1 ? '<div class="chips">' + kinds.map(function (k) { return '<button class="chip' + (S.kind === k[0] ? ' on' : '') + '" data-k="' + k[0] + '">' + esc(k[1]) + '</button>'; }).join('') + '</div>' : '') +
          '<div class="row" style="gap:8px;flex-wrap:wrap"><label class="row small muted" style="gap:6px">Mois : <select class="input sm-input" data-m style="width:auto;min-width:190px">' + months.map(function (m) { var x = (K.months || {})[m]; return '<option value="' + m + '"' + (m === S.ym ? ' selected' : '') + '>' + esc(a.cap(ymLabel(m))) + (x && x.n != null ? ' · ' + x.n : '') + '</option>'; }).join('') + '<option value="tout"' + (S.ym === 'tout' ? ' selected' : '') + '>Tous les mois' + (K.n != null ? ' · ' + K.n : '') + '</option></select></label>' +
          '<input class="input grow" data-q type="search" placeholder="' + (opt.only ? 'Chercher : client, facture, chauffeur, véhicule' : 'Chercher : numéro, nom, téléphone, article') + '" value="' + esc(S.q) + '" style="min-width:200px"></div></div><div data-l><div class="empty">Chargement…</div></div></div>';
        el.querySelectorAll('[data-k]').forEach(function (b) { b.onclick = function () { S.kind = b.dataset.k; S.ym = ''; S.max = 200; frame(); }; });
        el.querySelector('[data-m]').onchange = function () { S.ym = this.value; S.max = 200; load(months); };
        el.querySelector('[data-q]').oninput = function () { S.q = this.value; S.max = 200; draw(); };
        load(months);
      };
      var draw = function () {
        var box = el.querySelector('[data-l]'); if (!box) return; var q = S.q.trim().toLowerCase(), cols = COLS[S.kind];
        /* Ventes : on ne cherche que dans le client (nom, téléphone), la facture (numéro), le chauffeur et le véhicule. */
        var hay = function (r) { if (!opt.only) return JSON.stringify(r); return Object.keys(r).filter(function (k) { return opt.only.test(k); }).map(function (k) { return typeof r[k] === 'object' ? JSON.stringify(r[k]) : String(r[k] == null ? '' : r[k]); }).join(' '); };
        var l = !q ? list : list.filter(function (r) { return hay(r).toLowerCase().indexOf(q) >= 0; }), tot = l.reduce(function (t, r) { return t + amt(r); }, 0);
        box.innerHTML = l.length ? table(cols, l, S.max) + '<div class="o-ft"><span>' + a.fmt(Math.min(l.length, S.max)) + ' sur ' + a.fmt(l.length) + ' ligne(s)' + (S.kind === 'adjustments' ? '' : ' · total ' + (/^r[sp]$/.test(S.kind) && tot > 0 ? '− ' : '') + F(tot)) + '</span>' + (l.length > S.max ? '<button class="btn ghost sm" data-more>Afficher 200 de plus</button>' : '') + '</div>' : '<div class="empty">' + (list.length ? 'Rien ne correspond à la recherche.' : 'Rien pour ce mois.') + '</div>';
        box.querySelectorAll('tr[data-o]').forEach(function (n) { var go = function () { var r = l[+n.dataset.o]; if (r._open) r._open(); else sheet(S.kind, r); }; n.onclick = go; n.onkeydown = function (e) { if (e.key === 'Enter') go(); }; });
        var more = box.querySelector('[data-more]'); if (more) more.onclick = function () { S.max += 200; draw(); };
      };
      var LM = null; HR = function () { if (el.isConnected && LM) load(LM, true); };
      var load = function (months, quiet) {
        LM = months; var kind = S.kind, ym = S.ym, box = el.querySelector('[data-l]'); if (box && !quiet) box.innerHTML = '<div class="empty">Chargement…</div>';
        var oldP = opt.agro ? Promise.resolve([]) : ym === 'tout' ? Promise.all(months.map(function (m) { return month(kind, m); })).then(function (ls) { return [].concat.apply([], ls); }) : month(kind, ym);
        var newP = opt.native && (ym !== 'tout' || opt.agro) ? Promise.resolve(opt.native(kind, ym)).catch(function () { return []; }) : Promise.resolve([]);
        Promise.all([oldP, newP]).then(function (r) { if (S.kind !== kind || S.ym !== ym) return; list = (r[1] || []).concat(r[0]).sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); }); draw(); });
      };
      frame();
    });
  }
  window.SU_OLD.history = history;

  /* Les ventes du nouveau logiciel, au même format que celles de l'ancien, pour la même liste. */
  var PAYN = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', cheque: 'Chèque', virement: 'Virement', credit: 'À crédit', livraison: 'À la livraison' };
  /* Ventes à crédit : ce qui est payé se lit toujours dans les paiements (et les avoirs), comme la fiche de la facture, la page Clients et les rappels
     (demande du propriétaire, 09/12/2026 : des clients avaient payé, et la liste montrait encore 0 F payé). Lus par paquets de 30. */
  function creditPaid(l) {
    var a = A(), ids = l.filter(function (r) { return r._credit; }).map(function (r) { return r._id; }), parts = [];
    for (var i = 0; i < ids.length; i += 30) parts.push(ids.slice(i, i + 30));
    if (!parts.length) return l;
    var get = function (c, f) { return Promise.all(parts.map(function (p) { return a.db.collection(c).where('saleId', 'in', p).get().then(function (q) { var o = []; q.forEach(function (d) { o.push(d.data()); }); return o; }); })).then(function (x) { var m = {}; [].concat.apply([], x).forEach(function (y) { var v = f(y); if (v) m[y.saleId] = (m[y.saleId] || 0) + v; }); return m; }); };
    return Promise.all([get('payments', function (y) { return +y.amount || 0; }), get('returns', function (y) { return y.refundMode === 'avoir' ? +y.amount || 0 : 0; }).catch(function () { return {}; })]).then(function (r) {
      l.forEach(function (x) { if (!x._credit) return; var p = Math.min(+x.GrandTotal || 0, (r[0][x._id] || 0) + (r[1][x._id] || 0)); x.paid_amount = p; x.due = Math.max(0, (+x.GrandTotal || 0) - p); x.payment_status = x.due <= 0 ? 'paid' : p > 0 ? 'partial' : 'unpaid'; });
      return l;
    }).catch(function () { l.forEach(function (x) { if (x._credit) { x.paid_amount = null; x.payment_status = ''; } }); return l; });
  }
  /* « À crédit » dit toujours où en est la facture (Mandiaye, 01/01/2027 : « le client a déjà payé mais il garde toujours le montant dû », v1067) : « Payée », « Reste 35 000 F » ou « À payer »,
     avec le même calcul que Toutes les ventes. txt(s) pour le texte ; html(s, classe) dans une liste, puis mark(boîte) une fois la liste dessinée ; load(liste) pour savoir avant de dessiner. */
  var CR = {};
  window.addEventListener('su-facture', function () { CR = {}; });
  window.SU_CRED = {
    txt: function (s) { var c = CR[s.id]; return !c ? 'À crédit' : c.due <= 0 ? 'Payée' : c.paid > 0 ? 'Reste ' + A().fmt(c.due) + ' F' : 'À payer'; },
    html: function (s, cls) { var c = CR[s.id]; return '<span data-cr="' + A().esc(s.id) + '" data-crt="' + Math.round(+s.total || 0) + '"' + (cls ? ' class="' + cls + (c && c.due <= 0 ? '' : ' warn') + '"' : '') + '>' + window.SU_CRED.txt(s) + '</span>'; },
    load: function (l) {
      var a = A(), now = Date.now(), z = (l || []).filter(function (s) { return s && s.id && s.pay === 'credit' && s.status !== 'annulee' && !(CR[s.id] && now - CR[s.id].at < 60e3); }).map(function (s) { return { _credit: true, _id: s.id, GrandTotal: +s.total || 0 }; });
      if (!z.length) return Promise.resolve(false);
      return Promise.resolve((a.agroOnly && a.agroOnly() ? creditPaidAgro : creditPaid)(z)).then(function () { z.forEach(function (x) { if (x.payment_status) CR[x._id] = { due: x.due, paid: x.paid_amount, at: Date.now() }; }); return true; });
    },
    mark: function (box) {
      var L = [].slice.call((box || document).querySelectorAll('[data-cr]')); if (!L.length) return;
      window.SU_CRED.load(L.map(function (n) { return { id: n.dataset.cr, pay: 'credit', total: +n.dataset.crt }; })).then(function () {
        L.forEach(function (n) { var c = CR[n.dataset.cr]; if (!c) return; n.textContent = window.SU_CRED.txt({ id: n.dataset.cr }); if (n.classList.contains('badge')) n.classList.toggle('warn', c.due > 0); });
      });
    }
  };
  /* Les retours faits dans le logiciel (collection returns), dans l'onglet « Retours de ventes », avec la facture et les pièces exactes ; la ligne ouvre le bon d'avoir. */
  var RSTAT = { attente: 'À confirmer', ok: 'Remboursé', annule: 'Annulé' };
  /* Un retour confirmé « Avoir » n'est pas de l'argent rendu (v995 ; avant, la liste disait « Remboursé » alors que la fiche du client disait « on lui doit … ») : on regarde ce qui reste
     sur sa facture (payé + avoirs − total, le même calcul que la fiche du client) : « Avoir : on lui doit X F », « Argent rendu », ou « Avoir utilisé » (déduit de sa dette ou dépensé). */
  function retAvoirs(l) {
    var a = A(), av = l.filter(function (r) { return r._av; }), ids = av.map(function (r) { return r._av; }).filter(function (x, i, z) { return z.indexOf(x) === i; }), parts = []; if (!ids.length) return Promise.resolve(l);
    for (var i = 0; i < ids.length; i += 30) parts.push(ids.slice(i, i + 30));
    var get = function (c) { return Promise.all(parts.map(function (p) { return a.db.collection(c).where('saleId', 'in', p).get(); })).then(function (x) { var o = []; x.forEach(function (q) { q.forEach(function (d) { o.push(d.data()); }); }); return o; }); };
    return Promise.all([get('payments'), get('returns'), Promise.all(ids.map(function (id) { return a.db.collection('sales').doc(id).get().then(function (d) { return d.exists ? d.data() : null; }); }))]).then(function (r) {
      var O = {}, R = {}; ids.forEach(function (id, i) { var s = r[2][i]; if (!s || s.status === 'annulee') return; O[id] = s.pay === 'credit' ? -(+s.total || 0) : 0; });
      r[0].forEach(function (p) { if (p.saleId in O) O[p.saleId] += +p.amount || 0; if (p.rend) R[p.saleId] = (R[p.saleId] || 0) - (+p.amount || 0); }); r[1].forEach(function (x) { if (x.saleId in O && x.refundMode === 'avoir' && x.st !== 'attente' && x.st !== 'annule') O[x.saleId] += +x.amount || 0; });
      av.forEach(function (x) { var over = Math.max(0, Math.min(Math.round(O[x._av] || 0), x.GrandTotal)), rd = R[x._av] || 0; if (O[x._av] > 0) O[x._av] -= over; x.due = over; x.paid_amount = x.GrandTotal - over; x.payment_status = over ? (over < x.GrandTotal ? 'partial' : 'unpaid') : 'paid'; x.statut = over ? 'Avoir : on lui doit ' + a.fmt(over) + ' F' : rd > 0 ? 'Argent rendu' : 'Avoir utilisé'; });
      return l;
    }).catch(function () { av.forEach(function (x) { x.statut = 'Avoir'; }); return l; });
  }
  function nativeRets(ym) {
    var a = A(), y = +ym.slice(0, 4), m = +ym.slice(5, 7), d0 = new Date(Date.UTC(y, m - 1, 1)), d1 = new Date(Date.UTC(y, m, 1));
    return a.db.collection('returns').where('at', '>=', d0).where('at', '<', d1).get().then(function (q) {
      var l = []; q.forEach(function (d) {
        var x = d.data(), t = a.toDate(x.at), off = x.st === 'annule', ok = !off && x.st !== 'attente', CL = window.SU_CLIENTS || {};
        var day = t ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(t) + ' ' + new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(t) : '';
        l.push({ date: day, Ref: x.no || ('Retour ' + (x.saleNo || '')), client_name: x.clientName || '', sale_ref: x.saleNo || '', articles: CL.retWhat ? CL.retWhat(x) : '', warehouse_name: x.site || '', created_by: x.byName || '',
          statut: RSTAT[x.st] || 'Remboursé', GrandTotal: off ? 0 : +x.amount || 0, paid_amount: ok ? +x.amount || 0 : 0, due: x.st === 'attente' ? +x.amount || 0 : 0, payment_status: off ? '' : ok ? 'paid' : 'unpaid',
          _av: ok && x.refundMode === 'avoir' && x.saleId && !/^saau-/.test(x.saleId) ? x.saleId : '', _sid: x.clientName ? '' : x.saleId || '', _open: function () { if (CL.returnView) CL.returnView(Object.assign({ _id: d.id }, x)); } });
      });
      /* Retour noté avant le 16/12/2026 sans le nom du client : on le prend sur sa facture. */
      var miss = l.filter(function (r) { return r._sid; });
      return Promise.all(miss.map(function (r) { return a.db.collection('sales').doc(r._sid).get().then(function (sd) { var c = sd.exists && sd.data().client; if (c && c.name) r.client_name = c.name; }).catch(function () {}); })).then(function () { return retAvoirs(l); });
    }).catch(function () { return []; });
  }
  function nativeSales(kind, ym) {
    if (kind === 'rs') return ym === 'tout' ? [] : nativeRets(ym);
    if (kind !== 'sales') return [];
    var a = A(), ag = !!(a.agroOnly && a.agroOnly());
    /* Responsable agro : seulement les ventes de Saloum Agro (la base ne lui permet que celles-là), triées par mois ici. */
    var sq = ag ? a.db.collection('sales').where('act', '==', 'agro') : a.db.collection('sales').where('day', '>=', ym + '-01').where('day', '<=', ym + '-31');
    return fget(sq).then(function (q) {
      var l = []; q.forEach(function (d) {
        var s = d.data(); if (s.legacy) return; if (ag && ym !== 'tout' && String(s.day || '').slice(0, 7) !== ym) return; var t = a.toDate(s.at), paid = s.pay === 'credit' ? 0 : (+s.total || 0), off = s.status === 'annulee'; /* à crédit : payé = ses vrais paiements et avoirs, ajoutés plus bas (jamais sales.paid) */
        l.push({ date: s.day + (t ? ' ' + ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) : ''), Ref: s.no, created_by: s.byName || '', client_name: (s.client && s.client.name) || 'Client au comptoir', warehouse_name: s.site || '', client_tele: (s.client && s.client.phone) || '', vehicule: [s.plate, s.veh && (s.veh.plate || s.veh.model), s.vehicle && (s.vehicle.plate || s.vehicle.model)].filter(Boolean).join(' '), chauffeur: [s.driver, s.veh && s.veh.driver, s.vehicle && s.vehicle.driver].filter(function (x) { return typeof x === 'string' && x; }).join(' '),
          _id: d.id, _credit: s.pay === 'credit' && !off, statut: off ? (/^Réunie dans/.test(s.cancelReason || '') ? 'joined' : 'canceled') : 'completed', GrandTotal: off ? 0 : s.total, paid_amount: off ? 0 : paid, due: off ? 0 : Math.max(0, (+s.total || 0) - paid), payment_status: off ? '' : (paid >= (+s.total || 0) ? 'paid' : paid > 0 ? 'partial' : 'unpaid'),
          _open: function () {
            /* La même fiche que partout : PDF, Imprimer, WhatsApp, et « Modifier la facture » pour le gérant. */
            if (window.SU_FIND && window.SU_FIND.saleSheet) { s.id = d.id; return window.SU_FIND.saleSheet(s); } /* la même facture à chaque ouverture (pas une copie) : une modification y reste (v830) */
            a.sheet('<h2>Vente ' + a.esc(s.no || '') + '</h2><div class="muted small">' + a.esc(fr(s.day)) + ' · ' + a.esc((s.client && s.client.name) || 'Client au comptoir') + ' · ' + a.esc(PAYN[s.pay] || s.pay || '') + (s.byName ? ' · par ' + a.esc(s.byName) : '') + (off ? ' · annulée : ' + a.esc(s.cancelReason || '') : '') + '</div>' +
              '<div class="card list" style="margin-top:10px">' + (s.items || []).map(function (i) { return '<div class="item"><span class="grow">' + a.esc(i.name || '') + '<div class="small muted">' + a.qty(i.qty) + ' × ' + F(i.price) + '</div></span><b>' + F(i.qty * i.price) + '</b></div>'; }).join('') + '<div class="item"><b class="grow">Total</b><b style="font-size:18px">' + F(s.total) + '</b></div></div>' +
              (s.clientKey ? '<a class="btn full" id="nC" href="#/clients/' + encodeURIComponent(s.clientKey) + '" style="margin-top:10px">Voir la fiche du client</a>' : '') + '<button class="btn ghost full" id="nOk" style="margin-top:8px">Fermer</button>',
              function (el, close) { el.querySelector('#nOk').onclick = close; var c = el.querySelector('#nC'); if (c) c.onclick = close; });
          } });
      }); return ag ? creditPaidAgro(l) : creditPaid(l);
    });
  }
  /* Même calcul pour le responsable agro, avec les paiements de l'agro (seule lecture permise). */
  function creditPaidAgro(l) {
    if (!l.some(function (r) { return r._credit; })) return l;
    return A().db.collection('payments').where('act', '==', 'agro').get().then(function (q) {
      var m = {}; q.forEach(function (d) { var y = d.data(); if (y.saleId) m[y.saleId] = (m[y.saleId] || 0) + (+y.amount || 0); });
      l.forEach(function (x) { if (!x._credit) return; var p = Math.min(+x.GrandTotal || 0, m[x._id] || 0); x.paid_amount = p; x.due = Math.max(0, (+x.GrandTotal || 0) - p); x.payment_status = x.due <= 0 ? 'paid' : p > 0 ? 'partial' : 'unpaid'; });
      return l;
    }).catch(function () { l.forEach(function (x) { if (x._credit) { x.paid_amount = null; x.payment_status = ''; } }); return l; });
  }
  /* Page « Toutes les ventes » : chaque facture depuis 2024, avec les retours. */
  window.SU_VIEWS.ventes = function () {
    var a = A();
    a.shell('ventes', '<div class="stack"><div class="head"><div><h1>Toutes les ventes</h1><div class="muted">Chaque facture depuis avril 2024, mois par mois. Touchez une ligne pour voir ses articles et ses paiements.</div></div>' + (a.can(['vendeur', 'agro', 'comptable']) ? '<a class="btn" href="#/caisse">' + 'Nouvelle vente</a>' : '') + '</div><div id="oldH"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var ag = !!(a.agroOnly && a.agroOnly());
    history(document.getElementById('oldH'), ag ? [['sales', 'Ventes']] : [['sales', 'Ventes'], ['rs', 'Retours de ventes']], { agro: ag, title: 'Ventes', native: nativeSales, only: /^(ref|no|num|code|factur|invoice|client|custom|tel|phone|mobile|chauff|driver|vehic|veh|plate|matric|immat|voiture|sale_ref|artic)/i });
  };
  /* Page « Ajustements de stock » : toutes les corrections de stock depuis 2024. */
  window.SU_VIEWS.ajustements = function () {
    var a = A(), esc = a.esc, can = a.S.owner || a.can(['magasinier']);
    a.shell('ajustements', '<div class="stack"><div class="head"><div><h1>Ajustements de stock</h1><div class="muted">Les corrections de stock depuis avril 2024 : ce qui a été ajouté ou retiré à la main, et pourquoi.</div></div>' + (can ? '<button class="btn" id="ajNew">Nouvel ajustement</button>' : '') + '</div><div id="ajNow"></div><div id="oldH"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var nb = document.getElementById('ajNew'); if (nb) nb.onclick = function () { adjSheet(drawNow); };
    /* Les ajustements faits ici, dans le logiciel (plusieurs produits d'un coup), rangés par ajustement.
       Annulation (demande du propriétaire, 17/12/2026 : « Mandiaye doit pouvoir annuler les ajustements une fois faits ») : voir adjCancel(). */
    var drawNow = function () {
      a.db.collection('stockMoves').where('doc', '>=', 'ajust:').where('doc', '<', 'ajust;').orderBy('doc', 'desc').limit(500).get().then(function (q) {
        var box = document.getElementById('ajNow'); if (!box) return; var G = {}, l = [];
        var ms = function (x) { var t = a.toDate(x.at); return t ? t.getTime() : 0; }, dt = function (t) { return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(t)); };
        q.forEach(function (d) { var m = d.data(), k = String(m.doc || '').replace(/:annul$/, ''), g = G[k] || (G[k] = { id: k, mv: [], x: [], t: 0 }); if (/:annul$/.test(m.doc || '')) g.x.push(m); else { g.mv.push(m); g.t = Math.max(g.t, ms(m)); } });
        Object.keys(G).forEach(function (k) { var g = G[k]; if (!g.mv.length) return; g.left = g.mv.filter(function (m) { return !g.x.some(function (y) { return y.productId === m.productId; }); }); l.push(g); }); l.sort(function (x, y) { return y.t - x.t; });
        if (!l.length) { box.innerHTML = ''; return; }
        var boss = !!a.S.manager;
        box.innerHTML = '<div class="card"><div class="card-h">Faits dans le logiciel <span class="muted small">' + l.length + '</span></div><div class="list">' + l.slice(0, 120).map(function (g, i) {
          var m0 = g.mv[0], why = String(m0.reason || '').replace(/^Ajustement · /, ''), x0 = g.x[0], off = !!x0 && !g.left.length, half = !!x0 && !off;
          return '<div class="item"' + (off ? ' style="opacity:.75"' : '') + '><span class="grow"><b>' + esc(why || 'Ajustement') + '</b>' + (off ? ' <span class="badge" style="background:#fdf1f0;color:#a32a22">Annulé</span>' : half ? ' <span class="badge" style="background:#fdf1f0;color:#a32a22">Annulation pas finie</span>' : '') +
            '<div class="small muted">' + esc(dt(g.t)) + ' · ' + esc(m0.site || '') + (m0.byName ? ' · par ' + esc(m0.byName) : '') + '</div>' +
            g.mv.map(function (m) { return '<div class="small"' + (off ? ' style="text-decoration:line-through"' : '') + '>' + esc(m.name || '') + ' : <b style="color:var(--' + (m.delta < 0 ? 'rouge' : 'vert') + ')">' + (m.delta > 0 ? '+ ' : '− ') + a.qty(Math.abs(m.delta)) + '</b></div>'; }).join('') +
            (off ? '<div class="small" style="color:var(--rouge)">Annulé le ' + esc(dt(ms(x0))) + (x0.byName ? ' par ' + esc(x0.byName) : '') + ' : ' + esc(String(x0.reason || '').replace(/^Annulation de l'ajustement · /, '')) + '. Le stock est revenu comme avant.</div>' : '') +
            '</span>' + (boss && !off ? '<button type="button" class="icon-btn btn-retirer" data-ajx="' + i + '">' + (half ? 'Finir l\'annulation' : 'Annuler') + '</button>' : '') + '</div>';
        }).join('') + '</div></div>';
        box.querySelectorAll('[data-ajx]').forEach(function (b) { b.onclick = function () { adjCancel(l[+b.dataset.ajx], drawNow); }; });
      }).catch(function () {});
    };
    drawNow();
    history(document.getElementById('oldH'), [['adjustments', 'Ajustements']], { title: 'Ajustements de stock' });
  };
  /* Nouvel ajustement (demande de Mandiaye, 07/12/2026) : ajouter ou retirer plusieurs produits d'un coup, dans une boutique, avec une raison.
     Chaque ligne est un vrai mouvement de stock (SU_STOCK.applyMove), noté dans l'historique du produit et au journal. */
  function adjSheet(done) {
    var a = A(), esc = a.esc, S = window.SU_STOCK; if (!S) return a.toast('Le stock n\'est pas encore chargé');
    var sites = S.SITES && S.SITES.length ? S.SITES : ['Principal'], prods = [], lines = [], WHY = ['Inventaire (comptage)', 'Casse ou perte', 'Erreur de saisie', 'Retour client', 'Usage atelier', 'Autre'];
    a.sheet('<h2>Nouvel ajustement</h2><div class="small muted">Ajoutez ou retirez plusieurs produits d\'un coup. Chaque ligne va dans l\'historique du produit.</div>' +
      (sites.length > 1 ? '<label class="field"><span>Boutique</span><select class="input" id="jS">' + sites.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') +
      '<label class="search">' + a.I.search + '<input id="jQ" type="search" placeholder="Chercher un produit : nom ou référence" aria-label="Chercher un produit"></label><div class="list" id="jR"></div>' +
      '<div class="card list" id="jL"></div>' +
      '<label class="field"><span>Raison *</span><select class="input" id="jW">' + WHY.map(function (x) { return '<option>' + x + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Précision (facultatif)</span><input class="input" id="jN" maxlength="120" placeholder="ex. comptage du soir"></label>' +
      '<div id="jE" class="small" style="color:var(--rouge)" hidden></div><button class="btn full" id="jGo">Enregistrer l\'ajustement</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, site = function () { return $('jS') ? $('jS').value : sites[0]; };
      var have = function (p) { return S.qtyAt ? (+S.qtyAt(p, site()) || 0) : (+((p.stock || {})[site()]) || 0); };
      var draw = function () {
        $('jL').innerHTML = lines.length ? '<div class="card-h">Produits <span class="muted small">' + lines.length + '</span></div>' + lines.map(function (x, i) {
          return '<div class="item" style="flex-wrap:wrap;gap:6px"><span class="grow" style="min-width:150px"><b>' + esc(x.p.name || '') + '</b><div class="small muted">' + (x.p.ref ? esc(x.p.ref) + ' · ' : '') + 'en stock : ' + a.qty(have(x.p)) + '</div></span>' +
            '<div class="seg" data-s="' + i + '"><button type="button" data-v="plus"' + (x.sens === 'plus' ? ' class="on"' : '') + '>+ Ajouter</button><button type="button" data-v="moins"' + (x.sens === 'moins' ? ' class="on"' : '') + '>− Retirer</button></div>' +
            '<input class="input" data-q="' + i + '" type="number" inputmode="decimal" min="0" step="any" placeholder="Quantité" value="' + (x.q || '') + '" style="width:110px"><button type="button" class="icon-btn btn-retirer" data-x="' + i + '" aria-label="Enlever ce produit de la liste">Enlever</button></div>';
        }).join('') : '<div class="empty small">Cherchez un produit et touchez-le pour l\'ajouter.</div>';
        el.querySelectorAll('[data-s]').forEach(function (g) { g.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; lines[+g.dataset.s].sens = b.dataset.v; draw(); }; });
        el.querySelectorAll('[data-q]').forEach(function (n) { n.oninput = function () { lines[+n.dataset.q].q = n.value; }; });
        el.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { lines.splice(+b.dataset.x, 1); draw(); }; });
      };
      var find = function () {
        var q = String($('jQ').value || '').trim().toLowerCase(); if (q.length < 2) { $('jR').innerHTML = ''; return; }
        var l = window.SU_CHERCHE(prods.filter(function (p) { return !lines.some(function (x) { return x.p.id === p.id; }); }), q), pt = window.SU_CHERCHE.part($('jR'), q, l, 20, find);
        $('jR').innerHTML = l.length ? pt.l.map(function (p) { return window.SU_STOCK.pickRow(p, 'data-p="' + esc(p.id) + '"', { noPrice: true, extra: '<span>En stock : <b>' + a.qty(have(p)) + '</b></span>' }); }).join('') + pt.h : '<div class="empty small">Aucun produit trouvé.</div>';
        el.querySelectorAll('#jR [data-p]').forEach(function (b) { b.onclick = function () { var p = prods.filter(function (x) { return x.id === b.dataset.p; })[0]; if (!p) return; lines.push({ p: p, sens: 'plus', q: '' }); $('jQ').value = ''; $('jR').innerHTML = ''; draw(); var n = el.querySelector('[data-q="' + (lines.length - 1) + '"]'); if (n) n.focus(); }; });
      };
      var t0; $('jQ').oninput = function () { clearTimeout(t0); t0 = setTimeout(find, 170); };
      if ($('jS')) $('jS').onchange = function () { draw(); find(); };
      if (S.addBtn) S.addBtn($('jQ'));
      S.watchProducts(function (l) { prods = l || []; find(); }); draw();
      $('jGo').onclick = function () {
        var err = $('jE'), fail = function (m) { err.textContent = m; err.hidden = false; };
        if (!lines.length) return fail('Ajoutez au moins un produit.');
        for (var i = 0; i < lines.length; i++) { var n = parseFloat(String(lines[i].q).replace(',', '.')); if (!(n > 0)) return fail('Écrivez la quantité de « ' + lines[i].p.name + ' ».'); if (lines[i].sens === 'moins' && n > have(lines[i].p)) return fail('« ' + lines[i].p.name + ' » : on ne peut pas retirer plus que le stock (' + a.qty(have(lines[i].p)) + ').'); lines[i].n = n; }
        var why = $('jW').value + ($('jN').value.trim() ? ' · ' + $('jN').value.trim() : ''), id = 'ajust:' + new Date().toISOString().slice(0, 10) + ':' + Date.now().toString(36), btn = this, ok = 0, sv = site();
        btn.disabled = true; err.hidden = true;
        lines.reduce(function (pr, x) { return pr.then(function () { return S.applyMove(x.p.id, sv, x.sens === 'plus' ? 'entree' : 'sortie', x.n, 'Ajustement · ' + why, id).then(function () { ok++; }); }); }, Promise.resolve())
          .then(function () { a.log('stock', a.myName() + ' : ajustement de ' + ok + ' produit' + (ok > 1 ? 's' : '') + ' (' + sv + ', ' + why + ')'); close(); a.toast('Ajustement enregistré : ' + ok + ' produit' + (ok > 1 ? 's' : '')); if (done) done(); })
          .catch(function (e) { btn.disabled = false; lines.splice(0, ok); draw(); fail((ok ? ok + ' produit(s) déjà enregistré(s). ' : '') + 'Arrêté sur « ' + (lines[0] ? lines[0].p.name : '') + ' » : ' + (e && e.message === 'NEG' ? 'le stock ne peut pas devenir négatif.' : 'refusé (' + (e.code || e.message || 'erreur') + ').') + ' Corrigez puis enregistrez le reste.'); });
      };
    });
  }
  /* Annuler un ajustement déjà fait (demande du propriétaire, 17/12/2026, pour Mandiaye) : seulement le gérant et le compte de l'entreprise (S.manager).
     Rien n'est effacé ni modifié : chaque produit reçoit le mouvement inverse (« Annulation de l'ajustement · motif »), avec doc = <ajustement>:annul,
     ce qui marque l'ajustement « Annulé ». Motif obligatoire. Si une partie de ce qui avait été ajouté est déjà vendue, on ne peut pas annuler (le stock deviendrait négatif). */
  function adjCancel(g, done) {
    var a = A(), esc = a.esc, S = window.SU_STOCK; if (!S || !g) return; if (!a.S.manager) return a.toast('Seul le gérant peut annuler un ajustement');
    a.sheet('<h2>Annuler cet ajustement</h2><div class="small muted">Chaque produit revient comme avant l\'ajustement. Rien n\'est effacé : l\'annulation est notée dans l\'historique de chaque produit.</div>' +
      '<div class="card list">' + (g.left && g.left.length ? g.left : g.mv).map(function (m) { return '<div class="item"><span class="grow"><b>' + esc(m.name || '') + '</b><div class="small muted">' + esc(m.site || '') + ' · l\'ajustement avait fait ' + (m.delta > 0 ? '+ ' : '− ') + a.qty(Math.abs(m.delta)) + '</div></span><b style="color:var(--' + (m.delta > 0 ? 'rouge' : 'vert') + ')">' + (m.delta > 0 ? '− ' : '+ ') + a.qty(Math.abs(m.delta)) + '</b></div>'; }).join('') + '</div>' +
      '<label class="field"><span>Motif (obligatoire)</span><input class="input" id="axW" maxlength="120" placeholder="ex. erreur de quantité"></label>' +
      '<div id="axE" class="small" style="color:var(--rouge)" hidden></div><button class="btn full" id="axGo" style="background:var(--rouge);border-color:var(--rouge)">Annuler l\'ajustement</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, fail = function (t) { $('axE').textContent = t; $('axE').hidden = false; };
      $('axGo').onclick = function () {
        var why = $('axW').value.trim(), btn = this, ok = 0, mv = (g.left && g.left.length ? g.left : g.mv).slice(); if (why.replace(/[^A-Za-zÀ-ÿ]/g, '').length < 3) return fail('Écrivez le motif de l\'annulation.');
        btn.disabled = true; $('axE').hidden = true;
        /* Avant d'écrire : vérifier que rien ne deviendra négatif (ce qui avait été ajouté a pu être vendu depuis). */
        Promise.all(mv.map(function (m) { return a.db.collection('products').doc(m.productId).get().then(function (d) { return d.exists ? (+((d.data().stock || {})[m.site]) || 0) : null; }); })).then(function (st) {
          for (var i = 0; i < mv.length; i++) { if (st[i] === null) return fail('« ' + mv[i].name + ' » n\'existe plus : annulation impossible.'), btn.disabled = false; if (mv[i].delta > 0 && st[i] < mv[i].delta) return fail('« ' + mv[i].name + ' » : il n\'en reste que ' + a.qty(st[i]) + ' à ' + mv[i].site + ' (l\'ajustement en avait ajouté ' + a.qty(mv[i].delta) + '). Une partie est déjà vendue : corrigez plutôt avec un nouvel ajustement.'), btn.disabled = false; }
          return mv.reduce(function (pr, m) { return pr.then(function () { return S.applyMove(m.productId, m.site, m.delta > 0 ? 'sortie' : 'entree', Math.abs(m.delta), 'Annulation de l\'ajustement · ' + why, g.id + ':annul').then(function () { ok++; }); }); }, Promise.resolve()).then(function () {
            a.log('stock', a.myName() + ' : ajustement annulé (' + ok + ' produit' + (ok > 1 ? 's' : '') + ', ' + (g.mv[0].site || '') + ', motif : ' + why + ')'); close(); a.toast('Ajustement annulé : le stock est revenu comme avant'); if (done) done();
          });
        }).catch(function (e) { btn.disabled = false; fail((ok ? ok + ' produit(s) déjà remis. ' : '') + 'Arrêté : ' + (e && e.message === 'NEG' ? 'le stock ne peut pas devenir négatif.' : 'refusé (' + (e.code || e.message || 'erreur') + ').') + (ok ? ' Touchez « Finir l\'annulation » pour remettre le reste.' : '')); if (done) done(); });
      };
    });
  }
  /* Dans la page Achats : les retours faits aux fournisseurs depuis 2024. */
  function attach(view, kinds, title, when) {
    var orig = window.SU_VIEWS[view]; if (!orig || orig.__old) return;
    var w = function (arg) {
      var r = orig.apply(this, arguments);
      if (when(arg)) { var st = document.querySelector('#main .stack'); if (st && !st.querySelector('#oldH')) { var d = document.createElement('div'); d.id = 'oldH'; st.appendChild(d); history(d, kinds, { title: title }); } }
      return r;
    };
    w.__old = 1; window.SU_VIEWS[view] = w;
  }
  /* Les achats, les dépenses et les devis de l'ancien logiciel sont déjà dans leurs pages (repris comme de vraies fiches) : on n'y ajoute que les retours d'achats, pièce par pièce. */
  attach('achats', [['rp', 'Retours d\'achats']], 'Retours d\'achats', function (arg) { return !arg; });
})();
