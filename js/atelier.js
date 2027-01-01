/* Gestion SU — Atelier (copie du système de saloum.appsiga.com, adapté) :
   Réparations (En attente → En cours → Terminée → Facturée, ou Annulée), fiche de réception et fiche de sortie,
   pièces et main d'œuvre avec les mécaniciens de chaque ligne, société qui facture (SA ou SUNUS, avec ou sans TVA),
   le stock ne sort qu'à la facture. Catalogue de main d'œuvre, véhicules, intervenants, rendez-vous avec liste d'attente,
   vente de services. Employés : le chef d'atelier ne voit pas les prix ; l'ouvrier voit seulement les voitures et envoie les photos. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var ST = [['attente', 'En attente'], ['encours', 'En cours'], ['terminee', 'Terminée'], ['facturee', 'Facturée'], ['rendue', 'Rendue sans facture'], ['annulee', 'Annulée']];
  var STL = {}; ST.forEach(function (s) { STL[s[0]] = s[1]; });
  /* Le parcours d'une voiture, de l'entrée à la sortie : 10 étapes, toujours dans cet ordre. */
  var FLOW = [['accueil', 'Accueil'], ['reception', 'Réception'], ['diagnostic', 'Diagnostic'], ['devis', 'Devis et accord'], ['pieces', 'Pièces'], ['travaux', 'Travaux'], ['controle', 'Contrôle'], ['prete', 'Véhicule prêt'], ['facture', 'Facture et paiement'], ['sortie', 'Sortie']];
  var CHECK = ['Freins essayés', 'Niveaux (huile, liquide de refroidissement, freins)', 'Aucun voyant allumé au tableau de bord', 'Essai sur la route', 'Pièces remplacées montrées ou rendues au client', 'Véhicule propre (volant, sièges, tapis)'];
  var MOTIFS = ['Vidange', 'Freins', 'Bruit', 'Voyant allumé', 'Climatisation', 'Pneus', 'Batterie', 'Diagnostic électronique', 'Entretien complet', 'Moteur', 'Boîte de vitesses', 'Suspension'];
  /* Qui fait quoi : acc = réception, pièces, contrôle, prêt, sortie ; mec = diagnostic et travaux ; ger = devis, facture et paiement. */
  var STEPWHO = { reception: 'acc', diagnostic: 'mec', devis: 'ger', pieces: 'acc', travaux: 'mec', controle: 'acc', prete: 'acc', facture: 'ger', sortie: 'acc' };
  function teamOf(r) { var t = r.team || {}; return { acc: t.acc || r.lead || null, mec: t.mec || (r.assigneeName ? { name: r.assigneeName, email: r.assignee || '' } : null), ger: t.ger || { id: 'gerant', name: 'Mandiaye MBOW' } }; }
  function whoFor(r, k) { return STEPWHO[k] ? teamOf(r)[STEPWHO[k]] : null; }
  /* Une étape se fait par sa personne. Le gérant peut toujours. Une personne sans compte : celui qui est sur place le note pour elle. */
  function canDo(r, k) {
    var a = A(), p = whoFor(r, k); if (a.OWNERS && a.OWNERS[a.S.email]) return true;
    if (STEPWHO[k] === 'ger') return money();
    if (p && p.email) return p.email === a.S.email;
    return canWork() || money();
  }
  /* Étapes faites : enregistrées une à une (r.steps) ; pour les anciennes réparations, déduites du statut. */
  function flowDone(r) {
    var st = stOf(r), S = r.steps || {}, d = {};
    if (!r.flow) { var n = { attente: r.reception ? 2 : 1, encours: 5, terminee: 8, facturee: 9 }[st] || 0; FLOW.forEach(function (f, i) { if (i < n) d[f[0]] = { legacy: true }; }); }
    FLOW.forEach(function (f) { if (S[f[0]]) d[f[0]] = S[f[0]]; });
    d.accueil = d.accueil || { at: r.createdAt, legacy: !r.flow };
    if (r.reception) d.reception = d.reception || { at: r.reception.at };
    if (st === 'terminee' || st === 'facturee') d.prete = d.prete || { legacy: true };
    if (st === 'facturee') d.facture = d.facture || { at: r.closedAt };
    if (r.exit) d.sortie = d.sortie || { at: r.exit.at };
    return d;
  }
  /* L'étape à faire maintenant : la première qui n'est pas faite (on ne saute rien). */
  function flowStep(r) { var d = flowDone(r); for (var i = 0; i < FLOW.length; i++) if (!d[FLOW[i][0]]) return i; return FLOW.length; }
  /* Anciennes réparations (avant ce changement) : on les range dans les nouveaux statuts. */
  var OLDST = { reception: 'attente', diagnostic: 'encours', reparation: 'encours', prete: 'terminee', livree: 'facturee' };
  function stOf(r) { return OLDST[r.status] || r.status || 'attente'; }
  var ACTIVE = ['attente', 'encours', 'terminee'];
  var MODES = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque', echange: 'Échange' };
  var BANKS = ['CBAO', 'Société Générale (SGBS)', 'Ecobank', 'Bank of Africa (BOA)', 'Orabank', 'UBA', 'BICIS', 'BNDE', 'Banque Islamique du Sénégal (BIS)', "Banque de l'Habitat du Sénégal (BHS)", 'La Banque Agricole (LBA)', 'Crédit du Sénégal', 'Banque Atlantique', 'Coris Bank', 'BSIC', 'Citibank', 'Autre'];
  var CATS = ['Freinage', 'Entretien et vidange', 'Diagnostic', 'Programmation', 'Électricité', 'Moteur', 'Carrosserie', 'Climatisation', 'Châssis', 'À ranger'];
  var FUELS = ['', 'Essence', 'Diesel', 'Hybride', 'Électrique', 'GPL'];
  /* Les deux sociétés qui facturent (comme dans l'autre logiciel). */
  function companies() {
    var C = window.SU_COMPANY || {}, O = (window.SU_OPTS || {}).companies || {};
    return {
      /* Les deux sociétés, avec leurs vraies coordonnées (données par Mandiaye MBOW) : elles figurent sur leurs factures, avec leur logo et leurs couleurs. */
      SA: Object.assign({ sigle: 'SA', name: 'SALOUM AUTOMOBILE', address: 'Cité Keur Gorgui, en face ANASER, Dakar', phone: '77 948 36 90', contacts: [['Mandiaye MBOW', '77 948 36 90'], ['Abdoulaye MBOW', '77 537 40 30']], email: 'saloumautomobilesn@gmail.com', ninea: '008150584 1C1', rccm: 'SN.DKR.2020.A.26454', bank: 'BANK OF AFRICA SÉNÉGAL · SN100 01025 003283590004 93', logo: 'img/saloum-automobile.png', color: [214, 50, 44], prefix: 'FACSA', tva: 0 }, O.SA || {}),
      SUNUS: Object.assign({ sigle: 'SUNUS', name: 'SALOUM UNIVERS SERVICES GROUPE SARL', address: 'PAU4 Villa N°186, Dakar', phone: '77 234 68 78', contacts: [['Contact', '77 234 68 78'], ['Contact', '70 897 24 26']], email: 'sunsgroupesarl@gmail.com', ninea: '012911922', rccm: 'SN.DKR.2026.B.10704', bank: 'CBAO SÉNÉGAL · SN08SN0 120122803621706940197', logo: 'img/logo-su.png', color: [19, 93, 14], prefix: 'FAC', tva: 18 }, O.SUNUS || {})
    };
  }
  function A() { return window.SU; }
  window.SU_COS = companies; /* la caisse s'en sert aussi : Saloum Auto (sans TVA) ou Saloum Univers Services Groupe (TVA) */
  /* La page Documents s'en sert : fiches de réception et de sortie, devis de réparation (mêmes PDF qu'ici). */
  window.SU_ATELIER = { recPdf: function (r, w) { return recPdf(r, w); }, quoteDoc: function (r) { return quoteDoc(r); }, openRep: function (p, k) { return openRep(p, k); }, addCart: function (id, c, d) { return addCart(id, c, d); } };
  var canWork = function () { return A().can(['atelier']); };
  /* Les prix, la facture et les fiches clients : seulement les propriétaires et le comptable. */
  var money = function () { var a = A(); return a.S.owner || a.can(['comptable']); };
  var isOuvrier = function () { var a = A(); return !a.S.owner && a.S.staff && a.S.staff.role === 'ouvrier'; };
  function keyOf(p) { return window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(p) : String(p || '').replace(/\D/g, ''); }
  function plateN(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function addDays(k, n) { var d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function fr(k) { return k ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : ''; }
  function clean(o) { Object.keys(o).forEach(function (k) { if (o[k] === '' || o[k] == null) delete o[k]; }); return o; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  /* Lignes : pièces et main d'œuvre (les anciennes lignes « travail » et « diagnostic » sont reprises comme main d'œuvre). */
  /* Services et Parking sur la facture de sortie (v1039) : leurs lignes sont à part (`svl`, marquées sv ou pk), et ne comptent que tant que cette facture existe : annulée, ils redeviennent à payer chez eux. */
  function svX(x) { return !!(x.sv || x.pk); }
  function svLines(r, mo) { return r.saleNo || r._jn ? (r.svl || []).filter(function (x) { return !!x.mo === mo; }) : []; }
  function partsOf(r) { return (r.parts || []).filter(function (x) { return !svX(x); }).concat(svLines(r, false)).map(function (p) { return Object.assign({ k: p.k || uid(), qty: 1, price: 0, mech: [] }, p); }); }
  function laborOf(r) {
    var l = (r.labor || []).filter(function (x) { return !svX(x); }).concat(svLines(r, true)).map(function (x) { return x.name ? Object.assign({ qty: 1, mech: [] }, x) : { k: x.k || uid(), name: x.desc || 'Main d\'œuvre', qty: 1, price: x.amount || 0, mech: x.who ? [x.who] : [] }; });
    return l.concat((r.diag || []).map(function (x) { return { k: x.k || uid(), name: x.desc || 'Diagnostic', cat: 'Diagnostic', qty: 1, price: x.amount || 0, mech: x.who ? [x.who] : [] }; }));
  }
  function sums(r) {
    var p = partsOf(r).reduce(function (t, x) { return t + Math.round(x.qty * x.price); }, 0);
    var m = laborOf(r).reduce(function (t, x) { return t + Math.round(x.qty * x.price); }, 0);
    /* Remise de la réparation (demande du propriétaire, 12/12/2026) : retirée avant la TVA, écrite sur le devis et la facture. */
    var disc = Math.min(p + m, Math.max(0, Math.round(+r.discount || 0)));
    var co = companies()[r.company || 'SA'] || companies().SA, rate = r.tva != null ? r.tva : co.tva, ht = p + m - disc, tva = Math.round(ht * rate / 100);
    return { parts: p, mo: m, disc: disc, ht: ht, rate: rate, tva: tva, total: ht + tva };
  }
  function total(r) { return sums(r).total; }
  /* Devis de l'atelier : il suit exactement les pièces et la main d'œuvre notées. S'ils changent, il faut refaire le devis. */
  var QVALID = 40;
  function quoteSig(r) { r = own(r); return [total(r)].concat(partsOf(r).map(function (x) { return (x.pid || x.name) + ':' + x.qty + ':' + x.price; }), laborOf(r).map(function (x) { return x.name + ':' + x.qty + ':' + x.price; })).join('|'); }
  function quoteOk(r) { return !!(r.quote && r.quote.sig === quoteSig(r)); }
  /* Montant que le client a accepté (devis ou avenant). null : pas encore d'accord. */
  function accepted(r) { var d = (r.steps || {}).devis; if (!d || !d.accord) return null; return r.quote && r.quote.accord ? r.quote.total : d.amount; }
  /* Le prix a monté depuis l'accord : il faut l'accord du client sur un avenant avant de facturer. */
  function overQuote(r) { var acc = accepted(r); return !!(r.quote && acc != null && total(own(r)) > acc); }
  /* UNE SEULE FACTURE À LA SORTIE (le propriétaire, 29/12/2026 : « normalement on doit pouvoir faire une seule facture lors de la sortie du véhicule de l'atelier », dessin montré, « oui », v1029) :
     à la sortie, ce que le client a déjà pris à crédit à la caisse pour ce véhicule vient sur la facture de la réparation. La ligne garde d'où elle vient (from = la vente, fromId, fromDay, fromAt) :
     elle n'est pas comptée dans l'accord du devis (own) et ne sort pas du stock une 2e fois (pris), sauf si la facture de sortie a été annulée depuis (le stock est alors revenu : saleCancel).
     L'ancienne vente est annulée avec le motif « Réunie dans la facture … » : elle ne compte plus nulle part (dettes, TVA, chiffres), rien n'est effacé. */
  var REUNIE = 'Réunie dans la facture ';
  function own(r) {
    if (!partsOf(r).concat(laborOf(r)).some(function (x) { return x.from; })) return r; var no = function (x) { return !x.from; };
    return Object.assign({}, r, { parts: partsOf(r).filter(no), labor: laborOf(r).filter(no), svl: [], diag: [], discount: Math.max(0, Math.round(+r.discount || 0) - Math.round(+r.joinDisc || 0)) });
  }
  function pris(r, x) { return !!x.from && !(r.saleCancel || []).some(function (c) { return (+c.at || 0) > (+x.fromAt || 0); }); }
  function isMoI(i) { return i.kind === 'mo' || i.kind === 'diag' || i.unit === 'service'; }
  function saleHT(s) { return (s.items || []).reduce(function (t, i) { return t + Math.round((+i.qty || 0) * (+i.price || 0)); }, 0) - Math.round(+s.discount || 0); }
  /* Ce qui est déjà payé ne s'affiche jamais (le propriétaire, 29/12/2026 : « les services ou factures déjà payés ne doivent pas s'afficher »).
     Ce qui attend encore à la caisse pour ce client et ce véhicule. ok : la vente entière est à payer, elle peut venir sur la facture ; sinon why dit pourquoi elle garde la sienne.
     Cochée d'avance : le même matricule, ou sans matricule mais faite depuis l'arrivée du véhicule (pas pour un garagiste : il a plusieurs voitures). */
  function joinLoad(r) {
    var a = A(), db = a.db, key = r.clientKey || keyOf(r.phone), pl = plateN(r.plate), d0 = r.dateIn || (r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : ''), C = window.SU_CLIENTS || {}, cr = C.rec ? C.rec(key) : null, gar = !!(cr && C.catOf && C.catOf(cr) === 'garagiste');
    if (r.saleNo || String(key || '').length < 11 || !money()) return Promise.resolve({ l: [] });
    /* Services et Parking (v1039) : ce qui est encore à payer pour ce véhicule, lu par le relais (svAtelier) ; 3,5 secondes au plus, sinon la carte le dit et la réparation se facture quand même. */
    var SV = pl.length < 4 || !C.waCall ? Promise.resolve([]) : Promise.race([C.waCall('/wa/service', { action: 'atelier', key: key, plate: r.plate, rep: r.id }), new Promise(function (ok) { setTimeout(function () { ok(null); }, 3500); })]).then(function (j) {
      return !j ? null : (j.list || []).map(function (x) { return { k: x.k, id: x.id, no: x.no || '', day: x.day || '', txt: x.txt || '', ht: x.ht, left: x.left, ok: x.ok, why: x.why || '', on: !!(x.ok && x.pre), same: true, own: x.sale || null, s: { items: x.items || [], discount: x.disc || 0, total: x.left, company: x.co } }; });
    }).catch(function () { return null; });
    return Promise.all([joinSales(), SV]).then(function (g) { return { l: (g[1] || []).concat(g[0].l), err: g[0].err, esv: g[1] === null }; });
    function joinSales() { return db.collection('sales').where('clientKey', '==', key).get().then(function (q) {
      var c = []; q.forEach(function (d) {
        var s = Object.assign({ id: d.id }, d.data()), sp = plateN((s.vehicle || {}).plate || s.plate); if (s.status === 'annulee' || s.pay !== 'credit' || s.source === 'atelier' || s.repairId || s.act === 'agro' || s.service || s.parking || s.lot || s.offline || /^saau-/.test(s.id) || !(+s.total > 0) || (sp && pl && sp !== pl)) return;
        c.push({ s: s, id: s.id, no: s.no || '', day: s.day || '', ht: saleHT(s), same: !!(sp && sp === pl), sans: !sp });
      });
      return Promise.all(c.map(function (x) {
        return Promise.all([db.collection('payments').where('saleId', '==', x.id).get(), db.collection('returns').where('saleId', '==', x.id).get().catch(function () { return null; })]).then(function (g) {
          var paid = 0, back = 0; g[0].forEach(function (d) { paid += +d.data().amount || 0; }); if (g[1]) g[1].forEach(function (d) { var v = d.data(); if (v.st === 'annule') return; back++; if (v.refundMode === 'avoir') paid += +v.amount || 0; }); /* un avoir paie aussi la facture */
          x.left = Math.max(0, Math.round((+x.s.total || 0) - paid));
          x.why = back ? 'articles rendus' : paid > 0 ? 'déjà payée en partie' : x.s.sub && +x.s.sub.tva > 0 && String(x.day).slice(0, 7) !== today().slice(0, 7) ? 'sa TVA est du mois d\'avant' : '';
          x.ok = !x.why; x.on = x.ok && (x.same || (!gar && x.day >= d0)); return x;
        });
      }));
    }).then(function (l) { return { l: window.SU_NEUF(l.filter(function (x) { return x.ok || x.left > 0; }), function (x) { return x.day; }) }; }).catch(function () { return { l: [], err: 1 }; }); }
  }
  function joinOn(J) { return ((J && J.l) || []).filter(function (x) { return x.ok && x.on; }); }
  /* La réparation avec les ventes cochées : c'est elle qu'on facture. */
  function joined(r, J) {
    var l = joinOn(J), P, L, X = [], dc = 0, now = Date.now(); if (!l.length) return r; P = partsOf(r); L = laborOf(r);
    l.forEach(function (x) { dc += Math.round(+x.s.discount || 0); (x.s.items || []).forEach(function (i) {
      if (x.k) { var z = clean({ k: uid(), name: i.name || '', ref: i.ref || '', qty: +i.qty || 0, price: +i.price || 0, warranty: i.warranty || '', cat: i.kind === 'diag' ? 'Diagnostic' : i.cat || '', unit: i.unit || '', kind: i.kind === 'parking' ? 'parking' : '', from: x.no, fromId: x.id, fromDay: x.day, fromAt: now }); z[x.k] = x.id; z.mo = isMoI(i); z.mech = []; X.push(z); return; } /* v1039 */
      var mo = isMoI(i), y = clean({ k: uid(), pid: mo ? '' : i.pid || '', name: i.name || '', ref: i.ref || '', qty: +i.qty || 0, price: +i.price || 0, warranty: i.warranty || '', serial: i.serial || '', cat: i.kind === 'diag' ? 'Diagnostic' : i.cat || '', unit: mo ? '' : i.unit || '', from: x.no, fromId: x.id, fromDay: x.day, fromAt: now }); y.mech = []; (mo ? L : P).push(y); }); });
    return Object.assign({}, r, { parts: P, labor: L, svl: X, _jn: true, diag: [], discount: Math.round(+r.discount || 0) + dc, joinDisc: Math.round(+r.joinDisc || 0) + dc });
  }
  function frC(k) { return fr(k).replace(/\/20(\d\d)$/, '/$1'); }
  function fromTx(x) { return x.sv ? 'Service ' + (x.from || '') : x.pk ? 'Parking ' + (x.from || '') : x.from ? 'Pris au comptoir le ' + frC(x.fromDay || '') + ' (' + x.from + ')' : ''; }
  /* La carte « À payer pour ce véhicule » : la réparation, puis chaque vente à crédit de la caisse, à cocher ou décocher ; redessinée par change(). */
  function joinCard(box, r, J, change) {
    var a = A(), esc = a.esc, l = (J && J.l) || []; if (!box) return; var esv = J && J.esv ? '<div class="note warn small"><div>Services et Parking ne se lisent pas (réseau). Regardez leurs pages avant de facturer ce véhicule.</div></div>' : ''; if (!l.length) { box.innerHTML = esv + (J && J.err ? '<div class="note warn small"><div>Les ventes à crédit du comptoir ne se lisent pas (réseau). Regardez la fiche du client avant de facturer.</div></div>' : ''); return; }
    var R = joined(r, J), s = sums(R), s0 = sums(r), F = function (v) { return a.fmt(v) + ' F'; };
    var what = function (x) { return (x.s.items || []).map(function (i) { return i.name + (+i.qty === 1 ? '' : ' × ' + a.qty(i.qty)); }).join(', '); };
    var hd = function (x) { return x.k === 'sv' ? 'Service ' + x.no : x.k === 'pk' ? 'Parking ' + x.txt : 'Pris au comptoir le ' + frC(x.day); }, sub = function (x) { return x.k === 'sv' ? x.txt + (x.own ? ' · facture ' + x.own.no + ', pas encore payée' : '') : x.k === 'pk' ? x.no + (x.own ? ' · facture ' + x.own.no + ', pas encore payée' : '') : x.no + ' · ' + what(x) + (x.sans ? ' · matricule pas noté sur cette vente' : ''); };
    box.innerHTML = esv + '<div class="card list jn-b"><div class="card-h">À payer pour ce véhicule</div><div class="item"><span class="grow"><b>Réparation ' + esc(r.no || '') + '</b><div class="small muted">Pièces et main d\'œuvre de l\'atelier</div></span><b>' + F(s0.ht) + '</b></div>' +
      l.map(function (x, i) { var t = '<span class="grow"><b>' + esc(hd(x)) + '</b><div class="small muted">' + esc(sub(x)) + '</div>' + (x.ok ? '' : '<div class="small" style="color:var(--rouge)">Garde sa facture : ' + esc(x.why) + '. Il reste ' + F(x.left) + ' à payer dessus.</div>') + '</span>'; return x.ok ? '<label class="item" style="cursor:pointer"><input type="checkbox" data-jn="' + i + '"' + (x.on ? ' checked' : '') + '>' + t + '<b>' + F(x.ht) + '</b></label>' : '<div class="item">' + t + '</div>'; }).join('') +
      (s.rate ? '<div class="item"><span class="grow muted">TVA ' + s.rate + ' %, sur le tout</span><span>' + F(s.tva) + '</span></div>' : '') + '<div class="item"><b class="grow">Total, une seule facture</b><b style="font-size:20px">' + F(s.total) + '</b></div>' +
      (l.some(function (x) { return x.ok && x.on && x.s.company && x.s.company !== (r.company || 'SA'); }) ? '<div class="small muted" style="padding:4px 14px 10px">Une ligne était au nom de l\'autre société : tout passe au nom de ' + esc((companies()[r.company || 'SA'] || {}).name || '') + (s.rate ? ', TVA comprise dans ce total' : ', sans TVA') + '.</div>' : '') + '</div>';
    box.querySelectorAll('[data-jn]').forEach(function (c) { c.onchange = function () { l[+c.dataset.jn].on = c.checked; joinCard(box, r, J, change); if (change) change(); }; });
  }
  /* Juste avant d'écrire : chaque vente cochée est relue au serveur ; payée, annulée ou changée entre-temps, rien n'est fait. */
  function joinCheck(l) {
    var db = A().db; return Promise.all(l.filter(function (x) { return !x.k; }).map(function (x) { return Promise.all([db.collection('sales').doc(x.id).get({ source: 'server' }), db.collection('payments').where('saleId', '==', x.id).get({ source: 'server' })]).then(function (g) { var s = g[0].exists ? g[0].data() : {}; if (s.status === 'annulee' || s.pay !== 'credit' || Math.round(+s.total || 0) !== Math.round(+x.s.total || 0) || g[1].size) { var e = new Error('JOIN'); e.no = x.no; throw e; } }); }));
  }
  /* Depuis la caisse : le véhicule choisi est-il à l'atelier ? Ses pièces vont alors sur sa réparation au lieu de faire une facture à part. */
  function openRep(plate, key) { /* sans matricule choisi : d'après le client, s'il a une seule voiture à l'atelier */
    var a = A(), p = plateN(plate), k = String(key || ''); if ((p.length < 4 && (p || k.length < 11)) || !(money() || canWork())) return Promise.resolve(null);
    return a.db.collection('repairs').where('status', 'in', ACTIVE).get().then(function (q) { var l = []; q.forEach(function (d) { var r = Object.assign({ id: d.id }, d.data()); if (ACTIVE.indexOf(stOf(r)) >= 0 && !r.saleNo && (p ? plateN(r.plate) === p : (r.clientKey || keyOf(r.phone)) === k)) l.push(r); }); if (!p && l.length > 1) return null; l.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); }); return l[0] || null; }).catch(function () { return null; });
  }
  function addCart(id, cart, disc) {
    var a = A(), ref = a.db.collection('repairs').doc(id), out = null;
    return a.db.runTransaction(function (tx) { return tx.get(ref).then(function (d) {
      var r = d.exists ? Object.assign({ id: d.id }, d.data()) : null; if (!r || r.saleNo || ACTIVE.indexOf(stOf(r)) < 0) throw new Error('CLOS');
      var P = partsOf(r), L = laborOf(r); cart.forEach(function (i) { var mo = isMoI(i), y = clean({ k: uid(), pid: mo ? '' : i.pid || '', name: i.name || '', ref: i.ref || '', qty: +i.qty || 0, price: Math.round(+i.price || 0), warranty: i.warranty || '', cat: mo ? (i.kind === 'diag' ? 'Diagnostic' : '') : '' }); y.mech = []; (mo ? L : P).push(y); });
      var up = { parts: P, labor: L, diag: [] }; if (disc > 0) up.discount = Math.round(+r.discount || 0) + Math.round(disc); out = Object.assign({}, r, up); tx.update(ref, up);
    }); }).then(function () { a.log('atelier', a.myName() + ' : ' + out.no + ' (' + (out.plate || '') + ') · ajouté depuis le comptoir : ' + cart.map(function (i) { return i.name + ' × ' + a.qty(i.qty); }).join(', ').slice(0, 200)); return { no: out.no, total: total(out), over: overQuote(out), ok: accepted(out) }; });
  }
  /* Après la fiche de réception (demande du propriétaire, 05/12/2026) : on choisit ce qu'on veut, un devis ou une facture, les deux sont toujours là,
     puis qui facture. Rien n'est figé : la société, le client, le véhicule, la date de sortie, les pièces, les prix et la main d'œuvre se changent
     à tout moment, sans rien refaire. Les étapes sautées sont notées « passée » dans le parcours (qui et quand). */
  var SKIPPABLE = ['diagnostic', 'devis', 'pieces', 'travaux', 'controle', 'prete'];
  function skipSteps(r, keys) { var a = A(), d = flowDone(r), up = {}; keys.forEach(function (k) { if (!d[k]) up['steps.' + k] = { at: Date.now(), by: a.S.email, byName: a.myName(), skip: true }; }); return up; }
  function canChoose(r) { var i = flowStep(r), k = i < FLOW.length ? FLOW[i][0] : ''; return ACTIVE.indexOf(stOf(r)) >= 0 && (k === 'diagnostic' || k === 'devis') && !r.quote && !r.saleNo && money() && canDo(r, 'devis'); }
  function coSeg(r, id) { return '<div class="seg co-seg" id="' + id + '">' + ['SA', 'SUNUS'].map(function (k) { return '<button type="button" data-co="' + k + '" class="' + ((r.company || 'SA') === k ? 'on' : '') + '">' + (k === 'SA' ? 'Saloum Automobile<br><small>sans TVA</small>' : 'Saloum Univers Services Groupe<br><small>TVA 18 %</small>') + '</button>'; }).join('') + '</div>'; }
  function setCo(r, co) { var a = A(); if (co === (r.company || 'SA')) return Promise.resolve(); return a.db.collection('repairs').doc(r.id).update({ company: co }).then(function () { a.log('atelier', a.myName() + ' : ' + r.no + ' · facturé par ' + ((companies()[co] || {}).name || co)); a.toast('Société : ' + ((companies()[co] || {}).name || co)); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }
  function choiceCard(r) {
    if (!canChoose(r)) return '';
    return '<div class="card pad at-choix" id="rCh"><b class="at-chT">Que fait-on maintenant ?</b><div class="small muted">Un devis ou une facture : les deux sont possibles, prenez celui que vous voulez.</div>' +
      '<div class="at-ch2"><button type="button" id="rChQ"><span class="ic">🧾</span><span><b>Un devis</b><small>Le client reçoit le prix et donne son accord. Le stock ne bouge pas.</small></span></button>' +
      '<button type="button" id="rChF"><span class="ic">💳</span><span><b>Une facture</b><small>On facture tout de suite, sans devis. Les pièces sortent du stock.</small></span></button></div>' +
      '<div class="field" style="margin-top:12px"><span>Qui facture ?</span>' + coSeg(r, 'rChCo') + '</div><div class="small muted">La société se change plus tard aussi, sans rien refaire.</div></div>';
  }
  /* Le devis suit tout seul : tant que le client n'a pas donné son accord, une pièce, un prix, la main d'œuvre, la société ou la date de sortie
     qui change met le devis à jour, avec le même numéro. Après l'accord rien ne change tout seul : si le prix monte, il faut l'avenant accepté. */
  var AUTOQ = {};
  function autoQuote(r) {
    var a = A(), q = r && r.quote; if (!q || q.accord || accepted(r) != null || ACTIVE.indexOf(stOf(r)) < 0 || r.saleNo || !money() || !canDo(r, 'devis')) return;
    r = own(r); var s = sums(r), sig = quoteSig(r), delay = r.plannedOut || q.delay || '';
    if (q.sig === sig && (q.delay || '') === delay) return;
    if (!(s.total > 0) || partsOf(r).some(function (x) { return !(x.price > 0); }) || laborOf(r).some(function (x) { return !(x.price > 0); })) return; /* une ligne sans prix : on attend */
    var key = sig + '|' + delay; if (AUTOQ[r.id] === key) return; AUTOQ[r.id] = key;
    var sub = function (x) { return clean({ name: x.name, ref: x.ref || '', pid: x.pid || '', qty: x.qty, price: x.price, warranty: x.warranty || '' }); };
    var up = { 'quote.sig': sig, 'quote.disc': s.disc, 'quote.ht': s.ht, 'quote.tva': s.tva, 'quote.rate': s.rate, 'quote.total': s.total, 'quote.parts': partsOf(r).map(sub), 'quote.labor': laborOf(r).map(function (x) { return { name: x.name, qty: x.qty, price: x.price }; }), 'quote.delay': delay, 'quote.upAt': Date.now(), 'quote.upBy': a.myName() };
    if (q.sentAt) up['quote.stale'] = true; /* le client a reçu l'ancienne version : à renvoyer */
    a.db.collection('repairs').doc(r.id).update(up).then(function () { if (q.total !== s.total) a.log('atelier', a.myName() + ' : ' + r.no + ' · devis ' + q.no + ' mis à jour : ' + a.fmt(q.total) + ' F → ' + a.fmt(s.total) + ' F'); a.toast('Devis ' + q.no + ' mis à jour'); }).catch(function () { AUTOQ[r.id] = ''; });
  }
  /* Catalogues gardés en mémoire quelques minutes. */
  var cache = {};
  function pId(id) { var a = A(); return a.prettyId ? a.prettyId(id || '') : (id || ''); }
  function list(col, q) {
    var c = cache[col]; if (c && Date.now() - c.t < 120e3) return Promise.resolve(c.l);
    var a = A(), keep = function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); cache[col] = { t: Date.now(), l: l }; return l; };
    /* Lecture rapide (vérification du 13/12/2026, v798) : les clients viennent de live() (une seule liste pour tout le logiciel, toujours à jour),
       les autres listes de fastGet() (la copie de l'appareil tout de suite, le serveur en même temps). Avant : « Chargement… » ou « Recherche… » plusieurs secondes. */
    if (!q && col === 'clients' && a.live) return new Promise(function (ok) { var done = false, un = a.live('clients').onSnapshot(function (s) { if (done) return; done = true; ok(keep(s)); setTimeout(function () { try { un(); } catch (e) {} }, 0); }, function () { if (!done) { done = true; ok([]); } }); });
    var qq = q || a.db.collection(col);
    return (a.fastGet ? a.fastGet(qq, keep) : qq.get()).then(keep).catch(function () { return []; });
  }
  function mechs() { return list('mechanics').then(function (l) { return l.filter(function (m) { return m.active !== false; }).sort(function (x, y) { return String(x.name).localeCompare(y.name); }); }); }
  function labors() { return list('labor').then(function (l) { return l.filter(function (m) { return m.active !== false; }).sort(function (x, y) { return String(x.name).localeCompare(y.name); }); }); }
  /* Barre de l'atelier : les mêmes rubriques que l'autre logiciel. */
  function nav(cur) {
    var a = A(), L = [['', 'Réparations']].concat(canWork() || money() ? [['fiche', 'Fiche de réception' + (keptNow() ? '<span class="at-kept">en cours</span>' : '')]] : []).concat([['rdv', 'Rendez-vous'], ['main-oeuvre', 'Main d\'œuvre'], ['vehicules', 'Véhicules'], ['intervenants', 'Intervenants']]);
    if (money()) L.push(['vente', 'Vente de services'], ['factures', 'Factures de services']);
    return '<div class="chips toptabs at-nav">' + L.map(function (x) { return '<a class="chip' + (cur === x[0] ? ' on' : '') + '" href="#/atelier' + (x[0] ? '/' + x[0] : '') + '">' + x[1] + '</a>'; }).join('') + '</div>';
  }

  window.SU_VIEWS.atelier = function (arg) {
    if (isOuvrier()) return arg ? viewJob(arg) : viewJobs();
    var p = String(arg || '').split('/');
    if (p[0] === 'fiche') { viewList(); if (canWork() || money()) { try { history.replaceState(history.state, '', '#/atelier'); } catch (e) {} setTimeout(function () { accueilSheet(); }, 50); } return; }
    if (p[0] === 'rdv') return viewRdv(p[1]); /* #/atelier/rdv/<numéro> : ouvre ce rendez-vous pour le modifier */
    if (p[0] === 'main-oeuvre') return viewLabor();
    if (p[0] === 'vehicules') return viewVehicles(p[1]);
    if (p[0] === 'intervenants') return viewMechs();
    if (p[0] === 'vente' && money()) return viewServiceSale();
    if (p[0] === 'factures' && money()) return viewServiceInvoices();
    if (p[0] && (p[1] === 'reception' || p[1] === 'sortie')) return viewState(p[0], p[1]);
    if (p[0]) return viewRepair(p[0]);
    return viewList();
  };

  // ---------- Liste des réparations ----------
  var LF = { st: 'tous', mech: '', from: '', to: '', q: '', step: -1 };
  function viewList() {
    var a = A(), esc = a.esc;
    a.shell('atelier', '<div class="stack">' + nav('') + '<div class="head"><div><h1>Réparations</h1><div class="muted">Les véhicules à l\'atelier : pièces et main d\'œuvre, jusqu\'à la facture.</div></div>' + '' + '</div>' +
      '<div class="chips" id="rF" hidden></div>' +
      '<div class="fl-board" id="rB"></div>' +
      '<div class="card at-filt"><label class="search">' + a.I.search + '<input id="rq" type="search" placeholder="Plaque, client, modèle, numéro…" aria-label="Recherche" value="' + esc(LF.q) + '"></label>' +
      '<select class="input" id="rM" aria-label="Intervenant"><option value="">Tous les intervenants</option></select>' +
      '<label class="field at-d"><span>Entrée du</span><input class="input" type="date" id="rD1" value="' + esc(LF.from) + '"></label><label class="field at-d"><span>au</span><input class="input" type="date" id="rD2" value="' + esc(LF.to) + '"></label></div>' +
      '<div class="card" id="rL"><div class="empty">Chargement…</div></div></div>');
    var all = [];
    mechs().then(function (m) { var s = document.getElementById('rM'); if (s) s.innerHTML += m.map(function (x) { return '<option' + (LF.mech === x.name ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join(''); });
    var rpf = null;
    var draw = function () {
      var qq = LF.q.trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(qq) : null; if (QR) qq = '';
      var base = all.filter(function (r) {
        if (qq && (rpf ? rpf.hay({ mat: r.plate, cli: [r.clientName, r.phone].join(' '), mod: [r.brand, r.model].join(' '), no: r.no }) : [r.no, r.plate, r.brand, r.model, r.clientName, r.phone].join(' ')).toLowerCase().indexOf(qq) < 0 && !((!rpf || rpf.on('mat')) && plateN(r.plate).indexOf(plateN(qq)) >= 0)) return false;
        var d = r.dateIn || (r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '');
        if (LF.from && d < LF.from) return false; if (LF.to && d > LF.to) return false; if (QR && !window.SU_FIND.inR(QR, d)) return false;
        if (LF.mech && !((r.lead && r.lead.name === LF.mech) || partsOf(r).concat(laborOf(r)).some(function (x) { return (x.mech || []).indexOf(LF.mech) >= 0; }))) return false;
        return true;
      });
      var cnt = { tous: base.length }; base.forEach(function (r) { var s = stOf(r); cnt[s] = (cnt[s] || 0) + 1; });
      document.querySelectorAll('#rF .cnt').forEach(function (c) { c.textContent = cnt[c.dataset.c] || ''; });
      /* Le tableau par étapes : combien de voitures à chaque étape du parcours (voitures encore à l'atelier). */
      var bc = FLOW.map(function () { return 0; }); base.forEach(function (r) { if (stOf(r) === 'annulee') return; var i = flowStep(r); if (i < FLOW.length) bc[i]++; });
      var nOut = base.filter(function (r) { return stOf(r) !== 'annulee' && flowStep(r) >= FLOW.length; }).length, nX = base.filter(function (r) { return stOf(r) === 'annulee'; }).length;
      document.getElementById('rB').innerHTML = FLOW.map(function (f, i) { return '<button type="button" class="fl-b' + (LF.step === i ? ' on' : '') + (bc[i] ? '' : ' zero') + '" data-stp="' + i + '"><b>' + bc[i] + '</b><span>' + (i + 1) + '. ' + f[1] + '</span></button>'; }).join('') +
        '<div class="fl-more"><button type="button" class="chip' + (LF.step === 10 ? ' on' : '') + '" data-stp="10">Sortis ✓ ' + nOut + '</button><button type="button" class="chip' + (LF.step === 11 ? ' on' : '') + '" data-stp="11">Annulés ' + nX + '</button></div>';
      document.querySelectorAll('#rB [data-stp]').forEach(function (b) { b.onclick = function () { var i = +b.dataset.stp; LF.step = LF.step === i ? -1 : i; draw(); }; });
      /* Sans choix : les voitures encore à l'atelier. Les sorties et annulées se voient avec leurs boutons. */
      var rows = base.filter(function (r) { var x = stOf(r) === 'annulee', i = flowStep(r); if (LF.step === 11) return x; if (x) return false; if (LF.step === 10) return i >= FLOW.length; if (LF.step >= 0) return i === LF.step; return i < FLOW.length; });
      var M = money();
      document.getElementById('rL').innerHTML = rows.length ? '<div class="at-scroll"><table class="at-tb"><thead><tr><th>Réparation</th><th>Véhicule</th><th>Client</th><th>Responsable</th><th>Étape</th>' + (M ? '<th class="r">Pièces</th><th class="r">Main d\'œuvre</th><th class="r">Total</th>' : '') + '</tr></thead><tbody>' + rows.map(function (r) {
        var s = sums(r), st = stOf(r), d = r.dateIn || (r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '');
        return '<tr data-go="' + esc(r.id) + '"><td><b>' + esc(r.no || '') + '</b><div class="small muted">Entrée le ' + fr(d) + '</div></td><td><span class="plate">' + esc(r.plate || '—') + '</span><div class="small muted">' + esc([r.brand, r.model].filter(Boolean).join(' ') + (r.year ? ' (' + r.year + ')' : '')) + '</div></td><td>' + esc(r.clientName || '') + '</td><td>' + esc((r.lead && r.lead.name) || 'Non désigné') + (r.assigneeName ? '<div class="small muted">Confié à ' + esc(r.assigneeName) + '</div>' : '') + '</td><td>' + (st === 'annulee' ? '<span class="badge st-annulee">Annulée</span>' : '') + (st !== 'annulee' ? '<div class="small fl-mini">' + (flowStep(r) >= FLOW.length ? 'Sorti ✓' : (flowStep(r) + 1) + '/10 · ' + FLOW[flowStep(r)][1]) + (r.waitParts && flowStep(r) === 4 ? ' · attend pièces' : '') + '</div>' : '') + (r.saleNo ? '<div class="small muted">' + esc(r.saleNo) + '</div>' : '') + '</td>' +
          (M ? '<td class="r">' + a.fmt(s.parts) + '</td><td class="r">' + a.fmt(s.mo) + '</td><td class="r"><b>' + a.fmt(s.total) + ' F</b></td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty">' + (all.length ? 'Aucune réparation pour ce choix.' : 'Aucune réparation pour le moment.') + '</div>';
      document.querySelectorAll('#rL [data-go]').forEach(function (t) { t.onclick = function () { location.hash = '#/atelier/' + t.dataset.go; }; });
    };
    document.getElementById('rq').oninput = function (e) { LF.q = e.target.value; draw(); };
    /* Petit filtre avant d'écrire : matricule, client, modèle ou numéro. */
    rpf = window.SU_FIND ? window.SU_FIND.pageFilter('rq', 'reparations', [['tout', 'Tout'], ['mat', 'Matricule', 'Matricule (ex. AA 508 CV)'], ['cli', 'Client', 'Nom ou téléphone du client'], ['mod', 'Modèle', 'Marque ou modèle'], ['no', 'Numéro', 'Numéro de la réparation']], function () { draw(); }) : null;
    document.getElementById('rM').onchange = function () { LF.mech = this.value; draw(); };
    document.getElementById('rD1').onchange = function () { LF.from = this.value; draw(); };
    document.getElementById('rD2').onchange = function () { LF.to = this.value; draw(); };
    if (false) document.getElementById('rF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; LF.st = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('rN'); if (n) n.onclick = function () { newRepair(); };
    a.sub(a.db.collection('repairs').orderBy('createdAt', 'desc').limit(500).onSnapshot(function (s) { all = []; s.forEach(function (d) { var r = d.data(); r.id = d.id; all.push(r); }); draw(); syncJobs(all); }, function () { document.getElementById('rL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  }
  function jobOf(r) { return clean({ no: r.no || '', plate: r.plate || '', brand: r.brand || '', model: r.model || '', status: stOf(r), complaint: String(r.complaint || '').slice(0, 500), diagnosis: String(r.diagnosis || '').slice(0, 1000), tasks: laborOf(r).map(function (x) { return x.name; }).concat(partsOf(r).map(function (x) { return 'Pièce : ' + x.name + (x.qty > 1 ? ' × ' + x.qty : ''); })).slice(0, 60), createdAt: r.createdAt || Date.now(), updatedAt: Date.now() }); }
  var jobSeen = {};
  function syncJobs(list) {
    if (!(canWork() || money())) return; var a = A(), since = Date.now() - 120 * 864e5;
    list.forEach(function (r) {
      if (!r.id || (ACTIVE.indexOf(stOf(r)) < 0 && !jobSeen[r.id] && (r.createdAt || 0) < since)) return;
      var j = jobOf(r), sig = [j.no, j.plate, j.brand, j.model, j.status, j.complaint, j.diagnosis, (j.tasks || []).join(','), flowStep(r)].join('|'); /* flowStep : l'écran de l'ouvrier suit l'étape tout de suite (v957) */
      if (jobSeen[r.id] === sig) return; jobSeen[r.id] = sig;
      a.db.collection('jobs').doc(r.id).set(j, { merge: true }).catch(function () {});
    });
  }
  function viewJobs() {
    var a = A(), esc = a.esc;
    a.shell('atelier', '<div class="stack"><div class="head"><div><h1>Mes voitures</h1><div class="muted">Les voitures qu\'on vous a confiées. Touchez une voiture pour envoyer les photos des pièces au bureau.</div></div></div><div class="card list" id="jL"><div class="empty">Chargement…</div></div></div>');
    var JA = {}, JB = {}, jdraw;
    /* Voitures où il est le premier intervenant (assignee) ou l'un des intervenants (assignEmails). */
    a.sub(a.db.collection('jobs').where('assignEmails', 'array-contains', a.S.email).onSnapshot(function (q) { JB = {}; q.forEach(function (d) { JB[d.id] = d; }); if (jdraw) jdraw(); }, function () {}));
    a.sub(a.db.collection('jobs').where('assignee', '==', a.S.email).onSnapshot(jdraw = function (q0) {
      if (q0 && q0.forEach) { JA = {}; q0.forEach(function (d) { JA[d.id] = d; }); }
      var q = []; Object.keys(JA).forEach(function (k) { q.push(JA[k]); }); Object.keys(JB).forEach(function (k) { if (!JA[k]) q.push(JB[k]); });
      var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; if (ACTIVE.indexOf(x.status) >= 0) l.push(x); }); l.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); });
      document.getElementById('jL').innerHTML = l.length ? l.map(function (r) { return '<a class="item" href="#/atelier/' + esc(r.id) + '"><span class="plate">' + esc(r.plate || '—') + '</span><div class="grow"><b>' + esc([r.brand, r.model].filter(Boolean).join(' ') || 'Véhicule') + '</b><div class="small muted ellipsis">' + esc(r.complaint || '') + '</div></div><span class="badge grey">' + (r.photos || []).length + ' photo(s)</span></a>'; }).join('') : '<div class="empty">Aucune voiture ne vous est confiée pour le moment.</div>';
    }, function () { document.getElementById('jL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  }
  /* L'ouvrier dit lui-même que son travail est fini (v957) : avant, l'étape à son nom ne pouvait être validée que par lui (ou le gérant), et son écran n'avait aucune touche.
     Sa voiture (« Mes voitures ») a maintenant « Diagnostic terminé » puis « Travaux terminés », seulement quand c'est l'étape à faire et que c'est à lui (étapes dans l'ordre, rien de sauté).
     Il ne lit pas la réparation (client, prix) : le relais (/wa/atelier/etape) lui dit seulement l'étape et l'enregistre pour lui, comme flowSet(). */
  function jobStep(id, act) { return window.SU_CLIENTS.waCall('/wa/atelier/etape', Object.assign({ id: id, name: A().myName() }, act || {})); }
  var JOBT = { diagnostic: ['Diagnostic terminé', 'Diagnostic', 'Ce que vous avez trouvé'], travaux: ['Travaux terminés', 'Travaux effectués', 'Ce qui a été fait'] };
  function jobStepHTML(x) {
    var esc = A().esc, note = function (t, w) { return '<div class="note small' + (w ? ' warn' : '') + '"><div>' + t + '</div></div>'; };
    if (!x) return '';
    if (x.err) return note('Votre touche pour dire « travail fini » a besoin du réseau.') + '<button type="button" class="btn ghost full" id="jRe" style="margin-top:8px">Réessayer</button>';
    if (!x.k) return '';
    if (x.wait === 'annulee') return '';
    if (x.wait === 'sorti') return note('Ce véhicule est sorti de l\'atelier. Le travail reprend à son retour.');
    if (x.wait === 'accord') return note('Attendez avant de continuer : le bureau doit d\'abord avoir l\'accord du client.', 1);
    if (x.mine) return '<button type="button" class="btn full" id="jOk">' + JOBT[x.k][0] + '</button>';
    if (JOBT[x.k]) return note('Étape en ce moment : <b>' + esc(x.etape) + '</b>, à faire par <b>' + esc(x.qui || 'la personne désignée') + '</b>.');
    return note(x.n > 5 ? 'Les travaux sont notés finis. Étape en ce moment : <b>' + esc(x.etape) + '</b>, au bureau.' : 'Étape en ce moment : <b>' + esc(x.etape) + '</b>. Votre touche s\'affichera ici quand ce sera à vous.');
  }
  function jobDone(r, x, after) {
    var a = A(), esc = a.esc, L = JOBT[x.k];
    a.sheet('<h2>' + L[1] + '</h2><div class="small muted">' + esc((r.plate || '') + ' · ' + [r.brand, r.model].filter(Boolean).join(' ')) + (r.complaint ? '<br>Travail demandé : ' + esc(r.complaint) : '') + '</div><label class="field"><span>' + L[2] + '</span><textarea class="input" id="oT" rows="5" maxlength="1500" style="height:auto;padding:10px 12px">' + esc(x.text || '') + '</textarea></label><div class="dg-w" id="oPh"></div><button class="btn full" id="oGo">Enregistrer : ' + L[0].toLowerCase() + '</button>',
      function (el, close) { dgMount(el.querySelector('#oPh'), r, x.k === 'travaux' ? ['reparation'] : ['remarque', 'diagnostic'], true, el); el.querySelector('#oGo').onclick = function () {
        var v = el.querySelector('#oT').value.trim(), btn = this; if (v.length < 3) return a.toast('Écrivez quelques mots sur ce que vous avez fait'); btn.disabled = true;
        jobStep(r.id, { step: x.k, text: v }).then(function (j) { close(); a.toast(L[0] + ' : c\'est noté, le bureau est prévenu'); after(j); })
          .catch(function (e) { btn.disabled = false; if (e && e.etat) { close(); after(e); } a.toast(e && e.error ? 'Pas enregistré : ' + e.error : 'Pas enregistré : vérifiez le réseau, puis touchez encore.'); });
      }; });
  }
  function viewJob(id) {
    var a = A(), esc = a.esc, info = null, cur = null, ask = 0;
    a.shell('atelier', '<div class="stack" id="jv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var paint = function () {
      var b = document.getElementById('jSt'); if (!b) return; var h = jobStepHTML(info); if (b._h !== h) { b.innerHTML = h; b._h = h; } b.hidden = !h;
      var ok = b.querySelector('#jOk'), re = b.querySelector('#jRe');
      if (ok) ok.onclick = function () { jobDone(cur, info, function (j) { info = j.etat || info; paint(); }); };
      if (re) re.onclick = function () { re.disabled = true; look(); };
    };
    var look = function () { var n = ++ask; jobStep(id).then(function (j) { if (n === ask) { info = j.etat; paint(); } }, function () { if (n === ask) { if (!info || info.err) info = { err: 1 }; paint(); } }); };
    a.sub(a.db.collection('jobs').doc(id).onSnapshot(function (d) {
      var el = document.getElementById('jv'); if (!el) return;
      if (!d.exists) { el.innerHTML = '<a href="#/atelier" class="small">‹ Voitures</a><div class="card"><div class="empty">Voiture introuvable.</div></div>'; return; }
      var r = Object.assign({ id: d.id }, d.data()), ph = pcs(r); cur = r;
      el.innerHTML = '<a href="#/atelier" class="small">‹ Voitures</a><div class="head"><div class="row" style="align-items:center"><span class="plate big">' + esc(r.plate) + '</span><div><h1 style="font-size:20px">' + esc([r.brand, r.model].filter(Boolean).join(' ') || 'Véhicule') + '</h1><div class="muted small">' + esc(r.no) + '</div></div></div><span class="badge grey">' + esc(STL[r.status] || '') + '</span></div>' +
        '<div class="card"><div class="item" style="display:block"><div class="small muted">Travail demandé</div><div style="white-space:pre-line">' + esc(r.complaint || '—') + '</div></div>' + (r.diagnosis ? '<div class="item" style="display:block"><div class="small muted">Diagnostic</div><div style="white-space:pre-line">' + esc(r.diagnosis) + '</div></div>' : '') + '</div>' +
        ((r.tasks || []).length ? '<div class="card"><div class="card-h">Travaux et pièces sur cette voiture</div><div class="list">' + r.tasks.map(function (t) { return '<div class="item">' + esc(t) + '</div>'; }).join('') + '</div></div>' : '') +
        '<div id="jSt" hidden></div>' +
        '<div class="card"><div class="card-h">Photos du diagnostic et de la réparation</div><div class="dg-p" id="jDg"></div></div>' +
        '<button class="btn full" id="jPh" style="height:52px;font-size:16px">' + 'Photographier une pièce</button>' +
        '<div class="card"><div class="card-h">Photos des pièces envoyées <span class="muted small">' + ph.length + '</span></div>' + (ph.length ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;padding:10px 12px">' + ph.map(function (p) { return '<div><img src="' + esc(p.url) + '" alt="' + esc(KIND[p.kind] || '') + '" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:8px;display:block;background:#f3f3f3"><span class="small" style="color:var(--' + (p.kind === 'ancienne' ? 'orange' : 'vert') + ')">' + esc(KIND[p.kind] || '') + '</span></div>'; }).join('') + '</div>' : '<div class="empty">Pas encore de photo. Photographiez l\'ancienne pièce puis la nouvelle.</div>') + '</div>' +
        '<div class="note small">Les photos arrivent tout de suite dans le dossier de la voiture, au bureau. C\'est le bureau qui les envoie au client.</div>';
      el.querySelector('#jPh').onclick = function () { photoAdd(r); }; dgMount(el.querySelector('#jDg'), r, DGK, true);
      paint(); look(); /* l'étape du moment, relue à chaque changement de la voiture */
    }, function () { var el = document.getElementById('jv'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture refusée.</div></div>'; }));
  }
  /* Ne remplace pas une information déjà connue par une case laissée vide. */

  /* Une fiche de réception commencée et gardée (moins de 24 heures) : l'onglet le dit, pour qu'on pense à la finir. */
  function keptNow() { try { var d = JSON.parse(localStorage.getItem('su_fiche_' + (A().S.email || '')) || 'null'); return !!(d && d.f && Date.now() - d.at <= 6048e5); } catch (e) { return false; } }
  function navKept() { var l = document.querySelector('.at-nav a[href="#/atelier/fiche"]'); if (l) l.innerHTML = 'Fiche de réception' + (keptNow() ? '<span class="at-kept">en cours</span>' : ''); }
  /* Photos d'une fiche de réception commencée : gardées dans l'appareil (IndexedDB) tant que la fiche n'est pas enregistrée.
     Si l'appareil refuse ce stockage, la fiche marche quand même : seules les photos seront à reprendre. */
  var FDB = (function () {
    var dbp = null, no = function () { return Promise.reject(new Error('stockage')); };
    var open = function () {
      if (dbp) return dbp; if (!window.indexedDB) return no();
      dbp = new Promise(function (ok, ko) { try { var rq = indexedDB.open('su-fiche', 1); rq.onupgradeneeded = function () { rq.result.createObjectStore('p', { keyPath: 'id' }); }; rq.onsuccess = function () { ok(rq.result); }; rq.onerror = function () { ko(rq.error); }; rq.onblocked = function () { ko(new Error('stockage')); }; } catch (e) { ko(e); } });
      dbp.catch(function () { dbp = null; }); return dbp;
    };
    var tx = function (fn) { return open().then(function (db) { return new Promise(function (ok, ko) { var t = db.transaction('p', 'readwrite'); t.oncomplete = function () { ok(); }; t.onerror = t.onabort = function () { ko(t.error); }; fn(t.objectStore('p')); }); }); };
    var all = function (dk) { return open().then(function (db) { return new Promise(function (ok, ko) { var rq = db.transaction('p', 'readonly').objectStore('p').getAll(); rq.onsuccess = function () { ok((rq.result || []).filter(function (x) { return x.dk === dk; })); }; rq.onerror = function () { ko(rq.error); }; }); }); };
    return {
      put: function (rec) { return tx(function (s) { s.put(rec); }); }, del: function (id) { return tx(function (s) { s.delete(id); }).catch(function () {}); }, all: all,
      clear: function (dk) { return all(dk).then(function (l) { if (!l.length) return; return tx(function (s) { l.forEach(function (x) { s.delete(x.id); }); }); }).catch(function () {}); }
    };
  })();
  /* « Travail en cours » du tableau de bord : effacer la fiche de réception gardée (cases et photos). */
  window.SU_FICHE_DROP = function () { var dk = 'su_fiche_' + (A().S.email || ''); try { localStorage.removeItem(dk); } catch (e) {} return FDB.clear(dk); };

  // ---------- Nouvelle réparation / modifier ----------
  function repairForm(r, opt) {
    var a = A(), esc = a.esc, isNew = !r.id, WZ = !!(opt && opt.wizard) && !r.id, sites = (window.SU_STOCK && window.SU_STOCK.SITES.length ? window.SU_STOCK.SITES : ['Cité Keur Gorgui']), CO = companies();
    var f = function (id, label, v, extra) { return '<label class="field"><span>' + label + '</span><input class="input" id="' + id + '" value="' + esc(v == null ? '' : v) + '"' + (extra || '') + '></label>'; };
    var ta = function (id, label, v, ph) { return '<label class="field"><span>' + label + '</span><textarea class="input" id="' + id + '" rows="3" maxlength="1500" placeholder="' + esc(ph || '') + '" style="height:auto;padding:10px 12px">' + esc(v || '') + '</textarea></label>'; };
    /* Accueil d'un client en étapes (toute la page) : en-tête vert, barre des étapes, Retour et Suivant en bas. */
    var WZT = ['Client', 'Véhicule', 'Que fait-on', 'État', 'Tour', 'Équipements', 'Accord', 'Le travail', 'Vérifier'], WN = WZT.length, WL = []; /* WL : main d'œuvre prévue dès la réception */
    var WZS = { off: false }; /* fiche enregistrée ou remise à zéro : on ne garde plus rien */
    /* Prénom et nom à leur place (demande du propriétaire, 16/12/2026) : jamais tout le nom, ni un prénom, dans la case Nom. */
    var PNOF = (window.SU_CLIENTS && window.SU_CLIENTS.pnOf ? window.SU_CLIENTS.pnOf : function (x) { return { first: x.firstName || '', last: x.lastName || x.name || '' }; }), PN0 = r.firstName || r.lastName || r.clientName ? PNOF({ firstName: r.firstName, lastName: r.lastName, name: r.clientName }) : { first: '', last: '' };
    var EF = WZ ? newState(r.km || '') : null; /* EF : l'état du véhicule à l'arrivée (carrosserie, équipements…), comme la fiche de réception d'appsiga */
    a.sheet((WZ ? '<div class="wz-head"><h2>Fiche de réception</h2><div class="wz-sub" id="wzSub">Étape 1 sur ' + WN + ' · Le client</div><div class="wz-st">' + WZT.map(function (t) { return '<div><i></i>' + t + '</div>'; }).join('') + '</div><div class="wz-tools"><span>Touchez une étape pour y aller</span><button type="button" class="wz-zero" id="wzZero">Remettre à zéro</button></div></div>' : '<h2>' + (isNew ? 'Nouvelle réparation' : 'Modifier ' + esc(r.no)) + '</h2>') +
      '<div class="wz-body"><div class="wz-step" data-s="1">' + (WZ ? '<p class="wz-q">Qui est le client ?<small>Cherchez-le, ou ajoutez un nouveau client.</small></p>' : '<div class="at-sec">Client</div>') +
      (isNew && !(r.clientName || r.lastName) ? '<div id="nCS"><label class="search">' + a.I.search + '<input id="nCq" type="search" autocomplete="off" placeholder="Chercher le client : nom ou téléphone"></label><div class="card list nc-res" id="nCr"><div class="empty">Écrivez le nom ou le numéro du client.</div></div></div>' : '') +
      '<div class="note nc-sel" id="nCsel" hidden></div>' +
      '<div id="nCF"' + (isNew && !(r.clientName || r.lastName) ? ' hidden' : '') + '>' +
      '<div class="grid2f">' + f('nC2', 'Prénom', PN0.first, ' maxlength="40" autocapitalize="words"') + f('nC', 'Nom', PN0.last, ' maxlength="60" autocapitalize="words"') + '</div>' +
      '<div class="grid2f">' + f('nT', 'Téléphone *', r.phone, ' type="tel" maxlength="25"') + f('nE', 'E-mail', r.email, ' type="email" maxlength="80"') + '</div>' + f('nA', 'Adresse', r.address, ' maxlength="120"') + '</div><div id="nTw" hidden></div>' +
      '</div><div class="wz-step" data-s="2">' + (WZ ? '<p class="wz-q">Quelle voiture ?<small>Choisissez-la, ou écrivez sa plaque.</small></p>' : '<div class="at-sec">Véhicule</div>') + '<div id="nCv"></div><div id="nVsum" hidden></div><div id="nVblk">' +
      '<div class="row" style="gap:8px;align-items:center;margin:4px 0 8px"><button type="button" class="btn ghost sm" id="nCG">Photo de la carte grise</button><span class="small muted" id="nCGi">Remplit la plaque, le VIN, la marque, le modèle… tout seul.</span></div>' +
      '<div class="grid2f">' + f('nP', 'Immatriculation *', r.plate, ' maxlength="15" style="text-transform:uppercase" placeholder="DK-1234-AB"') + f('nK', 'Kilométrage à l\'entrée', r.km || '', ' type="number" inputmode="numeric"') + '</div>' +
      '<div class="small muted" id="nFound"></div>' +
      '<div id="nVx">' +
      '<div class="grid2f">' + f('nB', 'Marque', r.brand, ' maxlength="30" placeholder="BMW"') + f('nM', 'Modèle', r.model, ' maxlength="60" placeholder="X5"') + '</div>' +
      '<div class="grid2f">' + f('nY', 'Année', r.year || '', ' type="number" inputmode="numeric" min="1950" max="2100"') + '<label class="field"><span>Carburant</span><select class="input" id="nF">' + FUELS.map(function (x) { return '<option value="' + x + '"' + (x === (r.fuel || '') ? ' selected' : '') + '>' + (x || 'Non précisé') + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="grid2f">' + f('nV', 'N° de châssis (VIN)', r.vin, ' maxlength="17" style="text-transform:uppercase"') + f('nG', 'Motorisation', r.engine, ' maxlength="40" placeholder="N20, B48…"') + '</div>' +
      '</div></div>' +
      '</div><div class="wz-step" data-s="8">' + (WZ ? '<p class="wz-q">Le travail<small>La main d\'œuvre prévue, les dates, qui fait quoi, et la société qui facture.</small></p>' +
        '<div class="at-sec">Main d\'œuvre prévue <span class="muted small">(facultatif)</span></div><div class="wz-lab" id="wzLs"></div><label class="search">' + a.I.search + '<input id="wzLq" type="search" autocomplete="off" placeholder="Chercher une prestation : vidange, diagnostic…"></label><div class="card list" id="wzLr" hidden></div>' : '') + '<div class="at-sec">Atelier</div>' +
      '<div class="grid2f">' + f('nD', 'Date d\'entrée', r.dateIn || today(), ' type="date"') + f('nO', 'Sortie prévue', r.plannedOut || (isNew ? addDays(today(), 1) : ''), ' type="date"') + '</div>' +
      '<div class="at-sec">Qui fait quoi</div><div class="small muted" style="margin:-4px 0 6px">Rempli tout seul ; changez si besoin. Chaque étape sera faite par la bonne personne.</div>' +
      '<div class="grid2f"><label class="field"><span>Réception, pièces, contrôle, sortie</span><select class="input" id="nR"><option value="">Non désigné</option></select></label>' +
      '<label class="field"><span>Diagnostic et travaux (mécanicien)</span><select class="input" id="nMe"><option value="">Choisi au diagnostic</option></select></label></div>' +
      '<div class="grid2f"><label class="field"><span>Devis, facture et paiement</span><select class="input" id="nGe"></select></label>' +
      '<label class="field"><span>Pièces prises sur</span><select class="input" id="nS">' + sites.filter(function (s) { return !/^tous/i.test(s); }).map(function (s) { return '<option' + (s === r.site ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label></div>' +
      (money() ? '<div class="field"><span>Société qui facture</span><div class="seg" id="nCo">' + Object.keys(CO).map(function (k) { return '<button type="button" data-co="' + k + '" class="' + ((r.company || 'SA') === k ? 'on' : '') + '"><b>' + k + '</b> ' + esc(CO[k].name) + (CO[k].tva ? ' · TVA ' + CO[k].tva + ' %' : ' · sans TVA') + '</button>'; }).join('') + '</div></div>' : '') +
      '</div><div class="wz-step" data-s="3">' + (WZ ? '<p class="wz-q">Que fait-on aujourd\'hui ?</p><div class="wz-what" data-liste="1"><button type="button" class="on" data-w="rep"><span>🔧</span><b>Entrée à l\'atelier</b><small>La voiture est là</small></button><button type="button" data-w="rdv"><span>📅</span><b>Rendez-vous</b><small>Il viendra plus tard</small></button></div>' : '') + '<div class="at-sec">Motif : ce que dit le client</div><div class="chips" data-liste="multi" data-lab="Choisir le motif" id="nIc">' + MOTIFS.map(function (m) { return '<button type="button" class="chip" data-m="' + esc(m) + '">' + esc(m) + '</button>'; }).join('') + '</div>' +
      ta('nI', 'Motif (choisissez au-dessus ou écrivez)', r.complaint, 'Ce que signale le client') +
      (WZ ? '<div class="at-sec">Depuis quand ?</div><div class="chips at-chk" data-liste="opt" id="wzSince">' + ['Aujourd\'hui', 'Quelques jours', 'Quelques semaines', 'Plusieurs mois'].map(function (x) { return '<button type="button" class="chip" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' +
        '<div class="at-sec">Quand ça arrive ?</div><div class="chips at-chk" id="wzWhen">' + ['Tout le temps', 'À froid', 'À chaud', 'En roulant', 'Au freinage', 'En tournant', 'À l\'arrêt'].map(function (x) { return '<button type="button" class="chip" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' +
        '<div class="field"><span>Le client</span><div class="seg" data-liste="opt" id="wzWait"><button type="button" data-v="laisse">Laisse la voiture</button><button type="button" data-v="attend">Attend sur place</button></div></div>' : '') +
      '<div class="small muted">Le diagnostic, les travaux et les recommandations s\'écrivent plus tard, chacun à son étape.</div>' +
      '</div>' + (WZ ? '<div class="wz-step" data-s="4"><p class="wz-q">État du véhicule à l\'arrivée<small>Posez les housses, puis le relevé et la carrosserie : touchez chaque zone abîmée sur le schéma.</small></p><div id="wzPrev"></div><div id="wzE1" class="stack"></div></div>' +
        '<div class="wz-step" data-s="5"><p class="wz-q">Tour de la voiture<small>Faites le tour avec le client : pneus, lumières, niveaux, voyants.</small></p><div id="wzE2" class="stack"></div></div>' +
        '<div class="wz-step" data-s="6"><p class="wz-q">Équipements, clés et photos<small>Cochez ce qui est dans le véhicule, puis prenez les photos guidées.</small></p><div id="wzE3" class="stack"></div></div>' +
        '<div class="wz-step" data-s="7"><p class="wz-q">Accord du client<small>Voyez les choix avec le client. La signature n\'est pas obligatoire.</small></p><div id="wzE4" class="stack"></div></div>' : '') +
      '<div class="wz-step" data-s="9">' + (WZ ? '<p class="wz-q">Vérifier et enregistrer</p><div id="wzSum"></div>' : '') +
      (isNew && !WZ ? '<label class="row small" style="gap:8px;margin:6px 0 10px;cursor:pointer"><input type="checkbox" id="nRec" checked> Continuer avec l\'état du véhicule (carrosserie, photos) juste après</label>' : '') +
      '<button class="btn full" id="nGo"' + (WZ ? ' hidden' : '') + '>' + (isNew ? 'Enregistrer la réparation' : 'Enregistrer') + '</button></div></div>' +
      (WZ ? '<div class="wz-bar"><button type="button" class="btn wz-back" id="wzB">✕ Fermer</button><button type="button" class="btn" id="wzN">Suivant →</button></div>' : ''),
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); };
        /* Qui fait quoi, rempli tout seul : la réception par celui qui accueille, le devis et la facture par le gérant. */
        var T0 = teamOf(r);
        mechs().then(function (m) {
          var me = m.filter(function (x) { return x.email && x.email.toLowerCase() === a.S.email; })[0];
          var opt = function (sel) { return m.map(function (x) { return '<option value="' + esc(x.id) + '"' + (sel && sel.id === x.id ? ' selected' : '') + '>' + esc(x.name) + (x.specialty ? ' · ' + esc(x.specialty) : '') + '</option>'; }).join(''); };
          $('nR').innerHTML += opt(T0.acc || (isNew && me ? { id: me.id } : null)); $('nMe').innerHTML += opt(T0.mec);
          var G = [{ id: 'gerant', name: 'Mandiaye MBOW (gérant)' }].concat(m.filter(function (x) { return /compt/i.test(x.specialty || ''); }));
          $('nGe').innerHTML = G.map(function (x) { return '<option value="' + esc(x.id) + '"' + (T0.ger && T0.ger.id === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('');
          el._mechs = m;
          /* Fiche gardée rouverte avant que cette liste soit prête : ses choix (réception, mécanicien, devis et facture) sont remis maintenant. */
          if (WZS.sel) { ['nR', 'nMe', 'nGe'].forEach(function (i) { var x = $(i); if (x && WZS.sel[i]) x.value = WZS.sel[i]; }); WZS.sel = null; }
        });
        $('nIc').onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b) return; b.classList.toggle('on'); var on = [].map.call(this.querySelectorAll('.on'), function (x) { return x.dataset.m; }); var free = $('nI').value.split(' · ').filter(function (x) { return x && MOTIFS.indexOf(x) < 0; }); $('nI').value = on.concat(free).join(' · '); };
        if (r.complaint) [].forEach.call(el.querySelectorAll('#nIc [data-m]'), function (b) { if (r.complaint.split(' · ').indexOf(b.dataset.m) >= 0) b.classList.add('on'); });
        var co = $('nCo'); if (co) co.onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; co.querySelectorAll('[data-co]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
        var fill = function (i, v) { if (v && !$(i).value) $(i).value = v; };
        /* 1. On choisit d'abord le client : un client connu, ou « Nouveau client ». */
        var picked = !!(r.clientName || r.lastName) || !isNew, C = window.SU_CLIENTS || {};
        var showVeh = function (key) {
          var box = $('nCv'); if (!box || !key || key.length < 11) return;
          /* Ses véhicules : d'abord la liste déjà chargée ; si elle n'a rien (pas encore à jour), on demande à la base. */
          window.SU_PICK.load().then(function () {
            var L0 = window.SU_PICK.vehiclesOf(key, '');
            return L0.length ? L0 : a.db.collection('vehicles').where('clientKey', '==', key).limit(20).get().then(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; if (!x.off) l.push(x); }); return l; }).catch(function () { return []; });
          }).then(function (L) {
            if (!L.length) { box.innerHTML = '<div class="small muted" style="margin:4px 0 8px">Aucun véhicule connu pour ce client : écrivez le véhicule ci-dessous.</div>'; return; }
            /* Ses véhicules, une ligne chacun ; on touche la ligne et c'est rempli. */
            box.innerHTML = '<div class="small" style="margin:2px 0 6px"><b>Ses véhicules</b> : choisissez le bon</div><div class="card list vh-list" data-liste="1">' + L.map(function (v, i) {
              return '<button type="button" class="item tv-row vh-row" data-vh="' + i + '"><span class="plate">' + esc(v.plate || v.id) + '</span><div class="grow"><b>' + esc([v.brand, v.model, v.year].filter(Boolean).join(' ') || 'Véhicule') + '</b><div class="small muted">' + esc([v.fuel, v.vin ? 'VIN ' + v.vin : ''].filter(Boolean).join(' · ')) + '</div></div><span class="vh-ok">Choisir</span></button>';
            }).join('') + '<button type="button" class="item tv-row vh-row vh-new" data-vh="new"><div class="grow"><b>➕ Nouveau véhicule</b><div class="small muted">Un véhicule qui n\'est pas dans la liste</div></div></button></div>';
            var pickV = function (k) {
              box.querySelectorAll('.vh-row').forEach(function (x) { x.classList.toggle('on', x.dataset.vh === String(k)); });
              if (k === 'new') { ['nP', 'nB', 'nM', 'nY', 'nV', 'nG', 'nK'].forEach(function (i) { $(i).value = ''; }); $('nF').value = ''; $('nVblk').hidden = false; $('nVx').hidden = false; $('nVsum').hidden = true; $('nFound').textContent = 'Nouveau véhicule : écrivez son matricule et ses informations.'; $('nP').focus(); return; }
              var x = L[+k]; $('nP').value = x.plate || x.id || ''; $('nB').value = x.brand || ''; $('nM').value = x.model || ''; $('nY').value = x.year || ''; $('nV').value = x.vin || ''; $('nG').value = x.engine || ''; $('nF').value = x.fuel || '';
              $('nVx').hidden = true; $('nFound').textContent = '';
              $('nVsum').hidden = false; $('nVsum').innerHTML = '<div class="note nc-sel"><span class="plate">' + esc(x.plate || x.id) + '</span><span class="grow"><b>' + esc([x.brand, x.model, x.year].filter(Boolean).join(' ') || 'Véhicule') + '</b>' + ([x.fuel, x.vin ? 'VIN ' + x.vin : ''].filter(Boolean).length ? '<br><span class="small">' + esc([x.fuel, x.vin ? 'VIN ' + x.vin : ''].filter(Boolean).join(' · ')) + '</span>' : '') + '</span><button type="button" class="btn sm ghost" id="nVmod">Modifier</button></div>';
              $('nVmod').onclick = function () { $('nVx').hidden = false; $('nVsum').hidden = true; };
              if (!x.plate) { $('nFound').textContent = 'Écrivez le matricule de ce véhicule.'; $('nP').focus(); } else $('nK').focus();
            };
            box.querySelectorAll('.vh-row').forEach(function (b) { b.onclick = function () { pickV(b.dataset.vh); }; });
            /* Un seul véhicule connu : il est choisi tout seul (on peut toujours en toucher un autre, ou « Nouveau véhicule »). */
            if (L.length === 1 && !plateN($('nP').value)) pickV(0);
          }).catch(function () {});
        };
        /* Photo de la carte grise (demande du propriétaire, 08/12/2026) : remplit plaque, marque, modèle, année, VIN, carburant, motorisation, et le nom s'il est vide. */
        if (C.pnWire) C.pnWire($('nC2'), $('nC'));
        /* Le nom comme il était à l'ouverture (ou celui du client choisi) : pas touché, il reste écrit pareil sur la réparation, la fiche et les documents (v1005). */
        var nmB = function () { return $('nC2').value.trim() + '|' + $('nC').value.trim(); }, NM0 = r.clientName ? { b: nmB(), n: r.clientName, f: r.firstName || '', l: r.lastName || '' } : null;
        if ($('nCG') && a.cgWire) a.cgWire($('nCG'), function () { if ($('nVx')) $('nVx').hidden = false; if ($('nVsum')) $('nVsum').hidden = true; return { plate: $('nP'), brand: $('nB'), model: $('nM'), year: $('nY'), vin: $('nV'), fuel: $('nF'), engine: $('nG'), last: $('nC'), first: $('nC2') }; }, $('nCGi'));
        /* « Est-ce le même client ? » (v995, js/clients.js). cK : la fiche choisie (deux clients peuvent avoir le même numéro). */
        var cK = r.clientKey || '', cBase = function (k) { return String(k || '').replace(/-[ep]$/, ''); };
        var TW = C.twinWire ? C.twinWire($('nTw'), { read: function () { var ph = $('nT').value, n = [$('nC2').value, $('nC').value].join(' ').trim(); var mx = !!(picked && cK && C.mixed && NM0 && NM0.b !== nmB() && keyOf(ph) === cBase(cK) && C.mixed(cK, n)); /* entreprise et particulier au même numéro : deux clients (v1005) */ if (mx) return { name: n, phone: ph, co: !!(C.catOf && C.catOf({ name: n }) === 'entreprise'), onlyNum: true }; if (!picked || (cK && (keyOf(ph) === cBase(cK) || keyOf(ph).length < 11))) return null; return { name: n, phone: ph, co: !!(C.catOf && C.catOf({ name: n }) === 'entreprise'), self: cK, onlyNum: !!cK }; },
          use: function (c) { if ($('nCq')) $('nCF').hidden = true; pickClient(c); } }) : null;
        if (TW) ['nC2', 'nC', 'nT'].forEach(function (i) { $(i).addEventListener('input', TW.see); });
        var ckOf = function (ph) { var t = TW ? TW.key() : ''; return t || (/-[ep]$/.test(cK) && cBase(cK) === keyOf(ph) ? cK : keyOf(ph)); };
        var pickClient = function (c) {
          picked = true; cK = c.id || ''; if (TW) TW.reset(); if (a.used) a.used('clients', c.id);
          var pn = PNOF(c); $('nC').value = pn.last || ''; $('nC2').value = pn.first || ''; if (C.pnReset) C.pnReset($('nC2'), $('nC')); NM0 = { b: nmB(), n: (C.personOf ? C.personOf(c) : c.name) || c.name || '', f: pn.first || '', l: pn.last || '' }; $('nT').value = c.phone || ''; $('nE').value = c.email || ''; $('nA').value = c.address || '';
          var cs = $('nCS'); if (cs) cs.hidden = true;
          $('nCsel').hidden = false; $('nCsel').innerHTML = '<b>Client : ' + esc((C.personOf ? C.personOf(c) : c.name) || '') + '</b>' + (c.phone ? ' · ' + esc(c.phone) : '') + ' <button type="button" class="btn sm ghost" id="nCch">Changer</button>';
          $('nCch').onclick = function () { picked = false; cK = ''; if (TW) TW.reset(); $('nCsel').hidden = true; $('nCF').hidden = true; $('nCv').innerHTML = ''; ['nC', 'nC2', 'nT', 'nE', 'nA', 'nP', 'nB', 'nM', 'nY', 'nV', 'nG', 'nK'].forEach(function (i) { if ($(i)) $(i).value = ''; }); if ($('nVsum')) { $('nVsum').hidden = true; $('nVx').hidden = false; } if (cs) { cs.hidden = false; $('nCq').focus(); } };
          showVeh(c.id && /^221\d{9}(-[ep])?$/.test(c.id) ? c.id : keyOf(c.phone));
        };
        var newClient = function (txt) {
          picked = true; cK = ''; if (TW) TW.reset(); var cs = $('nCS'); if (cs) cs.hidden = true; $('nCF').hidden = false; $('nCsel').hidden = false;
          $('nCsel').innerHTML = '<b>Nouveau client</b> : remplissez son nom et son téléphone. <button type="button" class="btn sm ghost" id="nCch">Chercher un client</button>';
          var d = String(txt || '').replace(/\D/g, ''); if (d.length >= 7) $('nT').value = txt; else if (txt) { var ps = C.pnSplit ? C.pnSplit(txt) : { first: '', last: txt }; $('nC2').value = C.prenom ? C.prenom(ps.first) : ps.first; $('nC').value = (window.SU_NOM || String)(ps.last); }
          $('nCch').onclick = function () { picked = false; $('nCsel').hidden = true; $('nCF').hidden = true; if (TW) TW.reset(); if (cs) { cs.hidden = false; $('nCq').focus(); } };
          (d.length >= 7 ? $('nC') : $('nT')).focus();
        };
        if ($('nCq')) {
          var allC = null, allV = null, cpf = window.SU_FIND ? window.SU_FIND.pageFilter('nCq', 'accueilclient', [['tout', 'Tout'], ['nom', 'Nom', 'Nom du client'], ['tel', 'Téléphone', 'Numéro de téléphone'], ['veh', 'Véhicule', 'Matricule du véhicule']], function () { drawC(); }) : null, nq = function (x) { return String(x || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); };
          var drawC = function () {
            var q = $('nCq').value.trim(), qn = nq(q), qd = q.replace(/\D/g, ''), box = $('nCr');
            if (qn.length < 2 && qd.length < 3) { box.innerHTML = '<div class="empty">Écrivez le nom ou le numéro du client.</div>'; return; }
            if (!allC) { box.innerHTML = '<div class="empty">Recherche…</div>'; return list('clients').then(function (l) { allC = l.filter(function (c) { return !c.mergedInto; }); drawC(); }); }
            /* Petit filtre avant d'écrire : nom, téléphone ou matricule du véhicule. */
            var on = function (f) { return !cpf || cpf.on(f); }, qp = qn.replace(/ /g, '');
            if (on('veh') && qp.length >= 3 && !allV) { box.innerHTML = '<div class="empty">Recherche…</div>'; return list('vehicles').then(function (l) { allV = (l || []).filter(function (v) { return !v.off; }); drawC(); }, function () { allV = []; drawC(); }); }
            var byV = {}; if (on('veh') && qp.length >= 3) (allV || []).forEach(function (v) { if (String(v.plate || v.id || '').toUpperCase().replace(/[^A-Z0-9]/g, '').indexOf(qp) >= 0 && v.clientKey) byV[v.clientKey] = v.plate || v.id; });
            var hit = allC.filter(function (c) { var n = nq(C.personOf ? C.personOf(c) : c.name); return (on('nom') && qn.length >= 2 && n.indexOf(qn) >= 0) || (on('tel') && qd.length >= 3 && String(c.phone || c.id).replace(/\D/g, '').indexOf(qd) >= 0) || !!byV[c.id] || (on('veh') && qp.length >= 3 && nq(c.name).replace(/ /g, '').indexOf(qp) >= 0); });
            if (a.sortList) hit = a.sortList('clients', hit, function (c) { return C.personOf ? C.personOf(c) : c.name; }, function (c) { return c.lastSale || c.updatedAt || c.createdAt; }, function (c) { return c.id; });
            hit = hit.slice(0, 8);
            box.innerHTML = hit.map(function (c, i) { return '<button type="button" class="item tv-row" data-ci="' + i + '"><div class="grow"><b>' + esc((C.personOf ? C.personOf(c) : c.name) || '') + '</b><div class="small muted">' + esc(c.phone || '') + (byV[c.id] ? ' · ' + esc(byV[c.id]) : '') + '</div></div><span class="badge">Choisir</span></button>'; }).join('') +
              '<button type="button" class="item tv-row nc-new" id="nCn"><div class="grow"><b>➕ Nouveau client</b><div class="small muted">' + (hit.length ? 'Ce n\'est aucun de ceux-là' : 'Aucun client trouvé pour « ' + esc(q) + ' »') + '</div></div></button>';
            box.querySelectorAll('[data-ci]').forEach(function (b) { b.onclick = function () { pickClient(hit[+b.dataset.ci]); }; });
            $('nCn').onclick = function () { newClient(q); };
          };
          $('nCq').oninput = drawC; setTimeout(function () { $('nCq').focus(); }, 300);
        } else if (r.phone && !r.fromAccueil) showVeh(keyOf(r.phone));
        $('nP').onchange = function () {
          var p = plateN(this.value); if (p.length < 4) return;
          a.db.collection('vehicles').doc(p).get().then(function (d) {
            if (!d.exists) { $('nFound').textContent = 'Nouveau véhicule.'; return; }
            var v = d.data(); $('nFound').textContent = 'Véhicule connu : ' + [v.brand, v.model, v.year].filter(Boolean).join(' ') + ' · ' + (v.clientName || '');
            fill('nB', v.brand); fill('nM', v.model); fill('nY', v.year); fill('nV', v.vin); fill('nG', v.engine); fill('nT', v.phone); if (!$('nC').value && !$('nC2').value) { var pv = PNOF({ firstName: v.firstName, lastName: v.lastName, name: v.clientName }); fill('nC', pv.last); fill('nC2', pv.first); } if (v.fuel && !$('nF').value) $('nF').value = v.fuel;
          }).catch(function () {});
        };
        /* Client déjà connu ? (même nom, sans téléphone écrit) : on le propose pour ne pas créer un doublon. */
        $('nC').onchange = function () {
          if (TW) return TW.now(); /* la question « Est-ce le même client ? » le propose (v995) */
          if ($('nT').value.trim() || !window.SU_CLIENTS || !window.SU_CLIENTS.personOf) return; var C = window.SU_CLIENTS, pk = function (x) { return String(x || '').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim(); }, me = pk([this.value, $('nC2').value].join(' '));
          if (me.length < 4) return;
          list('clients').then(function (l) {
            var hit = l.filter(function (c) { return !c.mergedInto && pk(C.personOf(c)).indexOf(me) === 0 && /^221\d{9}$/.test(c.id); }).slice(0, 3);
            if (!hit.length) return;
            $('nFound').innerHTML = 'Ce client existe déjà ? ' + hit.map(function (c) { return '<button type="button" class="btn sm ghost" data-use="' + esc(c.id) + '">' + esc(C.personOf(c)) + ' · ' + esc(c.phone || '') + '</button>'; }).join(' ');
            $('nFound').querySelectorAll('[data-use]').forEach(function (b) { b.onclick = function () { var c = hit.filter(function (x) { return x.id === b.dataset.use; })[0]; var pc = PNOF(c); $('nC').value = pc.last; $('nC2').value = pc.first; $('nT').value = c.phone || ''; $('nFound').textContent = 'Client existant choisi.'; }; });
          });
        };
        $('nT').onchange = function () { var k = keyOf(this.value); if (k.length < 11) return; if (TW && ($('nC').value || $('nC2').value)) { var hc = TW.hit(); if (!hc) return TW.now(); k = hc.id; } a.db.collection('clients').doc(k).get().then(function (d) { if (!d.exists) return; var c = d.data(); if (!$('nC').value && !$('nC2').value) { var pc = PNOF(c); fill('nC', pc.last); fill('nC2', pc.first); } fill('nE', c.email); fill('nA', c.address); $('nFound').textContent = 'Client connu : ses informations sont remplies.'; showVeh(k); }).catch(function () {}); };
        /* Remplissage automatique pendant qu'on écrit : dès que le numéro (9 chiffres) ou la plaque est complet, on cherche sans attendre. */
        var tmT = null, tmP = null;
        $('nT').addEventListener('input', function () { var x = this; clearTimeout(tmT); if (keyOf(x.value).length >= 11) tmT = setTimeout(function () { x.onchange(); }, 450); });
        $('nP').addEventListener('input', function () { var x = this; clearTimeout(tmP); if (plateN(x.value).length >= 5) tmP = setTimeout(function () { x.onchange(); }, 600); });
        /* Fiche de réception en étapes : on avance et on recule dans l'ordre ; le Retour du téléphone recule d'une étape. */
        if (WZ) (function () {
          var bg = el.parentNode, cur = 1, ovs = [], what = 'rep', O = window.SU_OVER;
          el.classList.add('wz'); if (bg) bg.classList.add('wz-bg');
          /* Comme les autres pages : sur ordinateur, la fiche se place à droite du menu et prend tout le reste de l'écran (le menu reste visible). */
          var fitWz = function () { if (!bg || !bg.isConnected) { window.removeEventListener('resize', fitWz); return; } var sd = document.querySelector('.side'), w = window.innerWidth >= 901 && sd && sd.offsetParent !== null ? Math.round(sd.getBoundingClientRect().right) : 0; bg.style.left = w ? w + 'px' : ''; bg.classList.toggle('wz-side', !!w); };
          fitWz(); window.addEventListener('resize', fitWz); setTimeout(fitWz, 300);
          var v = function (i) { var x = $(i); return x ? String(x.value || '').trim() : ''; };
          var sel = function (i) { var x = $(i); return x && x.selectedIndex >= 0 && x.options[x.selectedIndex] ? x.options[x.selectedIndex].text : ''; };
          /* Étape 3 : le motif détaillé, comme les grands garages (depuis quand, quand ça arrive) et si le client attend. */
          var M = EF.motif;
          var bindM = function () {
            var si = $('wzSince'), wh = $('wzWhen'), wa = $('wzWait'); if (!si) return;
            var mark = function () { si.querySelectorAll('[data-v]').forEach(function (b) { b.classList.toggle('on', b.dataset.v === M.since); }); wh.querySelectorAll('[data-v]').forEach(function (b) { b.classList.toggle('on', M.when.indexOf(b.dataset.v) >= 0); }); wa.querySelectorAll('[data-v]').forEach(function (b) { b.classList.toggle('on', b.dataset.v === M.wait); }); };
            si.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; M.since = M.since === b.dataset.v ? '' : b.dataset.v; mark(); };
            wh.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; var k = M.when.indexOf(b.dataset.v); if (k >= 0) M.when.splice(k, 1); else M.when.push(b.dataset.v); mark(); };
            wa.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; M.wait = M.wait === b.dataset.v ? '' : b.dataset.v; mark(); };
            mark(); bindM.mark = mark;
          };
          bindM();
          /* La dernière visite de cette voiture : ses dégâts déjà notés (à reprendre d'un toucher) et son kilométrage (le compteur ne recule pas). */
          var PV = { pk: '', r: null };
          var kmWarn = function (km) { var p = PV.r; return p && p.km && km && +km < +p.km ? 'Attention : moins que la dernière visite (' + a.fmt(p.km) + ' km le ' + fr(p.dateIn || '') + ').' : ''; };
          var eo = function (n0) { return { which: 'reception', n0: n0, client: [(window.SU_CLIENTS && window.SU_CLIENTS.prenom ? window.SU_CLIENTS.prenom(v('nC2')) : v('nC2')), (window.SU_NOM || String)(v('nC'))].filter(Boolean).join(' '), kmWarn: kmWarn, onKm: function (x) { var k = $('nK'); if (k) k.value = x; }, onAt: function (x) { var dd = $('nD'); if (dd && x) dd.value = x.slice(0, 10); } }; };
          var prevVisit = function () {
            var pk = plateN(v('nP')), box = $('wzPrev'); if (!box) return;
            var show = function () {
              var p = PV.r; if (!p) { box.innerHTML = ''; return; }
              var dm = dmgList((p.reception || {}).dmg);
              box.innerHTML = '<div class="note at-prev"><b>Dernière visite :</b> ' + esc(fr(p.dateIn || '')) + ' · ' + esc(p.no || '') + (p.km ? ' · ' + a.fmt(p.km) + ' km' : '') + (dm.length ? ' · ' + dm.length + ' dégât(s) notés' : '') + (p.complaint ? '<br><span class="small">Motif : ' + esc(String(p.complaint).slice(0, 120)) + '</span>' : '') +
                (dm.length && !EF.dmg.length ? '<br><button type="button" class="btn sm" id="wzPrevGo" style="margin-top:6px">Reprendre ses dégâts</button>' : '') + '</div>';
              var g = $('wzPrevGo'); if (g) g.onclick = function () { EF.dmg = dmgList(dm); stateUI($('wzE1'), EF, ['releve', 'carrosserie'], eo(1)); show(); a.toast('Dégâts de la dernière visite repris : vérifiez-les sur la voiture.'); };
            };
            if (pk.length < 4) { PV.pk = ''; PV.r = null; box.innerHTML = ''; return; }
            if (PV.pk === pk) return show();
            PV.pk = pk; PV.r = null; box.innerHTML = '';
            a.db.collection('repairs').where('vehicleId', '==', pk).get().then(function (qs) {
              var l = []; qs.forEach(function (d) { var x = d.data(); if (stOf(x) !== 'annulee') l.push(Object.assign({ id: d.id }, x)); });
              l.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); }); if (PV.pk !== pk) return; PV.r = l[0] || null; show();
              var w = el.querySelector('#wzE1 [data-s="kmw"]'); if (w) w.textContent = kmWarn(EF.km) || '';
            }).catch(function () {});
          };
          /* Fiche gardée (demande du gérant, 05/12/2026) : la fiche commencée reste intacte sur l'appareil, avec ses photos et sa signature,
             même si on ouvre une autre page ou si on ferme le logiciel. Elle se rouvre toute seule là où on l'a laissée, sans question.
             24 heures après la dernière modification elle repart de zéro ; « Remettre à zéro » l'efface tout de suite. */
          var DK = 'su_fiche_' + (a.S.email || ''), DF = ['nC', 'nC2', 'nT', 'nE', 'nA', 'nP', 'nK', 'nB', 'nM', 'nY', 'nV', 'nG', 'nF', 'nI', 'nD', 'nO', 'nR', 'nMe', 'nGe', 'nS'];
          var maxR = 1, t0 = 0, at0 = 0, dirty = false, phReady = true;
          /* Une fiche ouverte depuis un rendez-vous (client déjà connu) n'est pas gardée et ne touche pas à la fiche gardée. */
          var KEPT = !(r.clientName || r.rdvId); WZS.dk = KEPT ? DK : '';
          /* Les photos pas encore envoyées sont gardées dans l'appareil (réduites), et retirées quand on les enlève de la fiche. */
          var syncPh = function () {
            if (!phReady) return; /* les photos gardées ne sont pas encore relues : on ne touche à rien */
            var me = t0;
            EF._files.forEach(function (it) {
              if (it.sid || it._sv) return; it._sv = 1; it.sid = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
              shrink(it.file, 1600).catch(function () { return it.file; }).then(function (bl) { return FDB.put({ id: DK + ':' + it.sid, dk: DK, t0: me, at: Date.now(), kind: it.kind || '', z: it.z || '', blob: bl }); }).catch(function () { it.sid = ''; }).then(function () { it._sv = 0; });
            });
            /* Une photo retirée de la fiche, ou restée d'une autre fiche, est retirée de l'appareil. */
            FDB.all(DK).then(function (l) { var keep = {}; EF._files.forEach(function (it) { if (it.sid) keep[DK + ':' + it.sid] = 1; }); l.forEach(function (x) { if (x.t0 !== me || !keep[x.id]) FDB.del(x.id); }); }).catch(function () {});
          };
          var saveDraft = function () {
            if (!isNew || !KEPT || WZS.off || !document.body.contains(el)) return;
            try {
              /* L'heure ne bouge que si on a touché la fiche : la rouvrir pour la regarder ne rallonge pas les 24 heures. */
              var d = { at: dirty || !at0 ? Date.now() : at0, t0: t0 || (t0 = Date.now()), cur: cur, max: maxR, what: what, ck: cK, tw: TW ? TW.ans() : null, f: {}, EF: JSON.parse(JSON.stringify(EF, function (k, x) { return k === '_files' ? undefined : x; })), WL: WL };
              DF.forEach(function (i) { var x = $(i); if (x) d.f[i] = x.value || (WZS.sel && WZS.sel[i]) || ''; });
              if (!d.f.nC && !d.f.nT && !d.f.nP) return;
              dirty = false; at0 = d.at; localStorage.setItem(DK, JSON.stringify(d)); syncPh();
            } catch (e) {}
          };
          var dropDraft = function () { try { localStorage.removeItem(DK); } catch (e) {} FDB.clear(DK); };
          var dt0 = null, later = function () { dirty = true; clearTimeout(dt0); dt0 = setTimeout(saveDraft, 800); };
          el.addEventListener('input', later); el.addEventListener('click', later);
          /* Rouvrir la fiche gardée : tout est remis (cases, état du véhicule, main d'œuvre, étape), puis les photos. */
          var resume = function () {
            var d = null; try { d = JSON.parse(localStorage.getItem(DK) || 'null'); } catch (e) {}
            if (!isNew || !KEPT) return false;
            if (!d || !d.f || Date.now() - d.at > 6048e5) { dropDraft(); return false; } /* plus de 7 jours : on repart de zéro */
            phReady = false;
            DF.forEach(function (i) { var x = $(i); if (x && d.f[i] != null) x.value = d.f[i]; });
            Object.keys(d.EF || {}).forEach(function (k) { EF[k] = d.EF[k]; }); EF._files = []; M = EF.motif = EF.motif || { since: '', when: [], wait: '' }; if (bindM.mark) bindM.mark();
            [].forEach.call(el.querySelectorAll('#nIc [data-m]'), function (b) { b.classList.toggle('on', String(d.f.nI || '').split(' · ').indexOf(b.dataset.m) >= 0); });
            WL.splice.apply(WL, [0, WL.length].concat(d.WL || [])); if (typeof drawSel === 'function') drawSel();
            what = d.what || 'rep'; el.querySelectorAll('.wz-what [data-w]').forEach(function (x) { x.classList.toggle('on', x.dataset.w === what); });
            picked = true; cK = d.ck || ''; if (TW) TW.restore(d.tw); var cs = $('nCS'); if (cs) cs.hidden = true; $('nCF').hidden = false; $('nVx').hidden = false;
            $('nCsel').innerHTML = '<b>Client : ' + esc([d.f.nC, d.f.nC2].filter(Boolean).join(' ')) + '</b>' + (d.f.nT ? ' · ' + esc(d.f.nT) : '');
            WZS.sel = el._mechs ? null : { nR: d.f.nR, nMe: d.f.nMe, nGe: d.f.nGe };
            t0 = d.t0 || d.at; var t = Math.min(WN, Math.max(1, d.cur || 1)); maxR = Math.min(WN, Math.max(t, d.max || 1));
            at0 = d.at; var until = d.at + 6048e5;
            /* On revient à l'étape laissée, si le client et le véhicule sont toujours complets. */
            cur = 1; if (t > 1 && check()) t = 1; if (t > 2) { cur = 2; if (check()) t = 2; } cur = 1;
            stack(t); go(t); $('nCsel').hidden = false;
            var keep = function (n) {
              if (!document.body.contains(el) || WZS.off) return; var b = el.querySelector('.wz-body'), o0 = el.querySelector('#wzKeep'); if (o0) o0.remove(); if (!b) return;
              b.insertAdjacentHTML('afterbegin', '<div class="wz-keep" id="wzKeep"><span><b>Fiche reprise là où vous l\'avez laissée.</b> Commencée le ' + esc(dtx(t0)) + (n ? ' · ' + n + ' photo' + (n > 1 ? 's' : '') + ' gardée' + (n > 1 ? 's' : '') : '') + '. Elle reste gardée jusqu\'au ' + esc(dtx(until)) + '.</span></div>');
            };
            FDB.all(DK).then(function (l) {
              l = l.filter(function (x) { if (x.t0 === t0 && x.blob) return true; FDB.del(x.id); return false; }); /* seulement les photos de cette fiche */
              l.sort(function (x, y) { return (x.at || 0) - (y.at || 0); }).forEach(function (x) { EF._files.push({ file: x.blob, kind: x.kind || '', z: x.z || '', url: URL.createObjectURL(x.blob), sid: String(x.id).slice(DK.length + 1) }); });
              phReady = true; if (l.length && (cur === 4 || cur === 6 || cur === WN) && document.body.contains(el)) paint(); return l.length;
            }).catch(function () { phReady = true; return 0; }).then(function (n) { setTimeout(function () { keep(n); }, 450); });
            return true;
          };
          var card = function (t, k, rows) { return '<div class="card list wz-sum"><div class="card-h">' + t + '<button type="button" class="wz-ch" data-go="' + k + '">Changer</button></div>' + rows.map(function (x) { return '<div class="item"><span class="grow">' + esc(x[0]) + '</span><b>' + esc(x[1] || '') + '</b></div>'; }).join('') + '</div>'; };
          var summary = function () {
            var co = el.querySelector('#nCo .on');
            $('wzSum').innerHTML = card('Client', 1, [[[(window.SU_CLIENTS && window.SU_CLIENTS.prenom ? window.SU_CLIENTS.prenom(v('nC2')) : v('nC2')), (window.SU_NOM || String)(v('nC'))].filter(Boolean).join(' '), v('nT')]]) +
              card('Véhicule', 2, [[[v('nP').toUpperCase(), v('nB'), v('nM')].filter(Boolean).join(' '), v('nK') ? a.fmt(+v('nK')) + ' km' : '']]) +
              card('Ce que dit le client', 3, [[v('nI') || 'Rien d\'écrit', '']].concat(EF.motif.since ? [['Depuis', EF.motif.since]] : []).concat(EF.motif.when.length ? [['Quand ça arrive', EF.motif.when.join(', ')]] : []).concat(EF.motif.wait ? [['Le client', EF.motif.wait === 'attend' ? 'Attend sur place' : 'Laisse la voiture']] : [])) +
              card('État du véhicule', 4, [['Arrivée le', EF.atLocal ? dtx(new Date(EF.atLocal).getTime()) : '—'], ['Kilométrage', EF.km ? a.fmt(+EF.km) + ' km' : 'Non relevé'], ['Carburant', EF.fuel >= 0 ? FUEL5[EF.fuel] : 'Non relevé'], ['Housses posées', EF.covers ? 'Oui' : 'Non']].concat(EF.dmg.length ? EF.dmg.map(function (x, i) { return [(i + 1) + '. ' + (ZN[x.z] || x.z), dmgTxt(x)]; }) : [['Carrosserie', 'Aucun dégât noté']])) +
              card('Tour de la voiture', 5, (function () { var l = []; TOUR.forEach(function (g) { g[1].forEach(function (t) { if (EF.tour[t[0]]) l.push([(g[0] === 'Pneus' ? 'Pneu ' + t[1].toLowerCase() : t[1]), tourTxt(t[0], EF.tour[t[0]])]); }); }); if (EF.lights.length) l.push(['Voyants allumés', EF.lights.join(', ')]); return l.length ? l : [['Rien noté', '']]; })()) +
              card('Équipements, clés et photos', 6, [['Équipements', EF.equip.join(', ') || 'Aucun coché'], ['Papiers', EF.papers.join(', ') || 'Aucun coché'], ['Clés', EF.keys === '' || EF.keys == null ? 'Non relevé' : String(EF.keys)], ['Place au parking', EF.park || '—'], ['Intérieur', EF.interior || 'Non relevé'], ['Objets de valeur', EF.valuables || 'Aucun noté'], ['Photos', String(EF.photos.length + EF._files.length) + ' / ' + PMAX + ((EF.photos.concat(EF._files)).some(function (x) { return x.kind === 'dash'; }) ? '' : ' · sans le tableau de bord')]]) +
              card('Accord du client', 7, [['Déposé par', EF.accord.par === 'autre' ? EF.accord.parNom || 'Autre personne' : 'Le client'], ['Essai sur la route', EF.accord.essai === 'oui' ? 'Autorisé' : EF.accord.essai === 'non' ? 'Pas autorisé' : '—'], ['Diagnostic', EF.accord.diag === 'payant' ? 'Payant' + (EF.accord.diagPrix ? ' : ' + a.fmt(EF.accord.diagPrix) + ' F' : '') : EF.accord.diag === 'gratuit' ? 'Gratuit' : '—'], ['Anciennes pièces', EF.accord.pieces === 'rendre' ? 'Rendues au client' : EF.accord.pieces === 'laisser' ? 'Laissées à l\'atelier' : '—'], ['Signature', EF.sign.img ? 'Signée par ' + (EF.sign.name || 'le client') : EF.sign.absent ? 'À faire : ' + EF.sign.absent : 'Sans signature']]) +
              card('Le travail', 8, [['Entrée le', fr(v('nD'))], ['Sortie prévue', v('nO') ? fr(v('nO')) : '—'], ['Réception', sel('nR')], ['Mécanicien', sel('nMe')], ['Devis et facture', sel('nGe')], ['Pièces prises sur', sel('nS')], ['Main d\'œuvre prévue', WL.map(function (x) { return x.name; }).join(', ') || '—']].concat(co ? [['Facture au nom de', co.textContent.replace(/·.*$/, '').trim()]] : []));
            $('wzSum').querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { jump(+b.dataset.go); }; });
          };
          var paint = function () {
            el.querySelectorAll('.wz-step').forEach(function (x) { x.hidden = +x.dataset.s !== cur; });
            if (cur > maxR) maxR = cur;
            el.querySelectorAll('.wz-st > div').forEach(function (d, i) { d.className = i + 1 === cur ? 'on' : i + 1 <= maxR ? 'ok' : ''; });
            /* v947 : les noms des étapes sont écrits en entier, la rangée glisse de côté : l'étape en cours revient au milieu */
            var wzS = el.querySelector('.wz-st'), wzO = wzS && wzS.querySelector('div.on'); if (wzO && wzS.scrollWidth > wzS.clientWidth + 2) wzS.scrollLeft = Math.max(0, wzS.scrollLeft + wzO.getBoundingClientRect().left - wzS.getBoundingClientRect().left - (wzS.clientWidth - wzO.offsetWidth) / 2);
            var who = [[(window.SU_CLIENTS && window.SU_CLIENTS.prenom ? window.SU_CLIENTS.prenom(v('nC2')) : v('nC2')), (window.SU_NOM || String)(v('nC'))].filter(Boolean).join(' '), v('nP').toUpperCase(), [v('nB'), v('nM')].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
            $('wzSub').textContent = 'Étape ' + cur + ' sur ' + WN + ' · ' + WZT[cur - 1] + (cur > 1 && who ? ' — ' + who : '');
            $('wzB').textContent = cur === 1 ? '✕ Fermer' : '← Retour';
            $('wzN').textContent = cur === WN ? '✓ Enregistrer' : (cur === 3 && what === 'rdv' ? 'Choisir la date →' : toEnd() ? '✓ Retour à la fin' : 'Suivant →');
            /* L'état du véhicule : le kilométrage écrit à l'étape du véhicule est repris, et inversement. */
            if (cur === 4) { if (!EF.km && v('nK')) EF.km = +v('nK') || ''; prevVisit(); stateUI($('wzE1'), EF, ['releve', 'carrosserie'], eo(1)); }
            if (cur === 5) stateUI($('wzE2'), EF, ['tour'], eo(3));
            if (cur === 6) stateUI($('wzE3'), EF, ['equip', 'interieur', 'photos'], eo(4));
            if (cur === 7) stateUI($('wzE4'), EF, ['accord'], eo(7));
            saveDraft();
            if (cur === WN) summary();
            var b = el.querySelector('.wz-body'); if (b) b.scrollTop = 0;
          };
          /* Obligatoire (demande du gérant) : le nom et le téléphone du client, et le véhicule (sa plaque).
             Tout le reste peut rester vide ; l'ordre des étapes ne change pas. Ils se remplissent tout seuls quand le client ou la voiture est connu. */
          var check = function () {
            if (cur === 1) { if (!picked) return 'Choisissez le client dans la liste, ou « Nouveau client ».'; if (v('nC').length < 2) return 'Écrivez le nom du client.'; if (v('nT').replace(/\D/g, '').length < 9) return 'Écrivez le téléphone du client : on travaille par téléphone et WhatsApp.'; var tq = TW ? TW.ok() : ''; if (tq) return tq; }
            if (cur === 2) { if (plateN(v('nP')).length < 4) return 'Choisissez le véhicule, ou écrivez sa plaque.'; if (v('nV') && (v('nV').replace(/[^A-Za-z0-9]/g, '').length < 7 || v('nV').replace(/[^A-Za-z0-9]/g, '').length > 17)) return 'Le VIN doit avoir de 7 à 17 lettres ou chiffres (ou laissez vide).'; }
            return '';
          };
          /* Main d'œuvre prévue : choisie dans la liste des prestations (Main d'œuvre), ou écrite. */
          var LAB = null, lq = $('wzLq'), lr = $('wzLr'), ls = $('wzLs');
          var drawSel = function () { ls.innerHTML = WL.map(function (x, i) { return '<span class="wz-lab-it"><b>' + esc(x.name) + '</b>' + (money() && x.price ? ' · ' + a.fmt(x.price) + ' F' : '') + '<button type="button" data-rm="' + i + '" aria-label="Retirer">×</button></span>'; }).join(''); ls.querySelectorAll('[data-rm]').forEach(function (b) { b.onclick = function () { WL.splice(+b.dataset.rm, 1); drawSel(); }; }); };
          var drawL = function () {
            var qq = lq.value.trim().toLowerCase(); if (qq.length < 2) { lr.hidden = true; return; }
            if (!LAB) { lr.hidden = false; lr.innerHTML = '<div class="empty">Recherche…</div>'; labors().then(function (l) { LAB = l || []; drawL(); }); return; }
            var l = LAB.filter(function (x) { return String(x.name || '').toLowerCase().indexOf(qq) >= 0; }).slice(0, 8); lr.hidden = false;
            lr.innerHTML = l.map(function (x, i) { return '<button type="button" class="item" data-li="' + i + '"><span class="grow">' + esc(x.name) + '<div class="small muted">' + esc(x.cat || '') + '</div></span>' + (money() && x.price ? '<b>' + a.fmt(x.price) + ' F</b>' : '') + '</button>'; }).join('') +
              '<button type="button" class="item" data-free="1"><span class="grow">➕ « ' + esc(lq.value.trim()) + ' »<div class="small muted">Ajouter cette prestation telle quelle</div></span></button>';
            var add = function (x) { WL.push(x); lq.value = ''; lr.hidden = true; drawSel(); };
            lr.querySelectorAll('[data-li]').forEach(function (b) { b.onclick = function () { var x = l[+b.dataset.li]; add(clean({ k: uid(), lid: x.id, name: x.name, cat: x.cat || '', qty: 1, price: x.price || 0, mech: [] })); }; });
            lr.querySelector('[data-free]').onclick = function () { add({ k: uid(), name: lq.value.trim(), qty: 1, price: 0, mech: [] }); };
          };
          if (lq) lq.oninput = drawL;
          var go = function (n) { var kp = el.querySelector('#wzKeep'); if (kp) kp.remove(); cur = n; paint(); };
          /* Modifier sans tout refaire (demande du gérant, 05/12/2026) : on va droit à une étape déjà faite (barre du haut, ou « Changer »),
             on corrige, puis « Retour à la fin » ramène à la vérification. Rien de ce qui est déjà rempli n'est touché. */
          var toEnd = function () { return maxR === WN && cur < WN; };
          var stack = function (k) { while (ovs.length > k - 1) { var o = ovs.pop(); if (O) O.done(o); } while (O && ovs.length < k - 1) { var o2 = (function (from) { var x = O.open(function () { var i = ovs.indexOf(x); if (i >= 0) ovs.splice(i, 1); go(from); }); return x; })(ovs.length + 1); if (!o2) break; ovs.push(o2); } };
          var jump = function (k) { if (k === cur) return; if (k > cur) { var e = check(); if (e) return a.toast(e); } stack(k); go(k); };
          var stop = function () { while (ovs.length) { var o = ovs.pop(); if (O) O.done(o); } };
          var next = function () {
            var e = check(); if (e) return a.toast(e);
            if (cur === WN) { var g = $('nGo'); if (g) g.click(); return; }
            if (cur === 3 && what === 'rdv') {
              var pref = { clientName: [(window.SU_CLIENTS && window.SU_CLIENTS.prenom ? window.SU_CLIENTS.prenom(v('nC2')) : v('nC2')), (window.SU_NOM || String)(v('nC'))].filter(Boolean).join(' '), lastName: (window.SU_NOM || String)(v('nC')), firstName: v('nC2'), phone: v('nT'), email: v('nE'), address: v('nA'), plate: v('nP').toUpperCase(), brand: v('nB'), model: v('nM'), vin: v('nV'), fuel: ($('nF') || {}).value || '', fromAccueil: true, ckey: ckOf(v('nT')), tw: TW ? TW.ans() : null };
              WZS.off = true; if (KEPT) dropDraft(); stop(); close(); rdvSheet(null, today(), false, pref); return;
            }
            var from = cur, o = O ? O.open(function () { var i = ovs.indexOf(o); if (i >= 0) ovs.splice(i, 1); go(from); }) : null; if (o) ovs.push(o);
            go(cur + 1);
          };
          $('wzN').onclick = function () { if (toEnd() && !(cur === 3 && what === 'rdv')) return jump(WN); next(); };
          [].forEach.call(el.querySelectorAll('.wz-st > div'), function (d, i) { d.onclick = function () { var k = i + 1; if (k === cur) return; if (k <= maxR) return jump(k); if (k === cur + 1) return next(); a.toast('Faites d\'abord l\'étape « ' + WZT[Math.min(WN - 1, maxR)] + ' ».'); }; });
          /* Bouton discret : tout remettre à zéro (on demande avant d'effacer). */
          var zero = $('wzZero'); if (zero && !KEPT) zero.hidden = true;
          if (zero) zero.onclick = function () { a.ask('Tout remettre à zéro ? La fiche commencée sera effacée.', 'Oui, tout effacer', true).then(function (y) { if (!y) return; clearTimeout(dt0); WZS.off = true; dropDraft(); stop(); close(); setTimeout(function () { repairForm({}, { wizard: true }); }, 80); }); };
          $('wzB').onclick = function () { if (cur === 1) { stop(); close(); return; } if (ovs.length) history.back(); else go(cur - 1); };
          el.querySelectorAll('.wz-what [data-w]').forEach(function (b) { b.onclick = function () { what = b.dataset.w; el.querySelectorAll('.wz-what [data-w]').forEach(function (x) { x.classList.toggle('on', x === b); }); paint(); }; });
          /* Le client choisi dans la liste : on passe tout seul à sa voiture. */
          var cs = $('nCsel'); if (cs && window.MutationObserver) new MutationObserver(function () { if (!cs.hidden && cur === 1 && picked) setTimeout(function () { if (cur === 1 && !check()) next(); }, 250); }).observe(cs, { attributes: true, attributeFilter: ['hidden'] });
          /* Fenêtre fermée (enregistrée ou Fermer en haut) : on oublie les étapes du bouton Retour. */
          /* Le menu reste visible sur ordinateur : si on ouvre une autre page, la fiche se ferme ; son brouillon est gardé (on la retrouve en la rouvrant). */
          var onNav = function () { window.removeEventListener('hashchange', onNav); if (!document.body.contains(el)) return; saveDraft(); stop(); close(); };
          window.addEventListener('hashchange', onNav);
          var watch = setInterval(function () { if (!document.body.contains(el)) { clearInterval(watch); stop(); navKept(); } }, 1000);
          if (!resume()) paint();
        })();
        $('nGo').onclick = function () {
          if (C.pnRun && (C.pnRun($('nC2'), $('nC'), {}) || C.pnHold($('nC')))) return a.toast('Prénom et nom remis à leur place : Prénom « ' + $('nC2').value + ' », Nom « ' + $('nC').value + ' ». Touchez encore pour enregistrer.');
          var plate = $('nP').value.trim().toUpperCase(), pk = plateN(plate), wA = $('nC2').value + ' ' + $('nC').value, WN1 = C.wrN || window.SU_NOM || String, ln = WN1($('nC').value, wA), fn = WN1($('nC2').value, wA), cn = [fn, ln].filter(Boolean).join(' '), ph = $('nT').value.trim(), btn = this, nmT = !(NM0 && NM0.n && NM0.b === nmB());
          if (!nmT) { cn = NM0.n; fn = NM0.f; ln = NM0.l; } else if (isNew && cK && C.rec && C.rec(cK) && C.personOf && String(C.personOf(C.rec(cK))).toLowerCase() === cn.toLowerCase()) nmT = false; /* fiche rouverte : le même nom */
          var vin = a.vinClean ? a.vinClean($('nV').value) : $('nV').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''), em = $('nE').value.trim();
          /* Obligatoire : le nom, le téléphone et le véhicule. Le reste peut rester vide. */
          if (cn.length < 2) return a.toast('Écrivez le prénom ou le nom du client');
          if (String(ph).replace(/\D/g, '').length < 9) return a.toast('Écrivez le téléphone du client : on travaille par téléphone et WhatsApp.');
          var tq = TW ? TW.ok() : ''; if (tq) return a.toast(tq);
          if (pk.length < 4) return a.toast('Écrivez la plaque du véhicule');
          if (vin && (vin.length < 7 || vin.length > 17)) return a.toast('Le VIN doit avoir de 7 à 17 lettres ou chiffres (ou laissez vide)');
          if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return a.toast('E-mail incorrect (ou laissez vide)');
          if (!$('nD').value) $('nD').value = today();
          var ms = $('nR'), coB = el.querySelector('#nCo .on'), MM = el._mechs || [];
          var pick = function (sel) { var x = MM.filter(function (y) { return y.id === sel.value; })[0]; return x ? clean({ id: x.id, name: x.name, email: (x.email || '').toLowerCase() }) : null; };
          /* Le mécanicien choisi ici a un compte : la voiture lui est confiée tout de suite, comme avec « Choisir les intervenants » (v957 ; avant, il était prévenu
             mais ne voyait pas la voiture dans « Mes voitures »). Pas si d'autres intervenants ont déjà été choisis. */
          var giveMec = function (id, no) {
            var mc = up.team && up.team.mec, L0 = r.assignees || [], m0 = ((r.team || {}).mec || {}).id; if (!mc || !mc.email) return;
            if (r.assigneeName && !(L0.length === 1 && L0[0].id === m0 && m0 !== mc.id)) return;
            var al = String((MM.filter(function (y) { return y.id === mc.id; })[0] || {}).alt || '').toLowerCase(), b = a.db.batch();
            b.set(a.db.collection('jobs').doc(id), { assignee: mc.email, assigneeName: mc.name, assignEmails: [mc.email].concat(al ? [al] : []) }, { merge: true });
            b.update(a.db.collection('repairs').doc(id), { assignees: [{ id: mc.id, n: mc.name, e: mc.email }], assignee: mc.email, assigneeName: mc.name });
            b.commit().then(function () { a.log('atelier', a.myName() + ' : ' + no + ' (' + plate + ') confié à ' + mc.name); }).catch(function () {});
          };
          var ge = $('nGe').value, team = { acc: pick($('nR')), mec: pick($('nMe')), ger: ge === 'gerant' || !ge ? { id: 'gerant', name: 'Mandiaye MBOW' } : pick($('nGe')) };
          var up = { plate: plate, vehicleId: pk, brand: $('nB').value.trim(), model: $('nM').value.trim(), year: +$('nY').value || 0, fuel: $('nF').value, vin: vin, engine: $('nG').value.trim(), km: +$('nK').value || 0,
            clientName: cn, lastName: ln, firstName: fn, phone: ph, clientKey: ckOf(ph), email: em, address: $('nA').value.trim(),
            dateIn: $('nD').value, plannedOut: $('nO').value || '', lead: ms.value ? { id: ms.value, name: ms.selectedOptions[0].textContent } : null, site: $('nS').value,
            complaint: $('nI').value.trim(), team: team };
          if (coB) up.company = coB.dataset.co;
          /* Jamais de doublon : ce véhicule est-il déjà à l'atelier (réparation ouverte) ? */
          if (isNew && a.dupGate(btn, function () { return a.db.collection('repairs').where('vehicleId', '==', pk).get().then(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); if (['facturee', 'annulee'].indexOf(stOf(x)) < 0 && !x.exit) l.push('Réparation ' + (x.no || '') + ' · ' + (x.plate || '') + ' · ' + (x.clientName || '') + ' (ouverte le ' + fr(String(x.dateIn || '')) + ')'); }); return l; }); }, 'Ce véhicule à l\'atelier')) return;
          btn.disabled = true;
          var veh = clean({ plate: plate, brand: up.brand, model: up.model, year: up.year || '', vin: vin, engine: up.engine, fuel: up.fuel, clientName: cn, lastName: ln, firstName: fn, phone: ph, clientKey: up.clientKey, km: up.km || '', updatedAt: Date.now() }); if (window.SU_PICK && window.SU_PICK.isOff && window.SU_PICK.isOff(plate)) { veh.off = false; veh.onAt = Date.now(); } /* il revient à l'atelier : le véhicule redevient actif */
          var done = function (id) {
            if (WZ) { WZS.off = true; if (WZS.dk) { try { localStorage.removeItem(WZS.dk); } catch (e) {} FDB.clear(WZS.dk); } } /* la fiche est enregistrée : plus rien de gardé */
            if (up.clientKey.length >= 11 && window.SU_SAVECLIENT) window.SU_SAVECLIENT(a.db, up.clientKey, clean(Object.assign({ name: cn, lastName: ln, firstName: fn, address: up.address, email: em, phone: ph }, TW && /-[ep]$/.test(up.clientKey) ? TW.extra() : {})), nmT); if (TW) TW.link(up.clientKey);
            close(); var rec = $('nRec'); location.hash = '#/atelier/' + id + (isNew && rec && rec.checked ? '/reception' : '');
          };
          if (!isNew) {
            var b0 = a.db.batch(); b0.update(a.db.collection('repairs').doc(r.id), up); if (pk.length >= 2) b0.set(a.db.collection('vehicles').doc(pk), veh, { merge: true });
            b0.set(a.db.collection('jobs').doc(r.id), jobOf(Object.assign({}, r, up)), { merge: true });
            return b0.commit().then(function () { a.log('atelier', a.myName() + ' a modifié ' + r.no); giveMec(r.id, r.no); if (up.clientKey.length >= 11 && cn && cn !== (r.clientName || '') && window.SU_CLIENTS && window.SU_CLIENTS.spread) window.SU_CLIENTS.spread(up.clientKey, cn, ''); done(r.id); }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          }
          window.SU_NEXTNO('OR-', 'or-' + new Date().getFullYear()).then(function (no) {
            var d = Object.assign(up, { no: no, status: 'attente', flow: 1, steps: { accueil: { at: Date.now(), by: a.S.email, byName: a.myName() } }, parts: [], labor: WL.slice(), company: up.company || 'SA', createdAt: Date.now(), by: a.S.email, byName: a.myName(), history: [{ st: 'attente', at: Date.now(), by: a.S.email }] });
            if (r.rdvId) d.rdvId = r.rdvId;
            /* Fiche de réception en étapes : l'état du véhicule à l'arrivée est enregistré avec la réparation (l'étape « Réception » est faite). */
            if (EF) { var rc = stateData(EF); rc.keyTag = no; if (!rc.km && d.km) rc.km = d.km; if (!d.km && rc.km) d.km = +rc.km; d.reception = rc; d.steps.reception = { at: rc.savedAt, by: rc.by, byName: rc.byName }; d.stateLog = [{ k: 'reception', at: rc.savedAt, by: rc.by, byName: rc.byName, edit: false }]; }
            var b = a.db.batch(), ref = a.db.collection('repairs').doc();
            b.set(ref, d); if (pk.length >= 2) b.set(a.db.collection('vehicles').doc(pk), veh, { merge: true }); b.set(a.db.collection('jobs').doc(ref.id), jobOf(d));
            if (r.rdvId) b.update(a.db.collection('appointments').doc(r.rdvId), { status: 'arrive', repairId: ref.id });
            return b.commit().then(function () {
              a.log('atelier', a.myName() + ' a ouvert ' + no + ' · ' + (plate || 'sans plaque') + ' (' + (cn || 'client non noté') + ')' + (EF ? ', avec la fiche de réception' : '')); giveMec(ref.id, no);
              /* Les photos choisies pendant la fiche partent maintenant que la réparation existe. */
              var fl = EF ? EF._files.slice() : []; if (!fl.length) return ref.id;
              a.toast('Envoi de ' + fl.length + ' photo(s)…'); var P = { photos: [] };
              return upPhotos(ref.id, 'reception', fl, P).then(function () { return a.db.collection('repairs').doc(ref.id).update({ 'reception.photos': P.photos }); })
                .catch(function () { a.toast('Photos non envoyées : ajoutez-les dans la fiche de réception de ' + no + '.'); }).then(function () { return ref.id; });
            });
          }).then(done).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }
  function newRepair(pref) { if (pref && (pref.clientName || pref.rdvId)) return repairForm(pref, { wizard: true }); accueilSheet(); }
  /* Accueil d'un client : 1. le client (liste ou nouveau), 2. son véhicule, 3. rendez-vous ou entrée à l'atelier. Toujours dans cet ordre. */
  function accueilSheet() {
    return repairForm({}, { wizard: true }); /* la fiche de réception en étapes, sur toute la page */
    var a = A();
    a.sheet('<h2>Fiche de réception</h2><div class="small muted">1. Le client · 2. Son véhicule · 3. Rendez-vous ou entrée à l\'atelier</div><div id="acP" style="margin-top:8px"></div>' +
      '<div class="ac-go" id="acGo" hidden><div class="small"><b>3. Que fait-on ?</b></div><div class="grid2f"><button type="button" class="btn ac-b" data-ac="rep">🔧<span>Entrée à l\'atelier<small>La voiture est là : réparation</small></span></button><button type="button" class="btn ghost ac-b" data-ac="rdv">📅<span>Rendez-vous<small>Le client reviendra</small></span></button></div></div>',
      function (el, close) {
        var show = function (g) { el.querySelector('#acGo').hidden = !(g && g.picked && g.vehicle); };
        var PK = window.SU_PICK.mount(el.querySelector('#acP'), { vehicle: 'required', phone: true, onChange: show });
        el.querySelectorAll('[data-ac]').forEach(function (b) {
          b.onclick = function () {
            var ck = PK.check({ client: true, phone: true }); if (ck) return a.toast(ck === 'Écrivez le téléphone du client.' ? 'Écrivez le téléphone du client : on travaille par téléphone et WhatsApp.' : ck);
            var g = PK.get(), c = g.client, v = g.vehicle || {}; b.disabled = true;
            PK.save().then(function () {
              close();
              var pref = { clientName: c.name, lastName: c.lastName, firstName: c.firstName, phone: c.phone, email: c.email, address: c.address, plate: v.plate, brand: v.brand, model: v.model, vin: v.vin, fuel: v.fuel, fromAccueil: true };
              if (b.dataset.ac === 'rep') repairForm(pref); else rdvSheet(null, today(), false, pref);
            });
          };
        });
      });
  }

  // ---------- Fiche réparation ----------
  function viewRepair(id) {
    var a = A(), esc = a.esc, r = null, debt = null, debtKey = '';
    a.shell('atelier', '<div class="stack" id="rv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var loadDebt = function () { var k = r && (r.clientKey || keyOf(r.phone)); if (!k || k === debtKey || !window.SU_DOCS || !money()) return; debtKey = k; window.SU_DOCS.openFor(k, r.saleId).then(function (l) { debt = l; draw(); }).catch(function () {}); };
    var draw = function () {
      var el = document.getElementById('rv'); if (!el) return;
      if (!r) { el.innerHTML = '<a href="#/atelier" class="small">‹ Réparations</a><div class="card"><div class="empty">Réparation introuvable.</div></div>'; return; }
      var st = stOf(r), s = sums(r), open = ACTIVE.indexOf(st) >= 0, M = money(), W = canWork() || M, CO = companies()[r.company || 'SA'] || companies().SA;
      var P = partsOf(r), L = laborOf(r), d = r.dateIn || (r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '');
      var line = function (x, kind) {
        return '<tr' + (kind === 'p' && x.pid ? ' data-pid="' + esc(x.pid) + '"' : '') + (open && W ? ' data-ln="' + kind + ':' + esc(x.k) + '" class="at-click"' : '') + '><td><b>' + esc(x.name) + '</b><div class="small muted">' + esc([x.ref ? 'Réf. ' + x.ref : '', x.cat || '', x.serial ? 'N° de série : ' + x.serial : '', x.warranty ? 'Garantie : ' + x.warranty : '', fromTx(x)].filter(Boolean).join(' · ')) + '</div>' + (kind === 'p' && window.SU_STOCK && window.SU_STOCK.placeLine ? window.SU_STOCK.placeLine(x) : '') + '</td><td>' + esc((x.mech || []).join(', ') || 'Personne') + '</td><td class="r">' + a.qty(x.qty) + '</td>' + (M ? '<td class="r">' + a.fmt(x.price) + '</td><td class="r"><b>' + a.fmt(Math.round(x.qty * x.price)) + '</b></td>' : '') + '</tr>';
      };
      var stateRow = function (k, label) { var x = r[k === 'reception' ? 'reception' : 'exit']; return '<div class="item"><span class="at-dot' + (x ? ' on' : '') + '"></span><div class="grow"><b>' + label + '</b><div class="small muted">' + (x ? 'Faite le ' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(x.at))) + (x.km ? ' · ' + a.fmt(x.km) + ' km' : '') : 'À faire') + '</div></div>' + (x ? '<a class="btn sm ghost" href="#/atelier/' + esc(r.id) + '/' + k + '">Voir</a>' : '') + '</div>'; };
      el.innerHTML = '<a href="#/atelier" class="small">‹ Réparations</a>' +
        '<div class="head"><div><h1 style="font-size:22px">Réparation ' + esc(r.no) + '</h1><div class="row" style="gap:6px;flex-wrap:wrap">' + (st === 'annulee' ? '<span class="badge st-annulee">Annulée</span>' : '<span class="badge st-encours">' + (flowStep(r) >= FLOW.length ? 'Sorti ✓' : 'Étape ' + (flowStep(r) + 1) + '/10 · ' + FLOW[flowStep(r)][1]) + '</span>') + '<span class="badge grey">Entrée le ' + fr(d) + '</span>' + (r.plannedOut ? '<span class="badge grey">Sortie prévue le ' + fr(r.plannedOut) + '</span>' : '') + '<span class="badge grey">Saisie par ' + esc(r.byName || '') + '</span></div></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' + (W && st !== 'annulee' ? '<button class="btn sm ghost" id="rEd">Modifier les informations</button>' : '') + (r.saleNo && M ? '<button class="btn sm" id="rSee">Facture ' + esc(r.saleNo) + '</button>' : '') + '</div></div>' +
        choiceCard(r) + flowCard(r) +
        '<div class="at-grid"><div class="stack">' +
        '<div class="grid2f"><div class="card list"><div class="card-h">Véhicule' + (W && open ? ' <button type="button" class="at-mini" data-ed="nP">Modifier</button>' : '') + '</div><div class="item"><span class="muted grow">Immatriculation</span><span class="plate">' + esc(r.plate || '—') + '</span></div><div class="item"><span class="muted grow">Modèle</span><b>' + esc([r.brand, r.model].filter(Boolean).join(' ') + (r.year ? ' (' + r.year + ')' : '')) + '</b></div><div class="item"><span class="muted grow">Kilométrage</span><span>' + (r.km ? a.fmt(r.km) + ' km' : 'Non relevé') + '</span></div>' + (r.vin ? '<div class="item"><span class="muted grow">VIN</span><span class="small">' + esc(r.vin) + '</span></div>' : '') + '<div class="item"><span class="muted grow">Client' + (W && open ? ' <button type="button" class="at-mini" data-ed="nC">Modifier</button>' : '') + '</span><span style="text-align:right">' + esc(r.clientName || '') + (r.phone ? '<div class="small muted">' + esc(r.phone) + '</div>' : '') + '</span></div></div>' +
        '<div class="card list"><div class="card-h">Atelier</div><div class="item"><span class="muted grow">Responsable</span><span>' + esc((r.lead && r.lead.name) || 'Non désigné') + '</span>' + ((a.S.owner || canWork()) && open ? '<button class="btn sm ghost" id="rLead">' + (r.lead ? 'Changer' : 'Désigner') + '</button>' : '') + '</div><div class="item"><span class="muted grow">Confié à</span><span>' + esc(r.assigneeName || 'Personne') + '</span>' + ((a.S.owner || canWork()) && open ? '<button class="btn sm ghost" id="rDel">' + (r.assigneeName ? 'Changer' : 'Choisir les intervenants') + '</button>' : '') + '</div><div class="item"><span class="muted grow">Pièces prises sur</span><span>' + esc(r.site || '') + '</span></div><div class="item"><span class="muted grow">Société qui facture' + (M && open && !r.saleNo ? ' <button type="button" class="at-mini" id="rCoEd">Changer</button>' : '') + '</span><span style="text-align:right"><b>' + esc(CO.sigle) + '</b><div class="small muted">' + esc(CO.name) + '</div></span></div>' +
          '<div class="item"><span class="muted grow">Sortie prévue' + (W && open ? ' <button type="button" class="at-mini" id="rOutEd">Modifier</button>' : '') + '</span><span>' + (r.plannedOut ? fr(r.plannedOut) : 'Pas de date') + '</span></div></div></div>' +
        (debt && debt.length ? '<div class="note warn">Ce client doit déjà ' + a.fmt(debt.reduce(function (t, x) { return t + x.left; }, 0)) + ' F (' + debt.length + ' facture(s) : ' + esc(debt.map(function (x) { return x.no; }).slice(0, 6).join(', ')) + '). Elles seront ajoutées sur sa facture.</div>' : '') +
        '<div class="card list"><div class="card-h">Intervention' + (W && st !== 'annulee' ? ' <button class="btn sm ghost" id="rTx">Écrire</button>' : '') + '</div>' + [['Motif, plainte du client', r.complaint], ['Diagnostic', r.diagnosis, ['remarque', 'diagnostic']], ['Travaux effectués', r.works, ['reparation']], ['Recommandations pour la prochaine visite', r.advice]].map(function (x) { return '<div class="item" style="display:block"><div class="small muted">' + x[0] + '</div><div style="white-space:pre-line">' + esc(x[1] || '—') + '</div>' + (x[2] ? '<div class="dg-p" data-dgp="' + x[2].join(',') + '"></div>' : '') + '</div>'; }).join('') +
          /* Montrer au client : les trois sortes de photos avec leurs textes, dans un seul document (v1034). */
          (dgHas(r) && window.SU_FIND && window.SU_DOCS && window.SU_DOCS.diagnosis ? '<div class="item dg-doc" style="display:block"><div class="small muted">Le diagnostic en photos, dans un seul document</div><div id="rDgD">' + window.SU_FIND.docBar() + '</div></div>' : '') + '</div>' +
        '<div class="card"><div class="card-h">Pièces et main d\'œuvre' + (open && W ? '<span class="row" style="gap:6px"><button class="btn sm ghost" id="rAP">Ajouter une pièce</button><button class="btn sm ghost" id="rAL">Ajouter la main d\'œuvre</button></span>' : '') + '</div>' +
        (P.length || L.length ? '<div class="at-scroll"><table class="at-tb"><thead><tr><th>Désignation</th><th>Intervenants</th><th class="r">Quantité</th>' + (M ? '<th class="r">Prix unitaire HT</th><th class="r">Montant HT</th>' : '') + '</tr></thead><tbody>' +
          (P.length ? '<tr class="at-gh"><td colspan="5">Pièces</td></tr>' + P.map(function (x) { return line(x, 'p'); }).join('') : '') + (L.length ? '<tr class="at-gh"><td colspan="5">Main d\'œuvre</td></tr>' + L.map(function (x) { return line(x, 'l'); }).join('') : '') + '</tbody></table></div>' + (open && W ? '<div class="small muted" style="padding:6px 14px 12px">Touchez une ligne pour la modifier. Le stock des pièces ne sort qu\'à la facture.</div>' : '')
          : '<div class="empty">Aucune pièce ni main d\'œuvre. Vous pourrez les ajouter au fil du diagnostic.</div>') + '</div>' + '<div id="rCmd"></div>' + /* pièces commandées pour ce client (v1030, js/pourclient.js) */
        photosCard(r, W && st !== 'annulee') +
        '</div><div class="stack">' +
        '<div class="card list"><div class="card-h">État du véhicule</div>' + stateRow('reception', 'Réception') + stateRow('sortie', 'Sortie') + '</div>' +
        (M ? '<div class="card list"><div class="card-h">Montant</div><div class="item"><span class="grow">Pièces HT</span><span>' + a.fmt(s.parts) + ' F</span></div><div class="item"><span class="grow">Main d\'œuvre HT</span><span>' + a.fmt(s.mo) + ' F</span></div><div class="item"><span class="grow">TVA</span><span>' + (s.rate ? s.rate + ' % · ' + a.fmt(s.tva) + ' F' : 'Sans TVA') + '</span></div><div class="item"><b class="grow">Total TTC</b><b style="font-size:20px">' + a.fmt(s.total) + ' F</b></div></div>' : '') +
        (M && r.saleNo ? '<div class="card list"><div class="card-h">Facturation</div><div class="item"><span class="grow muted">Facture</span><b>' + esc(r.saleNo) + '</b></div>' + (r.closedAt ? '<div class="item"><span class="grow muted">Clôturée le</span><span>' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(r.closedAt))) + '</span></div>' : '') + '<div class="item"><span class="grow muted">Payé</span><span id="rPd">' + a.fmt(r.paidNow != null ? r.paidNow : s.total) + ' F</span></div><button class="btn full" id="rSee2" style="margin:8px 0">Voir la facture</button>' + (window.SU_FACTEDIT && window.SU_FACTEDIT.can() ? '<button class="btn ghost full" id="rInvEd" style="margin:0 0 8px">Modifier la facture</button>' : '') +
          /* Prochain passage du client (demande de Mandiaye, 09/12/2026) : un rendez-vous avec date, ou la liste d'attente, pour le même client et le même véhicule. */
          '<div class="row" style="gap:8px;margin:0 0 8px"><button class="btn ghost grow" id="rNxR">Fixer un nouveau rendez-vous</button><button class="btn ghost grow" id="rNxW">Ajouter à la liste d\'attente</button></div></div>' : '') +
        actions(r) + '</div></div>';
      var on = function (i, f) { var b = el.querySelector('#' + i); if (b) b.onclick = f; };
      on('rEd', function () { repairForm(r); });
      /* Petits « Modifier » : la même fenêtre s'ouvre, déjà sur la bonne case. */
      [].forEach.call(el.querySelectorAll('[data-ed]'), function (b) { b.onclick = function () { repairForm(r); var id = b.dataset.ed; setTimeout(function () { var l = document.querySelectorAll('.sheet #' + id), i = l[l.length - 1]; if (i) { try { i.scrollIntoView({ block: 'center' }); i.focus(); } catch (e) {} } }, 350); }; });
      on('rCoEd', function () { a.sheet('<h2>Qui facture ?</h2>' + coSeg(r, 'xCo') + '<div class="small muted" style="margin-top:8px">Le devis et le total se mettent à jour tout seuls.</div>', function (el2, close) { el2.querySelector('#xCo').onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; setCo(r, b.dataset.co).then(close); }; }); });
      on('rOutEd', function () { a.sheet('<h2>Sortie prévue</h2><label class="field"><span>Date de sortie prévue</span><input class="input" id="xD" type="date" value="' + esc(r.plannedOut || '') + '"></label><button class="btn full" id="xGo">Enregistrer</button>', function (el2, close) { el2.querySelector('#xGo').onclick = function () { var v = el2.querySelector('#xD').value; a.db.collection('repairs').doc(r.id).update({ plannedOut: v || firebase.firestore.FieldValue.delete() }).then(function () { a.log('atelier', a.myName() + ' : ' + r.no + ' · sortie prévue ' + (v ? 'le ' + fr(v) : 'sans date')); a.toast('Sortie prévue enregistrée'); close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }; }); });
      /* Le choix après la fiche : devis ou facture, et la société. */
      on('rChQ', function () { if (!(sums(r).total > 0)) { a.toast('Ajoutez d\'abord les pièces et la main d\'œuvre, juste en dessous.'); var c = el.querySelector('#rAP'); if (c) { try { c.closest('.card').scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} } return; } quoteSheet(r); });
      on('rChF', function () { if (!(sums(r).total > 0)) { a.toast('Ajoutez d\'abord les pièces et la main d\'œuvre, juste en dessous.'); var c = el.querySelector('#rAP'); if (c) { try { c.closest('.card').scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} } return; } invoiceSheet(r); });
      var cc = el.querySelector('#rChCo'); if (cc) cc.onclick = function (e) { var b = e.target.closest('[data-co]'); if (b) setCo(r, b.dataset.co); };
      on('rInvNow', function () { invoiceSheet(r); }); on('rOut', function () { outSheet(r); }); on('rBack', function () { backIn(r); }); on('rInvEd', function () { invEdit(r); });
      var nxP = { clientName: r.clientName || '', phone: r.phone || '', plate: r.plate || '' }; on('rNxR', function () { rdvSheet(null, today(), false, nxP); }); on('rNxW', function () { rdvSheet(null, '', true, nxP); });
      on('rTx', function () { textsSheet(r); });
      on('rDel', function () { delegateSheet(r); }); on('rLead', function () { delegateSheet(r); });
      on('rAP', function () { partSheet(r); });
      on('rAL', function () { laborSheet(r); });
      on('rSee', function () { showInvoice(r); }); on('rSee2', function () { showInvoice(r); });
      on('rPh', function () { photoAdd(r); }); on('rPhS', function () { photoSend(r); });
      el.querySelectorAll('[data-dgp]').forEach(function (b) { dgMount(b, r, b.dataset.dgp.split(','), W && st !== 'annulee'); });
      var dgd = el.querySelector('#rDgD');
      if (dgd) { if (!M) dgd.querySelectorAll('[data-doc="wa"],[data-doc="share"],[data-doc="dl"]').forEach(function (b) { b.remove(); }); /* au client : le gérant ou le comptable, comme les photos des pièces */
        window.SU_FIND.bindDocBar(dgd, function () { return dgPdf(r); }, 'Diagnostic-' + String(r.no || '').replace(/[^\w-]+/g, '_') + '.pdf', 'Bonjour ' + (r.clientName || '') + ', voici le diagnostic en photos de votre véhicule ' + (r.plate || '') + ' (réparation ' + (r.no || '') + '). Merci de votre confiance.\n' + CO.name, r.phone || ''); }
      el.querySelectorAll('[data-ph]').forEach(function (b) { b.onclick = function () { photoView(r, +b.dataset.ph); }; });
      el.querySelectorAll('[data-ln]').forEach(function (t) { t.onclick = function () { var p = t.dataset.ln.split(':'); lineSheet(r, p[0], p[1]); }; });
      /* Pièces du devis pas (assez) en stock : « à commander » sous la ligne (17/12/2026) ; la facture attendra qu'elles soient en stock. */
      var cmdPut = function (sh) { if (open && window.SU_CCLI) window.SU_CCLI.watch(el.querySelector('#rCmd'), function () { window.SU_CCLI.forRep(el.querySelector('#rCmd'), Object.assign({}, r, { parts: P }), sh, W); }); }; if (!P.some(function (x) { return x.pid; })) cmdPut([]);
      if (open && P.some(function (x) { return x.pid; })) { var sg = siteOf(r) + '|' + P.map(function (x) { return x.pid + ':' + x.qty; }).join(',');
        (SHORT.k === sg && Date.now() - SHORT.t < 60e3 ? Promise.resolve(SHORT.l) : shortOf(r).then(function (l) { SHORT = { k: sg, t: Date.now(), l: l }; return l; })).then(function (sh) {
          sh.forEach(function (x) { [].forEach.call(el.querySelectorAll('tr[data-pid="' + x.pid + '"] td:first-child'), function (td) { if (!td.querySelector('.at-short')) td.insertAdjacentHTML('beforeend', '<div class="at-short small">📦 À commander : ' + (x.have > 0 ? 'seulement ' + a.qty(x.have) + ' en stock' : 'en rupture') + ' à « ' + esc(siteOf(r)) + ' » (il en faut ' + a.qty(x.need) + ')</div>'); }); });
          cmdPut(sh);
        }).catch(function () {}); }
      on('rInv', function () { invoiceSheet(r); });
      on('rQuote', function () { quoteSheet(r); }); on('rQv', function () { quoteView(r); }); on('rAvOk', function () { avenantOk(r); });
      on('rX', function () { cancelRepair(r); });
      el.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { setSt(r, b.dataset.go); }; });
      el.querySelectorAll('[data-fl]').forEach(function (b) { b.onclick = function () { flowAct(r, b.dataset.fl); }; });
      on('rDel2', function () { delegateSheet(r); });
    };
    a.sub(a.db.collection('repairs').doc(id).onSnapshot(function (d) { r = d.exists ? Object.assign({ id: d.id }, d.data()) : null; draw(); loadDebt(); if (r) { syncJobs([r]); autoQuote(r); } }, function () { r = null; draw(); }));
  }
  function actions(r) {
    var b = '', st = stOf(r), M = money(), W = canWork() || M;
    if (st === 'annulee') return '';
    /* Le véhicule est sorti en attendant son retour (pièces, argent…) : la réparation attend. */
    if (r.pause && !r.pause.back) { var P0 = r.pause; return '<div class="stack" style="gap:8px"><div class="note warn small"><div>Véhicule sorti le ' + A().esc(new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(new Date(P0.at))) + (P0.why ? ' (' + A().esc(P0.why) + ')' : '') + '. ' + (P0.date ? 'Retour prévu le <b>' + fr(P0.date) + (P0.time ? ' à ' + A().esc(P0.time) : '') + '</b>' : 'Il est sur la <b>liste d\'attente</b> des rendez-vous') + '.' + (P0.remis && P0.remis.name ? ' Pris par ' + A().esc(P0.remis.name) + '.' : '') + '</div></div>' + (W && P0.rdvId ? '<a class="btn ghost full" href="#/atelier/rdv/' + A().esc(P0.rdvId) + '">' + (P0.date ? 'Changer le rendez-vous de retour' : 'Fixer le rendez-vous de retour') + '</a>' : '') + (W ? '<button class="btn full" id="rBack">Le véhicule est revenu</button>' : '') + (M && ACTIVE.indexOf(st) >= 0 ? '<button class="btn danger full" id="rX">Annuler la réparation</button>' : '') + '</div>'; }
    var i = flowStep(r), k = i < FLOW.length ? FLOW[i][0] : '';
    var who = k ? whoFor(r, k) : null;
    if (k && !canDo(r, k)) return '<div class="note">Étape « ' + FLOW[i][1] + ' » : à faire par <b>' + A().esc((who && who.name) || 'la personne désignée') + '</b>.</div>' + (M && ACTIVE.indexOf(st) >= 0 ? '<button class="btn danger full" id="rX">Annuler la réparation</button>' : '');
    if (who && who.name) b += '<div class="small muted">Étape « ' + FLOW[i][1] + ' » · par <b>' + A().esc(who.name) + '</b></div>';
    if (k === 'reception' && W) b += '<a class="btn full" href="#/atelier/' + r.id + '/reception">Faire la fiche de réception</a>';
    if (k === 'diagnostic' && W) b += (r.assigneeName ? '' : '<button class="btn ghost full" id="rDel2">Confier à un mécanicien</button>') + '<button class="btn full" data-fl="diagnostic">Diagnostic terminé</button>';
    if (k === 'devis' && W) b += !quoteOk(r) ? (r.quote ? '<div class="note warn small"><div>Les pièces ou la main d\'œuvre ont changé depuis le devis ' + A().esc(r.quote.no) + '. Dès que chaque ligne a son prix, il se met à jour tout seul.</div></div>' : '<div class="note small"><div>Faites le devis : le client le reçoit sur WhatsApp ou imprimé, puis donne son accord.</div></div>') + '<button class="btn full" id="rQuote">Faire le devis</button>' :
      '<button class="btn ghost full" id="rQv">Devis ' + A().esc(r.quote.no) + ' · PDF, imprimer, WhatsApp</button><button class="btn full" data-fl="devis">Le client est d\'accord</button><button class="btn ghost full" data-fl="refus">Le client refuse</button>';
    /* Après l'accord : si le prix monte, il faut un avenant accepté par le client. */
    if (k && k !== 'devis' && overQuote(r) && W) {
      b += '<div class="note warn small"><div>Le client a accepté <b>' + A().fmt(accepted(r)) + ' F</b>, mais la réparation fait maintenant <b>' + A().fmt(total(r)) + ' F</b>. Aucun travail en plus sans son accord : faites l\'avenant et faites-le accepter.</div></div>' +
        (quoteOk(r) && r.quote.avenantOf ? '<button class="btn ghost full" id="rQv">Avenant ' + A().esc(r.quote.no) + ' · PDF, imprimer, WhatsApp</button><button class="btn full" id="rAvOk">Le client accepte l\'avenant</button>' : '<button class="btn full" id="rQuote">Faire l\'avenant</button>');
      /* Tant que l'avenant n'est pas accepté : pas de travaux, pas de contrôle, pas de facture. Les pièces peuvent arriver. */
      if (k !== 'pieces') return '<div class="stack" style="gap:8px">' + b + (money() && ACTIVE.indexOf(st) >= 0 ? '<button class="btn danger full" id="rX">Annuler la réparation</button>' : '') + '</div>';
    }
    else if (k !== 'devis' && r.quote && quoteOk(r)) b += '<button class="btn ghost full" id="rQv">' + (r.quote.avenantOf ? 'Avenant ' : 'Devis ') + A().esc(r.quote.no) + ' · PDF, imprimer, WhatsApp</button>';
    if (k === 'devis' && r.quote && r.quote.stale && quoteOk(r)) b += '<div class="note warn small"><div>Le devis a changé depuis son envoi : renvoyez-le au client.</div></div>';
    if (k === 'pieces' && W) b += '<button class="btn full" data-fl="pieces">Les pièces sont là</button>' + (r.waitParts ? '<div class="note warn small">En attente de pièces' + (r.waitParts.note ? ' : ' + A().esc(r.waitParts.note) : '') + '</div>' : '<button class="btn ghost full" data-fl="attpieces">En attente de pièces</button>');
    if (k === 'travaux' && W) b += '<button class="btn full" data-fl="travaux">Travaux terminés</button>';
    if (k === 'controle' && W) b += '<button class="btn full" data-fl="controle">Faire le contrôle</button>';
    if (k === 'prete' && W) b += '<button class="btn full" data-fl="prete">Véhicule prêt : prévenir le client</button>';
    if (k === 'facture') b += M ? '<button class="btn full" id="rInv">Facturer et encaisser</button>' : '<div class="note small">En attente de la facture (gérant ou comptable).</div>';
    if (k === 'sortie' && W) b += (r.release && r.release.mode === 'sans' && !r.saleNo ? '<div class="note small"><div>Sortie <b>sans facture</b>' + (r.release.why ? ' : ' + A().esc(r.release.why) : '') + '. Rien à payer.</div></div>' : '') + (r.release && r.release.mode === 'credit' && r.saleNo ? '<div class="note small"><div>Le client paiera <b>après</b>' + (r.release.due ? ', avant le <b>' + fr(r.release.due) + '</b>' : '') + ' : facture ' + A().esc(r.saleNo) + ' à crédit.</div></div>' : '') + '<a class="btn full" href="#/atelier/' + r.id + '/sortie">Fiche de sortie : rendre le véhicule</a>';
    /* Le véhicule peut sortir à toute étape : payé, payé plus tard, sans facture, ou il revient plus tard. */
    if (k && i >= 2 && k !== 'sortie' && W && ACTIVE.indexOf(st) >= 0) b += '<button class="btn ghost full" id="rOut">Le véhicule sort</button>';
    /* Le gérant peut facturer à tout moment (les étapes pas faites sont notées « passée ») : on choisit ce qu'on veut. */
    if (M && !r.saleNo && SKIPPABLE.indexOf(k) >= 0 && !canChoose(r) && total(r) > 0 && !overQuote(r)) b += '<button class="btn ghost full" id="rInvNow">Facturer maintenant</button>';
    if (!k) b += '<div class="note">Parcours terminé : le véhicule est sorti.</div>';
    if (M && ACTIVE.indexOf(st) >= 0) b += '<button class="btn danger full" id="rX">Annuler la réparation</button>';
    return b ? '<div class="stack" style="gap:8px">' + b + '</div>' : '';
  }
  /* La barre du parcours : les 10 étapes, faites (✓, qui et quand), l'étape en cours en couleur. */
  function flowCard(r) {
    var a = A(), esc = a.esc, d = flowDone(r), cur = stOf(r) === 'annulee' ? -1 : flowStep(r);
    var when = function (x) { return x && x.at ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(new Date(x.at)) : ''; };
    return '<div class="card fl-card"><div class="card-h">Parcours du véhicule <span class="small muted">' + (cur < 0 ? 'annulé' : cur >= FLOW.length ? 'terminé' : 'étape ' + (cur + 1) + ' sur 10 : ' + FLOW[cur][1]) + '</span></div><div class="fl">' +
      FLOW.map(function (f, i) { var x = d[f[0]], c = x ? 'done' : i === cur ? 'cur' : ''; return '<div class="fl-s ' + c + '" title="' + esc(x && !x.legacy ? (x.byName ? x.byName + ' · ' : '') + when(x) : '') + '"><span class="fl-n">' + (x ? '✓' : i + 1) + '</span><span class="fl-l">' + f[1] + '</span>' + (x && !x.legacy && (x.byName || x.at) ? '<small>' + esc([x.skip ? 'passée' : '', x.forName ? x.forName + ' (noté par ' + x.byName + ')' : x.byName, when(x)].filter(Boolean).join(' · ')) + '</small>' : (!x && whoFor(r, f[0]) && whoFor(r, f[0]).name ? '<small class="fl-who">' + esc(whoFor(r, f[0]).name) + '</small>' : '')) + '</div>'; }).join('') + '</div>' +
      /* Les fiches de l'état du véhicule (entrée et sortie) se revoient et se corrigent d'ici. */
      ((canWork() || money()) && (r.reception || r.exit) ? '<div class="fl-docs">' + (r.reception ? '<a class="btn sm ghost" href="#/atelier/' + esc(r.id) + '/reception">Fiche de réception' + (dmgList(r.reception.dmg).length ? ' · ' + dmgList(r.reception.dmg).length + ' dégât(s)' : '') + (r.reception.sign && !r.reception.sign.img && r.reception.sign.absent ? ' · à signer' : '') + (a.OWNERS && a.OWNERS[a.S.email] && r.reception.sign && !r.reception.sentAt ? ' · copie à envoyer' : '') + '</a>' : '') + (r.exit ? '<a class="btn sm ghost" href="#/atelier/' + esc(r.id) + '/sortie">Fiche de sortie</a>' : '') + '</div>' : '') + '</div>';
  }
  /* Valider une étape : qui et quand ; le statut suit (en cours, terminée). */
  function flowSet(r, k, extra) {
    var a = A(), up = { flow: 1 }, p0 = whoFor(r, k), step = Object.assign({ at: Date.now(), by: a.S.email, byName: a.myName() }, p0 && p0.name && p0.name !== a.myName() ? { forName: p0.name } : {}, extra || {});
    up['steps.' + k] = step;
    if (k === 'diagnostic' && stOf(r) === 'attente') { up.status = 'encours'; up.history = firebase.firestore.FieldValue.arrayUnion({ st: 'encours', at: Date.now(), by: a.S.email }); }
    if (k === 'pieces') up.waitParts = firebase.firestore.FieldValue.delete();
    var lab = (FLOW.filter(function (f) { return f[0] === k; })[0] || [k, k])[1];
    return a.db.collection('repairs').doc(r.id).update(up).then(function () {
      a.log('atelier', a.myName() + ' : ' + r.no + ' (' + (r.plate || '') + ') · ' + lab + ' fait'); a.toast(lab + ' : fait'); syncJobs([Object.assign({}, r, up)]);
      /* L'assistant WhatsApp prévient le client de la nouvelle étape (s'il est allumé pour lui ; il décide lui-même si c'est utile). */
      try { var C = window.SU_CLIENTS; if (C && C.waCall) C.waCall('/wa/ai/step', { repair: r.id, step: k }).catch(function () {}); } catch (e) {}
      /* La personne de l'étape suivante est prévenue sur son téléphone. */
      var i = FLOW.map(function (f) { return f[0]; }).indexOf(k) + 1, nk = FLOW[i] && FLOW[i][0], np = nk && whoFor(r, nk);
      if (window.SU_PUSH && nk) window.SU_PUSH.send(np && np.email ? 'u:' + np.email : 'boss', 'À vous : ' + FLOW[i][1], (r.plate || '') + ' · ' + [r.brand, r.model].filter(Boolean).join(' ') + ' · ' + (r.no || ''), '/#/atelier/' + r.id);
    })
      .catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); throw e; });
  }
  function flowAct(r, k) {
    var a = A(), esc = a.esc;
    if (k === 'diagnostic') {
      return oneText(r, 'diagnosis');
    }
    if (k === 'devis') {
      return a.sheet('<h2>Accord du client</h2><div class="note">Montant prévu : <b>' + a.fmt(total(r)) + ' F</b> (pièces et main d\'œuvre notées). Le client a dit oui ?</div><label class="field"><span>Comment il a donné son accord</span><select class="input" id="fH"><option>Sur place</option><option>Par téléphone</option><option>Par WhatsApp</option></select></label><button class="btn full" id="fGo">Oui, le client est d\'accord</button>', function (el, close) {
        el.querySelector('#fGo').onclick = function () { this.disabled = true; var how = el.querySelector('#fH').value, Q = r.quote || {}; flowSet(r, 'devis', { accord: true, how: how, amount: Q.total || total(r), quoteNo: Q.no || '' }).then(function () { if (r.quote) return a.db.collection('repairs').doc(r.id).update({ 'quote.accord': { at: Date.now(), by: a.S.email, byName: a.myName(), how: how } }); }).then(close).catch(function () {}); };
      });
    }
    if (k === 'refus') {
      return a.sheet('<h2>Le client refuse</h2><label class="field"><span>Pourquoi ?</span><input class="input" id="fW" maxlength="160" placeholder="Trop cher, il réfléchit…"></label><div class="small muted">La réparation reste en attente à l\'étape « Devis ». Pour rendre le véhicule : « Le véhicule sort » (sans facture, ou il revient plus tard).</div><button class="btn full" id="fGo">Noter le refus</button>', function (el, close) {
        el.querySelector('#fGo').onclick = function () { var w = el.querySelector('#fW').value.trim(); a.db.collection('repairs').doc(r.id).update({ refus: { at: Date.now(), by: a.S.email, byName: a.myName(), why: w } }).then(function () { a.log('atelier', a.myName() + ' : ' + r.no + ' · le client refuse le devis' + (w ? ' (' + w + ')' : '')); close(); }); };
      });
    }
    if (k === 'attpieces') {
      return a.sheet('<h2>En attente de pièces</h2><label class="field"><span>Quelles pièces manquent ?</span><input class="input" id="fW" maxlength="160"></label><button class="btn full" id="fGo">Enregistrer</button>', function (el, close) {
        el.querySelector('#fGo').onclick = function () { var w = el.querySelector('#fW').value.trim(); a.db.collection('repairs').doc(r.id).update({ waitParts: { at: Date.now(), by: a.S.email, note: w } }).then(function () { a.log('atelier', a.myName() + ' : ' + r.no + ' en attente de pièces' + (w ? ' (' + w + ')' : '')); close(); }); };
      });
    }
    if (k === 'pieces') return shortOf(r).then(function (sh) {
      if (!sh.length) return flowSet(r, 'pieces');
      a.sheet('<h2>Des pièces manquent</h2>' + shortNote(sh, siteOf(r)) + '<button class="btn full" id="fAt">Mettre « En attente de pièces »</button>', function (el, close) {
        el.querySelector('#fAt').onclick = function () { close(); flowAct(r, 'attpieces'); };
      });
    }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
    if (k === 'travaux') {
      return oneText(r, 'works');
    }
    if (k === 'controle') {
      return a.sheet('<h2>Contrôle avant de rendre</h2><div class="small muted">Tout doit être coché.</div><div class="card list">' + CHECK.map(function (c, i) { return '<label class="item" style="cursor:pointer"><input type="checkbox" data-c="' + i + '"><span class="grow">' + esc(c) + '</span></label>'; }).join('') + '</div><label class="field"><span>Recommandations pour la prochaine visite (facultatif)</span><input class="input" id="fR" maxlength="200" value="' + esc(r.advice || '') + '" placeholder="Ex. plaquettes arrière à changer"></label><div class="grid2f"><label class="field"><span>Prochaine visite : date</span><input class="input" type="date" id="fD"></label><label class="field"><span>ou au kilométrage</span><input class="input" type="number" inputmode="numeric" id="fK"></label></div><label class="field"><span>Remarque du contrôle (facultatif)</span><input class="input" id="fW" maxlength="160"></label><button class="btn full" id="fGo">Contrôle validé</button>', function (el, close) {
        el.querySelector('#fGo').onclick = function () {
          var all = [].every.call(el.querySelectorAll('[data-c]'), function (x) { return x.checked; }); if (!all) return a.toast('Cochez tout avant de valider');
          this.disabled = true; var adv = el.querySelector('#fR').value.trim(), nd = el.querySelector('#fD').value, nk = +el.querySelector('#fK').value || 0, up = {};
          if (adv) up.advice = adv; if (nd || nk) up.nextVisit = clean({ date: nd, km: nk || '', advice: adv });
          (Object.keys(up).length ? a.db.collection('repairs').doc(r.id).update(up) : Promise.resolve()).then(function () { return flowSet(r, 'controle', { note: el.querySelector('#fW').value.trim() }); }).then(close).catch(function () {});
        };
      });
    }
    if (k === 'prete') return flowSet(r, 'prete').then(function () { setSt(r, 'terminee'); });
  }
  /* « Le véhicule sort » (demande du propriétaire, 07/12/2026) : 4 façons de rendre le véhicule, comme le gérant le décide. */
  /* Règle du Retour (v956) : une fenêtre reste dessous pendant qu'une autre travaille par-dessus. Quand elle redevient celle du dessus, elle relit la réparation :
     changée (le travail est fait : facturée, sortie sans facture, en attente de retour…) → elle se ferme ; pas changée (c'était un Retour) → elle reste là.
     Elle est cachée le temps de relire (copie de l'appareil : tout de suite), pour ne pas clignoter. */
  function stay(el, close, r, key) {
    var a = A(), bg = el.closest('.sheet-bg'), k0 = key(r), ref = a.db.collection('repairs').doc(r.id); if (!a.onTop || !bg) return;
    a.onTop(el, function () { bg.style.visibility = 'hidden';
      var show = function () { bg.style.visibility = ''; }, see = function (d) { if (d && d.exists && key(d.data()) !== k0) return close(); show(); };
      ref.get({ source: 'cache' }).then(see, function () { return ref.get().then(see, show); }); });
  }
  function outSheet(r) {
    var a = A(), esc = a.esc, M = money(), paid = !!r.saleNo;
    var opt = function (id, t1, t2, red) { return '<button type="button" class="out-o' + (red ? ' r' : '') + '" id="' + id + '"><b>' + t1 + '</b><small>' + t2 + '</small></button>'; };
    var J = null, JP = M && !paid ? joinLoad(r) : null;
    a.sheet('<h2>Le véhicule sort</h2><div class="small muted">Comment le véhicule ' + esc(r.plate || '') + ' quitte l\'atelier ?</div><div id="oJ"></div><div class="stack" style="gap:8px">' +
      (paid ? '<a class="btn full" href="#/atelier/' + esc(r.id) + '/sortie">Fiche de sortie : rendre le véhicule</a>' : '') +
      (M && !paid ? opt('oPay', 'Facturer et encaisser', 'Le client paie maintenant, puis la fiche de sortie.') + opt('oLater', 'Il paiera après', 'Facture à crédit, avec la date promise. Il part avec le véhicule.') + opt('oFree', 'Sortie sans facture', 'Devis refusé, rien de fait, geste commercial : rien à payer.', true) : '') +
      opt('oBack', 'Il revient plus tard', 'Pièces pas arrivées, argent pas prêt… Le véhicule part et la réparation attend son retour, avec un rendez-vous.') + '</div>', function (el, close) {
      var on = function (id, f) { var x = el.querySelector('#' + id); if (x) x.onclick = function () { f(); }; }; /* par-dessus : le Retour ramène à ce choix */
      stay(el, close, r, function (x) { return JSON.stringify([x.status || '', x.saleId || '', x.saleNo || '', (x.release || {}).mode === 'sans' ? 1 : 0, (x.pauses || []).length, x.pause && !x.pause.back ? 1 : 0]); });
      if (JP) JP.then(function (j) { J = j; joinCard(el.querySelector('#oJ'), r, J); });
      on('oPay', function () { invoiceSheet(r, { J: J, JP: JP }); });
      on('oLater', function () { JP.then(function (j) { laterSheet(r, j); }); });
      on('oFree', function () { if (joinOn(J).length && !on.w) { on.w = 1; return a.toast('Il reste ' + a.fmt(joinOn(J).reduce(function (t, x) { return t + x.left; }, 0)) + ' F à payer (comptoir, services, parking) pour ce véhicule. Touchez encore pour le rendre sans facture : cette dette reste au client.'); } freeSheet(r); });
      on('oBack', function () { pauseSheet(r); });
    });
  }
  function laterSheet(r, J) {
    var a = A();
    a.sheet('<h2>Il paiera après</h2><div class="note small"><div>Montant : <b>' + a.fmt(total(joined(r, J))) + ' F</b>' + (joinOn(J).length ? ', avec ' + (joinOn(J).some(function (x) { return x.k; }) ? 'le reste coché pour ce véhicule' : 'ce qu\'il a pris au comptoir') : '') + '. La facture est faite à crédit et la dette va sur la fiche du client.</div></div><label class="field"><span>Il paiera avant le</span><input class="input" id="lD" type="date" value="' + addDays(today(), 7) + '"></label><button class="btn full" id="lGo">Continuer vers la facture</button>', function (el, close) {
      el.querySelector('#lGo').onclick = function () { var due = el.querySelector('#lD').value; a.db.collection('repairs').doc(r.id).update({ release: clean({ mode: 'credit', due: due, at: Date.now(), by: a.S.email, byName: a.myName() }) }).catch(function () {}); invoiceSheet(r, { later: true, due: due, J: J }); }; /* par-dessus : le Retour ramène à la date promise */
      stay(el, close, r, function (x) { return String(x.saleId || '') + '|' + (x.saleNo || ''); });
    });
  }
  function freeSheet(r) {
    var a = A(), W0 = ['Devis refusé', 'Rien à réparer', 'Geste commercial', 'Autre'];
    a.sheet('<h2>Sortie sans facture</h2><div class="field"><span>Pourquoi ?</span><div class="seg" id="fWh">' + W0.map(function (w, i) { return '<button type="button" data-w="' + w + '"' + (i === 0 ? ' class="on"' : '') + '>' + w + '</button>'; }).join('') + '</div></div><label class="field"><span>Détail (facultatif)</span><input class="input" id="fWt" maxlength="160"></label>' +
      '<div class="small muted">Aucune facture, le stock ne bouge pas. Les travaux prévus restent notés sur la réparation pour relancer le client. Pour faire payer seulement le diagnostic, gardez seulement cette ligne et choisissez « Facturer et encaisser ».</div><button class="btn full" id="fGo">Rendre le véhicule sans facture</button>', function (el, close) {
      el.querySelector('#fWh').onclick = function (e) { var b = e.target.closest('[data-w]'); if (!b) return; this.querySelectorAll('[data-w]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
      el.querySelector('#fGo').onclick = function () {
        var b0 = el.querySelector('#fWh .on'), why = [b0 ? b0.dataset.w : '', el.querySelector('#fWt').value.trim()].filter(Boolean).join(' : '), btn = this; btn.disabled = true;
        var up = Object.assign(skipSteps(r, SKIPPABLE.concat(['facture'])), { release: { mode: 'sans', why: why, at: Date.now(), by: a.S.email, byName: a.myName() }, status: 'terminee', flow: 1 });
        a.db.collection('repairs').doc(r.id).update(up).then(function () { a.log('atelier', a.myName() + ' : ' + r.no + ' (' + (r.plate || '') + ') sort sans facture' + (why ? ' (' + why + ')' : '')); close(); location.hash = '#/atelier/' + r.id + '/sortie'; })
          .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    });
  }
  function pauseSheet(r) {
    var a = A(), esc = a.esc, R0 = ['Pièces pas encore arrivées', 'Le client n\'a pas encore l\'argent', 'Le client veut revenir plus tard', 'Autre'], P0 = [['client', 'Le client'], ['chauffeur', 'Un chauffeur'], ['autre', 'Autre personne']];
    a.sheet('<h2>Il revient plus tard</h2><div class="field"><span>Pourquoi ?</span><div class="seg" id="pWh">' + R0.map(function (w, i) { return '<button type="button" data-w="' + esc(w) + '"' + (i === 0 ? ' class="on"' : '') + '>' + esc(w) + '</button>'; }).join('') + '</div></div><label class="field"><span>Détail (facultatif)</span><input class="input" id="pWt" maxlength="160"></label>' +
      '<div class="grid2f"><label class="field"><span>Jour du retour</span><input class="input" id="pD" type="date"></label><label class="field"><span>Heure</span><input class="input" id="pT" type="time" value="09:00"></label></div><div class="small muted">Sans jour : le client va sur la liste d\'attente des rendez-vous.</div>' +
      '<div class="field"><span>Qui prend le véhicule ?</span><div class="seg" id="pWho">' + P0.map(function (w, i) { return '<button type="button" data-w="' + w[0] + '"' + (i === 0 ? ' class="on"' : '') + '>' + w[1] + '</button>'; }).join('') + '</div></div><label class="field"><span>Son nom</span><input class="input" id="pN" maxlength="60" value="' + esc(r.clientName || '') + '"></label>' +
      '<button class="btn full" id="pGo">Le véhicule sort, la réparation attend</button>', function (el, close) {
      ['pWh', 'pWho'].forEach(function (id) { el.querySelector('#' + id).onclick = function (e) { var b = e.target.closest('[data-w]'); if (!b) return; this.querySelectorAll('[data-w]').forEach(function (x) { x.classList.toggle('on', x === b); }); if (id === 'pWho') el.querySelector('#pN').value = b.dataset.w === 'client' ? (r.clientName || '') : ''; }; });
      el.querySelector('#pGo').onclick = function () {
        var b0 = el.querySelector('#pWh .on'), why = [b0 ? b0.dataset.w : '', el.querySelector('#pWt').value.trim()].filter(Boolean).join(' : '), day = el.querySelector('#pD').value, tm = day ? el.querySelector('#pT').value : '', wh = el.querySelector('#pWho .on'), nm = el.querySelector('#pN').value.trim(), btn = this;
        if (!nm) return a.toast('Écrivez le nom de la personne qui prend le véhicule');
        btn.disabled = true;
        var d = clean({ clientName: r.clientName || '', phone: r.phone || '', clientKey: r.clientKey || keyOf(r.phone), plate: r.plate || '', motif: 'Retour pour la réparation ' + (r.no || '') + (why ? ' : ' + why : ''), date: day, time: tm, status: day ? 'prevu' : 'attente', repairId: r.id, by: a.S.email, createdAt: Date.now() }); d.items = [];
        a.db.collection('appointments').add(d).then(function (ref) {
          var p = clean({ at: Date.now(), by: a.S.email, byName: a.myName(), why: why, date: day, time: tm, rdvId: ref.id }); p.remis = { who: wh ? wh.dataset.w : 'client', name: nm };
          return a.db.collection('repairs').doc(r.id).update({ pause: p, pauses: firebase.firestore.FieldValue.arrayUnion(p) }).then(function () {
            a.log('atelier', a.myName() + ' : ' + r.no + ' (' + (r.plate || '') + ') sort en attendant son retour' + (why ? ' (' + why + ')' : '') + (day ? ', retour le ' + fr(day) : ', liste d\'attente'));
            close();
            if (day && keyOf(d.phone).length >= 11) rdvAuto(d, ref.id).then(function () { a.toast('C\'est noté. Le client a reçu son rendez-vous sur WhatsApp.'); }, function () { a.toast('C\'est noté. Message non envoyé : réessayez depuis Rendez-vous.'); });
            else a.toast(day ? 'C\'est noté, rendez-vous le ' + fr(day) : 'C\'est noté, le client est sur la liste d\'attente');
          });
        }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    });
  }
  /* Retour du véhicule : la réparation reprend là où elle était. */
  function backIn(r) {
    var a = A(), P0 = r.pause || {};
    a.db.collection('repairs').doc(r.id).update({ 'pause.back': { at: Date.now(), by: a.S.email, byName: a.myName() } }).then(function () {
      if (P0.rdvId) a.db.collection('appointments').doc(P0.rdvId).update({ status: 'arrive', repairId: r.id }).catch(function () {});
      a.log('atelier', a.myName() + ' : ' + r.no + ' (' + (r.plate || '') + ') est revenu à l\'atelier'); a.toast('Le véhicule est revenu : la réparation reprend');
    }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
  }
  function setSt(r, s) {
    var a = A();
    a.db.collection('repairs').doc(r.id).update({ status: s, history: firebase.firestore.FieldValue.arrayUnion({ st: s, at: Date.now(), by: a.S.email }) }).then(function () {
      a.log('atelier', a.myName() + ' : ' + r.no + ' (' + r.plate + ') → ' + STL[s]);
      syncJobs([Object.assign({}, r, { status: s })]);
      if (s === 'terminee' && r.phone && a.notifyClient) { /* toujours par le logiciel (numéro de l'entreprise) */
        a.sheet('<h2>Véhicule prêt</h2><p class="muted" style="margin:0 0 8px">' + a.esc(r.plate || '') + ' · ' + a.esc(r.clientName || '') + '</p><div class="note">Le client reçoit un message du numéro de l\'entreprise : son véhicule est prêt, l\'adresse, et qui appeler.</div><button class="btn full" id="zGo">Prévenir le client</button><button class="btn ghost full" id="zNo">Plus tard</button>',
          function (el, close) { el.querySelector('#zNo').onclick = close; el.querySelector('#zGo').onclick = function () { var b = this; b.disabled = true; a.notifyClient({ phone: r.phone, name: r.clientName, plate: r.plate }).then(close).catch(function () { b.disabled = false; }); }; });
      } else if (s === 'terminee' && r.phone && money()) {
        var txt = 'Bonjour ' + r.clientName + ', votre véhicule ' + r.plate + ' est prêt. Montant : ' + a.fmt(total(r)) + ' FCFA. Vous pouvez venir le récupérer.\n' + ((companies()[r.company || 'SA'] || {}).name || '');
        a.sheet('<h2>Véhicule prêt</h2><div class="note" style="white-space:pre-line">' + a.esc(txt) + '</div><a class="btn full wa" target="_blank" rel="noopener" href="https://wa.me/' + keyOf(r.phone) + '?text=' + encodeURIComponent(txt) + '">Prévenir par WhatsApp</a><button class="btn ghost full" id="zNo">Plus tard</button>',
          function (el, close) { el.querySelector('#zNo').onclick = close; });
      }
    }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
  }
  /* Écrire seulement ce que demande l'étape : le diagnostic, ou les travaux effectués. */
  function oneText(r, k) {
    var a = A(), esc = a.esc, L = { diagnosis: ['Diagnostic', 'Ce que le mécanicien a trouvé'], works: ['Travaux effectués', 'Ce qui a été fait'] }[k];
    a.sheet('<h2>' + L[0] + '</h2><div class="small muted">' + esc((r.plate || '') + ' · ' + [r.brand, r.model].filter(Boolean).join(' ')) + (r.complaint ? '<br>Motif : ' + esc(r.complaint) : '') + '</div><label class="field"><span>' + L[1] + '</span><textarea class="input" id="oT" rows="5" maxlength="1500" style="height:auto;padding:10px 12px">' + esc(r[k] || '') + '</textarea></label><div class="dg-w" id="oPh"></div><button class="btn full" id="oGo">Enregistrer et valider l\'étape</button>',
      function (el, close) { dgMount(el.querySelector('#oPh'), r, k === 'works' ? ['reparation'] : ['remarque', 'diagnostic'], true, el); el.querySelector('#oGo').onclick = function () { var v = el.querySelector('#oT').value.trim(); if (v.length < 3) return a.toast('Écrivez quelques mots'); this.disabled = true; var up = {}; up[k] = v; a.db.collection('repairs').doc(r.id).update(up).then(function () { r[k] = v; close(); flowSet(r, k === 'diagnosis' ? 'diagnostic' : 'travaux'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }; });
  }
  /* Confier la voiture à un ou plusieurs intervenants et désigner le responsable (demande de Mandiaye, 09/12/2026).
     Chaque intervenant qui a un compte voit seulement cette voiture : le travail demandé, les travaux et pièces, les photos. Ni le client, ni les prix. */
  function delegateSheet(r) {
    var a = A(), esc = a.esc;
    mechs().then(function (m) {
      var cur = {}; (r.assignees || []).forEach(function (x) { cur[x.id] = 1; }); if (r.assignee && !(r.assignees || []).length) m.forEach(function (x) { if (x.email === r.assignee) cur[x.id] = 1; });
      var lead = (r.lead && r.lead.id) || '';
      a.sheet('<h2>Intervenants de ' + esc(r.plate || r.no) + '</h2><div class="small muted">Cochez tous ceux qui travaillent sur ce véhicule, puis désignez le responsable. Ceux qui ont un compte voient seulement cette voiture (ni le client, ni les prix).</div>' +
        '<div class="list card" style="margin-top:10px">' + (m.length ? m.map(function (x) { return '<label class="item" style="gap:10px"><input type="checkbox" data-i="' + esc(x.id) + '"' + (cur[x.id] ? ' checked' : '') + '><span class="grow"><b>' + esc(x.name) + '</b><div class="small muted">' + esc([x.specialty, x.email ? 'a un compte' : 'sans compte'].filter(Boolean).join(' · ')) + '</div></span></label>'; }).join('') : '<div class="empty">Aucun intervenant. Ajoutez-les dans Atelier › Intervenants.</div>') + '</div>' +
        '<label class="field"><span>Responsable du véhicule</span><select class="input" id="dR"><option value="">Non désigné</option>' + m.map(function (x) { return '<option value="' + esc(x.id) + '"' + (lead === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label>' +
        '<button class="btn full" id="dGo">Enregistrer</button><button class="btn ghost full" id="dOk">Fermer</button>',
        function (el, close) {
          el.querySelector('#dOk').onclick = close;
          var R = el.querySelector('#dR');
          /* Le responsable choisi est aussi coché comme intervenant. */
          R.onchange = function () { var c = R.value && el.querySelector('[data-i="' + R.value + '"]'); if (c) c.checked = true; };
          el.querySelector('#dGo').onclick = function () {
            var by = {}; m.forEach(function (x) { by[x.id] = x; });
            var L = [].filter.call(el.querySelectorAll('[data-i]'), function (c) { return c.checked; }).map(function (c) { var x = by[c.dataset.i]; return clean({ id: x.id, n: x.name, e: x.email || '' }); });
            var ld = R.value && by[R.value] ? { id: R.value, name: by[R.value].name } : null;
            if (ld && !L.some(function (x) { return x.id === ld.id; })) L.unshift(clean({ id: ld.id, n: ld.name, e: by[ld.id].email || '' }));
            if (ld) L.sort(function (x, y) { return (y.id === ld.id) - (x.id === ld.id); }); /* le responsable en premier */
            var mails = L.map(function (x) { return x.e; }).filter(Boolean), names = L.map(function (x) { return x.n; }).join(', ');
            /* Gmail et numéro en même temps (v837) : la voiture se voit aussi quand l'intervenant entre de l'autre façon (alt de sa fiche). */
            L.forEach(function (x) { var al = (by[x.id] || {}).alt; if (al && mails.indexOf(al) < 0) mails.push(al); });
            var b = a.db.batch(), j = jobOf(r); j.assignee = mails[0] || ''; j.assigneeName = names; j.assignEmails = mails;
            b.set(a.db.collection('jobs').doc(r.id), j, { merge: true });
            b.update(a.db.collection('repairs').doc(r.id), { assignees: L, assignee: mails[0] || '', assigneeName: names, lead: ld });
            var btn = this; btn.disabled = true;
            b.commit().then(function () { a.log('atelier', a.myName() + ' : ' + r.no + ' (' + (r.plate || '') + ') confié à ' + (names || 'personne') + (ld ? ', responsable ' + ld.name : '')); a.toast('Enregistré'); close(); }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    });
  }
  function textsSheet(r, only) {
    if (only) return oneText(r, only);
    var a = A(), esc = a.esc, ta = function (id, label, v) { return '<label class="field"><span>' + label + '</span><textarea class="input" id="' + id + '" rows="3" maxlength="1500" style="height:auto;padding:10px 12px">' + esc(v || '') + '</textarea></label>'; };
    a.sheet('<h2>Intervention</h2>' + ta('tI', 'Motif, plainte du client', r.complaint) + ta('tD', 'Diagnostic', r.diagnosis) + '<div class="dg-w" id="tPh1"></div>' + ta('tW', 'Travaux effectués', r.works) + '<div class="dg-w" id="tPh2"></div>' + ta('tR', 'Recommandations pour la prochaine visite', r.advice) + '<button class="btn full" id="tGo">Enregistrer</button>',
      function (el, close) { dgMount(el.querySelector('#tPh1'), r, ['remarque', 'diagnostic'], true, el); dgMount(el.querySelector('#tPh2'), r, ['reparation'], true, el); el.querySelector('#tGo').onclick = function () { var up = { complaint: el.querySelector('#tI').value.trim(), diagnosis: el.querySelector('#tD').value.trim(), works: el.querySelector('#tW').value.trim(), advice: el.querySelector('#tR').value.trim() }; a.db.collection('repairs').doc(r.id).update(up).then(function () { syncJobs([Object.assign({}, r, up)]); close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }; });
  }
  /* Choix des mécaniciens d'une ligne. */
  function mechChips(el, sel) {
    var a = A(), box = el.querySelector('#xMe');
    mechs().then(function (m) {
      box.innerHTML = m.length ? m.map(function (x) { return '<button type="button" class="chip' + (sel.indexOf(x.name) >= 0 ? ' on' : '') + '" data-m="' + a.esc(x.name) + '">' + a.esc(x.name) + '</button>'; }).join('') : '<span class="small muted">Aucun intervenant : ajoutez-les dans « Intervenants ».</span>';
      box.onclick = function (e) { var b = e.target.closest('[data-m]'); if (b) b.classList.toggle('on'); };
    });
    return function () { return [].map.call(box.querySelectorAll('.on'), function (b) { return b.dataset.m; }); };
  }
  function extraFields(x) { var esc = A().esc; return '<div class="grid2f"><label class="field"><span>N° de série</span><input class="input" id="xSe" maxlength="60" value="' + esc(x.serial || '') + '"></label><label class="field"><span>Garantie</span><input class="input" id="xGa" maxlength="40" placeholder="ex. 15 jours, 3 mois" value="' + esc(x.warranty || '') + '"></label></div>'; }
  /* Règle : « on ne peut pas vendre ce qu'on n'a pas » : la FACTURE attend que les pièces soient en stock. Le DEVIS, lui, se fait même si une pièce est en rupture
     (demande du propriétaire, 17/12/2026 : « on doit pouvoir faire un devis même si les pièces sont en rupture ») : la pièce est ajoutée, marquée « à commander ».
     Compare les pièces de la réparation au stock du lieu choisi. */
  function siteOf(r) { var S = window.SU_STOCK; return r.site || (S.SITES[0] || 'Principal'); }
  var SHORT = { k: '', t: 0, l: [] };
  function shortOf(r, parts) {
    var a = A(), S = window.SU_STOCK, site = siteOf(r), need = {}, nm = {};
    (parts || partsOf(r)).forEach(function (x) { if (x.pid && !pris(r, x)) { /* déjà sortie à la caisse (v1029) */ need[x.pid] = (need[x.pid] || 0) + (+x.qty || 0); nm[x.pid] = x.name; } });
    return Promise.all(Object.keys(need).map(function (pid) {
      return a.db.collection('products').doc(pid).get().then(function (d) {
        var p = d.exists ? d.data() : null, q = p ? S.qtyAt(p, site) : 0;
        if (q === null) return null;
        return q < need[pid] ? { pid: pid, name: (p && p.name) || nm[pid], need: need[pid], have: Math.max(0, q) } : null;
      });
    })).then(function (l) { return l.filter(Boolean); });
  }
  function shortMsg(l, site) { var a = A(); return 'Stock insuffisant à « ' + site + ' » : ' + l.map(function (x) { return x.name + ' (il faut ' + a.fmt(x.need) + ', il y a ' + a.fmt(x.have) + ')'; }).join(' ; '); }
  function shortNote(l, site) { var a = A(); return '<div class="note warn small"><div><b>Stock insuffisant à « ' + a.esc(site) + ' »</b><br>' + l.map(function (x) { return a.esc(x.name) + ' : il faut ' + a.fmt(x.need) + ', il y a ' + a.fmt(x.have); }).join('<br>') + '<br>On ne vend pas ce qu\'on n\'a pas : retirez la pièce, changez la quantité, ou attendez l\'achat.</div></div>'; }
  /* old : la ligne à remplacer (même place, même quantité et mêmes intervenants au départ). Sans old : une pièce en plus. */
  function partSheet(r, old, done) { /* done() : appelé quand la pièce est ajoutée ou remplacée */
    var a = A(), esc = a.esc, S = window.SU_STOCK, plist = [], M = money();
    a.sheet('<h2>' + (old ? 'Remplacer la pièce' : 'Ajouter une pièce') + '</h2>' + (old ? '<div class="note small"><div>À la place de <b>' + esc(old.name) + '</b>. Le stock ne bouge pas : il ne sort qu\'à la facture.</div></div>' : '') + '<label class="field"><span>Pièce du stock</span><input class="input" id="pQ" type="search" autocomplete="off" placeholder="Nom, référence ou code-barres"></label>' + (a.sortBar ? a.sortBar('pieces') : '') +
      '<div class="card list" id="pR" style="max-height:340px;overflow:auto;padding:0"></div><div id="pChosen"></div>' +
      '<div class="small muted" id="pInfo"></div><div class="grid2f"><label class="field"><span>Quantité</span><input class="input" id="pN" type="number" inputmode="decimal" step="any" min="0" value="' + (old ? old.qty : 1) + '"></label><label class="field"' + (M ? '' : ' hidden') + '><span>Prix unitaire HT (F)</span><input class="input" id="pP" type="number" inputmode="numeric" min="0"></label></div>' +
      '<div class="field"><span>Intervenants</span><div class="chips" id="xMe"></div></div>' + extraFields({}) +
      '<button class="btn full" id="pGo">' + (old ? 'Remplacer' : 'Ajouter') + '</button><div class="small muted center">Le stock ne sort qu\'à la facture.</div>',
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, sel = null, getM = mechChips(el, old ? old.mech || [] : []);
        /* Pièces affichées en lignes horizontales, comme Nouvelle vente (demande du propriétaire, 13/12/2026 : « dans le devis côté atelier les pièces s'affichent toujours en vertical ») : SU_STOCK.pickRow. */
        var srt = function () { if (a.sortList) plist = a.sortList('pieces', plist, function (p) { return p.name; }, function (p) { return p.createdAt || p.updatedAt; }, function (p) { return p.id; }); }, tq = 0;
        var nz = function (x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
        var res = function () { var t = nz($('pQ').value.trim()), l = window.SU_CHERCHE(plist, t), pt = window.SU_CHERCHE.part($('pR'), t, l, 30, res); /* le plus conforme d'abord, ruptures comprises (v1004) */
          $('pR').innerHTML = l.length ? pt.l.map(function (p) { return S.pickRow(p, 'data-pp="' + esc(p.id) + '"', { site: r.site || undefined, btn: sel && sel.id === p.id ? '✔ Choisie' : 'Choisir' }); }).join('') + pt.h : '<div class="empty">' + (plist.length ? 'Aucune pièce pour « ' + esc($('pQ').value) + ' »' : 'Chargement…') + '</div>'; };
        SU_DATA.products.get().then(function (q) { q.forEach(function (d) { var p = d.data(); if (p.unit !== 'service' && !p.hasVariants && !p.mergedInto) plist.push(Object.assign({ id: d.id }, p)); }); srt(); res(); });
        el.addEventListener('su-sort', function () { srt(); res(); });
        $('pQ').oninput = function () { clearTimeout(tq); tq = setTimeout(res, 170); };
        $('pR').onclick = function (e) { var b = e.target.closest('[data-pp]'); if (!b) return; var p = plist.filter(function (x) { return x.id === b.dataset.pp; })[0]; if (p) choose(p); };
        var choose = function (p) { sel = p; $('pChosen').innerHTML = '<div class="note small"><div>Pièce choisie : <b>' + esc(p.name) + '</b>' + (p.ref ? ' · Réf. ' + esc(p.ref) : '') + (p.refFrey ? ' · FREY ' + esc(p.refFrey) : '') + ' <button type="button" class="btn sm ghost" id="pChg">Changer</button></div></div>'; $('pR').hidden = true; $('pChg').onclick = function () { $('pR').hidden = false; res(); $('pQ').focus(); }; pick(); };
        var pick = function () { if (sel && a.used) a.used('pieces', sel.id); if (sel) { $('pP').value = sel.promo || sel.price || 0; var C0 = window.SU_CLIENTS, s0 = sel; /* client garagiste : sa remise habituelle (12/12/2026) */ if (C0 && C0.remPrice && (r.clientKey || r.phone)) C0.remPrice(r.clientKey || r.phone, sel, +$('pP').value).then(function (x) { var b0 = +$('pP').value; if (sel === s0 && x.price < b0) { $('pP').value = x.price; C0.remToast(x, sel.name, b0); } else if (x.ask && sel === s0) C0.remToast(x); }); stkInfo(); } };
        /* Stock de la pièce choisie : en rouge s'il n'y en a pas assez ; la pièce va quand même sur le devis (17/12/2026). */
        var stkInfo = function () { var ix = $('pInfo'); if (!sel || !ix) return; var q = S.qtyAt(sel, siteOf(r)), n = parseFloat(String($('pN').value).replace(',', '.')) || 0; ix.classList.remove('at-short');
          if (q === null) { ix.textContent = 'Stock non compté'; return; }
          if (q < n) { ix.classList.add('at-short'); ix.textContent = '📦 ' + (q > 0 ? 'Seulement ' + a.qty(q) + ' en stock' : 'En rupture') + ' à « ' + siteOf(r) + ' ». La pièce va quand même sur le devis, marquée « à commander » ; la facture se fera quand elle sera en stock.'; return; }
          ix.textContent = a.qty(q) + ' en stock à ' + siteOf(r); };
        $('pN').addEventListener('input', stkInfo);
        if (S.addBtn) S.addBtn($('pQ'), function (np) { plist.unshift(np); choose(np); });
        $('pGo').onclick = function () {
          if (!sel) return a.toast('Choisissez une pièce de la liste');
          var n = parseFloat(String($('pN').value).replace(',', '.')) || 0; if (!(n > 0)) return a.toast('Écrivez la quantité');
          var x = clean({ k: uid(), pid: sel.id, name: sel.name, ref: sel.ref || '', qty: n, price: +$('pP').value || 0, mech: getM(), serial: $('xSe').value.trim(), warranty: $('xGa').value.trim() });
          if (!x.mech) x.mech = [];
          /* Prix minimum (prix en gros, sinon plus que le prix d'achat) : seul Mandiaye descend plus bas. */
          if (x.price < (+(sel.promo || sel.price) || 0) && (!old || x.price !== +old.price) && S.pxGate && S.pxGate(this, [{ pid: sel.id, name: sel.name, price: x.price, unit: sel.unit }])) return;
          var btn = this; btn.disabled = true;
          var list = partsOf(r), at = old ? list.map(function (y) { return y.k; }).indexOf(old.k) : -1; if (at >= 0) list[at] = x; else list = list.concat([x]);
          shortOf(r, list.filter(function (y) { return y.pid === sel.id; })).catch(function () { return []; }).then(function (sh) {
            /* Pas assez en stock : la pièce va quand même sur le devis (17/12/2026) ; seule la facture attend la pièce. */
            return a.db.collection('repairs').doc(r.id).update({ parts: list }).then(function () { if (old) a.log('atelier', a.myName() + ' : ' + r.no + ' · pièce remplacée : ' + old.name + ' → ' + x.name); close(); if (done) done(); if (sh.length) a.toast('Ajoutée au devis. À commander : ' + shortMsg(sh, siteOf(r)).replace(/^Stock insuffisant/, 'pas assez en stock')); });
          }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function laborSheet(r) {
    var a = A(), esc = a.esc, M = money(), cat = '', q = '', L = [];
    a.sheet('<h2>Ajouter de la main d\'œuvre</h2><div class="chips" data-liste="1" id="lC"><button type="button" class="chip on" data-c="">Toutes les catégories</button>' + CATS.map(function (c) { return '<button type="button" class="chip" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div>' +
      '<label class="search">' + a.I.search + '<input id="lQ" type="search" placeholder="Chercher une prestation" aria-label="Chercher une prestation"></label>' + (a.sortBar ? a.sortBar('mo') : '') + '<div class="card list at-pick" id="lL"><div class="empty">Chargement…</div></div>' +
      '<label class="field"><span>Désignation</span><input class="input" id="lN" maxlength="120" placeholder="Touchez une prestation ou écrivez-la"></label>' +
      '<div class="grid2f"><label class="field"><span>Quantité</span><input class="input" id="lQt" type="number" inputmode="decimal" step="any" min="0" value="1"></label><label class="field"' + (M ? '' : ' hidden') + '><span>Prix unitaire HT (F)</span><input class="input" id="lP" type="number" inputmode="numeric" min="0"></label></div>' +
      '<div class="field"><span>Intervenants</span><div class="chips" id="xMe"></div></div>' + extraFields({}) + '<button class="btn full" id="lGo">Ajouter</button>',
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, pick = null, getM = mechChips(el, []);
        var draw = function () { var qq = q.toLowerCase(), l = L.filter(function (x) { return (!cat || x.cat === cat) && (!qq || x.name.toLowerCase().indexOf(qq) >= 0); }); if (a.sortList) l = a.sortList('mo', l, function (x) { return x.name; }, function (x) { return x.createdAt || x.updatedAt; }, function (x) { return x.id; }); l = l.slice(0, 60); $('lL').innerHTML = l.length ? l.map(function (x) { return '<button type="button" class="item" data-l="' + esc(x.id) + '"><span class="grow">' + esc(x.name) + '<div class="small muted">' + esc(x.cat || '') + '</div></span>' + (M ? '<b>' + a.fmt(x.price) + ' F</b>' : '') + '</button>'; }).join('') : '<div class="empty">Aucune prestation. Écrivez-la en dessous.</div>'; };
        labors().then(function (l) { L = l; draw(); });
        $('lC').onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; cat = b.dataset.c; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
        $('lQ').oninput = function () { q = this.value; draw(); };
        el.addEventListener('su-sort', function () { draw(); });
        $('lL').onclick = function (e) { var b = e.target.closest('[data-l]'); if (!b) return; pick = L.filter(function (x) { return x.id === b.dataset.l; })[0]; if (a.used && pick) a.used('mo', pick.id); $('lN').value = pick.name; $('lP').value = pick.price || 0; };
        $('lGo').onclick = function () {
          var name = $('lN').value.trim(); if (name.length < 2) return a.toast('Choisissez ou écrivez la prestation');
          var n = parseFloat(String($('lQt').value).replace(',', '.')) || 0; if (!(n > 0)) return a.toast('Écrivez la quantité');
          var x = clean({ k: uid(), lid: pick && pick.name === name ? pick.id : '', name: name, cat: pick && pick.name === name ? pick.cat : '', qty: n, price: +$('lP').value || 0, mech: getM(), serial: $('xSe').value.trim(), warranty: $('xGa').value.trim() });
          if (!x.mech) x.mech = [];
          a.db.collection('repairs').doc(r.id).update({ labor: laborOf(r).concat([x]), diag: [] }).then(close).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Modifier ou retirer une ligne. */
  function lineSheet(r, kind, k) {
    var a = A(), esc = a.esc, M = money(), arr = kind === 'p' ? partsOf(r) : laborOf(r), i = arr.map(function (x) { return x.k; }).indexOf(k), x = arr[i]; if (!x) return;
    a.sheet('<h2>' + esc(x.name) + '</h2><div class="grid2f"><label class="field"><span>Quantité</span><input class="input" id="eQ" type="number" inputmode="decimal" step="any" min="0" value="' + x.qty + '"></label><label class="field"' + (M ? '' : ' hidden') + '><span>Prix unitaire HT (F)</span><input class="input" id="eP" type="number" inputmode="numeric" min="0" value="' + x.price + '"></label></div>' +
      '<div class="field"><span>Intervenants</span><div class="chips" id="xMe"></div></div>' + extraFields(x) +
      '<button class="btn full" id="eGo">Enregistrer</button>' + (kind === 'p' ? '<button class="btn ghost full" id="eR">Remplacer par une autre pièce</button>' : '') + '<button class="btn danger full" id="eX">Retirer la ligne</button>',
      function (el, close) {
        var getM = mechChips(el, x.mech || []), save = function (list) { var up = {}; up[kind === 'p' ? 'parts' : 'labor'] = list; if (kind === 'l') up.diag = []; (kind === 'p' && x.pid ? shortOf(r, list.filter(function (y) { return y.pid === x.pid; })).catch(function () { return []; }) : Promise.resolve([])).then(function (sh) { return a.db.collection('repairs').doc(r.id).update(up).then(function () { close(); if (sh.length) a.toast('Enregistré. À commander : ' + shortMsg(sh, siteOf(r)).replace(/^Stock insuffisant/, 'pas assez en stock')); }); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        el.querySelector('#eGo').onclick = function () { var n = parseFloat(String(el.querySelector('#eQ').value).replace(',', '.')) || 0; if (!(n > 0)) return a.toast('Écrivez la quantité'); arr[i] = Object.assign({}, x, { qty: n, price: +el.querySelector('#eP').value || 0, mech: getM(), serial: el.querySelector('#xSe').value.trim(), warranty: el.querySelector('#xGa').value.trim() }); save(arr); };
        el.querySelector('#eX').onclick = function () { arr.splice(i, 1); save(arr); };
        var er = el.querySelector('#eR'); if (er) er.onclick = function () { partSheet(r, x, function () { close(); }); }; /* par-dessus (règle du Retour, v956) : le Retour ramène à cette ligne ; remplacée, elle se ferme */
      });
  }
  /* Facturer : la facture part au nom de la société choisie (avec ou sans TVA), le stock des pièces sort maintenant.
     Ce qui n'est pas payé tout de suite reste à payer (créance du client). */
  function payFields(t) {
    return '<label class="field"><span>Montant payé maintenant (F)</span><input class="input" id="iP" type="number" inputmode="numeric" min="0" max="' + t + '" value="' + t + '"></label>' +
      '<div class="field"><span>Mode de paiement</span><div class="seg" id="iM">' + Object.keys(MODES).map(function (k, i) { return '<button type="button" data-m="' + k + '"' + (i === 0 ? ' class="on"' : '') + '>' + MODES[k] + '</button>'; }).join('') + '<button type="button" data-m="plus">Plusieurs moyens</button></div></div><div id="iMulti" hidden></div>' + /* répartir l'argent sur plusieurs moyens */ '<div id="iRecu" hidden></div>' + /* reçu du paiement (v1000) */
      '<div id="iCq" hidden><div class="grid2f"><label class="field"><span>N° du chèque *</span><input class="input" id="iCn" maxlength="30"></label><label class="field"><span>Date du chèque *</span><input class="input" id="iCd" type="date" value="' + today() + '"></label></div><label class="field"><span>Banque *</span><select class="input" id="iCb"><option value="">Choisir la banque</option>' + BANKS.map(function (b) { return '<option>' + b + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="note" id="iR"></div>';
  }
  function payRead(el, t, a) {
    if (el._rb && el._rb.busy()) { a.toast('Le reçu est en train de partir : attendez un instant'); return null; }
    var m = el.querySelector('#iM .on').dataset.m, paid = Math.max(0, Math.min(t, Math.round(+el.querySelector('#iP').value || 0)));
    /* Plusieurs moyens : chaque moyen devient un paiement de la facture ; s'il reste, c'est à crédit. */
    if (m === 'plus' || m === 'echange') { var L = el._mp ? el._mp.get() : [], sm = L.reduce(function (x, l) { return x + l.a; }, 0), bad = a.mpBad(L); if (!L.length) { a.toast('Écrivez le montant de chaque moyen de paiement'); return null; } if (bad) { a.toast(bad); return null; } if (sm > t) { a.toast('Les montants dépassent le total de ' + a.fmt(sm - t) + ' F'); return null; } return { m: L.length === 1 && !L[0].d ? L[0].m : 'plus', paid: sm, left: t - sm, cheque: null, split: L }; }
    var cq = null; if (m === 'cheque' && paid > 0) { cq = { no: el.querySelector('#iCn').value.trim(), date: el.querySelector('#iCd').value, bank: el.querySelector('#iCb').value }; if (!cq.no || !cq.date || !cq.bank) { a.toast('Écrivez le numéro, la date et la banque du chèque'); return null; } }
    /* Virement (v1000) : la facture garde un vrai paiement par virement, comme « Plusieurs moyens ». */
    return { m: m, paid: paid, left: t - paid, cheque: cq, split: m === 'virement' && paid > 0 ? [{ m: 'virement', a: paid }] : null };
  }
  function payBind(el, t, a) {
    var show = function () { var T = +el.querySelector('#iP').max || t; if (el._mp) el._mp.setTotal(T); var p = Math.max(0, Math.min(T, Math.round(+el.querySelector('#iP').value || 0))), l = T - p; el.querySelector('#iR').innerHTML = l > 0 ? 'Reste à payer : <b>' + a.fmt(l) + ' F</b> (noté dans les créances du client)' : 'Facture payée en entier.'; };
    el.querySelector('#iP').oninput = show; show();
    /* Le reçu Wave, Orange Money, la photo du chèque… : gardé comme preuve sur la facture et dans l'historique du client (v1000, js/preuves.js). */
    el._rnew = function () { el._rb = window.SU_PREUVE ? window.SU_PREUVE.box(el.querySelector('#iRecu'), { key: el._rk, amt: function (k) { var b = el.querySelector('#iM .on'), m = b ? b.dataset.m : '', mp = m === 'plus' || m === 'echange', l = mp && el._mp ? el._mp.get().filter(function (x) { return x.m === k; })[0] : null; return l ? l.a : mp ? 0 : Math.round(+el.querySelector('#iP').value || 0); } }) : null; }; el._rnew();
    var recSet = function () { var b = el.querySelector('#iM .on'), m = b ? b.dataset.m : '', p = Math.round(+el.querySelector('#iP').value || 0); if (el._rb) el._rb.set((m === 'plus' || m === 'echange') && el._mp ? el._mp.get().map(function (l) { return l.m; }) : p > 0 ? [m] : []); };
    ['input', 'change', 'click'].forEach(function (ev) { el.addEventListener(ev, function (e) { if (e.target && e.target.closest && e.target.closest('#iRecu')) return; setTimeout(recSet, 0); }); });
    el.querySelector('#iM').onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b) return; this.querySelectorAll('[data-m]').forEach(function (x) { x.classList.toggle('on', x === b); }); el.querySelector('#iCq').hidden = b.dataset.m !== 'cheque';
      /* « Échange » : la même liste que « Plusieurs moyens », qui commence par le bien donné (véhicule, terrain…), son détail et sa valeur. */
      var xg = b.dataset.m === 'echange', pl = b.dataset.m === 'plus' || xg; if (el._mp && el._mp.start !== (xg ? 'echange' : '')) el._mp = null;
      el.querySelector('#iMulti').hidden = !pl; el.querySelector('#iP').closest('.field').hidden = pl; el.querySelector('#iR').hidden = pl; if (pl && !el._mp) { el._mp = a.multiPay(el.querySelector('#iMulti'), +el.querySelector('#iP').max || t, null, xg ? 'echange' : ''); el._mp.start = xg ? 'echange' : ''; } };
  }
  /* Faire le devis (ou l'avenant) : il reprend les pièces et la main d'œuvre de la réparation, avec les mentions d'un devis de garage. */
  function quoteSheet(r) {
    var a = A(), esc = a.esc, s = sums(r), av = !!accepted(r), old = r.quote || null;
    if (!(s.total > 0)) return a.toast('Ajoutez d\'abord les pièces et la main d\'œuvre');
    if (partsOf(r).some(function (x) { return !(x.price > 0); }) || laborOf(r).some(function (x) { return !(x.price > 0); })) return a.toast('Écrivez le prix de chaque ligne avant de faire le devis');
    a.sheet('<h2>' + (av ? 'Avenant au devis ' + esc(old && old.no || '') : 'Devis de la réparation ' + esc(r.no)) + '</h2>' +
      '<div class="card list"><div class="item"><span class="grow">Pièces HT</span><span>' + a.fmt(s.parts) + ' F</span></div><div class="item"><span class="grow">Main d\'œuvre HT</span><span>' + a.fmt(s.mo) + ' F</span></div>' + (s.rate ? '<div class="item"><span class="grow">TVA ' + s.rate + ' %</span><span>' + a.fmt(s.tva) + ' F</span></div>' : '') + '<div class="item"><b class="grow">Total du devis</b><b>' + a.fmt(s.total) + ' F</b></div></div>' +
      '<label class="field"><span>Travaux à effectuer *</span><textarea class="input" id="qW" rows="3" maxlength="600" placeholder="Ce que l\'atelier va faire">' + esc((old && old.work) || r.diagnosis || r.complaint || '') + '</textarea></label>' +
      '<div class="grid2f"><label class="field"><span>Délai : sortie prévue le</span><input class="input" id="qD" type="date" value="' + esc(r.plannedOut || '') + '"></label><label class="field"><span>Valable (jours)</span><input class="input" id="qV" type="number" min="1" inputmode="numeric" value="' + ((old && old.validDays) || QVALID) + '"></label></div>' +
      '<label class="choice"><input type="checkbox" id="qX"' + (old && old.diagDue ? ' checked' : '') + '><span>Le diagnostic reste dû même si le client refuse le devis</span></label>' +
      '<div class="small muted">Pour changer une pièce ou un prix, fermez et modifiez la réparation : le devis se mettra à jour tout seul.</div>' +
      '<button class="btn full" id="qGo">' + (av ? 'Créer l\'avenant' : 'Créer le devis') + '</button>', function (el, close) {
        el.querySelector('#qGo').onclick = function () {
          var b = this, work = el.querySelector('#qW').value.trim(); if (work.length < 3) return a.toast('Écrivez les travaux à effectuer');
          b.disabled = true;
          var base = av && old ? (old.base || old.no) : '', nAv = av && old ? (old.ver || 0) + 1 : 0;
          (av && base ? Promise.resolve(base + '-A' + nAv) : window.SU_NEXTNO('D', 'devis-' + new Date().getFullYear())).then(function (no) {
            var sub = function (x) { return clean({ name: x.name, ref: x.ref || '', pid: x.pid || '', qty: x.qty, price: x.price, warranty: x.warranty || '' }); };
            var q = { no: no, base: base || no, ver: nAv, at: Date.now(), by: a.S.email, byName: a.myName(), work: work.slice(0, 600), delay: el.querySelector('#qD').value || '', validDays: Math.max(1, +el.querySelector('#qV').value || QVALID),
              diagDue: el.querySelector('#qX').checked, sig: quoteSig(r), disc: s.disc, ht: s.ht, tva: s.tva, rate: s.rate, total: s.total, parts: partsOf(r).map(sub), labor: laborOf(r).map(function (x) { return { name: x.name, qty: x.qty, price: x.price }; }) };
            if (av && old) q.avenantOf = old.no;
            var up = { quote: q }; if (old) up.quoteHist = firebase.firestore.FieldValue.arrayUnion(clean({ no: old.no, at: old.at, total: old.total, accord: old.accord || null }));
            /* Devis choisi tout de suite après la fiche : le diagnostic est noté « passé », la réparation est en cours. */
            var sk = skipSteps(r, ['diagnostic']); if (Object.keys(sk).length) { Object.keys(sk).forEach(function (k) { up[k] = sk[k]; }); up.flow = 1; if (stOf(r) === 'attente') { up.status = 'encours'; up.history = firebase.firestore.FieldValue.arrayUnion({ st: 'encours', at: Date.now(), by: a.S.email }); } }
            if (q.delay && q.delay !== r.plannedOut) up.plannedOut = q.delay;
            return a.db.collection('repairs').doc(r.id).update(up).then(function () {
              a.log('atelier', a.myName() + ' : ' + r.no + ' · ' + (av ? 'avenant ' : 'devis ') + no + ' · ' + a.fmt(q.total) + ' F');
              close(); quoteView(Object.assign({}, r, up));
            });
          }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Le devis en PDF : pièces avec leur état et leur marque, main d'œuvre, TVA, délai, validité, conditions et « Bon pour accord ». */
  function quoteDoc(r) {
    var a = A(), D = window.SU_DOCS, q = r.quote, CO = companies()[r.company || 'SA'] || companies().SA, COND = window.SU_COND || {};
    return Promise.all((q.parts || []).map(function (x) { return x.pid ? a.db.collection('products').doc(x.pid).get().then(function (d) { return d.exists ? d.data() : {}; }).catch(function () { return {}; }) : Promise.resolve({}); })).then(function (P) {
      var fr = function (k) { return k ? k.split('-').reverse().join('/') : ''; };
      return D.invoice({ quote: true, no: q.no, date: new Date(q.at), company: CO, validDays: q.validDays, tva: q.rate ? { rate: q.rate, amount: q.tva, ht: q.ht } : null,
        client: { name: r.clientName || 'Client', phone: r.phone || '', address: r.address || '', email: r.email || '' }, info: ['Réparation ' + r.no],
        vehicle: { plate: r.plate || '', brand: r.brand || '', model: [r.model, r.year ? '(' + r.year + ')' : ''].filter(Boolean).join(' '), km: r.km || 0, vin: r.vin || '', fuel: r.fuel || '' },
        sections: [{ title: 'Pièces et fournitures', rows: (q.parts || []).map(function (x, i) { var p = P[i] || {}; return [x.name, a.qty(x.qty) + ' × ' + a.fmt(x.price), Math.round(x.qty * x.price), [x.ref ? 'Réf. ' + x.ref : '', COND[p.cond] || '', p.partBrand ? 'Marque : ' + p.partBrand : '', x.warranty ? 'Garantie : ' + x.warranty : ''].filter(Boolean).join(' · ')]; }) },
          { title: "Main d'œuvre", rows: (q.labor || []).map(function (x) { return [x.name, a.qty(x.qty) + ' × ' + a.fmt(x.price), Math.round(x.qty * x.price), '']; }) }].filter(function (s) { return s.rows.length; }),
        disc: +q.disc || 0, total: q.total, paid: 0, left: q.total, repair: { work: q.work, delay: fr(q.delay), diagDue: q.diagDue, avenantOf: q.avenantOf || '' } });
    });
  }
  function quoteView(r) {
    var a = A(), esc = a.esc, q = r.quote, F = window.SU_FIND, CO = companies()[r.company || 'SA'] || companies().SA; if (!q) return;
    var qX = !r.saleId && ((a.S.owner && !a.S.ro) || a.S.atRw || a.can(['atelier']));
    var msg = 'Bonjour ' + (r.clientName || '') + ', voici ' + (q.avenantOf ? 'l\'avenant ' : 'le devis ') + q.no + ' pour votre véhicule ' + (r.plate || '') + ' : ' + a.fmt(q.total) + ' FCFA, valable ' + q.validDays + ' jours. Répondez « OK » pour donner votre accord. Merci de votre confiance.\n' + (CO.name || '');
    a.sheet('<h2>' + (q.avenantOf ? 'Avenant ' : 'Devis ') + esc(q.no) + '</h2><div class="small muted">' + esc(r.clientName || '') + ' · ' + esc(r.plate || '') + ' · ' + a.fmt(q.total) + ' F · valable ' + q.validDays + ' jours</div>' +
      (q.accord ? '<div class="note small">Accepté par le client (' + esc(q.accord.how || '') + ') · noté par ' + esc(q.accord.byName || '') + '</div>' : '') +
      (q.stale && !q.accord ? '<div class="note warn small"><div>Ce devis a changé depuis son envoi : renvoyez-le au client.</div></div>' : '') +
      (r.phone && a.notifyClient ? '<button class="btn full" id="qSend">Envoyer au client sur WhatsApp (numéro de l\'entreprise)</button>' : '') + (F ? F.docBar(null, qX) : ''), function (el, close) {
        /* 5e touche « Annuler » (demande du propriétaire, 13/12/2026) : le devis est retiré de la réparation (gardé dans quoteCancel avec le motif) ;
           la réparation propose de nouveau « Un devis » ou « Une facture ». Pas après la facture. */
        if (F) F.bindDocBar(el, function () { return quoteDoc(r); }, (q.avenantOf ? 'Avenant-' : 'Devis-') + q.no + '.pdf', msg, r.phone || '', function () {
          a.sheet('<h2>Annuler ' + (q.avenantOf ? 'l\'avenant ' : 'le devis ') + esc(q.no) + '</h2><p class="muted" style="margin:0">' + a.fmt(q.total) + ' F · réparation ' + esc(r.no || '') + '. Vous pourrez refaire un devis.</p><label class="field"><span>Motif (obligatoire)</span><input class="input" id="rqW" maxlength="120"></label><button class="btn danger full" id="rqGo">Annuler le devis</button>', function (e2, c2) {
            e2.querySelector('#rqGo').onclick = function () { var why = e2.querySelector('#rqW').value.trim(); if (why.length < 3) { e2.querySelector('#rqW').focus(); return a.toast('Écrivez le motif : sans motif, le devis n\'est pas annulé'); } var b = this; b.disabled = true;
              a.db.collection('repairs').doc(r.id).update({ quote: firebase.firestore.FieldValue.delete(), quoteCancel: firebase.firestore.FieldValue.arrayUnion({ no: q.no || '', total: q.total || 0, why: why, at: Date.now(), by: a.S.email, byName: a.myName() }) })
                .then(function () { a.log('atelier', a.myName() + ' a annulé le devis ' + (q.no || '') + ' de ' + (r.no || '') + ' : ' + why); c2(); close(); a.toast('Devis annulé'); }, function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
          });
        });
        /* Le devis part du numéro WhatsApp de l'entreprise : le client le reçoit tout seul, sans téléchargement. */
        var sb = el.querySelector('#qSend'); if (sb) sb.onclick = function () { var b = this; b.disabled = true; b.textContent = 'Préparation du devis…';
          quoteDoc(r).then(function (pdf) { return a.notifyClient({ phone: r.phone, name: r.clientName || '', title: (q.avenantOf ? 'Avenant ' : 'Devis ') + q.no, plate: r.plate || '' }, pdf); })
            .then(function () { b.textContent = 'Envoyé ✓'; return a.db.collection('repairs').doc(r.id).update({ 'quote.sentAt': Date.now(), 'quote.sentBy': a.myName(), 'quote.stale': false }).catch(function () {}); }, function () { b.disabled = false; b.textContent = 'Envoyer au client sur WhatsApp (numéro de l\'entreprise)'; }); };
      });
  }
  function avenantOk(r) {
    var a = A(), q = r.quote; if (!q || !quoteOk(r)) return;
    a.sheet('<h2>Accord sur l\'avenant ' + a.esc(q.no) + '</h2><div class="note">Nouveau montant : <b>' + a.fmt(q.total) + ' F</b> (accepté avant : ' + a.fmt(accepted(r)) + ' F).</div><label class="field"><span>Comment il a donné son accord</span><select class="input" id="fH"><option>Signé sur place</option><option>« OK » sur WhatsApp</option><option>Par téléphone</option></select></label><button class="btn full" id="fGo">Oui, le client est d\'accord</button>', function (el, close) {
      el.querySelector('#fGo').onclick = function () { this.disabled = true; var how = el.querySelector('#fH').value;
        a.db.collection('repairs').doc(r.id).update({ 'quote.accord': { at: Date.now(), by: a.S.email, byName: a.myName(), how: how }, 'steps.devis.amount': q.total, 'steps.devis.avenant': q.no })
          .then(function () { a.log('atelier', a.myName() + ' : ' + r.no + ' · le client accepte l\'avenant ' + q.no + ' (' + a.fmt(q.total) + ' F, ' + how + ')'); a.toast('Avenant accepté'); close(); })
          .catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
    });
  }
  function invoiceSheet(r, o) {
    o = o || {}; var a = A(), J = o.J || null, JP = J ? Promise.resolve(J) : o.JP || joinLoad(r), R = joined(r, J), s = sums(R), t = s.total, CO = companies()[r.company || 'SA'] || companies().SA; /* r : la réparation ; R : avec ce qui vient de la caisse, c'est ce qu'on facture */
    if (!(t > 0) && !J) return JP.then(function (j) { invoiceSheet(r, Object.assign({}, o, { J: j })); });
    if (!(t > 0)) return a.toast('Ajoutez des pièces ou de la main d\'œuvre avant de facturer');
    if (overQuote(r)) return a.toast('Le client a accepté ' + a.fmt(accepted(r)) + ' F : faites accepter l\'avenant avant de facturer ' + a.fmt(t) + ' F');
    a.sheet('<h2>Facturer ' + a.esc(r.no) + '</h2>' + '<div class="field"><span>Société *</span><div class="seg co-seg" id="iCo">' + ['SA', 'SUNUS'].map(function (k) { return '<button type="button" data-co="' + k + '" class="' + ((r.company || 'SA') === k ? 'on' : '') + '">' + (k === 'SA' ? 'Saloum Automobile<br><small>sans TVA</small>' : 'Saloum Univers Services Groupe<br><small>TVA 18 %</small>') + '</button>'; }).join('') + '</div></div>' +
      '<div class="small muted">Facture au nom de <b>' + a.esc(CO.sigle + ' · ' + CO.name) + '</b></div>' +
      '<div id="iJ"></div><div class="card list" id="iLs"></div>' +
      '<div id="iAv"></div><div id="iPay">' + payFields(t) + '</div><div class="small muted" id="iSt"></div><button class="btn full" id="iGo">Facturer et clôturer</button>',
      function (el, close) {
        el._rk = function () { return r.clientKey || ''; }; payBind(el, t, a);
        /* « Il paiera après » : rien payé maintenant, tout reste à payer à la date promise. */
        if (o && o.later) { var ip = el.querySelector('#iP'); ip.value = 0; ip.oninput(); ip.insertAdjacentHTML('beforebegin', '<div class="note small"><div>Le client part avec le véhicule et paiera ' + (o.due ? 'avant le <b>' + fr(o.due) + '</b>' : 'plus tard') + '. Laissez 0 ou mettez l\'avance qu\'il donne.</div></div>'); }
        /* Les montants suivent ce qui est coché (v1029) : la somme proposée et les moyens aussi. */
        var rows = function () {
          el.querySelector('#iLs').innerHTML = '<div class="item"><span class="grow">Pièces HT</span><span>' + a.fmt(s.parts) + ' F</span></div><div class="item"><span class="grow">Main d\'œuvre HT</span><span>' + a.fmt(s.mo) + ' F</span><button type="button" class="btn sm ghost" id="iMo" style="margin-left:8px">Modifier</button></div>' + (s.disc || money() ? '<div class="item"><span class="grow">Remise</span><span>' + (s.disc ? '− ' + a.fmt(s.disc) + ' F' : '<span class="muted">aucune</span>') + '</span>' + (money() ? '<button type="button" class="btn sm ghost" id="iRm" style="margin-left:8px">' + (s.disc ? 'Changer' : 'Faire une remise') + '</button>' : '') + '</div>' : '') + '<div class="item"><span class="grow">TVA</span><span>' + (s.rate ? s.rate + ' % · ' + a.fmt(s.tva) + ' F' : 'Sans TVA') + '</span></div><div class="item"><b class="grow">Total TTC</b><b style="font-size:20px">' + a.fmt(t) + ' F</b></div>';
          el.querySelector('#iSt').textContent = 'Les pièces sortent du stock de « ' + (r.site || '') + ' » maintenant' + (joinOn(J).some(function (x) { return !x.k; }) ? ', sauf celles prises au comptoir : elles sont déjà sorties' : '') + '.';
          /* Règle du Retour (v956) : « Modifier » la main d'œuvre et « Faire une remise » s'ouvrent par-dessus ; le Retour ramène à cette fenêtre comme on l'a laissée ; enregistrés, elle se refait avec les nouveaux montants. */
          el.querySelector('#iMo').onclick = function () { moEdit(r, function (r2) { close(); invoiceSheet(r2, Object.assign({}, o, { J: J })); }); };
          var rmB = el.querySelector('#iRm'); if (rmB) rmB.onclick = function () { discEdit(r, function (r2) { close(); invoiceSheet(r2, Object.assign({}, o, { J: J })); }); };
        };
        var again = function () { var full = avFull(); R = joined(r, J); s = sums(R); t = s.total; avSync(full); rows(); };
        /* Son acompte ou son avance (v1030) : déduit sur cette facture ; l'acompte d'une pièce commandée pour lui et posée sur cette réparation est déjà coché.
           Comme à la caisse : la facture passe à crédit, puis le relais y met l'avance (/wa/avoir). */
        var AV = null, avN = function () { var c = el.querySelector('#iAvOn'); return AV && c && c.checked ? Math.max(0, Math.min(AV.dispo, t, Math.round(+el.querySelector('#iAvM').value || 0))) : 0; };
        var avFull = function () { var ip = el.querySelector('#iP'); return +ip.max > 0 ? Math.round(+ip.value || 0) >= +ip.max : !(o && o.later); };
        var avSync = function (full) { var ip = el.querySelector('#iP'), n = avN(), D = Math.max(0, t - n), x = el.querySelector('#iAvT'); ip.max = D; if (full || +ip.value > D) ip.value = D; el.querySelector('#iPay').hidden = D <= 0; if (D > 0) ip.oninput(); if (x) x.textContent = n ? a.fmt(n) + ' F déduits · ' + (D ? 'il reste ' + a.fmt(D) + ' F à payer' : 'tout est payé') : ''; };
        if (r.clientKey && navigator.onLine && window.SU_CLIENTS && window.SU_CLIENTS.waCall) window.SU_CLIENTS.waCall('/wa/avoir', { action: 'info', key: r.clientKey }).then(function (j) {
          var dv = Math.round(+(j && j.dispo) || 0), dc = Math.round(+(j && j.avc) || 0), bx = el.querySelector('#iAv'); if (!(dv + dc > 0) || !bx) return; AV = { dispo: dv + dc, avc: dc, nm: dc && dv ? 'son avance et son avoir' : dc ? 'son avance' : 'son avoir' };
          var pre = window.SU_CCLI ? window.SU_CCLI.depRep(r.id) : 0; bx.innerHTML = '<div class="card" style="padding:10px 14px;border:1.5px solid var(--vert)"><label class="choice"><input type="checkbox" id="iAvOn"' + (pre > 0 ? ' checked' : '') + '><b>' + (pre > 0 ? 'Déduire son acompte' : 'Utiliser ' + AV.nm) + ' : ' + a.fmt(AV.dispo) + ' F disponible</b></label><label class="field" id="iAvF"' + (pre > 0 ? '' : ' hidden') + '><span>Somme à prendre dessus (F)</span><input class="input" id="iAvM" type="number" inputmode="numeric" value="' + Math.min(pre > 0 ? pre : AV.dispo, AV.dispo, t) + '"></label><div class="small" id="iAvT" style="color:var(--vert);font-weight:700"></div></div>';
          el.querySelector('#iAvOn').onchange = function () { var f = avFull(); el.querySelector('#iAvF').hidden = !this.checked; avSync(f); }; el.querySelector('#iAvM').oninput = function () { avSync(avFull()); }; if (pre > 0) avSync(avFull());
        }, function () {});
        /* Une pièce gardée pour un autre client : on prévient une fois avant de facturer. */
        var KP = [], keepLook = function () { var C = window.SU_CCLI, ex = { rep: r.id, key: r.clientKey }; if (!C) return; var l = partsOf(R).filter(function (x) { return x.pid && !pris(R, x) && C.keptOf(x.pid, ex).length; }), Q = {}; Promise.all(l.map(function (x) { return a.db.collection('products').doc(x.pid).get().then(function (d) { Q[x.pid] = d.exists ? window.SU_STOCK.qtyAt(d.data(), 'Tous les lieux') : null; }); })).then(function () { KP = C.clash(l, ex, function (id) { return Q[id] === undefined ? null : Q[id]; }); }, function () {}); };
        rows(); if (J) joinCard(el.querySelector('#iJ'), r, J, again);
        var goB = el.querySelector('#iGo'); goB.disabled = true; goB.textContent = 'Vérification du stock…';
        /* Sans réseau, ce qui attend à la caisse ne bloque pas la facture (4 secondes au plus). */
        Promise.race([JP, new Promise(function (ok) { setTimeout(function () { ok({ l: [], err: 1 }); }, 4000); })]).then(function (j) { if (!J) { J = j; joinCard(el.querySelector('#iJ'), r, J, again); if (joinOn(J).length) again(); } return shortOf(R); }).then(function (sh) {
          keepLook(); if (sh.length) { goB.insertAdjacentHTML('beforebegin', shortNote(sh, siteOf(r))); goB.textContent = 'Stock insuffisant'; return; }
          goB.disabled = false; goB.textContent = 'Facturer et clôturer';
        }).catch(function () { goB.disabled = false; goB.textContent = 'Facturer et clôturer'; });
        el.querySelector('#iCo').onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b || b.dataset.co === (r.company || 'SA')) return; var co = b.dataset.co; a.db.collection('repairs').doc(r.id).update({ company: co }).then(function () { close(); invoiceSheet(Object.assign({}, r, { company: co }), Object.assign({}, o, { J: J })); }); };
        el.querySelector('#iGo').onclick = function () {
          if (window.SU_CCLI && window.SU_CCLI.gate(this, KP)) return;
          var av = avN(), p = av >= t ? { m: 'especes', paid: 0, left: 0, cheque: null, split: null } : payRead(el, t - av, a); if (!p) return; p.left += av; /* l'acompte est mis sur la facture juste après */ var btn = this;
          if (p.left > 0 && !(r.clientKey && r.clientKey.length >= 11)) return a.toast('Pour laisser un reste à payer, il faut le téléphone du client');
          btn.disabled = true; btn.textContent = 'Sortie du stock…';
          var rec = el._rb ? el._rb.get() : {}, P = partsOf(R), L = laborOf(R), JN = joinOn(J), out = [], S = window.SU_STOCK, site = r.site || (S.SITES[0] || 'Principal');
          /* Sortie du stock, pièce par pièce ; si une pièce manque, on remet ce qui est déjà sorti. */
          var moveAll = P.reduce(function (pr, x) { return pr.then(function () { if (!x.pid || pris(R, x)) return; /* prise à la caisse : déjà sortie */ return S.applyMove(x.pid, site, 'sortie', x.qty, 'Atelier ' + r.no + ' · ' + r.plate, r.no).then(function () { out.push(x); }); }); }, JN.length ? joinCheck(JN) : Promise.resolve());
          /* Services et Parking : reliés à cette facture (son numéro interne est choisi ici) juste AVANT qu'elle soit écrite : si le réseau coupe au milieu, ils restent simplement à payer, jamais comptés deux fois. */
          var sref = a.db.collection('sales').doc(), JK = JN.filter(function (x) { return x.k; });
          moveAll.then(function () { return !JK.length ? null : window.SU_CLIENTS.waCall('/wa/service', { action: 'atelierLier', key: r.clientKey || keyOf(r.phone), plate: r.plate, rep: r.id, repNo: r.no || '', sale: sref.id, name: a.myName(), items: JK.map(function (x) { return { k: x.k, id: x.id, no: x.no, ht: x.ht }; }) }).catch(function (e) { var z = new Error('JOINK'); z.txt = (e && e.error) || 'pas de réseau'; throw z; }); }).then(function () { return window.SU_NEXTNO(CO.prefix, 'fac-' + CO.sigle + '-' + new Date().getFullYear()); }).then(function (no) {
            var mk = function (o, x) { if (x.sv) o.sv = x.sv; if (x.pk) o.pk = x.pk; return o; }; /* sa part de la facture se relit sur ces marques (v1039) */
            var items = P.map(function (x) { var pk = x.kind === 'parking'; return mk({ pid: x.pid || '', name: x.name, ref: x.ref || '', unit: x.unit || (pk ? 'jour' : 'piece'), qty: x.qty, price: x.price, cat: pk ? '' : x.from && x.cat || 'bmw', kind: pk ? 'parking' : 'piece', serial: x.serial || '', warranty: x.warranty || '' }, x); })
              .concat(L.map(function (x) { return mk({ pid: '', name: x.name, ref: '', unit: 'service', qty: x.qty, price: x.price, kind: 'mo', cat: x.cat || '', serial: x.serial || '', warranty: x.warranty || '', mech: x.mech || [] }, x); }));
            var pay = p.left > 0 || p.m === 'plus' || p.m === 'virement' ? 'credit' : p.m;
            var sale = { no: no, items: items, total: t, sub: { parts: s.parts - s.disc, mo: s.mo, ht: s.ht, tva: s.tva, rate: s.rate }, company: CO.sigle, acct: window.SU_ACCT ? window.SU_ACCT.co(CO.sigle, 'auto') : '', act: 'auto', pay: pay, received: p.paid, change: 0, site: site, by: a.S.email, byName: a.myName(), status: 'validee', day: today(), at: a.TS(), source: 'atelier', repairId: r.id, repairNo: r.no, plate: r.plate || '', client: { name: r.clientName, phone: r.phone || '' } };
            if (s.disc) sale.discount = s.disc; /* la remise suit la facture (page des ventes, PDF, comptes) */
            if (p.cheque) sale.cheque = p.cheque;
            if (p.split && pay === 'credit') sale.split = p.split; /* plusieurs moyens, écrits sur la facture */
            if (pay === 'credit') { sale.due = t; sale.paid = 0; }
            if (r.clientKey && r.clientKey.length >= 11) sale.clientKey = r.clientKey;
            var b = a.db.batch(), PI = [];
            b.set(sref, sale);
            if (pay === 'credit' && p.paid > 0) (p.split || [{ m: p.m, a: p.paid }]).forEach(function (l) { var pr = a.db.collection('payments').doc(); PI.push({ id: pr.id, m: l.m }); b.set(pr, clean({ saleId: sref.id, saleNo: no, clientKey: r.clientKey, clientName: r.clientName, amount: l.a, mode: l.m, detail: l.d, cheque: p.cheque, act: 'auto', by: a.S.email, byName: a.myName(), at: a.TS() })); });
            b.update(a.db.collection('repairs').doc(r.id), Object.assign({ status: 'facturee', flow: 1, saleId: sref.id, saleNo: no, paidWith: pay, payMode: p.m, paidNow: p.paid, total: t, stockOut: true, closedAt: Date.now(), history: firebase.firestore.FieldValue.arrayUnion({ st: 'facturee', at: Date.now(), by: a.S.email }) }, skipSteps(r, SKIPPABLE), JN.length ? { parts: R.parts, labor: R.labor, svl: R.svl || [], diag: [], discount: R.discount, joinDisc: R.joinDisc, joins: JN.map(function (x) { return clean({ id: x.id, no: x.no, day: x.day, total: Math.round(+x.s.total || 0), k: x.k }); }) } : {}));
            JN.forEach(function (x) { var old = x.k ? x.own && x.own.id : x.id; if (old) b.update(a.db.collection('sales').doc(old), { status: 'annulee', cancelReason: REUNIE + no + ' (réparation ' + (r.no || '') + ')', cancelBy: a.S.email, cancelAt: Date.now() }); });
            return b.commit().then(function () {
              a.log(p.left > 0 ? 'vente' : 'argent', a.myName() + ' a facturé ' + r.no + ' (' + r.plate + ') : ' + no + ' · ' + a.fmt(t) + ' F, payé ' + a.fmt(p.paid) + ' F (' + (p.split ? p.split.map(function (l) { return MODES[l.m] + ' ' + a.fmt(l.a) + ' F'; }).join(' + ') : MODES[p.m]) + ')' + (p.left > 0 ? ', reste ' + a.fmt(p.left) + ' F' : ''));
              JK.forEach(function (x) { a.log('vente', a.myName() + ' : ' + (x.k === 'sv' ? 'le service ' : 'le parking ') + x.no + ' (' + a.fmt(x.ht) + ' F) est sur la facture de sortie ' + no); });
              JN.filter(function (x) { return !x.k; }).forEach(function (x) { a.log('vente', a.myName() + ' : la vente ' + x.no + ' (' + a.fmt(x.s.total) + ' F) est réunie dans la facture ' + no); a.db.collection('quotes').where('saleId', '==', x.id).get().then(function (q) { q.forEach(function (d) { a.db.collection('quotes').doc(d.id).update({ saleId: sref.id, saleNo: no, updatedAt: Date.now(), updatedBy: a.S.email }).catch(function () {}); }); }).catch(function () {}); }); /* le devis d'une vente réunie suit la nouvelle facture */
              if (window.SU_CCLI) window.SU_CCLI.sold(Object.assign({ id: sref.id }, sale));
              syncJobs([Object.assign({}, r, { status: 'facturee' })]); if (window.SU_PREUVE) window.SU_PREUVE.send({ sale: sref.id, pays: PI, rec: rec }); if (window.SU_TROC) window.SU_TROC.after(PI.filter(function (x) { return x.m === 'echange'; }).map(function (x) { return x.id; }));
              var fin = Object.assign({}, R, { saleId: sref.id, saleNo: no, total: t, paidNow: p.paid, payMode: p.m, paidWith: pay, status: 'facturee' }); if (!av) return fin;
              return window.SU_CLIENTS.waCall('/wa/avoir', { action: 'use', key: r.clientKey, sale: sref.id, amount: av, avc: AV.avc > 0, name: a.myName() }).then(function (j) { a.toast(j && j.msg || 'Acompte déduit'); fin.paidNow = p.paid + av; return a.db.collection('repairs').doc(r.id).update({ paidNow: fin.paidNow }).catch(function () {}).then(function () { return fin; }); },
                function (e) { a.toast('Acompte PAS déduit (' + ((e && e.error) || 'réseau') + ') : la facture reste à crédit de ' + a.fmt(av) + ' F. Ouvrez la facture et touchez « Utiliser ' + AV.nm + ' ».'); return fin; });
            });
          }).then(function (r2) { close(); a.toast('Facturé'); setTimeout(function () { showInvoice(r2); }, 250); })
            .catch(function (e) {
              Promise.all(out.map(function (x) { return S.applyMove(x.pid, site, 'retour', x.qty, 'Facture annulée · ' + r.no, r.no).catch(function () {}); }));
              btn.disabled = false; btn.textContent = 'Facturer et clôturer';
              a.toast(e && e.message === 'JOINK' ? 'Rien n\'est facturé : ' + e.txt + '. Fermez et rouvrez cette fenêtre, ou décochez cette ligne' : e && e.message === 'JOIN' ? 'La vente ' + e.no + ' vient de changer (payée, modifiée ou annulée) : fermez et rouvrez cette fenêtre' : JN.length && /permission/i.test(String(e && (e.code || e.message))) ? 'Votre compte ne peut pas réunir les ventes du comptoir : décochez-les, ou demandez à Mandiaye' : e && e.message === 'NEG' ? 'Stock insuffisant pour une pièce : corrigez le stock ou la quantité' : 'Refusé (' + (e.code || e.message || 'erreur') + ')');
            });
        };
      });
  }
  /* Facture du client en PDF : envoi WhatsApp, téléchargement. */
  /* Modifier la facture depuis la réparation (gérant ou personne autorisée) : la même fenêtre que dans « Toutes les ventes »
     (le stock, les dettes et les comptes suivent tout seuls). Ensuite la réparation reprend les lignes, le total, la société
     et le client de la facture : les deux pages disent la même chose. */
  /* Modifier la main d'œuvre juste avant de facturer (demande du propriétaire, 06/12/2026) : le travail, la quantité et le prix de chaque ligne,
     en ajouter, en retirer. Le total, la TVA et la facture suivent. Après l'accord du client, un prix qui monte demande l'avenant (comme partout). */
  /* La remise d'une réparation (gérant ou argent) : en francs ou en %, avant la TVA ; le devis pas encore accepté suit tout seul. */
  function discEdit(r, done) {
    var a = A(), s0 = sums(Object.assign({}, r, { discount: 0 })), base = s0.parts + s0.mo;
    a.sheet('<h2>Remise · ' + a.esc(r.no || '') + '</h2><div class="small muted">Pièces et main d\'œuvre : <b>' + a.fmt(base) + ' F</b> (hors taxe).</div>' +
      '<label class="field"><span>Remise (F)</span><input class="input" id="dsA" type="number" inputmode="numeric" min="0" value="' + (Math.round(+r.discount || 0) || '') + '" placeholder="0"></label>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap">' + [5, 10, 15, 20].map(function (p) { return '<button type="button" class="btn sm ghost" data-pc="' + p + '">' + p + ' %</button>'; }).join('') + '</div>' +
      '<div class="card list" id="dsT" style="margin-top:8px"></div><button class="btn full" id="dsOk" style="margin-top:8px">Enregistrer la remise</button>', function (el, close) {
      var A$ = el.querySelector('#dsA'), val = function () { return Math.max(0, Math.round(+A$.value || 0)); };
      var show = function () { var s = sums(Object.assign({}, r, { discount: val() })); el.querySelector('#dsT').innerHTML = '<div class="item"><span class="grow muted">Remise</span><span>− ' + a.fmt(s.disc) + ' F</span></div>' + (s.rate ? '<div class="item"><span class="grow muted">TVA ' + s.rate + ' %</span><span>' + a.fmt(s.tva) + ' F</span></div>' : '') + '<div class="item"><b class="grow">Total de la facture</b><b>' + a.fmt(s.total) + ' F</b></div>'; };
      A$.oninput = show; show();
      el.querySelectorAll('[data-pc]').forEach(function (b) { b.onclick = function () { A$.value = Math.round(base * (+b.dataset.pc) / 100); show(); }; });
      el.querySelector('#dsOk').onclick = function () {
        var v = val(), btn = this; if (v > base) return a.toast('La remise est plus grande que le total'); btn.disabled = true;
        a.db.collection('repairs').doc(r.id).update({ discount: v, discountBy: a.myName(), discountAt: Date.now() }).then(function () {
          a.log('atelier', a.myName() + ' : ' + r.no + ' · remise ' + a.fmt(Math.round(+r.discount || 0)) + ' F → ' + a.fmt(v) + ' F'); close(); var r2 = Object.assign({}, r, { discount: v }); autoQuote(r2); if (done) done(r2);
        }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    });
  }
  function moEdit(r, done) {
    var a = A(), esc = a.esc, L = laborOf(r).map(function (x) { return Object.assign({}, x); });
    a.sheet('<h2>Main d\'œuvre · ' + esc(r.no || '') + '</h2><div class="card list" id="mL"></div><div class="item"><button type="button" class="btn sm ghost" id="mAdd">Ajouter de la main d\'œuvre</button></div><div class="card list" id="mT" style="margin-top:8px"></div><button class="btn full" id="mOk">Enregistrer</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, num = function (v) { var n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; };
      var r2 = function () { return Object.assign({}, r, { labor: L }); };
      var drawT = function () { var s = sums(r2()); $('mT').innerHTML = '<div class="item"><span class="grow muted">Main d\'œuvre HT</span><span>' + a.fmt(s.mo) + ' F</span></div>' + (s.rate ? '<div class="item"><span class="grow muted">TVA ' + s.rate + ' %</span><span>' + a.fmt(s.tva) + ' F</span></div>' : '') + '<div class="item"><b class="grow">Total de la facture</b><b>' + a.fmt(s.total) + ' F</b></div>'; };
      var draw = function () {
        $('mL').innerHTML = L.length ? L.map(function (x, k) { return '<div class="item" style="flex-wrap:wrap;gap:6px"><input class="input grow" data-n="' + k + '" maxlength="120" value="' + esc(x.name || '') + '" placeholder="Quel travail ?" style="min-width:150px"><input class="input" data-q="' + k + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(String(x.qty)) + '" style="width:70px" aria-label="Quantité"><span class="muted">×</span><input class="input" data-p="' + k + '" type="number" inputmode="numeric" min="0" value="' + Math.round(+x.price || 0) + '" style="width:110px" aria-label="Prix"><button type="button" class="x-btn" data-x="' + k + '" aria-label="Retirer">✕</button></div>'; }).join('') : '<div class="empty small">Aucune main d\'œuvre.</div>';
        $('mL').querySelectorAll('[data-n]').forEach(function (i) { i.oninput = function () { L[+i.dataset.n].name = i.value.slice(0, 120); }; });
        $('mL').querySelectorAll('[data-q]').forEach(function (i) { i.oninput = function () { L[+i.dataset.q].qty = num(i.value); drawT(); }; });
        $('mL').querySelectorAll('[data-p]').forEach(function (i) { i.oninput = function () { L[+i.dataset.p].price = Math.round(num(i.value)); drawT(); }; });
        $('mL').querySelectorAll('[data-x]').forEach(function (i) { i.onclick = function () { L.splice(+i.dataset.x, 1); draw(); }; });
        drawT();
      };
      draw();
      $('mAdd').onclick = function () { L.push({ k: uid(), name: '', qty: 1, price: 0, mech: [] }); draw(); var n = $('mL').querySelectorAll('[data-n]'); if (n.length) n[n.length - 1].focus(); };
      $('mOk').onclick = function () {
        if (L.some(function (x) { return !String(x.name || '').trim(); })) return a.toast('Écrivez le travail de chaque ligne');
        if (L.some(function (x) { return !(x.qty > 0) || !(x.price > 0); })) return a.toast('Chaque ligne doit avoir une quantité et un prix');
        if (overQuote(r2())) return a.toast('Le client a accepté ' + a.fmt(accepted(r)) + ' F : un prix plus haut demande l\'avenant (page de la réparation)');
        var list = L.map(function (x) { return clean(Object.assign({}, x, { name: x.name.trim(), qty: Math.round(x.qty * 1000) / 1000, price: Math.round(x.price) })); }), btn = this; btn.disabled = true;
        a.db.collection('repairs').doc(r.id).update({ labor: list, diag: [] }).then(function () { a.log('atelier', a.myName() + ' a modifié la main d\'œuvre de ' + (r.no || '') + ' : ' + a.fmt(sums(r2()).mo) + ' F'); close(); if (done) done(Object.assign({}, r, { labor: list, diag: [] })); })
          .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    });
  }
  function invEdit(r) {
    var a = A(), FE = window.SU_FACTEDIT; if (!FE || !FE.can() || !r.saleId) return;
    var ref = a.db.collection('sales').doc(r.saleId);
    ref.get().then(function (d) {
      if (!d.exists) return a.toast('Facture introuvable');
      FE.editSale(Object.assign({ id: d.id }, d.data()), function () {
        ref.get().then(function (d2) {
          var s = d2.data() || {}, oldP = partsOf(r), oldL = laborOf(r), P = [], L = [], V = [], x;
          var keep = function (list, x) { return list.filter(function (y) { return (x.pid && y.pid === x.pid) || (!x.pid && y.name === x.name); })[0] || {}; };
          (s.items || []).forEach(function (i) {
            if (i.sv || i.pk) { x = clean({ k: uid(), name: i.name, ref: i.ref || '', cat: i.cat || '', unit: i.unit || '', kind: i.kind === 'parking' ? 'parking' : '', qty: i.qty, price: i.price, warranty: i.warranty || '', sv: i.sv, pk: i.pk }); keep(r.svl || [], i).from && (x.from = keep(r.svl || [], i).from); x.mo = isMoI(i); x.mech = []; V.push(x); return; } /* service ou parking (v1039) */
            var mo = i.kind === 'mo' || i.unit === 'service' || !i.pid, o = keep(mo ? oldL : oldP, i);
            if (mo) { x = clean({ k: o.k || uid(), name: i.name, cat: i.cat || o.cat || '', qty: i.qty, price: i.price, serial: i.serial || '', warranty: i.warranty || '' }); x.mech = i.mech || o.mech || []; L.push(x); }
            else { x = clean({ k: o.k || uid(), pid: i.pid, name: i.name, ref: i.ref || '', qty: i.qty, price: i.price, serial: i.serial || '', warranty: i.warranty || '' }); x.mech = o.mech || []; P.push(x); }
          });
          var up = { parts: P, labor: L, svl: V, diag: [], total: +s.total || 0, company: s.company === 'SUNUS' ? 'SUNUS' : 'SA' };
          if (s.client && s.client.name) up.clientName = s.client.name; if (s.client && s.client.phone) up.phone = s.client.phone;
          /* La facture payée a reçu des lignes en plus et il reste à payer : la réparation le montre aussi (plus « tout payé »). */
          if (s.pay === 'credit' && r.paidWith && r.paidWith !== 'credit') return a.db.collection('payments').where('saleId', '==', r.saleId).get().then(function (q) { var t = 0; q.forEach(function (x) { t += x.data().amount || 0; }); up.paidWith = 'credit'; up.paidNow = t; up.payMode = r.payMode || r.paidWith; return a.db.collection('repairs').doc(r.id).update(up); });
          return a.db.collection('repairs').doc(r.id).update(up);
        }).catch(function () {});
      });
    }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
  }
  function invDoc(r, withPhotos, paid, left) {
    var D = window.SU_DOCS, a = A(), s = sums(r), CO = companies()[r.company || 'SA'] || companies().SA;
    var sub = function (x) { return [x.ref ? 'Réf. ' + x.ref : '', x.serial ? 'N° de série : ' + x.serial : '', x.warranty ? 'Garantie : ' + x.warranty : '', (x.mech || []).length ? 'Intervenant : ' + x.mech.join(', ') : '', x.from && !svX(x) ? 'Pris le ' + frC(x.fromDay || '') : ''].filter(Boolean).join(' · '); };
    var pkg = partsOf(r).filter(function (x) { return x.kind === 'parking'; });
    return D.openFor(r.clientKey || keyOf(r.phone), r.saleId).then(function (prev) {
      return (withPhotos ? photoData(r) : Promise.resolve([])).then(function (pics) {
        return D.invoice({ no: r.saleNo || r.no, date: new Date(r.closedAt || Date.now()), company: CO, tva: s.rate ? { rate: s.rate, amount: s.tva, ht: s.ht } : null,
          client: { name: r.clientName || 'Client', phone: r.phone || '', address: r.address || '', email: r.email || '' }, info: ['Réparation ' + r.no + (!withPhotos && (r.photos || []).length ? ' · photos ' + (dgHas(r) ? 'de la réparation' : 'des pièces') + ' sur demande' : '')],
          vehicle: { plate: r.plate || '', brand: r.brand || '', model: [r.model, r.year ? '(' + r.year + ')' : ''].filter(Boolean).join(' '), km: r.km || 0, vin: r.vin || '', fuel: r.fuel || '' }, photos: pics, repairNo: r.no,
          sections: [{ title: 'Pièces et fournitures', rows: partsOf(r).filter(function (x) { return x.kind !== 'parking'; }).map(function (x) { return [x.name, a.qty(x.qty) + ' × ' + a.fmt(x.price), Math.round(x.qty * x.price), sub(x)]; }) },
            { title: "Main d'œuvre", rows: laborOf(r).map(function (x) { return [x.name, a.qty(x.qty) + ' × ' + a.fmt(x.price), Math.round(x.qty * x.price), sub(x)]; }) }].concat(pkg.length ? [{ title: 'Parking', rows: pkg.map(function (x) { return [x.name, a.qty(x.qty) + ' jour' + (x.qty > 1 ? 's' : '') + ' × ' + a.fmt(x.price), Math.round(x.qty * x.price), '']; }) }] : []),
          advice: r.advice || '', disc: s.disc, total: s.total, paid: paid, mode: MODES[r.payMode] || '', left: left, previous: prev });
      });
    });
  }
  function showInvoice(r) {
    var a = A(), esc = a.esc, D = window.SU_DOCS;
    var go = function (later) {
      var s = sums(r), t = r.total || s.total, paid = Math.min(t, (r.paidWith === 'credit' ? (r.paidNow || 0) : t) + later), left = Math.max(0, t - paid), wa = keyOf(r.phone), CO = companies()[r.company || 'SA'] || companies().SA;
      var fname = 'Facture-' + (r.saleNo || r.no) + '.pdf';
      a.sheet('<h2>Facture ' + esc(r.saleNo || '') + '</h2><div class="card list"><div class="item"><span class="grow muted">Émise par</span><b>' + esc(CO.sigle + ' · ' + CO.name) + '</b></div><div class="item"><span class="grow">Total TTC</span><b>' + a.fmt(t) + ' F</b></div><div class="item"><span class="grow">Payé</span><span>' + a.fmt(paid) + ' F</span></div><div class="item"><b class="grow">Reste à payer</b><b style="color:' + (left ? 'var(--orange)' : 'var(--vert)') + '">' + (left ? a.fmt(left) + ' F' : 'Soldée') + '</b></div></div>' +
        (left > 0 && wa ? '<button class="btn full ghost" data-paylink data-co="' + esc(r.company || 'SA') + '" data-amount="' + left + '" data-ref="' + esc(r.saleNo || r.no) + '" data-sale="' + esc(r.saleId || '') + '" data-name="' + esc(r.clientName || '') + '" data-phone="' + esc(r.phone || '') + '">Envoyer le lien de paiement (' + a.fmt(left) + ' F)</button>' : '') +
        ((r.photos || []).length ? '<label class="row small" style="gap:8px;margin:4px 0 8px;cursor:pointer"><input type="checkbox" id="ivPh"> Mettre les ' + r.photos.length + ' photo(s) ' + (dgHas(r) ? 'de la réparation' : 'des pièces') + ' dans le PDF</label>' : '') +
        '<button class="btn full wa" id="ivW">Envoyer la facture en PDF par WhatsApp</button><button class="btn ghost full" id="ivD">Télécharger le PDF</button>',
        function (el) {
          var withPh = function () { var c = el.querySelector('#ivPh'); return !!(c && c.checked); };
          el.querySelector('#ivW').onclick = function () { var b = this; D.busy(b, function () { return invDoc(r, withPh(), paid, left); }).then(function (blob) { if (!blob) return; D.share(blob, fname, 'Bonjour ' + (r.clientName || '') + ', voici votre facture ' + (r.saleNo || '') + ' (' + a.fmt(t) + ' F' + (left ? ', reste à payer ' + a.fmt(left) + ' F' : '') + ').\n' + CO.name, r.phone); }); };
          el.querySelector('#ivD').onclick = function () { var b = this; D.busy(b, function () { return invDoc(r, withPh(), paid, left); }).then(function (blob) { if (blob) D.saveBlob(blob, fname); }); };
        });
    };
    if (r.paidWith !== 'credit' || !r.saleId) return go(0);
    a.db.collection('payments').where('saleId', '==', r.saleId).get().then(function (q) { var t = 0; q.forEach(function (d) { t += d.data().amount || 0; }); go(Math.max(0, t - (r.paidNow || 0))); }).catch(function () { go(0); });
  }
  function cancelRepair(r) {
    var a = A();
    a.sheet('<h2>Annuler ' + a.esc(r.no) + '</h2><label class="field"><span>Motif</span><input class="input" id="cW" maxlength="120"></label><button class="btn danger full" id="cGo">Annuler la réparation</button>',
      function (el, close) {
        el.querySelector('#cGo').onclick = function () {
          var why = el.querySelector('#cW').value.trim(); if (why.length < 3) return a.toast('Écrivez le motif');
          this.disabled = true;
          a.db.collection('repairs').doc(r.id).update({ status: 'annulee', cancelReason: why, history: firebase.firestore.FieldValue.arrayUnion({ st: 'annulee', at: Date.now(), by: a.S.email }) })
            .then(function () { syncJobs([Object.assign({}, r, { status: 'annulee' })]); a.log('annulation', a.myName() + ' a annulé ' + r.no + ' (' + why + ')'); close(); });
        };
      });
  }
  var UP = 'https://saloum-envoi.mbow72816.workers.dev/o/', GETP = 'https://saloum-envoi.mbow72816.workers.dev/p/', PUB = 'https://medias.saloumuniversservices-groupe.com/';
  var KIND = { ancienne: 'Ancienne pièce', nouvelle: 'Nouvelle pièce', autre: 'Autre', remarque: 'Problème constaté', diagnostic: 'Résultat du diagnostic', reparation: 'Après réparation' };
  /* Photos du diagnostic (demande du propriétaire, 29/12/2026, v1034 : « joindre des photos dans Diagnostic pour montrer ce qu'il avait remarqué, ce que le diagnostic montre et ce qu'il a réparé », puis « ce qui est plus logique, pratique et simple ») :
     trois sortes de plus dans la même liste `photos` de la réparation (et de la voiture de l'ouvrier, `jobs`) ; les photos des pièces (ancienne, nouvelle, autre) restent à part, comme avant. */
  var DGK = ['remarque', 'diagnostic', 'reparation'], DGT = { remarque: 'La fuite, l\'usure, la casse…', diagnostic: 'L\'écran de la valise, la mesure, le code…', reparation: 'Le travail fini, la pièce montée…' }, PHU = {};
  var IMGI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.7"/><path d="M4 18l5.5-5.5 3.5 3.5 3-3 4 4"/></svg>';
  function dgHas(r) { return (r.photos || []).some(function (p) { return DGK.indexOf(p.kind) >= 0; }); }
  function pcs(r) { return (r.photos || []).filter(function (p) { return DGK.indexOf(p.kind) < 0; }); }
  /* Une ligne par sorte : son nom, « Prendre » (appareil photo) et « Choisir » (galerie, ou fichiers de l'ordinateur), puis ses photos dessous. La photo part tout de suite, rien d'autre à toucher. */
  function dgBlock(r, k, can) {
    var esc = A().esc, n = 0, H = (r.photos || []).map(function (p, i) { if (p.kind !== k) return ''; n++; return '<button type="button" class="at-phi dg-i" data-dgv="' + i + '"><img src="' + esc(p.url) + '" alt="' + esc(KIND[k]) + '" loading="lazy">' + (p.note ? '<small>' + esc(p.note) + '</small>' : '') + '</button>'; }).join('');
    if (!n && !can) return '';
    var st = PHU[r.id + ':' + k] || '';
    return '<div class="dg"><div class="dg-h"><div class="grow"><b>' + KIND[k] + '</b><div class="small muted">' + (n ? n + ' photo' + (n > 1 ? 's' : '') : DGT[k]) + '</div></div>' +
      (can ? '<label class="dg-b dg-c">' + CAM + '<span>Prendre</span><input type="file" data-dga="' + k + '" data-cam="' + esc(KIND[k]) + '" accept="image/*" capture="environment" multiple hidden></label><label class="dg-b">' + IMGI + '<span>Choisir</span><input type="file" data-dga="' + k + '" accept="image/*" multiple hidden></label>' : '') + '</div>' +
      (H ? '<div class="dg-g">' + H + '</div>' : '') + '<div class="small muted dg-s" data-dgs="' + esc(r.id + ':' + k) + '">' + esc(st) + '</div></div>';
  }
  /* win : la fenêtre où sont les cadres ; une photo ouverte par-dessus (mot changé, photo retirée) puis fermée : les cadres se refont. */
  function dgMount(box, r, kinds, can, win) {
    if (!box) return; var a = A(), ro = a.S.ro && !a.S.atRw; /* compte en lecture : il voit les touches, et il lit pourquoi avant d'ouvrir l'appareil photo */
    var paint = function () {
      box.innerHTML = kinds.map(function (k) { return dgBlock(r, k, can); }).join(''); box.hidden = !box.innerHTML;
      box.querySelectorAll('[data-dgv]').forEach(function (b) { b.onclick = function () { photoView(r, +b.dataset.dgv); }; });
      if (ro) box.querySelectorAll('.dg-b').forEach(function (b) { b.onclick = function (e) { e.preventDefault(); a.toast('Lecture seule : demandez à Mandiaye de le faire'); }; });
      box.querySelectorAll('[data-dga]').forEach(function (i) { i.onchange = function () {
        var files = [].slice.call(i.files || []).slice(0, 10), k = i.dataset.dga, id = r.id + ':' + k; i.value = ''; if (!files.length) return;
        if (PHU[id]) return a.toast('Attendez la fin de l\'envoi en cours');
        var say = function (t) { PHU[id] = t; [].forEach.call(document.querySelectorAll('[data-dgs="' + id + '"]'), function (x) { x.textContent = t; }); };
        say('Envoi de ' + files.length + ' photo' + (files.length > 1 ? 's' : '') + '…');
        phUp(r, files, k, '', function (n) { say(n < files.length ? n + ' / ' + files.length + ' envoyée(s)…' : ''); if (box.isConnected) paint(); })
          .then(function (n) { say(''); a.toast(n > 1 ? n + ' photos enregistrées' : 'Photo enregistrée'); }, function (e) { say(''); a.toast('Envoi impossible' + (e.done ? ', ' + e.done + ' enregistrée(s) sur ' + files.length : '') + ' : vérifiez le réseau, puis reprenez la photo.'); });
      }; });
    };
    paint(); if (win && a.onTop) a.onTop(win, paint);
  }
  /* Envoi des photos : réduites, gardées chez Cloudflare, puis notées sur la réparation et sur la voiture de l'ouvrier. */
  function phUp(r, files, kind, note, tick) {
    var a = A(), done = 0;
    return firebase.auth().currentUser.getIdToken().then(function (tok) {
      return files.reduce(function (pr, f, k) {
        return pr.then(function () { return shrink(f, 1600); }).then(function (blob) {
          var path = 'photos/rep-' + r.id + '/' + Date.now() + '-' + k + '.jpg';
          return fetch(UP + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'image/jpeg' }, body: blob }).then(function (res) {
            if (!res.ok) throw new Error('envoi ' + res.status);
            var ph = { url: PUB + path, path: path, kind: kind, note: note, at: Date.now(), by: a.S.email, byName: a.myName() }, U = firebase.firestore.FieldValue.arrayUnion(ph);
            var b = a.db.batch(); b.update(a.db.collection('repairs').doc(r.id), { photos: U }); b.set(a.db.collection('jobs').doc(r.id), { photos: U }, { merge: true });
            return b.commit().then(function () { done++; if (!(r.photos || []).some(function (x) { return x.path === path; })) r.photos = (r.photos || []).concat([ph]); if (tick) tick(done); });
          });
        });
      }, Promise.resolve());
    }).then(function () { a.log('atelier', a.myName() + ' a ajouté ' + done + ' photo(s) à ' + r.no + ' (' + r.plate + ')' + (DGK.indexOf(kind) >= 0 ? ' · ' + KIND[kind].toLowerCase() : '')); return done; }, function (e) { e = e || new Error('erreur'); e.done = done; throw e; });
  }
  /* Changer le mot ou la sorte d'une photo : la liste est relue juste avant d'écrire, les autres photos ne bougent pas. */
  function phSet(r, p, up) {
    var a = A(), R = a.db.collection('repairs').doc(r.id), same = function (x) { return x.path === p.path && x.at === p.at; };
    return a.db.runTransaction(function (t) { return t.get(R).then(function (d) {
      var l = ((d.data() || {}).photos || []); if (!l.some(same)) throw { code: 'photo déjà retirée' };
      l = l.map(function (x) { return same(x) ? Object.assign({}, x, up) : x; }); t.update(R, { photos: l }); t.set(a.db.collection('jobs').doc(r.id), { photos: l }, { merge: true }); return l;
    }); }).then(function (l) { r.photos = l; });
  }
  /* « Diagnostic en photos » : un seul PDF, à voir, imprimer ou envoyer au client. */
  function dgPdf(r) {
    var D = window.SU_DOCS, CO = companies()[r.company || 'SA'] || companies().SA;
    return photoData(r).then(function (l) {
      var by = function (k) { return l.filter(function (p) { return p.kind === k; }); };
      return D.diagnosis({ company: CO, no: r.no, date: new Date(), client: { name: r.clientName || '', phone: r.phone || '' }, vehicle: { plate: r.plate || '', brand: r.brand || '', model: [r.model, r.year ? '(' + r.year + ')' : ''].filter(Boolean).join(' '), vin: r.vin || '', km: r.km || 0, fuel: r.fuel || '' },
        sections: [['Motif, plainte du client', r.complaint || '', []], [KIND.remarque, '', by('remarque')], [KIND.diagnostic, r.diagnosis || '', by('diagnostic')], [KIND.reparation, r.works || '', by('reparation')], ['Recommandations pour la prochaine visite', r.advice || '', []]] });
    });
  }
  function photosCard(r, can) {
    var a = A(), esc = a.esc, all = r.photos || [], ph = pcs(r);
    return '<div class="card"><div class="card-h">Photos des pièces <span class="muted small">' + ph.length + '</span>' + (can ? '<button class="btn sm ghost" id="rPh">' + 'Ajouter une photo</button>' : '') + '</div>' +
      (ph.length ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;padding:10px 12px">' + ph.map(function (p) {
        return '<button type="button" data-ph="' + all.indexOf(p) + '" style="border:0;padding:0;background:none;text-align:left;cursor:pointer"><img src="' + esc(p.url) + '" alt="' + esc(KIND[p.kind] || '') + '" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:8px;display:block;background:#f3f3f3"><span class="small" style="color:var(--' + (p.kind === 'ancienne' ? 'orange' : 'vert') + ')">' + esc(KIND[p.kind] || '') + '</span>' + (p.note ? '<span class="small muted ellipsis" style="display:block">' + esc(p.note) + '</span>' : '') + '</button>';
      }).join('') + '</div>' + (money() ? '<div style="padding:0 12px 12px"><button class="btn ghost full" id="rPhS">Envoyer les photos au client</button></div>' : '') : '<div class="empty">Aucune photo. Photographiez l\'ancienne et la nouvelle pièce.</div>') + '</div>';
  }
  function shrink(file, max) {
    return new Promise(function (ok, ko) {
      var i = new Image(), u = URL.createObjectURL(file);
      i.onload = function () { var k = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob(function (b) { if (b) ok(b); else ko(new Error('image')); }, 'image/jpeg', 0.82); };
      i.onerror = function () { URL.revokeObjectURL(u); ko(new Error('image')); }; i.src = u;
    });
  }
  function photoAdd(r) {
    var a = A();
    a.sheet('<h2>Photo de pièce</h2><div class="field"><span>C\'est</span><div class="seg" id="kS"><button type="button" data-m="ancienne" class="on">Ancienne pièce</button><button type="button" data-m="nouvelle">Nouvelle pièce</button><button type="button" data-m="autre">Autre</button></div></div>' +
      '<label class="field"><span>Note (facultatif)</span><input class="input" id="kN" maxlength="60" placeholder="ex. plaquettes avant"></label>' +
      '<div class="stack" style="gap:8px"><label class="btn full dg-c" style="cursor:pointer">' + 'Prendre une photo<input type="file" data-kf data-cam="Photo de pièce" accept="image/*" capture="environment" multiple hidden></label><label class="btn ghost full" style="cursor:pointer">' + 'Choisir des photos<input type="file" data-kf accept="image/*" multiple hidden></label></div><div class="small muted" id="kSt"></div>',
      function (el, close) {
        el.querySelector('#kS').onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b) return; this.querySelectorAll('[data-m]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
        el.querySelectorAll('[data-kf]').forEach(function (i) { i.onchange = function () {
          var files = [].slice.call(this.files || []).slice(0, 10); this.value = ''; if (!files.length) return;
          var kind = el.querySelector('#kS .on').dataset.m, note = el.querySelector('#kN').value.trim(), st = el.querySelector('#kSt');
          st.textContent = 'Envoi de ' + files.length + ' photo(s)…';
          phUp(r, files, kind, note, function (n) { st.textContent = n + ' / ' + files.length + ' envoyée(s)'; }).then(function () { a.toast(isOuvrier() ? 'Photo(s) envoyée(s) au bureau' : 'Photo(s) enregistrée(s)'); close(); })
            .catch(function (e) { st.textContent = 'Envoi impossible (' + (e.message || 'erreur') + '). ' + (e.done || 0) + ' photo(s) enregistrée(s).'; });
        }; });
      });
  }
  function photoView(r, i) {
    var a = A(), esc = a.esc, p = (r.photos || [])[i]; if (!p) return; var ed = !isOuvrier() && (canWork() || money());
    a.sheet('<h2>' + esc(KIND[p.kind] || 'Photo') + '</h2><img src="' + esc(p.url) + '" alt="" style="width:100%;border-radius:10px;display:block"><div class="small muted" style="margin-top:6px">' + (p.note ? '<b>' + esc(p.note) + '</b> · ' : '') + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(p.at))) + (p.byName ? ' · ' + esc(p.byName) : '') + '</div>' +
      (ed ? '<label class="field" style="margin-top:10px"><span>Ce que montre la photo</span><select class="input" id="pK">' + DGK.concat(['ancienne', 'nouvelle', 'autre']).map(function (k) { return '<option value="' + k + '"' + (k === p.kind ? ' selected' : '') + '>' + esc(KIND[k]) + '</option>'; }).join('') + '</select></label><label class="field"><span>Un mot (facultatif)</span><input class="input" id="pN" maxlength="60" value="' + esc(p.note || '') + '" placeholder="ex. fuite au joint"></label><button class="btn full" id="pGo">Enregistrer</button>' : '') +
      (a.S.owner ? '<button class="btn danger full" id="pDel" style="margin-top:10px">Retirer cette photo</button>' : '') + '<button class="btn ghost full" id="pOk">Fermer</button>',
      function (el, close) {
        el.querySelector('#pOk').onclick = close;
        var g = el.querySelector('#pGo'); if (g) g.onclick = function () {
          var up = { kind: el.querySelector('#pK').value, note: el.querySelector('#pN').value.trim() }; if (up.kind === p.kind && up.note === (p.note || '')) return close(); g.disabled = true;
          phSet(r, p, up).then(function () { a.log('atelier', a.myName() + ' : photo de ' + r.no + ' · ' + KIND[up.kind].toLowerCase() + (up.note ? ' (' + up.note + ')' : '')); a.toast('Enregistré'); close(); }).catch(function (e) { g.disabled = false; a.toast('Pas enregistré (' + ((e && e.code) || 'erreur') + ')'); });
        };
        var d = el.querySelector('#pDel'); if (d) d.onclick = function delPh() {
          if (!delPh.ok) { a.ask('Retirer cette photo de la réparation ?', 'Retirer', true).then(function (ok) { if (ok) { delPh.ok = 1; delPh.call(d); } }); return; } delPh.ok = 0;
          var X = firebase.firestore.FieldValue.arrayRemove(p), b = a.db.batch(); b.update(a.db.collection('repairs').doc(r.id), { photos: X }); b.set(a.db.collection('jobs').doc(r.id), { photos: X }, { merge: true });
          b.commit().then(function () { r.photos = (r.photos || []).filter(function (x) { return x !== p; }); a.log('atelier', a.myName() + ' a retiré une photo de ' + r.no); close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Lit les photos par le relais (évite les blocages du navigateur), pour le PDF ou le partage. */
  function photoBlobs(r, l0) {
    return Promise.all((l0 || r.photos || []).map(function (p) { return fetch(GETP + encodeURIComponent(p.path || p.url.replace(PUB, ''))).then(function (x) { if (!x.ok) throw 0; return x.blob(); }).then(function (b) { return { p: p, b: b }; }).catch(function () { return null; }); })).then(function (l) { return l.filter(Boolean); });
  }
  function photoData(r) {
    return photoBlobs(r).then(function (l) {
      return Promise.all(l.map(function (x) { return new Promise(function (ok) { var u = URL.createObjectURL(x.b), i = new Image(); i.onload = function () { var k = Math.min(1, 1000 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok({ d: c.toDataURL('image/jpeg', 0.78), w: c.width, h: c.height, kind: x.p.kind, note: x.p.note, at: x.p.at }); }; i.onerror = function () { ok(null); }; i.src = u; }); }));
    }).then(function (l) { return l.filter(Boolean); });
  }
  function photoSend(r) {
    if (A().canContact && !A().canContact()) return A().toast('Le contact avec les clients passe par le numéro de l\'entreprise. Demandez au gérant d\'envoyer les photos.');
    var a = A(), C = window.SU_COMPANY || {}, wa = keyOf(r.phone), L0 = pcs(r), n = L0.length;
    var msg = 'Bonjour ' + (r.clientName || '') + ', voici les photos des pièces de votre véhicule ' + (r.plate || '') + ' (réparation ' + r.no + ').\n' + (C.name || 'Saloum Univers Services Groupe');
    a.toast('Préparation des photos…');
    photoBlobs(r, L0).then(function (l) {
      var files = l.map(function (x, k) { return new File([x.b], (r.plate || 'piece').replace(/[^A-Za-z0-9]+/g, '-') + '-' + (x.p.kind || 'photo') + '-' + (k + 1) + '.jpg', { type: 'image/jpeg' }); });
      if (files.length && navigator.canShare && navigator.canShare({ files: files })) return navigator.share({ files: files, text: msg }).catch(function () {});
      // Ordinateur : les liens des photos partent dans le message WhatsApp.
      var txt = msg + '\n\n' + L0.map(function (p, k) { return (k + 1) + '. ' + (KIND[p.kind] || 'Photo') + (p.note ? ' (' + p.note + ')' : '') + ' : ' + p.url; }).join('\n');
      window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(txt), '_blank', 'noopener');
    }).then(function () { a.log('atelier', a.myName() + ' a envoyé ' + n + ' photo(s) de ' + r.no + ' au client'); });
  }
  /* Modifier les informations du client et du véhicule : réparation, véhicule et fiche client mis à jour ensemble. */

  // ---------- Fiche de réception / fiche de sortie (document interne de l'atelier, signé par le client) ----------
  /* Schéma vu de dessus, avant en haut, comme l'atelier appsiga : [code, nom, forme (R = rectangle x,y,l,h,arrondi ; P = tracé), centre x, centre y, sorte].
     Sortes : c = carrosserie, ph = phare, f = feu, v = vitre, r = roue. Les codes restent les mêmes qu'avant (les anciennes fiches s'affichent pareil). */
  var ZONES = [
    ['pcav', 'Pare-chocs avant', 'R60,22,200,28,14', 160, 36, 'c'], ['phg', 'Phare avant gauche', 'R60,52,46,24,6', 83, 64, 'ph'], ['phd', 'Phare avant droit', 'R214,52,46,24,6', 237, 64, 'ph'],
    ['cap', 'Capot', 'PM108 52H212V78H238V172H82V78H108Z', 160, 120, 'c'], ['pb', 'Pare-brise', 'PM90 176H230L238 226H82Z', 160, 201, 'v'],
    ['aavg', 'Aile avant gauche', 'R40,78,40,94,8', 60, 125, 'c'], ['aavd', 'Aile avant droite', 'R240,78,40,94,8', 260, 125, 'c'],
    ['ravg', 'Roue avant gauche', 'R8,92,30,66,9', 23, 125, 'r'], ['ravd', 'Roue avant droite', 'R282,92,30,66,9', 297, 125, 'r'],
    ['retg', 'Rétroviseur gauche', 'PM38 188L10 194V214L38 218Z', 26, 203, 'c'], ['retd', 'Rétroviseur droit', 'PM282 188L310 194V214L282 218Z', 294, 203, 'c'],
    ['pavg', 'Porte avant gauche', 'R40,176,40,118,6', 60, 235, 'c'], ['pavd', 'Porte avant droite', 'R240,176,40,118,6', 260, 235, 'c'], ['toit', 'Toit', 'R84,230,152,156,12', 160, 308, 'c'],
    ['parg', 'Porte arrière gauche', 'R40,298,40,118,6', 60, 357, 'c'], ['pard', 'Porte arrière droite', 'R240,298,40,118,6', 260, 357, 'c'],
    ['aarg', 'Aile arrière gauche', 'R40,420,40,104,8', 60, 472, 'c'], ['aard', 'Aile arrière droite', 'R240,420,40,104,8', 260, 472, 'c'],
    ['rarg', 'Roue arrière gauche', 'R8,440,30,66,9', 23, 473, 'r'], ['rard', 'Roue arrière droite', 'R282,440,30,66,9', 297, 473, 'r'],
    ['lun', 'Lunette arrière', 'PM82 390H238L230 432H90Z', 160, 411, 'v'], ['cof', 'Coffre / hayon', 'PM82 436H238V530H212V556H108V530H82Z', 160, 490, 'c'],
    ['fag', 'Feu arrière gauche', 'R60,530,46,24,6', 83, 542, 'f'], ['fad', 'Feu arrière droit', 'R214,530,46,24,6', 237, 542, 'f'], ['pcar', 'Pare-chocs arrière', 'R60,558,200,28,14', 160, 572, 'c']];
  var ZN = {}, ZI = {}; ZONES.forEach(function (z, i) { ZN[z[0]] = z[1]; ZI[z[0]] = i; });
  var DMG = ['Rayure', 'Bosse', 'Fissure / cassé', 'Manquant', 'Peinture abîmée'];
  var DMG_OLD = { 'Cassé': 'Fissure / cassé', 'Fissure': 'Fissure / cassé', 'Peinture': 'Peinture abîmée' };
  var EQUIP = ['Roue de secours', 'Cric', 'Clé de roue', 'Triangle', 'Gilet', 'Extincteur', 'Autoradio / écran', 'Tapis', 'Enjoliveurs', 'Antenne'];
  var PAPERS = ['Carte grise', 'Assurance', 'Visite technique'];
  var LIGHTS = ['Moteur', 'Huile', 'Batterie', 'Freins', 'ABS', 'Airbag', 'Température', 'Pression des pneus', 'Autre'];
  var FUEL5 = ['Vide', '¼', '½', '¾', 'Plein'];
  /* Le tour de la voiture avec le client (comme les grandes marques) : vert = bon, orange = à surveiller, rouge = à réparer. */
  var T_PN = [['ok', 'Bon'], ['surv', 'Usé'], ['mal', 'À changer']], T_LV = [['ok', 'Bon'], ['surv', 'Bas'], ['mal', 'Très bas']];
  var TOUR = [
    ['Pneus', [['pavg', 'Avant gauche', T_PN], ['pavd', 'Avant droit', T_PN], ['parg', 'Arrière gauche', T_PN], ['pard', 'Arrière droit', T_PN]]],
    ['Lumières et vitres', [['feux', 'Feux et clignotants', [['ok', 'Tout marche'], ['surv', 'Un ne marche pas'], ['mal', 'Plusieurs']]], ['essuie', 'Essuie-glaces', [['ok', 'Bons'], ['surv', 'Usés'], ['mal', 'À changer']]]]],
    ['Niveaux et fuites', [['huile', 'Huile moteur', T_LV], ['refroid', 'Liquide de refroidissement', T_LV], ['lave', 'Lave-glace', [['ok', 'Plein'], ['surv', 'Bas'], ['mal', 'Vide']]], ['fuite', 'Fuite sous la voiture', [['ok', 'Aucune'], ['surv', 'Un peu'], ['mal', 'Oui']]]]],
    ['Papiers', [['vin', 'Châssis = carte grise', [['ok', 'Oui'], ['mal', 'Non'], ['surv', 'Pas de carte grise']]]]]];
  var TOURL = {}; TOUR.forEach(function (g) { g[1].forEach(function (t) { TOURL[t[0]] = t; }); });
  function tourTxt(k, v) { var t = TOURL[k]; if (!t || !v) return ''; var o = t[2].filter(function (x) { return x[0] === v; })[0]; return o ? o[1] : ''; }
  /* Photos guidées, comme les grands : les 4 coins, le tableau de bord contact mis (compteur, carburant, voyants), le châssis, l'intérieur, le coffre et les clés. */
  var PSLOT = [['av-g', 'Avant gauche'], ['av-d', 'Avant droit'], ['ar-g', 'Arrière gauche'], ['ar-d', 'Arrière droit'], ['dash', 'Tableau de bord, contact mis'], ['vin', 'Numéro de châssis'], ['int', 'Intérieur'], ['cof', 'Coffre'], ['cles', 'Clés']];
  var PSL = {}; PSLOT.forEach(function (p) { PSL[p[0]] = p[1]; }); var PMAX = 20;
  var ABS_IN = ['Dépôt de nuit', 'Dépanneuse', 'Déposé par un chauffeur', 'Client pressé'], ABS_OUT = ['Récupéré par une autre personne', 'Client pressé'];
  /* À la sortie : qui prend le véhicule. */
  var REMIS = [['client', 'Le client'], ['chauffeur', 'Le chauffeur'], ['ouvrier', 'Un ouvrier']];
  function remisTxt(x) { var w = REMIS.filter(function (y) { return x && y[0] === x.who; })[0]; return w ? w[1] + (x.name ? ' : ' + x.name : '') : ''; }
  function remisA(x) { var w = x && { client: 'au client', chauffeur: 'au chauffeur', ouvrier: 'à un ouvrier' }[x.who]; return w ? w + (x.name ? ' (' + x.name + ')' : '') : ''; }
  var PEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>';
  var CAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
  /* Dégâts : une ligne par zone, avec un ou plusieurs dégâts, rangées de l'avant vers l'arrière (les anciennes fiches sont rangées pareil). */
  function dmgList(l) {
    var out = [], at = {};
    (l || []).forEach(function (x) {
      if (!x || !x.z) return; var ts = x.ts ? x.ts.slice() : (x.t && x.t !== 'Autre' ? [DMG_OLD[x.t] || x.t] : []);
      var y = at[x.z]; if (!y) { y = at[x.z] = { z: x.z, ts: [], n: '' }; out.push(y); }
      ts.forEach(function (t) { if (y.ts.indexOf(t) < 0) y.ts.push(t); }); if (x.n && y.n.indexOf(x.n) < 0) y.n = y.n ? y.n + ' · ' + x.n : x.n;
    });
    out.forEach(function (y) { y.ts.sort(function (p, q) { return DMG.indexOf(p) - DMG.indexOf(q); }); y.t = y.ts.join(', '); });
    return out.sort(function (p, q) { return (ZI[p.z] == null ? 99 : ZI[p.z]) - (ZI[q.z] == null ? 99 : ZI[q.z]); });
  }
  function lc(ts) { return (ts || []).map(function (t, i) { return i ? t.toLowerCase() : t; }).join(', '); }
  function dmgTxt(x) { var s = lc(x.ts); return s + (x.n ? (s ? ' · ' : '') + x.n : ''); }
  function dtx(ms) { if (!ms) return ''; var d = new Date(ms), p = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).formatToParts(d), g = {}; p.forEach(function (x) { g[x.type] = x.value; }); return g.day + '/' + g.month + '/' + g.year + ' à ' + g.hour + ':' + g.minute; }
  /* Le schéma. inter : on peut toucher les zones. flat : couleurs écrites dans le dessin (pour le PDF). */
  var ZCOL = { c: '#e3e9dd', ph: '#f3d3d2', f: '#f2d9d3', v: '#d9ead6', r: '#3b4237' };
  function carSvg(dm, inter, flat) {
    var esc = A().esc, L = dmgList(dm), byZ = {}; L.forEach(function (x, i) { byZ[x.z] = { x: x, n: i + 1 }; });
    var shape = function (z) {
      var h = byZ[z[0]], lab = z[1] + ' : ' + (h ? dmgTxt(h.x) || 'dégât' : 'aucun dégât'), g = z[2];
      var at = flat ? ' fill="' + (h ? '#fbeaea' : ZCOL[z[5]]) + '" stroke="' + (h ? '#dc2e28' : '#fff') + '" stroke-width="2.5"' : ' data-z="' + z[0] + '" class="at-z k-' + z[5] + (h ? ' hit' : '') + '"' + (inter ? ' role="button" tabindex="0" aria-label="' + esc(lab) + '"' : '');
      var t = flat ? '' : '<title>' + esc(lab) + '</title>';
      if (g[0] === 'P') return '<path d="' + g.slice(1) + '"' + at + '>' + t + '</path>';
      var n = g.slice(1).split(','); return '<rect x="' + n[0] + '" y="' + n[1] + '" width="' + n[2] + '" height="' + n[3] + '" rx="' + n[4] + '"' + at + '>' + t + '</rect>';
    };
    var tx = flat ? ' fill="#949c8b" font-family="Arial" font-size="11" font-weight="700" letter-spacing="1.3"' : ' class="at-cl"';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 610"' + (flat ? ' width="640" height="1220"' : ' class="at-car' + (inter ? ' inter' : '') + '" role="' + (inter ? 'group' : 'img') + '" aria-label="Schéma du véhicule vu de dessus, avant en haut' + (inter ? ' : touchez une zone pour noter un dégât' : '') + '"') + '>' +
      '<text x="160" y="13" text-anchor="middle"' + tx + '>AVANT</text><rect x="38" y="18" width="244" height="572" rx="44"' + (flat ? ' fill="#f6f8f3" stroke="#dde3d7" stroke-width="1.5"' : ' class="at-body"') + '/>' + ZONES.map(shape).join('') +
      '<g' + (flat ? '' : ' class="at-rep"') + '>' + ZONES.filter(function (z) { return byZ[z[0]]; }).map(function (z) { return '<circle cx="' + z[3] + '" cy="' + z[4] + '" r="11"' + (flat ? ' fill="#b5231e" stroke="#fff" stroke-width="2"' : '') + '/><text x="' + z[3] + '" y="' + z[4] + '" dy=".36em" text-anchor="middle"' + (flat ? ' fill="#fff" font-family="Arial" font-size="12" font-weight="800"' : '') + '>' + byZ[z[0]].n + '</text>'; }).join('') + '</g>' +
      '<text x="160" y="604" text-anchor="middle"' + tx + '>ARRIÈRE</text></svg>';
  }
  function carPng(dm) {
    return new Promise(function (ok) {
      var i = new Image(); i.onload = function () { var c = document.createElement('canvas'); c.width = 640; c.height = 1220; c.getContext('2d').drawImage(i, 0, 0, 640, 1220); try { ok({ d: c.toDataURL('image/png'), w: 640, h: 1220 }); } catch (e) { ok(null); } };
      i.onerror = function () { ok(null); }; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(carSvg(dm, false, true));
    });
  }
  /* Signature avec le doigt : un cadre où l'on écrit ; l'image est gardée petite (600 × 200). */
  function signPad(cv, f, ch) {
    var ctx = cv.getContext('2d'), dpr = Math.max(1, window.devicePixelRatio || 1), down = false, last = null, drawn = false;
    var fit = function () { var r = cv.getBoundingClientRect(); cv.width = Math.round((r.width || 300) * dpr); cv.height = Math.round((r.height || 150) * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#14200f';
      if (f.sign && f.sign.img) { var im = new Image(); im.onload = function () { ctx.drawImage(im, 0, 0, r.width, r.height); }; im.src = f.sign.img; } };
    var pos = function (e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    var save = function () { var c = document.createElement('canvas'); c.width = 600; c.height = 200; var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 200); x.drawImage(cv, 0, 0, 600, 200); f.sign = f.sign || {}; f.sign.img = c.toDataURL('image/png'); f.sign.at = Date.now(); f.sign.absent = ''; if (ch) ch(); };
    cv.addEventListener('pointerdown', function (e) { down = true; last = pos(e); try { cv.setPointerCapture(e.pointerId); } catch (x) {} e.preventDefault(); });
    cv.addEventListener('pointermove', function (e) { if (!down) return; var p = pos(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; drawn = true; e.preventDefault(); });
    var up = function () { if (!down) return; down = false; if (drawn) save(); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', up);
    setTimeout(fit, 30);
    return { clear: function () { ctx.clearRect(0, 0, cv.width, cv.height); drawn = false; if (f.sign) { f.sign.img = ''; f.sign.at = 0; } if (ch) ch(); } };
  }
  /* Petite fenêtre d'une zone : les dégâts constatés (plusieurs possibles), une note et une photo du dégât. « Aucun dégât » enlève la zone. */
  function zonePop(z, f, done, P) {
    var a = A(), esc = a.esc, x = f.dmg.filter(function (d) { return d.z === z; })[0], ts = x ? x.ts.slice() : [], closed = false, ov = null;
    var bg = document.createElement('div'); bg.className = 'sheet-bg at-pop-bg';
    bg.innerHTML = '<div class="sheet at-pop" role="dialog" aria-modal="true" aria-label="' + esc(ZN[z] || z) + '"><button type="button" class="icon-btn sheet-x btn-fermer" aria-label="Fermer">Fermer</button><h2>' + esc(ZN[z] || z) + '</h2>' +
      '<div class="at-sec">Dégâts constatés</div><div class="chips at-chk" id="pzT">' + DMG.map(function (t) { return '<button type="button" class="chip' + (ts.indexOf(t) >= 0 ? ' on' : '') + '" data-t="' + esc(t) + '">' + (ts.indexOf(t) >= 0 ? '✓ ' : '') + esc(t) + '</button>'; }).join('') + '</div>' +
      '<label class="field"><span>Note <span class="muted small">(facultatif)</span></span><input class="input" id="pzN" maxlength="200" placeholder="Ex. rayure de 10 cm sous la poignée" value="' + esc(x ? x.n || '' : '') + '"></label>' +
      (P ? '<div class="at-sec">Photo du dégât <span class="muted small">(conseillée)</span></div><div class="at-pzp" id="pzP"></div>' : '') +
      '<div class="at-pop-b"><button type="button" class="btn ghost at-none" id="pzX">Aucun dégât</button><button type="button" class="btn" id="pzOk">Valider</button></div></div>';
    var key = function (e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
    var close = function () { if (closed) return; closed = true; bg.remove(); window.removeEventListener('keydown', key, true); if (window.SU_OVER) window.SU_OVER.done(ov); };
    window.addEventListener('keydown', key, true);
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    document.body.appendChild(bg); if (window.SU_OVER) ov = window.SU_OVER.open(close);
    var el = bg.querySelector('.at-pop');
    var thumbs = function () {
      var box = el.querySelector('#pzP'); if (!box) return; var L = P.of(z);
      box.innerHTML = L.map(function (p) { return '<img src="' + esc(p.url) + '" alt="Photo du dégât">'; }).join('') + (P.room() > 0 ? '<label class="at-add sm">' + CAM + '<span>Photo</span><input type="file" data-cam="Photo du dégât" accept="image/*" capture="environment" hidden></label>' : '');
      var inp = box.querySelector('input'); if (inp) inp.onchange = function () { var fl = [].slice.call(this.files || []).slice(0, 1); if (!fl.length) return; box.insertAdjacentHTML('beforeend', '<span class="small muted">Envoi…</span>'); P.add(fl, 'dmg', z).then(thumbs, thumbs); };
    };
    thumbs();
    el.querySelector('.sheet-x').onclick = close;
    el.querySelector('#pzT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; var t = b.dataset.t, k = ts.indexOf(t); if (k >= 0) ts.splice(k, 1); else ts.push(t); b.classList.toggle('on', k < 0); b.textContent = (k < 0 ? '✓ ' : '') + t; };
    var put = function (keep) { var n = el.querySelector('#pzN').value.trim(); f.dmg = f.dmg.filter(function (d) { return d.z !== z; }); if (keep && (ts.length || n)) f.dmg.push({ z: z, ts: ts, n: n }); else if (P) P.drop(z); f.dmg = dmgList(f.dmg); close(); done(); };
    el.querySelector('#pzX').onclick = function () { put(false); };
    el.querySelector('#pzOk').onclick = function () { put(true); };
  }
  /* Envoi des photos (réduites) vers le stockage de l'entreprise, rangées avec la réparation, avec leur sorte (coin, tableau de bord, dégât…). */
  function upPhotos(id, which, items, f) {
    return firebase.auth().currentUser.getIdToken().then(function (tok) {
      return items.reduce(function (pr, it, k) { return pr.then(function () { return shrink(it.file || it, 1600); }).then(function (blob) { var path = 'photos/rep-' + id + '/' + which + '-' + Date.now() + '-' + k + '.jpg'; return fetch(UP + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'image/jpeg' }, body: blob }).then(function (res) { if (!res.ok) throw new Error('envoi ' + res.status); f.photos.push(clean({ url: PUB + path, path: path, at: Date.now(), kind: it.kind || '', z: it.z || '' })); }); }); }, Promise.resolve());
    });
  }
  /* L'état du véhicule, en morceaux, comme la fiche des grands garages (appsiga, BMW) :
     releve, carrosserie, tour (tour de la voiture et voyants), equip (équipements, papiers, clés, parking, housses), interieur, photos (guidées), accord (réception), remise (sortie).
     o : which (reception / sortie), entry (fiche d'entrée, pour les rappels à la sortie), n0 (premier numéro), upload(items) ou photos gardées en attendant (f._files),
     client (nom du client), no (numéro de la réparation), onKm, onAt, onChange. */
  function stateUI(box, f, parts, o) {
    var a = A(), esc = a.esc, R = o.entry || null, n = o.n0 || 1, H = '', OUT = o.which === 'sortie';
    f.dmg = dmgList(f.dmg); f.equip = f.equip || []; f.papers = f.papers || []; f.lights = f.lights || []; f.photos = f.photos || []; f._files = f._files || [];
    f.tour = f.tour || {}; f.accord = f.accord || { par: 'client' }; f.sign = f.sign || {}; f.remise = f.remise || []; if (OUT) f.remis = f.remis || {};
    var sec = function (title, sub, body) { return '<div class="card at-st"><div class="card-h"><span><span class="at-n">' + (n++) + '</span> ' + title + '</span></div>' + (sub ? '<div class="small muted at-sub">' + sub + '</div>' : '') + body + '</div>'; };
    var chk = function (k, all) { return '<div class="chips at-chk">' + all.map(function (x) { return '<button type="button" class="chip' + (f[k].indexOf(x) >= 0 ? ' on' : '') + '" data-c="' + k + '" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>'; };
    var seg = function (k, opts, cur) { return '<div class="seg at-seg" data-g="' + k + '">' + opts.map(function (x) { return '<button type="button" data-v="' + x[0] + '"' + (cur === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>'; };
    var keysTxt = function () { return f.keys === '' || f.keys == null ? '–' : String(f.keys); };
    var allPh = function () { return f.photos.concat(f._files); };
    var signBox = function (abs) {
      var S = f.sign;
      return '<div class="at-sgw"><div class="at-sgh"><b>' + (abs ? 'Signature du client' : 'Signature (facultative)') + '</b><button type="button" class="at-link" data-s="sgx">Effacer</button></div><canvas class="at-sg" data-s="sg" aria-label="Cadre de signature : le client signe avec le doigt"></canvas>' +
        '<label class="field"><span>Nom de la personne qui signe</span><input class="input" data-s="sgn" maxlength="60" value="' + esc(S.name || (!abs && f.remis && f.remis.name) || o.client || '') + '"></label>' +
        (abs ? '<div class="at-sec">Le client n\'est pas là ?</div><div class="chips at-chk" data-liste="opt" data-s="abs">' + abs.map(function (x) { return '<button type="button" class="chip' + (S.absent === x ? ' on' : '') + '" data-v="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' : '') +
        '<div class="small muted" data-s="sgs">' + (S.img ? 'Signée' + (S.at ? ' le ' + esc(dtx(S.at)) : '') + '.' : S.absent ? 'Signature à faire plus tard : ' + esc(S.absent) + '.' : 'Pas encore signée.') + '</div>' +
        '<div class="small muted">Pour l\'atelier : <b>' + esc(f.byName || a.myName()) + '</b></div></div>';
    };
    parts.forEach(function (p) {
      if (p === 'releve') H += sec('Relevé', '', '<div class="grid2f at-pad"><label class="field"><span>' + (OUT ? 'Sortie le *' : 'Arrivée le') + '</span><input class="input" type="datetime-local" data-s="at" value="' + esc(f.atLocal || '') + '">' + (R && R.at ? '<small class="muted">Entré le ' + esc(dtx(R.at)) + '</small>' : '') + '</label>' +
        '<label class="field"><span>Kilométrage au compteur</span><span class="at-km"><input class="input" data-s="km" type="number" inputmode="numeric" min="0" placeholder="Ex. 125 000" value="' + esc(f.km || '') + '"><em>km</em></span>' + (R && R.km ? '<small class="muted">À l\'entrée : ' + a.fmt(R.km) + ' km</small>' : '') + '<small class="at-warn" data-s="kmw"></small></label></div>' +
        '<div class="at-pad at-fw"><div class="at-fh"><span>Carburant</span><button type="button" class="at-link" data-s="fx">Effacer</button></div><div class="at-fuel" data-liste="1" aria-label="Carburant">' + FUEL5.map(function (x, i) { return '<button type="button" data-f="' + i + '"' + (f.fuel === i ? ' class="on"' : '') + '><i style="--lv:' + (i * 25) + '%"></i>' + x + '</button>'; }).join('') + '</div>' + (R && R.fuel >= 0 ? '<small class="muted">À l\'entrée : ' + FUEL5[R.fuel] + '</small>' : '') + '</div>');
      if (p === 'carrosserie') H += sec('Carrosserie', 'Touchez une zone du schéma pour noter un dégât, avec sa photo.' + (OUT && R ? ' Les dégâts de l\'entrée sont déjà notés : ajoutez seulement ce qui a changé.' : ''),
        '<div class="at-cw"><div class="at-cbox">' + carSvg(f.dmg, true) + '<div class="small muted at-lr"><span>← Gauche (conducteur)</span><span>Droite →</span></div></div>' +
        '<div class="grow"><div class="at-sec">Dégâts notés <span class="badge grey">' + f.dmg.length + '</span></div><div class="at-dl">' + (f.dmg.length ? f.dmg.map(function (x, i) { var np = allPh().filter(function (q) { return q.kind === 'dmg' && q.z === x.z; }).length; return '<button type="button" class="at-di" data-e="' + esc(x.z) + '" aria-label="Modifier ' + esc((ZN[x.z] || x.z) + ' : ' + dmgTxt(x)) + '"><span class="at-dn">' + (i + 1) + '</span><span class="grow"><b>' + esc(ZN[x.z] || x.z) + '</b><small>' + esc(dmgTxt(x) || 'À préciser') + (np ? ' · ' + np + ' photo' + (np > 1 ? 's' : '') : '') + '</small></span>' + PEN + '</button>'; }).join('') : '<div class="small muted">Aucun dégât noté.</div>') + '</div>' +
        '<label class="field"><span>Ou choisissez la zone dans la liste</span><select class="input" data-s="z"><option value="">Zone de carrosserie…</option>' + ZONES.map(function (z) { return '<option value="' + z[0] + '">' + esc(z[1]) + '</option>'; }).join('') + '</select></label></div></div>');
      if (p === 'tour') H += sec('Tour de la voiture', 'À faire avec le client. Vert = bon, orange = à surveiller, rouge = à réparer. Touchez encore pour effacer.',
        '<div class="at-pad">' + TOUR.map(function (g) { return '<div class="at-sec">' + g[0] + '</div><div class="at-tl">' + g[1].map(function (t) { return '<div class="at-tr"><span>' + esc(t[1]) + '</span><div class="at-t3" data-liste="opt" data-t="' + t[0] + '">' + t[2].map(function (x) { return '<button type="button" class="t-' + x[0] + (f.tour[t[0]] === x[0] ? ' on' : '') + '" data-v="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>' + (R && R.tour && R.tour[t[0]] ? '<small class="muted">À l\'entrée : ' + esc(tourTxt(t[0], R.tour[t[0]])) + '</small>' : '') + '</div>'; }).join('') + '</div>'; }).join('') +
        '<div class="at-sec">Voyants allumés au tableau de bord</div><div class="small muted" style="margin-bottom:6px">Contact mis, cochez les voyants qui restent allumés.</div>' + chk('lights', LIGHTS) +
        '<label class="field"><span>Autre message au tableau de bord <span class="muted small">(facultatif)</span></span><input class="input" data-s="msg" maxlength="160" placeholder="Ex. « Service dû », « Contrôle des freins »" value="' + esc(f.tour.msg || '') + '"></label></div>');
      if (p === 'equip') H += sec('Équipements, papiers et clés', 'Cochez ce qui est dans le véhicule.', '<div class="at-pad"><div class="at-sec">Équipements</div>' + chk('equip', EQUIP) + '<div class="at-sec">Papiers</div>' + chk('papers', PAPERS) +
        '<div class="at-sec">Clés</div><div class="at-keys"><div class="at-step"><button type="button" data-k="-1" aria-label="Une clé de moins">−</button><b data-s="kv">' + keysTxt() + '</b><button type="button" data-k="1" aria-label="Une clé de plus">+</button></div><span class="small muted">clé(s) ' + (OUT ? 'rendue(s) au client' : 'remise(s) à l\'atelier') + '</span></div>' +
        (OUT ? '' : '<div class="note small at-tag"><div>Étiquette des clés : <b>' + esc(o.no || f.keyTag || 'le numéro de la réparation') + '</b>. Écrivez ce numéro sur l\'étiquette attachée aux clés.</div></div>' +
          '<div class="grid2f"><label class="field"><span>Place au parking</span><input class="input" data-s="park" maxlength="30" placeholder="Ex. P3, devant l\'atelier" value="' + esc(f.park || '') + '"></label>' +
          '<div class="field"><span>Protection</span><button type="button" class="chip at-cov' + (f.covers ? ' on' : '') + '" data-s="cov">' + (f.covers ? '✓ ' : '') + 'Housses posées : siège, volant, tapis</button></div></div>') + '</div>');
      if (p === 'interieur') H += sec('Intérieur et objets', '', '<div class="at-pad"><div class="field"><span>Intérieur</span><div class="seg" data-s="in">' + ['Propre', 'Correct', 'Sale'].map(function (x) { return '<button type="button" data-i="' + x + '"' + (f.interior === x ? ' class="on"' : '') + '>' + x + '</button>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Objets de valeur laissés dans le véhicule</span><textarea class="input" data-s="va" rows="2" maxlength="500" placeholder="Ex. lunettes de soleil, chargeur, siège enfant. Rien : écrivez « aucun »" style="height:auto;padding:10px 12px">' + esc(f.valuables || '') + '</textarea></label>' +
        '<label class="field"><span>Observations</span><textarea class="input" data-s="no" rows="3" maxlength="1000" placeholder="Ex. bruit au freinage signalé, pneu avant gauche usé" style="height:auto;padding:10px 12px">' + esc(f.notes || '') + '</textarea></label></div>');
      if (p === 'photos') {
        var all = allPh(), nb = all.length, other = [];
        all.forEach(function (ph, i) { if (!PSL[ph.kind]) other.push([ph, i]); });
        H += sec('Photos', 'Comme les grands garages : les 4 coins, le tableau de bord contact mis (compteur, carburant, voyants), le châssis, l\'intérieur, le coffre et les clés. ' + PMAX + ' au plus, elles restent à l\'atelier.',
          '<div class="at-slots">' + PSLOT.map(function (s) {
            var k = -1; all.forEach(function (ph, i) { if (k < 0 && ph.kind === s[0]) k = i; });
            return k >= 0 ? '<div class="at-slot has"><img src="' + esc(all[k].url) + '" alt="' + esc(s[1]) + '" loading="lazy"><span>' + esc(s[1]) + '</span><button type="button" class="icon-btn btn-retirer" data-px="' + k + '" aria-label="Retirer la photo ' + esc(s[1]) + '">Retirer</button></div>'
              : '<label class="at-slot">' + CAM + '<span>' + esc(s[1]) + '</span><input type="file" data-ps="' + s[0] + '" data-cam="' + esc(s[1]) + '" accept="image/*" capture="environment" hidden></label>';
          }).join('') + '</div>' +
          '<div class="at-sec at-pad" style="margin-bottom:0">Autres photos</div><div class="at-ph">' + other.map(function (x) { return '<div class="at-phi"><img src="' + esc(x[0].url) + '" alt="' + esc(x[0].kind === 'dmg' ? 'Dégât : ' + (ZN[x[0].z] || '') : 'Photo') + '" loading="lazy">' + (x[0].kind === 'dmg' ? '<small>' + esc(ZN[x[0].z] || 'Dégât') + '</small>' : '') + '<button type="button" class="icon-btn btn-retirer" data-px="' + x[1] + '" aria-label="Retirer la photo">Retirer</button></div>'; }).join('') +
          (nb < PMAX ? '<label class="at-add">' + '<span>Ajouter des photos</span><input type="file" data-ps="" accept="image/*" capture="environment" multiple hidden></label>' : '') + '</div>' +
          '<div class="small muted at-pad" data-s="ps" style="padding-bottom:12px">' + nb + ' / ' + PMAX + ' photo' + (nb > 1 ? 's' : '') + (f._files.length ? ' · envoyée' + (f._files.length > 1 ? 's' : '') + ' à l\'enregistrement' : '') + '</div>');
      }
      if (p === 'accord') {
        var Ac = f.accord;
        /* Réception simple (demande du propriétaire, 05/12/2026) : la signature n'est pas obligatoire. On note qui dépose la voiture ; « Faire signer » reste possible. */
        H += sec('Accord du client', 'À voir avec le client. La signature n\'est pas obligatoire.',
          '<div class="at-pad"><div class="field"><span>La voiture est déposée par</span>' + seg('par', [['client', 'Le client'], ['autre', 'Une autre personne']], Ac.par || 'client') + '</div>' +
          (Ac.par === 'autre' ? '<div class="grid2f"><label class="field"><span>Son nom</span><input class="input" data-a="parNom" maxlength="60" value="' + esc(Ac.parNom || '') + '"></label><label class="field"><span>Son téléphone</span><input class="input" data-a="parTel" type="tel" maxlength="25" value="' + esc(Ac.parTel || '') + '"></label></div>' : '') +
          '<div class="field"><span>Essai sur la route</span>' + seg('essai', [['oui', 'Autorisé'], ['non', 'Pas autorisé']], Ac.essai) + '</div>' +
          '<div class="field"><span>Diagnostic</span>' + seg('diag', [['gratuit', 'Gratuit'], ['payant', 'Payant']], Ac.diag) + '</div>' +
          (Ac.diag === 'payant' ? '<label class="field"><span>Prix du diagnostic annoncé au client (F)</span><input class="input" data-a="diagPrix" type="number" inputmode="numeric" min="0" value="' + esc(Ac.diagPrix || '') + '"></label>' : '') +
          '<div class="field"><span>Travaux en plus</span><div class="note small">On appelle toujours le client avant tout travail en plus : rien n\'est fait sans son accord.</div></div>' +
          '<label class="field"><span>Sans appel jusqu\'à (F) <span class="muted small">(facultatif, si le client le veut)</span></span><input class="input" data-a="plafond" type="number" inputmode="numeric" min="0" placeholder="Laisser vide : on appelle toujours" value="' + esc(Ac.plafond || '') + '"></label>' +
          '<div class="field"><span>Anciennes pièces</span>' + seg('pieces', [['rendre', 'Rendues au client'], ['laisser', 'Laissées à l\'atelier']], Ac.pieces) + '</div>' +
          (f.sign.img || f.sign.absent || o.sgOpen ? '<div class="at-cls"><b>En signant, le client reconnaît :</b><ul><li>l\'état du véhicule noté sur cette fiche (dégâts, équipements, clés, objets de valeur) ;</li><li>qu\'aucun travail en plus ne sera fait sans son accord ;</li><li>que le véhicule reste à l\'atelier jusqu\'au paiement complet de la facture.</li></ul><small>Ses informations servent seulement à sa réparation et à le contacter.</small></div>' +
            signBox(f.sign.absent ? ABS_IN : null) :
            '<button type="button" class="at-link" data-s="sgo" style="align-self:flex-start">Faire signer (facultatif)</button><div class="small muted">Pour l\'atelier : <b>' + esc(f.byName || a.myName()) + '</b></div>') + '</div>');
      }
      /* Sortie simple (demande du propriétaire, 05/12/2026) : on note seulement qui prend le véhicule (le client, le chauffeur ou un ouvrier) et son nom.
         La signature n'est plus obligatoire : elle reste possible avec « Faire signer ». */
      if (p === 'remise') H += sec('Remise du véhicule', 'Notez qui prend le véhicule. La signature n\'est pas obligatoire.', '<div class="at-pad">' + chk('remise', ['Housses retirées devant le client', 'Clés rendues', 'Papiers rendus'].concat(R && R.accord && R.accord.pieces === 'rendre' ? ['Anciennes pièces rendues'] : [])) +
        '<div class="at-sec">Le véhicule est remis à</div><div class="seg at-seg" data-s="rmw">' + REMIS.map(function (x) { return '<button type="button" data-v="' + x[0] + '"' + (f.remis.who === x[0] ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>' +
        '<label class="field"><span>Son nom</span><input class="input" data-s="rmn" maxlength="60" placeholder="Nom de la personne qui prend le véhicule" value="' + esc(f.remis.name || '') + '"></label>' +
        (f.sign.img || o.sgOpen ? '<div class="at-cls"><b>En signant, la personne reconnaît</b> avoir récupéré le véhicule, ses clés et ses affaires dans l\'état noté sur cette fiche.</div>' + signBox(null) :
          '<button type="button" class="at-link" data-s="sgo" style="align-self:flex-start">Faire signer (facultatif)</button><div class="small muted">Pour l\'atelier : <b>' + esc(f.byName || a.myName()) + '</b></div>') + '</div>');
    });
    box.innerHTML = H;
    var ch = function () { if (o.onChange) o.onChange(); };
    var redraw = function () { stateUI(box, f, parts, o); ch(); };
    var q = function (s) { return box.querySelector('[data-s="' + s + '"]'); };
    var at = q('at'); if (at) at.onchange = function () { f.atLocal = this.value; if (o.onAt) o.onAt(this.value); };
    var kmw = function () { var w = q('kmw'); if (w) w.textContent = o.kmWarn ? o.kmWarn(f.km) || '' : ''; };
    var km = q('km'); if (km) { km.oninput = function () { f.km = +this.value || ''; if (o.onKm) o.onKm(this.value); kmw(); ch(); }; kmw(); }
    box.querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { f.fuel = +b.dataset.f; box.querySelectorAll('[data-f]').forEach(function (x) { x.classList.toggle('on', x === b); }); ch(); }; });
    var fx = q('fx'); if (fx) fx.onclick = function () { f.fuel = -1; box.querySelectorAll('[data-f]').forEach(function (x) { x.classList.remove('on'); }); ch(); };
    /* Photos : envoyées tout de suite si la réparation existe, sinon gardées sur le téléphone jusqu'à l'enregistrement. */
    var P = {
      of: function (z) { return allPh().filter(function (x) { return x.kind === 'dmg' && x.z === z; }); },
      room: function () { return PMAX - allPh().length; },
      add: function (files, kind, z) {
        var items = files.slice(0, Math.max(0, PMAX - allPh().length)).map(function (fl) { return { file: fl, kind: kind || '', z: z || '' }; }); if (!items.length) return Promise.resolve();
        if (!o.upload) { items.forEach(function (it) { it.url = URL.createObjectURL(it.file); f._files.push(it); }); return Promise.resolve(); }
        return o.upload(items).catch(function (e) { a.toast('Envoi impossible (' + (e.message || 'erreur') + ')'); });
      },
      drop: function (z) { f.photos = f.photos.filter(function (x) { return !(x.kind === 'dmg' && x.z === z); }); f._files = f._files.filter(function (x) { return !(x.kind === 'dmg' && x.z === z); }); }
    };
    var open = function (z) { zonePop(z, f, redraw, P); };
    box.querySelectorAll('.at-car [data-z]').forEach(function (z) { z.onclick = function () { open(z.dataset.z); }; z.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(z.dataset.z); } }; });
    box.querySelectorAll('[data-e]').forEach(function (b) { b.onclick = function () { open(b.dataset.e); }; });
    var zs = q('z'); if (zs) zs.onchange = function () { var v = this.value; this.value = ''; if (v) open(v); };
    box.querySelectorAll('[data-c]').forEach(function (b) { b.onclick = function () { var L = f[b.dataset.c], v = b.dataset.v, k = L.indexOf(v); if (k >= 0) L.splice(k, 1); else L.push(v); b.classList.toggle('on', k < 0); ch(); }; });
    box.querySelectorAll('[data-k]').forEach(function (b) { b.onclick = function () { var d = +b.dataset.k, k = f.keys === '' || f.keys == null ? (d > 0 ? 1 : 0) : Math.min(20, Math.max(0, +f.keys + d)); f.keys = k; q('kv').textContent = keysTxt(); ch(); }; });
    box.querySelectorAll('.at-t3').forEach(function (g) { g.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; var k = g.dataset.t; f.tour[k] = f.tour[k] === b.dataset.v ? '' : b.dataset.v; g.querySelectorAll('[data-v]').forEach(function (x) { x.classList.toggle('on', x.dataset.v === f.tour[k]); }); ch(); }; });
    var msg = q('msg'); if (msg) msg.oninput = function () { f.tour.msg = this.value; };
    var park = q('park'); if (park) park.oninput = function () { f.park = this.value; };
    var cov = q('cov'); if (cov) cov.onclick = function () { f.covers = !f.covers; this.classList.toggle('on', f.covers); this.textContent = (f.covers ? '✓ ' : '') + 'Housses posées : siège, volant, tapis'; ch(); };
    var inn = q('in'); if (inn) inn.onclick = function (e) { var b = e.target.closest('[data-i]'); if (!b) return; f.interior = f.interior === b.dataset.i ? '' : b.dataset.i; this.querySelectorAll('[data-i]').forEach(function (x) { x.classList.toggle('on', x.dataset.i === f.interior); }); ch(); };
    var va = q('va'); if (va) va.oninput = function () { f.valuables = this.value; };
    var no = q('no'); if (no) no.oninput = function () { f.notes = this.value; };
    /* Accord du client : choix d'un seul bouton par ligne ; « déposé par une autre personne » et « diagnostic payant » ouvrent leurs cases. */
    box.querySelectorAll('.at-seg[data-g]').forEach(function (g) { g.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; var k = g.dataset.g, v = b.dataset.v; f.accord[k] = v; if (k === 'par' || k === 'diag') return redraw(); g.querySelectorAll('[data-v]').forEach(function (x) { x.classList.toggle('on', x.dataset.v === v); }); ch(); }; });
    box.querySelectorAll('[data-a]').forEach(function (i) { i.oninput = function () { f.accord[i.dataset.a] = i.type === 'number' ? (+i.value || '') : i.value; ch(); }; });
    var sgEl = q('sg'), pad = sgEl ? signPad(sgEl, f, function () { var s = q('sgs'); if (s) s.textContent = f.sign.img ? 'Signée' + (f.sign.at ? ' le ' + dtx(f.sign.at) : '') + '.' : 'Pas encore signée.'; var ab = q('abs'); if (ab && f.sign.img) ab.querySelectorAll('.on').forEach(function (x) { x.classList.remove('on'); }); var nm = q('sgn'); if (nm && f.sign) f.sign.name = nm.value; ch(); }) : null;
    var sgx = q('sgx'); if (sgx && pad) sgx.onclick = function () { pad.clear(); };
    var sgn = q('sgn'); if (sgn) sgn.oninput = function () { f.sign.name = this.value; };
    /* Sortie : qui prend le véhicule. Le nom se remplit tout seul quand on le connaît (le client, ou la personne qui avait déposé la voiture) ; un nom écrit à la main n'est pas remplacé. */
    var rmw = q('rmw'); if (rmw) rmw.onclick = function (e) {
      var b = e.target.closest('[data-v]'); if (!b) return; var v = b.dataset.v, Rm = f.remis, auto = { client: o.client || '', chauffeur: (R && R.accord && R.accord.par === 'autre' && R.accord.parNom) || '', ouvrier: '' };
      if (!Rm.name || Rm.name === auto[Rm.who]) Rm.name = auto[v]; Rm.who = v; redraw();
      var i = box.querySelector('[data-s="rmn"]'); if (i && !Rm.name) { try { i.focus(); } catch (x) {} }
    };
    var rmn = q('rmn'); if (rmn) rmn.oninput = function () { f.remis.name = this.value; };
    var sgo = q('sgo'); if (sgo) sgo.onclick = function () { o.sgOpen = true; redraw(); };
    var ab = q('abs'); if (ab) ab.onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; var v = f.sign.absent === b.dataset.v ? '' : b.dataset.v; f.sign.absent = v; if (v && pad) pad.clear(); f.sign.absent = v; ab.querySelectorAll('[data-v]').forEach(function (x) { x.classList.toggle('on', x.dataset.v === v); }); var s = q('sgs'); if (s) s.textContent = v ? 'Signature à faire plus tard : ' + v + '.' : 'Pas encore signée.'; ch(); };
    box.querySelectorAll('[data-px]').forEach(function (b) { b.onclick = function () { var i = +b.dataset.px; if (i < f.photos.length) f.photos.splice(i, 1); else { var x = f._files.splice(i - f.photos.length, 1)[0]; if (x && x.url) try { URL.revokeObjectURL(x.url); } catch (e) {} } redraw(); }; });
    box.querySelectorAll('input[type=file][data-ps]').forEach(function (inp) { inp.onchange = function () {
      var files = [].slice.call(this.files || []); if (!files.length) return; var kind = this.dataset.ps;
      if (kind) files = files.slice(0, 1); var st = q('ps'); if (st && o.upload) st.textContent = 'Envoi de ' + files.length + ' photo(s)…';
      P.add(files, kind, '').then(redraw, redraw);
    }; });
  }
  /* Ce qui a changé entre l'entrée et la sortie : nouveaux dégâts (à vérifier) et dégâts réparés (amélioré). */
  function stateDiff(R, f) {
    var a = A(), esc = a.esc, rows = [], E = {}, S = {};
    dmgList(R.dmg).forEach(function (x) { E[x.z] = x.ts; }); dmgList(f.dmg).forEach(function (x) { S[x.z] = x.ts; });
    ZONES.forEach(function (z) {
      var et = E[z[0]] || [], st = S[z[0]] || [], nw = st.filter(function (t) { return et.indexOf(t) < 0; }), gone = et.filter(function (t) { return st.indexOf(t) < 0; });
      if (nw.length) rows.push(['w', '<b>Nouveau dégât :</b> ' + esc(z[1]) + ' : ' + esc(lc(nw).toLowerCase()) + ' (pas à l\'entrée)']);
      if (gone.length) rows.push(['o', '<b>Amélioré :</b> ' + esc(z[1]) + ' : ' + esc(lc(gone).toLowerCase()) + ' à l\'entrée, plus à la sortie']);
    });
    var kmD = (+f.km || 0) - (+R.km || 0); if (R.km && f.km) rows.push([kmD > 30 ? 'w' : 'i', 'Kilomètres faits pendant la réparation : <b>' + a.fmt(kmD) + ' km</b>' + (kmD > 30 ? ' (à vérifier)' : '')]);
    if (R.fuel >= 0 && f.fuel >= 0 && R.fuel !== f.fuel) rows.push([f.fuel < R.fuel ? 'w' : 'i', 'Carburant : ' + FUEL5[R.fuel] + ' à l\'entrée, ' + FUEL5[f.fuel] + ' à la sortie']);
    var miss = (R.equip || []).concat(R.papers || []).filter(function (x) { return (f.equip || []).concat(f.papers || []).indexOf(x) < 0; });
    if (miss.length) rows.push(['w', '<b>Manque à la sortie :</b> ' + esc(miss.join(', '))]);
    if (R.keys !== '' && R.keys != null && f.keys !== '' && f.keys != null && +R.keys !== +f.keys) rows.push(['w', 'Clés : ' + R.keys + ' à l\'entrée, ' + f.keys + ' à la sortie']);
    var bad = rows.some(function (x) { return x[0] === 'w'; });
    return '<div class="card at-chg"><div class="card-h"><span>Ce qui a changé</span><span class="badge ' + (bad ? 'out' : 'ok') + '">' + (bad ? 'À vérifier' : 'Rien à signaler') + '</span></div><div class="at-chl">' +
      (rows.length ? rows.map(function (x) { return '<div class="at-ch ' + x[0] + '">' + (x[0] === 'w' ? '!' : '✓') + '<span>' + x[1] + '</span></div>'; }).join('') : '<div class="at-ch o">✓<span>Rien de changé entre l\'entrée et la sortie.</span></div>') + '</div></div>';
  }
  function nowLocal() { return new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16); }
  function newState(km) { return { at: Date.now(), atLocal: nowLocal(), km: km || '', fuel: -1, dmg: [], equip: [], papers: [], keys: '', lights: [], interior: '', valuables: '', notes: '', photos: [], tour: {}, accord: { par: 'client' }, sign: {}, park: '', covers: false, remise: [], motif: { since: '', when: [], wait: '' } }; }
  /* La fiche prête à enregistrer : sans les photos en attente, avec qui l'a faite et quand. */
  function stateData(f) { var x = JSON.parse(JSON.stringify(f, function (k, v) { return k === '_files' ? undefined : v; })), a = A(); x.dmg = dmgList(x.dmg).map(function (d) { return { z: d.z, ts: d.ts, t: d.t, n: d.n || '' }; }); x.at = new Date(f.atLocal).getTime() || Date.now(); x.by = a.S.email; x.byName = a.myName(); x.savedAt = Date.now(); return x; }
  /* Ce qu'il manque pour que l'accord du client soit complet (le parcours ne saute rien ; une absence se note avec sa raison). */
  function accordMissing(f, out) {
    var Ac = f.accord || {}, S = f.sign || {};
    if (!out) {
      if (Ac.par === 'autre' && !String(Ac.parNom || '').trim()) return 'Écrivez le nom de la personne qui dépose la voiture.';
      if (!Ac.essai) return 'Essai sur la route : autorisé ou pas ?';
      if (!Ac.pieces) return 'Anciennes pièces : rendues au client ou laissées à l\'atelier ?';
    }
    /* À la sortie, la signature n'est pas obligatoire : il faut seulement dire qui prend le véhicule, et son nom.
       (Une ancienne fiche de sortie déjà signée, faite avant ce changement, reste valable telle quelle.) */
    if (out) { var Rm = f.remis || {}; if (!Rm.who && (S.img || S.absent)) return ''; if (!Rm.who) return 'Touchez qui prend le véhicule : le client, le chauffeur ou un ouvrier.'; if (String(Rm.name || '').trim().length < 2) return 'Écrivez le nom de la personne qui prend le véhicule.'; return ''; }
    return ''; /* la signature n'est pas obligatoire, ni à l'arrivée ni à la sortie */
  }
  /* La fiche en PDF (même modèle que les factures) : à imprimer, ou à envoyer au client par le gérant. */
  function recPdf(r, which) {
    var a = A(), OUT = which === 'sortie', S = r[OUT ? 'exit' : 'reception'] || {}, D = window.SU_DOCS, CO = companies()[r.company || 'SA'] || companies().SA, L = dmgList(S.dmg), Ac = S.accord || {}, M = S.motif || {};
    if (!D || !D.reception) return Promise.reject(new Error('Mettez le logiciel à jour'));
    return carPng(S.dmg).then(function (car) {
      var tour = []; TOUR.forEach(function (g) { g[1].forEach(function (t) { var v = (S.tour || {})[t[0]]; if (v) tour.push([g[0] === 'Pneus' ? 'Pneu ' + t[1].toLowerCase() : t[1], tourTxt(t[0], v)]); }); });
      if ((S.lights || []).length) tour.push(['Voyants allumés', S.lights.join(', ')]); if ((S.tour || {}).msg) tour.push(['Message au tableau de bord', S.tour.msg]);
      var nph = (S.photos || []).length, sec = [];
      if (!OUT) sec.push(['Demande du client', [['Ce qu\'il dit', r.complaint || '']].concat(M.since ? [['Depuis', M.since]] : []).concat((M.when || []).length ? [['Quand ça arrive', M.when.join(', ')]] : []).concat(M.wait ? [['Le client', M.wait === 'attend' ? 'attend sur place' : 'laisse la voiture']] : []).filter(function (x) { return x[1]; })]);
      sec.push(['Relevé', [[OUT ? 'Sortie le' : 'Arrivée le', dtx(S.at)], ['Kilométrage', S.km ? a.fmt(S.km) + ' km' : 'Non relevé'], ['Carburant', S.fuel >= 0 ? FUEL5[S.fuel] : 'Non relevé']]]);
      if (tour.length) sec.push(['Tour de la voiture', tour]);
      sec.push(['Équipements, papiers et clés', [['Équipements', (S.equip || []).join(', ') || 'Aucun coché'], ['Papiers', (S.papers || []).join(', ') || 'Aucun coché'], ['Clés', S.keys === '' || S.keys == null ? 'Non relevé' : String(S.keys)]].concat(OUT ? [] : [['Étiquette des clés', S.keyTag || r.no || ''], ['Place au parking', S.park || ''], ['Housses posées', S.covers ? 'Oui (siège, volant, tapis)' : 'Non']]).concat([['Intérieur', S.interior || 'Non relevé'], ['Objets de valeur', S.valuables || 'Aucun noté'], ['Observations', S.notes || ''], ['Photos', nph ? nph + ' photo(s) gardées par l\'atelier' : 'Aucune']]).filter(function (x) { return x[1]; })]);
      if (!OUT) sec.push(['Accord du client', [['Déposé par', Ac.par === 'autre' ? [Ac.parNom, Ac.parTel].filter(Boolean).join(' · ') : 'Le client'], ['Essai sur la route', Ac.essai === 'oui' ? 'Autorisé' : Ac.essai === 'non' ? 'Pas autorisé' : ''], ['Diagnostic', Ac.diag === 'payant' ? 'Payant' + (Ac.diagPrix ? ' : ' + a.fmt(Ac.diagPrix) + ' F' : '') : Ac.diag === 'gratuit' ? 'Gratuit' : ''], ['Travaux en plus', 'On appelle le client avant' + (Ac.plafond ? ' (sans appel jusqu\'à ' + a.fmt(Ac.plafond) + ' F)' : '')], ['Anciennes pièces', Ac.pieces === 'rendre' ? 'Rendues au client' : Ac.pieces === 'laisser' ? 'Laissées à l\'atelier' : '']].filter(function (x) { return x[1]; })]);
      else if ((S.remise || []).length || remisTxt(S.remis)) sec.push(['Remise du véhicule', [['Véhicule remis à', remisTxt(S.remis)], ['Fait à la remise', (S.remise || []).join(', ')]].filter(function (x) { return x[1]; })]);
      var cl = OUT ? ['Je reconnais avoir récupéré mon véhicule, mes clés et mes affaires dans l\'état noté sur cette fiche.'] : ['Je reconnais l\'état du véhicule noté sur cette fiche (dégâts, équipements, clés, objets de valeur).', 'Aucun travail en plus ne sera fait sans mon accord, donné par téléphone ou WhatsApp.', 'Le véhicule reste à l\'atelier jusqu\'au paiement complet de la facture.'];
      return D.reception({ company: CO, title: OUT ? 'FICHE DE SORTIE' : 'FICHE DE RÉCEPTION', no: r.no, date: S.at ? new Date(S.at) : null, client: { name: r.clientName || '', phone: r.phone || '' }, dropBy: !OUT && Ac.par === 'autre' ? [Ac.parNom, Ac.parTel].filter(Boolean).join(' · ') : '',
        vehicle: { plate: r.plate || '', brand: r.brand || '', model: [r.model, r.year ? '(' + r.year + ')' : ''].filter(Boolean).join(' '), vin: r.vin || '', km: S.km || r.km || 0, fuel: r.fuel || '' },
        car: car, dmg: L.map(function (x, i) { return [i + 1, ZN[x.z] || x.z, dmgTxt(x)]; }), sections: sec, clauses: cl, signTitle: 'Ce que le client reconnaît en signant',
        sign: S.sign && S.sign.img ? { img: S.sign.img, name: S.sign.name || '', at: S.sign.at ? dtx(S.sign.at) : '' } : null, signNote: OUT && remisA(S.remis) ? 'Véhicule remis ' + remisA(S.remis) + ', sans signature.' : S.sign && S.sign.absent ? 'À signer : ' + S.sign.absent : OUT ? 'À signer' : 'Véhicule déposé par ' + (Ac.par === 'autre' ? (Ac.parNom || 'une autre personne') : 'le client') + ', sans signature.',
        given: OUT ? !!remisTxt(S.remis) : !(S.sign && S.sign.absent), givenLabel: OUT ? 'VÉHICULE REMIS' : 'VÉHICULE REÇU', rec: S.byName || '',
        notice: 'Vos informations (nom, téléphone, véhicule, photos) servent seulement à votre réparation et à vous contacter. Elles restent dans l\'entreprise. Pour les voir ou les corriger, écrivez-nous sur WhatsApp au 76 628 96 24.' });
    });
  }
  function viewState(id, which) {
    var a = A(), esc = a.esc, key = which === 'reception' ? 'reception' : 'exit', r = null, f = null;
    a.shell('atelier', '<div class="stack" id="sv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    a.db.collection('repairs').doc(id).get().then(function (d) {
      if (!d.exists) { document.getElementById('sv').innerHTML = '<div class="card"><div class="empty">Réparation introuvable.</div></div>'; return; }
      r = Object.assign({ id: d.id }, d.data());
      /* L'ordre est respecté : la fiche de sortie ne se fait qu'à l'étape « Sortie », la réception qu'à son étape (on peut toujours revoir une fiche faite). */
      var want = which === 'reception' ? 1 : 9;
      if (!r[key] && flowStep(r) !== want) { document.getElementById('sv').innerHTML = '<a href="#/atelier/' + esc(id) + '" class="small">‹ Réparation ' + esc(r.no || '') + '</a><div class="card"><div class="empty">Pas encore : cette voiture est à l\'étape « ' + (FLOW[flowStep(r)] || ['', 'terminé'])[1] + ' ». Le parcours se fait dans l\'ordre.</div></div>'; return; }
      f = JSON.parse(JSON.stringify(r[key] || newState(which === 'reception' ? (r.km || '') : '')));
      /* À la sortie, les dégâts de l'entrée sont déjà notés : on ajoute seulement ce qui a changé. */
      if (which === 'sortie' && !r.exit && r.reception) f.dmg = dmgList(r.reception.dmg);
      if (!f.atLocal) f.atLocal = new Date(f.at - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
      draw();
    }).catch(function () { document.getElementById('sv').innerHTML = '<div class="card"><div class="empty">Lecture refusée.</div></div>'; });
    var draw = function () {
      var el = document.getElementById('sv'); if (!el) return; var S = r[key], FD = window.SU_FIND, own = !!(a.OWNERS && a.OWNERS[a.S.email]);
      el.innerHTML = '<a href="#/atelier/' + esc(id) + '" class="small">‹ Réparation ' + esc(r.no) + '</a><div class="head"><div><h1>Fiche de ' + (which === 'reception' ? 'réception' : 'sortie') + '</h1><div class="muted"><span class="plate">' + esc(r.plate || '') + '</span> · ' + esc([r.brand, r.model].filter(Boolean).join(' ')) + ' · ' + esc(r.clientName || '') + '</div></div></div>' +
        (S && FD ? '<div id="sDoc">' + FD.docBar() + '</div>' + (own ? '' : '<div class="small muted">La copie au client est envoyée par le gérant.</div>') : '') +
        '<div class="note small">' + (which === 'sortie' ? 'Document de l\'atelier. Il note qui a pris le véhicule et sert à comparer l\'entrée et la sortie.' : 'Document de l\'atelier. Il sert à comparer l\'entrée et la sortie du véhicule.') + '</div>' +
        (S && S.byName ? '<div class="note small at-saved">Fiche enregistrée le ' + esc(dtx(S.savedAt || S.at)) + ' par ' + esc(S.byName) + '. Chaque modification est gardée dans l\'historique, avec son auteur et sa date.' + (S.sentAt ? ' Copie envoyée au client le ' + esc(dtx(S.sentAt)) + '.' : '') + '</div>' : '') +
        '<div id="sCmp">' + (which === 'sortie' ? (r.reception ? stateDiff(r.reception, f) : '<div class="note warn">Pas de fiche de réception : l\'entrée et la sortie ne pourront pas être comparées.</div>') : '') + '</div><div id="sBox" class="stack"></div>' +
        '<div class="at-bar"><span class="small muted">' + a.I.lock + (S ? ' La modification sera gardée dans l\'historique.' : ' Document de l\'atelier.') + '</span><a class="btn ghost" href="#/atelier/' + esc(id) + '">Annuler</a><button class="btn" id="sGo">' + (S ? 'Enregistrer les modifications' : 'Enregistrer la ' + (which === 'reception' ? 'réception' : 'sortie')) + '</button></div>';
      /* Rien ne part au client sans le gérant : PDF et impression pour tous ; WhatsApp et Partager pour le gérant seulement. */
      var dbx = el.querySelector('#sDoc');
      if (dbx) {
        if (!own) dbx.querySelectorAll('[data-doc="wa"],[data-doc="share"]').forEach(function (b) { b.remove(); });
        FD.bindDocBar(dbx, function () { return recPdf(r, which); }, 'Fiche-' + (which === 'reception' ? 'reception' : 'sortie') + '-' + String(r.no || '').replace(/[^\w-]+/g, '_') + '.pdf', 'Bonjour ' + (r.clientName || '') + ', voici la fiche de ' + (which === 'reception' ? 'réception' : 'sortie') + ' de votre véhicule ' + (r.plate || '') + ' (réparation ' + (r.no || '') + '). Merci de votre confiance.\nSaloum Automobile', r.phone || '');
        var wb = dbx.querySelector('[data-doc="wa"]'); if (wb) wb.addEventListener('click', function () { var u = {}; u[key + '.sentAt'] = Date.now(); a.db.collection('repairs').doc(id).update(u).then(function () { a.log('atelier', a.myName() + ' a envoyé la fiche de ' + (which === 'reception' ? 'réception' : 'sortie') + ' de ' + r.no + ' au client'); }).catch(function () {}); });
      }
      stateUI(el.querySelector('#sBox'), f, which === 'reception' ? ['releve', 'carrosserie', 'tour', 'equip', 'interieur', 'photos', 'accord'] : ['releve', 'carrosserie', 'tour', 'equip', 'interieur', 'photos', 'remise'], {
        which: which, entry: which === 'sortie' ? r.reception : null, client: r.clientName || '', no: r.no || '',
        upload: function (items) { return upPhotos(id, which, items, f); },
        onChange: function () { var c = el.querySelector('#sCmp'); if (c && which === 'sortie' && r.reception) c.innerHTML = stateDiff(r.reception, f); }
      });
      el.querySelector('#sGo').onclick = function () {
        /* À l'arrivée rien n'est obligatoire : sans heure choisie, on met maintenant. La sortie garde la date. */
        if (!f.atLocal) { if (which === 'sortie') return a.toast('Choisissez la date et l\'heure'); f.atLocal = nowLocal(); }
        /* À la sortie, on note qui prend le véhicule et son nom (la signature est facultative). */
        if (which === 'sortie') { var mi = accordMissing(f, true); if (mi) return a.toast(mi); }
        var btn = this; btn.disabled = true;
        var data = stateData(f), up = {}; if (which === 'reception' && !data.keyTag) data.keyTag = r.no || ''; up[key] = data; if (which === 'reception' && data.km && !r.km) up.km = data.km;
        up.stateLog = firebase.firestore.FieldValue.arrayUnion({ k: key, at: data.savedAt, by: data.by, byName: data.byName, edit: !!S });
        if (which === 'sortie' && !S && r.release && r.release.mode === 'sans' && !r.saleNo) { up.status = 'rendue'; up.closedAt = Date.now(); }
        a.db.collection('repairs').doc(id).update(up).then(function () { a.log('atelier', a.myName() + (S ? ' a modifié' : ' a fait') + ' la fiche de ' + (which === 'reception' ? 'réception' : 'sortie') + ' de ' + r.no + ' (' + r.plate + ')' + (which === 'sortie' && remisA(data.remis) ? ' : véhicule remis ' + remisA(data.remis) + (data.sign && data.sign.img ? ', signé' : ', sans signature') : '')); a.toast('Fiche enregistrée'); location.hash = '#/atelier/' + id; })
          .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    };
  }

  // ---------- Rendez-vous : agenda de la semaine + liste d'attente ----------
  /* Liste d'attente : clients sans date. Ils ne reçoivent aucun message ni alerte tant qu'on ne leur a pas fixé un rendez-vous. */
  var RW = { week: '', day: '' };
  function monday(k) { var d = new Date(k + 'T12:00:00Z'), w = (d.getUTCDay() + 6) % 7; return addDays(k, -w); }
  var JOURS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
  /* Message d'accueil du rendez-vous : doux et chaleureux, le client vient chez nous. */
  function rdvParts(x) {
    var C = window.SU_COMPANY || {};
    return {
      when: (x.date === today() ? "aujourd'hui" : 'le ' + fr(x.date)) + (x.time ? ' à ' + x.time : ''),
      what: 'votre véhicule' + (x.plate ? ' ' + x.plate : '') + ((x.items || []).length ? ' (' + x.items.join(', ') + ')' : x.motif ? ' (' + x.motif + ')' : ''),
      address: (companies().SA || {}).address || C.address || 'Cité Keur Gorgui, Dakar'
    };
  }
  function rdvMsg(x) {
    var p = rdvParts(x);
    return 'Bonjour ' + (x.clientName || '') + ',\nC\'est noté, nous vous attendons avec plaisir ' + p.when + ' à l\'atelier, pour ' + p.what + '.\nNotre équipe sera prête à vous accueillir et à bien s\'occuper de votre voiture.\nAdresse : ' + p.address + '. Pour appeler : ' + (((window.SU_OPTS || {}).wa || {}).reply || 'Mandiaye MBOW 77 948 36 90 ou Abdoulaye MBOW 77 537 40 30') + '.\nUn empêchement ? Dites-le-nous simplement, nous trouverons un autre moment ensemble.\nÀ très bientôt, et merci pour votre confiance.\nSaloum Automobile';
  }
  /* Envoi tout seul depuis le numéro de l'entreprise. Si cela ne passe pas, on propose le bouton WhatsApp du téléphone. */
  function rdvAuto(x, id) {
    var a = A(), W = ((window.SU_OPTS || {}).wa || {}), wa = keyOf(x.phone), p = rdvParts(x);
    if (!W.phoneId || !window.SU_CLIENTS || !window.SU_CLIENTS.waCall || !/^221\d{9}$/.test(wa)) return Promise.reject({ error: 'pas prêt' });
    return window.SU_CLIENTS.waCall('/wa/rdv', { phoneId: W.phoneId, to: wa, name: x.clientName, when: p.when, what: p.what, address: p.address, contact: W.reply || '' }).then(function (r) {
      if (id) a.db.collection('appointments').doc(id).update({ waSent: Date.now(), waId: (r && r.id) || '' }).catch(function () {});
      return r;
    });
  }
  /* Présent / Absent (demande du propriétaire, 19/12/2026, v925) : au lieu d'annuler, on dit si le client est venu ; qui l'a noté et quand est gardé (pres / abs). */
  var RST = { prevu: ['Prévu', 'warn'], attente: ['Liste d\'attente', 'grey'], arrive: ['Présent', ''], fini: ['Présent', ''], absent: ['Absent', 'out'], annule: ['Annulé', 'grey'] };
  function rdvSt(x) { if (x.status === 'prevu' && x.date && x.date < today()) return ['Pas encore dit', 'warn']; return RST[x.status] || [x.status || '—', 'grey']; }
  function rdvMark(x, st) {
    var a = A(), ref = a.db.collection('appointments').doc(x.id), d = { status: st }; d[st === 'absent' ? 'abs' : 'pres'] = { at: Date.now(), by: a.S.email, byName: a.myName() };
    return ref.update(d).catch(function () { return ref.update({ status: st }); }).then(function () { a.log('atelier', a.myName() + ' : ' + (x.clientName || 'client') + (st === 'absent' ? ' absent' : ' présent') + ' au rendez-vous' + (x.date ? ' du ' + fr(x.date) + (x.time ? ' à ' + x.time : '') : '') + (x.plate ? ' (' + x.plate + ')' : '')); });
  }
  function rdvWho(x) {
    var m = x.status === 'absent' ? x.abs : x.pres, t = m && m.at ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(new Date(m.at)) : '';
    if (x.status === 'absent') return 'Absent' + (t ? ', noté le ' + t : '') + (m && m.byName ? ' par ' + m.byName : '');
    if (x.status === 'arrive' || x.status === 'fini') return (m ? 'Présent' + (t ? ', noté le ' + t : '') + (m.byName ? ' par ' + m.byName : '') : 'Présent') + (x.repairId ? ' · réparation ouverte' : '');
    if (x.status === 'annule') return x.cancelReason ? 'Annulé : ' + x.cancelReason : '';
    return '';
  }
  window.SU_RDV = { st: rdvSt, who: rdvWho }; /* la fiche du client écrit les rendez-vous avec les mêmes mots */
  /* L'historique de tous les rendez-vous, avec une recherche par véhicule (matricule, modèle), VIN, téléphone ou nom. */
  function rdvHist(H, reload, W) {
    var a = A(), esc = a.esc, f = 'tous', q = '', shown = 60, VEH = {}, VC = {};
    var nrm = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }, pN = function (p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    var setV = function (s) { VEH = {}; VC = {}; if (s) s.forEach(function (d) { var v = d.data(); v.id = d.id; var k = pN(v.plate || d.id); if (k) VEH[k] = v; if (v.clientKey) (VC[v.clientKey] = VC[v.clientKey] || []).push(v); }); };
    var F = [['tous', 'Tous'], ['venir', 'À venir'], ['pres', 'Présents'], ['abs', 'Absents'], ['dire', 'Pas encore dit'], ['ann', 'Annulés'], ['att', 'Liste d\'attente']];
    var inF = function (x, k) { var s = x.status, p = x.date && x.date < today(); return k === 'tous' || (k === 'venir' && s === 'prevu' && !p) || (k === 'pres' && (s === 'arrive' || s === 'fini')) || (k === 'abs' && s === 'absent') || (k === 'dire' && s === 'prevu' && p) || (k === 'ann' && s === 'annule') || (k === 'att' && s === 'attente'); };
    var dayOf = function (x) { return x.date || (x.createdAt ? new Date(x.createdAt).toISOString().slice(0, 10) : ''); };
    a.sheet('<h2>Historique des rendez-vous</h2><label class="search">' + a.I.search + '<input id="hQ" type="search" placeholder="Matricule, modèle, VIN, téléphone ou nom" aria-label="Chercher un rendez-vous" autocomplete="off"></label><div class="chips" id="hF"></div><div class="small muted" id="hN" style="margin:6px 2px"></div><div class="list" id="hL"><div class="empty">Chargement…</div></div><div id="hM"></div>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); };
      var draw = function () {
        var L = Object.keys(H).map(function (k) { return H[k]; }), qn = nrm(q.trim()), qd = q.replace(/\D/g, ''), qp = pN(q);
        $('hF').innerHTML = F.map(function (c) { return '<button class="chip' + (f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + ' <span class="cnt">' + L.filter(function (x) { return inF(x, c[0]); }).length + '</span></button>'; }).join('');
        var r = L.filter(function (x) {
          if (!inF(x, f)) return false; if (!qn) return true;
          var v = VEH[pN(x.plate)], vs = v ? [v] : (!x.plate && VC[x.clientKey]) || [];
          var hay = nrm([x.clientName, x.phone, x.plate, x.vehicle, (x.items || []).join(' '), x.motif].concat(vs.map(function (y) { return [y.vin, y.brand, y.model, y.plate].join(' '); })).join(' '));
          if (hay.indexOf(qn) >= 0) return true;
          if (qp.length >= 3 && (pN(x.plate).indexOf(qp) >= 0 || vs.some(function (y) { return pN(y.vin).indexOf(qp) >= 0 || pN(y.plate).indexOf(qp) >= 0; }))) return true;
          return qd.length >= 3 && qd.length === q.replace(/[\s+.-]/g, '').length && [keyOf(x.phone), String(x.clientKey || '')].some(function (k) { return k.indexOf(qd) >= 0; });
        }).sort(function (x, y) { return (dayOf(y) + (y.time || '')).localeCompare(dayOf(x) + (x.time || '')); });
        $('hN').textContent = r.length + ' rendez-vous' + (q.trim() ? ' pour « ' + q.trim() + ' »' : '');
        $('hL').innerHTML = r.length ? r.slice(0, shown).map(function (x) {
          var s = rdvSt(x), v = VEH[pN(x.plate)] || {}, w = rdvWho(x);
          return '<div class="item" data-h="' + esc(x.id) + '" role="button" tabindex="0" style="cursor:pointer"><span class="time">' + (x.date ? esc(fr(x.date).slice(0, 6) + fr(x.date).slice(8)) + '<br>' : '') + esc(x.time || (x.date ? '—' : 'sans date')) + '</span><div class="grow"><b>' + esc(x.clientName || 'Client') + '</b>' + (x.plate ? ' · <span class="plate">' + esc(x.plate) + '</span>' : '') +
            '<div class="small muted">' + esc([x.vehicle || [v.brand, v.model].filter(Boolean).join(' '), v.vin ? 'VIN ' + v.vin : '', (x.items || []).join(', ') || x.motif, x.phone].filter(Boolean).join(' · ')) + '</div>' + (w ? '<div class="small muted">' + esc(w) + '</div>' : '') + '</div><span class="badge ' + s[1] + '">' + esc(s[0]) + '</span></div>';
        }).join('') : '<div class="empty">' + (q.trim() ? 'Aucun rendez-vous trouvé.' : 'Aucun rendez-vous.') + '</div>';
        $('hM').innerHTML = r.length > shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + (r.length - shown) + ' restants)</button>' : '';
        var mb = $('moreBtn'); if (mb) mb.onclick = function () { shown += 60; draw(); };
      };
      var t = 0; $('hQ').oninput = function () { var v = this.value; clearTimeout(t); t = setTimeout(function () { q = v; shown = 60; draw(); }, 170); };
      $('hF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; shown = 60; draw(); };
      /* Une ligne touchée : prévu ou en attente → le modifier ; présent avec réparation → la réparation ; sinon la fiche du client. */
      var go = function (e) { var n = e.target.closest('[data-h]'); if (!n) return; var x = H[n.dataset.h]; if (!x) return;
        if (W && (x.status === 'prevu' || x.status === 'attente')) { close(); return rdvSheet(x); }
        if (x.repairId) { close(); location.hash = '#/atelier/' + x.repairId; return; }
        if (x.clientKey) { close(); location.hash = '#/clients/' + encodeURIComponent(x.clientKey); return; }
        a.toast(rdvWho(x) || 'Rendez-vous ' + rdvSt(x)[0].toLowerCase()); };
      $('hL').onclick = go; $('hL').onkeydown = function (e) { if (e.key === 'Enter') go(e); };
      if (a.swipeTabs) a.swipeTabs(el, $('hF'), $('hL')); /* glisser d'un onglet à l'autre (v929) */
      setV(a.liveSnap('vehicles')); draw();
      a.sub(a.live('vehicles').onSnapshot(function (s) { setV(s); if (q) draw(); }, function () {}));
      reload().then(draw, draw);
    });
  }
  function viewRdv(openId) {
    var a = A(), esc = a.esc, W = canWork() || money();
    if (!RW.week) { RW.day = today(); RW.week = monday(RW.day); }
    if (openId && W) a.db.collection('appointments').doc(openId).get().then(function (d) { if (!d.exists) return; var x = d.data(); x.id = d.id; if (x.date) { RW.day = x.date; RW.week = monday(x.date); } try { history.replaceState(history.state, '', '#/atelier/rdv'); } catch (e) {} rdvSheet(x); }).catch(function () {});
    a.shell('atelier', '<div class="stack">' + nav('rdv') + '<div class="head"><div><h1>Rendez-vous</h1><div class="muted">L\'agenda de l\'atelier. Chaque rendez-vous s\'envoie au client sur WhatsApp, et un rappel part tout seul la veille à 17 h.</div></div>' + (W ? '<button class="btn" id="vN">' + 'Nouveau rendez-vous</button>' : '') + '</div>' +
      '<div class="card kpi" id="vHi"><div class="t">Historique des rendez-vous</div><div class="v" id="vHiN">…</div><div class="small muted" id="vHiS">Présents, absents, annulés : chercher par véhicule, VIN ou téléphone</div></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between;align-items:center;padding:10px 14px"><button class="btn sm ghost" id="vP" aria-label="Semaine précédente">‹</button><b id="vW"></b><button class="btn sm ghost" id="vX" aria-label="Semaine suivante">›</button></div><div class="at-week" id="vD"></div></div>' +
      '<div class="card"><div class="card-h" id="vH"></div><div class="list" id="vL"><div class="empty">Chargement…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Liste d\'attente <span class="badge grey" id="vAn">0</span></span>' + (W ? '<button class="btn sm ghost" id="vAa">Ajouter un client</button>' : '') + '</div><div class="small muted" style="padding:0 14px">Clients à recevoir dès qu\'il y a de la place. Ils ne reçoivent aucun message tant que leur rendez-vous n\'est pas fixé.</div><div class="list" id="vA"></div></div></div>');
    var all = [], wait = [];
    var draw = function () {
      var w0 = RW.week, days = []; for (var i = 0; i < 7; i++) days.push(addDays(w0, i));
      document.getElementById('vW').textContent = 'Du ' + +w0.slice(8) + ' au ' + fr(days[6]);
      var cnt = {}; all.forEach(function (x) { cnt[x.date] = (cnt[x.date] || 0) + 1; });
      document.getElementById('vD').innerHTML = days.map(function (d, i) { return '<button class="at-day' + (d === RW.day ? ' on' : '') + (d === today() ? ' now' : '') + '" data-d="' + d + '" title="' + (cnt[d] ? cnt[d] + ' rendez-vous' : 'Aucun rendez-vous') + '"><span>' + JOURS[i] + '</span><b>' + +d.slice(8) + '</b>' + (cnt[d] ? '<i>' + cnt[d] + '</i>' : '<i class="z"></i>') + '</button>'; /* jour, date, pastille du nombre (v930) */ }).join('');
      var l = all.filter(function (x) { return x.date === RW.day; }).sort(function (x, y) { return (x.time || '').localeCompare(y.time || ''); });
      document.getElementById('vH').innerHTML = '<span>' + esc(a.cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(RW.day + 'T12:00:00Z')))) + '</span><span class="small muted">' + l.filter(function (x) { return x.status === 'prevu'; }).length + ' rendez-vous attendu(s)</span>';
      document.getElementById('vL').innerHTML = l.length ? l.map(function (x) {
        var wa = keyOf(x.phone), past = x.date <= today(), id = esc(x.id);
        /* Présent / Absent (demande du propriétaire, 19/12/2026, v925) : deux petites touches au lieu d'« Annuler » ; le rendez-vous reste dans l'historique. */
        return '<div class="item" style="flex-wrap:wrap"><span class="time">' + esc(x.time || '—') + '</span><div class="grow"><b>' + esc(x.clientName) + '</b>' + (x.plate ? ' · <span class="plate">' + esc(x.plate) + '</span>' : '') + '<div class="small muted">' + esc((x.items || []).join(', ') || x.motif || '') + (x.phone ? ' · ' + esc(x.phone) : '') + '</div>' + (x.status === 'arrive' || x.status === 'absent' ? '<div class="small muted">' + esc(rdvWho(x)) + '</div>' : '') + '</div>' +
          (x.status === 'arrive' ? '<span class="badge">présent</span>' + (W && !x.repairId ? '<button class="btn sm ghost" data-in="' + id + '">Fiche de réception</button>' : '') :
            x.status === 'absent' ? '<span class="badge out">absent</span>' + (W ? '<button class="btn sm ghost rdv-pr" data-pr="' + id + '">Il est venu</button><button class="btn sm ghost" data-nr="' + id + '">Nouveau rendez-vous</button>' : '') :
            W ? (wa.length >= 11 ? '<button class="btn sm wa" data-rw="' + id + '">WhatsApp</button>' : '') + '<button class="btn sm ghost" data-fx="' + id + '">Modifier</button><button class="btn sm ghost" data-mv="' + id + '">Liste d\'attente</button><button class="btn sm ghost rdv-pr" data-pr="' + id + '">Présent</button>' + (past ? '<button class="btn sm ghost rdv-ab" data-ab="' + id + '">Absent</button>' : '') : '') + '</div>';
      }).join('') : '<div class="empty">Aucun rendez-vous ce jour-là.' + (W ? ' <button class="btn sm ghost" id="vN2">Prendre un rendez-vous</button>' : '') + '</div>';
      document.getElementById('vAn').textContent = wait.length;
      document.getElementById('vA').innerHTML = wait.length ? wait.map(function (x) { return '<div class="item" style="flex-wrap:wrap"><div class="grow"><b>' + esc(x.clientName) + '</b>' + (x.plate ? ' · <span class="plate">' + esc(x.plate) + '</span>' : '') + '<div class="small muted">' + esc((x.items || []).join(', ') || x.motif || '') + (x.phone ? ' · ' + esc(x.phone) : '') + ' · en attente depuis le ' + fr(new Date(x.createdAt || Date.now()).toISOString().slice(0, 10)) + '</div></div>' + (W ? '<button class="btn sm" data-fx="' + esc(x.id) + '">Fixer la date</button><button class="icon-btn btn-retirer" data-x="' + esc(x.id) + '" aria-label="Retirer de la liste">Retirer</button>' : '') + '</div>'; }).join('') : '<div class="empty">Personne en attente.</div>';
      var find = function (id) { return all.concat(wait).filter(function (y) { return y.id === id; })[0]; };
      document.querySelectorAll('#vD [data-d]').forEach(function (b) { b.onclick = function () { RW.day = b.dataset.d; draw(); }; });
      /* Le message du rendez-vous part du numéro de l'entreprise, par le logiciel. */
      document.querySelectorAll('[data-rw]').forEach(function (b) { b.onclick = function () { var x = find(b.dataset.rw); if (!x) return; b.disabled = true; rdvAuto(x, x.id).then(function () { a.toast('Message du rendez-vous envoyé au client'); }, function (e) { a.toast('Non envoyé : ' + ((e && e.error) || 'erreur')); }).then(function () { b.disabled = false; }); }; });
      document.querySelectorAll('[data-in]').forEach(function (b) { b.onclick = function () { var x = find(b.dataset.in); if (x && x.repairId) { a.db.collection('appointments').doc(x.id).update({ status: 'arrive' }).catch(function () {}); a.db.collection('repairs').doc(x.repairId).update({ 'pause.back': { at: Date.now(), by: a.S.email, byName: a.myName() } }).catch(function () {}); location.hash = '#/atelier/' + x.repairId; return; } newRepair({ plate: x.plate, clientName: x.clientName, phone: x.phone, complaint: (x.items || []).join(', ') || x.motif, rdvId: x.id }); }; });
      document.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { a.db.collection('appointments').doc(b.dataset.x).update({ status: 'annule' }); }; });
      /* Présent : la présence est notée, puis la fiche de réception s'ouvre comme avant (« Arrivé ») ; on peut la fermer et l'ouvrir plus tard. */
      document.querySelectorAll('[data-pr]').forEach(function (b) { b.onclick = function () { var x = find(b.dataset.pr); if (!x) return; b.disabled = true;
        rdvMark(x, 'arrive').then(function () { a.toast('Présence notée'); if (x.repairId) { a.db.collection('repairs').doc(x.repairId).update({ 'pause.back': { at: Date.now(), by: a.S.email, byName: a.myName() } }).catch(function () {}); location.hash = '#/atelier/' + x.repairId; return; } newRepair({ plate: x.plate, clientName: x.clientName, phone: x.phone, complaint: (x.items || []).join(', ') || x.motif, rdvId: x.id }); }, function (e) { b.disabled = false; a.toast('Refusé (' + ((e && e.code) || 'erreur') + ')'); }); }; });
      document.querySelectorAll('[data-ab]').forEach(function (b) { b.onclick = function () { var x = find(b.dataset.ab); if (!x) return; b.disabled = true;
        rdvMark(x, 'absent').then(function () { a.toast('Absence notée : le rendez-vous reste dans l\'historique'); }, function (e) { b.disabled = false; a.toast('Refusé (' + ((e && e.code) || 'erreur') + ')'); }); }; });
      document.querySelectorAll('[data-nr]').forEach(function (b) { b.onclick = function () { var x = find(b.dataset.nr); if (x) rdvSheet(null, today(), false, { clientName: x.clientName, phone: x.phone, plate: x.plate }); }; });
      document.querySelectorAll('[data-mv]').forEach(function (b) { b.onclick = function () { a.db.collection('appointments').doc(b.dataset.mv).update({ status: 'attente', date: '', time: '' }).then(function () { a.toast('Remis sur la liste d\'attente'); }); }; });
      document.querySelectorAll('[data-fx]').forEach(function (b) { b.onclick = function () { rdvSheet(find(b.dataset.fx)); }; });
      var n2 = document.getElementById('vN2'); if (n2) n2.onclick = function () { rdvSheet(null, RW.day); };
    };
    document.getElementById('vP').onclick = function () { RW.week = addDays(RW.week, -7); RW.day = RW.week; draw(); };
    document.getElementById('vX').onclick = function () { RW.week = addDays(RW.week, 7); RW.day = RW.week; draw(); };
    var n = document.getElementById('vN'); if (n) n.onclick = function () { rdvSheet(null, RW.day); };
    var aa = document.getElementById('vAa'); if (aa) aa.onclick = function () { rdvSheet(null, '', true); };
    /* Historique : tous les rendez-vous (présents, absents, annulés…), lus d'abord dans l'appareil puis au serveur ; l'agenda en direct s'y ajoute. */
    var H = {}, hiN = function () {
      var l = Object.keys(H).map(function (k) { return H[k]; }), c = function (f) { return l.filter(f).length; }, n = document.getElementById('vHiN'), s = document.getElementById('vHiS'); if (!n) return;
      n.textContent = l.length + ' rendez-vous';
      s.textContent = c(function (x) { return x.status === 'arrive' || x.status === 'fini'; }) + ' présent(s) · ' + c(function (x) { return x.status === 'absent'; }) + ' absent(s) · ' + c(function (x) { return x.status === 'annule'; }) + ' annulé(s)';
    }, hiLoad = function () { var put = function (q) { q.forEach(function (d) { var x = d.data(); x.id = d.id; H[x.id] = x; }); hiN(); }; return a.fastGet(a.db.collection('appointments'), put).then(put, function () { hiN(); }); };
    hiLoad();
    document.getElementById('vHi').onclick = function () { rdvHist(H, hiLoad, W); };
    a.sub(a.db.collection('appointments').where('status', 'in', ['prevu', 'arrive', 'attente', 'absent']).onSnapshot(function (q) {
      all = []; wait = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; H[x.id] = x; if (x.status === 'attente') wait.push(x); else if (x.date) all.push(x); });
      q.docChanges().forEach(function (c) { if (c.type === 'removed') c.doc.ref.get().then(function (z) { if (z.exists) { var y = z.data(); y.id = z.id; H[y.id] = y; hiN(); } }).catch(function () {}); }); /* annulé ou retiré : il reste dans l'historique avec son nouvel état */
      wait.sort(function (x, y) { return (x.createdAt || 0) - (y.createdAt || 0); }); draw(); hiN();
    }, function () { document.getElementById('vL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  }
  /* Nouveau rendez-vous, ou mise sur la liste d'attente, ou fixer la date d'un client en attente. */
  function rdvSheet(x, day, waitOnly, pref) {
    var a = A(), esc = a.esc, edit = !!x; x = x || {}; var P0 = pref || x, had = edit && x.status === 'prevu' && x.date;
    var mode = waitOnly ? 'attente' : 'prevu';
    if (had) day = x.date < today() ? today() : x.date; /* on modifie : la date et l'heure du rendez-vous sont déjà là */
    a.sheet('<h2>' + (had ? 'Modifier le rendez-vous' : edit ? 'Fixer le rendez-vous' : waitOnly ? 'Liste d\'attente' : 'Nouveau rendez-vous') + '</h2>' +
      (edit ? '' : '<div class="seg" id="dK"><button type="button" data-k="prevu"' + (mode === 'prevu' ? ' class="on"' : '') + '>Avec une date</button><button type="button" data-k="attente"' + (mode === 'attente' ? ' class="on"' : '') + '>Liste d\'attente (sans date)</button></div>') +
      '<div class="field"><span>Client *</span><div id="dPick"></div></div>' +
      '<div class="field"><span>Prestations</span><div class="chips" id="dI">' + (x.items || []).map(function (i) { return '<button type="button" class="chip on" data-v="' + esc(i) + '">' + esc(i) + ' <small class="chip-rm">retirer</small></button>'; }).join('') + '</div><input class="input" id="dIq" autocomplete="off" placeholder="Touchez ici puis choisissez une prestation"><div class="list pr-list" id="dIr" hidden></div></div>' +
      '<label class="field"><span>Motif / remarque</span><input class="input" id="dM" maxlength="160" value="' + esc(x.motif || '') + '" placeholder="Vidange, bruit au freinage…"></label>' +
      '<div id="dDt" class="grid2f"' + (mode === 'attente' && !edit ? ' hidden' : '') + '><label class="field"><span>Date</span><input class="input" id="dD" type="date" value="' + (day && day >= today() ? day : today()) + '"></label><label class="field"><span>Heure</span><input class="input" id="dH" type="time" value="' + esc(had && x.time ? x.time : '09:00') + '"></label></div>' +
      '<button class="btn full" id="dGo">Enregistrer</button>' +
      (had ? '<div id="dXw" hidden style="margin-top:12px"><label class="field"><span>Pourquoi ? (facultatif)</span><input class="input" id="dXr" maxlength="160" placeholder="Le client a appelé, voyage…"></label></div><button class="btn ghost full btn-retirer" id="dX" style="margin-top:8px">Le client a prévenu : annuler le rendez-vous</button>' : ''),
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, clients = [], vehs = [];
        /* Annuler reste possible quand le client prévient qu'il ne viendra pas ; sinon on dit « Présent » ou « Absent » sur l'agenda (v925). */
        var bx = $('dX'); if (bx) bx.onclick = function () {
          if ($('dXw').hidden) { $('dXw').hidden = false; bx.textContent = 'Confirmer l\'annulation'; return; }
          var why = $('dXr').value.trim(), ref = a.db.collection('appointments').doc(x.id); bx.disabled = true;
          ref.update({ status: 'annule', cancelReason: why, cancelAt: Date.now(), cancelBy: a.S.email, cancelByName: a.myName() }).catch(function () { return ref.update({ status: 'annule' }); })
            .then(function () { a.log('atelier', a.myName() + ' a annulé le rendez-vous de ' + (x.clientName || '') + ' du ' + fr(x.date) + (why ? ' : ' + why : '')); close(); a.toast('Rendez-vous annulé : il reste dans l\'historique'); }, function (e) { bx.disabled = false; a.toast('Refusé (' + ((e && e.code) || 'erreur') + ')'); });
        };
        var k = $('dK'); if (k) k.onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; mode = b.dataset.k; this.querySelectorAll('[data-k]').forEach(function (y) { y.classList.toggle('on', y === b); }); $('dDt').hidden = mode === 'attente'; };
        if (edit) mode = 'prevu';
        var PK = window.SU_PICK.mount($('dPick'), { vehicle: 'optional', init: P0.clientName || P0.phone ? { name: P0.clientName, phone: P0.phone, plate: P0.plate, key: P0.clientKey || P0.ckey, tw: P0.tw } : null });
        /* Prestations : on touche la case, la liste s'ouvre en dessous (sur téléphone la liste du clavier ne marchait pas) ; on touche une ligne et elle est ajoutée. */
        var LAB = [], addItem = function (v) { v = String(v || '').trim(); if (!v) return; if ([].some.call(el.querySelectorAll('#dI [data-v]'), function (b) { return b.dataset.v === v; })) return; $('dI').insertAdjacentHTML('beforeend', '<button type="button" class="chip on" data-v="' + esc(v) + '">' + esc(v) + ' <small class="chip-rm">retirer</small></button>'); };
        var showL = function () {
          var q = $('dIq').value.trim(), nq = q.toLowerCase(), r = $('dIr');
          var L = LAB.filter(function (m) { return !nq || String(m.name).toLowerCase().indexOf(nq) >= 0; }).slice(0, 30);
          r.innerHTML = L.map(function (m) { return '<button type="button" class="item tv-row" data-add="' + esc(m.name) + '"><div class="grow"><b>' + esc(m.name) + '</b></div><span class="vh-ok">Ajouter</span></button>'; }).join('') +
            (q && !L.some(function (m) { return String(m.name).toLowerCase() === nq; }) ? '<button type="button" class="item tv-row" data-add="' + esc(q) + '"><div class="grow"><b>➕ « ' + esc(q) + ' »</b><div class="small muted">Pas dans le catalogue : l\'ajouter quand même</div></div></button>' : '') +
            (!L.length && !q ? '<div class="empty">Aucune prestation dans le catalogue.</div>' : '');
          r.hidden = false;
        };
        labors().then(function (l) { LAB = l; if (!$('dIr').hidden) showL(); });
        $('dIq').onfocus = function () { showL(); var i = this; setTimeout(function () { try { i.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {} }, 350); }; $('dIq').onclick = showL; $('dIq').oninput = showL;
        /* La liste se ferme toute seule dès qu'on touche ailleurs (motif, date, heure…) : elle ne gêne plus. */
        var hideL = function (e) { var t = e.target; if (t === $('dIq') || (t.closest && t.closest('#dIr'))) return; $('dIr').hidden = true; };
        el.addEventListener('click', hideL); el.addEventListener('focusin', hideL);
        $('dIq').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); addItem(this.value); this.value = ''; showL(); } };
        $('dIr').onclick = function (e) { var b = e.target.closest('[data-add]'); if (!b) return; addItem(b.dataset.add); $('dIq').value = ''; $('dIr').hidden = true; $('dIq').blur(); };
        $('dI').onclick = function (e) { var b = e.target.closest('[data-v]'); if (b) b.remove(); };
        $('dGo').onclick = function () {
          var ck = PK.check({ client: true }); if (ck) return a.toast(ck);
          var g = PK.get(), c = g.client.name; PK.save();
          var items = [].map.call(el.querySelectorAll('#dI [data-v]'), function (b) { return b.dataset.v; });
          var d = { clientName: c, phone: g.client.phone, clientKey: g.client.key, plate: g.vehicle ? g.vehicle.plate : '', items: items, motif: $('dM').value.trim() };
          if (g.vehicle) d.vehicle = [g.vehicle.brand, g.vehicle.model].filter(Boolean).join(' ');
          if (mode === 'prevu') { d.date = $('dD').value; d.time = $('dH').value; if (!d.date || d.date < today()) return a.toast('Choisissez une date à partir d\'aujourd\'hui'); d.status = 'prevu'; }
          else { d.status = 'attente'; d.date = ''; d.time = ''; }
          /* Date, heure, véhicule ou prestations changés : le client reçoit le nouveau message, et le rappel de la veille repart pour la nouvelle date. */
          var moved = !edit || d.date !== (x.date || '') || d.time !== (x.time || '');
          var same = edit && !moved && d.plate === (x.plate || '') && d.items.join('|') === (x.items || []).join('|') && d.motif === (x.motif || '');
          if (edit && moved && x.remindSent) d.remindSent = 0;
          /* Jamais de doublon : ce client a-t-il déjà un rendez-vous ce jour-là ? */
          if (!edit && d.clientKey && a.dupGate(this, function () { return a.db.collection('appointments').where('clientKey', '==', d.clientKey).get().then(function (q) { var l = []; q.forEach(function (z) { var y = z.data(); if (['annule', 'arrive', 'fini', 'absent'].indexOf(y.status) < 0 && (y.date || '') === (d.date || '')) l.push('Rendez-vous de ' + (y.clientName || '') + (y.date ? ' le ' + fr(y.date) + (y.time ? ' à ' + y.time : '') : ' (liste d\'attente)') + (y.plate ? ' · ' + y.plate : '')); }); return l; }); }, 'Ce rendez-vous')) return;
          var btn = this; btn.disabled = true;
          var w = edit ? a.db.collection('appointments').doc(x.id).update(d).catch(function (e) { if (!('remindSent' in d)) throw e; delete d.remindSent; return a.db.collection('appointments').doc(x.id).update(d); }) : a.db.collection('appointments').add(Object.assign(d, { by: a.S.email, createdAt: Date.now() }));
          w.then(function (ref) {
            /* Rendez-vous de retour d'une réparation en attente : la réparation montre la nouvelle date. */
            if (edit && x.repairId) a.db.collection('repairs').doc(x.repairId).update({ 'pause.date': d.date || '', 'pause.time': d.time || '' }).catch(function () {});
            if (edit && d.clientKey && String(d.clientKey).length >= 11 && d.clientName && d.clientName !== (x.clientName || '') && window.SU_CLIENTS && window.SU_CLIENTS.spread) window.SU_CLIENTS.spread(d.clientKey, d.clientName, '');
            var rid = edit ? x.id : (ref && ref.id);
            a.log('atelier', a.myName() + (d.status === 'prevu' ? (had ? ' a modifié le rendez-vous : le ' : ' a fixé un rendez-vous le ') + fr(d.date) + ' pour ' : ' a mis sur la liste d\'attente ') + c);
            var wa = keyOf(d.phone);
            if (same) { close(); a.toast('Rendez-vous modifié'); return; }
            if (d.status === 'prevu' && wa.length >= 11) {
              /* Tous les envois passent par le logiciel : pas de WhatsApp du téléphone. */
              var manual = function (e) { close(); a.toast('Rendez-vous enregistré. Message non envoyé (' + ((e && e.error) || 'erreur') + ') : réessayez avec le bouton WhatsApp du rendez-vous.'); };
              rdvAuto(d, rid).then(function () { close(); a.toast(had ? 'Rendez-vous modifié. Le client a reçu la nouvelle date sur WhatsApp.' : 'Rendez-vous enregistré. Message d\'accueil envoyé au client sur WhatsApp.'); }).catch(manual);
            } else { close(); a.toast(d.status === 'prevu' ? (had ? 'Rendez-vous modifié' : 'Rendez-vous enregistré') : 'Ajouté à la liste d\'attente'); }
          }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  // ---------- Main d'œuvre : le catalogue des prestations ----------
  var LB = { cat: '', q: '' };
  function viewLabor() {
    var a = A(), esc = a.esc, M = money(), own = a.S.owner;
    a.shell('atelier', '<div class="stack">' + nav('main-oeuvre') + '<div class="head"><div><h1>Main d\'œuvre</h1><div class="muted">Les prestations que vous facturez sans stock : main d\'œuvre, diagnostic, pose…</div></div>' + (own ? '<button class="btn" id="lbN">' + 'Nouvelle prestation</button>' : '') + '</div>' +
      '<div class="chips" id="lbC"></div><label class="search">' + a.I.search + '<input id="lbQ" type="search" placeholder="Rechercher" value="' + esc(LB.q) + '" aria-label="Rechercher une prestation"></label><div class="card list" id="lbL"><div class="empty">Chargement…</div></div></div>');
    var L = [];
    var draw = function () {
      var cnt = {}; L.forEach(function (x) { cnt[x.cat || 'À ranger'] = (cnt[x.cat || 'À ranger'] || 0) + 1; });
      document.getElementById('lbC').innerHTML = '<button class="chip' + (!LB.cat ? ' on' : '') + '" data-c="">Toutes <span class="cnt">' + L.length + '</span></button>' + CATS.map(function (c) { return '<button class="chip' + (LB.cat === c ? ' on' : '') + '" data-c="' + esc(c) + '">' + esc(c) + ' <span class="cnt">' + (cnt[c] || 0) + '</span></button>'; }).join('');
      var qq = LB.q.toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(qq) : null; if (QR) qq = ''; var l = L.filter(function (x) { return (!LB.cat || (x.cat || 'À ranger') === LB.cat) && (!window.SU_FIND || !window.SU_FIND.dateOk || window.SU_FIND.dateOk('mainoeuvre', [x.createdAt, x.updatedAt], QR)) && (!qq || x.name.toLowerCase().indexOf(qq) >= 0); });
      document.getElementById('lbL').innerHTML = l.length ? l.slice(0, 400).map(function (x) { return '<' + (own ? 'button type="button"' : 'div') + ' class="item" data-e="' + esc(x.id) + '"><span class="grow"><b>' + esc(x.name) + '</b><div class="small muted">' + esc(x.cat || 'À ranger') + '</div></span>' + (M ? '<b>' + a.fmt(x.price) + ' F</b>' : '') + '<span class="badge' + (x.active === false ? ' grey' : '') + '">' + (x.active === false ? 'Inactif' : 'Actif') + '</span></' + (own ? 'button' : 'div') + '>'; }).join('') : '<div class="empty">Aucune prestation.</div>';
      document.querySelectorAll('#lbC [data-c]').forEach(function (b) { b.onclick = function () { LB.cat = b.dataset.c; draw(); }; });
      if (own) document.querySelectorAll('#lbL [data-e]').forEach(function (b) { b.onclick = function () { laborEdit(L.filter(function (x) { return x.id === b.dataset.e; })[0]); }; });
    };
    document.getElementById('lbQ').oninput = function () { LB.q = this.value; draw(); };
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('lbQ', 'mainoeuvre', function () { draw(); });
    var n = document.getElementById('lbN'); if (n) n.onclick = function () { laborEdit(null); };
    a.sub(a.live('labor').onSnapshot(function (q) { L = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; L.push(x); }); L.sort(function (x, y) { return String(x.name).localeCompare(y.name); }); cache.labor = null; draw(); }, function () { document.getElementById('lbL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  }
  function laborEdit(x) {
    var a = A(), esc = a.esc, isNew = !x; x = x || { active: true };
    a.sheet('<h2>' + (isNew ? 'Nouvelle prestation' : 'Modifier la prestation') + '</h2><label class="field"><span>Nom de la prestation *</span><input class="input" id="eN" maxlength="120" value="' + esc(x.name || '') + '"></label>' +
      '<div class="grid2f"><label class="field"><span>Catégorie</span><select class="input" id="eC">' + CATS.map(function (c) { return '<option' + ((x.cat || 'À ranger') === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label><label class="field"><span>Prix HT (F)</span><input class="input" id="eP" type="number" inputmode="numeric" min="0" value="' + (x.price || '') + '"></label></div>' +
      '<label class="row small" style="gap:8px;margin:6px 0 10px"><input type="checkbox" id="eA"' + (x.active !== false ? ' checked' : '') + '> Active (proposée dans les réparations)</label><button class="btn full" id="eGo">Enregistrer</button>',
      function (el, close) {
        el.querySelector('#eGo').onclick = function () {
          var d = { name: el.querySelector('#eN').value.trim(), cat: el.querySelector('#eC').value, price: Math.round(+el.querySelector('#eP').value || 0), active: el.querySelector('#eA').checked, updatedAt: Date.now(), updatedBy: a.S.email };
          if (d.name.length < 2) return a.toast('Écrivez le nom de la prestation');
          (isNew ? a.db.collection('labor').add(d) : a.db.collection('labor').doc(x.id).update(d)).then(function () { cache.labor = null; close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  // ---------- Véhicules ----------
  function viewVehicles(openId) {
    var a = A(), esc = a.esc, q = '';
    a.shell('atelier', '<div class="stack">' + nav('vehicules') + '<div class="head"><div><h1>Véhicules</h1><div class="muted">Les véhicules des clients, avec leurs passages à l\'atelier.</div></div>' + (canWork() || money() ? '<button class="btn" id="veN">' + 'Ajouter un véhicule</button>' : '') + '</div>' +
      '<label class="search">' + a.I.search + '<input id="veQ" type="search" placeholder="Immatriculation, modèle, propriétaire, chauffeur" aria-label="Rechercher un véhicule"></label><div class="card" id="veL"><div class="empty">Chargement…</div></div></div>');
    var V = [], R = [], vpf = null;
    var draw = function () {
      var pass = {}, last = {}; R.forEach(function (r) { var k = r.vehicleId || plateN(r.plate); pass[k] = (pass[k] || 0) + 1; var d = r.dateIn || (r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : ''); if (!last[k] || d > last[k]) last[k] = d; });
      var qq = q.toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(qq) : null; if (QR) qq = ''; var l = V.filter(function (v) { if (!(!window.SU_FIND || !window.SU_FIND.dateOk || window.SU_FIND.dateOk('vehicules', [last[v.id], last[plateN(v.plate)], v.createdAt, v.updatedAt], QR))) return false; return !qq || (vpf ? vpf.hay({ mat: v.plate, mod: [v.brand, v.model].join(' '), pro: [v.clientName, v.phone].join(' '), chf: [v.driverName, v.driverPhone].join(' '), vin: v.vin }) : [v.plate, v.brand, v.model, v.clientName, v.phone, v.driverName, v.driverPhone, v.vin].join(' ')).toLowerCase().indexOf(qq) >= 0; });
      document.getElementById('veL').innerHTML = l.length ? '<div class="at-scroll"><table class="at-tb"><thead><tr><th>Immatriculation</th><th>Véhicule</th><th>Propriétaire</th><th class="r">Kilométrage</th><th class="r">Passages</th><th>Dernière visite</th></tr></thead><tbody>' + l.map(function (v) {
        return '<tr data-v="' + esc(v.id) + '" class="at-click"><td><span class="plate">' + esc(v.plate || v.id) + '</span></td><td>' + esc([v.brand, v.model].filter(Boolean).join(' ') + (v.year ? ' (' + v.year + ')' : '')) + '<div class="small muted">' + esc([v.fuel, v.engine].filter(Boolean).join(' · ')) + '</div></td><td>' + esc(v.clientName || '') + '<div class="small muted">' + esc(v.phone || '') + '</div>' + (v.driverName ? '<div class="small muted">Chauffeur : ' + esc(v.driverName + (v.driverPhone ? ' ' + v.driverPhone : '')) + '</div>' : '') + '</td><td class="r">' + (v.km ? a.fmt(v.km) + ' km' : '—') + '</td><td class="r">' + (pass[v.id] || 0) + '</td><td>' + (last[v.id] ? fr(last[v.id]) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty">Aucun véhicule.</div>';
      document.querySelectorAll('#veL [data-v]').forEach(function (t) { t.onclick = function () { vehicleSheet(V.filter(function (v) { return v.id === t.dataset.v; })[0], R); }; });
    };
    document.getElementById('veQ').oninput = function () { q = this.value; draw(); };
    /* Petit filtre avant d'écrire : matricule, modèle, propriétaire, chauffeur ou VIN. */
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('veQ', 'vehicules', function () { draw(); });
    vpf = window.SU_FIND ? window.SU_FIND.pageFilter('veQ', 'vehicules', [['tout', 'Tout'], ['mat', 'Matricule', 'Matricule (ex. AA 508 CV)'], ['mod', 'Modèle', 'Marque ou modèle'], ['pro', 'Propriétaire', 'Nom ou téléphone du propriétaire'], ['chf', 'Chauffeur', 'Nom ou téléphone du chauffeur'], ['vin', 'VIN', 'Numéro de châssis (VIN)']], function () { draw(); }) : null;
    var n = document.getElementById('veN'); if (n) n.onclick = function () { vehicleSheet(null, R); };
    var opened = false;
    var Voff = {}; /* les véhicules désactivés (vendus, offerts) ne sont pas dans la liste ; ils restent sur la fiche du client */
    a.sub(a.live('vehicles').onSnapshot(function (s) { V = []; Voff = {}; s.forEach(function (d) { var x = d.data(); x.id = d.id; if (x.off) Voff[x.id] = x; else V.push(x); }); V.sort(function (x, y) { return (y.updatedAt || 0) - (x.updatedAt || 0); }); cache.vehicles = null; draw();
      /* Ouvert depuis la recherche : la fiche du véhicule s'affiche tout de suite, avec ses passages. */
      if (openId && !opened) { var v = V.filter(function (x) { return x.id === openId; })[0] || Voff[openId]; if (v) { opened = true; setTimeout(function () { vehicleSheet(v, R); }, 600); } } }, function () { document.getElementById('veL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
    a.sub(a.db.collection('repairs').orderBy('createdAt', 'desc').limit(1000).onSnapshot(function (s) { R = []; s.forEach(function (d) { var x = d.data(); x.id = d.id; R.push(x); }); draw(); }, function () {}));
  }
  function vehicleSheet(v, R) {
    var a = A(), esc = a.esc, isNew = !v; v = v || {};
    var f = function (id, label, val, extra) { return '<label class="field"><span>' + label + '</span><input class="input" id="' + id + '" value="' + esc(val == null ? '' : val) + '"' + (extra || '') + '></label>'; };
    var hist = (R || []).filter(function (r) { return !isNew && (r.vehicleId === v.id || plateN(r.plate) === v.id); });
    a.sheet('<h2>' + (isNew ? 'Nouveau véhicule' : esc(v.plate || v.id)) + '</h2>' +
      '<div class="grid2f">' + f('wP', 'Immatriculation *', v.plate, ' maxlength="15" style="text-transform:uppercase"' + (isNew ? '' : ' disabled')) + f('wK', 'Kilométrage', v.km || '', ' type="number" inputmode="numeric"') + '</div>' +
      '<div class="grid2f">' + f('wB', 'Marque', v.brand, ' maxlength="30"') + f('wM', 'Modèle', v.model, ' maxlength="60"') + '</div>' +
      '<div class="grid2f">' + f('wY', 'Année', v.year || '', ' type="number" inputmode="numeric"') + '<label class="field"><span>Carburant</span><select class="input" id="wF">' + FUELS.map(function (x) { return '<option value="' + x + '"' + (x === (v.fuel || '') ? ' selected' : '') + '>' + (x || 'Non précisé') + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="grid2f">' + f('wV', 'Numéro de châssis (VIN)', v.vin, ' maxlength="17" style="text-transform:uppercase"') + f('wG', 'Motorisation', v.engine, ' maxlength="40"') + '</div>' +
      '<div class="at-sec">Propriétaire</div><div class="grid2f">' + f('wC', 'Nom *', v.clientName, ' maxlength="80"') + f('wT', 'Téléphone', v.phone, ' type="tel" maxlength="25"') + '</div>' +
      '<div class="at-sec">Chauffeur <span class="muted small">(s\'il conduit la voiture à la place du propriétaire)</span></div><div class="grid2f">' + f('wDn', 'Nom du chauffeur', v.driverName, ' maxlength="60"') + f('wDp', 'Téléphone du chauffeur', v.driverPhone, ' type="tel" maxlength="25"') + '</div>' +
      ((canWork() || money()) ? '<button class="btn full" id="wGo">Enregistrer</button>' : '') +
      (hist.length ? '<div class="card"><div class="card-h">Passages à l\'atelier <span class="muted small">' + hist.length + '</span></div><div class="list">' + hist.map(function (r) { return '<a class="item" href="#/atelier/' + esc(r.id) + '"><span class="grow"><b>' + esc(r.no || '') + '</b> · ' + fr(r.dateIn || new Date(r.createdAt || 0).toISOString().slice(0, 10)) + '<div class="small muted ellipsis">' + esc(r.complaint || r.works || '') + '</div></span><span class="badge st-' + stOf(r) + '">' + STL[stOf(r)] + '</span></a>'; }).join('') + '</div></div>' : '') +
      '<div id="wSv"></div>' + /* services faits par un ouvrier extérieur, avec les pièces changées (v989) */
      (!isNew && (canWork() || money()) && window.SU_CLIENTS && window.SU_CLIENTS.vehOff ? '<button class="btn ghost full" id="wOff">' + (v.off ? 'Réactiver ce véhicule' : 'Désactiver ce véhicule (vendu, offert…)') + '</button>' : '') +
      '<button class="btn ghost full" id="wOk">Fermer</button>',
      function (el, close) {
        if (!isNew && window.SU_SERVICES) window.SU_SERVICES.card(el.querySelector('#wSv'), { plate: v.plate || v.id, close: close });
        el.querySelector('#wOk').onclick = close;
        var wo = el.querySelector('#wOff'); if (wo) wo.onclick = function () { window.SU_CLIENTS.vehOff(v, function () { close(); }); }; /* par-dessus (règle du Retour, v956) */ el.querySelectorAll('a.item').forEach(function (l) { l.addEventListener('click', close); });
        var g = el.querySelector('#wGo'); if (g) g.onclick = function () {
          var $ = function (i) { return el.querySelector('#' + i).value.trim(); }, plate = (isNew ? $('wP') : (v.plate || v.id)).toUpperCase(), pk = plateN(plate), vin = $('wV').toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (pk.length < 4) return a.toast('Écrivez l\'immatriculation'); if ($('wC').length < 2) return a.toast('Écrivez le propriétaire'); if (vin && (vin.length < 7 || vin.length > 17)) return a.toast('Le VIN doit avoir de 7 à 17 lettres ou chiffres (ou laissez vide)');
          var d = clean({ plate: plate, brand: $('wB'), model: $('wM'), year: +$('wY') || '', fuel: el.querySelector('#wF').value, vin: vin, engine: $('wG'), km: +$('wK') || '', clientName: $('wC'), phone: $('wT'), clientKey: keyOf($('wT')), updatedAt: Date.now() });
          d.driverName = $('wDn'); d.driverPhone = $('wDp'); /* gardés même vides : on peut effacer le chauffeur */
          a.db.collection('vehicles').doc(pk).set(d, { merge: true }).then(function () { close(); a.toast('Véhicule enregistré'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  // ---------- Intervenants : les mécaniciens, électriciens et carrossiers ----------
  function viewMechs() {
    var a = A(), esc = a.esc, W = canWork() || a.S.owner, fl = 'tous';
    a.shell('atelier', '<div class="stack">' + nav('intervenants') + '<div class="head"><div><h1>Intervenants</h1><div class="muted">Les mécaniciens, électriciens et carrossiers de l\'atelier, avec l\'historique de leurs interventions.</div></div>' + (W ? '<button class="btn" id="mN">' + 'Ajouter un intervenant</button>' : '') + '</div>' +
      '<div class="chips" id="mF"><button class="chip on" data-f="tous">Tous</button><button class="chip" data-f="actif">Actifs</button><button class="chip" data-f="inactif">Inactifs</button></div><div class="card" id="mL"><div class="empty">Chargement…</div></div></div>');
    var Mx = [], R = [];
    var draw = function () {
      var rep = {}, lines = {}; R.forEach(function (r) { var seen = {}; if (r.lead && r.lead.name) { rep[r.lead.name] = (rep[r.lead.name] || 0) + 1; seen[r.lead.name] = 1; } partsOf(r).concat(laborOf(r)).forEach(function (x) { (x.mech || []).forEach(function (n) { lines[n] = (lines[n] || 0) + 1; if (!seen[n]) { rep[n] = (rep[n] || 0) + 1; seen[n] = 1; } }); }); });
      var l = Mx.filter(function (m) { return fl === 'tous' || (fl === 'actif' ? m.active !== false : m.active === false); });
      document.getElementById('mL').innerHTML = l.length ? '<div class="at-scroll"><table class="at-tb"><thead><tr><th>Intervenant</th><th>Téléphone</th><th class="r">Réparations</th><th class="r">Lignes réalisées</th><th>Statut</th></tr></thead><tbody>' + l.map(function (m) { return '<tr data-m="' + esc(m.id) + '"' + (W ? ' class="at-click"' : '') + '><td><b>' + esc(m.name) + '</b><div class="small muted">' + esc(m.specialty || 'Spécialité non précisée') + '</div></td><td>' + esc(m.phone || 'Non renseigné') + '</td><td class="r">' + (rep[m.name] || 0) + '</td><td class="r">' + (lines[m.name] || 0) + '</td><td><span class="badge' + (m.active === false ? ' grey' : '') + '">' + (m.active === false ? 'Inactif' : 'Actif') + '</span></td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty">Aucun intervenant. Ajoutez les mécaniciens de l\'atelier.</div>';
      if (W) document.querySelectorAll('#mL [data-m]').forEach(function (t) { t.onclick = function () { mechSheet(Mx.filter(function (m) { return m.id === t.dataset.m; })[0]); }; });
    };
    document.getElementById('mF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; fl = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('mN'); if (n) n.onclick = function () { mechSheet(null); };
    a.sub(a.live('mechanics').onSnapshot(function (s) { Mx = []; s.forEach(function (d) { var x = d.data(); x.id = d.id; Mx.push(x); }); Mx.sort(function (x, y) { return String(x.name).localeCompare(y.name); }); cache.mechanics = null; cache.mechList = Mx; draw(); }, function () { document.getElementById('mL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
    a.sub(a.db.collection('repairs').orderBy('createdAt', 'desc').limit(1000).onSnapshot(function (s) { R = []; s.forEach(function (d) { R.push(d.data()); }); draw(); }, function () {}));
  }
  function mechSheet(m) {
    var a = A(), esc = a.esc, isNew = !m; m = m || { active: true };
    a.sheet('<h2>' + (isNew ? 'Nouvel intervenant' : esc(m.name)) + '</h2><label class="field"><span>Nom complet *</span><input class="input" id="hN" maxlength="80" value="' + esc(m.name || '') + '"></label>' +
      '<div class="grid2f"><label class="field"><span>Téléphone</span><input class="input" id="hT" type="tel" maxlength="25" value="' + esc(m.phone || '') + '"></label><label class="field"><span>Spécialité</span><input class="input" id="hS" maxlength="60" placeholder="Mécanicien, électricien, carrossier…" value="' + esc(m.specialty || '') + '"></label></div>' +
      '<label class="field"><span>Son compte dans le logiciel (pour lui confier des voitures)</span><span id="hEw"><input class="input" id="hE" type="text" maxlength="120" placeholder="Son numéro (77 123 45 67) ou son e-mail" value="' + esc(pId(m.email)) + '"></span></label>' +
      '<label class="field"><span>Notes</span><textarea class="input" id="hO" rows="2" maxlength="500" style="height:auto;padding:10px 12px">' + esc(m.notes || '') + '</textarea></label>' +
      '<label class="row small" style="gap:8px;margin:6px 0 10px"><input type="checkbox" id="hA"' + (m.active !== false ? ' checked' : '') + '> Actif — proposé lors de la saisie des réparations</label><button class="btn full" id="hGo">Enregistrer</button>',
      function (el, close) {
        /* Le gérant choisit le compte dans la liste de l'équipe (sinon, il écrit le numéro : il est mis au bon format). */
        a.db.collection('staff').get().then(function (q) {
          var o = [], cur = m.email || '', has = false; q.forEach(function (d) { var x = d.data(); if (x.email) { o.push(x); if (x.email === cur) has = true; } });
          if (!o.length) return;
          o.sort(function (x, y) { return String(x.name || x.email).localeCompare(String(y.name || y.email)); });
          var w = el.querySelector('#hEw'); if (!w) return;
          var opt = function (x) { return '<option value="' + esc(x.email) + '"' + (x.email === cur ? ' selected' : '') + '>' + esc((x.name ? x.name + ' · ' : '') + pId(x.email)) + '</option>'; };
          var at = o.filter(function (x) { return x.role === 'ouvrier' || x.role === 'atelier'; }), au = o.filter(function (x) { return at.indexOf(x) < 0; });
          w.innerHTML = '<select class="input" id="hE"><option value="">Pas de compte</option>' + (at.length ? '<optgroup label="Atelier (ouvriers et chef d\'atelier)">' + at.map(opt).join('') + '</optgroup>' : '') + (au.length ? '<optgroup label="Autres personnes de l\'équipe">' + au.map(opt).join('') + '</optgroup>' : '') + (cur && !has ? '<option value="' + esc(cur) + '" selected>' + esc(pId(cur)) + ' (plus dans l\'équipe)</option>' : '') + '</select>';
          w.querySelector('#hE').onchange = function () { var n = el.querySelector('#hN'), x = o.filter(function (s) { return s.email === this.value; }, this)[0]; if (x && x.name && !n.value.trim()) n.value = x.name; };
        }).catch(function () {});
        el.querySelector('#hGo').onclick = function () {
          var raw = el.querySelector('#hE').value.trim(), acct = !raw ? '' : raw.indexOf('@') >= 0 ? raw.toLowerCase() : raw.charAt(0) === '+' && raw.replace(/\D/g, '').length >= 8 ? '+' + raw.replace(/\D/g, '') : (a.phoneId ? a.phoneId(raw) : '');
          if (raw && !acct) return a.toast('Écrivez son numéro (77 123 45 67) ou son e-mail');
          var d = { email: acct, name: el.querySelector('#hN').value.trim(), phone: el.querySelector('#hT').value.trim(), specialty: el.querySelector('#hS').value.trim(), notes: el.querySelector('#hO').value.trim(), active: el.querySelector('#hA').checked, updatedAt: Date.now(), updatedBy: a.S.email };
          if (d.name.length < 2) return a.toast('Écrivez le nom');
          /* Jamais de doublon : même numéro de téléphone, même compte ou même nom = la même personne. */
          var nine = function (v) { return String(v || '').replace(/\D/g, '').slice(-9); }, nm = function (v) { return String(v || '').toUpperCase().replace(/[^A-Z]/g, ''); };
          var twin = (cache.mechList || []).filter(function (o) { return o.id !== m.id && ((nine(d.phone) && (nine(o.phone) === nine(d.phone) || nine(o.email) === nine(d.phone))) || (d.email && (o.email === d.email || nine(o.phone) === nine(d.email))) || nm(o.name) === nm(d.name)); })[0];
          if (twin) return a.toast(twin.name + ' existe déjà dans la liste : ouvrez sa fiche pour la modifier');
          (isNew ? a.db.collection('mechanics').add(d) : a.db.collection('mechanics').doc(m.id).update(d)).then(function () { cache.mechanics = null; close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  // ---------- Vente de services : facturer des prestations sans ouvrir de réparation ----------
  function viewServiceSale() {
    var a = A(), esc = a.esc, CO = companies(), st = { co: 'SA', lines: [], client: null, cat: '', q: '' }, L = [], clients = [];
    a.shell('atelier', '<div class="stack">' + nav('vente') + '<div class="head"><div><h1>Vente de services</h1><div class="muted">Choisissez le client et les prestations : la facture est émise et encaissée à l\'enregistrement.</div></div><a class="btn ghost" href="#/atelier/factures">Factures de services</a></div>' +
      '<div class="at-grid"><div class="stack"><div class="card"><div class="card-h">Client</div><div style="padding:0 14px 12px"><label class="field"><span>Client *</span><input class="input" id="vC" list="vCL" placeholder="Rechercher par nom ou téléphone"><datalist id="vCL"></datalist></label><div class="grid2f"><label class="field"><span>Téléphone</span><input class="input" id="vT" type="tel" maxlength="25"></label><label class="field"><span>Véhicule (facultatif)</span><input class="input" id="vP" maxlength="15" style="text-transform:uppercase" placeholder="Immatriculation"></label></div><div id="vTw" hidden></div></div></div>' +
      '<div class="card"><div class="card-h">Prestations</div><div style="padding:0 14px"><div class="chips" data-liste="1" id="vK"></div><label class="search">' + a.I.search + '<input id="vQ" type="search" placeholder="Chercher une prestation" aria-label="Chercher une prestation"></label></div><div class="list at-pick" id="vL"><div class="empty">Chargement…</div></div>' +
      '<div style="padding:8px 14px"><button class="btn sm ghost" id="vNew">Autre prestation (hors liste)</button></div></div>' +
      '<div class="card"><div class="card-h">Lignes de la vente</div><div id="vS"></div></div></div>' +
      '<div class="stack"><div class="card"><div class="card-h">Récapitulatif</div><div style="padding:0 14px 14px"><div class="field"><span>Société qui facture</span><div class="seg" id="vCo">' + Object.keys(CO).map(function (k) { return '<button type="button" data-co="' + k + '"' + (k === 'SA' ? ' class="on"' : '') + '><b>' + k + '</b> ' + esc(CO[k].name) + '</button>'; }).join('') + '</div></div><div class="list" id="vR"></div>' + payFields(0) + '<button class="btn full" id="vGo">Encaisser</button><button class="btn ghost full" id="vClr">Vider la vente</button></div></div></div></div></div>');
    var $ = function (i) { return document.getElementById(i); };
    var tot = function () { var ht = st.lines.reduce(function (t, x) { return t + Math.round(x.qty * x.price); }, 0), rate = CO[st.co].tva, tva = Math.round(ht * rate / 100); return { ht: ht, rate: rate, tva: tva, total: ht + tva }; };
    var drawLines = function () {
      $('vS').innerHTML = st.lines.length ? '<div class="at-scroll"><table class="at-tb"><thead><tr><th>Désignation</th><th class="r">Quantité</th><th class="r">Prix unitaire HT</th><th class="r">Montant HT</th><th></th></tr></thead><tbody>' + st.lines.map(function (x, i) { return '<tr><td>' + esc(x.name) + '</td><td class="r"><input class="input" style="width:70px" type="number" min="0" step="any" value="' + x.qty + '" data-q="' + i + '" aria-label="Quantité"></td><td class="r"><input class="input" style="width:110px" type="number" min="0" value="' + x.price + '" data-p="' + i + '" aria-label="Prix"></td><td class="r"><b>' + a.fmt(Math.round(x.qty * x.price)) + '</b></td><td><button class="icon-btn btn-retirer" data-x="' + i + '" aria-label="Retirer">Retirer</button></td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty">Aucune prestation. Touchez une prestation du catalogue pour l\'ajouter à la vente.</div>';
      var t = tot(); $('vR').innerHTML = '<div class="item"><span class="grow">Prestations HT</span><span>' + a.fmt(t.ht) + ' F</span></div><div class="item"><span class="grow">TVA</span><span>' + (t.rate ? t.rate + ' % · ' + a.fmt(t.tva) + ' F' : 'Sans TVA') + '</span></div><div class="item"><b class="grow">Total TTC</b><b style="font-size:20px">' + a.fmt(t.total) + ' F</b></div>';
      $('iP').value = t.total; $('iP').max = t.total; $('iP').oninput();
      document.querySelectorAll('#vS [data-q]').forEach(function (i) { i.onchange = function () { st.lines[+i.dataset.q].qty = parseFloat(i.value) || 0; drawLines(); }; });
      document.querySelectorAll('#vS [data-p]').forEach(function (i) { i.onchange = function () { st.lines[+i.dataset.p].price = Math.round(+i.value || 0); drawLines(); }; });
      document.querySelectorAll('#vS [data-x]').forEach(function (b) { b.onclick = function () { st.lines.splice(+b.dataset.x, 1); drawLines(); }; });
    };
    var drawCat = function () {
      var cnt = {}; L.forEach(function (x) { cnt[x.cat || 'À ranger'] = (cnt[x.cat || 'À ranger'] || 0) + 1; });
      $('vK').innerHTML = '<button class="chip' + (!st.cat ? ' on' : '') + '" data-c="">Toutes les prestations</button>' + CATS.filter(function (c) { return cnt[c]; }).map(function (c) { return '<button class="chip' + (st.cat === c ? ' on' : '') + '" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('');
      var qq = st.q.toLowerCase(), l = L.filter(function (x) { return (!st.cat || (x.cat || 'À ranger') === st.cat) && (!qq || x.name.toLowerCase().indexOf(qq) >= 0); }).slice(0, 80);
      $('vL').innerHTML = l.length ? l.map(function (x) { return '<button type="button" class="item" data-l="' + esc(x.id) + '"><span class="grow">' + esc(x.name) + '<div class="small muted">' + esc(x.cat || '') + '</div></span><b>' + a.fmt(x.price) + ' F</b></button>'; }).join('') : '<div class="empty">Aucune prestation.</div>';
      document.querySelectorAll('#vK [data-c]').forEach(function (b) { b.onclick = function () { st.cat = b.dataset.c; drawCat(); }; });
      document.querySelectorAll('#vL [data-l]').forEach(function (b) { b.onclick = function () { var x = L.filter(function (y) { return y.id === b.dataset.l; })[0]; st.lines.push({ lid: x.id, name: x.name, cat: x.cat || '', qty: 1, price: x.price || 0 }); drawLines(); }; });
    };
    var payEl = document.querySelector('.at-grid'); payEl._rk = function () { return keyOf($('vT').value); }; payBind(payEl, 0, a);
    $('vQ').oninput = function () { st.q = this.value; drawCat(); };
    $('vCo').onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; st.co = b.dataset.co; this.querySelectorAll('[data-co]').forEach(function (x) { x.classList.toggle('on', x === b); }); drawLines(); };
    $('vNew').onclick = function () { a.sheet('<h2>Nouvelle prestation</h2><label class="field"><span>Désignation</span><input class="input" id="zN" maxlength="120"></label><label class="field"><span>Prix HT (F)</span><input class="input" id="zP" type="number" min="0"></label><button class="btn full" id="zGo">Ajouter à la vente</button>', function (el, close) { el.querySelector('#zGo').onclick = function () { var n = el.querySelector('#zN').value.trim(); if (n.length < 2) return a.toast('Écrivez la prestation'); st.lines.push({ name: n, qty: 1, price: Math.round(+el.querySelector('#zP').value || 0) }); close(); drawLines(); }; }); };
    $('vClr').onclick = function () { st.lines = []; drawLines(); };
    list('clients').then(function (l) { clients = l; if (!$('vCL')) return; /* page déjà quittée */ $('vCL').innerHTML = l.slice(0, 3000).map(function (c) { return '<option value="' + esc(c.name || '') + '">' + esc(c.phone || '') + '</option>'; }).join(''); });
    $('vC').onchange = function () { var v = this.value.trim(), c = clients.filter(function (y) { return y.name === v; })[0]; if (c && !$('vT').value) $('vT').value = c.phone || ''; if (c && clients.filter(function (y) { return y.name === v; }).length === 1) vK = { id: c.id, n: v, t: $('vT').value.trim() }; if (TW) TW.see(); };
    /* « Est-ce le même client ? » (v995) */
    var vK = null, vSame = function () { return !!vK && $('vC').value.trim() === vK.n && $('vT').value.trim() === vK.t; }; /* vK : la fiche choisie */
    var CX = window.SU_CLIENTS || {}, TW = CX.twinWire ? CX.twinWire($('vTw'), { read: function () { var n = $('vC').value.trim(); if (vSame()) return null; return n ? { name: n, phone: $('vT').value, co: !!(CX.catOf && CX.catOf({ name: n }) === 'entreprise') } : null; }, use: function (c) { $('vC').value = CX.personOf(c) || c.name || ''; $('vT').value = c.phone || c.waPhone || ''; vK = { id: c.id, n: $('vC').value.trim(), t: $('vT').value.trim() }; TW.now(); } }) : null;
    if (TW) ['vC', 'vT'].forEach(function (i) { $(i).addEventListener('input', TW.see); });
    labors().then(function (l) { L = l; if ($('vK')) drawCat(); });
    drawLines();
    $('vGo').onclick = function () {
      var name = $('vC').value.trim(), phone = $('vT').value.trim(), t = tot(); if (name.length < 2) return a.toast('Choisissez le client'); if (!st.lines.length || !(t.total > 0)) return a.toast('Ajoutez au moins une prestation');
      var twq = TW ? TW.ok() : ''; if (twq) return a.toast(twq); var p = payRead(payEl, t.total, a); if (!p) return; var ck = vSame() && /-[ep]$/.test(vK.id) ? vK.id : (TW && TW.key()) || keyOf(phone);
      if (p.left > 0 && ck.length < 11) return a.toast('Pour laisser un reste à payer, il faut le téléphone du client');
      var btn = this, C = CO[st.co], rec = payEl._rb ? payEl._rb.get() : {}, PI = []; btn.disabled = true;
      window.SU_NEXTNO(C.prefix, 'fac-' + C.sigle + '-' + new Date().getFullYear()).then(function (no) {
        var pay = p.left > 0 || p.m === 'plus' || p.m === 'virement' ? 'credit' : p.m;
        var sale = { no: no, items: st.lines.map(function (x) { return { pid: '', name: x.name, ref: '', unit: 'service', qty: x.qty, price: x.price, kind: 'mo', cat: x.cat || '' }; }), total: t.total, sub: { ht: t.ht, tva: t.tva, rate: t.rate }, company: C.sigle, acct: window.SU_ACCT ? window.SU_ACCT.co(C.sigle, 'auto') : '', act: 'auto', pay: pay, received: p.paid, change: 0, site: (window.SU_STOCK && window.SU_STOCK.SITES[0]) || 'Cité Keur Gorgui', by: a.S.email, byName: a.myName(), status: 'validee', day: today(), at: a.TS(), source: 'service', plate: $('vP').value.trim().toUpperCase(), client: { name: name, phone: phone } };
        if (p.cheque) sale.cheque = p.cheque; if (p.split && pay === 'credit') sale.split = p.split; if (pay === 'credit') { sale.due = t.total; sale.paid = 0; } if (ck.length >= 11) sale.clientKey = ck;
        var b = a.db.batch(), ref = a.db.collection('sales').doc(); b.set(ref, sale);
        if (pay === 'credit' && p.paid > 0) (p.split || [{ m: p.m, a: p.paid }]).forEach(function (l) { var pr = a.db.collection('payments').doc(); PI.push({ id: pr.id, m: l.m }); b.set(pr, clean({ saleId: ref.id, saleNo: no, clientKey: ck, clientName: name, amount: l.a, mode: l.m, detail: l.d, cheque: p.cheque, act: 'auto', by: a.S.email, byName: a.myName(), at: a.TS() })); });
        return b.commit().then(function () { if (window.SU_PREUVE) { window.SU_PREUVE.send({ sale: ref.id, pays: PI, rec: rec }); payEl._rnew(); } if (ck.length >= 11 && window.SU_SAVECLIENT) { window.SU_SAVECLIENT(a.db, ck, Object.assign({ name: name, phone: phone }, TW && /-[ep]$/.test(ck) ? TW.extra() : {})); if (TW) TW.link(ck); } a.log(p.left > 0 ? 'vente' : 'argent', a.myName() + ' : vente de services ' + no + ' · ' + a.fmt(t.total) + ' F (' + name + ')'); return Object.assign({ id: ref.id }, sale); });
      }).then(function (s) { a.toast('Facture ' + s.no + ' encaissée'); st.lines = []; drawLines(); $('vC').value = ''; $('vT').value = ''; $('vP').value = ''; btn.disabled = false; serviceInvoice(s); })
        .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
    };
  }
  function serviceInvoice(s) {
    var a = A(), D = window.SU_DOCS, CO = companies()[s.company || 'SA'] || companies().SA, sub = s.sub || {};
    var make = function () { return D.invoice({ no: s.no, date: s.at && s.at.toDate ? s.at.toDate() : new Date(), company: CO, tva: sub.rate ? { rate: sub.rate, amount: sub.tva, ht: sub.ht } : null, client: { name: (s.client && s.client.name) || 'Client', phone: (s.client && s.client.phone) || '' }, info: s.plate ? ['Véhicule ' + s.plate] : [], sections: [{ title: 'Prestations', rows: s.items.map(function (x) { return [x.name, a.qty(x.qty) + ' × ' + a.fmt(x.price), Math.round(x.qty * x.price), x.cat || '']; }) }], total: s.total, paid: s.pay === 'credit' ? (s.received || 0) : s.total, mode: MODES[s.pay] || '', left: s.pay === 'credit' ? Math.max(0, s.total - (s.received || 0)) : 0, previous: [] }); };
    var fname = 'Facture-' + s.no + '.pdf';
    a.sheet('<h2>Facture ' + a.esc(s.no) + '</h2><div class="card list"><div class="item"><span class="grow muted">Client</span><b>' + a.esc((s.client && s.client.name) || '') + '</b></div><div class="item"><span class="grow muted">Émise par</span><span>' + a.esc(CO.sigle + ' · ' + CO.name) + '</span></div><div class="item"><b class="grow">Total TTC</b><b>' + a.fmt(s.total) + ' F</b></div></div>' + (window.SU_FIND ? window.SU_FIND.docBar(null, window.SU_FIND.canCancel && window.SU_FIND.canCancel(s)) : '<button class="btn full wa" id="sW">Envoyer la facture en PDF par WhatsApp</button><button class="btn ghost full" id="sD">Télécharger le PDF</button>'),
      function (el, close) {
        /* 5e touche « Annuler » (motif obligatoire), demande du propriétaire, 13/12/2026. */
        if (window.SU_FIND) return window.SU_FIND.bindDocBar(el, make, fname, 'Bonjour ' + ((s.client && s.client.name) || '') + ', voici votre facture ' + s.no + ' (' + a.fmt(s.total) + ' F).\n' + CO.name, (s.client && s.client.phone) || '', function () { window.SU_FIND.cancelInv(s, function () { close(); }); }); /* par-dessus (règle du Retour, v956) */
        el.querySelector('#sW').onclick = function () { D.busy(this, make).then(function (b) { if (b) D.share(b, fname, 'Bonjour ' + ((s.client && s.client.name) || '') + ', voici votre facture ' + s.no + ' (' + a.fmt(s.total) + ' F).\n' + CO.name, (s.client && s.client.phone) || ''); }); };
        el.querySelector('#sD').onclick = function () { D.busy(this, make).then(function (b) { if (b) D.saveBlob(b, fname); }); };
      });
  }
  function viewServiceInvoices() {
    var a = A(), esc = a.esc, per = 'tout', from = '', to = '', q = '', fpf = null;
    a.shell('atelier', '<div class="stack">' + nav('factures') + '<div class="head"><div><h1>Factures de services</h1><div class="muted">Les ventes de prestations encaissées depuis « Vente de services ».</div></div><a class="btn" href="#/atelier/vente">' + 'Nouvelle vente</a></div>' +
      '<div class="chips" id="fP"><button class="chip on" data-p="tout">Toutes les dates</button><button class="chip" data-p="0">Aujourd\'hui</button><button class="chip" data-p="1">Hier</button><button class="chip" data-p="2">Avant-hier</button><button class="chip" data-p="perso">Choisir des dates</button></div>' +
      '<div class="grid2f" id="fDt" hidden><label class="field"><span>Du</span><input class="input" type="date" id="fA"></label><label class="field"><span>Au</span><input class="input" type="date" id="fB"></label></div>' +
      '<label class="search">' + a.I.search + '<input id="fQ" type="search" placeholder="Numéro, client, vendeur" aria-label="Rechercher une facture"></label><div class="card" id="fL"><div class="empty">Chargement…</div></div></div>');
    var S = [];
    var draw = function () {
      var t = today(), lo = '', hi = ''; if (per === 'perso') { lo = from; hi = to; } else if (per !== 'tout') { lo = hi = addDays(t, -(+per)); }
      var qq = q.toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(qq) : null; if (QR) qq = ''; var l = S.filter(function (s) { return (!QR || window.SU_FIND.inR(QR, s.day)) && (!lo || s.day >= lo) && (!hi || s.day <= hi) && (!qq || (fpf ? fpf.hay({ no: s.no, cli: [s.client && s.client.name, s.client && s.client.phone].join(' '), ven: s.byName }) : [s.no, s.client && s.client.name, s.byName].join(' ')).toLowerCase().indexOf(qq) >= 0); });
      document.getElementById('fL').innerHTML = l.length ? '<div class="at-scroll"><table class="at-tb"><thead><tr><th>Facture</th><th>Client</th><th>Caissier</th><th class="r">Montant TTC</th><th>Statut</th></tr></thead><tbody>' + l.map(function (s) { return '<tr class="at-click" data-s="' + esc(s.id) + '"><td><b>' + esc(s.no) + '</b><div class="small muted">' + fr(s.day) + ' · ' + esc(s.company || 'SA') + '</div></td><td>' + esc((s.client && s.client.name) || '') + '</td><td>' + esc(s.byName || '') + '</td><td class="r"><b>' + a.fmt(s.total) + ' F</b></td><td>' + (s.status !== 'annulee' && s.pay === 'credit' ? window.SU_CRED.html(s, 'badge') : '<span class="badge' + (s.status === 'annulee' ? ' grey' : '') + '">' + (s.status === 'annulee' ? 'Annulée' : 'Payée · ' + (MODES[s.pay] || s.pay)) + '</span>') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty">Aucune facture de services.</div>';
      window.SU_CRED.mark(document.getElementById('fL'));
      document.querySelectorAll('#fL [data-s]').forEach(function (r) { r.onclick = function () { serviceInvoice(S.filter(function (s) { return s.id === r.dataset.s; })[0]); }; });
    };
    document.getElementById('fP').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; per = b.dataset.p; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); document.getElementById('fDt').hidden = per !== 'perso'; draw(); };
    document.getElementById('fA').onchange = function () { from = this.value; draw(); }; document.getElementById('fB').onchange = function () { to = this.value; draw(); };
    document.getElementById('fQ').oninput = function () { q = this.value; draw(); };
    /* Petit filtre avant d'écrire : numéro, client ou vendeur. */
    fpf = window.SU_FIND ? window.SU_FIND.pageFilter('fQ', 'factserv', [['tout', 'Tout'], ['no', 'Numéro', 'Numéro de facture'], ['cli', 'Client', 'Nom ou téléphone du client'], ['ven', 'Vendeur', 'Nom du vendeur']], function () { draw(); }) : null;
    a.sub(a.db.collection('sales').where('source', '==', 'service').onSnapshot(function (r) { S = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; S.push(x); }); S.sort(function (x, y) { return (y.day + (y.no || '')).localeCompare(x.day + (x.no || '')); }); draw(); }, function () { document.getElementById('fL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  }
})();
