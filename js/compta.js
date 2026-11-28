/* Gestion SU — Comptabilité (plan SYSCOHADA révisé), calculée automatiquement à partir des opérations.
   Rien n'est saisi à la main : ventes, commandes payées, paiements, retours, achats, paiements fournisseurs et dépenses. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var ACC = {
    '401': 'Fournisseurs', '411': 'Clients', '521': 'Banque', '5221': 'Wave', '5222': 'Orange Money', '571': 'Caisse (espèces)',
    '601': 'Achats de marchandises', '602': 'Achats de matières (aliment, intrants)', '605': 'Autres achats (eau, électricité, carburant, fournitures)',
    '622': 'Locations (loyer)', '624': 'Entretien et réparations', '627': 'Publicité', '628': 'Télécommunications', '631': 'Frais bancaires et mobile money',
    '641': 'Impôts et taxes', '658': 'Charges diverses', '661': 'Rémunérations du personnel',
    '701': 'Ventes de marchandises', '706': 'Services vendus (atelier, transport)', '7071': 'Frais de livraison facturés'
  };
  var TRESO = { especes: '571', wave: '5221', om: '5222', virement: '521', cheque: '521', livraison: '571' };
  var EXPACC = { loyer: '622', salaires: '661', carburant: '605', electricite: '605', telephone: '628', entretien: '624', aliment: '602', taxes: '641', banque: '631', fournitures: '605', publicite: '627', autres: '658' };
  var JNL = { VT: 'Ventes', AC: 'Achats', CA: 'Trésorerie', OD: 'Opérations diverses' };
  function A() { return window.SU; }
  function ymd(d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d); }

  window.SU_VIEWS.compta = function (arg) {
    var a = A(), esc = a.esc, tab = arg || 'resume', m0 = ymd(new Date()).slice(0, 7);
    if (!a.can(['comptable'])) { a.shell('compta', '<div class="card"><div class="empty">Réservé au gérant, à l\'entreprise et au comptable.</div></div>'); return; }
    a.shell('compta', '<div class="stack"><div class="head"><div><h1>Comptabilité</h1><div class="muted">Plan SYSCOHADA · remplie toute seule par les ventes, achats, paiements et dépenses.</div></div>' +
      '<div class="row"><label class="small muted">Période <select class="input sm-input" id="kP"><option value="m">Mois</option><option value="y">Année</option></select></label><input class="input sm-input" type="month" id="kM" value="' + m0 + '"><button class="btn ghost sm" id="kCsv">Exporter</button></div></div>' +
      '<div class="chips" id="kT">' + [['resume', 'Résumé'], ['journal', 'Journal'], ['grandlivre', 'Grand livre'], ['balance', 'Balance']].map(function (t) { return '<a class="chip' + (tab === t[0] ? ' on' : '') + '" href="#/compta/' + t[0] + '" style="display:inline-flex;align-items:center;text-decoration:none;color:inherit">' + t[1] + '</a>'; }).join('') + '</div>' +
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
        safe(db.collection('expenses').where('date', '>=', start).where('date', '<=', end).get())
      ]).then(function (r) {
        entries = [];
        var E = function (date, j, piece, label, lines) { entries.push({ date: date, j: j, piece: piece, label: label, lines: lines }); };
        r[0].forEach(function (d) {
          var s = d.data(); if (s.status === 'annulee') return;
          var goods = 0, serv = 0; (s.items || []).forEach(function (i) { var v = Math.round(i.qty * i.price); if (i.pid) goods += v; else serv += v; });
          var diff = (s.total || 0) - goods - serv; goods += diff;
          var lines = [{ acc: s.pay === 'credit' ? '411' : (TRESO[s.pay] || '571'), d: s.total, c: 0 }];
          if (goods) lines.push({ acc: '701', d: 0, c: goods }); if (serv) lines.push({ acc: '706', d: 0, c: serv });
          E(s.day, 'VT', s.no, 'Vente ' + s.no + (s.client && s.client.name ? ' · ' + s.client.name : ''), lines);
        });
        r[1].forEach(function (d) {
          var o = d.data(); if (o.status !== 'payee' || !o.paidAt) return;
          var day = ymd(new Date(o.paidAt)); if (!inDay(day)) return;
          var amt = o.paidAmount || o.total || 0, fee = Math.min(o.fee || 0, amt), lines = [{ acc: TRESO[o.paidWith] || '571', d: amt, c: 0 }, { acc: o.cat === 'transport' ? '706' : '701', d: 0, c: amt - fee }];
          if (fee) lines.push({ acc: '7071', d: 0, c: fee });
          E(day, 'VT', o.no, 'Commande site ' + o.no + ' · ' + o.name, lines);
        });
        r[2].forEach(function (d) { var p = d.data(), t = a.toDate(p.at); if (!t) return; E(ymd(t), 'CA', p.saleNo, 'Règlement client ' + (p.clientName || '') + ' · ' + p.saleNo, [{ acc: TRESO[p.mode] || '571', d: p.amount, c: 0 }, { acc: '411', d: 0, c: p.amount }]); });
        r[3].forEach(function (d) { var x = d.data(), t = a.toDate(x.at); if (!t || !x.amount) return; E(ymd(t), 'VT', x.saleNo, 'Retour client sur ' + x.saleNo, [{ acc: '701', d: x.amount, c: 0 }, { acc: x.refundMode === 'avoir' ? '411' : (TRESO[x.refundMode] || '571'), d: 0, c: x.amount }]); });
        r[4].forEach(function (d) {
          var p = d.data(); if (p.status !== 'recue' || !p.receivedAt) return;
          var day = ymd(new Date(p.receivedAt)); if (inDay(day)) E(day, 'AC', p.no, 'Achat ' + p.no + ' · ' + (p.supplierName || ''), [{ acc: '601', d: p.total, c: 0 }, { acc: '401', d: 0, c: p.total }]);
          if (p.avoir && inDay(day)) E(day, 'AC', p.no, 'Avoir fournisseur (retours) ' + p.no, [{ acc: '401', d: p.avoir, c: 0 }, { acc: '601', d: 0, c: p.avoir }]);
        });
        r[5].forEach(function (d) { var p = d.data(), t = a.toDate(p.at); if (!t) return; E(ymd(t), 'CA', p.purchaseNo, 'Paiement fournisseur ' + (p.supplierName || '') + ' · ' + p.purchaseNo, [{ acc: '401', d: p.amount, c: 0 }, { acc: TRESO[p.mode] || '571', d: 0, c: p.amount }]); });
        r[6].forEach(function (d) { var x = d.data(); if (x.status === 'annulee') return; E(x.date, 'OD', 'DEP', ((window.SU_PURCH && window.SU_PURCH.EXP[x.cat]) || x.cat) + (x.note ? ' · ' + x.note : ''), [{ acc: EXPACC[x.cat] || '658', d: x.amount, c: 0 }, { acc: TRESO[x.mode] || '571', d: 0, c: x.amount }]); });
        entries.sort(function (x, y) { return x.date.localeCompare(y.date); });
        draw();
      });
    };
    var draw = function () {
      var out = document.getElementById('kOut'); if (!out) return;
      var bal = {}; entries.forEach(function (e) { e.lines.forEach(function (l) { var b = bal[l.acc] = bal[l.acc] || { d: 0, c: 0 }; b.d += l.d; b.c += l.c; }); });
      var sumCls = function (c, side) { return Object.keys(bal).filter(function (k) { return k[0] === c; }).reduce(function (t, k) { return t + (side === 'c' ? bal[k].c - bal[k].d : bal[k].d - bal[k].c); }, 0); };
      var F = function (n) { return a.fmt(n) + ' F'; };
      if (tab === 'resume') {
        var ca = sumCls('7', 'c'), ch = sumCls('6', 'd'), res = ca - ch;
        var treso = ['571', '5221', '5222', '521'].map(function (k) { var b = bal[k] || { d: 0, c: 0 }; return '<div class="item"><span class="grow">' + k + ' · ' + ACC[k] + '</span><span class="muted small">entrées ' + F(b.d) + ' · sorties ' + F(b.c) + '</span><b>' + F(b.d - b.c) + '</b></div>'; }).join('');
        out.innerHTML = '<div class="grid4"><div class="card kpi"><div class="t">Chiffre d\'affaires (classe 7)</div><div class="v ok">' + F(ca) + '</div></div><div class="card kpi"><div class="t">Charges (classe 6)</div><div class="v">' + F(ch) + '</div><div class="small muted">achats + dépenses</div></div>' +
          '<div class="card kpi"><div class="t">Résultat</div><div class="v ' + (res >= 0 ? 'ok' : 'warn') + '">' + F(res) + '</div><div class="small muted">simplifié</div></div><div class="card kpi"><div class="t">Clients à encaisser (411)</div><div class="v warn">' + F((bal['411'] || { d: 0, c: 0 }).d - (bal['411'] || { d: 0, c: 0 }).c) + '</div><div class="small muted">sur la période</div></div></div>' +
          '<div class="card"><div class="card-h">Trésorerie de la période</div><div class="list">' + treso + '</div></div>' +
          '<div class="card"><div class="card-h">Charges par compte</div><div class="list">' + (Object.keys(bal).filter(function (k) { return k[0] === '6'; }).sort().map(function (k) { return '<div class="item"><span class="grow">' + k + ' · ' + esc(ACC[k] || '') + '</span><b>' + F(bal[k].d - bal[k].c) + '</b></div>'; }).join('') || '<div class="empty">Aucune charge.</div>') + '</div></div>' +
          '<div class="note">Résultat simplifié : les achats comptent au moment de la réception, sans variation de stock. Pour la liasse fiscale, votre comptable ajoute l\'inventaire de fin d\'année.</div>';
      } else if (tab === 'journal') {
        out.innerHTML = '<div class="card list">' + (entries.length ? entries.map(function (e) {
          return '<div class="item" style="display:block"><div class="row" style="justify-content:space-between"><span><b>' + esc(e.date.slice(8) + '/' + e.date.slice(5, 7)) + '</b> · <span class="badge grey">' + JNL[e.j] + '</span> ' + esc(e.label) + '</span><span class="muted small">' + esc(e.piece) + '</span></div>' +
            '<table class="jt"><tbody>' + e.lines.map(function (l) { return '<tr><td>' + l.acc + '</td><td>' + esc(ACC[l.acc] || '') + '</td><td class="n">' + (l.d ? a.fmt(l.d) : '') + '</td><td class="n">' + (l.c ? a.fmt(l.c) : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
        }).join('') : '<div class="empty">Aucune écriture sur la période.</div>') + '</div>';
      } else if (tab === 'grandlivre') {
        var accs = Object.keys(bal).sort();
        out.innerHTML = accs.length ? accs.map(function (k) {
          var run = 0;
          return '<div class="card"><div class="card-h">' + k + ' · ' + esc(ACC[k] || '') + '<span class="muted small">solde ' + F(bal[k].d - bal[k].c) + '</span></div><div class="tw"><table class="jt"><thead><tr><th>Date</th><th>Libellé</th><th class="n">Débit</th><th class="n">Crédit</th><th class="n">Solde</th></tr></thead><tbody>' +
            entries.filter(function (e) { return e.lines.some(function (l) { return l.acc === k; }); }).map(function (e) { return e.lines.filter(function (l) { return l.acc === k; }).map(function (l) { run += l.d - l.c; return '<tr><td>' + esc(e.date.slice(8) + '/' + e.date.slice(5, 7)) + '</td><td>' + esc(e.label) + '</td><td class="n">' + (l.d ? a.fmt(l.d) : '') + '</td><td class="n">' + (l.c ? a.fmt(l.c) : '') + '</td><td class="n">' + a.fmt(run) + '</td></tr>'; }).join(''); }).join('') + '</tbody></table></div></div>';
        }).join('') : '<div class="card"><div class="empty">Aucune écriture sur la période.</div></div>';
      } else {
        var td = 0, tc = 0;
        out.innerHTML = '<div class="card tw"><table class="jt"><thead><tr><th>Compte</th><th>Intitulé</th><th class="n">Débit</th><th class="n">Crédit</th><th class="n">Solde débiteur</th><th class="n">Solde créditeur</th></tr></thead><tbody>' +
          Object.keys(bal).sort().map(function (k) { var b = bal[k], s = b.d - b.c; td += b.d; tc += b.c; return '<tr><td>' + k + '</td><td>' + esc(ACC[k] || '') + '</td><td class="n">' + a.fmt(b.d) + '</td><td class="n">' + a.fmt(b.c) + '</td><td class="n">' + (s > 0 ? a.fmt(s) : '') + '</td><td class="n">' + (s < 0 ? a.fmt(-s) : '') + '</td></tr>'; }).join('') +
          '<tr class="tot"><td colspan="2">Total</td><td class="n">' + a.fmt(td) + '</td><td class="n">' + a.fmt(tc) + '</td><td colspan="2" class="n">' + (td === tc ? 'équilibrée ✓' : 'écart ' + a.fmt(td - tc)) + '</td></tr></tbody></table></div>';
      }
    };
    document.getElementById('kM').onchange = load; document.getElementById('kP').onchange = load;
    document.getElementById('kCsv').onclick = function () {
      var rows = [['Date', 'Journal', 'Pièce', 'Compte', 'Intitulé du compte', 'Libellé', 'Débit', 'Crédit']];
      entries.forEach(function (e) { e.lines.forEach(function (l) { rows.push([e.date, JNL[e.j], e.piece, l.acc, ACC[l.acc] || '', e.label, l.d || '', l.c || '']); }); });
      var csv = '﻿' + rows.map(function (r) { return r.map(function (v) { v = String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'); }).join('\n');
      var link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); link.download = 'journal-' + (document.getElementById('kM').value || m0) + '.csv'; link.click();
    };
    load();
  };
})();
