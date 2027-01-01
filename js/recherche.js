/* Gestion SU — module recherche : la case du haut trouve tout dans le logiciel.
   Clients, véhicules, chauffeurs, pièces, factures (nouvelles et de l'ancien logiciel), devis, réparations, personnel, fournisseurs.
   Un petit filtre « Tout ▾ » se choisit AVANT d'écrire (comme chez MikroTik) ; il reste choisi pendant la session.
   Chacun ne voit que ce que son rôle permet (mêmes droits que le menu et les règles de la base).
   Une facture trouvée s'ouvre avec quatre petits boutons : PDF, Imprimer, WhatsApp, Partager. */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  var CHV = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  var CAR = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17h14M3 13l2-6h14l2 6v4h-2.5M5.5 17H3v-4h18"/><circle cx="7.5" cy="17" r="1.8"/><circle cx="16.5" cy="17" r="1.8"/></svg>';
  var DOC = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>';
  /* Petits dessins des boutons d'une facture */
  var B = {
    eye: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    print: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/></svg>',
    wa: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.4-.3z"/></svg>',
    share: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>'
  };

  /* Les rubriques du filtre : clé, nom, texte de la case, ce qu'on cherche, qui peut. */
  var GARAGE = ['atelier', 'comptable'];
  var CATS = [
    ['tout', 'Tout', 'Client, véhicule, pièce, facture…', ''],
    ['c', 'Clients', 'Nom ou téléphone du client', 'les clients : nom, prénom, téléphone.', ['comptable']],
    ['v', 'Véhicules', 'Matricule, modèle, VIN ou propriétaire', 'les véhicules : matricule, modèle, VIN, propriétaire, chauffeur.', GARAGE],
    ['ch', 'Chauffeurs', 'Nom ou téléphone du chauffeur', 'les chauffeurs : nom ou téléphone du chauffeur d\'un véhicule.', GARAGE],
    ['p', 'Pièces', 'Nom, référence ou code-barres', 'les pièces : nom, référence, code-barres, modèle de voiture.', ['magasinier', 'agro', 'comptable', 'vendeur', 'atelier']],
    ['f', 'Factures', 'Numéro de facture, nom ou téléphone du client', 'les factures : numéro, nom ou téléphone du client.', ['comptable']],
    ['d', 'Devis', 'Numéro du devis, client ou véhicule', 'les devis : numéro, client, véhicule.', ['comptable']],
    ['r', 'Réparations', 'Numéro, matricule ou client', 'les réparations de l\'atelier : numéro, matricule, client.', GARAGE],
    ['e', 'Personnel', 'Nom ou téléphone d\'une personne', 'le personnel : nom, téléphone, tâche.', 'perso'],
    ['s', 'Fournisseurs', 'Nom ou téléphone du fournisseur', 'les fournisseurs : nom, téléphone.', ['comptable']]
  ];
  var catOf = function (k) { return CATS.filter(function (c) { return c[0] === k; })[0]; };
  function allowed(c) { var a = A(); if (!c[4]) return true; if (c[4] === 'perso') return a.S.owner || a.can(GARAGE); return a.can(c[4]); }
  /* Dans les pages des ventes, la recherche ne concerne que : client, facture, chauffeur, véhicule (dans cet ordre). */
  /* Chaque page ne cherche que ce qu'elle contient (le tableau de bord, les alertes et le contrôle cherchent partout). */
  var SCOPES = [
    [/^(caisse|ventes|commandes)(\/|$)/, ['c', 'f', 'ch', 'v'], 'Client, facture, chauffeur, véhicule…'],
    [/^devis(\/|$)/, ['d', 'c', 'v'], 'Devis, client, véhicule…'],
    [/^clients\/doublons/, null],
    [/^(clients|wamsg|echanges)(\/|$)/, ['c', 'v', 'ch'], 'Client, véhicule, chauffeur…'],
    [/^atelier\/(vente|factures)(\/|$)/, ['f', 'c', 'v', 'ch'], 'Facture, client, véhicule, chauffeur…'],
    [/^atelier\/(main-oeuvre)(\/|$)/, ['r', 'v', 'c'], 'Réparation, véhicule, client…'],
    [/^atelier\/intervenants(\/|$)/, ['e'], 'Nom ou téléphone d\'un intervenant'],
    [/^atelier(\/|$)/, ['r', 'v', 'c', 'ch'], 'Réparation, véhicule, client, chauffeur…'],
    [/^(stock|ajustements|entrepots|rayons)(\/|$)/, ['p'], 'Nom, référence ou code-barres de la pièce'],
    [/^achats\/fournisseurs/, ['s'], 'Nom ou téléphone du fournisseur'],
    [/^(achats|achatsent)(\/|$)/, ['s', 'p'], 'Fournisseur, pièce…'],
    [/^patrimoine(\/|$)/, [], ''], /* les biens de l'entreprise n'ont pas de rubrique : pas de case de recherche globale ici */
    [/^(compta|caisses|depenses|tva|rapports)(\/|$)/, ['f', 'c', 's'], 'Facture, client, fournisseur…'],
    [/^(paie|equipe)(\/|$)/, ['e'], 'Nom ou téléphone d\'une personne'],
    [/^revente(\/|$)/, ['v'], 'Matricule, modèle ou VIN du véhicule']
  ];
  function scope() { var h = (location.hash || '').replace(/^#\/?/, ''); for (var i = 0; i < SCOPES.length; i++) if (SCOPES[i][0].test(h)) return SCOPES[i][1] ? SCOPES[i] : null; return null; }
  function cats() { var sc = scope(), l = CATS.filter(function (c) { return c[0] !== 'tout' && allowed(c) && (!sc || sc[1].indexOf(c[0]) >= 0); }); if (sc) l.sort(function (x, y) { return sc[1].indexOf(x[0]) - sc[1].indexOf(y[0]); }); return l; }
  function cur() { var f = ''; try { f = sessionStorage.getItem('su_gs_f') || ''; } catch (e) {} var c = catOf(f); return c && (f === 'tout' || cats().indexOf(c) >= 0) ? f : 'tout'; }
  function setCur(f) { try { sessionStorage.setItem('su_gs_f', f); } catch (e) {} }

  /* ---------- Outils de texte ---------- */
  var low = function (x) { return String(x == null ? '' : x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
  var norm = function (x) { return String(x == null ? '' : x).toUpperCase().normalize('NFD').replace(/[^A-Z0-9]/g, ''); };
  var dig = function (x) { return String(x == null ? '' : x).replace(/\D/g, ''); };
  var full = function (x) { var d = dig(x); if (d.length === 9) d = '221' + d; return d; };
  var pretty = function (p) { var d = dig(p); if (d.length === 12 && d.indexOf('221') === 0) d = d.slice(3); return d.length === 9 ? d.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4') : String(p || ''); };
  var frDay = function (k) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(k || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
  var frMs = function (t) { if (!t) return ''; var d = t instanceof Date ? t : new Date(t); return isNaN(d) ? '' : new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Dakar' }).format(d); };
  /* Le plus proche d'abord : le texte commence par ce qui est écrit (0), un mot commence ainsi (1), sinon (2). */
  var rank = function (t, q) { t = low(t).trim(); return t.indexOf(q) === 0 ? 0 : t.split(/[\s\/,.()_-]+/).some(function (w) { return w.indexOf(q) === 0; }) ? 1 : 2; };

  /* ---------- Les données : lues une seule fois, puis gardées ---------- */
  var D = { who: null }, T = {}, subs = {}, asked = {}, onData = null;
  var changed = function () { if (onData) onData(); };
  function getCol(q) { return q.get().then(function (s) { var l = []; s.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { return []; }); }
  function fresh(k, ms) { if (Date.now() - (T[k] || 0) < ms) return false; T[k] = Date.now(); return true; }
  /* Rubrique gardée à jour : en attente (« Recherche en cours… ») jusqu'à la première lecture. */
  function keep(k, mk, put) { if (subs[k]) return; subs[k] = 1; var d0 = D; d0.wait++; var first = true, done = function () { if (first) { first = false; d0.wait--; } };
    mk().onSnapshot(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); put(l); done(); changed(); }, function () { subs[k] = 0; done(); changed(); }); }
  var NP = null; /* payé depuis sur les factures d'avant décembre 2026 (SU_OLD.newPays) */
  function load() {
    var a = A(), db = a.db, ok = function (k) { return allowed(catOf(k)); }, jobs = [];
    /* Autre personne connectée sur le même appareil : on oublie tout ce qui a été lu pour la précédente. */
    if (D.who !== a.S.email) { D = { who: a.S.email, wait: 0, c: [], craw: [], v: [], p: [], q: [], s: [], m: [], st: [], r: [], sales: [], byNo: {} }; T = {}; subs = {}; asked = {}; }
    /* Clients et véhicules : la même lecture que les pages Clients et Atelier (une seule fois, puis seulement les changements). */
    if (ok('c') || ok('f')) keep('c', function () { return a.live('clients'); }, function (l) { var C = window.SU_CLIENTS || {}; D.craw = l; D.c = l.filter(function (c) { return !c.mergedInto && !c.team; }).map(function (c) { c.name = C.personOf ? C.personOf(c) || c.name : c.name; return c; }); });
    if (ok('v')) keep('v', function () { return a.live('vehicles'); }, function (l) { D.v = l.filter(function (v) { return !v.off; }); }); /* un véhicule désactivé ne se cherche plus */
    if (ok('p') && window.SU_DATA) keep('p', function () { return window.SU_DATA.products; }, function (l) { D.p = l.filter(function (p) { return !p.hasVariants && !(A().agroOnly && A().agroOnly() && !SU_IS_AGRO(p.cat)); }); /* responsable agro : seulement les produits agro */ });
    if (ok('d')) keep('d', function () { return a.live('quotes'); }, function (l) { D.q = l; });
    if (ok('s')) keep('s', function () { return a.live('suppliers'); }, function (l) { D.s = l; });
    if (a.can(GARAGE)) keep('m', function () { return a.live('mechanics'); }, function (l) { D.m = l; });
    if (a.S.owner && fresh('st', 300e3)) jobs.push(getCol(db.collection('staff')).then(function (l) { D.st = l; }));
    if (ok('r') && fresh('r', 300e3)) jobs.push(getCol(db.collection('repairs').orderBy('createdAt', 'desc').limit(600)).then(function (l) { D.r = l; }));
    if (ok('f') && fresh('f', 300e3)) jobs.push(getCol(db.collection('sales').orderBy('day', 'desc').limit(400)).then(function (l) { D.sales = l; if (window.SU_CRED) window.SU_CRED.load(l).then(function (ok) { if (ok) changed(); }); }));
    if (!jobs.length) return Promise.resolve();
    var d0 = D; d0.wait++; return Promise.all(jobs).then(function () { d0.wait--; changed(); }, function () { d0.wait--; changed(); });
  }
  /* Une facture plus ancienne que les 400 dernières : on la cherche par le début de son numéro. */
  function byNumber(raw) {
    var r = qDate(raw);
    if (r) { var kk = 'd:' + r.join(); if (asked[kk] || !allowed(catOf('f'))) return; asked[kk] = 1;
      getCol(A().db.collection('sales').where('day', '>=', r[0]).where('day', '<=', r[1]).limit(500)).then(function (l) { l.forEach(function (s) { D.byNo[s.id] = s; }); changed(); }); return; }
    var u = String(raw || '').toUpperCase().replace(/\s+/g, ''); if (u.length < 4 || !/\d{2}/.test(u) || asked[u] || !allowed(catOf('f'))) return;
    asked[u] = 1; getCol(A().db.collection('sales').where('no', '>=', u).where('no', '<=', u + '\uf8ff').limit(10)).then(function (l) { if (!l.length) return; l.forEach(function (s) { D.byNo[s.id] = s; }); changed(); });
  }

  /* ---------- Chercher ---------- */
  var ico = function (k) { var I = A().I; return { c: I.user, v: CAR, ch: I.user, p: I.cube, f: DOC, o: DOC, d: DOC, r: I.wrench, e: I.team, m: I.wrench, s: I.truck }[k] || I.search; };
  var row = function (k, b, small, extra) { var e = A().esc; return '<span class="gs-ic gs-' + k + '">' + ico(k) + '</span><span class="grow"><b>' + b + '</b><small>' + e(small) + '</small></span>' + (extra || ''); };
  var plateTag = function (p) { return '<span class="plate gs-pl">' + A().esc(p) + '</span>'; };
  var stockTxt = function (p) { var S = window.SU_STOCK, sites = (S && S.SITES) || []; return sites.map(function (s) { var n = p.stock && typeof p.stock[s] === 'number' ? p.stock[s] : null; return n === null ? '' : s + ' ' + A().fmt(n); }).filter(Boolean).join(' · '); };
  var QST = { attente: 'en attente', accepte: 'accepté', vendu: 'transformé en vente', refuse: 'refusé', ancien: 'à trier', nonexec: 'non exécuté' };
  var RST = { attente: 'en attente', encours: 'en cours', terminee: 'terminée', facturee: 'facturée', annulee: 'annulée', reception: 'en attente', diagnostic: 'en cours', reparation: 'en cours', prete: 'terminée', livree: 'facturée' };
  var PAYL = { especes: 'espèces', wave: 'Wave', om: 'Orange Money', credit: 'à crédit', virement: 'virement', cheque: 'chèque', echange: 'échange', livraison: 'à la livraison' };

  /* Renvoie les résultats d'une rubrique : [rang, date, html, action]. */
  function hitsOf(k, raw, wide) {
    var a = A(), esc = a.esc, fmt = a.fmt, q = low(raw), n = norm(raw), d = dig(raw), out = [], CH = window.SU_CHERCHE, has = function (t) { return low(t).indexOf(q) >= 0; };
    /* Une date écrite (ex. 04/12/2026, décembre 2026) : tout ce qui a une date ce jour-là ou ce mois-là. */
    var qr = qDate(raw); if (qr) { if (['f', 'd', 'r'].indexOf(k) < 0) return []; has = function () { return true; }; wide = true; }
    var phoneHit = function (p) { return d.length >= 4 && d.length >= raw.replace(/[\s.+-]/g, '').length - 1 && dig(p).indexOf(d) >= 0; };
    var cLink = function (id) { return '#/clients/' + encodeURIComponent(id); }, vLink = function (id) { return '#/atelier/vehicules/' + encodeURIComponent(id); };
    if (k === 'c') {
      var seen = {};
      D.craw.forEach(function (c0) {
        var id = c0.mergedInto || c0.id; if (seen[id]) return; var c = c0.mergedInto ? D.c.filter(function (x) { return x.id === id; })[0] : c0; if (!c) return;
        var lv = CH.lvl({ n: c.name, b: [c0.name, c0.lastName, c0.firstName].concat([c0.firstName, c0.lastName].join(' ')) }, raw), ph = phoneHit(c0.phone) || phoneHit(c0.id);
        if (lv < 0 && !ph) return; seen[id] = 1;
        var nv = D.v.filter(function (v) { return v.clientKey === id; }).length, nh = (c.hist || []).length;
        out.push([ph && (lv < 0 || lv > 1) ? (dig(c0.phone || c0.id).slice(-d.length) === d ? 1 : 9) : lv, 0, row('c', esc(c.name || 'Client'), [pretty(c.phone || id), nv ? nv + ' véhicule' + (nv > 1 ? 's' : '') : '', nh ? nh + ' achat' + (nh > 1 ? 's' : '') : ''].filter(Boolean).join(' · ')), cLink(id), String(c.name || '')]);
      });
      out.sort(function (x, y) { return x[0] - y[0] || x[4].localeCompare(y[4], 'fr'); }); /* même conformité : ordre alphabétique */
    }
    if (k === 'v') D.v.forEach(function (v) {
      if (!((n.length >= 3 && (norm(v.plate || v.id).indexOf(n) >= 0 || norm(v.vin).indexOf(n) >= 0)) || has([v.clientName, v.brand, v.model, v.driverName].join(' ')) || phoneHit(v.phone) || phoneHit(v.driverPhone))) return;
      out.push([norm(v.plate || v.id) === n ? 0 : rank([v.plate || v.id, v.clientName, v.brand, v.model].join(' '), q), v.updatedAt || 0, row('v', plateTag(v.plate || v.id) + esc([v.brand, v.model].filter(Boolean).join(' ') || 'Véhicule'), [v.clientName ? 'Propriétaire : ' + v.clientName : '', v.driverName ? 'Chauffeur : ' + v.driverName + (v.driverPhone ? ' ' + pretty(v.driverPhone) : '') : '', v.vin ? 'VIN ' + v.vin : ''].filter(Boolean).join(' · ')), vLink(v.id)]);
    });
    if (k === 'ch') D.v.forEach(function (v) {
      if (!v.driverName && !v.driverPhone) return; if (!(has(v.driverName) || phoneHit(v.driverPhone))) return;
      out.push([rank(v.driverName, q), 0, row('ch', esc(v.driverName || 'Chauffeur'), ['Chauffeur' + (v.driverPhone ? ' · ' + pretty(v.driverPhone) : ''), (v.plate || v.id) + ' ' + [v.brand, v.model].filter(Boolean).join(' '), v.clientName ? 'propriétaire ' + v.clientName : ''].filter(Boolean).join(' · ')), vLink(v.id)]);
    });
    /* Les pièces : le plus conforme d'abord, ruptures comprises, derniers chiffres d'une référence en tête (SU_CHERCHE de data.js, v1004). */
    if (k === 'p') CH(D.p, raw).forEach(function (p, i) {
      out.push([i, 0, row('p', esc(p.name || 'Pièce'), [window.SU_STOCK && SU_STOCK.refTxt ? SU_STOCK.refTxt(p) : (p.ref ? 'Réf. ' + p.ref : ''), stockTxt(p), p.price ? fmt(p.price) + ' F' : ''].filter(Boolean).join(' · ')), function () { openProduct(p); }]);
    });
    if (k === 'f') {
      var seenS = {}, nums = n.length >= 2 && /\d/.test(n);
      D.sales.concat(Object.keys(D.byNo).map(function (id) { return D.byNo[id]; })).forEach(function (s) {
        if (seenS[s.id]) return; seenS[s.id] = 1; var cl = s.client || {};
        if (!((nums && norm(s.no).indexOf(n) >= 0) || (q.length >= 3 && has(cl.name)) || (d.length >= 6 && phoneHit(cl.phone)))) return;
        var st = s.status === 'annulee' ? 'annulée' : s.pay === 'credit' && window.SU_CRED ? window.SU_CRED.txt(s) : PAYL[s.pay] || s.pay || '';
        out.push([norm(s.no) === n ? 0 : 1, s.day || '', row('f', esc(s.no || 'Vente') + ' · ' + fmt(s.total || 0) + ' F', [frDay(s.day), cl.name || 'Client au comptoir', st].filter(Boolean).join(' · ')), function () { saleSheet(s); }]);
      });
      /* Factures de l'ancien logiciel (gardées dans la fiche de chaque client) ; ce qui a été payé depuis est retiré (v1067). */
      if (!NP && window.SU_OLD) { NP = {}; window.SU_OLD.newPays().then(function (m) { NP = m || {}; changed(); }); }
      var restH = function (h) { return Math.max(0, (+h.r || 0) - ((NP || {})['saau-' + window.SU_REF0(h.n)] || 0)); };
      var byName = wide && q.length >= 3;
      D.c.forEach(function (c) {
        var mine = qr || (byName && rank(c.name, q) < 2); (c.hist || []).forEach(function (h) {
          if (!((nums && n.length >= 3 && norm(h.n).indexOf(n) >= 0) || mine)) return;
          var p = String(h.d || '').split('/'), day = p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : '';
          out.push([norm(h.n) === n ? 0 : 1, day, row('o', esc(h.n) + ' · ' + fmt(h.t || 0) + ' F', [h.d, c.name, restH(h) > 0 ? 'reste ' + fmt(restH(h)) + ' F' : 'payée'].filter(Boolean).join(' · ')), function () { oldSheet(h.n, h.d); }]);
        });
      });
    }
    if (k === 'd') D.q.forEach(function (x) {
      var cl = x.client || {}; if (!((n.length >= 2 && /\d/.test(n) && norm(x.no).indexOf(n) >= 0) || has([cl.name, x.vehicle].join(' ')) || phoneHit(cl.phone))) return;
      var t = x.oldAt || (a.toDate(x.at) || 0);
      out.push([norm(x.no) === n ? 0 : rank(cl.name, q), t ? +t : 0, row('d', esc(x.no || 'Devis') + ' · ' + fmt(x.total || 0) + ' F', [frMs(t), cl.name, x.vehicle, QST[x.status] || ''].filter(Boolean).join(' · ')), '#/devis/' + encodeURIComponent(x.id)]);
    });
    if (k === 'r') D.r.forEach(function (r) {
      if (!((n.length >= 3 && (norm(r.no).indexOf(n) >= 0 || norm(r.plate).indexOf(n) >= 0)) || has([r.clientName, r.brand, r.model].join(' ')) || phoneHit(r.phone))) return;
      out.push([norm(r.plate) === n || norm(r.no) === n ? 0 : rank([r.plate, r.clientName].join(' '), q), r.createdAt || 0, row('r', (r.plate ? plateTag(r.plate) : '') + esc(r.no || 'Réparation'), [r.dateIn ? frDay(r.dateIn) : frMs(r.createdAt), r.clientName, [r.brand, r.model].filter(Boolean).join(' '), RST[r.status] || ''].filter(Boolean).join(' · ')), '#/atelier/' + encodeURIComponent(r.id)]);
    });
    if (k === 'e') {
      var R = a.ROLES || {};
      D.st.forEach(function (s) { if (!(has([s.name, s.email, (R[s.role] || {}).label].join(' ')) || phoneHit(s.email) || phoneHit(s.phone))) return; out.push([rank(s.name || s.email, q), 0, row('e', esc(s.name || s.email || ''), [(R[s.role] || {}).label, /^\+?\d+$/.test(s.email || '') ? pretty(s.email) : s.email, s.status !== 'actif' ? 'invitation en attente' : ''].filter(Boolean).join(' · ')), '#/equipe']); });
      D.m.forEach(function (m) { if (!(has([m.name, m.specialty].join(' ')) || phoneHit(m.phone))) return; out.push([rank(m.name, q), 0, row('m', esc(m.name || ''), ['Intervenant de l\'atelier', m.specialty, m.phone ? pretty(m.phone) : '', m.active === false ? 'inactif' : ''].filter(Boolean).join(' · ')), '#/atelier/intervenants']); });
    }
    if (k === 's') D.s.forEach(function (s) { if (!(has([s.name, s.city, s.contact].join(' ')) || phoneHit(s.phone))) return; out.push([rank(s.name, q), 0, row('s', esc(s.name || 'Fournisseur'), ['Fournisseur', s.phone ? pretty(s.phone) : 'pas de téléphone'].join(' · ')), '#/achats/f/' + encodeURIComponent(s.id)]); });
    /* Avec une période choisie (calendrier de la case) : seulement ce qui a une date dans la période (factures, devis, réparations, véhicules). */
    if (qr) out = out.filter(function (h) { return h[1] && inR(qr, typeof h[1] === 'string' ? h[1] : +h[1]); });
    if (dateOk('gs', '') !== true) out = out.filter(function (h) { return h[1] && dateOk('gs', typeof h[1] === 'string' ? h[1] : +h[1]); });
    return out.map(function (h, i) { return [h[0], h[1], i, h[2], h[3]]; }).sort(function (x, y) { return x[0] - y[0] || (x[1] > y[1] ? -1 : x[1] < y[1] ? 1 : 0) || x[2] - y[2]; }).map(function (h) { return [h[3], h[4]]; });
  }
  /* Entrée : ouvrir directement quand il n'y a pas de doute (téléphone, matricule, VIN, numéro de facture). */
  function direct(f, raw) {
    var n = norm(raw), d = dig(raw), on = function (k) { return (f === 'tout' || f === k) && allowed(catOf(k)); };
    if (on('v') && n.length === 17) { var vv = D.v.filter(function (v) { return norm(v.vin) === n; }); if (vv.length === 1) return '#/atelier/vehicules/' + encodeURIComponent(vv[0].id); }
    if (d.length >= 9 && d.length === raw.replace(/[\s.+-]/g, '').length) {
      var k = full(raw);
      if (on('c')) { var cc = D.craw.filter(function (c) { return c.id === k || full(c.phone) === k; }).map(function (c) { return c.mergedInto || c.id; }).filter(function (x, i, l) { return l.indexOf(x) === i; }); if (cc.length === 1) return '#/clients/' + encodeURIComponent(cc[0]); }
      if (on('v') && !on('c')) { var vp = D.v.filter(function (v) { return full(v.phone) === k || full(v.driverPhone) === k; }); if (vp.length === 1) return '#/atelier/vehicules/' + encodeURIComponent(vp[0].id); }
    }
    if (on('v') && n.length >= 4) { var ex = D.v.filter(function (v) { return v.id === n || norm(v.plate) === n; }); if (ex.length === 1) return '#/atelier/vehicules/' + encodeURIComponent(ex[0].id); }
    if (on('f') && n.length >= 4) { var s = D.sales.concat(Object.keys(D.byNo).map(function (id) { return D.byNo[id]; })).filter(function (x) { return norm(x.no) === n; })[0]; if (s) return function () { saleSheet(s); }; }
    return null;
  }

  /* ---------- Ouvrir ---------- */
  function stockCan() { return A().can(['magasinier', 'agro', 'comptable']); } /* ceux qui ont la page Produits (MENU_ROLES.stock de app.js) */
  function openProduct(p) {
    var a = A(); if (stockCan()) { location.hash = '#/stock/' + encodeURIComponent(p.id); return; }
    var esc = a.esc, S = window.SU_STOCK, sites = (S && S.SITES) || [], promo = p.promo > 0 && p.promo < p.price;
    a.sheet('<h2>' + esc(p.name || 'Pièce') + '</h2><div class="row" style="gap:10px;align-items:center">' + (S && S.thumb ? S.thumb(p, 64) : '') + '<div class="grow"><div class="small muted">' + esc([S && S.refTxt ? S.refTxt(p) : (p.ref ? 'Réf. ' + p.ref : ''), p.barcode ? 'code ' + p.barcode : ''].filter(Boolean).join(' · ')) + '</div>' + (S && S.placeLine ? S.placeLine(p) : '') + '</div></div>' +
      '<div class="card list" style="margin-top:10px">' + (p.price ? '<div class="item"><span class="grow">Prix de vente</span><b>' + a.fmt(promo ? p.promo : p.price) + ' F' + (promo ? ' <s class="muted small">' + a.fmt(p.price) + ' F</s>' : '') + '</b></div>' : '') +
      sites.map(function (s) { var n = p.stock && typeof p.stock[s] === 'number' ? p.stock[s] : null; return '<div class="item"><span class="grow">' + esc(s) + '</span><b>' + (n === null ? '—' : a.fmt(n)) + '</b></div>'; }).join('') + '</div>' +
      ((p.models || []).length ? '<div class="small muted">Pour : ' + esc(p.models.join(', ')) + '</div>' : ''), function () {});
  }
  /* Une pièce touchée dans Entrepôts, Rayons, FREY ou « Pièce par le VIN » par quelqu'un qui n'a pas la page Produits (le vendeur, le chef d'atelier) :
     avant, le lien « #/stock/… » lui était fermé et le ramenait au tableau de bord. Maintenant la fiche de la pièce (prix de vente, stock de chaque lieu,
     jamais le prix d'achat) s'ouvre par-dessus la page, comme dans la recherche ; le Retour ramène à la liste, à la même hauteur (v957). */
  var opAt = 0;
  document.addEventListener('click', function (e) {
    var l = e.target && e.target.closest ? e.target.closest('a[href^="#/stock/"]') : null, a = A(); if (!l || !a || !a.S || !a.S.email || stockCan()) return;
    e.preventDefault(); if (e.target.closest('button') || Date.now() - opAt < 900) return; opAt = Date.now(); /* double appui : une seule fenêtre */
    var id = decodeURIComponent(l.getAttribute('href').slice(8));
    a.fastGet(a.db.collection('products').doc(id)).then(function (d) { if (d.exists) openProduct(Object.assign({ id: d.id }, d.data())); else a.toast('Pièce introuvable'); })
      .catch(function () { a.toast('La pièce ne s\'ouvre pas : vérifiez le réseau, puis réessayez.'); });
  });
  function oldSheet(ref, dd) {
    var a = A(), O = window.SU_OLD, p = String(dd || '').split('/'); if (!O || p.length !== 3) return a.toast('Détail indisponible');
    var ym = p[2] + '-' + p[1], prev = function (m) { var y = +m.slice(0, 4), k = +m.slice(5, 7) - 1; if (k < 1) { k = 12; y--; } return y + '-' + (k < 10 ? '0' : '') + k; };
    var find = function (l) { return (l || []).filter(function (r) { return r.Ref === ref; })[0]; };
    O.month('sales', ym).then(function (l) { var r = find(l); return r || O.month('sales', prev(ym)).then(find); })
      .then(function (r) { if (r) O.sheet('sales', r); else a.toast('Détail de cette facture introuvable'); }).catch(function () { a.toast('Détail réservé au gérant'); });
  }
  /* Les quatre petits boutons d'un document : PDF, Imprimer, WhatsApp, Partager. mk() fabrique le PDF. */
  /* only : garder seulement certains boutons (ex. après une vente : ['print', 'wa'] = Imprimer et Envoyer en PDF). */
  /* Mandiaye ⇄ Ablaye (demande du propriétaire, 06/12/2026) : chez eux, « Télécharger » devient « Envoyer à Ablaye » / « Envoyer à Mandiaye ».
     Le PDF part tout seul du numéro WhatsApp de l'entreprise vers le WhatsApp personnel de l'autre, avec un message qui donne les détails du document. */
  function pairTo() { var a = A(), P = window.SU_PAIR; if (!P || !a || !a.S) return null; if (a.S.email === P.chef.email) return P.boss; if (a.OWNERS && a.OWNERS[a.S.email]) return P.chef; return null; }
  var PAYW = { especes: 'espèces', wave: 'Wave', om: 'Orange Money', virement: 'virement', cheque: 'chèque', credit: 'à crédit', echange: 'échange' };
  /* Une date qui n'existe pas (« 0000-00-00 » d'une facture d'avant décembre 2026) ne s'écrit pas : avant, « du 00/00/0000 » (v948). */
  function dayFr(k) { return /^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])/.test(k || '') ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : ''; }
  function dayOfDoc(s) {
    var d = dayFr(s.day); if (d) return d;
    var t = s.at && s.at.toMillis ? s.at.toMillis() : +s.at || 0; if (!(t > 9e11)) return '';
    try { return new Date(t).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: 'numeric' }); } catch (e) { return ''; }
  }
  function coName(k, act) { return k === 'AGRO' || act === 'agro' ? 'Saloum Agro' : k === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile'; }
  function nLines(n) { return n + ' ligne' + (n > 1 ? 's' : ''); }
  /* Le message écrit pour le client, redit pour un collègue (le propriétaire, 20/12/2026 : Ablaye recevait « voici le devis … pour votre véhicule …
     Répondez « OK » pour donner votre accord », sans le nom du client) : le nom du « Bonjour … » devient « client … » (« fournisseur … » pour un bon
     de commande), plus de « votre », plus de « Répondez OK », plus de « Merci ». */
  function pairPlain(fname, msg) {
    var all = String(msg || ''), l = all.split('\n')[0], who = ((/^Bonjour\s+([^,\n]{2,60}),/i.exec(l) || [])[1] || '').trim(), ord = /^Bon-de-commande/i.test(fname || '');
    var t = l.replace(/^Bonjour[^,]*,\s*/i, '').replace(/\s*Merci[^.]*\.?\s*$/i, '').replace(/\s*R[ée]pondez\s+«[^»]*»[^.]*\.?/i, '').replace(/^voici\s+/i, '')
      .replace(/\bde votre v[ée]hicule\b/gi, 'du véhicule').replace(/\bvotre (v[ée]hicule|devis|document|bon)\b/gi, 'le $1').replace(/\bvotre (facture|fiche|commande)\b/gi, 'la $1')
      .replace(/\bvotre (avoir|avenant)\b/gi, 'l\'$1').replace(/\bvotre\s+/gi, '').replace(/\bIl est valable\b/g, 'valable').replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();
    var n = ord ? (all.match(/^• /gm) || []).length : 0;
    return (who ? ' · ' + (ord ? 'fournisseur ' : 'client ') + who : '') + (n ? ' · ' + n + ' produit' + (n > 1 ? 's' : '') : '') + (t ? ' · ' + t : '');
  }
  /* Devis ou avenant : les mêmes détails que pour une facture (client, véhicule, lignes, total, validité). Devis de la page Devis (quotes),
     sinon devis ou avenant d'une réparation (repairs.quote). '' si on ne le trouve pas. */
  function pairQuote(no) {
    var a = A(), F = function (v) { return a.fmt(Math.round(+v || 0)) + ' F'; };
    return a.db.collection('quotes').where('no', '==', no).limit(1).get().then(function (q) {
      if (!q.empty) {
        var d = q.docs[0].data(), c = d.client || {};
        return 'Devis ' + no + ' · ' + coName(d.company) + ' · client ' + (c.name || 'pas noté') + (c.phone ? ' (' + c.phone + ')' : '') + (d.vehicle ? ' · véhicule ' + String(d.vehicle).replace(/\s*·\s*/g, ' ') : '') + ' · ' + nLines((d.items || []).length) + ' · total ' + F(d.total) + ' · valable ' + (d.validDays || 15) + ' jours' + (d.status === 'annule' ? ' · ANNULÉ' : '');
      }
      return a.db.collection('repairs').where('quote.no', '==', no).limit(1).get().then(function (r) {
        if (r.empty) return '';
        var x = r.docs[0].data(), qq = x.quote || {}, car = [x.brand, x.model, x.plate].filter(Boolean).join(' ');
        return (qq.avenantOf ? 'Avenant ' : 'Devis ') + no + ' · ' + coName(x.company) + ' · client ' + (x.clientName || 'pas noté') + (x.phone ? ' (' + x.phone + ')' : '') + (car ? ' · véhicule ' + car : '') + ' · ' + nLines((qq.parts || []).length + (qq.labor || []).length) + ' · total ' + F(qq.total) + ' · valable ' + (qq.validDays || 15) + ' jours' + (x.no ? ' · réparation ' + x.no : '') + (qq.accord ? ' · déjà accepté par le client' : '');
      });
    }).catch(function () { return ''; });
  }
  /* Les détails du document, sur une seule ligne (WhatsApp n'accepte pas les retours à la ligne dans un modèle). */
  function pairInfo(fname, msg) {
    var a = A(), F = function (v) { return a.fmt(Math.round(+v || 0)) + ' F'; }, title = String(fname || 'Document').replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim();
    if (/^Apercu[- ]vente/i.test(fname || '')) title = 'Aperçu d\'une vente (pas encore enregistrée)';
    var plain = pairPlain(fname, msg), cut = function (t) { return String(t).slice(0, 680); };
    var by = ' · envoyé par ' + a.myName() + ' depuis le logiciel', m = /^Facture-(.+)\.pdf$/i.exec(fname || ''), mq = /^(?:Devis|Avenant)-(.+)\.pdf$/i.exec(fname || '');
    if (mq) return pairQuote(mq[1]).then(function (t) { return cut((t || title + plain) + by); });
    if (!m) return Promise.resolve(cut(title + plain + by));
    return a.db.collection('sales').where('no', '==', m[1]).limit(1).get().then(function (q) {
      if (q.empty) return title + plain + by;
      var s = q.docs[0].data(), id = q.docs[0].id, c = s.client || {}, CO = coName(s.company || s.co, s.act), jour = dayOfDoc(s); /* la société est dans « company » (avant, une facture de Saloum Univers Services Groupe était dite « Saloum Automobile ») */
      var head = 'Facture ' + (s.no || m[1]) + ' · ' + CO + ' · client ' + (c.name || 'au comptoir') + (c.phone ? ' (' + c.phone + ')' : '') + (jour ? ' · du ' + jour : '') + ' · ' + nLines((s.items || []).length) + ' · total ' + F(s.total) + (s.status === 'annulee' ? ' · ANNULÉE' : '');
      if (s.status === 'annulee') return head + by;
      if (s.pay !== 'credit') return head + ' · payée (' + (PAYW[s.pay] || s.pay || '') + ')' + by;
      return a.db.collection('payments').where('saleId', '==', id).get().then(function (pq) { var p = 0; pq.forEach(function (d) { var x = d.data(); if (!x.rend && !x.avoirOut) p += +x.amount || 0; }); var left = Math.max(0, Math.round((+s.total || 0) - p)); return head + ' · déjà payé ' + F(p) + ' · ' + (left ? 'reste à payer ' + F(left) : 'tout est payé') + by; }, function () { return head + ' · à crédit' + by; });
    }).catch(function () { return title + plain + by; }).then(cut);
  }
  /* Envoi du PDF à l'autre (to : SU_PAIR.boss ou .chef), depuis le numéro de l'entreprise. info : les détails déjà écrits (sinon pairInfo).
     « Pour toute question » donne seulement le numéro de celui qui envoie : avant, le message disait à Ablaye d'appeler Ablaye (v948). */
  function pairSend(pdf, fname, msg, to, info) {
    var a = A(), P = window.SU_PAIR || {}; to = to || pairTo(); if (!to) return Promise.reject({ error: 'personne' });
    var me = P.chef && String(to.phone) === String(P.chef.phone) ? P.boss : P.chef, ct = me && me.phone ? me.name + ' ' + String(me.phone).replace(/\D/g, '').slice(-9).replace(/^(\d{2})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4') : '';
    return (info ? Promise.resolve(info) : pairInfo(fname, msg)).then(function (t) { return a.notifyClient({ phone: to.phone, name: to.short, title: t, file: fname, long: 1, contact: ct }, pdf); });
  }
  /* x : ajoute la 5e touche « Annuler » (demande du propriétaire, 13/12/2026 : « sur toutes les factures, devis ou commandes, ces 4 boutons plus Annuler,
     ça fait 5 »). Son geste est donné à bindDocBar (onCancel) ; il ouvre toujours une fenêtre avec le motif obligatoire. */
  var XI = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  function docBar(only, x) {
    /* « Voir » : le document s'ouvre dans le logiciel même (visionneuse). « Télécharger » se trouve dans la visionneuse. */
    var pt = pairTo();
    var all = [['pdf', ' class="doc-see"', B.eye + 'Voir'], pt ? ['dl', ' class="doc-wa" data-pair="1"', B.wa + 'Envoyer à ' + pt.short] : ['dl', '', B.pdf + 'Télécharger'], ['print', '', B.print + 'Imprimer'], ['wa', ' class="doc-wa"', B.wa + (only && only.length < 3 ? 'Envoyer en PDF' : 'WhatsApp')], ['share', '', B.share + 'Partager']];
    /* x : true (ou { cancel: true }) ajoute « Annuler » ; { pay: true } ajoute « Payer » (6e touche des commandes aux fournisseurs : avance, 13/12/2026). */
    /* { tk: true } ajoute « Ticket de caisse » juste après « Imprimer » (demande de Mandiaye, 17/12/2026 : la facture sur l'imprimante thermique de 80 mm). */
    var xc = x === true || !!(x && x.cancel), xp = !!(x && x.pay), xt = !!(x && x.tk);
    return '<div class="doc-bar' + (xp || xt ? ' doc-6' : '') + '">' + all.filter(function (x) { return only ? only.indexOf(x[0]) >= 0 : x[0] !== 'dl'; }).map(function (x) { return '<button type="button"' + x[1] + ' data-doc="' + x[0] + '">' + x[2] + '</button>' + (xt && x[0] === 'print' ? '<button type="button" class="doc-tk" data-doctk="1" title="Ticket de caisse (imprimante de 80 mm)">' + TKI + 'Ticket de caisse</button>' : ''); }).join('') +
      (xp ? '<button type="button" class="doc-p" data-docp="1">' + PI + 'Payer</button>' : '') +
      (xc ? '<button type="button" class="doc-x" data-docx="1">' + XI + 'Annuler</button>' : '') + '</div>';
  }
  var TKI = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>';
  var PI = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>';
  /* x (facultatif, reçus d'eau, v1052) : { photo: true } = « Partager » et « WhatsApp » donnent le document en photo ; wa = l'envoi au client par le logiciel
     (sinon on choisit la personne dans WhatsApp) ; printed = appelé quand l'impression s'est ouverte. */
  function bindDocBar(el, mk, fname, msg, phone, onCancel, onPay, x) {
    var a = A(), D2 = window.SU_DOCS, blob = null; fname = window.SU_PRINT.name(fname); x = x || {};
    var get = function () { return blob ? Promise.resolve(blob) : mk().then(function (b) { blob = b; return b; }); };
    el.querySelectorAll('[data-docx]').forEach(function (b) { b.onclick = function () { if (onCancel) onCancel(); else a.toast('Annulation impossible ici'); }; });
    el.querySelectorAll('[data-docp]').forEach(function (b) { b.onclick = function () { if (onPay) onPay(); }; });
    el.querySelectorAll('[data-doc]').forEach(function (b) { b.onclick = function () {
      if (!D2) return a.toast('Mettez le logiciel à jour'); if (b.disabled) return; var w = b.dataset.doc, lab = b.innerHTML; b.disabled = true; b.classList.add('wait');
      var end = function () { b.disabled = false; b.classList.remove('wait'); b.innerHTML = lab; };
      get().then(function (pdf) {
        if (w === 'pdf') viewPdf(pdf, fname, msg, phone);
        else if (w === 'dl' && b.dataset.pair && pairTo()) { b.innerHTML = 'Envoi…'; return pairSend(pdf, fname, msg).catch(function () {}); }
        else if (w === 'dl') { D2.saveBlob(pdf, fname); a.toast('PDF enregistré dans le téléphone'); }
        else if (w === 'print') return printPdf(pdf, fname).then(function (ok) { if (ok && x.printed) x.printed(); });
        else if (w === 'wa' && x.wa) return x.wa();
        else if (x.photo) { x.pic = x.pic || window.SU_PRINT.photo(pdf); return x.pic.then(function (b2) { if (w === 'wa') a.toast('Choisissez WhatsApp, puis la personne'); return window.SU_PRINT.share(b2, fname.replace(/\.pdf$/i, '.png'), 'image/png'); }, function (e) { x.pic = null; throw e; }); }
        else if (w === 'wa' && !phone) { /* un rapport : pas de client, on choisit soi-même à qui l'envoyer */
          var f0 = new File([pdf], fname, { type: 'application/pdf' }); if (navigator.canShare && navigator.canShare({ files: [f0] })) return navigator.share({ files: [f0], title: fname.replace(/\.pdf$/, ''), text: msg }).catch(function () {});
          D2.saveBlob(pdf, fname); a.toast('PDF enregistré : joignez-le dans WhatsApp'); window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank', 'noopener'); }
        else if (w === 'wa') return D2.share(pdf, fname, msg, phone);
        else return window.SU_PRINT.share(pdf, fname, 'application/pdf');
      }).then(end, function () { end(); a.toast('PDF impossible pour le moment, réessayez'); });
    }; });
  }
  /* Imprimer : la fenêtre d'impression s'ouvre, sur ordinateur comme sur un téléphone Android (js/imprimer.js, v1052) ; sur iPhone, le PDF s'ouvre. */
  /* Visionneuse : n'importe quel document (facture, devis, relevé, rapport, fiche, bilan) s'affiche dans le logiciel, page par page,
     aussi sur Android (qui n'affiche pas les PDF tout seul). Les pages sont dessinées par pdf.js (js/vendor), chargé seulement la première fois. */
  var PDFJS = null, PDFV = '3.11.174';
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (PDFJS) return PDFJS;
    PDFJS = new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/pdf.min.js?v=' + PDFV; sc.onload = function () { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdf.worker.min.js?v=' + PDFV; ok(window.pdfjsLib); }; sc.onerror = function () { PDFJS = null; ko(); }; document.head.appendChild(sc); });
    return PDFJS;
  }
  /* host (facultatif) : un élément de la page. Le document s'ouvre alors dedans (ex. dans Messages), avec une flèche discrète pour revenir. */
  function viewPdf(blobOrMaker, fname, msg, phone, host, x) {
    var a = A(), esc = a.esc, title = (x && x.title) || String(fname || 'Document').replace(/\.pdf$/i, '').replace(/[-_]+/g, ' '); fname = window.SU_PRINT.name(fname);
    var get = typeof blobOrMaker === 'function' ? blobOrMaker : function () { return Promise.resolve(blobOrMaker); };
    var body = '<div id="pvBar">' + docBar(['dl', 'print', 'wa', 'share']) + '</div>' + (x && x.note ? '<div class="small muted" style="margin:2px 2px 6px">' + esc(x.note) + '</div>' : '') +
      '<div class="pv-zoom"><button type="button" class="btn sm ghost" data-z="-1" aria-label="Plus petit">−</button><span id="pvZ">100 %</span><button type="button" class="btn sm ghost" data-z="1" aria-label="Plus grand">+</button><span class="grow"></span><span class="small muted" id="pvN"></span></div>' +
      '<div class="pv-pages" id="pvP"><div class="empty">Ouverture du document…</div></div>';
    var mount = function (el) {
        var box = el.querySelector('#pvP'), zoom = 1, blob = null, zl = el.querySelector('#pvZ'), pdoc = null, cw = 0, sharpT = 0;
        /* Agrandir et déplacer avec les doigts (le propriétaire, 19/12/2026, vidéo d'une facture : « comment déplacer la facture de tous les côtés avec un seul doigt quand on l'a zoomée ») :
           le document défile dans sa propre zone, dans les deux sens (un doigt) ; deux doigts l'agrandissent autour des doigts (pas tout l'écran du téléphone) ;
           toucher deux fois agrandit ou revient à 100 % ; sur ordinateur : Ctrl + molette, et on le tire avec la souris. setZ garde sous les doigts le même point de la page. */
        var setZ = function (z, cx, cy, ax, ay) {
          z = Math.max(1, Math.min(4, z)); var r = box.getBoundingClientRect(), px = cx == null ? box.clientWidth / 2 : cx - r.left, py = cy == null ? box.clientHeight / 2 : cy - r.top;
          if (ax == null) { ax = (box.scrollLeft + px) / zoom; ay = (box.scrollTop + py) / zoom; }
          zoom = z; box.style.setProperty('--pvz', z); box.classList.toggle('pv-zoomed', z > 1.01);
          box.scrollLeft = ax * z - px; box.scrollTop = ay * z - py;
          if (zl) zl.textContent = Math.round(z * 100) + ' %';
          clearTimeout(sharpT); sharpT = setTimeout(sharp, 450);
        };
        /* Agrandi, la page est redessinée plus finement (lisible de près), au plus 12 millions de points par page et pour 3 pages au plus. */
        var sharp = function () {
          if (!pdoc || pdoc.numPages > 3 || !document.body.contains(box)) return;
          [].forEach.call(box.querySelectorAll('canvas.pv-page'), function (c) {
            var n = +c.dataset.n; if (!n || c.dataset.busy) return;
            pdoc.getPage(n).then(function (pg) {
              var v0 = pg.getViewport({ scale: 1 }), want = Math.min(2800, Math.sqrt(12e6 * v0.width / v0.height), cw * zoom * Math.min(3, window.devicePixelRatio || 1));
              if (want <= c.width * 1.15) return;
              var vp = pg.getViewport({ scale: want / v0.width }), c2 = document.createElement('canvas'); c.dataset.busy = 1;
              c2.width = Math.floor(vp.width); c2.height = Math.floor(vp.height); c2.className = 'pv-page'; c2.dataset.n = n; c2.setAttribute('aria-label', 'Page ' + n);
              return pg.render({ canvasContext: c2.getContext('2d'), viewport: vp }).promise.then(function () { if (c.parentNode) c.parentNode.replaceChild(c2, c); });
            }).catch(function () { delete c.dataset.busy; });
          });
        };
        el.querySelector('.pv-zoom').onclick = function (e) { var b = e.target.closest('[data-z]'); if (!b) return; setZ(zoom + (+b.dataset.z) * 0.5); };
        var P = null, T = null, last = null, dist = function (t) { var x = t[0].clientX - t[1].clientX, y = t[0].clientY - t[1].clientY; return Math.sqrt(x * x + y * y) || 1; }, mid = function (t) { return [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2]; };
        box.addEventListener('touchstart', function (e) {
          if (e.touches.length === 2) { e.preventDefault(); var m = mid(e.touches), r = box.getBoundingClientRect(); T = null; P = { d: dist(e.touches), z: zoom, ax: (box.scrollLeft + m[0] - r.left) / zoom, ay: (box.scrollTop + m[1] - r.top) / zoom }; return; }
          T = e.touches.length === 1 && !P ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
        }, { passive: false });
        box.addEventListener('touchmove', function (e) {
          if (P && e.touches.length === 2) { e.preventDefault(); var m = mid(e.touches); setZ(P.z * dist(e.touches) / P.d, m[0], m[1], P.ax, P.ay); return; }
          if (T && e.touches.length === 1 && (Math.abs(e.touches[0].clientX - T.x) > 10 || Math.abs(e.touches[0].clientY - T.y) > 10)) T = null;
        }, { passive: false });
        box.addEventListener('touchend', function (e) {
          if (P) { if (!e.touches.length) P = null; return; }
          if (!T || e.touches.length || Date.now() - T.t > 280) { T = null; return; }
          var now = Date.now(); if (last && now - last.t < 330 && Math.abs(last.x - T.x) < 30 && Math.abs(last.y - T.y) < 30) { e.preventDefault(); setZ(zoom > 1.01 ? 1 : 2.5, T.x, T.y); last = null; } else last = { x: T.x, y: T.y, t: now };
          T = null;
        }, { passive: false });
        box.addEventListener('wheel', function (e) { if (!e.ctrlKey) return; e.preventDefault(); setZ(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX, e.clientY); }, { passive: false });
        box.addEventListener('mousedown', function (e) {
          if (e.button !== 0 || zoom <= 1.01) return; e.preventDefault(); var x = e.clientX, y = e.clientY, sl = box.scrollLeft, st = box.scrollTop; box.classList.add('pv-drag');
          var mv = function (ev) { box.scrollLeft = sl - (ev.clientX - x); box.scrollTop = st - (ev.clientY - y); }, up = function () { box.classList.remove('pv-drag'); document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); };
          document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
        });
        box.addEventListener('dblclick', function (e) { setZ(zoom > 1.01 ? 1 : 2.5, e.clientX, e.clientY); });
        bindDocBar(el.querySelector('#pvBar'), function () { return blob ? Promise.resolve(blob) : get(); }, fname, msg, phone, null, null, x);
        Promise.all([get(), loadPdfJs()]).then(function (r) {
          blob = r[0]; return blob.arrayBuffer().then(function (buf) { return r[1].getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise; });
        }).then(function (doc) {
          pdoc = doc; box.innerHTML = ''; el.querySelector('#pvN').textContent = doc.numPages + ' page' + (doc.numPages > 1 ? 's' : '');
          var w = Math.max(320, Math.min(1100, box.clientWidth || 600)), dpr = Math.min(3, window.devicePixelRatio || 1) * 1.5, chain = Promise.resolve(); cw = box.clientWidth || w;
          for (var i = 1; i <= doc.numPages; i++) (function (n) {
            chain = chain.then(function () { return doc.getPage(n); }).then(function (pg) {
              var v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: w * dpr / v0.width }), c = document.createElement('canvas');
              c.width = Math.floor(vp.width); c.height = Math.floor(vp.height); c.className = 'pv-page'; c.dataset.n = n; c.setAttribute('aria-label', 'Page ' + n);
              if (!document.body.contains(box)) throw 0; box.appendChild(c);
              return pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
            });
          })(i);
          /* La photo à partager se prépare tout de suite : le téléphone n'accepte de partager que juste après le toucher. */
          if (x && x.photo && !x.pic) chain = chain.then(function () { x.pic = window.SU_PRINT.photo(blob); x.pic.catch(function () { x.pic = null; }); });
          return chain;
        }).catch(function (e) {
          if (e === 0 || !document.body.contains(box)) return;
          box.innerHTML = '<div class="empty">Le document ne s\'affiche pas ici. <button type="button" class="btn sm" id="pvOpen">L\'ouvrir dans le téléphone</button></div>';
          box.querySelector('#pvOpen').onclick = function () { get().then(function (b) { window.SU_DOCS.saveBlob(b, fname); }); };
        });
    };
    if (host) {
      /* La flèche, la touche Échap et le Retour du téléphone ferment le document et rendent la discussion telle qu'elle était. */
      if (host._pvClose) host._pvClose();
      var ov = null, closed = false, onKey = function (e) { if (e.key === 'Escape' && !document.querySelector('.sheet-bg')) shut(); },
        shut = function () { if (closed) return; closed = true; document.removeEventListener('keydown', onKey); if (host._pvClose === shut) { host._pvClose = null; host.hidden = true; host.innerHTML = ''; } if (window.SU_OVER) window.SU_OVER.done(ov); };
      host.innerHTML = '<div class="pv-in"><div class="pv-in-h"><button type="button" class="wa-ib" id="pvBack" aria-label="Revenir à la discussion" title="Revenir à la discussion"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><b class="ellipsis">' + esc(title) + '</b><div id="pvBar">' + docBar(['dl', 'print', 'wa', 'share']) + '</div>' +
        '<div class="pv-zoom"><button type="button" class="btn sm ghost" data-z="-1" aria-label="Plus petit" title="Plus petit">−</button><span id="pvZ">100 %</span><button type="button" class="btn sm ghost" data-z="1" aria-label="Plus grand" title="Plus grand">+</button><span class="small muted" id="pvN"></span></div></div>' +
        '<div class="pv-in-b"><div class="pv-pages" id="pvP"><div class="empty">Ouverture du document…</div></div></div></div>';
      [].forEach.call(host.querySelectorAll('#pvBar [data-doc]'), function (b) { var s = (b.textContent || '').trim(); b.title = s; b.setAttribute('aria-label', s); });
      host.hidden = false; host._pvClose = shut; host.querySelector('#pvBack').onclick = shut; document.addEventListener('keydown', onKey);
      if (window.SU_OVER) ov = window.SU_OVER.open(shut);
      mount(host.querySelector('.pv-in')); return;
    }
    a.sheet('<h2>' + esc(title) + '</h2>' + body, function (el) { var sh = el.closest('.sheet'); if (sh) sh.classList.add('pv-sheet'); mount(el); });
  }
  /* Rend une promesse : true quand l'impression s'est ouverte. */
  function printPdf(pdf, fname) { if (pdf && typeof pdf.output === 'function') pdf = pdf.output('blob'); fname = window.SU_PRINT.name(fname); return window.SU_PRINT.print(pdf, function () { printOld(pdf, fname); }); }
  function printOld(pdf, fname) {
    var u = URL.createObjectURL(pdf), phone =/Android|iPhone|iPad/i.test(navigator.userAgent);
    if (phone) { var w = window.open(u, '_blank'); if (!w) window.SU_DOCS.saveBlob(pdf, fname); A().toast('Le PDF s\'ouvre : menu ⋮ puis Imprimer'); setTimeout(function () { URL.revokeObjectURL(u); }, 60e3); return; }
    var f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; f.src = u; document.body.appendChild(f);
    f.onload = function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { window.open(u, '_blank'); } setTimeout(function () { f.remove(); URL.revokeObjectURL(u); }, 60e3); };
  }
  /* Ticket de caisse (17/12/2026) : sur téléphone, il part par Partager vers l'application de l'imprimante thermique (RawBT, imprimante Bluetooth…)
     ou Imprimer, comme les reçus d'eau ; si le téléphone refuse (attente trop longue), le ticket s'ouvre dans la visionneuse. Sur ordinateur, la fenêtre d'impression s'ouvre. */
  function printTicket(blob, fname) {
    var f = null; try { f = new File([blob], fname, { type: 'application/pdf' }); } catch (e) {}
    if (/Android|iPhone|iPad/i.test(navigator.userAgent) && f && navigator.canShare && navigator.canShare({ files: [f] })) {
      navigator.share({ files: [f], title: 'Imprimer le ticket' }).catch(function (e) { if (e && e.name === 'NotAllowedError') viewPdf(blob, fname); }); A().toast('Choisissez votre imprimante (ou Imprimer)'); return;
    }
    printPdf(blob, fname);
  }
  function ticketBtn(b, s) {
    var a = A(); if (!window.SU_DOCS || !window.SU_DOCS.saleTicket) return a.toast('Mettez le logiciel à jour'); if (!b || b.disabled) return;
    var lab = b.innerHTML, end = function () { b.disabled = false; b.classList.remove('wait'); b.innerHTML = lab; }; b.disabled = true; b.classList.add('wait');
    window.SU_DOCS.saleTicket(s).then(function (bl) { end(); printTicket(bl, 'Ticket-' + String(s.no || 'vente').replace(/[^\w.-]+/g, '-') + '.pdf'); }, function () { end(); a.toast('Ticket impossible pour le moment, réessayez'); });
  }
  /* PDF d'une facture de l'ancien logiciel (mêmes couleurs et même mise en page que les nouvelles). */
  function oldPdf(r) {
    var a = A(), L = r.L || [], m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(String(r.date || '')), d = m ? (m[4] != null ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])) : new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12))) : null, num = function (v) { return +v || 0; };
    var rows = L.map(function (l) { var q = num(l.quantity), pu = num(l.pu), t = l.total != null ? num(l.total) : q * pu; return [l.name || 'Article', a.fmt(q) + ' × ' + a.fmt(pu), Math.round(t), l.code ? 'Réf. ' + l.code : '']; });
    var secs = [{ title: 'Pièces', rows: rows }]; if (num(r.discount)) secs.push({ title: 'Remise', rows: [['Remise', '', -num(r.discount), '']] });
    var tot = num(r.GrandTotal), paid = r.paid_amount != null ? num(r.paid_amount) : tot - num(r.due);
    return window.SU_DOCS.invoice({ no: r.Ref || '', date: d, client: { name: r.client_name || '', phone: r.client_tele || '' }, sections: secs, fee: num(r.shipping), total: tot, paid: Math.min(paid, tot), mode: '', left: Math.max(0, num(r.due)), previous: [] });
  }
  /* Qui peut annuler une facture, et comment : Cheikh et les propriétaires par le relais (toutes les factures) ; Elhadji et le compte agro : ventes Saloum Agro. */
  function xRelay() { var a = A(); return !!((window.SU_PRIVE && window.SU_PRIVE.ok && window.SU_PRIVE.ok()) || (a.S.owner && !a.S.ro)) && !!(window.SU_CLIENTS && window.SU_CLIENTS.waCall); }
  function canCancel(s) { var a = A(); return !!(s && s.id && s.status !== 'annulee' && !/^saau-/.test(s.id) && window.SU_CAISSE && window.SU_CAISSE.cancelSale && (xRelay() || (s.act === 'agro' && !s.repairId && (a.S.agroRw || (a.S.staff && a.S.staff.role === 'agro'))))); }
  function cancelInv(s, done) { window.SU_CAISSE.cancelSale(s, xRelay(), done); } /* done(motif) : appelé quand la vente est annulée */
  function saleSheet(s, y0) {
    var a = A(), esc = a.esc, F = function (v) { return a.fmt(Math.round(v || 0)) + ' F'; }, cl = s.client || {}, C = window.SU_COMPANY || {};
    var canX = canCancel(s);
    /* L'heure de la facture à côté du jour (le propriétaire, 18/12/2026, v862). */
    var atD = s.at && a.toDate ? a.toDate(s.at) : null, atH = atD ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit', hour12: false }).format(atD).replace(/[^\d:]/g, '') : '';
    var msg = 'Bonjour' + (cl.name ? ' ' + cl.name : '') + ', voici votre facture ' + s.no + ' (' + a.fmt(s.total) + ' F). Merci de votre confiance.\n' + (C.name || 'Saloum Univers Services Groupe');
    a.sheet('<h2>Facture ' + esc(s.no || '') + '</h2><div class="small muted">' + esc([frDay(s.day) + (atH && frDay(s.day) ? ' à ' + atH : ''), cl.name || 'Client au comptoir', cl.phone ? pretty(cl.phone) : '', s.byName ? 'vendu par ' + s.byName : ''].filter(Boolean).join(' · ')) + '</div>' +
      (s.status === 'annulee' ? (/^Réunie dans/.test(s.cancelReason || '') ? '<div class="note" style="margin-top:10px"><div><b>' + esc(s.cancelReason) + '</b><br>Ces articles sont payés avec la facture de sortie de l\'atelier. Ils ne sont pas sortis deux fois du stock.</div></div>' : '<div class="note warn" style="margin-top:10px">Vente annulée' + (s.cancelReason ? ' : ' + esc(s.cancelReason) : '') + '</div>') : docBar(null, { cancel: canX, tk: true })) +
      '<div class="card list" style="margin-top:6px">' + (s.items || []).map(function (i) { return '<div class="item"><span class="grow">' + esc(i.name || '') + '<div class="small muted">' + esc([i.ref, a.qty(i.qty) + ' × ' + F(i.price)].filter(Boolean).join(' · ')) + '</div>' + (i.warranty ? '<div class="small" style="color:#24561c">🛡 Garantie : ' + esc(i.warranty) + '</div>' : '') + '</span><b>' + F(i.qty * i.price) + '</b></div>'; }).join('') +
      (+s.discount > 0 ? '<div class="item"><span class="grow muted" id="fsRm">Remise</span><span>− ' + F(+s.discount) + '</span></div>' : '') + '<div class="item"><b class="grow">Total</b><b style="font-size:18px">' + F(s.total) + '</b></div><div class="item"><span class="grow">Paiement</span><span id="fsPm">' + esc(PAYL[s.pay] || s.pay || '') + '</span></div></div><div id="fsP"></div><div id="fsV"></div><div id="fsR"></div>' +
      (s.clientKey ? '<a class="btn ghost full" id="fsC" href="#/clients/' + encodeURIComponent(s.clientKey) + '">Voir la fiche du client</a>' : '') +
      (s.service && s.serviceNo && window.SU_SERVICES && window.SU_SERVICES.vis() ? '<a class="btn ghost full" id="fsSv" href="#/services/' + encodeURIComponent(s.service) + '">Voir le service ' + esc(s.serviceNo) + '</a>' : '') +
      (s.clientKey && window.SU_CLIENTS && window.SU_CLIENTS.editKey && (a.S.owner || a.can(['comptable'])) ? '<button class="btn ghost full" id="fsM">Modifier le client</button>' : '') +
      ((s.edits || []).length ? '<div class="small muted" style="margin-top:6px">Modifiée ' + s.edits.length + ' fois · dernière : ' + esc(s.edits[s.edits.length - 1].byName || '') + ' (' + esc(s.edits[s.edits.length - 1].why || '') + ')</div>' : '') +
      (window.SU_FACTEDIT && (window.SU_FACTEDIT.canSale ? window.SU_FACTEDIT.canSale(s) : window.SU_FACTEDIT.can()) && s.id && s.status !== 'annulee' && !/^saau-/.test(s.id) ? '<button class="btn ghost full" id="fsE">Modifier la facture</button>' : '') +
      /* « Annuler » est maintenant la 5e touche de la barre du haut (docBar), à côté de Voir, Imprimer, WhatsApp, Partager (13/12/2026). */
      '',
      function (el, close) {
        /* Règle du Retour (v955) : tout ce qu'on ouvre d'ici (Modifier le client, Modifier la facture, Le client a payé, Retour d'articles, un avoir, Annuler) s'ouvre par-dessus ;
           le Retour ramène à cette fiche, à la même hauteur. Quand on y revient, elle relit ses paiements, ses retours et la facture ; si la facture a changé, elle se refait à la même hauteur. */
        var dirty = false, again = false, go = function () { dirty = true; };
        var redo = function (n) { var y = el.scrollTop; close(); saleSheet(n, y); };
        var sg = function (x) { var k = x.client || {}; return JSON.stringify([x.no || '', x.status || '', Math.round(+x.total || 0), x.pay || '', Math.round(+x.discount || 0), k.name || '', k.phone || '', x.cancelReason || '', (x.edits || []).length, (x.items || []).map(function (i) { return [i.name || '', +i.qty || 0, +i.price || 0, i.warranty || '']; }), (x.split || []).map(function (p) { return [p.m || '', +p.a || 0]; })]); };
        var c = el.querySelector('#fsC'); if (c) c.addEventListener('click', close); var sv = el.querySelector('#fsSv'); if (sv) sv.addEventListener('click', close); /* le service relié à cette facture (v991) */
        var mc = el.querySelector('#fsM'); if (mc) mc.onclick = function () { go(); again = true; window.SU_CLIENTS.editKey(s.clientKey, { name: cl.name, phone: cl.phone }); };
        /* Après « Enregistrer les modifications », la fiche se rouvre avec ce qui vient d'être enregistré (v830) : on voit tout de suite le nom du client, et « Voir » donne la facture à jour. */
        var e = el.querySelector('#fsE'); if (e) e.onclick = function () { window.SU_FACTEDIT.editSale(s, function (s2) { redo(s2 || s); }); };
        /* Facture à crédit : ce qui est déjà payé, ce qui reste, et la touche « Le client a payé » (demande du propriétaire, 05/12/2026) :
           on note un paiement, entier ou en partie, sans passer par « Modifier la facture ». C'est le même encaissement que sur la fiche du client. */
        var pb = el.querySelector('#fsP'), CL = window.SU_CLIENTS;
        /* Paiements et reçus (v1000, js/preuves.js) : chaque paiement avec la photo ou le PDF de son reçu ; on peut le joindre plus tard. */
        var pvD = function (L) { if (window.SU_PREUVE && s.id && !/^saau-/.test(s.id)) window.SU_PREUVE.sale(el.querySelector('#fsV'), s, L, s.clientKey || (CL && CL.keyOf ? CL.keyOf(cl.phone) : '')); };
        if (s.pay !== 'credit') pvD([]);
        var loadP = function () { if (!(pb && s.id && s.pay === 'credit' && s.status !== 'annulee')) return;
          var sum = function (q, f) { var t = 0; if (q) q.forEach(function (d) { t += f(d.data()) || 0; }); return t; }, D = window.SU_DOCS, K = null;
          Promise.all([(window.SU_FACTEDIT && window.SU_FACTEDIT.agroQ ? window.SU_FACTEDIT.agroQ(a, a.db.collection('payments').where('saleId', '==', s.id), s) : a.db.collection('payments').where('saleId', '==', s.id)).get(), a.db.collection('returns').where('saleId', '==', s.id).get().catch(function () { return null; })]).then(function (r) {
            /* Vente d'un chargement (v969) : sa commission et les frais qu'il a payés, chacun sur sa ligne, comme sur la facture. */
            var pl = []; r[0].forEach(function (d) { pl.push(Object.assign({ id: d.id }, d.data())); }); pvD(pl); return (D && D.lotOf ? D.lotOf(s, pl) : Promise.resolve(null)).then(function (k) { K = k; return r; });
          }).then(function (r) {
            var rm = el.querySelector('#fsRm'); if (rm && K && K.com && !K.rem) rm.textContent = 'Sa commission' + (K.comTxt ? ' (' + K.comTxt + ')' : '');
            var paid = sum(r[0], function (x) { return x.amount; }), rd = sum(r[0], function (x) { return x.rend ? -x.amount : 0; }), av = sum(r[1], function (x) { return x.refundMode === 'avoir' ? x.amount : 0; }), left = Math.max(0, Math.round((s.total || 0) - paid - av)), kl = K ? K.left - av : 0;
            pb.innerHTML = '<div class="card list" style="margin-top:6px">' + (K ? (K.fr ? K.frais.map(function (f) { return '<div class="item"><span class="grow muted">' + esc(f.l.replace('par vous', 'par lui')) + '</span><span>− ' + F(f.m) + '</span></div>'; }).join('') + '<div class="item"><b class="grow">Total à remettre</b><b>' + F(K.net) + '</b></div>' : '') + K.argent.map(function (x) { return '<div class="item"><span class="grow">' + esc(D.lotPay(x)) + '</span><b>' + F(x.m) + '</b></div>'; }).join('') + (K.argent.length > 1 ? '<div class="item"><b class="grow">Total remis</b><b>' + F(K.paid) + '</b></div>' : '') : '<div class="item"><span class="grow">Déjà payé</span><b>' + F(paid + rd) + '</b></div>') + (av ? '<div class="item"><span class="grow">Avoir (retour)</span><b>' + F(av) + '</b></div>' : '') + (rd ? '<div class="item"><span class="grow">Argent rendu au client</span><b>− ' + F(rd) + '</b></div>' : '') +
              '<div class="item"><b class="grow">' + (kl < 0 ? 'En sa faveur' : K ? 'Reste à remettre' : 'Reste à payer') + '</b><b style="font-size:18px;color:' + ((K ? kl : left) > 0 ? '#b3261e' : kl < 0 ? '#2c7a22' : 'inherit') + '">' + F(K ? Math.abs(kl) : left) + '</b></div></div>' +
              (K && kl <= 0 && left > 0 ? '<div class="note" style="margin-top:8px">Rien à encaisser : les frais à sa charge paient le reste. Pour les noter aussi dans Dépenses : Chargements › « A remis l\'argent », avec 0 F.</div>' : left > 0 && CL && CL.paySheet && a.can(['vendeur', 'comptable', 'magasinier', 'agro', 'atelier']) ? '<button class="btn full" id="fsPay" style="margin-top:8px">Le client a payé</button><div id="fsAv"></div>' : left <= 0 ? '<div class="note" style="margin-top:8px">Cette facture est payée en entier.</div>' : '');
            var pm = el.querySelector('#fsPm'); if (pm && left <= 0 && s.pay === 'credit') pm.textContent = 'Payée'; /* plus « À crédit » sur une facture soldée (v1067) */
            var pg = pb.querySelector('#fsPay'); if (pg) pg.onclick = function () { go(); CL.paySheet(s.clientKey || CL.keyOf(cl.phone) || '', cl.name || 'Client', [Object.assign({}, s, { left: left })]); };
            /* Avoir du client (retour confirmé « Avoir » sur une facture déjà payée, v934) : il paie cette facture, en touchant deux fois (le relais l'écrit). */
            var avb = pb.querySelector('#fsAv'); if (avb && s.clientKey && CL.waCall && navigator.onLine) CL.waCall('/wa/avoir', { action: 'info', key: s.clientKey }).then(function (j) {
              var dv = +(j && j.dispo) || 0, dc = +(j && j.avc) || 0, use = Math.min(dv + dc, left), nm = dc && dv ? 'son avance et son avoir' : dc ? 'son avance' : 'son avoir'; if (!(use > 0)) return; /* avc : l'avance du client (v1007), prise d'abord */
              avb.innerHTML = '<button class="btn ghost full" id="fsAvB" style="margin-top:6px">Utiliser ' + nm + ' : ' + F(use) + '</button><div class="small muted" style="text-align:center">' + [dc ? 'Avance de ' + F(dc) + (dc > left ? '. Pour une partie seulement : sa fiche, « Utiliser »' : '') : '', dv ? 'Avoir de ' + F(dv) + ' (' + esc((j.src || []).map(function (x) { return (x.rets || []).join(', ') + ' sur ' + x.no; }).join(' · ')) + ')' : ''].filter(Boolean).join('<br>') + '</div>';
              var bt = avb.querySelector('#fsAvB'), arm = 0; bt.onclick = function () {
                if (!arm) { arm = 1; bt.textContent = 'Touchez encore pour payer ' + F(use) + ' avec ' + nm; return; }
                bt.disabled = true; bt.textContent = 'Enregistrement…';
                CL.waCall('/wa/avoir', { action: 'use', key: s.clientKey, sale: s.id, amount: use, avc: dc > 0, name: a.myName() }).then(function (k) { a.toast(k && k.msg || 'C\'est fait'); if (!dc) a.log('vente', a.myName() + ' : avoir de ' + a.fmt(use) + ' F utilisé sur la facture ' + (s.no || '')); redo(Object.assign({}, s, { split: (s.split || []).concat(k && k.split || [{ m: 'avoir', a: k && k.use || use }]) })); },
                  function (e) { bt.disabled = false; arm = 0; bt.textContent = 'Utiliser ' + nm + ' : ' + F(use); a.toast('Pas utilisé (' + ((e && e.error) || 'réseau') + ')'); });
              };
            }, function () {});
            if (y0) el.scrollTop = y0;
          }).catch(function () {});
        }; loadP();
        /* Retours sur cette facture (v840) : les pièces exactes rendues, l'état du remboursement ; « Retour d'articles » ouvre la fenêtre du retour. */
        var rb = el.querySelector('#fsR');
        var loadR = function () { if (!(rb && s.id && !/^saau-/.test(s.id) && s.status !== 'annulee' && CL)) return;
          var canR = CL.returnSheet && a.can(['vendeur', 'magasinier', 'agro']);
          a.db.collection('returns').where('saleId', '==', s.id).get().then(function (q) {
            var rets = []; q.forEach(function (d) { var x = d.data(); x._id = d.id; rets.push(x); });
            var lines = CL.retLines ? CL.retLines(rets, s.id, true) : '';
            rb.innerHTML = (lines ? '<div class="card" style="margin-top:6px;padding:10px 14px"><b>Retours sur cette facture</b>' + lines + '</div>' : '') + (canR ? '<button class="btn ghost full" id="fsRet" style="margin-top:6px">Retour d\'articles</button>' : '');
            rb.querySelectorAll('[data-retv]').forEach(function (b) { b.onclick = function () { var r = rets.filter(function (x) { return x._id === b.dataset.retv; })[0]; if (r) { go(); CL.returnView(r, s); } }; });
            var rt = rb.querySelector('#fsRet'); if (rt) rt.onclick = function () { go(); CL.returnSheet(s, null); };
            if (y0) el.scrollTop = y0;
          }).catch(function () {});
        }; loadR();
        bindDocBar(el, function () { return window.SU_DOCS.saleInvoice(s); }, 'Facture-' + s.no + '.pdf', msg, cl.phone, canX ? function () { cancelInv(s, function (why) { redo(Object.assign({}, s, { status: 'annulee', cancelReason: why || '' })); }); } : null);
        var tk = el.querySelector('[data-doctk]'); if (tk) tk.onclick = function () { ticketBtn(tk, s); };
        if (y0) { el.scrollTop = y0; setTimeout(function () { y0 = 0; }, 2500); } /* refaite sur place : à la même hauteur */
        var check = function () { if (!s.id || /^saau-/.test(s.id) || !document.body.contains(el)) return;
          a.db.collection('sales').doc(s.id).get().then(function (d) { if (!d.exists || !document.body.contains(el)) return; var n = Object.assign({}, s, d.data(), { id: s.id }); if (sg(n) !== sg(s)) redo(n); }).catch(function () {}); };
        if (a.onTop) a.onTop(el, function () { if (!dirty) return; dirty = false; loadP(); loadR(); check(); if (again) { again = false; setTimeout(check, 2500); } }); /* le nom corrigé arrive sur la facture un instant après */
      });
  }

  /* ---------- La case du haut ---------- */
  function html() {
    if (!cats().length) return '<div class="gs"></div>'; var f = catOf(cur());
    return '<div class="gs"><div class="gs-in"><button type="button" class="gs-flt" id="gsf" aria-haspopup="true" aria-label="Choisir où chercher">' + f[1] + CHV + '</button>' + A().I.search + '<input id="gsq" type="search" autocomplete="off" placeholder="' + A().esc(f[2]) + '" aria-label="Chercher dans le logiciel"></div>' +
      '<div class="gs-menu" id="gsm" hidden></div><div class="gs-res" id="gsr" hidden></div></div>';
  }
  var outBound = false;
  function bind() {
    var a = A(), esc = a.esc, inp = document.getElementById('gsq'), res = document.getElementById('gsr'), fb = document.getElementById('gsf'), menu = document.getElementById('gsm'); if (!inp) return;
    var box = inp.closest('.gs'), lim = 300, list = [], tm = null;
    var f = function () { return cur(); };
    var paintFlt = function () { var c = catOf(f()); fb.innerHTML = esc(c[1]) + CHV; fb.classList.toggle('on', c[0] !== 'tout'); var sc = scope(); inp.placeholder = c[0] === 'tout' && sc ? sc[2] : c[2]; };
    var go = function (h) { res.hidden = true; menu.hidden = true; if (typeof h === 'function') { inp.blur(); h(); return; } inp.value = ''; inp.blur(); location.hash = h; };
    var draw = function () {
      if (!menu.hidden) return; var raw = inp.value.trim(), k = f(), c = catOf(k);
      if (raw.length < 2) { if (k !== 'tout' && document.activeElement === inp) { res.innerHTML = '<div class="gs-hint">Recherche dans ' + esc(c[3]) + '<br><button type="button" data-f="tout">Chercher partout</button></div>'; res.hidden = false; } else res.hidden = true; return; }
      list = []; var h = '';
      if (k === 'tout') {
        /* Des chiffres qui finissent (ou font) la référence d'une de nos pièces : les pièces d'abord (Mandiaye écrit les 3 ou 4 derniers chiffres, v1004). */
        var cl = cats(), top = /^[\d\s.-]{3,}$/.test(raw) && !scope() && cl.some(function (x) { return x[0] === 'p'; }) && D.p.some(function (p) { var v = window.SU_CHERCHE.prod(p, raw); return v >= 0 && v < 4; });
        if (top) cl.sort(function (x, y) { return (x[0] === 'p' ? 0 : 1) - (y[0] === 'p' ? 0 : 1); });
        /* Tous les résultats de chaque rubrique (Cheikh, 25/12/2026) ; en haut, le nombre de chacune : la toucher ne montre qu'elle. */
        var G = cl.map(function (c2) { return [c2, hitsOf(c2[0], raw, false)]; }).filter(function (g) { return g[1].length; }), nb = 300;
        if (G.length > 1 && G.reduce(function (t, g) { return t + g[1].length; }, 0) > 10) h += '<div class="chips gs-cats">' + G.map(function (g) { return '<button type="button" class="chip" data-f="' + g[0][0] + '" data-noic>' + esc(g[0][1]) + ' ' + g[1].length + '</button>'; }).join('') + '</div>';
        G.forEach(function (g) { var c2 = g[0], l = g[1]; h += '<div class="gs-grp"><span>' + esc(c2[1]) + ' <b>' + l.length + '</b></span>' + (l.length > nb ? '<button type="button" data-f="' + c2[0] + '">Voir les ' + l.length + ' ›</button>' : '') + '</div>' + l.slice(0, nb).map(function (x) { list.push(x); return '<a href="#" data-i="' + (list.length - 1) + '">' + x[0] + '</a>'; }).join(''); });
      } else {
        var l = hitsOf(k, raw, true); h = '<div class="gs-grp"><span>' + esc(c[1]) + ' <b>' + l.length + '</b></span><button type="button" data-f="tout">Chercher partout</button></div>' + l.slice(0, lim).map(function (x) { list.push(x); return '<a href="#" data-i="' + (list.length - 1) + '">' + x[0] + '</a>'; }).join('') + (l.length > lim ? '<button type="button" class="gs-plus" data-plus="1">Afficher plus (' + (l.length - lim) + ' de plus)</button>' : '');
      }
      var dr = direct(k, raw);
      var wait = D.wait > 0 ? '<div class="gs-wait">Recherche en cours…</div>' : '';
      res.innerHTML = (list.length ? h + wait : wait || '<div class="empty">Rien trouvé pour « ' + esc(raw) + ' »' + (k !== 'tout' ? ' dans ' + esc(c[1].toLowerCase()) + '.<br><button type="button" class="gs-link" data-f="tout">Chercher partout</button>' : '.') + '</div>') + (dr ? '<div class="small muted gs-tip">Entrée : ouvrir directement</div>' : '');
      res.hidden = false;
    };
    var soon = function () { clearTimeout(tm); tm = setTimeout(function () { byNumber(inp.value.trim()); load().then(draw); draw(); }, 170); };
    onData = function () { if (document.getElementById('gsq') === inp && (document.activeElement === inp || !res.hidden)) draw(); };
    var pick = function (k) { setCur(k); lim = 300; paintFlt(); menu.hidden = true; inp.focus(); load(); draw(); };
    var openMenu = function () {
      var k = f(); menu.innerHTML = [catOf('tout')].concat(cats()).map(function (c) { return '<button type="button" data-f="' + c[0] + '"' + (c[0] === k ? ' class="on"' : '') + '>' + esc(c[1]) + (c[0] === k ? '<span>✓</span>' : '') + '</button>'; }).join('');
      menu.hidden = false; res.hidden = true;
    };
    paintFlt();
    dateFilter('gsq', 'gs', function () { lim = 300; load(); inp.focus(); draw(); });
    fb.onmousedown = function (e) { e.preventDefault(); };
    fb.onclick = function () { if (menu.hidden) openMenu(); else { menu.hidden = true; draw(); } };
    menu.onmousedown = function (e) { e.preventDefault(); };
    menu.onclick = function (e) { var b = e.target.closest('[data-f]'); if (b) pick(b.dataset.f); };
    res.onmousedown = function (e) { if (e.target.closest('a,button')) e.preventDefault(); };
    res.onclick = function (e) {
      var t = e.target.closest('[data-i],[data-f],[data-plus]'); if (!t) return; e.preventDefault();
      if (t.dataset.f) { setCur(t.dataset.f); lim = 300; paintFlt(); inp.focus(); load(); draw(); return; }
      if (t.dataset.plus) { lim += 300; draw(); return; }
      var x = list[+t.dataset.i]; if (x) go(x[1]);
    };
    box.querySelector('.gs-in').onclick = function (e) { if (e.target !== fb && !fb.contains(e.target) && !e.target.closest('.df-flt,.df-menu')) inp.focus(); };
    inp.onfocus = function () { load().then(draw); draw(); };
    inp.oninput = soon;
    inp.onkeydown = function (e) {
      if (e.key === 'Escape') { if (!menu.hidden) { menu.hidden = true; draw(); return; } inp.value = ''; res.hidden = true; return; }
      if (e.key !== 'Enter') return; e.preventDefault(); clearTimeout(tm);
      load().then(function () { var raw = inp.value.trim(), dr = direct(f(), raw); if (dr) return go(dr); draw(); if (list.length === 1) go(list[0][1]); });
    };
    inp.onblur = function () { setTimeout(function () { if (document.activeElement !== inp) { res.hidden = true; menu.hidden = true; } }, 200); };
    if (!outBound) { outBound = true; document.addEventListener('pointerdown', function (e) { var m = document.getElementById('gsm'); if (m && !m.hidden && !e.target.closest('.gs')) m.hidden = true; }, true); }
  }

  /* ---------- La recherche d'une page monte dans la barre du haut (comme sur le tableau de bord) ----------
     Elle ne cherche que dans la page ouverte. Les pages sans recherche gardent la recherche de tout le logiciel. */
  var MOVE = ['pq', 'cq', 'rq', 'veQ', 'fQ', 'dvQ', 'oq', 'tq', 'lbQ', 'jq', 'oQ', 'eoQ', 'raQ', 'nQ', 'lvQ'];
  function toTop() {
    var gs = document.querySelector('.topbar .gs'), main = document.getElementById('main'), inp = null; if (!gs || !main) return;
    MOVE.some(function (id) { var x = document.getElementById(id); if (x && main.contains(x) && !x.closest('.sheet')) { inp = x; return true; } return false; });
    if (!inp) return;
    var lab = inp.closest('.search');
    if (!lab) { lab = document.createElement('label'); lab.innerHTML = A().I.search; inp.className = ''; inp.removeAttribute('style'); lab.appendChild(inp); }
    lab.classList.remove('search'); lab.classList.add('gs-in', 'pg-in');
    gs.innerHTML = ''; gs.appendChild(lab); gs.classList.add('pg');
  }

  /* ---------- Le même petit filtre dans les recherches des pages ----------
     pageFilter('pq', 'stock', [['tout', 'Tout'], ['nom', 'Nom', 'Nom de la pièce'], …], draw) ajoute « Tout ▾ » dans la case.
     La page demande ensuite f.hay({ nom: …, ref: … }, [autres textes]) : tout ensemble avec « Tout », sinon seulement le champ choisi.
     Le choix reste tant qu'on est sur la page, et au Retour (une clé par page) ; la page rouverte par le menu repart de « Tout » (fz, v810). */
  /* Une page ouverte par le menu repart de zéro (demande du propriétaire, 15/12/2026 : « une fois qu'on fait la recherche et fermer, tout doit
     revenir à 0 », v810) : ses petits filtres (« Tout ▾ », dates) aussi, comme sa recherche (zero() de js/garde.js). Une seule fois par
     changement de page ; pas au Retour (S.back) : là, la page revient comme on l'a laissée. La recherche de tout le logiciel et WhatsApp gardent leur choix. */
  var fzN = {};
  function fz(sk) { var S = A().S || {}, n = S.nav || 0; if (fzN[sk] === n) return; fzN[sk] = n; if ((S.back && n > 1) || /^su_df_(gs|wamsg)$/.test(sk)) return; try { sessionStorage.removeItem(sk); } catch (e) {} }
  function pageFilter(id, key, opts, redraw) {
    fz('su_pf_' + key);
    var a = A(), esc = a.esc, inp = document.getElementById(id), box = inp && inp.closest('.search,.pg-in'); if (!box || box.querySelector('.pf-flt:not(.df-flt)')) return null;
    var sk = 'su_pf_' + key, ph0 = inp.placeholder, menu = document.createElement('div'), b = document.createElement('button');
    var k = function () { var v = ''; fz(sk); try { v = sessionStorage.getItem(sk) || ''; } catch (e) {} return opts.some(function (o) { return o[0] === v; }) ? v : 'tout'; };
    var o = function () { var c = k(); return opts.filter(function (x) { return x[0] === c; })[0]; };
    var paint = function () { var x = o(); b.innerHTML = esc(x[1]) + CHV; b.classList.toggle('on', x[0] !== 'tout'); inp.placeholder = x[0] === 'tout' ? ph0 : (x[2] || x[1]); };
    if (box.tagName === 'LABEL') box.htmlFor = inp.id; /* toucher la loupe garde la case, pas le filtre */
    b.type = 'button'; b.className = 'gs-flt pf-flt'; b.setAttribute('aria-label', 'Choisir où chercher'); b.setAttribute('aria-haspopup', 'true');
    menu.className = 'gs-menu pf-menu'; menu.hidden = true;
    box.insertBefore(b, inp); box.appendChild(menu); paint();
    b.onmousedown = function (e) { e.preventDefault(); };
    b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); if (!menu.hidden) { menu.hidden = true; return; } var c = k(); menu.innerHTML = opts.map(function (x) { return '<button type="button" data-f="' + x[0] + '"' + (x[0] === c ? ' class="on"' : '') + '>' + esc(x[1]) + (x[0] === c ? '<span>✓</span>' : '') + '</button>'; }).join(''); menu.hidden = false; };
    menu.onmousedown = function (e) { e.preventDefault(); };
    menu.onclick = function (e) { e.preventDefault(); e.stopPropagation(); var t = e.target.closest('[data-f]'); if (!t) return; try { sessionStorage.setItem(sk, t.dataset.f); } catch (x) {} menu.hidden = true; paint(); inp.focus(); if (redraw) redraw(); };
    if (!pfBound) { pfBound = true; document.addEventListener('pointerdown', function (e) { document.querySelectorAll('.pf-menu').forEach(function (m) { if (!m.hidden && !m.parentNode.contains(e.target)) m.hidden = true; }); }, true); }
    return {
      k: k, on: function (f) { var c = k(); return c === 'tout' || c === f; },
      hay: function (F, extra) { var c = k(); return c === 'tout' ? Object.keys(F).map(function (x) { return F[x]; }).concat(extra || []).join(' ') : String(F[c] == null ? '' : F[c]); }
    };
  }
  var pfBound = false;

  /* ---------- Le filtre par date, dans toutes les recherches des listes ----------
     dateFilter('pq', 'stock', draw) ajoute un petit bouton calendrier dans la case :
     Toutes les dates, Aujourd'hui, Hier, 7 jours, 30 jours, Ce mois, Mois dernier, Cette année, ou « Choisir des dates » (Du… Au…).
     Le choix reste tant qu'on est sur la page, et au Retour ; la page rouverte par le menu repart de « Toutes les dates » (fz, v810). Dans la page : df.ok(date) dit si une date est dans la période
     (date « AAAA-MM-JJ », « JJ/MM/AAAA », millisecondes, Date ou Timestamp ; une liste de dates = au moins une dedans). */
  var CAL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
  var DP = [['tout', 'Toutes les dates', ''], ['0', 'Aujourd\'hui', 'Aujourd\'hui'], ['1', 'Hier', 'Hier'], ['7', '7 derniers jours', '7 jours'], ['30', '30 derniers jours', '30 jours'], ['m', 'Ce mois', 'Ce mois'], ['pm', 'Mois dernier', 'Mois dernier'], ['y', 'Cette année', 'Cette année'], ['perso', 'Choisir des dates…', '']];
  var DK = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' });
  function dkey(v) {
    if (v == null || v === '' || v === 0) return '';
    if (typeof v === 'string') { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return m[1] === '0000' ? '' : m[0]; m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : ''; }
    if (typeof v.toDate === 'function') v = v.toDate(); else if (typeof v === 'object' && !(v instanceof Date) && v.seconds) v = new Date(v.seconds * 1000);
    if (typeof v === 'number') v = new Date(v);
    return v instanceof Date && !isNaN(v) ? DK.format(v) : '';
  }
  function addD(k, n) { var d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dRange(x) {
    var t = DK.format(new Date()), p = x.p;
    if (p === '0') return [t, t]; if (p === '1') { var y = addD(t, -1); return [y, y]; }
    if (p === '7') return [addD(t, -6), t]; if (p === '30') return [addD(t, -29), t];
    if (p === 'm') return [t.slice(0, 8) + '01', t];
    if (p === 'pm') { var f = addD(t.slice(0, 8) + '01', -1); return [f.slice(0, 8) + '01', f]; }
    if (p === 'y') return [t.slice(0, 4) + '-01-01', t];
    if (p === 'perso') return [x.a || '', x.b || ''];
    return ['', ''];
  }
  var frK = function (k) { return k ? k.slice(8, 10) + '/' + k.slice(5, 7) + (k.slice(0, 4) !== DK.format(new Date()).slice(0, 4) ? '/' + k.slice(2, 4) : '') : '…'; };
  /* Même réponse que df.ok(v), sans la case (pour les pages qui redessinent la case à chaque fois). */
  function inR(r, v) { var one = function (y) { var k = dkey(y); return !!k && (!r[0] || k >= r[0]) && (!r[1] || k <= r[1]); }; return Array.isArray(v) ? v.some(one) : one(v); }
  /* qr (facultatif) : la date écrite dans la case (voir qDate) ; elle doit aussi tomber dedans. */
  function dateOk(key, v, qr) {
    if (qr && !inR(qr, v)) return false;
    fz('su_df_' + key);
    var x = null; try { x = JSON.parse(sessionStorage.getItem('su_df_' + key) || 'null'); } catch (e) {}
    if (!x || !x.p || x.p === 'tout' || (x.p === 'perso' && !x.a && !x.b)) return true;
    return inR(dRange(x), v);
  }
  /* Chercher en écrivant une date : « 04/12/2026 », « 4/12 », « 04-12-26 », « 2026-12-04 », « 12/2026 », « décembre 2026 »,
     « décembre », « aujourd'hui », « hier ». Rend [du, au] (AAAA-MM-JJ), ou null si ce n'est pas une date. */
  var MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
  function qDate(t) {
    t = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' '); if (!t) return null;
    var now = DK.format(new Date()), Y = now.slice(0, 4), p2 = function (n) { return ('0' + n).slice(-2); }, m;
    var day = function (y, mo, d) { if (mo < 1 || mo > 12 || d < 1 || d > 31) return null; var k = y + '-' + p2(mo) + '-' + p2(d); return [k, k]; };
    var month = function (y, mo) { if (mo < 1 || mo > 12) return null; var a = y + '-' + p2(mo) + '-01', e = new Date(Date.UTC(+y, mo, 0)).toISOString().slice(0, 10); return [a, e]; };
    var yy = function (y) { return y.length === 2 ? '20' + y : y; };
    if (/^(aujourd'?hui|auj)$/.test(t)) return [now, now];
    if (t === 'hier') { var h = addD(now, -1); return [h, h]; }
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) return day(m[1], +m[2], +m[3]);
    if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})$/.exec(t))) return day(yy(m[3]), +m[2], +m[1]);
    if ((m = /^(\d{1,2})\/(\d{1,2})$/.exec(t))) return day(Y, +m[2], +m[1]);
    if ((m = /^(\d{1,2})[\/.-](\d{4})$/.exec(t))) return month(m[2], +m[1]);
    if ((m = /^(\d{1,2} )?([a-z]{3,9})\.?( \d{4})?$/.exec(t))) {
      var i = -1; MOIS.forEach(function (x, k) { if (i < 0 && x.indexOf(m[2]) === 0 && (m[2].length >= 3 || x === m[2])) i = k; });
      if (i < 0 || (m[2].length < 4 && !m[1] && !m[3] && ['dec', 'fev', 'oct', 'nov', 'jan', 'avr', 'aou', 'sep', 'mai'].indexOf(m[2]) < 0)) return null; var y2 = m[3] ? m[3].trim() : Y;
      return m[1] ? day(y2, i + 1, +m[1]) : month(y2, i + 1);
    }
    return null;
  }
  function dateFilter(id, key, redraw) {
    fz('su_df_' + key);
    var a = A(), esc = a.esc, inp = document.getElementById(id), box = inp && inp.closest('.search,.pg-in,.gs-in'); if (!box) return { on: function () { return false; }, ok: function () { return true; } };
    var old = box.querySelector('.df-flt'); if (old && old._df) return old._df;
    var sk = 'su_df_' + key, b = document.createElement('button'), menu = document.createElement('div');
    var get = function () { var x = null; try { x = JSON.parse(sessionStorage.getItem(sk) || 'null'); } catch (e) {} return x && x.p ? x : { p: 'tout' }; };
    var put = function (x) { try { sessionStorage.setItem(sk, JSON.stringify(x)); } catch (e) {} };
    var active = function () { var x = get(); return x.p !== 'tout' && (x.p !== 'perso' || !!(x.a || x.b)); };
    var paint = function () {
      var x = get(), on = active(), o = DP.filter(function (d) { return d[0] === x.p; })[0] || DP[0];
      var lab = !on ? '' : x.p === 'perso' ? frK(x.a) + ' → ' + frK(x.b) : o[2];
      b.innerHTML = CAL + (lab ? '<span>' + esc(lab) + '</span>' : '') + CHV; b.classList.toggle('on', on);
      b.setAttribute('aria-label', on ? 'Dates : ' + lab : 'Filtrer par date');
    };
    b.type = 'button'; b.className = 'gs-flt pf-flt df-flt'; b.setAttribute('aria-haspopup', 'true');
    menu.className = 'gs-menu pf-menu df-menu'; menu.hidden = true;
    box.appendChild(b); box.appendChild(menu); paint();
    var done = function (x) { put(x); menu.hidden = true; paint(); if (redraw) redraw(); };
    var open = function () {
      var x = get(), r = dRange(x);
      menu.innerHTML = DP.map(function (d) { return '<button type="button" data-dp="' + d[0] + '"' + (d[0] === x.p ? ' class="on"' : '') + '>' + esc(d[1]) + (d[0] === x.p ? '<span>✓</span>' : '') + '</button>'; }).join('') +
        '<div class="df-perso"' + (x.p === 'perso' ? '' : ' hidden') + '><label>Du <input type="date" class="input" data-da value="' + esc(r[0]) + '"></label><label>Au <input type="date" class="input" data-db value="' + esc(r[1]) + '"></label><button type="button" class="btn sm" data-dok>Voir</button></div>' +
        '<div class="df-tip">Vous pouvez aussi écrire une date dans la case : 04/12/2026, 4/12, 12/2026, décembre 2026, hier…</div>';
      menu.hidden = false;
    };
    b.onmousedown = function (e) { e.preventDefault(); };
    b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); if (!menu.hidden) { menu.hidden = true; return; } open(); };
    menu.onclick = function (e) {
      e.stopPropagation(); var t = e.target.closest('[data-dp],[data-dok]'); if (!t) { if (e.target.closest('input')) return; e.preventDefault(); return; } e.preventDefault();
      if (t.dataset.dp === 'perso') { var pp = menu.querySelector('.df-perso'); pp.hidden = false; var i1 = pp.querySelector('[data-da]'); if (!i1.value) { var r = dRange({ p: 'm' }); i1.value = r[0]; pp.querySelector('[data-db]').value = r[1]; } return; }
      if (t.dataset.dp) return done({ p: t.dataset.dp });
      var da = menu.querySelector('[data-da]').value, db = menu.querySelector('[data-db]').value;
      if (da && db && da > db) { var z = da; da = db; db = z; }
      done(da || db ? { p: 'perso', a: da, b: db } : { p: 'tout' });
    };
    if (!pfBound) { pfBound = true; document.addEventListener('pointerdown', function (e) { document.querySelectorAll('.pf-menu').forEach(function (m) { if (!m.hidden && !m.parentNode.contains(e.target)) m.hidden = true; }); }, true); }
    var api = {
      on: active,
      range: function () { return active() ? dRange(get()) : ['', '']; },
      ok: function (v) { return dateOk(key, v); }
    };
    b._df = api; return api;
  }

  window.SU_FIND = { loadPdfJs: loadPdfJs, printTicket: printTicket, ticketBtn: ticketBtn, canCancel: canCancel, cancelInv: cancelInv, printPdf: printPdf, pairTo: pairTo, pairInfo: pairInfo, pairSend: pairSend, viewPdf: viewPdf, html: html, bind: bind, cats: cats, saleSheet: saleSheet, oldSheet: oldSheet, docBar: docBar, bindDocBar: bindDocBar, pageFilter: pageFilter, dateFilter: dateFilter, dateOk: dateOk, qDate: qDate, inR: inR, dkey: dkey, toTop: toTop, oldPdf: oldPdf };
})();
