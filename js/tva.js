/* TVA de Saloum Univers Services Groupe : combien verser au Trésor chaque mois, sans faire de calcul.
   La TVA est comptée à la date de la facture (même si le client n'a pas encore payé).
   Chaque mois : factures Saloum Univers Services Groupe avec TVA, montant hors TVA, TVA, déjà payé au Trésor, reste, date limite (le 15 du mois suivant).
   Le gérant note le paiement au Trésor (montant, moyen, numéro de quittance) : le compte TVA redescend.
   Page plus claire et touche « Versement au Trésor » toujours en haut (Cheikh, 25/12/2026, photo de l'ordinateur de Mandiaye : « ce n'est pas très clair, et il doit y avoir une touche
   de versement au Trésor », v996) : combien verser et avant quand, le calcul (factures avec TVA et sans TVA séparées, déjà versé, reste, argent mis de côté), quoi faire chaque mois, et chaque versement noté.
   La TVA payée sur les achats est retirée (Cheikh, 25/12/2026 : « dans Achats, si l'entreprise est Saloum Univers Services Groupe, il doit prendre la TVA en compte, et même les achats des
   biens de l'entreprise », v997) : à verser = TVA des factures − TVA des achats − TVA des achats pas encore utilisée des mois d'avant. Voir chain(), et inBox() / inBind() (« Achat de quelle
   société », « TVA sur la facture du fournisseur ») utilisés par Achats, Achats pour l'entreprise et Patrimoine.
   La différence se voit d'un coup (Cheikh, 25/12/2026, photo de la page : « il faut ajouter ici une autre case pour faire la différence de ce qu'on doit verser », « les calculs doivent
   toujours être justes », v998) : [TVA de vos factures] − [TVA de vos achats] (− [Déjà versé]) = différence à verser ; chaque case montre son détail ; faults() vérifie chaque facture et
   dit ce qui peut rendre le chiffre faux (facture mal calculée, articles rendus). Mêmes règles que tvaVerif() du relais. Pas d'avertissement pour les achats dont la société n'est pas dite (Cheikh, même jour,
   v999 : « supprimer cet avertissement ») : leur liste (noCo()) est seulement dans le détail de la case « TVA de vos achats ».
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

  /* ---------- La TVA payée sur les achats (v997) ----------
     Sur un achat (purchases), un achat pour l'entreprise (companyBuys) ou un bien (assets) : company, tva (F, la part de TVA dans ce qu'on paie), tvaHow (« plus » : prix écrits hors TVA,
     « dans » : prix TVA comprise), tvaDay (date de la facture du fournisseur : elle donne le mois), invoiceRef. Le total est toujours ce qu'on paie au fournisseur. */
  var RATE = 18, CO = { SA: 'Saloum Automobile', SUNUS: 'Saloum Univers Services Groupe' }, LOGO = { SA: 'img/saloum-automobile.png', SUNUS: 'img/logo-su.png' };
  var BUY = { purchases: ['Achat', '#/achats/'], companyBuys: ['Achat pour l\'entreprise', ''], assets: ['Bien', '#/patrimoine/'] };
  function vOf(t, how) { return how === 'plus' ? Math.round(t * RATE / 100) : how === 'dans' ? Math.round(t * RATE / (100 + RATE)) : 0; }
  function vBad(v, T) { return v > (T - v) * RATE / 100 * 1.01 + 5; } /* plus de 18 % du prix hors TVA : une erreur de frappe ; même règle que tvaBad() du relais */
  function dakar(t) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(t || Date.now())); }
  function buyDay(k, x) { return x.tvaDay || x.date || x.buyDate || dakar(ms(x.receivedAt || x.createdAt)); }
  function ZERO(ym) { return { ym: ym, n: 0, ht: 0, tva: 0, ttc: 0, cancelled: 0, paid: 0, pays: [], rows: [], nT: 0, htT: 0, ded: 0, inn: [], cIn: 0, cOut: 0, used: 0, left: 0, back: 0, nc: [] }; }
  /* Mois après mois : la TVA des achats paie d'abord la TVA des factures du mois ; ce qui dépasse sert le mois suivant. Un achat noté après le versement du mois sert donc le mois suivant.
     used : TVA des achats vraiment utilisée ce mois ; back : tout ce qui est utilisé jusqu'à ce mois (l'entreprise l'avait avancé à ses fournisseurs, cet argent lui revient). Même calcul que tvaChain() du relais. */
  function chain(M) {
    var c = 0, back = 0;
    Object.keys(M).sort().forEach(function (k) {
      var m = M[k], av = c + m.ded, x = Math.max(0, m.tva - m.paid); m.cIn = c;
      if (av >= 0) { m.used = Math.min(av, x); m.left = x - m.used; c = av - m.used; } else { m.used = av; m.left = Math.max(0, m.tva - av - m.paid); c = 0; }
      m.cOut = c; back += m.used; m.back = back;
    });
    return M;
  }

  /* Lecture : ventes Saloum Univers Services Groupe, achats avec TVA, et paiements de TVA. */
  var C = { p: null, at: 0 };
  function load(force) {
    if (C.p && !force && Date.now() - C.at < 60e3) return C.p;
    var db = A().db, all = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }); };
    C.at = Date.now();
    var no = {}, buys = function (k) { return all(db.collection(k).where('company', '==', 'SUNUS')).catch(function () { no[k] = 1; return []; }); };
    C.p = Promise.all([all(db.collection('sales').where('company', '==', 'SUNUS')), all(db.collection('cashMoves').where('type', '==', 'tva')), buys('purchases'), buys('companyBuys'), buys('assets'), all(db.collection('accountFixes').where('tva', '==', 'retour')).catch(function () { return []; }), noCo(no)]).then(function (r) {
      var M = {};
      var mo = function (ym) { return M[ym] || (M[ym] = ZERO(ym)); }; /* nT, htT : seulement les factures qui ont de la TVA */
      mo(today().slice(0, 7));
      r[0].forEach(function (s) {
        var sub = s.sub || {}, rate = +sub.rate || 0; if (!s.day) return;
        var m = mo(s.day.slice(0, 7)), ht = Math.round(+sub.ht || (rate ? 0 : (+s.total || 0))), tva = Math.round(+sub.tva || 0);
        var row = { day: s.day, no: s.no || '', client: (s.client && s.client.name) || 'Client au comptoir', ht: ht || Math.round((+s.total || 0) - tva), tva: tva, ttc: Math.round(+s.total || 0), rate: rate, cancelled: s.status === 'annulee', id: s.id, s: s, agro: (s.act || (window.SU_ACT_OF ? window.SU_ACT_OF(s.items || []) : '')) === 'agro' };
        m.rows.push(row);
        if (row.cancelled) { m.cancelled++; return; }
        m.n++; m.ht += row.ht; m.tva += row.tva; m.ttc += row.ttc; if (row.tva > 0) { m.nT++; m.htT += row.ht; if (row.rate) m.rate = m.rate && m.rate !== row.rate ? -1 : row.rate; }
      });
      r[1].forEach(function (p) { if (!p.month) return; var m = mo(p.month); m.paid += Math.round(+p.amount || 0); m.pays.push(p); });
      ['purchases', 'companyBuys', 'assets'].forEach(function (k, i) { r[2 + i].forEach(function (x) {
        var tva = Math.round(+x.tva || 0); if (!(tva > 0) || /^annule/.test(x.status || '')) return;
        var T = Math.round(+(k === 'assets' ? x.buyPrice : x.total) || 0), B = { k: k, id: x.id, no: x.no || '', sup: x.supplierName || x.supplier || x.seller || '', what: k === 'purchases' ? '' : x.name || (x.lines || []).map(function (l) { return l.label; }).join(', '), ref: x.invoiceRef || '' };
        var add = function (day, ttc, v, ret) { var m = mo(day.slice(0, 7)); m.ded += v; m.inn.push(Object.assign({ day: day, ttc: ttc, tva: v, ht: ttc - v, ret: !!ret }, B)); };
        add(buyDay(k, x), T, tva);
        (x.returns || []).forEach(function (y) { if (+y.tva > 0) add(dakar(y.at), -Math.round(y.qty * y.cost) - Math.round(+y.tva), -Math.round(+y.tva), true); }); /* rendu au fournisseur : sa TVA n'est plus récupérée, au mois du retour */
      }); });
      Object.keys(M).forEach(function (k) { var o = function (x, y) { return x.day < y.day ? 1 : x.day > y.day ? -1 : (x.no < y.no ? 1 : -1); }; M[k].rows.sort(o); M[k].inn.sort(o); M[k].pays = window.SU_NEUF(M[k].pays, function (p) { return p.at; }); }); /* la plus récente en haut (v1003) */
      C.back = r[5].reduce(function (t, f) { return t - (f.accTva ? Math.round(+f.amount || 0) : 0); }, 0); C.no = Object.keys(no);
      r[6].forEach(function (x) { var m = M[x.day.slice(0, 7)]; if (m) m.nc.push(x); });
      return rendus(M).then(function () { return chain(M); });
    }).catch(function (e) { C.p = null; throw e; });
    return C.p;
  }
  /* Les achats dont on n'a pas encore dit la société (« Société et TVA de cet achat ») : tant que ce n'est pas dit, leur TVA n'est pas retirée. Mêmes achats que ceux où la touche se montre. */
  function noCo(no) {
    var a = A(), db = a.db, L = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { no.lu = 1; return []; }); };
    return Promise.all([L(db.collection('purchases').orderBy('createdAt', 'desc').limit(300)), L(db.collection('companyBuys')), L(db.collection('assets'))]).then(function (r) {
      var out = [], add = function (k, x, T, sup) { if (!(T > 0) || x.company || /^annule/.test(x.status || '')) return; out.push({ k: k, id: x.id, no: x.no || '', sup: sup || '', day: buyDay(k, x), ttc: Math.round(T) }); };
      r[0].forEach(function (x) { if (x.legacy || x.status !== 'recue' || (x.act || (window.SU_ACT_OF ? window.SU_ACT_OF((x.items || []).map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })) : '')) === 'agro') return; add('purchases', x, +x.total, x.supplierName); });
      r[1].forEach(function (x) { if (x.kind !== 'perso') add('companyBuys', x, +x.total, x.supplier); });
      r[2].forEach(function (x) { if (x.origin === 'achat' && x.status !== 'vendu') add('assets', x, +x.buyPrice, x.name); });
      return out.sort(function (x, y) { return x.day < y.day ? 1 : -1; });
    });
  }
  /* Articles rendus par le client sur une facture avec TVA : la page le dit (faults()), car la TVA de la facture ne baisse pas toute seule. */
  function rendus(M) {
    var by = {}, ids = []; Object.keys(M).forEach(function (k) { M[k].rows.forEach(function (x) { if (x.tva > 0 && !x.cancelled && x.id) { by[x.id] = x; ids.push(x.id); } }); });
    C.rk = true; var P = []; for (var i = 0; i < ids.length; i += 10) P.push(A().db.collection('returns').where('saleId', 'in', ids.slice(i, i + 10)).get().then(function (q) { q.forEach(function (d) { var x = d.data(); if (x.st !== 'annule' && by[x.saleId]) by[x.saleId].back = (by[x.saleId].back || 0) + Math.round(+x.amount || 0); }); }).catch(function () { C.rk = false; }));
    return Promise.all(P);
  }
  /* La vérification du mois, facture par facture : [{ x: la facture, why }]. Vide = tout est juste. */
  function faults(m) {
    var F = function (v) { return A().fmt(Math.round(v)) + ' F'; }, out = [];
    m.rows.forEach(function (x) {
      if (x.cancelled) return; var au = Math.round(x.ht * x.rate / 100), no = function (w) { out.push({ x: x, why: w }); };
      if (x.tva > 0) {
        if (x.rate > 0 && Math.abs(x.tva - au) > 2) no('sa TVA est de ' + F(x.tva) + ', mais ' + x.rate + ' % de ' + F(x.ht) + ' font ' + F(au));
        else if (Math.abs(x.ht + x.tva - x.ttc) > 2) no('hors TVA + TVA font ' + F(x.ht + x.tva) + ', mais son total est ' + F(x.ttc));
        if (x.back) no('le client a rendu des articles (' + F(x.back) + ') : leur TVA n\'est pas encore retirée');
      } else if (!x.agro && x.ttc > 0 && !x.s.legacy) no('elle est sans TVA, et ce n\'est pas une vente Saloum Agro');
    });
    m.inn.forEach(function (x) { if (!x.ret && vBad(x.tva, x.ttc)) out.push({ a: 1, x: x, why: 'la TVA de cet achat (' + F(x.tva) + ') dépasse ' + RATE + ' % de son prix hors TVA (' + F(x.ht) + ')' }); });
    return out;
  }
  function stateOf(m, t) {
    var left = m.left, dl = deadline(m.ym), cur = m.ym === t.slice(0, 7);
    if (!m.tva && !m.paid && !left) return { k: 'zero', label: 'Rien à verser', left: 0, dl: dl };
    if (left <= 0) return { k: 'ok', label: m.paid ? 'Versé' : 'Couvert par les achats', left: 0, dl: dl };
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
      .concat([[], ['Total des factures', '', '', m.ht, m.tva, m.ttc, '']])
      .concat(m.inn.length ? [[], ['Date', 'Facture du fournisseur', 'Fournisseur', 'Hors TVA (F)', 'TVA (F)', 'Total TVA comprise (F)', 'Notre numéro']].concat(m.inn.map(function (r) { return [frDate(r.day), r.ref || 'sans numéro', r.sup, r.ht, r.tva, r.ttc, r.no + (r.ret ? ' (retour)' : '')]; })) : [])
      .concat([[], ['TVA des achats', '', '', '', -m.ded, '', '']]).concat(m.cIn ? [['TVA des achats d\'avant, pas encore utilisée', '', '', '', -m.cIn, '', '']] : []).concat([['Déjà versé au Trésor', '', '', '', -m.paid, '', ''], ['Reste à verser', '', '', '', m.left, '', '']]).concat(m.cOut ? [['Gardé pour le mois suivant', '', '', '', m.cOut, '', '']] : []);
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
    rows.push(['Factures', m.n + ' facture(s)', '', m.ht, m.tva, m.ttc]);
    if (m.inn.length) rows = rows.concat([['', '', '', '', '', ''], ['ACHATS', 'Facture', 'Fournisseur', '', '', '']], m.inn.map(function (r) { return [frDate(r.day), (r.ref || r.no) + (r.ret ? ' (retour)' : ''), r.sup, r.ht, r.tva, r.ttc]; }));
    return pdf('TVA de ' + mLabel(m.ym) + ' · à verser avant le ' + frDate(deadline(m.ym)), head, rows,
      [['TVA des factures', '', '', '', m.tva, ''], ['TVA des achats', '', 'à retirer', '', m.ded, '']].concat(m.cIn ? [['Achats d\'avant', '', 'pas encore utilisée, à retirer', '', m.cIn, '']] : []).concat([['Déjà versé', '', 'au Trésor', '', m.paid, ''], ['Reste à verser', '', '', '', m.left, '']]).concat(m.cOut ? [['Gardé', '', 'pour le mois suivant', '', m.cOut, '']] : []), 'TVA-Saloum-Univers-Services-Groupe-' + m.ym + '.pdf');
  }
  function yearPdf(y, list) {
    var head = [['Mois', 14], ['Factures', 42, 'right'], ['Hors TVA', 62, 'right'], ['TVA factures', 86, 'right'], ['TVA achats', 112, 'right'], ['Versé', 136, 'right'], ['Reste', 156, 'right'], ['État', 176]];
    var t = today(), rows = list.map(function (m) { var s = stateOf(m, t); return [mLabel(m.ym), m.n, m.ht, m.tva, m.ded, m.paid, s.left, s.k === 'ok' ? (m.paid ? 'payé' : 'couvert') : s.k === 'late' ? 'en retard' : s.k === 'zero' ? '' : 'à verser']; });
    var sum = function (k) { return list.reduce(function (a0, m) { return a0 + (m[k] || 0); }, 0); };
    return pdf('TVA de l\'année ' + y + ' · Saloum Univers Services Groupe', head, rows, [['Total ' + y, sum('n'), sum('ht'), sum('tva'), sum('ded'), sum('paid'), sum('left'), '']], 'TVA-Saloum-Univers-Services-Groupe-' + y + '.pdf');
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
      var cur = L.filter(function (x) { return x.ym === ym0; })[0] || L[0], bal = null; accBal().then(function (b) { bal = b; if (inf) inf(); }); var inf = null;
      /* La TVA des achats que l'entreprise avait avancée lui revient au moment du versement (jamais plus que ce qui est dans le compte TVA). */
      var ret = function (v) { var b = cur.m.back - (C.back || 0); return b > 0 ? Math.max(0, Math.min(b, bal === null ? 0 : bal - v)) : b; };
      a.sheet('<h2>Versement au Trésor</h2><div class="note">À noter après avoir payé la TVA au Trésor. Payez avec l\'argent de la TVA mis de côté : il sort du compte TVA, pas de l\'argent de l\'entreprise.</div>' +
        '<div class="field"><span>TVA de quel mois</span><div class="roles">' + L.map(function (x) { return '<label class="choice"><input type="radio" name="tpY" value="' + x.ym + '"' + (x === cur ? ' checked' : '') + '><span><b>' + esc(pretty(x.ym)) + '</b><span class="small muted" style="display:block">reste ' + F(x.s.left) + (x.s.k === 'late' ? ' · en retard' : x.s.k === 'cur' ? ' · mois pas fini' : ' · avant le ' + frDate(x.s.dl)) + '</span></span></label>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Montant versé (F) *</span><input class="input" id="tpA" type="number" inputmode="numeric" value="' + cur.s.left + '"></label><div class="small" id="tpI"></div>' +
        '<div class="field"><span>Payé comment *</span><div class="roles">' + Object.keys(PAYM).map(function (k) { return '<label class="choice"><input type="radio" name="tpM" value="' + k + '"><span><b>' + PAYM[k] + '</b>' + (k === 'banque' ? '<span class="small muted" style="display:block">virement ou chèque</span>' : '') + '</span></label>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Numéro de la quittance *</span><input class="input" id="tpR" maxlength="40" placeholder="écrit sur le reçu du Trésor"></label>' +
        '<button class="btn full" id="tpGo">Enregistrer le versement</button>', function (sh, close) {
          var $ = function (q) { return sh.querySelector(q); }, amt = function () { return Math.round(+$('#tpA').value || 0); };
          var info = function () { var v = amt(), r = cur.s.left - v, old = cur.m.paid ? 'Déjà versé pour ce mois : ' + F(cur.m.paid) + '. ' : '';
            var bk = ret(v), ded = cur.m.used; $('#tpI').innerHTML = !(v > 0) ? '' : (ded > 0 ? 'La TVA de vos achats est déjà retirée : ' + F(ded) + '. ' : '') + old + (r > 0 ? 'Il restera <b>' + F(r) + '</b> à verser pour ' + esc(mLabel(cur.ym)) + '.' : r < 0 ? '<b style="color:#8f1d1d">C\'est ' + F(-r) + ' de plus que la TVA de ce mois.</b>' : 'Toute la TVA ' + esc(of(mLabel(cur.ym))) + ' sera versée.') + (cur.s.k === 'cur' ? ' Le mois n\'est pas fini : les prochaines factures avec TVA s\'ajouteront.' : '') +
              (bk > 0 ? '<br><b>' + F(bk) + ' reviennent dans l\'argent de Saloum Univers Services Groupe</b> : c\'est la TVA que l\'entreprise a déjà payée à ses fournisseurs.' : bk < 0 ? '<br><b>' + F(-bk) + ' de l\'argent de l\'entreprise vont dans le compte TVA</b> : un achat a été annulé ou rendu, sa TVA n\'est plus récupérée.' : ''); };
          inf = info; info(); $('#tpA').oninput = info;
          sh.querySelectorAll('input[name=tpY]').forEach(function (e) { e.onchange = function () { cur = L.filter(function (x) { return x.ym === e.value; })[0]; $('#tpA').value = cur.s.left; info(); }; });
          var FE = window.SU_FRAIS(sh, { sel: 'tpM', amt: amt, act: 'suns', what: function () { return 'versement de la TVA ' + of(mLabel(cur.ym)) + ' au Trésor'; } }); /* les frais sortent de l'argent de l'entreprise, jamais du compte TVA (v1002) */
          $('#tpGo').onclick = function () {
            var v = amt(), rc = $('#tpR').value.trim().slice(0, 40), h = $('input[name=tpM]:checked'), b = this, W = [], nm = mLabel(cur.ym);
            if (!(v > 0)) return a.toast('Écrivez le montant versé');
            if (!h) return a.toast('Touchez d\'abord comment c\'est payé');
            if (cleanNo(rc).length < 2) return a.toast('Écrivez le numéro de la quittance');
            var same = []; Object.keys(M).forEach(function (k) { M[k].pays.forEach(function (p) { if (cleanNo(p.receipt) === cleanNo(rc)) same.push(k); }); });
            if (same.indexOf(cur.ym) >= 0) return a.toast('Déjà noté : la quittance ' + rc + ' est déjà enregistrée pour ' + nm);
            if (same.length) W.push('<b>Cette quittance est déjà notée pour ' + esc(mLabel(same[0])) + '.</b> Une même quittance peut payer deux mois ; sinon, vérifiez le numéro.');
            if (v > cur.s.left) W.push('<b>Plus que la TVA ' + esc(of(nm)) + '.</b> Il reste ' + F(cur.s.left) + ' à verser. Une pénalité de retard se note à part, dans Dépenses.');
            var nf = faults(cur.m).length; if (nf) W.push('<b>À vérifier avant de verser.</b> ' + nf + ' facture' + (nf > 1 ? 's' : '') + ' à regarder : la liste est sur la page « TVA à verser au Trésor ».');
            var bk = ret(v); if (bal !== null && v - bal > 1000) W.push('<b>Pas assez d\'argent dans le compte TVA.</b> Il y a ' + F(Math.max(0, bal)) + ' de côté : il se remplit quand les clients paient leurs factures.');
            if (window.SU_VERIF && window.SU_VERIF.gate(b, { lines: [{ m: h.value === 'banque' ? 'cbao' : h.value, a: v }], to: 'Trésor', what: 'Versement au Trésor · TVA ' + of(nm), warn: W, noPlace: true })) return;
            b.disabled = true;
            var doc = { type: 'tva', month: cur.ym, acc: h.value, to: '', amount: v, acct: (window.SU_ACCT && window.SU_ACCT.tva && window.SU_ACCT.tva()) || 'acc-tva', receipt: rc, note: 'Versement au Trésor, TVA ' + of(nm), by: a.S.email, byName: a.myName(), at: a.TS() };
            var bt = a.db.batch(); bt.set(a.db.collection('cashMoves').doc(), doc); backW(bt, bk, h.value, nm);
            bt.commit().catch(function (e) { if (!bk || !e || e.code !== 'permission-denied') throw e; return a.db.collection('cashMoves').add(doc); }) /* la base refuse la 2e écriture : le versement est quand même noté */
              .then(function () { a.log('argent', a.myName() + ' a versé la TVA ' + of(nm) + ' au Trésor : ' + F(v) + ' (' + PAYM[h.value] + ', quittance ' + rc + ')'); close(); a.toast('Versement au Trésor enregistré : ' + F(v)); FE.save(); C.p = null; if (done) done(); })
              .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    }).catch(function () { a.toast('Lecture impossible pour le moment'); });
  }
  /* La TVA des achats passe du compte TVA à l'argent de Saloum Univers Services Groupe (ou l'inverse si un achat est annulé après) : deux lignes liées, comme un transfert (js/caisses.js). Marquées
     tva: 'retour' ; accTva : la ligne du compte TVA. Seulement après les vrais soldes. md : l'endroit de cet argent. */
  function backW(bt, v, md, nm) {
    var a = A(), S = window.SU_ACCT; if (!v || !S || !S.cut || !S.cut() || !S.tva()) return;
    var t = { id: S.tva(), n: S.name(S.tva()) || 'TVA' }, s = { id: S.co('SUNUS'), n: S.name(S.co('SUNUS')) || CO.SUNUS }, now = Date.now(), x = now.toString(36) + Math.random().toString(36).slice(2, 6);
    var why = v > 0 ? 'TVA déjà payée à nos fournisseurs, retirée de la TVA ' + of(nm) + ' : elle revient à l\'entreprise' : 'TVA d\'un achat annulé ou rendu : elle retourne dans le compte TVA';
    var base = { reason: why, at: now, by: a.S.email, byName: a.myName(), kind: 'transfert', xfer: x, mode: md === 'banque' ? 'cbao' : md, tva: 'retour' };
    bt.set(a.db.collection('accountFixes').doc(), Object.assign({ accId: t.id, accName: t.n, peer: s.id, peerName: s.n, amount: -v, accTva: true }, base));
    bt.set(a.db.collection('accountFixes').doc(), Object.assign({ accId: s.id, accName: s.n, peer: t.id, peerName: t.n, amount: v }, base));
  }
  /* Les achats ont couvert toute la TVA d'un mois fini : rien à verser, mais l'argent mis de côté revient quand même à l'entreprise. */
  function backSheet(v, ym, done) {
    var a = A(), F = function (n) { return a.fmt(Math.round(n)) + ' F'; };
    a.sheet('<h2>Remettre la TVA des achats</h2><div class="note">Rien à verser au Trésor : vos achats ont déjà payé cette TVA. <b>' + F(v) + '</b> quittent le compte TVA et reviennent dans l\'argent de Saloum Univers Services Groupe.</div>' +
      '<div class="field"><span>À quel endroit est cet argent *</span><div class="roles">' + Object.keys(PAYM).map(function (k) { return '<label class="choice"><input type="radio" name="tbM" value="' + k + '"><span><b>' + PAYM[k] + '</b></span></label>'; }).join('') + '</div></div><button class="btn full" id="tbGo">Remettre ' + F(v) + '</button>', function (sh, close) {
      sh.querySelector('#tbGo').onclick = function () {
        var h = sh.querySelector('input[name=tbM]:checked'), b = this; if (!h) return a.toast('Touchez d\'abord où est cet argent'); b.disabled = true;
        var bt = a.db.batch(); backW(bt, v, h.value, mLabel(ym));
        bt.commit().then(function () { a.log('argent', a.myName() + ' a remis ' + F(v) + ' du compte TVA dans ' + CO.SUNUS + ' (TVA déjà payée aux fournisseurs)'); close(); a.toast(F(v) + ' remis dans l\'argent de l\'entreprise'); C.p = null; if (done) done(); })
          .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    });
  }

  /* ---------- « Achat de quelle société » et « TVA sur la facture du fournisseur » : le même bloc partout où l'on note un achat ----------
     inBox(o) rend le bloc ; inBind(fenêtre, o) le fait vivre et rend { get(), paint() }. Rien n'est choisi d'avance.
     o : base() = le total des prix écrits ; vbase() = ce qui porte la TVA (sinon base()) ; no() = pourquoi pas de TVA ici (texte), sinon '' ; agro : achat de Saloum Agro ;
     fixed : le total est déjà enregistré (la TVA est forcément dedans) ; co, how, tva, day, ref : départ ; on(r) : quelque chose a changé.
     get() rend { company, how, tva, total (ce qu'on paie), ht, day, ref }, ou { err } : ce qu'il reste à choisir. */
  var AGROT = 'Achat de Saloum Agro, donc de Saloum Univers Services Groupe. Pas de TVA à récupérer : les fruits et légumes se vendent sans TVA.';
  function inBox(o) {
    var a = A(), esc = a.esc; o = o || {}; if (o.agro) return '<div data-tvi class="note small">' + AGROT + '</div>';
    var HOW = [['non', 'Pas de TVA', 'rien à récupérer']].concat(o.fixed ? [] : [['plus', 'TVA en plus', 'les prix écrits sont hors TVA']]).concat([['dans', 'TVA comprise', 'elle est déjà dans ' + (o.fixed ? 'le total' : 'les prix écrits')]]);
    return '<div data-tvi class="tvi"><div class="field"><span>Achat de quelle société *</span><div class="seg co-seg" id="tvCo">' + ['SA', 'SUNUS'].map(function (k) { return '<button type="button" data-co="' + k + '" class="co-pick co-' + k + (o.co === k ? ' on' : '') + '" data-noic><img class="co-lg" src="' + LOGO[k] + '" alt=""><span class="co-tx">' + CO[k] + '<small>' + (k === 'SA' ? 'pas de TVA' : 'sa TVA se récupère') + '</small></span></button>'; }).join('') + '</div></div>' +
      '<div class="small muted" id="tvN" hidden></div><div id="tvB" hidden><div class="field"><span>TVA sur la facture du fournisseur *</span><div class="roles">' + HOW.map(function (h) { return '<label class="choice"><input type="radio" name="tvHow" value="' + h[0] + '"' + (o.how === h[0] ? ' checked' : '') + '><span><b>' + h[1] + '</b><span class="small muted" style="display:block">' + h[2] + '</span></span></label>'; }).join('') + '</div></div>' +
      '<div id="tvD" hidden><label class="field"><span>TVA de la facture (F)</span><input class="input" id="tvV" type="number" inputmode="numeric" min="0" value="' + (o.tva || '') + '"></label><label class="field"><span>Date de la facture</span><input class="input" id="tvJ" type="date" value="' + esc(o.day || '') + '"></label><label class="field"><span>N° de sa facture</span><input class="input" id="tvR" maxlength="40" placeholder="écrit sur la facture" value="' + esc(o.ref || '') + '"></label>' +
      '<div class="small" id="tvX"></div><div class="card list" id="tvS"></div></div></div></div>';
  }
  function inBind(el, o) {
    var a = A(), F = function (v) { return a.fmt(Math.round(v)) + ' F'; }, q = function (s) { return el.querySelector(s); }, co = o.co || '', hand = +o.tva > 0, T = function () { return Math.max(0, Math.round(o.base())); };
    if (o.agro) return { get: function () { return { company: 'SUNUS', how: 'non', tva: 0, total: T(), ht: T(), day: '', ref: '' }; }, paint: function () {} };
    var how = function () { if (co !== 'SUNUS' || (o.no && o.no())) return 'non'; var c = q('input[name=tvHow]:checked'); return c ? c.value : ''; };
    var read = function () { var h = how(), t = T(), v = h === 'plus' || h === 'dans' ? Math.max(0, Math.round(+q('#tvV').value || 0)) : 0, tt = h === 'plus' ? t + v : t; return { company: co, how: h, tva: v, total: tt, ht: tt - v, day: v ? q('#tvJ').value : '', ref: v ? q('#tvR').value.trim().slice(0, 40) : '' }; };
    var auto = function () { return vOf(o.vbase ? Math.max(0, Math.round(o.vbase())) : T(), how()); };
    var paint = function () {
      var no = co === 'SUNUS' && o.no ? o.no() : '', h = how(), on = h === 'plus' || h === 'dans';
      q('#tvN').hidden = !no; q('#tvN').textContent = no || ''; q('#tvB').hidden = co !== 'SUNUS' || !!no; q('#tvD').hidden = !on;
      if (on && !hand) q('#tvV').value = auto() || '';
      var r = read(), au = on ? auto() : 0;
      if (on) {
        q('#tvS').innerHTML = [['Hors TVA', F(r.ht)], ['TVA à récupérer', F(r.tva)]].map(function (x) { return '<div class="item"><span class="grow muted">' + x[0] + '</span><span>' + x[1] + '</span></div>'; }).join('') + '<div class="item"><b class="grow">' + (o.fixed ? 'Total, il ne change pas' : 'Total à payer au fournisseur') + '</b><b>' + F(r.total) + '</b></div>';
        q('#tvX').innerHTML = [Math.abs(r.tva - au) > Math.max(5, au * 0.01) ? RATE + ' % feraient ' + F(au) + ' : gardez votre montant s\'il est écrit sur la facture.' : '', r.ref ? '' : 'Sans le numéro de sa facture, le Trésor peut refuser cette TVA.'].filter(Boolean).join('<br>');
      }
      if (o.on) o.on(r);
    };
    el.querySelectorAll('#tvCo [data-co]').forEach(function (b) { b.onclick = function () { co = b.dataset.co; el.querySelectorAll('#tvCo [data-co]').forEach(function (x) { x.classList.toggle('on', x === b); }); paint(); if (o.onCo) o.onCo(co); }; });
    el.querySelectorAll('input[name=tvHow]').forEach(function (e) { e.onchange = function () { hand = false; paint(); }; });
    q('#tvV').oninput = function () { hand = this.value !== ''; paint(); }; q('#tvR').oninput = q('#tvJ').onchange = paint; paint();
    return { paint: paint, get: function () {
      var r = read(); if (!co) return { err: 'Choisissez la société qui achète' }; if (!r.how) return { err: 'Dites s\'il y a de la TVA sur la facture du fournisseur' };
      if (r.how !== 'non') { if (!(r.tva > 0)) return { err: 'Écrivez la TVA de la facture' }; if (vBad(r.tva, r.total)) return { err: 'Cette TVA est trop grande : elle dépasse ' + RATE + ' % du prix hors TVA. Vérifiez le montant' }; if (!r.day) return { err: 'Choisissez la date de la facture' }; if (r.day > today()) return { err: 'La date de la facture est dans le futur' }; }
      return r;
    } };
  }
  /* Ce qui s'écrit sur l'achat. */
  function inFields(r) { var o = { company: r.company, tva: r.tva || 0 }; if (r.tva) { o.tvaHow = r.how; o.tvaDay = r.day; if (r.ref) o.invoiceRef = r.ref; } return o; }
  /* Enregistrer un achat avec ces cases. Si les règles de la base les refusent, il s'enregistre sans elles et le relais les écrit juste après. write(o) enregistre et rend une promesse. */
  function safe(k, id, d, V, write) {
    return write(d).catch(function (e) {
      if (!e || e.code !== 'permission-denied' || !V || !V.company) throw e; var o = Object.assign({}, d); ['company', 'tva', 'tvaHow', 'tvaDay', 'invoiceRef'].forEach(function (x) { delete o[x]; });
      return write(o).then(function () { return window.SU_CLIENTS.waCall('/wa/achat/tva', { kind: k, id: id, company: V.company, tva: V.tva || 0, how: V.how, day: V.day || '', ref: V.ref || '', name: A().myName() }).catch(function () { A().toast('Achat enregistré, mais sa TVA n\'est pas notée : ouvrez-le, « Société et TVA de cet achat »'); }); });
    });
  }
  /* Les lignes à montrer sur un achat déjà noté. */
  function inRows(x, total) {
    var a = A(), v = Math.round(+x.tva || 0), row = function (l, n) { return '<div class="item"><span class="grow muted">' + l + '</span><span>' + n + '</span></div>'; };
    return x.company ? row('Société', a.esc(CO[x.company] || '')) + (v ? row('Hors TVA', a.fmt(total - v) + ' F') + row('TVA à récupérer' + (x.tvaDay ? ' · facture du ' + frDate(x.tvaDay) : '') + (x.invoiceRef ? ' · n° ' + a.esc(x.invoiceRef) : ' · sans numéro de facture'), a.fmt(v) + ' F') : '') : '';
  }
  /* « Société et TVA » d'un achat déjà noté : le total ne change pas, la TVA est dedans. Écrit par le relais (/wa/achat/tva), les règles de la base n'acceptent pas ces cases sur un achat. */
  function inEdit(k, x, done) {
    var a = A(), esc = a.esc, T = Math.round(+(k === 'assets' ? x.buyPrice : x.total) || 0), I = null;
    a.sheet('<h2>Société et TVA</h2><div class="small muted">' + esc(BUY[k][0] + ' ' + (x.no || '')) + ' · ' + a.fmt(T) + ' F. Le total et les paiements ne changent pas ; les prochains paiements sortiront du compte de cette société.</div>' +
      inBox({ fixed: true, co: x.company || '', how: x.company ? (+x.tva > 0 ? 'dans' : 'non') : '', tva: x.tva, day: x.tvaDay || (x.company ? '' : buyDay(k, x)), ref: x.invoiceRef }) + '<button class="btn full" id="teGo">Enregistrer</button>', function (sh, close) {
      I = inBind(sh, { fixed: true, base: function () { return T; }, co: x.company || '', tva: x.tva, no: function () { return x.kind === 'perso' ? 'Achat pour la maison : sa TVA ne se récupère pas.' : ''; } });
      sh.querySelector('#teGo').onclick = function () {
        var r = I.get(), b = this; if (r.err) return a.toast(r.err); b.disabled = true;
        window.SU_CLIENTS.waCall('/wa/achat/tva', { kind: k, id: x.id, company: r.company, tva: r.tva, day: r.day, ref: r.ref, name: a.myName() }).then(function (j) { if (!j || !j.ok) throw j || {}; C.p = null; close(); a.toast(r.tva ? 'TVA notée : ' + a.fmt(r.tva) + ' F à récupérer' : 'Société notée'); if (done) done(j); })
          .catch(function (e) { b.disabled = false; a.toast(e && e.error ? 'Pas fait : ' + e.error : 'Refusé (' + ((e && e.status) || 'réseau') + ')'); });
      };
    });
  }
  /* L'argent de la TVA mis de côté : le solde du compte TVA, le même que dans Comptes de caisse. */
  function accBal() { var c = window.SU_ACCT; return c && c.tvaBal ? c.tvaBal().catch(function () { return null; }) : Promise.resolve(null); }

  var year = '';
  window.SU_VIEWS.tva = function () {
    var a = A(), esc = a.esc, boss = !!a.S.manager, F = function (v) { return a.fmt(Math.round(v)) + ' F'; };
    if (!a.can(['comptable'])) { a.shell('tva', '<div class="card"><div class="empty">Réservé au gérant et au comptable.</div></div>'); return; }
    var t = today(); if (!year) year = t.slice(0, 4);
    var stp = function (n, h, x) { return '<div class="tv-st"><i>' + n + '</i><div><b>' + h + '</b><div class="small">' + x + '</div></div></div>'; };
    a.shell('tva', '<div class="stack" id="tvR"><div class="head"><div><h1>TVA à verser au Trésor</h1><div class="muted">Saloum Univers Services Groupe. À verser chaque mois : la TVA payée par les clients sur les factures, moins la TVA que l\'entreprise a payée sur ses achats. Ce n\'est pas l\'argent de l\'entreprise.</div></div></div>' +
      '<div id="tvNow"><div class="card"><div class="empty">Calcul…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Quoi faire chaque mois</span></div><div class="tv-sts">' + stp(1, 'Pendant le mois : noter la TVA des achats', 'La TVA des factures se compte toute seule. Pour un achat de Saloum Univers Services Groupe, dites s\'il y a de la TVA sur la facture du fournisseur (Achats, Achats pour l\'entreprise, Patrimoine) : elle est retirée ici.') + stp(2, 'Du 1er au 15 du mois suivant : déclarer et payer', 'Le comptable déclare sur eTax (DGID) avec le PDF ou l\'Excel du mois, puis on paie au Trésor.') + stp(3, 'Juste après : « Versement au Trésor »', 'On note le montant, comment c\'est payé et le numéro de la quittance.') + '</div></div>' +
      '<div class="chips" data-liste="1" id="tvY"></div><div class="card"><div class="card-h"><span>Mois par mois</span><span class="row" style="gap:6px"><button class="btn sm ghost" id="tvYP">PDF de l\'année</button><button class="btn sm ghost" id="tvYX">Excel de l\'année</button></span></div><div class="list" id="tvL"><div class="empty">Calcul…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Versements déjà faits au Trésor</span></div><div class="list" id="tvP"><div class="empty">Calcul…</div></div></div>' +
      '<div class="small muted">La TVA compte à la date de la facture, même si le client n\'a pas encore payé. Une facture annulée ne compte plus. La TVA d\'un achat compte à la date de la facture du fournisseur ; il faut garder cette facture. Certaines TVA ne se récupèrent pas (voiture de tourisme, achat pour la maison) : le comptable vérifie avant de déclarer.</div></div>');
    var M = {}, bal = null, open = null, root = document.getElementById('tvR');
    var payTxt = function (p) { return 'quittance ' + esc(p.receipt || '') + ' · noté le ' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(ms(p.at) || Date.now()))) + ' · ' + esc(p.byName || ''); };
    var line = function (n, x, v, cl) { return '<div class="item' + (cl ? ' ' + cl : '') + '"><span class="grow">' + n + (x ? '<div class="small muted">' + x + '</div>' : '') + '</span><b>' + v + '</b></div>'; };
    var over = function (m) { return m.left ? 0 : m.ded + m.cIn + m.paid - m.tva - m.cOut; };
    /* Les cases du haut : factures − achats (− déjà versé) = la différence à verser. */
    var box = function (k, l, v, x) { return '<div class="card kpi" data-tk="' + k + '"><div class="t">' + l + '</div><div class="v">' + v + '</div><div class="small muted">' + x + '</div></div>'; }, op = function (o) { return '<span class="tv-op" aria-hidden="true">' + o + '</span>'; }, s1 = function (n, w) { return n + ' ' + w + (n > 1 ? 's' : ''); };
    var eq = function (m, big) {
      var B = m.ded + m.cIn;
      return '<div class="tv-eq' + (m.paid ? ' p' : '') + '">' + box('v', 'TVA de vos factures', F(m.tva), m.nT ? s1(m.nT, 'facture') + ' avec TVA' : 'aucune facture avec TVA') + op(B < 0 ? '+' : '−') +
        box('a', 'TVA de vos achats', F(Math.abs(B)), (m.inn.length ? s1(m.inn.length, 'achat') + ' avec TVA' : 'aucun achat avec TVA noté') + (m.cIn ? ' · dont ' + F(m.cIn) + ' des mois d\'avant' : '')) +
        (m.paid ? op('−') + box('p', 'Déjà versé au Trésor', F(m.paid), s1(m.pays.length, 'versement')) : '') + op('=') + big + '</div>';
    };
    /* Ce qui peut rendre le chiffre faux, ou « Calcul vérifié ». */
    var verif = function (m) {
      var X = faults(m), L = X.slice(0, 5).map(function (z) { return '<button class="tv-v" ' + (z.a ? 'data-tk="a"' : 'data-fs="' + esc(z.x.id) + '"') + '><b>' + esc(z.x.no || 'Facture') + '</b> : ' + z.why + ' ›</button>'; });
      if (X.length > 5) L.push('<div class="small">Et ' + (X.length - 5) + ' autres.</div>');
      return L.length ? '<div class="note warn tv-vs"><div><b>À vérifier avant de verser</b>' + L.join('') + '</div></div>' : (m.nT || m.inn.length) && C.rk && !(C.no || []).length ? '<div class="small tv-ps ok">✔ Calcul vérifié : sur chaque facture, la TVA est juste et hors TVA + TVA = total.</div>' : '';
    };
    /* Le calcul d'un mois, ligne par ligne : on voit d'où vient le chiffre. */
    var calc = function (m, s) {
      var n0 = m.n - m.nT;
      return line('TVA des factures', m.nT + ' facture' + (m.nT > 1 ? 's' : '') + ' avec TVA · ' + F(m.htT) + ' hors TVA' + (m.rate > 0 ? ' × ' + m.rate + ' %' : ''), F(m.tva)) +
        (n0 ? line('Factures sans TVA', n0 + ' facture' + (n0 > 1 ? 's' : '') + ' · ' + F(m.ht - m.htT) + ' (fruits, légumes, chargements…)', '0 F') : '') +
        line('TVA de vos achats', m.inn.length ? m.inn.length + ' achat' + (m.inn.length > 1 ? 's' : '') + ' avec TVA, à retirer' : 'aucun achat avec TVA noté ce mois-ci', m.ded ? (m.ded < 0 ? '+ ' : '− ') + F(Math.abs(m.ded)) : '0 F') +
        (m.cIn ? line('TVA des achats d\'avant', 'pas encore utilisée, à retirer', '− ' + F(m.cIn)) : '') +
        line('Déjà versé au Trésor', '', m.paid ? '− ' + F(m.paid) : '0 F') + line('<b>Reste à verser</b>', '', '<span class="tv-lf">' + F(s.left) + '</span>') +
        (over(m) > 0 ? line('Versé en plus', 'plus que la TVA de ce mois', F(over(m))) : '') +
        (m.cOut ? line('Gardé pour le mois suivant', 'la TVA de vos achats dépasse celle des factures', F(m.cOut)) : '');
    };
    var draw = function () {
      if (!document.getElementById('tvY')) return; /* on a déjà quitté la page */
      var yrs = {}; Object.keys(M).forEach(function (k) { yrs[k.slice(0, 4)] = 1; }); yrs[t.slice(0, 4)] = 1;
      document.getElementById('tvY').innerHTML = Object.keys(yrs).sort().reverse().map(function (y) { return '<button class="chip' + (y === year ? ' on' : '') + '" data-y="' + y + '">' + y + '</button>'; }).join('');
      /* En haut : le mois à régler (le plus vieux pas versé), sinon le mois en cours. */
      var keys = Object.keys(M).sort(), late = keys.filter(function (k) { return k < t.slice(0, 7) && stateOf(M[k], t).left > 0; }), cur = M[t.slice(0, 7)] || ZERO(t.slice(0, 7)), m = late.length ? M[late[0]] : cur, s = stateOf(m, t), n = nextYm(m.ym);
      /* TVA des achats déjà utilisée sur des mois finis et réglés, encore dans le compte TVA : à remettre dans l'argent de l'entreprise. */
      var fin = keys.filter(function (k) { return k < t.slice(0, 7); }).pop(), RB = bal === null || !fin ? 0 : Math.min(M[fin].back - (C.back || 0), bal), NO = C.no || [];
      var btn = boss ? '<button class="btn" data-pay="' + m.ym + '">Versement au Trésor</button>' : '<div class="small">Après le paiement, Mandiaye touche ici « Versement au Trésor ».</div>', cs = stateOf(cur, t);
      var when = s.k === 'late' ? 'La date limite était le ' + frDate(s.dl) + ' : il peut y avoir une pénalité.' : s.k === 'due' ? 'À payer au plus tard le ' + frDate(s.dl) + '.' : 'À payer du 1er au 15 ' + esc(mLabel(n)) + '. Le mois n\'est pas fini : ce chiffre monte à chaque facture avec TVA et baisse à chaque achat avec TVA.';
      document.getElementById('tvNow').innerHTML = eq(m,
        '<div class="tv-big ' + (s.left ? s.k : 'ok') + '"><div class="tv-t">' + (s.k === 'late' ? 'EN RETARD · ' : '') + 'TVA ' + esc(of(mLabel(m.ym))) + (m === cur ? ' · mois en cours' : '') + '</div>' +
        (s.left ? '<b>' + F(s.left) + '</b><div class="tv-w">' + (m.paid ? 'reste à verser au Trésor' : 'différence à verser au Trésor') + '</div><div class="small">' + when + '</div>' + btn : '<b>Rien à verser</b><div class="small">' + (m.paid ? 'Tout est versé pour ce mois : ' + F(m.paid) + '.' : m.tva ? 'La TVA de vos achats couvre celle des factures.' : 'Aucune facture avec TVA ce mois-ci.') + (m.cOut ? ' ' + F(m.cOut) + ' gardés pour le mois suivant.' : '') + '</div>') + '</div>') + verif(m) +
        (RB > 0 && boss && !late.length ? '<div class="note" style="margin-top:10px"><div><b>' + F(RB) + ' du compte TVA sont à l\'entreprise</b> : c\'est la TVA déjà payée à vos fournisseurs, pour les mois finis. <button class="btn sm" id="tvBk" style="margin-top:8px">Remettre ' + F(RB) + '</button></div></div>' : '') +
        (NO.length ? '<div class="note warn" style="margin-top:10px"><div>Certains achats n\'ont pas pu être lus avec votre compte : ce chiffre peut être trop grand. Demandez à Mandiaye.</div></div>' : '') +
        (late.length > 1 ? '<div class="note warn" style="margin-top:10px"><div>Il y a encore ' + (late.length - 1) + ' autre' + (late.length > 2 ? 's' : '') + ' mois à verser : ' + late.slice(1).map(function (k) { return esc(mLabel(k)) + ' (' + F(stateOf(M[k], t).left) + ')'; }).join(', ') + '.</div></div>' : '') +
        '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Le calcul ' + esc(of(mLabel(m.ym))) + '</span></div>' + calc(m, s) +
        (bal === null ? '' : '<a class="item" href="#/caisses" style="color:inherit;text-decoration:none"><span class="grow">Argent de la TVA mis de côté<div class="small muted">compte TVA, dans Comptes de caisse' + (s.left > bal ? ' · il manque ' + F(s.left - bal) + ' : ce compte se remplit quand les clients paient' : '') + '</div></span><b>' + (bal < 0 ? '− ' : '') + F(Math.abs(bal)) + '</b></a>') + '</div>' +
        '<div class="small tv-ps ' + (late.length ? 'no' : 'ok') + '">' + (late.length ? 'Mois passés : ' + late.length + ' pas encore versé' + (late.length > 1 ? 's' : '') + '.' : '✔ Mois passés : rien en retard.') + (late.length && cs.left ? ' Mois en cours (' + esc(mLabel(cur.ym)) + ') : ' + F(cs.left) + ' pour le moment.' : '') + '</div>';
      var list = keys.filter(function (k) { return k.slice(0, 4) === year; }).map(function (k) { return M[k]; });
      for (var i = 1; i <= 12; i++) { var ym = year + '-' + (i < 10 ? '0' : '') + i; if (ym > t.slice(0, 7)) break; if (!M[ym]) list.push(ZERO(ym)); }
      list.sort(function (x, y) { return x.ym < y.ym ? 1 : -1; });
      window.__tvList = list;
      var tot = list.reduce(function (o, m) { o.ht += m.ht; o.tva += m.tva; o.paid += m.paid; o.n += m.n; o.ded += m.ded; o.left += m.left; return o; }, { ht: 0, tva: 0, paid: 0, n: 0, ded: 0, left: 0 });
      var sh0 = list.filter(function (m) { return m.nT || m.paid || m.inn.length || m.left || m.ym === t.slice(0, 7); }), no0 = list.length - sh0.length; /* un mois sans TVA n'a rien à montrer : dit en une ligne */
      document.getElementById('tvL').innerHTML = sh0.map(function (m) {
        var s = stateOf(m, t);
        return '<button class="item tv-row" data-m="' + m.ym + '"><div class="grow"><b>' + esc(pretty(m.ym)) + '</b><div class="small muted">' + (m.nT ? m.nT + ' facture' + (m.nT > 1 ? 's' : '') + ' avec TVA' : 'aucune facture avec TVA') + (m.ded ? ' · TVA des achats ' + (m.ded < 0 ? '+ ' : '− ') + F(Math.abs(m.ded)) : '') + (m.paid ? ' · versé ' + F(m.paid) + (s.left ? ' · reste ' + F(s.left) : '') : '') + '</div></div><div style="text-align:right"><b>' + F(m.tva) + '</b><div><span class="badge tv-' + s.k + '">' + esc(s.label) + '</span></div></div></button>';
      }).join('') + (no0 ? '<div class="item"><span class="grow small muted">' + (no0 > 1 ? 'Les ' + no0 + ' autres mois' : 'L\'autre mois') + ' de ' + esc(year) + ' : aucune TVA, rien à verser.</span></div>' : '') + '<div class="item" style="flex-wrap:wrap;row-gap:2px"><b class="grow" style="white-space:nowrap">Total ' + esc(year) + '</b><b>' + F(tot.tva) + ' de TVA</b><div class="small muted" style="flex:0 0 100%;text-align:right">' + (tot.ded ? 'achats − ' + F(tot.ded) + ' · ' : '') + 'versé ' + F(tot.paid) + ' · reste ' + F(tot.left) + '</div></div>';
      var P = []; keys.forEach(function (k) { if (k.slice(0, 4) === year) M[k].pays.forEach(function (p) { P.push([k, p]); }); }); P.sort(function (x, y) { return ms(y[1].at) - ms(x[1].at); });
      document.getElementById('tvP').innerHTML = P.map(function (x) { return line('<b>TVA ' + esc(of(mLabel(x[0]))) + '</b> · ' + esc(PAYM[x[1].acc] || x[1].acc || ''), payTxt(x[1]), F(x[1].amount)); }).join('') || '<div class="empty">Aucun versement noté en ' + esc(year) + '.</div>';
      document.querySelectorAll('#tvNow [data-tk]').forEach(function (k) { k.onclick = function () { boxSheet(k.dataset.tk, m.ym); }; });
      if (open && document.body.contains(open.sh)) open.paint(); /* la fenêtre du mois, restée dessous, suit (règle du Retour) */
    };
    var inL = function (r) { var u = BUY[r.k][1] ? BUY[r.k][1] + encodeURIComponent(r.id) : '#/achatsent'; return '<a class="item" href="' + u + '" style="color:inherit;text-decoration:none"><div class="grow"><b>' + esc(r.sup || r.what || BUY[r.k][0]) + '</b>' + (r.ret ? ' <span class="badge grey">retour</span>' : '') + '<div class="small muted">' + frDate(r.day) + ' · ' + esc(r.no) + (r.ref ? ' · facture ' + esc(r.ref) : ' · <span style="color:#8f1d1d">sans numéro de facture</span>') + '</div></div><div style="text-align:right"><div class="small muted">hors TVA ' + (r.ht < 0 ? '− ' : '') + F(Math.abs(r.ht)) + '</div><b>TVA ' + (r.tva < 0 ? '+ ' : '− ') + F(Math.abs(r.tva)) + '</b></div></a>'; };
    /* Le détail d'une case : v (chaque facture avec TVA), a (chaque achat avec TVA, et ceux dont la société n'est pas dite), p (chaque versement). La facture s'ouvre par-dessus. */
    var boxSheet = function (k, ym) {
      a.sheet('<h2>' + { v: 'TVA de vos factures', a: 'TVA de vos achats', p: 'Déjà versé au Trésor' }[k] + '</h2><div id="tkB"></div>', function (sh) {
        var was = '', B = sh.querySelector('#tkB'), paint = function () {
          var m = M[ym] || ZERO(ym), top = function (v, x) { return '<div class="card kpi"><div class="t">' + esc(pretty(ym)) + '</div><div class="v">' + v + '</div><div class="small muted">' + x + '</div></div>'; }, h = '', n0 = m.n - m.nT;
          if (k === 'v') h = top(F(m.tva), s1(m.nT, 'facture') + ' avec TVA · ' + F(m.htT) + ' hors TVA') + '<div class="card list" style="margin-top:10px">' + (m.rows.filter(function (x) { return x.tva > 0 && !x.cancelled; }).map(function (x) { return '<button class="item tv-row" data-fs="' + esc(x.id) + '"><div class="grow"><b>' + esc(x.no) + '</b><div class="small muted">' + frDate(x.day) + ' · ' + esc(x.client) + '</div></div><div style="text-align:right"><div class="small muted">' + F(x.ht) + (x.rate ? ' × ' + x.rate + ' %' : '') + '</div><b>' + F(x.tva) + '</b></div></button>'; }).join('') || '<div class="empty">Aucune facture avec TVA ce mois-ci.</div>') + '</div>' +
            (n0 ? '<div class="small muted" style="margin-top:8px">' + (n0 > 1 ? n0 + ' autres factures n\'ont pas' : '1 autre facture n\'a pas') + ' de TVA (' + F(m.ht - m.htT) + ').</div>' : '');
          else if (k === 'a') h = top((m.ded + m.cIn < 0 ? '+ ' : '') + F(Math.abs(m.ded + m.cIn)), m.ded + m.cIn < 0 ? 'des articles rendus : cette TVA s\'ajoute' : 'à retirer de la TVA de vos factures') + '<div class="card list" style="margin-top:10px">' + (m.cIn ? line('Des mois d\'avant', 'pas encore utilisée', '− ' + F(m.cIn)) : '') + (m.inn.map(inL).join('') || (m.cIn ? '' : '<div class="empty">Aucun achat avec TVA noté ce mois-ci.</div>')) + '</div>' +
            (m.nc.length ? '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Achats dont la société n\'est pas dite</span></div><div class="item small">Ouvrez l\'achat, puis touchez « Société et TVA de cet achat ». Le total ne change pas.</div>' + m.nc.map(function (x) { return '<a class="item" href="' + (BUY[x.k][1] ? BUY[x.k][1] + encodeURIComponent(x.id) : '#/achatsent') + '" style="color:inherit;text-decoration:none"><div class="grow"><b>' + esc(x.sup || BUY[x.k][0]) + '</b><div class="small muted">' + frDate(x.day) + ' · ' + esc(x.no) + '</div></div><b>' + F(x.ttc) + ' ›</b></a>'; }).join('') + '</div>' : '');
          else h = top(F(m.paid), s1(m.pays.length, 'versement')) + '<div class="card list" style="margin-top:10px">' + m.pays.map(function (p) { return line(esc(PAYM[p.acc] || p.acc || ''), payTxt(p), F(p.amount)); }).join('') + '</div>';
          if (h !== was) { was = h; B.innerHTML = h; }
        };
        paint(); open = { sh: sh, paint: paint }; B.onclick = function (e) { var f = e.target.closest('[data-fs]'); if (f) fact(f.dataset.fs); };
      });
    };
    var fact = function (id) { var z = null; Object.keys(M).forEach(function (k) { M[k].rows.forEach(function (x) { if (x.id === id) z = x.s; }); }); if (z && window.SU_FIND && window.SU_FIND.saleSheet) window.SU_FIND.saleSheet(z); };
    var monthSheet = function (ym) {
      a.sheet('<h2>TVA ' + esc(of(mLabel(ym))) + '</h2><div id="tmB"></div>', function (sh) {
        var was = '', paint = function () {
          var m = M[ym] || ZERO(ym), s = stateOf(m, t), h = '<div class="card list">' + calc(m, s) + line('Date limite', '', frDate(s.dl)) + '</div>' +
            (boss && s.left > 0 ? '<button class="btn full" data-tm="pay" style="margin-top:10px">Versement au Trésor</button>' : '') +
            '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn ghost" data-tm="pdf">PDF du mois</button><button class="btn ghost" data-tm="xls">Excel du mois</button></div>' +
            (m.pays.length ? '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Versements au Trésor</span></div>' + m.pays.map(function (p) { return line(esc(PAYM[p.acc] || p.acc || ''), payTxt(p), F(p.amount)); }).join('') + '</div>' : '') +
            (m.inn.length ? '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Chaque achat avec TVA</span></div>' + m.inn.map(inL).join('') + '</div>' : '') +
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
      var f = e.target.closest('[data-fs]'); if (f) { fact(f.dataset.fs); return; }
      if (e.target.closest('#tvBk')) { var fm = Object.keys(M).sort().filter(function (k) { return k < t.slice(0, 7); }).pop(); backSheet(Math.min(M[fm].back - (C.back || 0), bal), fm, reload); return; }
      var r = e.target.closest('[data-m]'); if (r && r.closest('#tvL')) { monthSheet(r.dataset.m); return; }
      if (e.target.closest('#tvYP')) { var bt = e.target.closest('#tvYP'); bt.disabled = true; yearPdf(year, (window.__tvList || []).slice().reverse()).then(function () { bt.disabled = false; }).catch(function () { bt.disabled = false; a.toast('PDF impossible pour le moment'); }); return; }
      if (e.target.closest('#tvYX')) { var L2 = (window.__tvList || []).slice().reverse(); csv([['Mois', 'Factures', 'Hors TVA (F)', 'TVA des factures (F)', 'TVA des achats (F)', 'Versé au Trésor (F)', 'Reste (F)', 'Gardé pour le mois suivant (F)', 'Date limite']].concat(L2.map(function (m) { var s = stateOf(m, t); return [mLabel(m.ym), m.n, m.ht, m.tva, m.ded, m.paid, s.left, m.cOut, frDate(s.dl)]; })), 'TVA-Saloum-Univers-Services-Groupe-' + year + '.csv'); }
    });
    var again = function () { if (document.getElementById('tvNow')) reload(); }; window.addEventListener('su-facture', again); if (a.sub) a.sub(function () { window.removeEventListener('su-facture', again); }); /* une facture change, ici ou ailleurs : la page se refait */
    reload(false); accBal().then(function (b) { bal = b; if (Object.keys(M).length) draw(); });
  };
  window.SU_TVA = { load: load, alert: alert, stateOf: stateOf, faults: faults, pay: paySheet, RATE: RATE, vOf: vOf, chain: chain, zero: ZERO, box: inBox, bind: inBind, fields: inFields, rows: inRows, edit: inEdit, safe: safe, again: function () { C.p = null; } };
})();
