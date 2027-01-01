/* Gestion SU — Page d'accueil du gérant : copie du tableau de bord de l'ancien logiciel (saau.seneges.com).
   Mêmes cases, mêmes périodes, même méthode de calcul :
   - Profit = ventes − prix d'achat des pièces vendues (premier entré, premier sorti) − dépenses. Les retours ne sont pas retirés.
   - Ventes dues = ce qui reste à payer sur les ventes de la période.
   Chaque chiffre = ancien logiciel (recopié jour par jour jusqu'au jour du passage) + nouveau logiciel (calculé tout seul).
   Toucher une case montre d'où vient le chiffre (traçabilité). Réservé aux propriétaires. */
(function () {
  'use strict';
  var GROS = null, GROS_L = 0; /* prix de gros des fiches recopiées, par référence */
  function A() { return window.SU; }
  /* Vue limitée (responsable agro) : même décor, seulement ses chiffres. */
  function SC() { var a = A(); return !!(a && a.agroOnly && a.agroOnly()); }
  var DK = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' });
  function key(d) { return DK.format(d); }
  function addDays(k, n) { var d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function fr(k) { return k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4); }
  function ms(v) { var T = A().toDate; if (!v) return 0; if (typeof v === 'number') return v; var d = T(v); return d ? d.getTime() : 0; }
  /* L'heure de la facture, heure de Dakar (le propriétaire, 18/12/2026 : « il faut afficher l'heure de la facturation », v862). */
  var HM = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit', hour12: false });
  function hm(v) { var t = ms(v); return t ? HM.format(new Date(t)).replace(/[^\d:]/g, '') : ''; }
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var st = { p: '7', from: '', to: '', site: '' }, D = null, DAt = 0, last = null;
  /* La période choisie reste la même pendant la session (même après un rechargement) ; à la prochaine ouverture : 7 jours, comme l'ancien. */
  try { var sp = JSON.parse(sessionStorage.getItem('su_db_per') || 'null'); if (sp && sp.p) { st.p = sp.p; st.from = sp.from || ''; st.to = sp.to || ''; } } catch (e) {}
  function savePer() { try { sessionStorage.setItem('su_db_per', JSON.stringify({ p: st.p, from: st.from, to: st.to })); } catch (e) {} }
  /* Cases du haut, rangées comme l'ancien logiciel. Couleurs logiques : violet = ventes, bleu = achats,
     orange = argent à encaisser ou rendu au client, rose = retour au fournisseur, gris = factures, vert = profit. */
  var SV = function (d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  var TI = {
    cart: SV('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M3 4h2l2.4 11h11.2L21 8H6.2"/>'),
    bag: SV('<path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'),
    back: SV('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
    loop: SV('<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/>'),
    coin: SV('<circle cx="12" cy="12" r="9"/><path d="M15 9.5c0-1.4-1.3-2.5-3-2.5s-3 1-3 2.3c0 3 6 1.7 6 4.7 0 1.3-1.3 2.5-3 2.5s-3-1.1-3-2.5M12 5.5v1.5M12 17v1.5"/>'),
    wallet: SV('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><path d="M16 14h2"/>'),
    file: SV('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
    trend: SV('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>')
  };
  var TILES = [
    ['v', 'Ventes', 'cart', '#edf9eb', '#50c23f'], ['a', 'Achats', 'bag', '#eaf8e7', '#46ad36'],
    ['rv', 'Retour des ventes', 'back', '#fae1e0', '#b4221d'], ['ra', 'Retour des achats', 'loop', '#ebf8e9', '#49b338'],
    ['dv', 'Ventes dues', 'coin', '#fae1e0', '#b4221d'], ['da', 'Restant dû sur achats', 'wallet', '#eaf8e7', '#46ad36'],
    ['f', 'Factures', 'file', '#edf1ec', '#4b5563'], ['p', 'Profit', 'trend', '#e2f4e0', '#23812a']
  ];
  var PAYN = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', cheque: 'Chèque', echange: 'Échange', Cash: 'Espèces', 'Credit Card': 'Carte bancaire', Check: 'Chèque', TPE: 'TPE', 'Western Union': 'Western Union', 'bank transfer': 'Virement', other: 'Autre', Wallet: 'Wallet' };
  /* Un seul nom par moyen de paiement, quelle que soit l'écriture (WAVE, Wave, wave…). */
  var PMK = { especes: 'Espèces', 'espèces': 'Espèces', cash: 'Espèces', wave: 'Wave', om: 'Orange Money', 'orange money': 'Orange Money', orangemoney: 'Orange Money', 'orange-money': 'Orange Money', cheque: 'Chèque', 'chèque': 'Chèque', check: 'Chèque', virement: 'Virement', 'bank transfer': 'Virement', banque: 'Virement', other: 'Autre', autre: 'Autre', 'credit card': 'Carte bancaire', 'carte bancaire': 'Carte bancaire', tpe: 'TPE', echange: 'Échange', 'échange': 'Échange', wallet: 'Wallet', 'western union': 'Western Union' };
  function pmName(n) { var r = String(n || '').trim(); if (!r) return 'Espèces'; return PMK[r.toLowerCase()] || PAYN[r] || r; }
  function lastMonth(t) { var y = +t.slice(0, 4), m = +t.slice(5, 7) - 1; if (m < 1) { m = 12; y--; } var mm = (m < 10 ? '0' : '') + m, last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return [y + '-' + mm + '-01', y + '-' + mm + '-' + last]; }
  function range() {
    var t = key(new Date());
    if (st.p === 'jour') return [t, t];
    if (st.p === '7') return [addDays(t, -6), t];
    if (st.p === '30') return [addDays(t, -29), t];
    if (st.p === 'mtd') return [t.slice(0, 8) + '01', t];
    if (st.p === 'pm') return lastMonth(t);
    if (st.p === 'ytd') return [t.slice(0, 4) + '-01-01', t];
    if (st.p === 'perso' && st.from && st.to) return st.from <= st.to ? [st.from, st.to] : [st.to, st.from];
    return [addDays(t, -6), t];
  }
  /* Rapide (demande du propriétaire, 12/12/2026) : les chiffres gardés dans l'appareil s'affichent tout de suite ; si le serveur a du nouveau,
     le tableau de bord se redessine tout seul quelques secondes après (fresh()). */
  var LASTEL = null, FRT = 0;
  function fresh() { clearTimeout(FRT); FRT = setTimeout(function () { DAt = 0; if (!LASTEL || !LASTEL.isConnected) return; if (document.querySelector('.sheet-bg')) return fresh(); /* une fenêtre est ouverte : on attend qu'elle se ferme */ render(LASTEL); }, 800); }
  function fget(q) { var a = A(); return a.fastGet ? a.fastGet(q, fresh) : q.get(); }
  /* Une vente, un paiement, une dépense ou un retour change, ici ou sur un autre appareil (salesWatch() de app.js, v887) : les chiffres se refont tout seuls. */
  window.addEventListener('su-facture', function () { DAt = 0; fresh(); });
  function all(q) { return fget(q).then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { return []; }); }
  function one(ref) { return fget(ref).then(function (d) { return d.exists ? d.data() : null; }).catch(function () { return null; }); }

  /* Tout ce qu'il faut, lu une fois (gardé 2 minutes ; « Actualiser » relit). */
  function load(force) {
    if (D && !force && Date.now() - DAt < 120e3) return Promise.resolve(D);
    var db = A().db, O = db.collection('ownerData');
    /* Facture annulée : ses paiements ne comptent plus (demande du propriétaire, 13/12/2026). */
    function payOk(pays, sales) { var x = {}; sales.forEach(function (s) { if (s.status === 'annulee') x[s.id] = 1; }); return pays.filter(function (p) { return !p.off && !(p.saleId && x[p.saleId]) && !(p.toSale && x[p.toSale]); }); } /* toSale : avoir dépensé sur une facture annulée ensuite (v934) */
    if (SC()) return Promise.all([all(db.collection('sales').where('act', '==', 'agro')), all(db.collection('payments').where('act', '==', 'agro')), all(db.collection('expenses').where('act', '==', 'agro')), all(SU_DATA.products)]).then(function (r) {
      /* Responsable agro : le même tableau de bord, avec seulement ce qu'il a le droit de voir (Saloum Agro). */
      D = { meta: {}, days: {}, sales: r[0].filter(function (s) { return !s.legacy && s.status !== 'annulee'; }), legacy: [], payments: payOk(r[1], r[0]), returns: [], purchases: [], legacyPur: [], spay: [],
        expenses: r[2].filter(function (x) { return x.status !== 'annulee' && !x.legacy; }), products: r[3].filter(function (p) { return !p.hasVariants && window.SU_IS_AGRO(p.cat); }), allProducts: r[3].filter(function (p) { return window.SU_IS_AGRO(p.cat); }), priv: [], opening: [], wh: null, ld: {} };
      fifo(D); DAt = Date.now(); return D;
    });
    return one(O.doc('legacy-meta')).then(function (meta) {
      var years = (meta && meta.years) || [];
      return Promise.all([
        Promise.all(years.map(function (y) { return one(O.doc('legacy-' + y)); })), one(O.doc('legacyStats')),
        all(db.collection('sales').where('day', '>=', '2020-01-01')), all(db.collection('payments')), all(db.collection('returns')),
        all(db.collection('purchases')), all(db.collection('supplierPayments')), all(db.collection('expenses')),
        all(SU_DATA.products), all(SU_DATA.priv), all(SU_DATA.imports), one(O.doc('legacy-wh')).catch(function () { return null; }), window.SU_CORP ? window.SU_CORP.load().catch(function () { return null; }) : null, window.SU_PAY ? window.SU_PAY.load().catch(function () { return null; }) : null,
        all(db.collection('sales').where('pay', '==', 'credit'))
      ]).then(function (r) {
        var days = {};
        r[0].forEach(function (y) { if (y && y.days) Object.keys(y.days).forEach(function (k) { days[k] = y.days[k]; }); });
        if (!Object.keys(days).length && r[1] && r[1].days) days = r[1].days; // ancienne copie (sans les détails)
        D = { meta: meta || (r[1] ? { upTo: r[1].upTo } : {}), days: days, sales: r[2].filter(function (s) { return !s.legacy && s.status !== 'annulee'; }), legacy: (r[14] || []).filter(function (s) { return s.legacy && s.status !== 'annulee'; }).map(function (s) { s.day = s.oldAt ? key(new Date(s.oldAt)) : s.day; return s; }), payments: payOk(r[3], r[2]), returns: r[4].filter(function (x) { return (!window.SU_RET_OK || window.SU_RET_OK(x)); }) /* retour pas encore confirmé ou annulé : ne compte pas (v840) */,
          purchases: r[5].filter(function (p) { return !/^saau-/.test(p.id) && p.status !== 'annulee'; }), legacyPur: r[5].filter(function (p) { return /^saau-/.test(p.id) && p.status !== 'annulee'; }), spay: r[6], expenses: r[7].filter(function (x) { return x.status !== 'annulee' && !x.legacy; }).concat(r[12] ? window.SU_CORP.expenses(r[12]) : []).concat(r[13] ? window.SU_PAY.expenses(r[13]) : []),
          products: r[8].filter(function (p) { return !p.hasVariants; }), allProducts: r[8], priv: r[9], opening: r[10], wh: r[11] || null, ld: {} };
        fifo(D); DAt = Date.now(); return D;
      });
    });
  }

  /* Prix d'achat des pièces vendues, « premier entré, premier sorti » (comme l'ancien logiciel).
     Lots : stock repris de l'ancien logiciel (à son prix d'achat), puis chaque réception fournisseur, dans l'ordre.
     Chaque vente prend dans le lot le plus ancien. Main d'œuvre et diagnostic : coût 0. */
  function fifo(D) {
    var cost = {}, svc = {}, lots = {}, ev = [], pmap = D.privMap = {}, names = {}, own = {};
    D.priv.forEach(function (p) { pmap[p.id] = p; cost[p.id] = p.openCost != null ? p.openCost : (p.cost || 0); });
    D.products.forEach(function (p) { names[p.id] = p.name; if (p.own) own[p.id] = 1; }); D.own = own;
    D.products.forEach(function (p) { if (p.unit === 'service') svc[p.id] = 1; }); D.svc = svc;
    D.opening.forEach(function (m) { if (m.delta > 0) ev.push({ t: ms(m.at), add: { pid: m.productId, q: m.delta, c: cost[m.productId] || 0 } }); });
    D.purchases.forEach(function (p) { if (p.status !== 'recue' && !p.receivedAt) return; (p.items || []).forEach(function (it) { ev.push({ t: p.receivedAt || p.createdAt || 0, add: { pid: it.pid, q: it.qty || 0, c: it.cost || 0 } }); }); });
    D.sales.forEach(function (s) { ev.push({ t: ms(s.at) || new Date(s.day + 'T12:00:00Z').getTime(), sale: s }); });
    ev.sort(function (x, y) { return x.t - y.t || (x.add ? -1 : 1); });
    var lastCost = {};
    ev.forEach(function (e) {
      if (e.add) { (lots[e.add.pid] = lots[e.add.pid] || []).push({ q: e.add.q, c: e.add.c }); lastCost[e.add.pid] = e.add.c; return; }
      var s = e.sale, c = 0, det = [], extra = 0, unk = 0, free = 0;
      (s.items || []).forEach(function (i) {
        if (!i.pid) return; // main d'œuvre et diagnostic de l'atelier
        if (svc[i.pid]) {
          /* Ancien calcul : coût 0. Bénéfice réel : si c'est une pièce, son prix d'achat (ou une estimation s'il manque). */
          var pp = pmap[i.pid] || {}; if (isLabor(i.name || names[i.pid], pp.kind)) return; if (pp.noCost && !(pp.cost > 0)) { free += Math.round((i.qty || 0) * (i.price || 0)); return; }
          if (pp.cost > 0) extra += (i.qty || 0) * pp.cost; else unk += Math.round((i.qty || 0) * (i.price || 0));
          return;
        }
        var need = i.qty || 0, L = lots[i.pid] || [], got = 0;
        while (need > 1e-9 && L.length) { var l = L[0], take = Math.min(need, l.q); got += take * l.c; l.q -= take; need -= take; if (l.q <= 1e-9) L.shift(); }
        if (need > 1e-9) got += need * (lastCost[i.pid] != null ? lastCost[i.pid] : (cost[i.pid] || 0)); // plus de lot : dernier prix connu
        if (!got && !((pmap[i.pid] || {}).cost > 0)) { var vl = Math.round((i.qty || 0) * (i.price || 0)); if (zeroOk(i.pid, i.name || names[i.pid])) free += vl; else unk += vl; } // sans prix d'achat : normal (0 F), ou prix oublié (estimé)
        c += got; det.push(i.name + ' : ' + A().fmt(Math.round(got)) + ' F');
      });
      s._cost = Math.round(c); s._costDet = det; s._extra = Math.round(extra); s._unk = unk; s._free = free;
    });
  }

  /* Vraie main d'œuvre (pas de prix d'achat) ou pièce ? Le gérant peut corriger chaque produit (productsPrivate.kind). */
  var LABOR = /main\s*d.?\s*(oe|œ)uvre|diagnostic|programmation|codage|lavage|r[ée]vision|vidange/i;
  function isLabor(name, kind) { return kind ? kind === 'service' : LABOR.test(String(name || '')); }
  /* Sans prix d'achat, et c'est normal (demande du propriétaire, 15/12/2026, v815) : notre production (ses frais sont dans Dépenses),
     les services, et les produits marqués « Sans prix d'achat » (productsPrivate.noCost ; un prix d'achat écrit plus tard reprend la main). */
  var SERV = /^\s*(main\s*d.?\s*(oe|œ)uvre|diagnostic|programmation|codage|lavage)/i;
  function zeroOk(pid, name) { var pp = D.privMap[pid] || {}; return !(pp.cost > 0) && !!(pp.noCost || pp.kind === 'service' || (D.own || {})[pid] || (!pp.kind && SERV.test(String(name || '')))); }
  function costOf(pid) { var p = D.privMap[pid]; return p ? (p.cost || 0) : 0; }
  function siteOk(s) { return !st.site || (s.site || '') === st.site; }
  /* Ancien logiciel, entrepôt par entrepôt : les deux petits entrepôts ont été recopiés à part (legacy-wh) ;
     l'entrepôt principal = le total moins ces deux-là, jour par jour. « old:3 » = un entrepôt qui n'existe que dans l'ancien logiciel. */
  function legacyDays() {
    if (!st.site) return D.days;
    if (D.ld[st.site]) return D.ld[st.site];
    var W = D.wh, out = {};
    if (!W || !W.wh) return (D.ld[st.site] = out);
    var m = /^old:(.+)$/.exec(st.site), byName = Object.keys(W.wh).filter(function (id) { return W.wh[id].name === st.site; })[0];
    if (m || byName) return (D.ld[st.site] = (W.wh[m ? m[1] : byName] || {}).days || {});
    if (!W.main || W.main.site !== st.site) return (D.ld[st.site] = out);
    var others = Object.keys(W.wh).map(function (id) { return W.wh[id].days || {}; }), NUM = ['v', 'a', 'rv', 'ra', 'dv', 'da', 'f', 'p', 'c', 'x', 'ps', 'pr'];
    Object.keys(D.days).forEach(function (k) {
      var x = D.days[k], subs = others.map(function (o) { return o[k]; }).filter(Boolean);
      if (!subs.length) { out[k] = x; return; }
      var y = { pm: {}, cu: {}, pd: {} };
      NUM.forEach(function (c) { var v = +x[c] || 0; subs.forEach(function (z) { v -= +z[c] || 0; }); y[c] = Math.abs(v) < 0.01 ? 0 : v; });
      Object.keys(x.pm || {}).forEach(function (n) { var v = x.pm[n]; subs.forEach(function (z) { v -= (z.pm || {})[n] || 0; }); if (v > 0.01) y.pm[n] = v; });
      ['cu', 'pd'].forEach(function (g) { Object.keys(x[g] || {}).forEach(function (n) { var v = x[g][n].slice(); subs.forEach(function (z) { var q = (z[g] || {})[n]; if (q) v = v.map(function (a0, i) { return a0 - (q[i] || 0); }); }); if (v[0] > 0.001 || v[v.length - 1] > 0.01) y[g][n] = v; }); });
      out[k] = y;
    });
    return (D.ld[st.site] = out);
  }
  function whName(v) { var m = /^old:(.+)$/.exec(v || ''); return m ? (((D && D.wh && D.wh.wh) || {})[m[1]] || {}).name || 'Ancien entrepôt' : v; }
  function oldName(code) { return ((D.meta.names || {})[code] || ((D.wh || {}).names || {})[code] || code); }
  /* Calcul d'une période : ancien (jours recopiés) + nouveau. */
  function compute(f, t) {
    var a = A(), up = D.meta.upTo || '', inR = function (k) { return k && k >= f && k <= t; };
    var o = { v: 0, a: 0, rv: 0, ra: 0, dv: 0, da: 0, f: 0, p: 0, O: { v: 0, a: 0, rv: 0, ra: 0, dv: 0, da: 0, f: 0, p: 0 }, M: {}, L: { v: [], a: [], rv: [], ra: [], dv: [], da: [], f: [], p: [] },
      day: {}, pm: {}, cu: {}, pd: {}, legacyIn: false };
    var bump = function (k, c, v) { var d = o.day[k] = o.day[k] || { v: 0, a: 0, ps: 0, pr: 0 }; d[c] += v; };
    /* Ancien logiciel (tous les entrepôts, ou l'entrepôt choisi). */
    var LD = legacyDays();
    Object.keys(LD).forEach(function (k) {
      if (!inR(k)) return; var x = LD[k], m = k.slice(0, 7), M = o.M[m] = o.M[m] || { v: 0, a: 0, rv: 0, ra: 0, dv: 0, da: 0, f: 0, p: 0, n: 0 }; o.legacyIn = true;
      ['v', 'a', 'rv', 'ra', 'dv', 'da', 'f', 'p'].forEach(function (c) { if (!st.site && ((c === 'dv' && D.legacy && D.legacy.length) || (c === 'da' && D.legacyPur && D.legacyPur.length))) return; var v = +x[c] || 0; o.O[c] += v; M[c] += v; }); M.n++;
      bump(k, 'v', +x.v || 0); bump(k, 'a', +x.a || 0); bump(k, 'ps', +x.ps || 0); bump(k, 'pr', +x.pr || 0);
      if (x.pm) Object.keys(x.pm).forEach(function (n) { var nn = pmName(n); o.pm[nn] = (o.pm[nn] || 0) + x.pm[n]; });
      if (x.cu) Object.keys(x.cu).forEach(function (n) { var nn = n === 'walk-in-customer' ? 'Client au comptoir' : n, c = o.cu[nn] = o.cu[nn] || [0, 0]; c[0] += x.cu[n][0]; c[1] += x.cu[n][1]; });
      if (x.pd) Object.keys(x.pd).forEach(function (code) { var nm = String(oldName(code)).trim().toUpperCase(), c = o.pd[nm] = o.pd[nm] || [0, 0, 0]; c[0] += x.pd[code][0]; c[1] += x.pd[code][1]; c[2] += x.pd[code][2]; });
    });
    /* Nouveau logiciel. */
    var paid = {}, avoir = {};
    D.payments.forEach(function (p) { paid[p.saleId] = (paid[p.saleId] || 0) + (p.amount || 0); });
    D.returns.forEach(function (x) { if (x.refundMode === 'avoir') avoir[x.saleId] = (avoir[x.saleId] || 0) + (x.amount || 0); });
    /* Règle : on respecte ce qui est enregistré. Une facture de l'ancien logiciel payée ensuite dans le nouveau
       n'est plus due : on retire de « Ventes dues » ce qui a été encaissé depuis (même calcul que la page Clients). */
    /* Sans filtre d'entrepôt : « Ventes dues » de l'ancien logiciel = facture par facture, exactement comme la page Clients
       (reste = montant dû à la reprise − ce qui a été payé depuis ; jamais en dessous de 0). Les deux chiffres sont donc toujours les mêmes. */
    (D.legacy || []).forEach(function (s) {
      if (!inR(s.day)) return;
      var got = (paid[s.id] || 0) + (avoir[s.id] || 0), M = o.M[String(s.day).slice(0, 7)];
      if (!st.site) { var left = Math.max(0, (s.total || 0) - got); o.O.dv += left; if (M) M.dv += left; return; }
      if (!siteOk(s)) return;
      var cut = Math.min(got, s.total || 0); if (cut > 0) { o.O.dv -= cut; if (M) M.dv -= cut; }
    });
    var N = { v: 0, a: 0, rv: 0, ra: 0, dv: 0, da: 0, f: 0, p: 0 };
    D.sales.forEach(function (s) {
      if (!inR(s.day) || !siteOk(s)) return;
      var tot = s.total || 0, who = (s.client && s.client.name) || 'Client au comptoir', row = { no: s.no, d: s.day, h: hm(s.at), who: who, k: s.clientKey || '', sid: s.id };
      N.v += tot; N.f++; N.p += tot - (s._cost || 0);
      o.L.v.push(Object.assign({ m: tot }, row)); o.L.f.push(Object.assign({ m: 1, mt: tot }, row));
      o.L.p.push(Object.assign({ m: tot - (s._cost || 0), x: 'vente ' + a.fmt(tot) + ' F − achat ' + a.fmt(s._cost || 0) + ' F' + (s._costDet && s._costDet.length ? ' (' + s._costDet.join(', ') + ')' : '') }, row));
      bump(s.day, 'v', tot);
      if (s.pay === 'credit') { var left = Math.max(0, tot - (paid[s.id] || 0) - (avoir[s.id] || 0)); if (left > 0) { N.dv += left; o.L.dv.push(Object.assign({ m: left, x: 'payé ' + a.fmt(paid[s.id] || 0) + ' F' }, row)); } }
      else { o.pm[pmName(s.pay)] = (o.pm[pmName(s.pay)] || 0) + tot; bump(s.day, 'pr', tot); }
      var c = o.cu[who] = o.cu[who] || [0, 0]; c[0]++; c[1] += tot;
      var seen = {}; (s.items || []).forEach(function (i) { var nm = String(i.name || '').trim().toUpperCase(), p = o.pd[nm] = o.pd[nm] || [0, 0, 0]; if (!seen[nm]) { p[0]++; seen[nm] = 1; } p[1] += i.qty || 0; p[2] += Math.round((i.qty || 0) * (i.price || 0)); });
    });
    D.payments.forEach(function (p) { if (p.rend) return; /* avoir rendu en argent (v995) : le retour est déjà compté dans « Retour des ventes », comme un remboursement confirmé */ var k = key(new Date(ms(p.at))); if (!inR(k)) return; var nn = pmName(p.mode); o.pm[nn] = (o.pm[nn] || 0) + (p.amount || 0); bump(k, 'pr', p.amount || 0); });
    D.returns.forEach(function (x) {
      var k = key(new Date(ms(x.at))); if (!inR(k)) return;
      N.rv += x.amount || 0; o.L.rv.push({ no: x.no || x.saleNo || 'Retour', d: k, h: hm(x.at), who: x.clientName || (x.client && x.client.name) || '', k: x.clientKey || '', m: x.amount || 0, ret: x.id || '', x: ['facture ' + (x.saleNo || ''), x.items && window.SU_CLIENTS && window.SU_CLIENTS.retWhat ? window.SU_CLIENTS.retWhat(x) : '', x.reason || ''].filter(Boolean).join(' · ') }); /* les pièces exactes et la facture (16/12/2026) */
    });
    D.expenses.forEach(function (x) {
      var k = x.date || key(new Date(ms(x.at))); if (!inR(k) || st.site) return;
      N.p -= x.amount || 0; o.L.p.push({ no: 'Dépense', d: k, who: (((window.SU_PURCH || {}).EXP || {})[x.cat] || x.cat || '') + (x.note ? ' · ' + x.note : ''), m: -(x.amount || 0) });
    });
    var spaid = window.SU_SPAID ? window.SU_SPAID(D.spay, D.purchases).paid : {}; D.spay.forEach(function (p) { if (!window.SU_SPAID) spaid[p.purchaseId] = (spaid[p.purchaseId] || 0) + (p.amount || 0); var k = key(new Date(ms(p.at))); if (inR(k)) bump(k, 'ps', p.amount || 0); }); /* avances sur commande comprises (13/12/2026) */
    /* Même règle pour les achats de l'ancien logiciel : « Restant dû sur achats » = achat par achat, comme la page Achats
       (montant − avoir − déjà payé avant − payé depuis dans le nouveau logiciel). */
    if (!st.site) (D.legacyPur || []).forEach(function (p) {
      var d = p.date || (p.createdAt ? key(new Date(p.createdAt)) : ''); if (!inR(d)) return;
      var left = Math.max(0, (p.total || 0) - (p.avoir || 0) - (spaid[p.id] || 0) - (p.oldPaid || 0)), M = o.M[d.slice(0, 7)];
      o.O.da += left; if (M) M.da += left;
    });
    D.purchases.forEach(function (p) {
      var d = p.date || (p.createdAt ? key(new Date(p.createdAt)) : ''); if (!inR(d) || !siteOk(p)) return;
      var row = { no: p.no, d: d, who: p.supplierName || '', pid: p.id };
      N.a += p.total || 0; o.L.a.push(Object.assign({ m: p.total || 0 }, row)); bump(d, 'a', p.total || 0);
      if (p.avoir) { N.ra += p.avoir; o.L.ra.push(Object.assign({ m: p.avoir }, row)); }
      var left = Math.max(0, (p.total || 0) - (p.avoir || 0) - (spaid[p.id] || 0) - (p.oldPaid || 0)); if (left > 0) { N.da += left; o.L.da.push(Object.assign({ m: left }, row)); }
    });
    /* Le profit de l'ancien logiciel ne s'additionne pas exactement jour par jour (il recalcule ses lots sur la période) :
       pour chaque année ou mois entier, on reprend exactement le chiffre qu'il affiche ; le reste, jour par jour. */
    if (o.legacyIn) {
      var PM = D.meta.profitMonths || {}, PY = D.meta.profitYears || {}, PA = D.meta.profitAll, t2 = up && t > up ? up : t, k = f, tot = 0;
      var endOf = function (m) { var e = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10); return up && e > up ? up : e; };
      while (k <= t2) {
        var y = k.slice(0, 4), ye = y + '-12-31' > up && up ? up : y + '-12-31', m = k.slice(0, 7), me = endOf(m);
        if (!st.site && k === y + '-01-01' && t2 >= ye && PY[y] != null) { tot += PY[y]; Object.keys(o.M).forEach(function (mm) { if (mm.slice(0, 4) === y && PM[mm] != null) o.M[mm].p = PM[mm]; }); k = addDays(ye, 1); continue; }
        if (!st.site && k === m + '-01' && t2 >= me && PM[m] != null) { tot += PM[m]; if (o.M[m]) o.M[m].p = PM[m]; k = addDays(me, 1); continue; }
        tot += (LD[k] && +LD[k].p) || 0; k = addDays(k, 1);
      }
      /* Toute la période de l'ancien logiciel (du premier jour jusqu'au jour du passage) : son chiffre exact. */
      if (!st.site && PA && PA.p != null && f <= PA.from && t2 >= PA.to) tot = PA.p;
      o.O.p = tot;
    }
    o.N = N; ['v', 'a', 'rv', 'ra', 'dv', 'da', 'f', 'p'].forEach(function (c) { o[c] = o.O[c] + N[c]; });
    /* ---- Bénéfice réel ----
       Profit (ancien calcul) − prix d'achat des pièces que l'ancien logiciel comptait à 0 (enregistrées comme « service »)
       − marge rendue sur les retours. Si le prix d'achat d'une pièce manque, il est estimé avec le coût moyen de la période. */
    var Z = D.meta.zeroCost || {}, known = 0, unkSales = 0, costSum = 0, costBase = 0, miss = {}, free = 0, tva = 0;
    Object.keys(LD).forEach(function (k) {
      if (!inR(k)) return; var x = LD[k]; costSum += +x.c || 0; var zs = 0;
      if (x.pd) Object.keys(x.pd).forEach(function (code) {
        var z = Z[code]; if (!z) return; var q = x.pd[code], pid = 'sa-' + code, pp = D.privMap[pid] || {}; zs += q[2];
        if (isLabor(z[0], pp.kind)) return;
        if (pp.cost > 0) known += q[1] * pp.cost; // sinon : pièce reçue gratuitement (donnée par d'autres garagistes), coût 0 comme avant
      });
      costBase += (+x.v || 0) - zs;
    });
    D.sales.forEach(function (s2) { if (!inR(s2.day) || !siteOk(s2)) return; costSum += s2._cost || 0; costBase += s2.total || 0; known += s2._extra || 0; unkSales += s2._unk || 0; free += s2._free || 0; tva += Math.round(+((s2.sub || {}).tva) || 0);
      (s2.items || []).forEach(function (i) { var pp = D.privMap[i.pid] || {}; if (i.pid && !(pp.cost > 0) && !pp.noCost && !isLabor(i.name, pp.kind) && D.svc[i.pid]) { var m = miss[i.pid] = miss[i.pid] || { pid: i.pid, name: i.name, v: 0, q: 0 }; m.v += Math.round((i.qty || 0) * (i.price || 0)); m.q += i.qty || 0; } }); });
    var ratio = costBase > 0 ? Math.min(0.95, costSum / costBase) : 0.45;
    var est = Math.round(unkSales * ratio), retM = Math.round(o.rv * (1 - ratio));
    o.R = { p: o.p, known: Math.round(known), est: est, unkSales: unkSales, ratio: ratio, ret: retM, free: free, tva: tva, real: Math.round(o.p - known - est - retM - tva), miss: miss,
      paid: o.v - o.dv, due: o.dv };
    o.R.act = byAct(o, inR, ratio);
    o.up = up; return o;
  }

  /* Bénéfice de chaque activité (demande du propriétaire, 15/12/2026, v816) : le même calcul que le bénéfice réel, vente par vente.
     Les dépenses communes et les salaires ont leur ligne ; les jours d'avant (activité pas notée) aussi : le total est toujours le bénéfice réel. */
  function actOf(s) { return s.act === 'agro' ? 'agro' : s.company === 'SUNUS' ? 'suns' : 'auto'; }
  function byAct(o, inR, ratio) {
    var X = {}, sa = {}, g = function (k) { return X[k] = X[k] || { k: k, v: 0, c: 0, e: 0, pay: 0, r: 0, t: 0 }; };
    D.sales.forEach(function (s) { sa[s.id] = actOf(s); if (!inR(s.day) || !siteOk(s)) return; var x = g(actOf(s)); x.v += s.total || 0; x.c += (s._cost || 0) + (s._extra || 0) + (s._unk || 0) * ratio; x.t += Math.round(+((s.sub || {}).tva) || 0); });
    D.returns.forEach(function (r) { if (inR(key(new Date(ms(r.at))))) g(r.act === 'agro' ? 'agro' : sa[r.saleId] || 'auto').r += (r.amount || 0) * (1 - ratio); });
    if (!st.site) D.expenses.forEach(function (e) { if (!inR(e.date || key(new Date(ms(e.at))))) return; var x = g(/^(auto|suns|agro)$/.test(e.act) ? e.act : 'commun'); x.e += e.amount || 0; if (e.pay) x.pay += e.amount || 0; });
    var l = ['auto', 'suns', 'agro', 'commun'].filter(function (k) { return X[k]; }).map(function (k) { var x = X[k]; x.b = Math.round(x.v - x.c - x.e - x.r - x.t); return x; });
    var left = o.R.real - l.reduce(function (t, x) { return t + x.b; }, 0);
    if (o.legacyIn) l.push({ k: 'avant', b: left }); else if (l.length) l[0].b += left; /* écart d'arrondi seulement */
    return l;
  }

  function greet() { var h = parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Dakar', hour: '2-digit', hourCycle: 'h23' }).format(new Date()), 10); return h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir'; }
  function cfa(v) { return A().fmt(Math.round(v)) + ' F'; }
  function short(v) { v = Math.round(v); return Math.abs(v) >= 1e6 ? (Math.round(v / 1e5) / 10).toString().replace('.', ',') + ' M' : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + ' k' : String(v); }

  /* Graphiques simples, dessinés en SVG. */
  function buckets(f, t, day) {
    var n = Math.round((new Date(t) - new Date(f)) / 864e5) + 1, out = [];
    if (n <= 31) { for (var k = f; k <= t; k = addDays(k, 1)) out.push({ l: k.slice(8, 10) + '/' + k.slice(5, 7), d: day[k] || {} }); return out; }
    var M = {}; Object.keys(day).forEach(function (k) { if (k < f || k > t) return; var m = k.slice(0, 7), x = M[m] = M[m] || { v: 0, a: 0, ps: 0, pr: 0 }; ['v', 'a', 'ps', 'pr'].forEach(function (c) { x[c] += day[k][c] || 0; }); });
    for (var m = f.slice(0, 7); m <= t.slice(0, 7);) { out.push({ l: MOIS[+m.slice(5) - 1].slice(0, 4) + ' ' + m.slice(2, 4), d: M[m] || {} }); var y = +m.slice(0, 4), mm = +m.slice(5) + 1; if (mm > 12) { mm = 1; y++; } m = y + '-' + String(mm).padStart(2, '0'); }
    return out;
  }
  /* Échelle ronde comme l'ancien logiciel : 0, 500 000, 1 000 000… */
  function nice(m) { var st = m / 4, p = Math.pow(10, Math.floor(Math.log10(st || 1))), f = st / p; st = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; return st * 4; }
  function bars(B, k1, k2, c1, c2, n1, n2) {
    var W = 660, H = 200, P = 64, max = Math.max.apply(null, B.map(function (b) { return Math.max(b.d[k1] || 0, b.d[k2] || 0); })) || 1, w = (W - P) / B.length; max = nice(max);
    var g = ''; for (var i = 0; i <= 4; i++) { var y = 10 + (H - 40) * i / 4; g += '<line x1="' + P + '" x2="' + W + '" y1="' + y + '" y2="' + y + '" class="db-gl"/><text x="' + (P - 4) + '" y="' + (y + 3) + '" class="db-ax" text-anchor="end">' + A().fmt(Math.round(max * (4 - i) / 4)) + '</text>'; }
    var bw = Math.max(2, Math.min(18, w / 3));
    B.forEach(function (b, i) {
      var x = P + i * w + w / 2, h1 = (H - 40) * (b.d[k1] || 0) / max, h2 = (H - 40) * (b.d[k2] || 0) / max;
      g += '<rect x="' + (x - bw - 1) + '" y="' + (H - 30 - h1) + '" width="' + bw + '" height="' + h1 + '" rx="2" fill="' + c1 + '"><title>' + b.l + ' · ' + n1 + ' ' + A().fmt(Math.round(b.d[k1] || 0)) + ' F</title></rect>';
      g += '<rect x="' + (x + 1) + '" y="' + (H - 30 - h2) + '" width="' + bw + '" height="' + h2 + '" rx="2" fill="' + c2 + '"><title>' + b.l + ' · ' + n2 + ' ' + A().fmt(Math.round(b.d[k2] || 0)) + ' F</title></rect>';
      if (B.length <= 12 || i % Math.ceil(B.length / 10) === 0) g += '<text x="' + x + '" y="' + (H - 14) + '" class="db-ax" text-anchor="middle">' + b.l + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="db-svg" role="img" aria-label="' + n1 + ' et ' + n2 + '">' + g + '</svg><div class="db-lg"><span><i style="background:' + c1 + '"></i>' + n1 + '</span><span><i style="background:' + c2 + '"></i>' + n2 + '</span></div>';
  }
  function lines(B, k1, k2, c1, c2, n1, n2) {
    var W = 660, H = 200, P = 64, max = Math.max.apply(null, B.map(function (b) { return Math.max(b.d[k1] || 0, b.d[k2] || 0); })) || 1; max = nice(max); var w = B.length > 1 ? (W - P - 10) / (B.length - 1) : 0;
    var g = ''; for (var i = 0; i <= 4; i++) { var y = 10 + (H - 40) * i / 4; g += '<line x1="' + P + '" x2="' + W + '" y1="' + y + '" y2="' + y + '" class="db-gl"/><text x="' + (P - 4) + '" y="' + (y + 3) + '" class="db-ax" text-anchor="end">' + A().fmt(Math.round(max * (4 - i) / 4)) + '</text>'; }
    var pts = function (k) { return B.map(function (b, i) { return (P + 5 + i * w).toFixed(1) + ',' + (H - 30 - (H - 40) * (b.d[k] || 0) / max).toFixed(1); }).join(' '); };
    g += '<polyline points="' + pts(k1) + '" fill="none" stroke="' + c1 + '" stroke-width="2.5" stroke-linejoin="round"/><polyline points="' + pts(k2) + '" fill="none" stroke="' + c2 + '" stroke-width="2.5" stroke-linejoin="round"/>';
    B.forEach(function (b, i) { if (B.length <= 12 || i % Math.ceil(B.length / 10) === 0) g += '<text x="' + (P + 5 + i * w) + '" y="' + (H - 14) + '" class="db-ax" text-anchor="middle">' + b.l + '</text>'; });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="db-svg" role="img" aria-label="' + n1 + ' et ' + n2 + '">' + g + '</svg><div class="db-lg"><span><i style="background:' + c1 + '"></i>' + n1 + '</span><span><i style="background:' + c2 + '"></i>' + n2 + '</span></div>';
  }
  var PIE = ['#24561c', '#d6322c', '#5f9a53', '#e8857f', '#a9c9a0']; /* nuances des deux couleurs des sociétés */
  function donut(list, lab, pct) {
    var tot = list.reduce(function (s, x) { return s + x[1]; }, 0) || 1, a0 = -Math.PI / 2, g = '';
    list.forEach(function (x, i) {
      var a1 = a0 + 2 * Math.PI * x[1] / tot, big = a1 - a0 > Math.PI ? 1 : 0, R = 70, r = 42, cx = 90, cy = 90;
      var p = function (a, rr) { return (cx + rr * Math.cos(a)).toFixed(2) + ' ' + (cy + rr * Math.sin(a)).toFixed(2); };
      if (list.length === 1) g += '<circle cx="90" cy="90" r="56" fill="none" stroke="' + PIE[0] + '" stroke-width="28"/>';
      else g += '<path d="M' + p(a0, R) + ' A' + R + ' ' + R + ' 0 ' + big + ' 1 ' + p(a1, R) + ' L' + p(a1, r) + ' A' + r + ' ' + r + ' 0 ' + big + ' 0 ' + p(a0, r) + 'Z" fill="' + PIE[i] + '"><title>' + A().esc(x[0]) + ' : ' + x[1] + '</title></path>';
      a0 = a1;
    });
    return '<div class="db-pie"><svg viewBox="0 0 180 180" role="img" aria-label="' + (lab || 'Meilleurs clients') + '">' + g + '</svg><div class="db-lg col">' + list.map(function (x, i) { return '<span><i style="background:' + PIE[i] + '"></i>' + A().esc(x[0]) + ' <b>' + (pct === false ? A().fmt(x[1]) : Math.round(x[1] / tot * 100) + ' %') + '</b>' + (x[2] ? A().esc(x[2]) : '') + '</span>'; }).join('') + '</div></div>';
  }

  function render(el, force) {
    var a = A(), esc = a.esc, I = a.I || {}, S = a.S || {}; LASTEL = el;
    if (st.p === '30') st.p = '7'; /* « 30 jours » retiré : « Mois dernier » et « Autres dates » le remplacent */
    var T0 = key(new Date()), MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'], dd = function (k) { return k.slice(8, 10) + '/' + k.slice(5, 7); };
    /* Sous chaque choix, les dates qu'il couvre, pour ne pas se tromper (« Ce mois » le 1er du mois, c'est un seul jour). */
    var P = [['jour', 'Aujourd\'hui', dd(T0)], ['7', '7 jours', 'depuis le ' + dd(addDays(T0, -6))], ['mtd', 'Ce mois', 'depuis le ' + dd(T0.slice(0, 8) + '01')], ['pm', 'Mois dernier', dd(lastMonth(T0)[0]) + ' au ' + dd(lastMonth(T0)[1])], ['ytd', 'Cette année', 'depuis le 01/01'], ['perso', 'Autres dates', st.p === 'perso' && st.from && st.to ? dd(range()[0]) + ' au ' + dd(range()[1]) : 'à choisir']];
    var rg = range(), name = (S.owner && a.OWNERS && a.OWNERS[S.email] && a.OWNERS[S.email].name) || (a.myName ? a.myName() : '');
    var sites = (window.SU_SITES || []).filter(function (s) { return !/^tous/i.test(s); });
    el.innerHTML = '<div class="db">' +
      '<div class="db-top"><span class="db-logo"><img src="img/logo-su.png" alt="Logo Saloum Univers Services Groupe"></span><div><h1>' + greet() + ', ' + esc(window.SU_NOM ? window.SU_NOM(name) : name) + '</h1><div class="muted small">Chiffres réels de votre boutique · <span style="white-space:nowrap">du ' + fr(rg[0]) + ' au ' + fr(rg[1]) + '</span></div>' +
      '<div class="db-ctl"><div class="db-per">' + P.map(function (p) { return '<button class="' + (st.p === p[0] ? 'on' : '') + '" data-p="' + p[0] + '">' + p[1] + '<small>' + esc(p[2]) + '</small></button>'; }).join('') + '</div>' +
      '<select class="input db-wh" id="dbW" aria-label="Entrepôt"><option value="">Tous les entrepôts</option>' + sites.map(function (s) { return '<option value="' + esc(s) + '"' + (st.site === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + Object.keys((D && D.wh && D.wh.wh) || {}).filter(function (id) { return sites.indexOf(D.wh.wh[id].name) < 0; }).map(function (id) { var v = 'old:' + id; return '<option value="' + v + '"' + (st.site === v ? ' selected' : '') + '>' + esc(D.wh.wh[id].name) + '</option>'; }).join('') + '</select>' +
      '<button class="btn db-up" id="dbU">' + (I.refresh || '') + 'Actualiser</button></div></div>' +
      '<div class="db-alw"><div class="db-al2"><button type="button" class="db-alb" id="dbAlB" aria-expanded="false" aria-controls="dbAlP"><span class="db-alb-i">' + (I.bell || '') + '</span><span class="db-alb-t"><b id="dbAlN">…</b><span>Alertes</span><small id="dbAlS">Toucher pour ouvrir</small></span><span class="db-alb-c">' + CHV + '</span><span class="db-alb-n" id="dbAlNew" hidden></span></button>' + (window.SU_GARDE ? window.SU_GARDE.tcBtn() : '') + '</div>' + /* la boîte en deux : Alertes | Travail en cours */
      '<div class="db-alv" id="dbAlV" hidden></div><aside class="db-alp" id="dbAlP" aria-label="Alertes" hidden><div class="db-alp-h"><span class="db-alb-i">' + (I.bell || '') + '</span><b class="grow">Alertes</b><button type="button" class="icon-btn btn-fermer" id="dbAlX" aria-label="Fermer les alertes">Fermer</button></div><div class="db-alp-b" id="dbAlL"><div class="empty">Chargement…</div></div></aside></div></div>' +
      /* Bandeau rouge « un seul entrepôt » retiré (demande du propriétaire, 12/12/2026 : « cet avertissement aussi, on n'en veut pas ») : le nom de l'entrepôt reste écrit dans le choix au-dessus. */
      (st.p === 'perso' ? '<div class="grid2f db-dates"><label class="field"><span>Du</span><input class="input" type="date" id="dbF" value="' + esc(st.from || rg[0]) + '"></label><label class="field"><span>Au</span><input class="input" type="date" id="dbT" value="' + esc(st.to || rg[1]) + '"></label></div>' : '') +
      (SC() ? '' : '<div class="db-rw db-hero"><button class="db-t db-real-t" id="dbReal" aria-expanded="false" aria-controls="dbRealP"><span class="hr-a"><span class="hr-l">Bénéfice réel</span><b>…</b><span class="hr-s" id="dbRealS"></span></span><span class="hr-c" id="dbRealC"></span><span class="hr-g"><i class="hr-lg"></i><span class="db-rd">Voir le détail ' + CHV + '</span></span></button><div class="db-rp" id="dbRealP" hidden></div></div>') +
      '<div class="db-tiles' + (SC() ? '' : ' t7') + '">' + TILES.filter(function (x) { return x[0] !== 'p' && !(SC() && /^(a|ra|da)$/.test(x[0])); }).map(function (x) { return '<div class="db-rw"><button class="db-t" data-t="' + x[0] + '" aria-expanded="false"><span class="db-i" style="background:' + x[3] + ';color:' + x[4] + '">' + (TI[x[2]] || I[x[2]] || '') + '</span><span class="grow"><span class="db-l">' + x[1] + '</span><b>…</b></span><span class="db-tc">' + CHV + '</span></button><div class="db-rp db-rp-g" hidden></div></div>'; }).join('') +
      '</div>' +
      '<div class="db-row"><div class="card db-c w2"><div class="card-h">Ventes et achats</div><div id="dbVA" class="db-b"><div class="empty">Chargement…</div></div></div>' +
      '<div class="card db-c"><div class="card-h">Produits les plus vendus</div><div id="dbTp" class="db-b"></div></div></div>' +
      '<div class="db-row"><div class="card db-c w2"><div class="card-h">Paiements envoyés et reçus</div><div id="dbPay" class="db-b"></div></div>' +
      '<div class="card db-c"><div class="card-h">Meilleurs clients</div><div id="dbCu" class="db-b"></div></div></div>' +
      '<div class="card db-c" id="dbFix"></div>' +
      '<div class="db-row"><div class="card db-c"><div class="card-h">Argent reçu par mode de paiement</div><div id="dbPm" class="db-b"></div></div>' +
      '<div class="card db-c"><div class="card-h">Valeur du stock</div><div id="dbSv" class="db-b"></div></div></div>' +
      '<div class="db-row"><div class="card db-c"><div class="card-h">Alerte stock <a href="#/stock">Voir tout</a></div><div id="dbSa" class="db-b"></div></div>' +
      '<div class="card db-c"><div class="card-h">Ventes récentes <a href="#/caisse/jour">Voir tout</a></div><div id="dbRs" class="db-scroll"></div></div></div>' +
      '</div>';
    el.querySelector('.db-per').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; st.p = b.dataset.p; savePer(); render(el); };
    /* Le choix en cours reste visible dans la rangée (sur téléphone, la rangée défile de côté). */
    (function () { var pr = el.querySelector('.db-per'), on = pr && pr.querySelector('button.on'); if (!on) return; var x = on.getBoundingClientRect().left - pr.getBoundingClientRect().left + pr.scrollLeft; pr.scrollLeft = Math.max(0, x - (pr.clientWidth - on.offsetWidth) / 2); })();
    el.querySelector('#dbW').onchange = function () { st.site = this.value; render(el); };
    var wa = el.querySelector('#dbWAll'); if (wa) wa.onclick = function () { st.site = ''; render(el); };
    el.querySelector('#dbU').onclick = function () { render(el, true); };
    var fi = el.querySelector('#dbF'), ti = el.querySelector('#dbT'); /* « Du » : la case s'appelait #d0efcb par erreur (couleur remplacée en v512), la période choisie ne marchait pas */
    if (fi) fi.onchange = ti.onchange = function () { st.from = fi.value; st.to = ti.value; savePer(); render(el); };
    var set = function (id, h) { var x = el.querySelector('#' + id); if (x) x.innerHTML = h; };
    load(force).then(function () {
      var wsel = el.querySelector('#dbW'); if (wsel && D.wh && D.wh.wh) Object.keys(D.wh.wh).forEach(function (id) { if (sites.indexOf(D.wh.wh[id].name) >= 0) return; var v = 'old:' + id; if ([].some.call(wsel.options, function (o) { return o.value === v; })) return; var o = document.createElement('option'); o.value = v; o.textContent = D.wh.wh[id].name + ''; if (st.site === v) o.selected = true; wsel.appendChild(o); });
      var o = compute(rg[0], rg[1]); last = { o: o, rg: rg };
      TILES.forEach(function (x) {
        var b = el.querySelector('[data-t="' + x[0] + '"] b'); if (!b) return;
        b.parentNode.parentNode.classList.toggle('db-z', !Math.round(o[x[0]] || 0)); b.textContent = x[0] === 'f' ? a.fmt(o.f) : (/^r[va]$/.test(x[0]) && o[x[0]] > 0 ? '− ' : '') + cfa(o[x[0]]); /* un retour retire de l'argent : écrit en moins (16/12/2026) */
      });
      el.querySelectorAll('[data-t]').forEach(function (b) { b.onclick = function () { detail(b.dataset.t); }; });
      var Rr = o.R, rb = el.querySelector('#dbReal'); if (rb) {
      hero(rb, o, rg);
      rb.onclick = function () { realDetail(); }; }
      if (SC()) { var fx = el.querySelector('#dbFix'); if (fx) fx.remove(); } else fixCard(el.querySelector('#dbFix'), o);
      alertBox(el);
      var B = buckets(rg[0], rg[1], o.day);
      set('dbVA', bars(B, 'v', 'a', '#24561c', '#d6322c', 'Ventes', 'Achats'));
      set('dbPay', lines(B, 'ps', 'pr', '#e5484d', '#18a971', 'Envoyé', 'Reçu'));
      /* Meilleurs clients : ceux qui ont acheté pour le plus d'argent sur la période (le client au comptoir n'est pas un client). */
      var cu = Object.keys(o.cu).filter(function (n) { return n !== 'Client au comptoir' && o.cu[n][1] > 0; }).map(function (n) { return [n, Math.round(o.cu[n][1])]; }).sort(function (x, y) { return y[1] - x[1]; }).slice(0, 5);
      set('dbCu', cu.length ? donut(cu, 'Meilleurs clients', false) : '<div class="empty">Aucune vente à un client nommé sur la période.</div>');
      var pmL = ['Espèces', 'Wave', 'Orange Money'].concat(Object.keys(o.pm).filter(function (n) { return ['Espèces', 'Wave', 'Orange Money'].indexOf(n) < 0; })), pmT = Object.keys(o.pm).reduce(function (s, n) { return s + o.pm[n]; }, 0) || 1;
      var PMC = { 'Espèces': '#4bb93a', Wave: '#51c33f', 'Orange Money': '#dd342e' };
      set('dbPm', pmL.map(function (n) { var v = o.pm[n] || 0, pc = Math.round(v / pmT * 100); return '<div class="db-pm"><span class="db-i" style="background:' + (PMC[n] || '#8a8f96') + ';color:#fff">' + (I.cash || '') + '</span><div class="grow"><div class="db-pmh"><span>' + esc(n) + '</span><b>' + cfa(v) + '</b></div><div class="db-bar"><i style="width:' + pc + '%;background:' + (PMC[n] || '#8a8f96') + '"></i></div></div><span class="muted small db-pc">' + pc + ' %</span></div>'; }).join(''));
      /* Stock : valeur et alertes (aujourd'hui, nouveau logiciel). */
      var cost = {}; D.priv.forEach(function (p) { cost[p.id] = p.cost || 0; });
      var sv = { c: 0, r: 0, g: 0, hasG: false }, alerts = [], V0 = window.SU_STOCKVAL ? window.SU_STOCKVAL(D.allProducts || D.products, cost, st.site) : { c: 0, r: 0 }; sv.c = V0.c; sv.r = V0.r; /* même calcul que la page d'une commande (17/12/2026) */
      /* Valeur du stock : toutes les fiches, comme l'ancien logiciel (terrains et parcelles compris), pour avoir le même chiffre. */
      (D.allProducts || D.products).forEach(function (p) {
        if (p.unit === 'service') return; var q = st.site ? (p.stock || {})[st.site] : p.qty; if (typeof q !== 'number') return;
        var pg = p.priceGros || (GROS && GROS[String(p.ref || '').toUpperCase()]) || 0;
        if (q > 0 && pg) { sv.hasG = true; sv.g += q * pg; } /* prix d'achat et de détail : SU_STOCKVAL, juste avant */
        if (p.hasVariants) return;
        var al = typeof p.alertAt === 'number' ? p.alertAt : (window.SU_DEFAULT_ALERT || 0);
        if (!window.SU_IS_RECENT(p)) return; Object.keys(p.stock || {}).forEach(function (s) { if (st.site && s !== st.site) return; var qq = p.stock[s]; if (typeof qq === 'number' && qq <= al && al > 0 && !(p.own && qq <= 0)) alerts.push({ p: p, s: s, q: qq, al: al }); });
      });
      set('dbSv', (SC() ? '' : '<div class="db-sv" style="--c:#6bcb5c;--b:#f3effd"><span class="db-i" style="background:#6bcb5c;color:#fff">' + (I.cash || '') + '</span><div><div class="small muted">Au prix d\'achat</div><b>' + cfa(sv.c) + '</b></div></div>') +
        '<div class="db-sv" style="--c:#4bb93a;--b:#f0faee"><span class="db-i" style="background:#4bb93a;color:#fff">' + (I.cart || '') + '</span><div><div class="small muted">Au prix de détail</div><b>' + cfa(sv.r) + '</b></div></div>' +
        (sv.hasG ? '<div class="db-sv" style="--c:#3e9b2f;--b:#eef7ea"><span class="db-i" style="background:#3e9b2f;color:#fff">' + (I.grid || '') + '</span><div><div class="small muted">Au prix de gros</div><b>' + cfa(sv.g) + '</b></div></div>' : ''));
      /* Prix de gros des fiches recopiées (comme l'ancien logiciel) : lus une seule fois, puis la case se remet à jour. */
      if (!GROS && !GROS_L) { GROS_L = 1; var odb = A().db.collection('ownerData'); Promise.all([odb.where(firebase.firestore.FieldPath.documentId(), '>=', 'old-ref-products-').where(firebase.firestore.FieldPath.documentId(), '<', 'old-ref-products-~').get(), odb.doc('old-ref-gros').get()]).then(function (rr) {
        /* Prix de gros : pièces simples (liste des produits) + pièces à variantes (old-ref-gros). Sans prix de gros : 0, comme l'ancien logiciel. */
        var m = {}; rr[0].forEach(function (d) { (d.data().list || []).forEach(function (r) { if (r.code && +r.wholesale_price) m[String(r.code).toUpperCase()] = +r.wholesale_price; }); });
        var vg = (rr[1].exists && rr[1].data().list) || {}; Object.keys(vg).forEach(function (k) { if (+vg[k]) m[String(k).toUpperCase()] = +vg[k]; });
        GROS = m;
        var g = 0; (D.allProducts || D.products).forEach(function (p) { if (p.unit === 'service') return; var q2 = st.site ? (p.stock || {})[st.site] : p.qty; var w = p.priceGros || m[String(p.ref || '').toUpperCase()]; if (typeof q2 === 'number' && q2 > 0 && w) g += q2 * w; });
        var box = document.getElementById('dbSv'); if (box && g && !box.querySelector('[data-gros]')) box.insertAdjacentHTML('beforeend', '<div class="db-sv" data-gros style="--c:#3e9b2f;--b:#eef7ea"><span class="db-i" style="background:#3e9b2f;color:#fff">' + (I.grid || '') + '</span><div><div class="small muted">Au prix de gros</div><b>' + cfa(g) + '</b></div></div>');
      }).catch(function () { GROS = {}; }); }
      alerts.sort(function (x, y) { return x.q / x.al - y.q / y.al; });
      set('dbSa', alerts.length ? alerts.slice(0, 5).map(function (x) { var pc = Math.min(100, Math.round(x.q / x.al * 100)); return '<a class="db-al" href="#/stock/' + encodeURIComponent(x.p.id) + '"><span class="db-i" style="background:#fdeaea;color:#d33">' + (I.bell || '') + '</span><div class="grow"><div class="db-pmh"><b class="ellipsis">' + esc(x.p.name) + '</b><b style="color:#d33">' + a.fmt(x.q) + ' / ' + a.fmt(x.al) + '</b></div><div class="small muted">' + esc(x.p.ref || '') + ' · ' + esc(x.s) + '</div><div class="db-bar"><i style="width:' + pc + '%;background:#e5484d"></i></div></div></a>'; }).join('') : '<div class="empty">Aucun produit sous le seuil d\'alerte.</div>');
      /* Produits les plus vendus : les pièces seulement (pas la main d'œuvre ni les travaux), classées par argent rapporté sur la période. */
      var NOTP = /main\s*d.?\s*(oe|œ)uvre|montage|r[ée]paration|programm?ation|diagnostic|codage|lavage|r[ée]vision|vidange|soud(ure|eur)|\bpose\b/i;
      /* Deux classements : « Les plus demandées » (quantité, d'abord) et « Rapportent le plus » (argent). */
      var tpAll = Object.keys(o.pd).filter(function (n) { return !NOTP.test(n) && o.pd[n][1] > 0; }).map(function (n) { return [n].concat(o.pd[n]); });
      var drawTp = function () {
        var byQ = st.tp !== 'm', vd = function (q) { return ' vendu' + (q > 1 ? 's' : ''); };
        var l = tpAll.slice().sort(byQ ? function (x, y) { return y[2] - x[2] || y[3] - x[3]; } : function (x, y) { return y[3] - x[3] || y[2] - x[2]; }).slice(0, 5);
        set('dbTp', '<div class="db-tog"><button class="chip' + (byQ ? ' on' : '') + '" data-tpm="q">Les plus demandées</button><button class="chip' + (byQ ? '' : ' on') + '" data-tpm="m">Rapportent le plus</button></div>' +
          (l.length ? donut(l.map(function (x) { var q = Math.round(x[2] * 100) / 100, m = Math.round(x[3]); return byQ ? [x[0], q, vd(q) + ' · ' + a.fmt(m) + ' F'] : [x[0], m, ' F · ' + a.fmt(q) + vd(q)]; }), 'Produits les plus vendus', false) : '<div class="empty">Aucune pièce vendue sur la période.</div>'));
        var bx = el.querySelector('#dbTp'); if (bx) bx.querySelectorAll('[data-tpm]').forEach(function (b) { b.onclick = function () { st.tp = b.dataset.tpm; drawTp(); }; });
      };
      drawTp();
      var paid = {}; D.payments.forEach(function (p) { paid[p.saleId] = (paid[p.saleId] || 0) + (p.amount || 0); });
      var rs = D.sales.filter(siteOk).slice().sort(function (x, y) { return ms(y.at) - ms(x.at); }).slice(0, 5);
      set('dbRs', rs.length ? '<table class="db-tb"><thead><tr><th>Référence</th><th>Client</th><th>Entrepôt</th><th>Statut</th><th class="r">Total</th><th class="r">Payé</th><th class="r">Dû</th></tr></thead><tbody>' + rs.map(function (s) {
        var tot = s.total || 0, pd = s.pay === 'credit' ? Math.min(tot, paid[s.id] || 0) : tot, due = tot - pd;
        return '<tr><td>' + esc(s.no || '') + '</td><td>' + esc((s.client && s.client.name) || 'Client au comptoir') + '</td><td>' + esc(s.site || '') + '</td><td><span class="badge">terminée</span></td><td class="r">' + cfa(tot) + '</td><td class="r">' + cfa(pd) + '</td><td class="r">' + cfa(due) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">Les ventes s\'afficheront ici.</div>');
    }).catch(function (e) { set('dbVA', '<div class="empty">Lecture impossible (' + esc(e && (e.code || e.message) || 'erreur') + ').</div>'); });
  }

  function o0legacy(x) { return x && x.o && x.o.legacyIn; }

  /* Les tuiles se déplient vers le bas, comme la boîte des alertes. Une seule ouverte à la fois ; un clic ailleurs ou Échap referme. */
  var panOv = null;
  /* Largeur du détail à droite sur ordinateur : du bord gauche de « Caisse » (barre du haut) jusqu'au bord droit (demande du propriétaire, 05/12/2026). */
  function sideW(min) { var c = document.querySelector('.topbar .tb-pos'), W = document.documentElement.clientWidth, r = c && c.offsetParent ? c.getBoundingClientRect() : null; return Math.round(r && r.left > 0 ? Math.max(min || 0, W - r.left) : Math.min(W * 0.5, Math.max(min || 0, 620))); }
  function closePanels(keep) {
    document.querySelectorAll('.db-rp').forEach(function (p) { if (p === keep || p.hidden) return; p.hidden = true; p.innerHTML = ''; var b = p.parentNode.querySelector('.db-t'); if (b) b.setAttribute('aria-expanded', 'false'); });
    if (!keep && panOv && window.SU_OVER) { var o = panOv; panOv = null; window.SU_OVER.done(o); }
    document.body.classList.toggle('db-rp-on', !!keep);
  }
  function togglePanel(B, P, html) {
    if (!B || !P) return;
    var open = P.hidden; closePanels(P);
    P.innerHTML = open ? html : ''; P.hidden = !open; B.setAttribute('aria-expanded', String(open));
    if (!open && panOv && window.SU_OVER) { var o0 = panOv; panOv = null; window.SU_OVER.done(o0); }
    document.body.classList.toggle('db-rp-on', open);
    if (open) {
      /* Sur téléphone : le détail prend tout l'écran, avec une croix ; la touche Retour le ferme. */
      var hd = P.querySelector('.db-rp-h'); if (hd && !hd.querySelector('.db-rp-x')) { var x = document.createElement('button'); x.type = 'button'; x.className = 'db-rp-x btn-fermer'; x.setAttribute('aria-label', 'Fermer'); x.textContent = 'Fermer'; x.onclick = function (e) { e.stopPropagation(); closePanels(); }; hd.appendChild(x); }
      if (!panOv && window.SU_OVER) panOv = window.SU_OVER.open(function () { panOv = null; closePanels(); });
      /* Le panneau s'aligne du côté où il a de la place. */
      var g = B.closest('.db-tiles'), gr = g ? g.getBoundingClientRect() : { left: 0, right: window.innerWidth }, br = B.getBoundingClientRect(), w = Math.max(br.width, 440);
      var toRight = br.left + w <= gr.right + 2; P.style.left = toRight ? '0' : 'auto'; P.style.right = toRight ? 'auto' : '0'; P.classList.toggle('db-rp-l', toRight);
      /* Sur ordinateur : le détail prend toute la hauteur de l'écran, à droite, avec la même largeur qu'avant (demande du propriétaire, 05/12/2026). */
      if (window.innerWidth >= 900) { P.style.width = sideW(440) + 'px'; P.style.left = 'auto'; P.style.right = '0'; P.classList.remove('db-rp-l'); P.classList.add('db-rp-side'); }
    }
    if (!togglePanel.bound) {
      togglePanel.bound = true;
      document.addEventListener('click', function (e) { if (!e.target.closest('.db-rw')) closePanels(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePanels(); });
    }
  }
  /* Une vente touchée dans une tuile : ses articles, son paiement, et le chemin vers le client. */
  function saleSheet(id) {
    var a = A(), esc = a.esc, s = (D.sales || []).filter(function (x) { return x.id === id; })[0]; if (!s) return;
    if (window.SU_FIND) return window.SU_FIND.saleSheet(s); /* la même fiche que partout, avec PDF, Imprimer, WhatsApp, Partager */
    var PAYL = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', cheque: 'Chèque', virement: 'Virement', credit: 'À crédit', livraison: 'À la livraison' }, F = function (v) { return a.fmt(Math.round(v || 0)) + ' F'; };
    a.sheet('<h2>Vente ' + esc(s.no || '') + '</h2><div class="muted small">' + fr(s.day) + ' · ' + esc((s.client && s.client.name) || 'Client au comptoir') + ' · ' + esc(PAYL[s.pay] || s.pay || '') + (s.byName ? ' · par ' + esc(s.byName) : '') + '</div>' +
      '<div class="card list" style="margin-top:10px">' + (s.items || []).map(function (i) { return '<div class="item"><span class="grow">' + esc(i.name || '') + '<div class="small muted">' + a.qty(i.qty) + ' × ' + F(i.price) + '</div></span><b>' + F(i.qty * i.price) + '</b></div>'; }).join('') +
      '<div class="item"><b class="grow">Total</b><b style="font-size:18px">' + F(s.total) + '</b></div></div>' +
      (s.clientKey ? '<a class="btn full" id="ssC" href="#/clients/' + encodeURIComponent(s.clientKey) + '" style="margin-top:10px">Voir la fiche du client</a>' : '') +
      '<button class="btn ghost full" id="ssOk" style="margin-top:8px">Fermer</button>', function (el, close) { el.querySelector('#ssOk').onclick = close; var c = el.querySelector('#ssC'); if (c) c.onclick = close; });
  }
  /* Bénéfice de chaque activité, dans le détail du bénéfice réel. */
  function actCard(L, x, f) {
    if (!L || !L.length) return '';
    var up = (D.meta || {}).upTo || '', end = up && up < x.rg[1] ? up : x.rg[1], N = window.SU_ACTS || {};
    return '<div class="card list"><div class="item"><b class="grow">Bénéfice de chaque activité</b></div>' + L.map(function (y) {
      var t = y.k === 'avant' ? 'Jours d\'avant' : y.k === 'commun' ? 'Commun à toutes' : N[y.k] || y.k;
      var s = y.k === 'avant' ? 'du ' + fr(x.rg[0]) + ' au ' + fr(end) + ' : activité pas notée'
        : y.k === 'commun' ? [y.e - y.pay ? 'dépenses communes ' + f(y.e - y.pay) : '', y.pay ? 'salaires ' + f(y.pay) : ''].filter(Boolean).join(' · ')
        : ['ventes ' + f(y.v), y.c ? 'prix d\'achat ' + f(y.c) : '', y.e ? 'dépenses ' + f(y.e) : '', y.r ? 'retours ' + f(y.r) : '', y.t ? 'TVA ' + f(y.t) : ''].filter(Boolean).join(' − ');
      return '<div class="item"><span class="grow">' + A().esc(t) + '<div class="small muted">' + s + '</div></span><b style="color:' + (y.b < 0 ? '#c1502a' : '#1f6f2a') + '">' + f(y.b).replace(/^-/, '− ') + '</b></div>';
    }).join('') + '<div class="item"><b class="grow">Total = bénéfice réel</b><b>' + f(x.o.R.real) + '</b></div></div>';
  }
  /* Bénéfice réel : le calcul pas à pas. */
  /* La grande carte du bénéfice réel (v1065, demande du propriétaire, 01/01/2027 : « il faut que l'affichage soit comme Gestion Business Pro, le logo et le bénéfice réel ») : le montant, une phrase simple, et où est parti l'argent des ventes, en une barre.
     Les mêmes chiffres que le détail : ventes − prix d'achat − dépenses − TVA et retours = bénéfice réel. Le logo a sa propre place, jamais derrière un texte. */
  function hero(rb, o, rg) {
    var a = A(), R = o.R, f = function (v) { return a.fmt(Math.round(v)) + ' F'; }, real = Math.round(R.real), v = Math.round(o.v), b = rb.querySelector('b');
    var exp = st.site ? 0 : D.expenses.reduce(function (t, e) { var k = e.date || key(new Date(ms(e.at))); return k >= rg[0] && k <= rg[1] ? t + (e.amount || 0) : t; }, 0), au = Math.round(R.ret + R.tva), px = v - exp - au - real;
    b.textContent = (real < 0 ? '− ' : '') + a.fmt(Math.abs(real)) + ' F'; rb.classList.toggle('hr-neg', real < 0);
    rb.querySelector('#dbRealS').textContent = !v && !real ? 'Aucune vente sur cette période.' : real < 0 ? 'Vous avez dépensé plus que vos ventes.' : 'Sur 100 F vendus, il vous reste ' + Math.round(real / v * 100) + ' F.';
    var L = [['px', 'Prix d\'achat', px], ['ex', 'Dépenses', exp], ['au', R.tva && R.ret ? 'TVA et retours' : R.tva ? 'TVA' : 'Retours', au], ['be', 'Bénéfice', real]].filter(function (x) { return x[2] > 0; }), T = L.reduce(function (t, x) { return t + x[2]; }, 0) || 1;
    rb.querySelector('#dbRealC').innerHTML = '<span class="hr-v"><span>Ventes</span><strong>' + f(v) + '</strong><small>encaissé ' + f(R.paid) + (R.due > 0 ? ' · reste ' + f(R.due) : '') + '</small></span>' +
      '<span class="hr-bar">' + L.map(function (x) { return '<i class="hb-' + x[0] + '" style="flex-grow:' + Math.max(0.012, x[2] / T).toFixed(4) + '"></i>'; }).join('') + '</span>' +
      '<span class="hr-k">' + L.map(function (x) { return '<span><i class="hb-' + x[0] + '"></i>' + x[1] + '<strong>' + f(x[2]) + '</strong></span>'; }).join('') + '</span>';
  }
  function realDetail() {
    var a = A(), x = last; if (!x) return; var R = x.o.R, f = function (v) { return a.fmt(Math.round(v)) + ' F'; };
    var exp = D.expenses.filter(function (e) { var k = e.date || key(new Date(ms(e.at))); return k >= x.rg[0] && k <= x.rg[1]; }).reduce(function (t, e) { return t + (e.amount || 0); }, 0);
    var pay = D.expenses.filter(function (e) { var k = e.date || ''; return e.pay && k >= x.rg[0] && k <= x.rg[1]; }).reduce(function (t, e) { return t + (e.amount || 0); }, 0); exp -= pay;
    var LDx = legacyDays(), oldExp = Object.keys(LDx).reduce(function (t, k) { return k >= x.rg[0] && k <= x.rg[1] ? t + (+LDx[k].x || 0) : t; }, 0);
    var html = '<div class="db-rp-h"><b class="grow">Bénéfice réel · le calcul</b><span class="small">du ' + fr(x.rg[0]) + ' au ' + fr(x.rg[1]) + '</span></div><div class="db-rp-b">' +
      '<div class="card list" style="margin-top:10px">' +
      '<div class="item"><span class="grow">Profit<div class="small muted">ventes − prix d\'achat des pièces − dépenses notées (' + f(exp + oldExp) + ')' + (pay ? ' − salaires de la Paie (' + f(pay) + ')' : '') + '</div></span><b>' + f(R.p) + '</b></div>' +
      (R.known ? '<div class="item"><span class="grow">− Prix d\'achat ajoutés après coup<div class="small muted">pièces comptées à 0 F</div></span><b style="color:#c1502a">− ' + f(R.known) + '</b></div>' : '') +
      (R.est ? '<div class="item"><span class="grow">− Pièces vendues sans prix d\'achat (estimation)<div class="small muted">' + f(R.unkSales) + ' de ventes × coût moyen ' + Math.round(R.ratio * 100) + ' %</div></span><b style="color:#c1502a">− ' + f(R.est) + '</b></div>' : '') +
      '<div class="item"><span class="grow">− Marge rendue sur les retours<div class="small muted">' + f(x.o.rv) + ' rendus par les clients</div></span><b style="color:#c1502a">− ' + f(R.ret) + '</b></div>' +
      (R.tva ? '<div class="item"><span class="grow">− TVA à déclarer<div class="small muted">écrite sur les factures : ce n\'est pas un gain</div></span><b style="color:#c1502a">− ' + f(R.tva) + '</b></div>' : '') +
      '<div class="item"><b class="grow">Bénéfice réel</b><b style="font-size:20px;color:' + (R.real < 0 ? '#c1502a' : '#1f6f2a') + '">' + f(R.real) + '</b></div></div>' +
      actCard(R.act, x, f) +
      '<div class="card list"><div class="item"><span class="grow">Ventes de la période</span><b>' + f(x.o.v) + '</b></div><div class="item"><span class="grow">Déjà encaissé</span><b>' + f(R.paid) + '</b></div><div class="item"><span class="grow">Reste à encaisser (clients)</span><b style="color:#c1502a">' + f(R.due) + '</b></div></div>' +
      (R.free ? '<div class="note small">' + f(R.free) + ' de ventes sans prix d\'achat (notre production, services, produits marqués « Sans prix d\'achat ») : comptées à 0 F d\'achat. Leurs vrais frais (semences, engrais, transport…) sont enlevés quand ils sont notés dans Dépenses.</div>' : '') +
      (R.est ? '<div class="note warn small">L\'estimation disparaît quand les prix d\'achat manquants sont remplis (carte « À corriger »).</div>' : '') +
      '<div class="note small">Le loyer, l\'électricité… ne sont retirés que s\'ils sont notés dans Dépenses ; les salaires, que si la fiche est faite dans Paie.</div>' +
      '</div>';
    togglePanel(document.getElementById('dbReal'), document.getElementById('dbRealP'), html);
  }
  /* Ce qu'il faut corriger pour que les chiffres soient justes. */
  /* Boîte des alertes à côté d'« Actualiser » : pliée 9 × 2,5 cm, dépliée 8 cm sur toute la hauteur de l'écran. */
  var CHV = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  function alertBox(el) {
    var a = A(), esc = a.esc, I = a.I || {}, can = a.can || function () { return false; }, S = a.S || {}, R = {};
    var b = el.querySelector('#dbAlB'), p = el.querySelector('#dbAlP'), v = el.querySelector('#dbAlV'); if (!b) return;
    var alOv = null, open = function (on, fromBack) {
      if (on && window.innerWidth >= 900) { var wr = p.parentNode.getBoundingClientRect(); p.style.width = sideW(Math.min(440, wr.width)) + 'px'; p.classList.add('db-alp-side'); } /* toute la hauteur, à droite, même largeur */
      p.hidden = v.hidden = !on; b.setAttribute('aria-expanded', on); document.body.classList.toggle('db-al-on', on);
      if (on && !alOv && window.SU_OVER) alOv = window.SU_OVER.open(function () { alOv = null; open(false, true); });
      if (!on && alOv && window.SU_OVER) { var o = alOv; alOv = null; if (!fromBack) window.SU_OVER.done(o); }
    };
    b.onclick = function () { open(p.hidden); }; v.onclick = el.querySelector('#dbAlX').onclick = function () { open(false); };
    document.addEventListener('keydown', function k(e) { if (!document.body.contains(p)) return document.removeEventListener('keydown', k); if (e.key === 'Escape') open(false); });
    var T = [
      ['stock', 'Stock bas', 'cube', '#fdeaea', '#c62828', '#/stock', 'pièce(s) à commander'],
      ['rdv', 'Rendez-vous aujourd\'hui', 'cal', '#edf9eb', '#50c23f', '#/atelier/rdv', 'client(s) attendu(s)'],
      ['rep', 'Voitures prêtes à facturer', 'wrench', '#eaf8e7', '#46ad36', '#/atelier', 'réparation(s) terminée(s)'],
      ['debt', 'Dettes clients en retard', 'cash', '#fae1e0', '#b4221d', '#/clients', 'vente(s) à crédit de plus de 30 jours'],
      ['cmd', 'Nouvelles commandes du site', 'truck', '#e2f4e0', '#23812a', '#/commandes', 'commande(s) à traiter'],
      ['ech', 'Échanges avec Abdoulaye MBOW', 'doc', '#eaf8e7', '#398d2c', '#/echanges', 'demande(s) à traiter'],
      ['cc', 'Commande d\'un client', 'cube', '#e6f6e4', '#24561c', '#/devis/commandes', 'commande(s) à suivre'],
      ['avc', 'Avance de client à utiliser', 'cash', '#e6f6e4', '#2e7224', '#/clients', 'client(s) dont l\'argent attend'],
      ['tva', 'TVA à verser au Trésor', 'cash', '#f9dbda', '#841916', '#/tva', 'mois à payer'],
      ['fix', 'À corriger pour des chiffres justes', 'doc', '#edf1ec', '#4b5563', '#dbFix', 'point(s) à régler']
    ];
    /* Comme les notifications d'un téléphone : une ligne par chose à faire, la plus récente en haut,
       et toucher une ligne mène tout droit à la fiche (la pièce, la commande, la voiture, le client). */
    var IT = {}, seen = 0, MAXL = 40; try { seen = +localStorage.getItem('su_al_seen') || 0; } catch (e) {}
    var when = function (t) { if (!t) return ''; var d = Math.round((Date.now() - t) / 60000); if (d < 1) return 'à l\'instant'; if (d < 60) return 'il y a ' + d + ' min'; var x = new Date(t), hm = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(x).replace(':', 'h'); if (key(x) === key(new Date())) return 'aujourd\'hui ' + hm; if (key(x) === key(new Date(Date.now() - 864e5))) return 'hier ' + hm; return fr(key(x)); };
    var TK = {}; T.forEach(function (t) { TK[t[0]] = t; });
    var draw = function () {
      var all = []; Object.keys(IT).forEach(function (k) { all = all.concat(IT[k]); });
      all.sort(function (x, y) { return (y.t || 0) - (x.t || 0); });
      var nw = all.filter(function (x) { return x.t > seen; }).length, shown = all.slice(0, MAXL), rest = {};
      all.slice(MAXL).forEach(function (x) { rest[x.k] = (rest[x.k] || 0) + 1; });
      var row = function (x) {
        var t = TK[x.k], w = when(x.t);
        return '<a class="db-ali" href="' + x.href + '"' + (x.k === 'fix' ? ' data-fix="1"' : '') + '><span class="db-i" style="background:' + t[3] + ';color:' + t[4] + '">' + (I[t[2]] || '') + (x.t > seen ? '<i class="db-new" title="Nouveau"></i>' : '') + '</span><span class="grow"><small class="db-alk" style="color:' + t[4] + '">' + t[1] + (w ? ' · ' + esc(w) : '') + '</small><b>' + esc(x.title) + '</b>' + (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</span><span class="db-go">›</span></a>';
      };
      var more = Object.keys(rest).map(function (k) { var t = TK[k]; return '<a class="db-ali db-more" href="' + t[5] + '"><span class="grow"><b>Voir les ' + a.fmt(rest[k]) + ' autres : ' + t[1].toLowerCase() + '</b></span><span class="db-go">›</span></a>'; }).join('');
      /* La cloche ne garde que les pièces vendues ces 6 derniers mois ; ce lien mène à toutes les pièces à commander, et rappelle le comptage de l'ancien logiciel. */
      var allStock = IT.stock ? '<a class="db-ali db-more" href="#/stock" data-stockf="commander"><span class="grow"><b>Voir toutes les pièces à commander</b></span><span class="db-go">›</span></a>' : '';
      el.querySelector('#dbAlL').innerHTML = (shown.length ? shown.map(row).join('') + more : '<div class="empty">Rien à signaler. Tout est à jour.</div>') + allStock;
      el.querySelector('#dbAlN').textContent = a.fmt(all.length);
      var top = all[0], tw = top ? when(top.t) : '';
      el.querySelector('#dbAlS').textContent = top ? TK[top.k][1] + ' : ' + top.title + (tw ? ' · ' + tw : '') : 'Tout est à jour';
      var pill = el.querySelector('#dbAlNew'); if (pill) { pill.hidden = !nw; pill.textContent = (nw === all.length ? '' : a.fmt(nw) + ' ') + (nw > 1 ? 'nouvelles' : 'nouvelle'); } /* toutes nouvelles : le nombre est déjà écrit à côté, la pastille le cachait (v1066) */
      b.classList.toggle('calm', !all.length);
      el.querySelectorAll('.db-ali').forEach(function (x) { x.onclick = function (e) { if (x.dataset.stockf) window.SU_STOCK_F = x.dataset.stockf; open(false); if (x.dataset.fix) { e.preventDefault(); var f = el.querySelector('#dbFix'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }; });
    };
    /* À la fermeture, tout ce qui était affiché est compté comme vu. */
    var open0 = open; open = function (on) { var was = !p.hidden; open0(on); if (was && !on) { seen = Date.now(); try { localStorage.setItem('su_al_seen', seen); } catch (e) {} draw(); } };
    b.onclick = function () { open(p.hidden); }; v.onclick = el.querySelector('#dbAlX').onclick = function () { open(false); };
    /* Stock bas, dettes en retard et points à corriger : déjà chargés avec le tableau de bord. */
    IT.stock = D.products.filter(function (x) { if (!window.SU_IS_RECENT(x)) return false; var al = typeof x.alertAt === 'number' ? x.alertAt : (window.SU_DEFAULT_ALERT || 0); return x.unit !== 'service' && typeof x.qty === 'number' && al > 0 && x.qty <= al && !(x.own && x.qty <= 0); })
      .map(function (x) { var al = typeof x.alertAt === 'number' ? x.alertAt : (window.SU_DEFAULT_ALERT || 0); return { k: 'stock', t: ms(x.updatedAt), title: x.name || x.ref || 'Pièce', sub: 'reste ' + a.qty(x.qty) + ' · seuil ' + a.fmt(al) + (x.ref ? ' · ' + x.ref : ''), href: '#/stock/' + encodeURIComponent(x.id) }; });
    IT.fix = [].map.call(el.querySelectorAll('#dbFix .item.td.warn b'), function (n) { return { k: 'fix', t: 0, title: n.textContent, sub: '', href: '#dbFix' }; });
    var lim = new Date(Date.now() - 30 * 864e5), lk = key(lim), paid = {};
    D.payments.forEach(function (x) { paid[x.saleId] = (paid[x.saleId] || 0) + (x.amount || 0); });
    IT.debt = D.sales.filter(function (x) { return x.pay === 'credit' && x.status !== 'annulee' && x.day && x.day < lk && (x.total || 0) - (paid[x.id] || 0) > 0; })
      .map(function (x) { return { k: 'debt', t: (ms(x.at) || new Date(x.day + 'T12:00:00Z').getTime()) + 30 * 864e5, title: (x.client && x.client.name) || 'Client', sub: 'doit ' + a.fmt((x.total || 0) - (paid[x.id] || 0)) + ' F · ' + (x.no || '') + ' du ' + fr(x.day), href: x.clientKey ? '#/clients/' + encodeURIComponent(x.clientKey) : '#/clients' }; });
    draw();
    var db = a.db, dk = key(new Date()), tm = function (x) { return ms(x.doneAt) || ms(x.updatedAt) || ms(x.createdAt) || ms(x.at); };
    var get = function (k, q, mk) { q.get().then(function (r) { var L = []; r.forEach(function (d) { var x = d.data(), it = mk(x, d.id); if (it) { it.k = k; it.t = tm(x); L.push(it); } }); IT[k] = L; draw(); }, function () {}); };
    if (S.owner || can(['agro', 'comptable'])) get('cmd', db.collection('orders').where('status', '==', 'nouvelle'), function (x, id) { if (a.agroOnly && a.agroOnly() && !SU_IS_AGRO(x.cat)) return null; return { title: (x.no || 'Commande') + (x.name ? ' · ' + x.name : ''), sub: x.total ? a.fmt(x.total) + ' F' : '', href: '#/commandes/' + encodeURIComponent(id) }; });
    if (S.owner || can(['atelier', 'comptable'])) get('rep', db.collection('repairs').where('status', '==', 'terminee'), function (x, id) { return { title: [x.plate, x.brand, x.model].filter(Boolean).join(' ') || 'Véhicule', sub: x.clientName || (x.client && x.client.name) || '', href: '#/atelier/' + encodeURIComponent(id) }; });
    if (a.OWNERS && a.OWNERS[S.email] && window.SU_ECH) window.SU_ECH.alert().then(function (L) { IT.ech = L; draw(); });
    if (window.SU_CCLI && (S.owner || can(['comptable', 'atelier']))) window.SU_CCLI.alerts().then(function (L) { IT.cc = L; draw(); }, function () {}); /* v1030 */
    if (window.SU_AVANCE && window.SU_AVANCE.canNote()) window.SU_AVANCE.alerts().then(function (L) { IT.avc = L; draw(); }, function () {});
    if ((S.manager || can(['comptable'])) && window.SU_TVA) window.SU_TVA.alert().then(function (x) { IT.tva = x ? [x] : []; draw(); });
    if (S.owner || can(['atelier'])) get('rdv', db.collection('appointments').where('date', '==', dk), function (x, id) { if (x.status && x.status !== 'prevu') return null; return { title: (x.time ? x.time + ' · ' : '') + (x.name || x.clientName || 'Client'), sub: [x.plate, x.phone].filter(Boolean).join(' · '), href: '#/atelier/rdv/' + encodeURIComponent(id) }; }); /* le rendez-vous s'ouvre pour être modifié */
  }
  function fixCard(el, o) {
    var a = A(), esc = a.esc, rows = [];
    /* Pièces sans prix d'achat, de tout l'historique, classées par ventes. */
    /* Maintenant chaque pièce s'achète : celles du nouveau logiciel sans prix d'achat (en stock, ou articles « service » qui sont des pièces). */
    var all = {}, hist = {};
    Object.keys(D.days).forEach(function (k) { var x = D.days[k]; if (x.pd) Object.keys(x.pd).forEach(function (code) { var pid = 'sa-' + code; hist[pid] = (hist[pid] || 0) + x.pd[code][2]; }); });
    D.products.forEach(function (p) {
      var pp = D.privMap[p.id] || {}; if (pp.cost > 0 || zeroOk(p.id, p.name)) return;
      if (p.unit === 'service' || !(typeof p.qty === 'number' && p.qty > 0)) return; // anciens « services » (pièces données) : seulement s'ils sont revendus
      all[p.id] = { pid: p.id, name: p.name, v: hist[p.id] || 0, q: typeof p.qty === 'number' ? p.qty : 0, stock: p.unit !== 'service' };
    });
    Object.keys(o.R.miss).forEach(function (pid) { if (!all[pid]) all[pid] = o.R.miss[pid]; });
    var list = Object.keys(all).map(function (k) { return all[k]; }).sort(function (p, q) { return q.v - p.v || q.q - p.q; });
    D._missing = list;
    if (list.length) rows.push('<div class="item td warn"><span class="td-i">' + (a.I.box || '') + '</span><div class="grow"><b>' + list.length + ' prix d\'achat à remplir</b><div class="small muted">Désormais chaque pièce doit avoir son prix d\'achat. Remplissez-le (ou indiquez « Sans prix d\'achat » ou « Main d\'œuvre ») pour que le bénéfice des prochaines ventes soit juste.</div></div><button class="btn sm" id="fxC">Remplir</button></div>');
    var low = D.products.filter(function (p) { var c = costOf(p.id); return p.price > 0 && c > p.price; });
    if (low.length) rows.push('<div class="item td warn"><span class="td-i">' + (a.I.cash || '') + '</span><div class="grow"><b>' + low.length + ' produit(s) vendu(s) moins cher que le prix d\'achat</b><div class="small muted">' + esc(low.slice(0, 3).map(function (p) { return p.name + ' (achat ' + a.fmt(costOf(p.id)) + ', vente ' + a.fmt(p.price) + ')'; }).join(' · ')) + '</div></div><button class="btn sm ghost" id="fxL">Voir</button></div>');
    var ym = key(new Date()).slice(0, 7), lastE = D.expenses.concat([]).map(function (e) { return e.date || key(new Date(ms(e.at))); }).sort().pop() || '';
    var legacyLast = ''; Object.keys(D.days).forEach(function (k) { if (+D.days[k].x > 0 && k > legacyLast) legacyLast = k; });
    var le = lastE > legacyLast ? lastE : legacyLast;
    if (le.slice(0, 7) !== ym) rows.push('<div class="item td warn"><span class="td-i">' + (a.I.doc || '') + '</span><div class="grow"><b>Aucune dépense notée ce mois-ci</b><div class="small muted">Dernière dépense notée : ' + (le ? fr(le) : 'jamais') + '. Notez salaires, loyer, électricité, carburant… sinon le bénéfice est trop haut.</div></div><a class="btn sm ghost" href="#/depenses">Noter</a></div>');
    el.innerHTML = '<div class="card-h"><span>À corriger pour des chiffres justes</span><span class="badge' + (rows.length ? ' out' : '') + '">' + rows.length + '</span></div><div class="list">' + (rows.join('') || '<div class="item td ok"><div class="grow"><b>Tout est en ordre</b></div></div>') + '</div>';
    var c = el.querySelector('#fxC'); if (c) c.onclick = costSheet;
    var l = el.querySelector('#fxL'); if (l) l.onclick = function () {
      a.sheet('<h2>Vendus moins cher que l\'achat</h2><div class="card list">' + low.map(function (p) { return '<a class="item" href="#/stock/' + encodeURIComponent(p.id) + '"><span class="grow"><b>' + esc(p.name) + '</b><div class="small muted">achat ' + a.fmt(costOf(p.id)) + ' F · vente ' + a.fmt(p.price) + ' F</div></span><span class="small">Corriger ›</span></a>'; }).join('') + '</div><button class="btn ghost full" id="lOk">Fermer</button>', function (s2, close) { s2.querySelector('#lOk').onclick = close; s2.querySelectorAll('a.item').forEach(function (x) { x.addEventListener('click', close); }); });
    };
  }
  /* Remplir les prix d'achat manquants (ou dire que c'est de la main d'œuvre). */
  function costSheet() {
    var a = A(), esc = a.esc, list = (D._missing || []).slice(0, 400);
    a.sheet('<h2>Prix d\'achat manquants</h2><div class="muted small">Les plus vendus en premier. Écrivez le prix d\'achat d\'une pièce, « Sans prix d\'achat » si elle n\'a pas été achetée (elle compte à 0 F), ou « Main d\'œuvre » si ce n\'est pas une pièce.</div>' +
      '<div class="card list" style="margin-top:10px">' + list.map(function (m) { return '<div class="item" data-r="' + esc(m.pid) + '" style="flex-wrap:wrap"><span class="grow" style="min-width:160px"><b>' + esc(m.name) + '</b><div class="small muted">' + (m.stock ? a.fmt(m.q) + ' en stock' : 'enregistré comme « service »') + (m.v ? ' · ' + a.fmt(m.v) + ' F vendus avant' : '') + '</div></span><input class="input" style="width:120px" type="number" inputmode="numeric" min="0" placeholder="Prix d\'achat" aria-label="Prix d\'achat de ' + esc(m.name) + '"><button class="btn sm" data-s>OK</button><button class="btn sm ghost" data-z>Sans prix d\'achat</button><button class="btn sm ghost" data-l>Main d\'œuvre</button></div>'; }).join('') + '</div>' +
      '<button class="btn ghost full" id="cOk">Fermer</button>', function (el, close) {
        el.querySelector('#cOk').onclick = function () { close(); D = null; var tb = document.getElementById('tbd'); if (tb) render(tb, true); };
        var save = function (row, data) {
          var pid = row.dataset.r; data.updatedAt = Date.now(); data.updatedBy = a.S.email;
          a.db.collection('productsPrivate').doc(pid).set(data, { merge: true }).then(function () {
            D.privMap[pid] = Object.assign(D.privMap[pid] || {}, data); row.style.opacity = '.45'; row.querySelectorAll('button,input').forEach(function (b) { b.disabled = true; });
            a.log('reglage', a.myName() + ' : ' + (data.noCost ? 'sans prix d\'achat' : data.kind === 'service' ? 'main d\'œuvre' : 'prix d\'achat ' + a.fmt(data.cost) + ' F') + ' pour ' + row.querySelector('b').textContent);
          }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
        el.querySelectorAll('[data-r]').forEach(function (row) {
          row.querySelector('[data-s]').onclick = function () { var v = +row.querySelector('input').value || 0; if (!(v > 0)) return a.toast('Écrivez le prix d\'achat'); save(row, { cost: v, kind: 'piece' }); };
          row.querySelector('[data-z]').onclick = function () { save(row, { noCost: true, kind: 'piece' }); };
          row.querySelector('[data-l]').onclick = function () { save(row, { kind: 'service' }); };
        });
      });
  }
  /* Traçabilité : d'où vient le chiffre. */
  function detail(t) {
    var a = A(), esc = a.esc, x = last; if (!x) return; var o = x.o;
    var name = TILES.filter(function (y) { return y[0] === t; })[0][1], money = function (v) { return t === 'f' ? a.fmt(Math.round(v)) : (/^r[va]$/.test(t) && Math.round(v) > 0 ? '− ' : '') + a.fmt(Math.round(v)) + ' F'; };
    var months = Object.keys(o.M).sort().reverse(), dk = function (r) { return String(r.d || '') + ' ' + (r.h || '00:00'); }, list = (o.L[t] || []).slice().sort(function (p, q) { return dk(p) < dk(q) ? 1 : dk(p) > dk(q) ? -1 : 0; });
    var link = function (r) { return r.pid ? '#/achats/' + encodeURIComponent(r.pid) : r.sid ? '' : r.k ? '#/clients/' + encodeURIComponent(r.k) : r.no === 'Dépense' ? '#/depenses' : ''; };
    var rowH = function (r) {
      var h = link(r), inner = '<span class="grow"><b>' + esc(r.no || '') + '</b> · ' + esc(r.who || '') + '<div class="small muted">' + fr(r.d) + (r.h ? ' à ' + esc(r.h) : '') + (r.x ? ' · ' + esc(r.x) : '') + '</div></span><b>' + (t === 'f' ? (r.mt != null ? a.fmt(Math.round(r.mt)) + ' F' : '') : money(r.m)) + '</b><span class="db-go">›</span>';
      return r.ret ? '<button type="button" class="item" data-ret="' + esc(r.ret) + '">' + inner + '</button>' : r.sid ? '<button type="button" class="item" data-sale="' + esc(r.sid) + '">' + inner + '</button>' : h ? '<a class="item" href="' + h + '">' + inner + '</a>' : '<div class="item">' + inner.replace('<span class="db-go">›</span>', '') + '</div>';
    };
    var html = '<div class="db-rp-h"><b class="grow">' + esc(name) + '</b><span class="small">du ' + fr(x.rg[0]) + ' au ' + fr(x.rg[1]) + '</span></div><div class="db-rp-b">' +
      '<div class="card list"><div class="item"><b class="grow">Total</b><b style="font-size:18px">' + money(o[t]) + '</b></div></div>' +
      /* Une seule liste, ligne par ligne, comme un seul logiciel (les lignes recopiées et les nouvelles ensemble, les plus récentes d'abord). */
      '<div id="dbOld"><div class="card"><div class="card-h">Ligne par ligne <span class="muted small">' + list.length + '</span></div><div class="list">' + (list.length ? list.slice(0, 300).map(rowH).join('') : '<div class="empty">' + (window.SU_OLD && /^(v|f|dv|a|da|rv|ra)$/.test(t) ? 'Chargement…' : 'Rien sur cette période.') + '</div>') + '</div></div></div>' +
      (months.length ? '<div class="card"><div class="card-h">Mois par mois</div><div class="list">' + months.map(function (m) { var M = o.M[m], add = list.filter(function (r) { return String(r.d || '').slice(0, 7) === m; }), mm = (M[t] || 0) + add.reduce(function (s2, r) { return s2 + (r.m || 0); }, 0); return '<div class="item"><span class="grow">' + a.cap(MOIS[+m.slice(5) - 1]) + ' ' + m.slice(0, 4) + '<div class="small muted">' + M.n + ' jour(s) avec activité · ' + a.fmt((M.f || 0) + add.length) + ' facture(s)</div></span><b>' + money(t === 'f' ? (M.f || 0) + add.length : mm) + '</b></div>'; }).join('') + '</div></div>' : '') +
      '</div>';
    var B = document.querySelector('.db-t[data-t="' + t + '"]'), P = B && B.parentNode.querySelector('.db-rp');
    togglePanel(B, P, html);
    if (P && !P.hidden) P.querySelectorAll('[data-sale]').forEach(function (n) { n.onclick = function () { saleSheet(n.dataset.sale); }; });
    /* Un retour s'ouvre sur son bon d'avoir : pièces exactes, facture, remboursement (16/12/2026). */
    var retW = function (root) { root.querySelectorAll('[data-ret]').forEach(function (n) { n.onclick = function () { var r = (D.returns || []).filter(function (y) { return y.id === n.dataset.ret; })[0]; if (r && window.SU_CLIENTS && window.SU_CLIENTS.returnView) window.SU_CLIENTS.returnView(Object.assign({ _id: r.id }, r)); }; }); };
    if (P && !P.hidden) retW(P);
    /* Les pièces de l'ancien logiciel pour cette période, une par une (lues seulement à l'ouverture de la tuile). */
    var OM = { v: ['sales'], f: ['sales', false], dv: ['sales', 'due'], a: ['purchases'], da: ['purchases', 'due'], rv: ['rs'], ra: ['rp'] }[t], OLD = window.SU_OLD, box = P && !P.hidden && P.querySelector('#dbOld');
    if (box && OLD && OM) {
      var wid = !st.site ? '' : /^old:/.test(st.site) ? st.site.slice(4) : (D.wh && D.wh.main && D.wh.main.site === st.site) ? String(D.wh.main.id) : Object.keys((D.wh && D.wh.wh) || {}).filter(function (id) { return D.wh.wh[id].name === st.site; })[0] || 'x';
      OLD.rows(OM[0], x.rg[0], x.rg[1]).then(function (l) {
        if (!box.isConnected) return;
        if (wid) l = l.filter(function (r) { return String(r.warehouse_id || '') === wid; });
        if (OM[1] === 'due') l = l.filter(function (r) { return +r.due > 0; });
        /* Lignes recopiées et lignes nouvelles dans la même liste, triées par date. */
        var all = l.map(function (r, i) { return [String(r.date || '').slice(0, 10) + ' 00:00', OLD.rowHTML(OM[0], r, i, OM[1])]; }).concat(list.map(function (r) { return [dk(r), rowH(r)]; })).sort(function (p, q) { return p[0] < q[0] ? 1 : p[0] > q[0] ? -1 : 0; });
        box.innerHTML = '<div class="card"><div class="card-h">Ligne par ligne <span class="muted small">' + all.length + '</span></div><div class="list">' + (all.length ? all.slice(0, 300).map(function (z) { return z[1]; }).join('') + (all.length > 300 ? '<a class="item" href="#/ancien/' + OM[0] + '"><span class="grow">Voir les ' + (all.length - 300) + ' autres lignes</span><span class="db-go">›</span></a>' : '') : '<div class="empty">Rien sur cette période.</div>') + '</div></div>';
        box.querySelectorAll('[data-sale]').forEach(function (n) { n.onclick = function () { saleSheet(n.dataset.sale); }; }); retW(box);
        box.querySelectorAll('[data-o]').forEach(function (n) { n.onclick = function () { OLD.sheet(OM[0], l[+n.dataset.o]); }; });
      });
    }
  }
  window.SU_DASH = { render: render, load: load, compute: compute, range: range, state: st };
})();
