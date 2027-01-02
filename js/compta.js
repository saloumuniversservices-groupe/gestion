/* Gestion SU — Comptabilité (plan SYSCOHADA révisé), calculée automatiquement à partir des opérations.
   Rien n'est saisi à la main : ventes, commandes payées, paiements, retours, achats, paiements fournisseurs et dépenses. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var ACC = {
    '401': 'Fournisseurs', '411': 'Clients', '521': 'Banque', '5221': 'Wave', '5222': 'Orange Money', '571': 'Caisse (espèces)', '4718': 'Biens reçus en paiement (à classer)', '4191': 'Clients, avances et avoirs à utiliser',
    '601': 'Achats de marchandises', '602': 'Achats de matières (aliment, intrants)', '605': 'Autres achats (eau, électricité, carburant, fournitures)', '621': 'Sous-traitance (ouvriers extérieurs)',
    '622': 'Locations (loyer)', '624': 'Entretien et réparations', '627': 'Publicité', '628': 'Télécommunications', '631': 'Frais bancaires et mobile money',
    '641': 'Impôts et taxes', '658': 'Charges diverses', '661': 'Rémunérations du personnel',
    '701': 'Ventes de marchandises (pièces, produits)', '7061': 'Main d\'œuvre atelier', '7062': 'Diagnostic', '706': 'Services vendus (transport, autres)', '7071': 'Frais de livraison facturés'
  };
  if (window.SU_CORP) Object.keys(window.SU_CORP.ACC).forEach(function (k) { ACC[k] = window.SU_CORP.ACC[k]; });
  ACC['162'] = 'Emprunts auprès des banques'; ACC['671'] = 'Intérêts des emprunts'; ACC['274'] = 'Prêts et avances accordés'; ACC['6013'] = 'Achats et frais des véhicules à revendre'; ACC['7013'] = 'Ventes de véhicules'; ACC['4113'] = 'Clients, véhicules vendus';
  if (window.SU_PAY) Object.keys(window.SU_PAY.ACC).forEach(function (k) { ACC[k] = window.SU_PAY.ACC[k]; });
  var TRESO = { especes: '571', wave: '5221', om: '5222', virement: '521', cheque: '521', livraison: '571', echange: '4718', avoir: '4191' }; /* avoir : avoir du client dépensé sur une autre facture (v934), + et − dans le même compte */ /* échange : bien reçu (véhicule, terrain…), à classer */
  var EXPACC = { loyer: '622', salaires: '661', carburant: '605', electricite: '605', telephone: '628', entretien: '624', semences: '602', engrais: '602', traitements: '602', journaliers: '661', aliment: '602', taxes: '641', banque: '631', fournitures: '605', publicite: '627', autres: '658', 'Ouvrier extérieur': '621', 'Pièces pour un service': '601' };
  var JNL = { VT: 'Ventes', AC: 'Achats', CA: 'Trésorerie', OD: 'Opérations diverses' };
  function A() { return window.SU; }
  function ymd(d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d); }

  var cur = 'tout';
  function actCat(cat) { return window.SU_ACT(cat); }
  window.SU_VIEWS.compta = function (arg) {
    var a = A(), esc = a.esc, tab = arg || 'resume', m0 = ymd(new Date()).slice(0, 7);
    if (!a.can(['comptable'])) { a.shell('compta', '<div class="card"><div class="empty">Réservé au gérant, à l\'entreprise et au comptable.</div></div>'); return; }
    a.shell('compta', '<div class="stack"><div class="head"><div><h1>Comptabilité</h1><div class="muted">Plan SYSCOHADA · une comptabilité par activité, remplie toute seule par les ventes, factures, achats, paiements et dépenses.</div></div>' +
      '<div class="row"><label class="small muted">Période <select class="input sm-input" id="kP"><option value="m">Mois</option><option value="y">Année</option></select></label><input class="input sm-input" type="month" id="kM" value="' + m0 + '"><button class="btn ghost sm" id="kCsv">Exporter</button></div></div>' +
      '<div class="chips" id="kT">' + [['resume', 'Résumé'], ['journal', 'Journal'], ['grandlivre', 'Grand livre'], ['balance', 'Balance']].map(function (t) { return '<a class="chip' + (tab === t[0] ? ' on' : '') + '" href="#/compta/' + t[0] + '" style="display:inline-flex;align-items:center;text-decoration:none">' + t[1] + '</a>'; }).join('') + '</div>' +
      '<div class="chips" data-liste="1" aria-label="Activité" id="kA">' + [['tout', 'Toute l\'entreprise']].concat(Object.keys(SU_ACTS).map(function (k) { return [k, SU_ACTS[k]]; })).map(function (c) { return '<button class="chip' + (cur === c[0] ? ' on' : '') + '" data-a="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<div id="kOut"><div class="card"><div class="empty">Calcul…</div></div></div></div>');
    var entries = [];
    var load = function () {
      var mv = document.getElementById('kM').value || m0, per = document.getElementById('kP').value;
      var start = per === 'y' ? mv.slice(0, 4) + '-01-01' : mv + '-01', end = per === 'y' ? mv.slice(0, 4) + '-12-31' : mv + '-31';
      var t0 = new Date(start + 'T00:00:00Z').getTime(), t1 = new Date(end + 'T23:59:59Z').getTime() + 86400000;
      var T0 = firebase.firestore.Timestamp.fromMillis(t0), T1 = firebase.firestore.Timestamp.fromMillis(t1);
      var inDay = function (d) { return d >= start && d <= end; };
      document.getElementById('kOut').innerHTML = '<div class="card"><div class="empty">Calcul…</div></div>';
      var db = a.db, safe = function (p) { return p.catch(function () { return { forEach: function () {} }; }); };
      Promise.all([
        safe(db.collection('sales').where('day', '>=', start).where('day', '<=', end).get()),
        safe(db.collection('orders').orderBy('createdAt', 'desc').limit(1000).get()),
        safe(db.collection('payments').where('at', '>=', T0).where('at', '<', T1).get()),
        safe(db.collection('returns').where('at', '>=', T0).where('at', '<', T1).get()),
        safe(db.collection('purchases').orderBy('createdAt', 'desc').limit(1000).get()),
        safe(db.collection('supplierPayments').where('at', '>=', T0).where('at', '<', T1).get()),
        safe(db.collection('expenses').where('date', '>=', start).where('date', '<=', end).get()),
        safe(SU_DATA.products.get()),
        safe(db.collection('sales').where('pay', '==', 'credit').get()),
        window.SU_CORP ? window.SU_CORP.load() : null,
        window.SU_PAY ? window.SU_PAY.load() : null,
        window.SU_RESALE ? window.SU_RESALE.load() : null,
        window.SU_LOANS ? window.SU_LOANS.load() : null,
        window.SU_TROC ? window.SU_TROC.load().catch(function () { return []; }) : null
      ]).then(function (r) {
        entries = [];
        var pcat = {}; r[7].forEach(function (d) { pcat[d.id] = d.data().cat; });
        var itemAct = function (i, s) { var c = i.cat || pcat[i.pid]; if (c) return actCat(c); if (s && s.source === 'atelier') return 'auto'; return i.pid ? 'commun' : 'commun'; };
        var itemAcc = function (i) { if (i.pid) return '701'; if (i.kind === 'mo' || /^Main d/.test(i.name || '')) return '7061'; if (i.kind === 'diag' || /^Diagnostic/.test(i.name || '')) return '7062'; return '706'; };
        var saleAct = {}; r[8].forEach(function (d) { var s = d.data(); saleAct[d.id] = s.act || (s.source === 'atelier' ? 'auto' : SU_ACT_OF((s.items || []).map(function (i) { return Object.assign({}, i, { cat: i.cat || pcat[i.pid] }); }))); });
        var E = function (date, j, piece, label, lines, act) { entries.push({ date: date, j: j, piece: piece, label: label, lines: lines, act: act || 'commun' }); };
        r[0].forEach(function (d) {
          var s = d.data(); if (s.status === 'annulee') return;
          // Une vente peut mêler les activités : une écriture par activité, recettes rangées par compte.
          var g = {}, sumAll = 0;
          (s.items || []).forEach(function (i) { var v = Math.round(i.qty * i.price), k = itemAct(i, s), acc = itemAcc(i); g[k] = g[k] || {}; g[k][acc] = (g[k][acc] || 0) + v; sumAll += v; });
          var ks = Object.keys(g); if (!ks.length) { ks = ['commun']; g.commun = { '701': 0 }; }
          var diff = (s.total || 0) - sumAll; var k0 = ks[0], a0 = Object.keys(g[k0])[0]; g[k0][a0] += diff;
          ks.forEach(function (k) {
            var tot = Object.keys(g[k]).reduce(function (t, acc) { return t + g[k][acc]; }, 0); if (!tot) return;
            var lines = [{ acc: s.pay === 'credit' ? '411' : (TRESO[s.pay] || '571'), d: tot, c: 0 }];
            Object.keys(g[k]).forEach(function (acc) { if (g[k][acc]) lines.push({ acc: acc, d: 0, c: g[k][acc] }); });
            E(s.day, 'VT', s.no, (s.source === 'atelier' ? 'Facture atelier ' : 'Vente ') + s.no + (s.client && s.client.name ? ' · ' + s.client.name : ''), lines, k);
          });
        });
        r[1].forEach(function (d) {
          var o = d.data(); if (o.status !== 'payee' || !o.paidAt) return;
          var day = ymd(new Date(o.paidAt)); if (!inDay(day)) return;
          var amt = o.paidAmount || o.total || 0, fee = Math.min(o.fee || 0, amt), lines = [{ acc: TRESO[o.paidWith] || '571', d: amt, c: 0 }, { acc: o.cat === 'transport' ? '706' : '701', d: 0, c: amt - fee }];
          if (fee) lines.push({ acc: '7071', d: 0, c: fee });
          E(day, 'VT', o.no, 'Commande site ' + o.no + ' · ' + o.name, lines, actCat(o.cat));
        });
        var XS = {}; r[8].forEach(function (d) { if (d.data().status === 'annulee') XS[d.id] = 1; }); /* facture annulée : ses paiements ne comptent plus */
        r[2].forEach(function (d) { var p = d.data(), t = a.toDate(p.at); if (!t || (p.saleId && XS[p.saleId])) return;
          /* Avance d'un client (v1007) : elle attend au 4191 (avances reçues), jusqu'à la facture ou jusqu'à ce qu'elle soit rendue. Annulée, ou utilisée sur une facture annulée ensuite : rien. */
          if (p.avc || p.avcOf) { if (p.off || (p.toSale && XS[p.toSale])) return; var tA = TRESO[p.mode] || '571', mA = Math.abs(+p.amount || 0), bk = p.toBien && +p.amount > 0; /* bk : la vente du bien est annulée, l'avance revient au client (v1036) */ E(ymd(t), 'CA', p.avNo || 'AVANCE', (p.avc ? 'Avance reçue de ' : p.rendA ? 'Avance rendue à ' : bk ? 'Avance revenue, ' + (p.toBienNo || '') + ' · ' : 'Avance utilisée, ' + (p.toSaleNo || p.toBienNo || '') + ' · ') + (p.clientName || 'client'), p.avc || bk ? [{ acc: tA, d: mA, c: 0 }, { acc: '4191', d: 0, c: mA }] : [{ acc: '4191', d: mA, c: 0 }, { acc: tA, d: 0, c: mA }], p.act || (p.co === 'SUNUS' || p.bank === 'cbao' ? 'suns' : 'auto')); return; }
          if (p.rend) { E(ymd(t), 'CA', p.saleNo, 'Argent rendu au client ' + (p.clientName || '') + ' · ' + p.saleNo, [{ acc: '411', d: -p.amount, c: 0 }, { acc: TRESO[p.mode] || '571', d: 0, c: -p.amount }], p.act || saleAct[p.saleId]); return; } /* avoir rendu en argent (v995) */ E(ymd(t), 'CA', p.saleNo, 'Règlement client ' + (p.clientName || '') + ' · ' + p.saleNo, [{ acc: TRESO[p.mode] || '571', d: p.amount, c: 0 }, { acc: '411', d: 0, c: p.amount }], p.act || saleAct[p.saleId]); });
        r[3].forEach(function (d) { var x = d.data(), t = a.toDate(x.at); if (!t || !x.amount || !(!window.SU_RET_OK || window.SU_RET_OK(x))) return; /* retour pas encore confirmé ou annulé : rien en comptabilité (v840) */ E(ymd(t), 'VT', x.saleNo, 'Retour client sur ' + x.saleNo, [{ acc: '701', d: x.amount, c: 0 }, { acc: x.refundMode === 'avoir' ? '411' : (TRESO[x.refundMode] || '571'), d: 0, c: x.amount }], x.act || saleAct[x.saleId] || SU_ACT_OF((x.items || []).map(function (i) { return Object.assign({}, i, { cat: i.cat || pcat[i.pid] }); }))); });
        r[4].forEach(function (d) {
          var p = d.data(); if (p.status !== 'recue' || !p.receivedAt) return;
          var pact = p.act || SU_ACT_OF((p.items || []).map(function (l) { return { cat: l.cat || pcat[l.pid], qty: l.qty, price: l.cost }; }));
          var day = ymd(new Date(p.receivedAt)); if (inDay(day)) E(day, 'AC', p.no, 'Achat ' + p.no + ' · ' + (p.supplierName || ''), [{ acc: '601', d: p.total - (+p.tva || 0), c: 0 }].concat(+p.tva > 0 ? [{ acc: '4452', d: +p.tva, c: 0 }] : [], [{ acc: '401', d: 0, c: p.total }]), pact); /* TVA récupérable à part (v997) */
          var rv = (p.returns || []).reduce(function (t, y) { return t + (+y.tva || 0); }, 0);
          if (p.avoir && inDay(day)) E(day, 'AC', p.no, 'Avoir fournisseur (retours) ' + p.no, [{ acc: '401', d: p.avoir, c: 0 }, { acc: '601', d: 0, c: p.avoir - rv }].concat(rv ? [{ acc: '4452', d: 0, c: rv }] : []), pact);
        });
        var purAct = {}; r[4].forEach(function (d) { var p = d.data(); purAct[d.id] = p.act || SU_ACT_OF((p.items || []).map(function (l) { return { cat: l.cat || pcat[l.pid], qty: l.qty, price: l.cost }; })); });
        r[5].forEach(function (d) { var p = d.data(), t = a.toDate(p.at); if (!t) return; E(ymd(t), 'CA', p.purchaseNo, 'Paiement fournisseur ' + (p.supplierName || '') + ' · ' + p.purchaseNo, [{ acc: '401', d: p.amount, c: 0 }, { acc: TRESO[p.mode] || '571', d: 0, c: p.amount }], p.act || purAct[p.purchaseId]); });
        r[6].forEach(function (d) { var x = d.data(); if (x.status === 'annulee') return; E(x.date, 'OD', 'DEP', ((window.SU_PURCH && window.SU_PURCH.EXP[x.cat]) || x.cat) + (x.note ? ' · ' + x.note : ''), [{ acc: EXPACC[x.cat] || '658', d: x.amount, c: 0 }, { acc: TRESO[x.mode] || '571', d: 0, c: x.amount }], x.act || 'commun'); });
        if (r[9]) window.SU_CORP.entries(r[9], TRESO, inDay, E);
        if (r[10]) window.SU_PAY.entries(r[10], TRESO, inDay, E);
        if (r[11]) window.SU_RESALE.entries(r[11], TRESO, inDay, E);
        /* Emprunts (162), intérêts (671) et prêts aux personnes (274) : prets.js. */
        if (r[12]) window.SU_LOANS.entries(r[12], inDay, E, TRESO);
        if (r[13]) window.SU_TROC.entries(r[13], inDay, E); /* marchandise reçue en échange, entrée dans le stock (v1037) */
        entries.sort(function (x, y) { return x.date.localeCompare(y.date); });
        draw();
      });
    };
    var getAll = function () { return entries; };
    var draw = function () {
      var out = document.getElementById('kOut'); if (!out) return;
      var all = getAll(), entries = all.filter(function (e) { return cur === 'tout' || e.act === cur; });
      var bal = {}; entries.forEach(function (e) { e.lines.forEach(function (l) { var b = bal[l.acc] = bal[l.acc] || { d: 0, c: 0 }; b.d += l.d; b.c += l.c; }); });
      var sumCls = function (c, side) { return Object.keys(bal).filter(function (k) { return k[0] === c; }).reduce(function (t, k) { return t + (side === 'c' ? bal[k].c - bal[k].d : bal[k].d - bal[k].c); }, 0); };
      var F = function (n) { return a.fmt(n) + ' F'; };
      if (tab === 'resume') {
        var ca = sumCls('7', 'c'), ch = sumCls('6', 'd'), res = ca - ch;
        var treso = ['571', '5221', '5222', '521'].map(function (k) { var b = bal[k] || { d: 0, c: 0 }; return '<div class="item"><span class="grow">' + k + ' · ' + ACC[k] + '<div class="muted small">entrées ' + F(b.d) + ' · sorties ' + F(b.c) + '</div></span><b style="white-space:nowrap">' + F(b.d - b.c) + '</b></div>'; }).join('');
        out.innerHTML = '<div class="grid4"><div class="card kpi"><div class="t">Chiffre d\'affaires (classe 7)</div><div class="v ok">' + F(ca) + '</div></div><div class="card kpi"><div class="t">Charges (classe 6)</div><div class="v">' + F(ch) + '</div><div class="small muted">achats + dépenses</div></div>' +
          '<div class="card kpi"><div class="t">Résultat</div><div class="v ' + (res >= 0 ? 'ok' : 'warn') + '">' + F(res) + '</div><div class="small muted">simplifié</div></div><div class="card kpi"><div class="t">Clients à encaisser (411)</div><div class="v warn">' + F((bal['411'] || { d: 0, c: 0 }).d - (bal['411'] || { d: 0, c: 0 }).c) + '</div><div class="small muted">sur la période</div></div></div>' +
          (cur === 'auto' || cur === 'tout' ? '<div class="grid3">' + [['701', 'Pièces'], ['7061', 'Main d\'œuvre'], ['7062', 'Diagnostic']].map(function (x) { var b = bal[x[0]] || { d: 0, c: 0 }; return '<div class="card kpi"><div class="t">' + x[1] + (cur === 'tout' ? '' : ' (automobile)') + '</div><div class="v">' + F(b.c - b.d) + '</div><div class="small muted">compte ' + x[0] + '</div></div>'; }).join('') + '</div>' : '') +
          (cur === 'tout' ? '<div class="card"><div class="card-h">Par activité</div><div class="list">' + Object.keys(SU_ACTS).map(function (k) { var ca = 0, ch = 0; all.forEach(function (e) { if (e.act !== k) return; e.lines.forEach(function (l) { if (l.acc[0] === '7') ca += l.c - l.d; if (l.acc[0] === '6') ch += l.d - l.c; }); }); return '<div class="item"><span class="grow"><b>' + esc(SU_ACTS[k]) + '</b><div class="small muted">recettes ' + F(ca) + ' · charges ' + F(ch) + '</div></span><b class="' + (ca - ch >= 0 ? '' : 'warn') + '">' + F(ca - ch) + '</b></div>'; }).join('') + '</div></div>' : '') +
          '<div class="card"><div class="card-h">Recettes par compte</div><div class="list">' + (Object.keys(bal).filter(function (k) { return k[0] === '7'; }).sort().map(function (k) { return '<div class="item"><span class="grow">' + k + ' · ' + esc(ACC[k] || '') + '</span><b>' + F(bal[k].c - bal[k].d) + '</b></div>'; }).join('') || '<div class="empty">Aucune recette.</div>') + '</div></div>' +
          '<div class="card"><div class="card-h">Trésorerie de la période</div><div class="list">' + treso + '</div></div>' +
          '<div class="card"><div class="card-h">Charges par compte</div><div class="list">' + (Object.keys(bal).filter(function (k) { return k[0] === '6'; }).sort().map(function (k) { return '<div class="item"><span class="grow">' + k + ' · ' + esc(ACC[k] || '') + '</span><b>' + F(bal[k].d - bal[k].c) + '</b></div>'; }).join('') || '<div class="empty">Aucune charge.</div>') + '</div></div>' +
          '<div class="note">Résultat simplifié : les achats comptent au moment de la réception, sans variation de stock. Pour la liasse fiscale, votre comptable ajoute l\'inventaire de fin d\'année.</div>';
        /* Le bilan de la période en PDF (même modèle que les factures) : à voir dans le logiciel, imprimer ou envoyer. */
        var FD = window.SU_FIND;
        if (FD && window.SU_DOCS) {
          var mv = document.getElementById('kM').value || m0, py = document.getElementById('kP').value === 'y', MO = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
          var perL = py ? 'Année ' + mv.slice(0, 4) : MO[+mv.slice(5, 7) - 1] + ' ' + mv.slice(0, 4), actL = cur === 'tout' ? 'Toute l\'entreprise' : (SU_ACTS[cur] || cur);
          var rowsOf = function (c, side) { return Object.keys(bal).filter(function (k) { return k[0] === c; }).sort().map(function (k) { var v = side === 'c' ? bal[k].c - bal[k].d : bal[k].d - bal[k].c; return [k + ' · ' + (ACC[k] || ''), F(v)]; }).filter(function (x) { return x[1] !== '0 F'; }); };
          var rep = { name: 'Bilan · ' + actL, period: perL + ' · plan SYSCOHADA (résultat simplifié)', kpis: [['Chiffre d\'affaires', F(ca)], ['Charges', F(ch)], ['Résultat', F(res)]], head: ['Compte', 'Montant'],
            rows: [['RECETTES (classe 7)', '']].concat(rowsOf('7', 'c')).concat([['Total des recettes', F(ca)], ['CHARGES (classe 6)', '']]).concat(rowsOf('6', 'd')).concat([['Total des charges', F(ch)], ['RÉSULTAT DE LA PÉRIODE', F(res)]]) };
          out.insertAdjacentHTML('afterbegin', '<div class="card pad"><b>Bilan de la période en PDF</b><div class="small muted">' + esc(perL + ' · ' + actL) + '</div>' + FD.docBar() + '</div>');
          FD.bindDocBar(out.firstChild, function () { return window.SU_DOCS.report(rep); }, 'Bilan-' + perL.replace(/\s+/g, '-') + '.pdf', 'Bilan ' + perL + ' (' + actL + ') : chiffre d\'affaires ' + F(ca) + ', charges ' + F(ch) + ', résultat ' + F(res) + '.');
        }
      } else if (tab === 'journal') {
        out.innerHTML = '<div class="card list">' + (entries.length ? window.SU_NEUF(entries).map(function (e) {
          return '<div class="item" style="display:block"><div class="row" style="justify-content:space-between"><span><b>' + esc(e.date.slice(8) + '/' + e.date.slice(5, 7)) + '</b> · <span class="badge grey">' + JNL[e.j] + '</span> ' + esc(e.label) + '</span><span class="muted small">' + esc(e.piece) + '</span></div>' +
            '<table class="jt"><tbody>' + e.lines.map(function (l) { return '<tr><td>' + l.acc + '</td><td>' + esc(ACC[l.acc] || '') + '</td><td class="n">' + (l.d ? a.fmt(l.d) : '') + '</td><td class="n">' + (l.c ? a.fmt(l.c) : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
        }).join('') : '<div class="empty">Aucune écriture sur la période.</div>') + '</div>';
      } else if (tab === 'grandlivre') {
        var accs = Object.keys(bal).sort();
        out.innerHTML = accs.length ? accs.map(function (k) {
          var run = 0;
          return '<div class="card"><div class="card-h">' + k + ' · ' + esc(ACC[k] || '') + '<span class="muted small">solde ' + F(bal[k].d - bal[k].c) + '</span></div><div class="tw"><table class="jt"><thead><tr><th>Date</th><th>Libellé</th><th class="n">Débit</th><th class="n">Crédit</th><th class="n">Solde</th></tr></thead><tbody>' +
            entries.filter(function (e) { return e.lines.some(function (l) { return l.acc === k; }); }).map(function (e) { return e.lines.filter(function (l) { return l.acc === k; }).map(function (l) { run += l.d - l.c; return '<tr><td>' + esc(e.date.slice(8) + '/' + e.date.slice(5, 7)) + '</td><td>' + esc(e.label) + '</td><td class="n">' + (l.d ? a.fmt(l.d) : '') + '</td><td class="n">' + (l.c ? a.fmt(l.c) : '') + '</td><td class="n">' + a.fmt(run) + '</td></tr>'; }).reverse().join(''); }).reverse().join('') + '</tbody></table></div></div>';
        }).join('') : '<div class="card"><div class="empty">Aucune écriture sur la période.</div></div>';
      } else {
        var td = 0, tc = 0;
        out.innerHTML = '<div class="card tw"><table class="jt"><thead><tr><th>Compte</th><th>Intitulé</th><th class="n">Débit</th><th class="n">Crédit</th><th class="n">Solde débiteur</th><th class="n">Solde créditeur</th></tr></thead><tbody>' +
          Object.keys(bal).sort().map(function (k) { var b = bal[k], s = b.d - b.c; td += b.d; tc += b.c; return '<tr><td>' + k + '</td><td>' + esc(ACC[k] || '') + '</td><td class="n">' + a.fmt(b.d) + '</td><td class="n">' + a.fmt(b.c) + '</td><td class="n">' + (s > 0 ? a.fmt(s) : '') + '</td><td class="n">' + (s < 0 ? a.fmt(-s) : '') + '</td></tr>'; }).join('') +
          '<tr class="tot"><td colspan="2">Total</td><td class="n">' + a.fmt(td) + '</td><td class="n">' + a.fmt(tc) + '</td><td colspan="2" class="n">' + (td === tc ? 'équilibrée ✓' : 'écart ' + a.fmt(td - tc)) + '</td></tr></tbody></table></div>';
      }
    };
    document.getElementById('kA').onclick = function (e) { var b = e.target.closest('[data-a]'); if (!b) return; cur = b.dataset.a; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    document.getElementById('kM').onchange = load; document.getElementById('kP').onchange = load;
    document.getElementById('kCsv').onclick = function () {
      var rows = [['Date', 'Activité', 'Journal', 'Pièce', 'Compte', 'Intitulé du compte', 'Libellé', 'Débit', 'Crédit']];
      entries.filter(function (e) { return cur === 'tout' || e.act === cur; }).forEach(function (e) { e.lines.forEach(function (l) { rows.push([e.date, SU_ACTS[e.act] || '', JNL[e.j], e.piece, l.acc, ACC[l.acc] || '', e.label, l.d || '', l.c || '']); }); });
      var csv = '﻿' + rows.map(function (r) { return r.map(function (v) { v = String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'); }).join('\n');
      var link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); link.download = 'journal-' + (cur === 'tout' ? '' : cur + '-') + (document.getElementById('kM').value || m0) + '.csv'; link.click();
    };
    load();
  };
})();
