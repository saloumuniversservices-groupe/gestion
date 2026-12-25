/* TVA de Saloum Univers Services Groupe : combien verser au Trésor chaque mois, sans faire de calcul.
   La TVA est comptée à la date de la facture (même si le client n'a pas encore payé).
   Chaque mois : factures Saloum Univers Services Groupe avec TVA, montant hors TVA, TVA, déjà payé au Trésor, reste, date limite (le 15 du mois suivant).
   Le gérant note le paiement au Trésor (montant, moyen, numéro de quittance) : le compte TVA redescend.
   PDF et fichier Excel du mois et de l'année, pour le comptable et le contrôle.
   Le logiciel prépare les chiffres ; la déclaration officielle se fait sur eTax (DGID). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var PAYM = { especes: 'Espèces', banque: 'Banque CBAO', wave: 'Wave', om: 'Orange Money' };
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function mLabel(ym) { return MOIS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4); }
  function nextYm(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) + 1; if (m > 12) { m = 1; y++; } return y + '-' + (m < 10 ? '0' : '') + m; }
  function prevYm(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1; if (m < 1) { m = 12; y--; } return y + '-' + (m < 10 ? '0' : '') + m; }
  function deadline(ym) { return nextYm(ym) + '-15'; }
  function frDate(k) { return k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4); }
  function ms(t) { return t ? (typeof t === 'number' ? t : (t.toDate ? t.toDate().getTime() : +t)) : 0; }

  /* Lecture : ventes Saloum Univers Services Groupe et paiements de TVA. */
  var C = { p: null, at: 0 };
  function load(force) {
    if (C.p && !force && Date.now() - C.at < 60e3) return C.p;
    var db = A().db, all = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }); };
    C.at = Date.now();
    C.p = Promise.all([all(db.collection('sales').where('company', '==', 'SUNUS')), all(db.collection('cashMoves').where('type', '==', 'tva'))]).then(function (r) {
      var M = {};
      var mo = function (ym) { return M[ym] || (M[ym] = { ym: ym, n: 0, ht: 0, tva: 0, ttc: 0, cancelled: 0, paid: 0, pays: [], rows: [] }); };
      r[0].forEach(function (s) {
        var sub = s.sub || {}, rate = +sub.rate || 0; if (!s.day) return;
        var m = mo(s.day.slice(0, 7)), ht = Math.round(+sub.ht || (rate ? 0 : (+s.total || 0))), tva = Math.round(+sub.tva || 0);
        var row = { day: s.day, no: s.no || '', client: (s.client && s.client.name) || 'Client au comptoir', ht: ht || Math.round((+s.total || 0) - tva), tva: tva, ttc: Math.round(+s.total || 0), rate: rate, cancelled: s.status === 'annulee', id: s.id };
        m.rows.push(row);
        if (row.cancelled) { m.cancelled++; return; }
        m.n++; m.ht += row.ht; m.tva += row.tva; m.ttc += row.ttc;
      });
      r[1].forEach(function (p) { if (!p.month) return; var m = mo(p.month); m.paid += Math.round(+p.amount || 0); m.pays.push(p); });
      Object.keys(M).forEach(function (k) { M[k].rows.sort(function (x, y) { return x.day < y.day ? -1 : x.day > y.day ? 1 : (x.no < y.no ? -1 : 1); }); });
      return M;
    }).catch(function (e) { C.p = null; throw e; });
    return C.p;
  }
  function stateOf(m, t) {
    var left = Math.max(0, m.tva - m.paid), dl = deadline(m.ym), cur = m.ym === t.slice(0, 7);
    if (!m.tva && !m.paid) return { k: 'zero', label: 'Rien à verser', left: 0, dl: dl };
    if (left <= 0) return { k: 'ok', label: 'Payé', left: 0, dl: dl };
    if (cur) return { k: 'cur', label: 'Mois en cours', left: left, dl: dl };
    if (t > dl) return { k: 'late', label: 'En retard', left: left, dl: dl };
    return { k: 'due', label: 'À verser avant le ' + frDate(dl), left: left, dl: dl };
  }

  /* Rappel pour le tableau de bord : à partir du 5, si la TVA du mois d'avant n'est pas payée. */
  function alert() {
    var t = today(); if (+t.slice(8, 10) < 5) return Promise.resolve(null);
    var pm = prevYm(t.slice(0, 7));
    return load().then(function (M) {
      var m = M[pm]; if (!m) return null; var s = stateOf(m, t); if (!s.left) return null;
      return { k: 'tva', t: new Date(t.slice(0, 7) + '-05T08:00:00Z').getTime(), title: 'TVA de ' + mLabel(pm) + ' : ' + A().fmt(s.left) + ' F à verser', sub: (s.k === 'late' ? 'en retard : la date limite était le ' : 'avant le ') + frDate(s.dl), href: '#/tva' };
    }).catch(function () { return null; });
  }

  /* Fichier Excel (CSV avec « ; », s'ouvre dans Excel). */
  function csv(rows, name) {
    var q = function (v) { v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var txt = '﻿' + rows.map(function (r) { return r.map(q).join(';'); }).join('\r\n');
    var b = new Blob([txt], { type: 'text/csv;charset=utf-8' }), u = URL.createObjectURL(b), l = document.createElement('a');
    l.href = u; l.download = name; document.body.appendChild(l); l.click(); setTimeout(function () { URL.revokeObjectURL(u); l.remove(); }, 1500);
  }
  function monthRows(m) {
    return [['Date', 'Facture', 'Client', 'Hors TVA (F)', 'TVA (F)', 'Total TVA comprise (F)', 'État']].concat(m.rows.map(function (r) { return [frDate(r.day), r.no, r.client, r.cancelled ? 0 : r.ht, r.cancelled ? 0 : r.tva, r.cancelled ? 0 : r.ttc, r.cancelled ? 'annulée' : '']; }))
      .concat([[], ['Total du mois', '', '', m.ht, m.tva, m.ttc, ''], ['Déjà versé au Trésor', '', '', '', m.paid, '', ''], ['Reste à verser', '', '', '', Math.max(0, m.tva - m.paid), '', '']]);
  }

  /* PDF simple et lisible : en-tête de Saloum Univers Services Groupe, tableau, totaux. */
  function pdfLib() {
    if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
    return new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/jspdf.umd.min.js?v=4.2.1'; sc.onload = function () { ok(window.jspdf.jsPDF); }; sc.onerror = ko; document.head.appendChild(sc); });
  }
  function pdf(title, head, rows, totals, fname) {
    var a = A();
    return pdfLib().then(function (J) {
      var doc = new J({ unit: 'mm', format: 'a4' }), CO = (window.SU_COS ? window.SU_COS().SUNUS : null) || {}, CI = window.SU_COMPANY || {}, y = 16, L = 14, R = 196;
      var T = function (v) { return String(v == null ? '' : v).replace(/[  ]/g, ' ').replace(/[‘’]/g, "'"); }, F = function (n) { return T(a.fmt(Math.round(n || 0))); };
      var header = function () {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(T(CO.name || 'SALOUM UNIVERS SERVICES GROUPE SARL'), L, y);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
        doc.text(T([CO.address || 'Parcelles Assainies Unité 4 Villa 186, Dakar', (CO.ninea || CI.ninea) ? 'NINEA ' + (CO.ninea || CI.ninea) : '', (CO.rccm || CI.rccm) ? 'RCCM ' + (CO.rccm || CI.rccm) : 'RCCM SN.DKR.2026.B.10704'].filter(Boolean).join(' · ')), L, y + 5);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text(T(title), L, y + 14);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(110); doc.text(T('Préparé par le logiciel de gestion le ' + new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date()) + '. À vérifier avant la déclaration sur eTax (DGID).'), L, y + 19); doc.setTextColor(0);
        y += 27;
      };
      var X = head.map(function (h) { return h[1]; });
      var line = function (cells, bold) {
        doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(8.8);
        cells.forEach(function (c, i) { var al = head[i][2] || 'left', w = head[i + 1] ? head[i + 1][1] - head[i][1] - 2 : R - head[i][1]; var tx = doc.splitTextToSize(T(c), w)[0] || ''; doc.text(tx, al === 'right' ? (head[i + 1] ? head[i + 1][1] - 3 : R) : X[i], y, { align: al }); });
        y += 5.6; if (y > 280) { doc.addPage(); y = 16; header(); line(head.map(function (h) { return h[0]; }), true); }
      };
      header();
      doc.setFillColor(238, 244, 234); doc.rect(L, y - 4.2, R - L, 6.2, 'F'); line(head.map(function (h) { return h[0]; }), true);
      rows.forEach(function (r) { line(r.map(function (c, i) { return typeof c === 'number' ? F(c) : c; })); });
      y += 2; doc.setDrawColor(36, 86, 28); doc.line(L, y - 4, R, y - 4);
      totals.forEach(function (t) { line(t.map(function (c) { return typeof c === 'number' ? F(c) + ' F' : c; }), true); });
      var b = doc.output('blob');
      if (window.SU_DOCS && window.SU_DOCS.saveBlob) window.SU_DOCS.saveBlob(b, fname); else { var u = URL.createObjectURL(b), l = document.createElement('a'); l.href = u; l.download = fname; l.click(); }
    });
  }
  function monthPdf(m) {
    var head = [['Date', 14], ['Facture', 36], ['Client', 66], ['Hors TVA', 122, 'right'], ['TVA', 150, 'right'], ['TTC', 178, 'right']];
    var rows = m.rows.map(function (r) { return [frDate(r.day), r.no + (r.cancelled ? ' (annulée)' : ''), r.client, r.cancelled ? 0 : r.ht, r.cancelled ? 0 : r.tva, r.cancelled ? 0 : r.ttc]; });
    var s = stateOf(m, today());
    return pdf('TVA de ' + mLabel(m.ym) + ' · à verser avant le ' + frDate(deadline(m.ym)), head, rows,
      [['Total du mois', m.n + ' facture(s)', '', m.ht, m.tva, m.ttc], ['Déjà versé au Trésor', '', '', '', m.paid, ''], ['Reste à verser', '', '', '', s.left, '']], 'TVA-Saloum-Univers-Services-Groupe-' + m.ym + '.pdf');
  }
  function yearPdf(y, list) {
    var head = [['Mois', 14], ['Factures', 56, 'right'], ['Hors TVA', 84, 'right'], ['TVA', 112, 'right'], ['Versé', 140, 'right'], ['Reste', 168, 'right'], ['État', 172]];
    var t = today(), rows = list.map(function (m) { var s = stateOf(m, t); return [mLabel(m.ym), m.n, m.ht, m.tva, m.paid, s.left, s.k === 'ok' ? 'payé' : s.k === 'late' ? 'en retard' : s.k === 'zero' ? '' : 'à verser']; });
    var sum = function (k) { return list.reduce(function (a0, m) { return a0 + (m[k] || 0); }, 0); };
    return pdf('TVA de l\'année ' + y + ' · Saloum Univers Services Groupe', head, rows, [['Total ' + y, sum('n'), sum('ht'), sum('tva'), sum('paid'), Math.max(0, sum('tva') - sum('paid')), '']], 'TVA-Saloum-Univers-Services-Groupe-' + y + '.pdf');
  }

  var year = '';
  window.SU_VIEWS.tva = function () {
    var a = A(), esc = a.esc, boss = !!a.S.manager;
    if (!a.can(['comptable'])) { a.shell('tva', '<div class="card"><div class="empty">Réservé au gérant et au comptable.</div></div>'); return; }
    var t = today(); if (!year) year = t.slice(0, 4);
    a.shell('tva', '<div class="stack"><div class="head"><div><h1>TVA de Saloum Univers Services Groupe</h1><div class="muted">Le logiciel compte la TVA de chaque facture Saloum Univers Services Groupe. Chaque mois : ce qu\'il faut verser au Trésor, avant le 15 du mois suivant. La déclaration se fait sur eTax (DGID).</div></div></div>' +
      '<div id="tvNow"></div><div class="chips" id="tvY"></div><div class="card"><div class="card-h"><span>Mois par mois</span><span class="row" style="gap:6px"><button class="btn sm ghost" id="tvYP">PDF de l\'année</button><button class="btn sm ghost" id="tvYX">Excel de l\'année</button></span></div><div class="list" id="tvL"><div class="empty">Calcul…</div></div></div>' +
      '<div class="small muted">La TVA compte à la date de la facture, même si le client n\'a pas encore payé. Les factures annulées restent dans la liste, marquées « annulée ». Je ne remplace pas le comptable : qu\'il vérifie le premier mois.</div></div>');
    var M = {};
    var draw = function () {
      if (!document.getElementById('tvY')) return; /* on a déjà quitté la page */
      var yrs = {}; Object.keys(M).forEach(function (k) { yrs[k.slice(0, 4)] = 1; }); yrs[t.slice(0, 4)] = 1;
      document.getElementById('tvY').innerHTML = Object.keys(yrs).sort().reverse().map(function (y) { return '<button class="chip' + (y === year ? ' on' : '') + '" data-y="' + y + '">' + y + '</button>'; }).join('');
      /* Le mois à régler en premier (en retard, sinon le mois d'avant). */
      var keys = Object.keys(M).sort(), urgent = keys.map(function (k) { return [k, stateOf(M[k], t)]; }).filter(function (x) { return x[1].left > 0 && x[1].k !== 'cur'; })[0];
      var cur = M[t.slice(0, 7)];
      document.getElementById('tvNow').innerHTML = (urgent ? '<div class="tv-big ' + urgent[1].k + '"><div class="small">' + (urgent[1].k === 'late' ? 'EN RETARD · ' : '') + 'TVA de ' + esc(mLabel(urgent[0])) + '</div><b>' + a.fmt(urgent[1].left) + ' F à verser</b><div class="small">' + (urgent[1].k === 'late' ? 'La date limite était le ' : 'Avant le ') + frDate(urgent[1].dl) + '. Pénalité en cas de retard.</div>' + (boss ? '<button class="btn" data-pay="' + urgent[0] + '">J\'ai payé au Trésor</button>' : '') + '</div>'
        : '<div class="tv-big ok"><b>Rien en retard</b><div class="small">Toute la TVA des mois passés est versée.</div></div>') +
        (cur ? '<div class="card list" style="margin-top:10px"><div class="item"><span class="grow">Mois en cours (' + esc(mLabel(cur.ym)) + ') : TVA déjà facturée</span><b>' + a.fmt(cur.tva) + ' F</b></div></div>' : '');
      var list = keys.filter(function (k) { return k.slice(0, 4) === year; }).map(function (k) { return M[k]; });
      for (var i = 1; i <= 12; i++) { var ym = year + '-' + (i < 10 ? '0' : '') + i; if (ym > t.slice(0, 7)) break; if (!M[ym]) list.push({ ym: ym, n: 0, ht: 0, tva: 0, ttc: 0, cancelled: 0, paid: 0, pays: [], rows: [] }); }
      list.sort(function (x, y) { return x.ym < y.ym ? 1 : -1; });
      window.__tvList = list;
      var tot = list.reduce(function (o, m) { o.ht += m.ht; o.tva += m.tva; o.paid += m.paid; o.n += m.n; return o; }, { ht: 0, tva: 0, paid: 0, n: 0 });
      document.getElementById('tvL').innerHTML = list.map(function (m) {
        var s = stateOf(m, t);
        return '<button class="item tv-row" data-m="' + m.ym + '"><div class="grow"><b>' + esc(mLabel(m.ym)) + '</b><div class="small muted">' + m.n + ' facture' + (m.n > 1 ? 's' : '') + ' · hors TVA ' + a.fmt(m.ht) + ' F' + (m.paid ? ' · versé ' + a.fmt(m.paid) + ' F' : '') + '</div></div><div style="text-align:right"><b>' + a.fmt(m.tva) + ' F</b><div><span class="badge tv-' + s.k + '">' + esc(s.label) + '</span></div></div></button>';
      }).join('') + '<div class="item"><b class="grow">Total ' + esc(year) + '</b><div style="text-align:right"><b>' + a.fmt(tot.tva) + ' F de TVA</b><div class="small muted">versé ' + a.fmt(tot.paid) + ' F · reste ' + a.fmt(Math.max(0, tot.tva - tot.paid)) + ' F</div></div></div>';
    };
    var monthSheet = function (ym) {
      var m = M[ym] || { ym: ym, n: 0, ht: 0, tva: 0, ttc: 0, cancelled: 0, paid: 0, pays: [], rows: [] }, s = stateOf(m, t);
      a.sheet('<h2>TVA de ' + esc(mLabel(ym)) + '</h2>' +
        '<div class="card list"><div class="item"><span class="grow">Factures Saloum Univers Services Groupe</span><b>' + m.n + (m.cancelled ? ' <span class="small muted">(+' + m.cancelled + ' annulée' + (m.cancelled > 1 ? 's' : '') + ')</span>' : '') + '</b></div><div class="item"><span class="grow">Total hors TVA</span><b>' + a.fmt(m.ht) + ' F</b></div><div class="item"><span class="grow">TVA facturée</span><b>' + a.fmt(m.tva) + ' F</b></div><div class="item"><span class="grow">Déjà versé au Trésor</span><b>' + a.fmt(m.paid) + ' F</b></div><div class="item"><b class="grow">Reste à verser</b><b style="font-size:19px">' + a.fmt(s.left) + ' F</b></div><div class="item"><span class="grow muted">Date limite</span><span>' + frDate(s.dl) + '</span></div></div>' +
        (m.pays.length ? '<div class="card list"><div class="card-h">Paiements au Trésor</div>' + m.pays.map(function (p) { return '<div class="item"><div class="grow">' + a.fmt(p.amount) + ' F · ' + esc(PAYM[p.acc] || p.acc || '') + '<div class="small muted">quittance ' + esc(p.receipt || '') + ' · ' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(ms(p.at)))) + ' · ' + esc(p.byName || '') + '</div></div></div>'; }).join('') + '</div>' : '') +
        '<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn ghost" id="tmP">PDF du mois</button><button class="btn ghost" id="tmX">Excel du mois</button>' + (boss && s.left > 0 && s.k !== 'cur' ? '<button class="btn" id="tmPay">J\'ai payé au Trésor</button>' : '') + '</div>' +
        '<div class="card list"><div class="card-h">Le détail : chaque facture</div>' + (m.rows.length ? m.rows.map(function (r) { return '<div class="item' + (r.cancelled ? ' muted' : '') + '"><div class="grow"><b>' + esc(r.no) + '</b>' + (r.cancelled ? ' <span class="badge grey">annulée</span>' : '') + '<div class="small muted">' + frDate(r.day) + ' · ' + esc(r.client) + '</div></div><div style="text-align:right"><div class="small muted">HT ' + a.fmt(r.ht) + '</div><b>TVA ' + a.fmt(r.tva) + ' F</b></div></div>'; }).join('') : '<div class="empty">Aucune facture Saloum Univers Services Groupe ce mois-ci.</div>') + '</div>',
        function (sh) {
          sh.querySelector('#tmP').onclick = function () { var b = this; b.disabled = true; monthPdf(m).then(function () { b.disabled = false; a.log('compta', a.myName() + ' a téléchargé le PDF de la TVA de ' + mLabel(ym)); }).catch(function () { b.disabled = false; a.toast('PDF impossible pour le moment'); }); };
          sh.querySelector('#tmX').onclick = function () { csv(monthRows(m), 'TVA-Saloum-Univers-Services-Groupe-' + ym + '.csv'); };
          var pb = sh.querySelector('#tmPay'); if (pb) pb.onclick = function () { paySheet(ym); };
        });
    };
    var paySheet = function (ym) {
      var m = M[ym], s = stateOf(m, t);
      a.sheet('<h2>Paiement de la TVA de ' + esc(mLabel(ym)) + '</h2><div class="note">À remplir après avoir payé au Trésor. L\'argent sort du compte TVA. La ligne est signée, datée et ne peut pas être effacée.</div>' +
        '<label class="field"><span>Montant payé (F) *</span><input class="input" id="tpA" type="number" inputmode="numeric" value="' + s.left + '"></label>' +
        '<div class="field"><span>Payé comment</span><div class="roles">' + Object.keys(PAYM).map(function (k, i) { return '<label class="choice"><input type="radio" name="tpM" value="' + k + '"' + (k === 'banque' ? ' checked' : '') + '><b>' + PAYM[k] + '</b></label>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Numéro de la quittance *</span><input class="input" id="tpR" maxlength="40" placeholder="ex. le numéro écrit sur le reçu du Trésor"></label>' +
        '<button class="btn full" id="tpGo">Enregistrer le paiement</button>', function (sh, close) {
          sh.querySelector('#tpGo').onclick = function () {
            var amt = Math.round(+sh.querySelector('#tpA').value || 0), rc = sh.querySelector('#tpR').value.trim().slice(0, 40), how = sh.querySelector('input[name=tpM]:checked').value;
            if (!(amt > 0)) return a.toast('Écrivez le montant payé');
            if (rc.length < 2) return a.toast('Écrivez le numéro de la quittance');
            var b = this; b.disabled = true;
            a.db.collection('cashMoves').add({ type: 'tva', month: ym, acc: how, to: '', amount: amt, acct: (window.SU_ACCT && window.SU_ACCT.tva && window.SU_ACCT.tva()) || 'acc-tva', receipt: rc, note: 'Paiement TVA ' + mLabel(ym), by: a.S.email, byName: a.myName(), at: a.TS() })
              .then(function () { a.log('argent', a.myName() + ' a payé la TVA de ' + mLabel(ym) + ' au Trésor : ' + a.fmt(amt) + ' F (' + PAYM[how] + ', quittance ' + rc + ')'); close(); a.toast('Paiement enregistré'); reload(); })
              .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    };
    var reload = function (force) { load(force !== false).then(function (x) { M = x; draw(); }).catch(function () { var L = document.getElementById('tvL'); if (L) L.innerHTML = '<div class="empty">Lecture impossible pour le moment.</div>'; }); };
    var root = document.querySelector('main');
    root.addEventListener('click', function (e) {
      var y = e.target.closest('[data-y]'); if (y) { year = y.dataset.y; draw(); return; }
      var p = e.target.closest('[data-pay]'); if (p) { paySheet(p.dataset.pay); return; }
      var r = e.target.closest('[data-m]'); if (r && r.closest('#tvL')) { monthSheet(r.dataset.m); return; }
      if (e.target.closest('#tvYP')) { var bt = e.target.closest('#tvYP'); bt.disabled = true; yearPdf(year, (window.__tvList || []).slice().reverse()).then(function () { bt.disabled = false; }).catch(function () { bt.disabled = false; a.toast('PDF impossible pour le moment'); }); return; }
      if (e.target.closest('#tvYX')) { var L2 = (window.__tvList || []).slice().reverse(); csv([['Mois', 'Factures', 'Hors TVA (F)', 'TVA (F)', 'Versé au Trésor (F)', 'Reste (F)', 'Date limite']].concat(L2.map(function (m) { var s = stateOf(m, t); return [mLabel(m.ym), m.n, m.ht, m.tva, m.paid, s.left, frDate(s.dl)]; })), 'TVA-Saloum-Univers-Services-Groupe-' + year + '.csv'); }
    });
    reload(false);
  };
  window.SU_TVA = { load: load, alert: alert, stateOf: stateOf };
})();
