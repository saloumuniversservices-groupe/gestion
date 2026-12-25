/* TVA de Saloum Univers Services Groupe : combien verser au Trésor chaque mois, sans faire de calcul.
   La TVA est comptée à la date de la facture (même si le client n'a pas encore payé).
   Chaque mois : factures Saloum Univers Services Groupe avec TVA, montant hors TVA, TVA, déjà payé au Trésor, reste, date limite (le 15 du mois suivant).
   Le gérant note le paiement au Trésor (montant, moyen, numéro de quittance) : le compte TVA redescend.
   Page plus claire et touche « Versement au Trésor » toujours en haut (Cheikh, 25/12/2026, photo de l'ordinateur de Mandiaye : « ce n'est pas très clair, et il doit y avoir une touche
   de versement au Trésor », v996) : combien verser et avant quand, le calcul (factures avec TVA et sans TVA séparées, déjà versé, reste, argent mis de côté), quoi faire chaque mois, et chaque versement noté.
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
      var mo = function (ym) { return M[ym] || (M[ym] = { ym: ym, n: 0, ht: 0, tva: 0, ttc: 0, cancelled: 0, paid: 0, pays: [], rows: [], nT: 0, htT: 0 }); }; /* nT, htT : seulement les factures qui ont de la TVA */
      r[0].forEach(function (s) {
        var sub = s.sub || {}, rate = +sub.rate || 0; if (!s.day) return;
        var m = mo(s.day.slice(0, 7)), ht = Math.round(+sub.ht || (rate ? 0 : (+s.total || 0))), tva = Math.round(+sub.tva || 0);
        var row = { day: s.day, no: s.no || '', client: (s.client && s.client.name) || 'Client au comptoir', ht: ht || Math.round((+s.total || 0) - tva), tva: tva, ttc: Math.round(+s.total || 0), rate: rate, cancelled: s.status === 'annulee', id: s.id };
        m.rows.push(row);
        if (row.cancelled) { m.cancelled++; return; }
        m.n++; m.ht += row.ht; m.tva += row.tva; m.ttc += row.ttc; if (row.tva > 0) { m.nT++; m.htT += row.ht; if (row.rate) m.rate = m.rate && m.rate !== row.rate ? -1 : row.rate; }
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

  /* Le versement au Trésor : une seule fenêtre, ouverte depuis la page TVA, le mois, ou le compte TVA de Comptes de caisse. ym0 : le mois proposé ; done : appelé une fois enregistré. */
  function pretty(ym) { var l = mLabel(ym); return l.charAt(0).toUpperCase() + l.slice(1); }
  function of(l) { return /^[aeiouyâéèêîôû]/i.test(l) ? 'd\'' + l : 'de ' + l; }
  function cleanNo(x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function paySheet(ym0, done) {
    var a = A(), esc = a.esc, t = today(), F = function (v) { return a.fmt(Math.round(v)) + ' F'; };
    return load(true).then(function (M) {
      var L = Object.keys(M).sort().map(function (k) { return { ym: k, m: M[k], s: stateOf(M[k], t) }; }).filter(function (x) { return x.s.left > 0; });
      if (!L.length) { a.toast('Rien à verser : toute la TVA est déjà versée'); return; }
      var cur = L.filter(function (x) { return x.ym === ym0; })[0] || L[0], bal = null; accBal().then(function (b) { bal = b; });
      a.sheet('<h2>Versement au Trésor</h2><div class="note">À noter après avoir payé la TVA au Trésor. Payez avec l\'argent de la TVA mis de côté : il sort du compte TVA, l\'argent de l\'entreprise ne bouge pas.</div>' +
        '<div class="field"><span>TVA de quel mois</span><div class="roles">' + L.map(function (x) { return '<label class="choice"><input type="radio" name="tpY" value="' + x.ym + '"' + (x === cur ? ' checked' : '') + '><span><b>' + esc(pretty(x.ym)) + '</b><span class="small muted" style="display:block">reste ' + F(x.s.left) + (x.s.k === 'late' ? ' · en retard' : x.s.k === 'cur' ? ' · mois pas fini' : ' · avant le ' + frDate(x.s.dl)) + '</span></span></label>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Montant versé (F) *</span><input class="input" id="tpA" type="number" inputmode="numeric" value="' + cur.s.left + '"></label><div class="small" id="tpI"></div>' +
        '<div class="field"><span>Payé comment *</span><div class="roles">' + Object.keys(PAYM).map(function (k) { return '<label class="choice"><input type="radio" name="tpM" value="' + k + '"><span><b>' + PAYM[k] + '</b>' + (k === 'banque' ? '<span class="small muted" style="display:block">virement ou chèque</span>' : '') + '</span></label>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Numéro de la quittance *</span><input class="input" id="tpR" maxlength="40" placeholder="écrit sur le reçu du Trésor"></label>' +
        '<button class="btn full" id="tpGo">Enregistrer le versement</button>', function (sh, close) {
          var $ = function (q) { return sh.querySelector(q); }, amt = function () { return Math.round(+$('#tpA').value || 0); };
          var info = function () { var v = amt(), r = cur.s.left - v, old = cur.m.paid ? 'Déjà versé pour ce mois : ' + F(cur.m.paid) + '. ' : '';
            $('#tpI').innerHTML = !(v > 0) ? '' : old + (r > 0 ? 'Il restera <b>' + F(r) + '</b> à verser pour ' + esc(mLabel(cur.ym)) + '.' : r < 0 ? '<b style="color:#8f1d1d">C\'est ' + F(-r) + ' de plus que la TVA de ce mois.</b>' : 'Toute la TVA ' + esc(of(mLabel(cur.ym))) + ' sera versée.') + (cur.s.k === 'cur' ? ' Le mois n\'est pas fini : les prochaines factures avec TVA s\'ajouteront.' : ''); };
          info(); $('#tpA').oninput = info;
          sh.querySelectorAll('input[name=tpY]').forEach(function (e) { e.onchange = function () { cur = L.filter(function (x) { return x.ym === e.value; })[0]; $('#tpA').value = cur.s.left; info(); }; });
          $('#tpGo').onclick = function () {
            var v = amt(), rc = $('#tpR').value.trim().slice(0, 40), h = $('input[name=tpM]:checked'), b = this, W = [], nm = mLabel(cur.ym);
            if (!(v > 0)) return a.toast('Écrivez le montant versé');
            if (!h) return a.toast('Touchez d\'abord comment c\'est payé');
            if (cleanNo(rc).length < 2) return a.toast('Écrivez le numéro de la quittance');
            var same = []; Object.keys(M).forEach(function (k) { M[k].pays.forEach(function (p) { if (cleanNo(p.receipt) === cleanNo(rc)) same.push(k); }); });
            if (same.indexOf(cur.ym) >= 0) return a.toast('Déjà noté : la quittance ' + rc + ' est déjà enregistrée pour ' + nm);
            if (same.length) W.push('<b>Cette quittance est déjà notée pour ' + esc(mLabel(same[0])) + '.</b> Une même quittance peut payer deux mois ; sinon, vérifiez le numéro.');
            if (v > cur.s.left) W.push('<b>Plus que la TVA ' + esc(of(nm)) + '.</b> Il reste ' + F(cur.s.left) + ' à verser. Une pénalité de retard se note à part, dans Dépenses.');
            if (bal !== null && v - bal > 1000) W.push('<b>Pas assez d\'argent dans le compte TVA.</b> Il y a ' + F(Math.max(0, bal)) + ' de côté : il se remplit quand les clients paient leurs factures.');
            if (window.SU_VERIF && window.SU_VERIF.gate(b, { lines: [{ m: h.value === 'banque' ? 'cbao' : h.value, a: v }], to: 'Trésor', what: 'Versement au Trésor · TVA ' + of(nm), warn: W, noPlace: true })) return;
            b.disabled = true;
            a.db.collection('cashMoves').add({ type: 'tva', month: cur.ym, acc: h.value, to: '', amount: v, acct: (window.SU_ACCT && window.SU_ACCT.tva && window.SU_ACCT.tva()) || 'acc-tva', receipt: rc, note: 'Versement au Trésor, TVA ' + of(nm), by: a.S.email, byName: a.myName(), at: a.TS() })
              .then(function () { a.log('argent', a.myName() + ' a versé la TVA ' + of(nm) + ' au Trésor : ' + F(v) + ' (' + PAYM[h.value] + ', quittance ' + rc + ')'); close(); a.toast('Versement au Trésor enregistré : ' + F(v)); C.p = null; if (done) done(); })
              .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    }).catch(function () { a.toast('Lecture impossible pour le moment'); });
  }
  /* L'argent de la TVA mis de côté : le solde du compte TVA, le même que dans Comptes de caisse. */
  function accBal() { var c = window.SU_ACCT; return c && c.tvaBal ? c.tvaBal().catch(function () { return null; }) : Promise.resolve(null); }

  var year = '', ZERO = function (ym) { return { ym: ym, n: 0, ht: 0, tva: 0, ttc: 0, cancelled: 0, paid: 0, pays: [], rows: [], nT: 0, htT: 0 }; };
  window.SU_VIEWS.tva = function () {
    var a = A(), esc = a.esc, boss = !!a.S.manager, F = function (v) { return a.fmt(Math.round(v)) + ' F'; };
    if (!a.can(['comptable'])) { a.shell('tva', '<div class="card"><div class="empty">Réservé au gérant et au comptable.</div></div>'); return; }
    var t = today(); if (!year) year = t.slice(0, 4);
    var stp = function (n, h, x) { return '<div class="tv-st"><i>' + n + '</i><div><b>' + h + '</b><div class="small">' + x + '</div></div></div>'; };
    a.shell('tva', '<div class="stack" id="tvR"><div class="head"><div><h1>TVA à verser au Trésor</h1><div class="muted">Saloum Univers Services Groupe. La TVA est payée par le client sur la facture ; ce n\'est pas l\'argent de l\'entreprise, on le verse au Trésor chaque mois.</div></div></div>' +
      '<div id="tvNow"><div class="card"><div class="empty">Calcul…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Quoi faire chaque mois</span></div><div class="tv-sts">' + stp(1, 'Pendant le mois : rien', 'Le logiciel compte la TVA de chaque facture ; quand le client paie, elle est mise de côté dans le compte TVA.') + stp(2, 'Du 1er au 15 du mois suivant : déclarer et payer', 'Le comptable déclare sur eTax (DGID) avec le PDF ou l\'Excel du mois, puis on paie au Trésor.') + stp(3, 'Juste après : « Versement au Trésor »', 'On note le montant, comment c\'est payé et le numéro de la quittance.') + '</div></div>' +
      '<div class="chips" id="tvY"></div><div class="card"><div class="card-h"><span>Mois par mois</span><span class="row" style="gap:6px"><button class="btn sm ghost" id="tvYP">PDF de l\'année</button><button class="btn sm ghost" id="tvYX">Excel de l\'année</button></span></div><div class="list" id="tvL"><div class="empty">Calcul…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Versements déjà faits au Trésor</span></div><div class="list" id="tvP"><div class="empty">Calcul…</div></div></div>' +
      '<div class="small muted">La TVA compte à la date de la facture, même si le client n\'a pas encore payé. Une facture annulée ne compte plus. La TVA payée à vos fournisseurs n\'est pas déduite ici : le comptable vérifie avant de déclarer.</div></div>');
    var M = {}, bal = null, open = null, root = document.getElementById('tvR');
    var payTxt = function (p) { return 'quittance ' + esc(p.receipt || '') + ' · noté le ' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(ms(p.at) || Date.now()))) + ' · ' + esc(p.byName || ''); };
    var line = function (n, x, v, cl) { return '<div class="item' + (cl ? ' ' + cl : '') + '"><span class="grow">' + n + (x ? '<div class="small muted">' + x + '</div>' : '') + '</span><b>' + v + '</b></div>'; };
    /* Le calcul d'un mois, ligne par ligne : on voit d'où vient le chiffre. */
    var calc = function (m, s) {
      var n0 = m.n - m.nT;
      return line('TVA des factures', m.nT + ' facture' + (m.nT > 1 ? 's' : '') + ' avec TVA · ' + F(m.htT) + ' hors TVA' + (m.rate > 0 ? ' × ' + m.rate + ' %' : ''), F(m.tva)) +
        (n0 ? line('Factures sans TVA', n0 + ' facture' + (n0 > 1 ? 's' : '') + ' · ' + F(m.ht - m.htT) + ' (fruits, légumes, chargements…)', '0 F') : '') +
        line('Déjà versé au Trésor', '', m.paid ? '− ' + F(m.paid) : '0 F') + line('<b>Reste à verser</b>', '', '<span class="tv-lf">' + F(s.left) + '</span>');
    };
    var draw = function () {
      if (!document.getElementById('tvY')) return; /* on a déjà quitté la page */
      var yrs = {}; Object.keys(M).forEach(function (k) { yrs[k.slice(0, 4)] = 1; }); yrs[t.slice(0, 4)] = 1;
      document.getElementById('tvY').innerHTML = Object.keys(yrs).sort().reverse().map(function (y) { return '<button class="chip' + (y === year ? ' on' : '') + '" data-y="' + y + '">' + y + '</button>'; }).join('');
      /* En haut : le mois à régler (le plus vieux pas versé), sinon le mois en cours. */
      var keys = Object.keys(M).sort(), late = keys.filter(function (k) { return k < t.slice(0, 7) && stateOf(M[k], t).left > 0; }), cur = M[t.slice(0, 7)] || ZERO(t.slice(0, 7)), m = late.length ? M[late[0]] : cur, s = stateOf(m, t), n = nextYm(m.ym);
      var btn = boss ? '<button class="btn" data-pay="' + m.ym + '">Versement au Trésor</button>' : '<div class="small">Après le paiement, Mandiaye touche ici « Versement au Trésor ».</div>', cs = stateOf(cur, t);
      var when = s.k === 'late' ? 'La date limite était le ' + frDate(s.dl) + ' : il peut y avoir une pénalité.' : s.k === 'due' ? 'À payer au plus tard le ' + frDate(s.dl) + '.' : 'À payer du 1er au 15 ' + esc(mLabel(n)) + '. Le mois n\'est pas fini : ce chiffre monte à chaque facture avec TVA.';
      document.getElementById('tvNow').innerHTML =
        '<div class="tv-big ' + (s.left ? s.k : 'ok') + '"><div class="tv-t">' + (s.k === 'late' ? 'EN RETARD · ' : '') + 'TVA ' + esc(of(mLabel(m.ym))) + (m === cur ? ' · mois en cours' : '') + '</div>' +
        (s.left ? '<b>' + F(s.left) + '</b><div class="tv-w">à verser au Trésor</div><div class="small">' + when + '</div>' + btn : '<b>Rien à verser</b><div class="small">' + (m.paid ? 'Tout est versé pour ce mois : ' + F(m.paid) + '.' : 'Aucune facture avec TVA ce mois-ci.') + '</div>') + '</div>' +
        (late.length > 1 ? '<div class="note warn" style="margin-top:10px"><div>Il y a encore ' + (late.length - 1) + ' autre' + (late.length > 2 ? 's' : '') + ' mois à verser : ' + late.slice(1).map(function (k) { return esc(mLabel(k)) + ' (' + F(stateOf(M[k], t).left) + ')'; }).join(', ') + '.</div></div>' : '') +
        '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Le calcul ' + esc(of(mLabel(m.ym))) + '</span></div>' + calc(m, s) +
        (bal === null ? '' : '<a class="item" href="#/caisses" style="color:inherit;text-decoration:none"><span class="grow">Argent de la TVA mis de côté<div class="small muted">compte TVA, dans Comptes de caisse' + (s.left > bal ? ' · il manque ' + F(s.left - bal) + ' : ce compte se remplit quand les clients paient' : '') + '</div></span><b>' + (bal < 0 ? '− ' : '') + F(Math.abs(bal)) + '</b></a>') + '</div>' +
        '<div class="small tv-ps ' + (late.length ? 'no' : 'ok') + '">' + (late.length ? 'Mois passés : ' + late.length + ' pas encore versé' + (late.length > 1 ? 's' : '') + '.' : '✔ Mois passés : rien en retard.') + (late.length && cs.left ? ' Mois en cours (' + esc(mLabel(cur.ym)) + ') : ' + F(cs.left) + ' pour le moment.' : '') + '</div>';
      var list = keys.filter(function (k) { return k.slice(0, 4) === year; }).map(function (k) { return M[k]; });
      for (var i = 1; i <= 12; i++) { var ym = year + '-' + (i < 10 ? '0' : '') + i; if (ym > t.slice(0, 7)) break; if (!M[ym]) list.push(ZERO(ym)); }
      list.sort(function (x, y) { return x.ym < y.ym ? 1 : -1; });
      window.__tvList = list;
      var tot = list.reduce(function (o, m) { o.ht += m.ht; o.tva += m.tva; o.paid += m.paid; o.n += m.n; return o; }, { ht: 0, tva: 0, paid: 0, n: 0 });
      var sh0 = list.filter(function (m) { return m.nT || m.paid || m.ym === t.slice(0, 7); }), no0 = list.length - sh0.length; /* un mois sans TVA n'a rien à montrer : dit en une ligne */
      document.getElementById('tvL').innerHTML = sh0.map(function (m) {
        var s = stateOf(m, t);
        return '<button class="item tv-row" data-m="' + m.ym + '"><div class="grow"><b>' + esc(pretty(m.ym)) + '</b><div class="small muted">' + (m.nT ? m.nT + ' facture' + (m.nT > 1 ? 's' : '') + ' avec TVA' : 'aucune facture avec TVA') + (m.paid ? ' · versé ' + F(m.paid) + (s.left ? ' · reste ' + F(s.left) : '') : '') + '</div></div><div style="text-align:right"><b>' + F(m.tva) + '</b><div><span class="badge tv-' + s.k + '">' + esc(s.k === 'ok' ? 'Versé' : s.label) + '</span></div></div></button>';
      }).join('') + (no0 ? '<div class="item"><span class="grow small muted">' + (no0 > 1 ? 'Les ' + no0 + ' autres mois' : 'L\'autre mois') + ' de ' + esc(year) + ' : aucune facture avec TVA, rien à verser.</span></div>' : '') + '<div class="item"><b class="grow">Total ' + esc(year) + '</b><div style="text-align:right"><b>' + F(tot.tva) + ' de TVA</b><div class="small muted">versé ' + F(tot.paid) + ' · reste ' + F(Math.max(0, tot.tva - tot.paid)) + '</div></div></div>';
      var P = []; keys.forEach(function (k) { if (k.slice(0, 4) === year) M[k].pays.forEach(function (p) { P.push([k, p]); }); }); P.sort(function (x, y) { return ms(y[1].at) - ms(x[1].at); });
      document.getElementById('tvP').innerHTML = P.map(function (x) { return line('<b>TVA ' + esc(of(mLabel(x[0]))) + '</b> · ' + esc(PAYM[x[1].acc] || x[1].acc || ''), payTxt(x[1]), F(x[1].amount)); }).join('') || '<div class="empty">Aucun versement noté en ' + esc(year) + '.</div>';
      if (open && document.body.contains(open.sh)) open.paint(); /* la fenêtre du mois, restée dessous, suit (règle du Retour) */
    };
    var monthSheet = function (ym) {
      a.sheet('<h2>TVA ' + esc(of(mLabel(ym))) + '</h2><div id="tmB"></div>', function (sh) {
        var was = '', paint = function () {
          var m = M[ym] || ZERO(ym), s = stateOf(m, t), h = '<div class="card list">' + calc(m, s) + line('Date limite', '', frDate(s.dl)) + '</div>' +
            (boss && s.left > 0 ? '<button class="btn full" data-tm="pay" style="margin-top:10px">Versement au Trésor</button>' : '') +
            '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn ghost" data-tm="pdf">PDF du mois</button><button class="btn ghost" data-tm="xls">Excel du mois</button></div>' +
            (m.pays.length ? '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Versements au Trésor</span></div>' + m.pays.map(function (p) { return line(esc(PAYM[p.acc] || p.acc || ''), payTxt(p), F(p.amount)); }).join('') + '</div>' : '') +
            '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Chaque facture du mois</span>' + (m.cancelled ? '<span class="small muted">' + m.cancelled + ' annulée' + (m.cancelled > 1 ? 's' : '') + ', pas comptée' + (m.cancelled > 1 ? 's' : '') + '</span>' : '') + '</div>' + (m.rows.length ? m.rows.slice().sort(function (x, y) { return (y.tva > 0) - (x.tva > 0); }).map(function (r) { return '<div class="item' + (r.cancelled ? ' muted' : '') + '"><div class="grow"><b>' + esc(r.no) + '</b>' + (r.cancelled ? ' <span class="badge grey">annulée</span>' : '') + '<div class="small muted">' + frDate(r.day) + ' · ' + esc(r.client) + '</div></div><div style="text-align:right"><div class="small muted">' + (r.tva ? 'hors TVA ' : '') + F(r.ht) + '</div><b>' + (r.tva ? 'TVA ' + F(r.tva) : 'sans TVA') + '</b></div></div>'; }).join('') : '<div class="empty">Aucune facture Saloum Univers Services Groupe ce mois-ci.</div>') + '</div>';
          if (h !== was) { was = h; sh.querySelector('#tmB').innerHTML = h; }
        };
        paint(); open = { sh: sh, paint: paint };
        sh.querySelector('#tmB').onclick = function (e) {
          var b = e.target.closest('[data-tm]'), m = M[ym] || ZERO(ym); if (!b) return;
          if (b.dataset.tm === 'pay') paySheet(ym, reload); /* par-dessus : le Retour revient au mois */
          else if (b.dataset.tm === 'xls') csv(monthRows(m), 'TVA-Saloum-Univers-Services-Groupe-' + ym + '.csv');
          else { b.disabled = true; monthPdf(m).then(function () { b.disabled = false; a.log('compta', a.myName() + ' a téléchargé le PDF de la TVA de ' + mLabel(ym)); }).catch(function () { b.disabled = false; a.toast('PDF impossible pour le moment'); }); }
        };
      });
    };
    var reload = function (force) { if (force !== false) accBal().then(function (b) { bal = b; draw(); }); load(force !== false).then(function (x) { M = x; draw(); }).catch(function () { var L = document.getElementById('tvL'); if (L) L.innerHTML = '<div class="empty">Lecture impossible pour le moment.</div>'; }); };
    root.addEventListener('click', function (e) {
      var y = e.target.closest('[data-y]'); if (y) { year = y.dataset.y; draw(); return; }
      var p = e.target.closest('[data-pay]'); if (p) { paySheet(p.dataset.pay, reload); return; }
      var r = e.target.closest('[data-m]'); if (r && r.closest('#tvL')) { monthSheet(r.dataset.m); return; }
      if (e.target.closest('#tvYP')) { var bt = e.target.closest('#tvYP'); bt.disabled = true; yearPdf(year, (window.__tvList || []).slice().reverse()).then(function () { bt.disabled = false; }).catch(function () { bt.disabled = false; a.toast('PDF impossible pour le moment'); }); return; }
      if (e.target.closest('#tvYX')) { var L2 = (window.__tvList || []).slice().reverse(); csv([['Mois', 'Factures', 'Hors TVA (F)', 'TVA (F)', 'Versé au Trésor (F)', 'Reste (F)', 'Date limite']].concat(L2.map(function (m) { var s = stateOf(m, t); return [mLabel(m.ym), m.n, m.ht, m.tva, m.paid, s.left, frDate(s.dl)]; })), 'TVA-Saloum-Univers-Services-Groupe-' + year + '.csv'); }
    });
    reload(false); accBal().then(function (b) { bal = b; if (Object.keys(M).length) draw(); });
  };
  window.SU_TVA = { load: load, alert: alert, stateOf: stateOf, pay: paySheet };
})();
