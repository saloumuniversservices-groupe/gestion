/* Documents PDF au format de la facture Saloum Automobile : facture (caisse, boutique) et relevé des créances d'un client.
   Fabriqués sur l'appareil avec jsPDF, rien n'est envoyé ailleurs. */
(function () {
  var A = function () { return window.SU; };
  var SITE = 'saloumuniversservices-groupe.com', SHOP = 'https://' + SITE + '/boutique-auto.html';
  var WA = '76 628 96 24'; /* numéro WhatsApp de l'entreprise pour nous écrire */
  var RED = [200, 16, 30], INK = [22, 22, 24], MID = [95, 98, 104], SOFT = [246, 246, 247], LINE = [226, 227, 230], GREEN = [22, 128, 61], WHITE = [255, 255, 255];

  var pdfLib = null, qrLib = null;
  function loadPdf() {
    if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
    if (pdfLib) return pdfLib;
    pdfLib = new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/jspdf.umd.min.js?v=4.2.1'; sc.onload = function () { ok(window.jspdf.jsPDF); }; sc.onerror = function () { pdfLib = null; ko(); }; document.head.appendChild(sc); });
    return pdfLib;
  }
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (qrLib) return qrLib;
    qrLib = new Promise(function (ok) { var sc = document.createElement('script'); sc.src = 'js/vendor/qrcode.js'; sc.onload = function () { ok(window.qrcode); }; sc.onerror = function () { qrLib = null; ok(null); }; document.head.appendChild(sc); });
    return qrLib;
  }
  function imgData(src) {
    /* Dans le relais (sans écran) : le logo est donné tout prêt. */
    if (window.SU_IMG) return window.SU_IMG(src);
    return new Promise(function (ok) { var i = new Image(); i.onload = function () { var c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); try { ok({ d: c.toDataURL('image/png'), w: i.naturalWidth, h: i.naturalHeight }); } catch (e) { ok(null); } }; i.onerror = function () { ok(null); }; i.src = src; });
  }
  function saveBlob(blob, name) { var u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); }
  function waKey(p) { var d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d.length >= 11 ? d : ''; }
  var LONG = function (d) { return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Africa/Dakar' }).format(d); };
  var HOUR = function (d) { return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(d).replace(':', ' h '); };
  /* Une date sans vraie heure (jour seul, rangé à midi pile) n'affiche pas d'heure inventée. */
  var HASTIME = function (d) { return d instanceof Date && !isNaN(d) && !(d.getUTCHours() === 12 && !d.getUTCMinutes() && !d.getUTCSeconds() && !d.getUTCMilliseconds()); };
  var SHORT = function (d) { return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Dakar' }).format(d); };

  /* Base commune : en-tête, publicité, pied de page noir. */
  /* Saloum Agro : les numéros à appeler sont ceux de Cheikh et d'Elhadji (demande du propriétaire, 12/12/2026). */
  var AGRO_CT = [['Cheikh MBOW', '77 728 16 99'], ['Elhadji MBOW', '77 592 91 99']];
  function agroCo(CO) { return Object.assign({}, CO, { contacts: AGRO_CT, phone: '' }); }
  window.SU_AGRO_CO = agroCo;
  /* Sortes de photos d'une réparation (js/atelier.js, KIND) : écrites sous chaque photo de la facture. */
  var PKD = { remarque: 'Problème constaté', diagnostic: 'Résultat du diagnostic', reparation: 'Après réparation' }, PKN = { ancienne: 'Ancienne pièce', nouvelle: 'Nouvelle pièce' };
  function base(opt) {
    var CO = opt.company;
    if (!CO && window.SU_COS) CO = window.SU_COS().SA; /* sans société choisie : Saloum Automobile */
    var ACC = (CO && CO.color) || RED; /* la couleur de la société : rouge Saloum Automobile, vert Saloum Univers Services Groupe */
    return Promise.all([loadPdf(), imgData((CO && CO.logo) || 'img/saloum-automobile.png'), loadQr()]).then(function (res) {
      var J = res[0], logo = res[1], QR = res[2], doc = new J({ unit: 'mm', format: 'a4' }), a = A(), C = window.SU_COMPANY || {};
      /* Société qui facture (SA Saloum Automobile ou SUNUS) : ses coordonnées en pied de page. */
      if (CO) C = { name: CO.name, address: CO.address, contacts: CO.contacts || (CO.phone ? [['Tél.', CO.phone]] : []), email: CO.email || '', ninea: CO.ninea || '', rccm: CO.rccm || '', bank: CO.bank || '' };
      if (false) C = Object.assign({}, C, { name: CO.name, address: CO.address || C.address, contacts: (C.contacts || []).concat(CO.phone && !(C.contacts || []).some(function (c) { return String(c[1]).replace(/\D/g, '').slice(-9) === String(CO.phone).replace(/\D/g, '').slice(-9); }) ? [['Tél.', CO.phone]] : []), ninea: CO.ninea || '', rccm: CO.rccm || '' });
      var g = { doc: doc, L: 14, R: 196, W: 182, y: 0, a: a, C: C };
      /* Le signe « ↩ » (facture qui a eu un retour, ancien logiciel) n'existe pas dans la police du PDF : on écrit « (retour) ». */
      g.T = function (v) { return String(v == null ? '' : v).replace(/\s*\u21a9/g, ' (retour)').replace(/[  ]/g, ' ').replace(/[‘’]/g, "'").replace(/\u2212/g, '-'); };
      g.F = function (n) { return g.T(a.fmt(Math.round(n || 0))) + ' F'; };
      g.col = function (fn, c) { doc[fn](c[0], c[1], c[2]); };
      g.txt = function (t, x, yy, o) { doc.text(Array.isArray(t) ? t.map(g.T) : g.T(t), x, yy, o || {}); };
      g.font = function (st, sz, c) { doc.setFont('helvetica', st); doc.setFontSize(sz); g.col('setTextColor', c || INK); };
      g.ACC = ACC;
      g.band = function () { g.col('setFillColor', ACC); doc.rect(0, 0, 210, 4, 'F'); g.col('setFillColor', INK); doc.rect(0, 4, 210, 1.2, 'F'); };
      /* Économiser le papier : on remplit la feuille A4 jusqu'au pied de page (la publicité n'est mise que s'il reste de la place). */
      g.room = function (h, again, lim) { if (g.y + h > (lim || 268)) { doc.addPage(); g.band(); g.y = 18; if (again) again(); } };
      g.badge = function (t, xr, yy, c) { g.font('bold', 8, WHITE); var w = doc.getTextWidth(g.T(t)) + 8; g.col('setFillColor', c); doc.roundedRect(xr - w, yy, w, 6.2, 3.1, 3.1, 'F'); g.txt(t, xr - w / 2, yy + 4.3, { align: 'center' }); return w; };
      // En-tête
      g.band(); var y = 14, L = g.L, R = g.R;
      /* En-tête compact (demande du propriétaire, 04/12/2026) : le même contenu (logo, site, titre, numéro, date, pastille), moins haut, pour laisser la place aux articles. */
      if (logo) { var lw = 46, lh = lw * logo.h / logo.w; if (lh > 17) { lh = 17; lw = lh * logo.w / logo.h; } doc.addImage(logo.d, 'PNG', L, y - 4, lw, lh); }
      else { g.font('bold', 18, INK); g.txt('SALOUM', L, y + 8); g.font('bold', 18, RED); g.txt('AUTOMOBILE', L + 34, y + 8); }
      g.font('bold', 8.5, ACC); g.txt(SITE, L, y + 17.5); doc.link(L, y + 14.5, doc.getTextWidth(SITE), 4.5, { url: 'https://' + SITE });
      g.font('bold', opt.title.length > 10 ? 17 : 21, ACC); g.txt(opt.title, R, y + 4, { align: 'right' });
      if (opt.no) { g.font('bold', 10, INK); var nw = doc.getTextWidth(g.T(opt.no)); g.txt(opt.no, R, y + 10, { align: 'right' }); g.font('normal', 9, MID); g.txt('N°', R - nw - 2, y + 10, { align: 'right' }); }
      /* Factures et devis : la date ET l'heure, dans un petit cadre à la couleur de la société (demande du propriétaire, 05/12/2026). */
      if (opt.when) {
        var dTx = LONG(opt.when), hTx = HASTIME(opt.when) ? HOUR(opt.when) : '', yb = y + (opt.no ? 11.6 : 7.2);
        g.font('bold', 8.5, INK); var dw = doc.getTextWidth(g.T(dTx)); g.font('bold', 8.5, ACC); var hw = hTx ? doc.getTextWidth(g.T(hTx)) : 0;
        var pw = 6 + dw + (hTx ? 7 + hw : 0) + 3, px = R - pw;
        g.col('setFillColor', SOFT); g.col('setDrawColor', ACC); doc.setLineWidth(0.35); doc.roundedRect(px, yb, pw, 5.6, 2.8, 2.8, 'FD');
        g.col('setFillColor', ACC); doc.circle(px + 3, yb + 2.8, 0.9, 'F');
        g.font('bold', 8.5, INK); g.txt(dTx, px + 5.6, yb + 3.95);
        if (hTx) { g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.line(px + 6 + dw + 2, yb + 1.2, px + 6 + dw + 2, yb + 4.4); g.font('bold', 8.5, ACC); g.txt(hTx, R - 3, yb + 3.95, { align: 'right' }); }
        if (opt.badge) g.badge(opt.badge[0], R, yb + 6.6, opt.badge[1] === RED ? ACC : opt.badge[1]);
      } else {
        g.font('normal', 8.5, MID); g.txt(opt.dateLabel || LONG(new Date()), R, y + (opt.no ? 14.5 : 10), { align: 'right' });
        if (opt.badge) g.badge(opt.badge[0], R, y + (opt.no ? 16.5 : 12.5), opt.badge[1] === RED ? ACC : opt.badge[1]);
      }
      g.y = 38;
      g.card = function (x, w, title, lines, plate, hh) {
        var yy0 = g.y; if (!hh) { hh = 12 + (plate ? 6.5 : 0); lines.filter(function (l) { return l[0]; }).forEach(function (l) { hh += l[1] ? 5.6 : 4.6; }); hh = Math.max(20, hh); } g.lastH = hh;
        g.col('setFillColor', SOFT); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(x, yy0, w, hh, 2.5, 2.5, 'FD');
        g.col('setFillColor', g.ACC); doc.rect(x, yy0 + 4, 1.2, 9, 'F');
        g.font('bold', 7.5, MID); g.txt(title.toUpperCase(), x + 5, yy0 + 7);
        var yy = yy0 + 13.5;
        if (plate) { g.font('bold', 11, INK); var pw = doc.getTextWidth(g.T(plate)) + 6; g.col('setFillColor', WHITE); g.col('setDrawColor', INK); doc.setLineWidth(0.5); doc.roundedRect(x + 5, yy - 4.6, pw, 6.6, 1, 1, 'FD'); g.txt(plate, x + 8, yy); yy += 6.5; }
        lines.filter(function (l) { return l[0]; }).forEach(function (l) { g.font(l[1] ? 'bold' : 'normal', l[1] ? 11.5 : 9, l[1] ? INK : MID); g.txt(doc.splitTextToSize(g.T(l[0]), w - 10)[0], x + 5, yy); yy += l[1] ? 5.6 : 4.6; });
      };
      var W = g.W, cQ = 140, cM = g.R - 3;
      /* Chaque article marqué « Payé » ou « Impayé » (demande de Mandiaye) : ce qui est payé couvre les articles dans l'ordre de la facture ;
         l'article où l'argent s'arrête montre ce qui est payé et ce qui reste. rows : [[désignation, qté × prix, montant, …]]. */
      g.payMarks = function (rows, paid, total) {
        if (!(total > 0)) return rows.map(function () { return null; });
        /* Ce qui reste à payer est mis sur les derniers articles : la somme des « reste » des articles = le reste de la facture (les remises comptent). */
        var pos = rows.reduce(function (t, x) { return t + (x[2] > 0 ? x[2] : 0); }, 0), net = rows.reduce(function (t, x) { return t + (x[2] || 0); }, 0);
        var left = Math.max(0, total - (paid || 0)), pool = Math.max(0, Math.round(pos - left * (net > 0 ? net : total) / total));
        return rows.map(function (x) {
          if (!(x[2] > 0)) return null;
          if (pool >= x[2] - 0.5) { pool -= x[2]; return ['Payé', GREEN]; }
          if (pool > 0) { var m = ['Payé ' + g.F(pool) + ' · reste ' + g.F(x[2] - pool), [196, 90, 15]]; pool = 0; return m; }
          return ['Impayé', g.ACC];
        });
      };
      g.openBlock = function (x) {
        var nLines = x.lines.length || 1, need = 18 + nLines * 6 + (x.pays.length + (x.paidBefore ? 1 : 0)) * 5 + 14;
        g.room(Math.min(need, 34), null, g.deep ? 266 : 268);
        // Bandeau de la facture : date, numéro, ancienneté
        g.col('setFillColor', INK); doc.roundedRect(L, g.y - 5.5, W, 9, 1.5, 1.5, 'F');
        g.font('bold', 9, WHITE); g.txt((x.pret ? 'Prêt ' : x.lab ? x.lab + ' ' : 'Facture ') + x.no + '  ·  ' + SHORT(x.date), L + 4, g.y);
        var dl = x.days <= 0 ? "aujourd'hui" : x.days === 1 ? '1 jour' : x.days + ' jours';
        g.font('bold', 8, WHITE); var bw = doc.getTextWidth(g.T(dl)) + 7; g.col('setFillColor', x.days > 30 ? g.ACC : [110, 112, 118]); doc.roundedRect(R - bw - 2, g.y - 4, bw, 6, 3, 3, 'F'); g.txt(dl, R - 2 - bw / 2, g.y, { align: 'center' });
        g.y += 8;
        // Détails
        if (x.legacy) { g.font('italic', 9, MID); g.txt(x.lab ? 'Aucun article enregistré pour cet achat' : 'Aucun article enregistré pour cette facture', L + 4, g.y); g.y += 6; }
        else { var pm = g.payMarks(x.lines, x.total - x.left, x.total); x.lines.forEach(function (l, k) {
          g.font('normal', 9.3, INK); var lines = doc.splitTextToSize(g.T(l[0]), cQ - L - 40), h = lines.length * 4.3 + 2 + (pm[k] ? 3.4 : 0);
          g.room(h, null, g.deep ? 266 : 268); if (k % 2 === 0) { g.col('setFillColor', SOFT); doc.rect(L, g.y - 4.2, W, h, 'F'); }
          g.txt(lines, L + 4, g.y); g.font('normal', 8.8, MID); g.txt(l[1] || '', cQ, g.y, { align: 'right' }); g.font('normal', 9.3, INK); g.txt((l[2] < 0 ? '- ' : '') + g.F(Math.abs(l[2])), cM, g.y, { align: 'right' });
          if (pm[k]) { g.font('bold', 7.6, pm[k][1]); g.txt(pm[k][0], cM, g.y + lines.length * 4.3 - 0.4, { align: 'right' }); }
          g.y += h;
        }); }
        g.room(12 + (x.pays.length + (x.paidBefore ? 1 : 0)) * 5, null, g.deep ? 266 : 268);
        g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.line(L, g.y - 1.5, R, g.y - 1.5); g.y += 3;
        g.font('normal', 9.3, MID); g.txt(x.pret ? 'Montant prêté' : x.lab ? 'Total de l\'achat' : 'Total de la facture', L + 4, g.y); g.font('bold', 9.8, INK); g.txt(g.F(x.total), cM, g.y, { align: 'right' }); g.y += 4.5;
        g.font('normal', 9, GREEN);
        if (x.paidBefore) { g.txt('Déjà payé', L + 4, g.y); g.txt('- ' + g.F(x.paidBefore), cM, g.y, { align: 'right' }); g.y += 4.5; }
        x.pays.forEach(function (p) { g.txt('Payé le ' + SHORT(p[0]) + (p[1] ? ' · ' + p[1] : ''), L + 4, g.y); g.txt('- ' + g.F(p[2]), cM, g.y, { align: 'right' }); g.y += 4.5; });
        g.col('setFillColor', g.ACC.map(function (c) { return Math.round(255 - (255 - c) * 0.1); })); doc.rect(L, g.y - 4, W, 7, 'F');
        g.font('bold', 9.8, g.ACC); g.txt(x.pret ? 'Reste sur ce prêt' : x.lab ? 'Reste sur cet achat' : 'Reste sur cette facture', L + 4, g.y + 0.6); g.txt(g.F(x.left), cM, g.y + 0.6, { align: 'right' });
        g.y += 8.5;
      };
      g.finish = function (ref) {
        // Publicité : la boutique en ligne, avec un code QR
        /* Une feuille A4 : si la page est pleine, on n'ajoute pas une page juste pour la publicité. */
        var py = 248; if (g.y <= 247.5 && !g.noAd) (function () { /* noAd : pas de publicité (relevé d'un fournisseur) */
        var tint = g.ACC.map(function (c) { return Math.round(255 - (255 - c) * 0.07); }), edge = g.ACC.map(function (c) { return Math.round(255 - (255 - c) * 0.25); });
        g.col('setFillColor', tint); g.col('setDrawColor', edge); doc.setLineWidth(0.3); doc.roundedRect(L, py, g.W, 20.5, 2.5, 2.5, 'FD');
        g.col('setFillColor', g.ACC); doc.rect(L, py + 4, 1.4, 14, 'F');
        if (QR) {
          try {
            var q = QR(0, 'M'); q.addData(SHOP); q.make();
            var nm = q.getModuleCount(), sz = 15.5, cell = sz / nm, qx = R - sz - 3, qy = py + 2;
            g.col('setFillColor', WHITE); doc.rect(qx - 0.8, qy - 0.8, sz + 1.6, sz + 1.6, 'F'); g.col('setFillColor', INK);
            for (var rr = 0; rr < nm; rr++) for (var cc = 0; cc < nm; cc++) if (q.isDark(rr, cc)) doc.rect(qx + cc * cell, qy + rr * cell, cell + 0.02, cell + 0.02, 'F');
            doc.link(qx, qy, sz, sz, { url: SHOP }); g.font('normal', 7, MID); g.txt('Scannez-moi', qx - 2, py + 17, { align: 'right' });
          } catch (e) {}
        }
        var tx = L + 6;
        g.font('bold', 10.5, INK); g.txt('Vos pièces BMW et l\'entretien de votre véhicule, aussi en ligne', tx, py + 7);
        g.font('bold', 13, ACC); g.txt(SITE, tx, py + 13.5); doc.link(tx, py + 9.5, doc.getTextWidth(SITE), 5.5, { url: SHOP });
        g.font('normal', 8.3, MID); g.txt('Boutique Saloum Automobile · Boutique Agro : fruits, légumes et poissons · livraison à Dakar et en région', tx, py + 18.5);
        })();
        var n = doc.getNumberOfPages(), C = g.C;
        for (var i = 1; i <= n; i++) {
          doc.setPage(i);
          /* Pied de page : toutes les coordonnées de la société qui facture. */
          g.col('setFillColor', INK); doc.rect(0, 272, 210, 25, 'F'); g.col('setFillColor', ACC); doc.rect(0, 270.8, 210, 1.2, 'F');
          g.font('bold', 9, WHITE); g.txt(C.name || '', L, 278);
          g.font('normal', 7.6, [210, 210, 214]);
          g.txt([C.address].concat((C.contacts || []).map(function (c) { return c[0] + ' ' + c[1]; })).concat([C.email]).filter(Boolean).join('   ·   '), L, 283);
          g.txt([C.rccm ? 'RC ' + C.rccm : '', C.ninea ? 'NINEA ' + C.ninea : ''].filter(Boolean).join('   ·   '), L, 287.5);
          g.font('bold', 9, WHITE); g.txt('WhatsApp : ' + WA, R, 278, { align: 'right' }); g.font('normal', 7.6, [210, 210, 214]);
          g.txt([C.bank ? 'Banque : ' + C.bank : '', SITE].filter(Boolean).join('   ·   '), L, 292);
          g.txt(ref + '  ·  page ' + i + '/' + n, R, 292, { align: 'right' });
        }
        return doc.output('blob');
      };
      g.payText = function () {
        var P = (window.SU_SHOP && window.SU_SHOP.pay) || {}, w = (P.wave && P.wave.number) || (window.SU_SHOP && window.SU_SHOP.wave) || '77 948 36 90', o = P.om && P.om.number;
        return 'Paiement en espèces, ou à distance par Wave' + (o && o !== w ? ' au ' + w + ' ou Orange Money au ' + o : ' ou Orange Money au ' + w) + ', avec votre nom en motif. Pour toute question : ' + (C.contacts || []).map(function (c) { return c[0] + ' ' + c[1]; }).join(' ou ') + '. Sur WhatsApp : ' + WA + '.';
      };
      return g;
    });
  }

  /* Facture : o = { no, title?, client:{name, phone}, info:[lignes], vehicle:{plate, model, km}?, sections:[{title, rows:[[désignation, qté×prix, montant, sous-ligne]]}], fee?, total, paid, mode, left } */
  function invoice(o) {
    return base({ company: o.company, title: o.title || (o.pro ? 'FACTURE PROFORMA' : o.quote ? 'DEVIS' : 'FACTURE'), no: o.no, dateLabel: o.date ? LONG(o.date) : null, when: o.date instanceof Date && !isNaN(o.date) ? o.date : new Date(), badge: o.badge ? o.badge : o.avoir ? [o.avoir.off ? 'ANNULÉ' : o.avoir.ok ? 'REMBOURSÉ' : 'À CONFIRMER', o.avoir.ok && !o.avoir.off ? GREEN : RED] : o.quote ? ['VALABLE ' + (o.validDays || 15) + ' JOURS', [110, 112, 118]] : o.left > 0 ? [o.paid > 0 ? 'ACOMPTE REÇU' : 'À PAYER', RED] : ['PAYÉE', GREEN] }).then(function (g) {
      var doc = g.doc, L = g.L, R = g.R, W = g.W, a = g.a, half = (W - 6) / 2;
      // Cadres du client et du véhicule : seules les lignes remplies s'affichent ; le cadre grandit s'il y a plus d'informations. Le téléphone est celui d'aujourd'hui (v974).
      var tel = o.client.phone && window.SU_CLIENTS && window.SU_CLIENTS.telNow ? window.SU_CLIENTS.telNow(o.client.phone) : o.client.phone;
      var cl = [[o.client.name || (o.vehicle ? 'Client' : 'Client au comptoir'), true], [o.client.address || ''], [tel ? 'Tél. ' + tel : ''], [o.client.email || '']].concat((window.SU_CLIENTS && window.SU_CLIENTS.proLines ? window.SU_CLIENTS.proLines(o.client) : []).map(function (x) { return [x]; })).concat((o.info || []).map(function (x) { return [x]; }));
      var V = o.vehicle || {}, vl = [[[V.brand, V.model].filter(Boolean).join(' ')], [V.vin ? 'VIN : ' + V.vin : ''], [[V.fuel, V.km ? a.fmt(V.km) + ' km' : ''].filter(Boolean).join(' · ')]];
      var nCl = cl.filter(function (l) { return l[0]; }).length, nVl = vl.filter(function (l) { return l[0]; }).length + 1;
      var hh = Math.max(22, 13.5 + 5.6 + (Math.max(nCl, nVl) - 1) * 4.6 + 2);
      if (V.plate || V.model || V.brand) {
        g.card(L, half, o.cmd ? 'Commande de' : o.avoir ? 'Avoir pour' : o.pro ? 'Proforma pour' : o.quote ? 'Devis pour' : 'Facturé à', cl, null, hh);
        g.card(L + half + 6, half, 'Véhicule', vl, V.plate || '—', hh);
      } else g.card(L, W, o.cmd ? 'Commande de' : o.avoir ? 'Avoir pour' : o.pro ? 'Proforma pour' : o.quote ? 'Devis pour' : 'Facturé à', cl, null, hh);
      g.y += hh + 6;
      // Photos des pièces (facture « avec photos ») : une page à la fin, deux photos par ligne.
      if (o.photos && o.photos.length) {
        var fin0 = g.finish;
        g.finish = function (ref) {
          doc.addPage(); g.band(); g.y = 22;
          g.font('bold', 13, INK); g.txt(o.photos.some(function (p) { return PKD[p.kind]; }) ? 'PHOTOS DE LA RÉPARATION' : 'PHOTOS DES PIÈCES', L, g.y); g.y += 5;
          g.font('normal', 8.5, MID); g.txt('Prises à l\'atelier pendant la réparation ' + (o.repairNo || '') + (V.plate ? ' · ' + V.plate : ''), L, g.y); g.y += 7;
          var cw = (W - 6) / 2, ch = 62;
          o.photos.forEach(function (p, k) {
            var col = k % 2; if (col === 0 && k) g.y += ch + 14;
            if (col === 0 && g.y + ch + 12 > 264) { doc.addPage(); g.band(); g.y = 22; }
            var x = L + col * (cw + 6), r = Math.min(cw / p.w, ch / p.h), iw = p.w * r, ih = p.h * r;
            g.col('setFillColor', SOFT); doc.rect(x, g.y, cw, ch, 'F');
            try { doc.addImage(p.d, 'JPEG', x + (cw - iw) / 2, g.y + (ch - ih) / 2, iw, ih); } catch (e) {}
            g.font('bold', 8.5, p.kind === 'ancienne' ? RED : GREEN); var pk = PKD[p.kind] || PKN[p.kind] || 'Photo'; g.txt(pk, x, g.y + ch + 4.5); var pkw = doc.getTextWidth(g.T(pk));
            g.font('normal', 8, MID); g.txt(doc.splitTextToSize(g.T((p.note ? p.note + ' · ' : '') + SHORT(new Date(p.at || Date.now()))), cw - pkw - 4)[0], x + cw, g.y + ch + 4.5, { align: 'right' });
          });
          g.y += ch + 14;
          return fin0(ref);
        };
      }
      var cQ = 140, cM = R - 3;
      var head = function () { g.col('setFillColor', INK); doc.roundedRect(L, g.y - 5.5, W, 9, 1.5, 1.5, 'F'); g.font('bold', 8.5, WHITE); g.txt('DÉSIGNATION', L + 4, g.y); g.txt('QTÉ × PRIX', cQ, g.y, { align: 'right' }); g.txt('MONTANT', cM, g.y, { align: 'right' }); g.y += 9; };
      head();
      var subs = [], allRows = [];
      o.sections.forEach(function (sec) { sec.rows.forEach(function (x) { allRows.push(x); }); });
      var K = o.lot || null, marks = o.quote || o.cmd || K ? [] : g.payMarks(allRows, o.paid, o.total), mi = 0;
      o.sections.forEach(function (sec) {
        if (!sec.rows.length) return; g.room(18, head);
        var t = sec.title.toUpperCase(); g.font('bold', 9.5, g.ACC); g.txt(t, L + 4, g.y); g.col('setDrawColor', g.ACC); doc.setLineWidth(0.4); doc.line(L + 4, g.y + 1.4, L + 4 + doc.getTextWidth(g.T(t)), g.y + 1.4); g.y += 6.5;
        var sub = 0;
        sec.rows.forEach(function (x, k) {
          var pm = marks[mi++] || null;
          g.font('normal', 9.5, INK); var lines = doc.splitTextToSize(g.T(x[0]), cQ - L - 40), h = lines.length * 4.3 + 2.5 + (x[3] || pm ? 3.5 : 0); g.room(h, head);
          if (k % 2 === 0) { g.col('setFillColor', SOFT); doc.rect(L, g.y - 4.4, W, h, 'F'); }
          g.txt(lines, L + 4, g.y); if (x[3]) { g.font('normal', 8, MID); g.txt(x[3], L + 4, g.y + lines.length * 4.4 - 0.2); }
          g.font('normal', 9, MID); g.txt(x[1] || '', cQ, g.y, { align: 'right' }); g.font('bold', 9.5, INK); g.txt(g.F(x[2]), cM, g.y, { align: 'right' });
          if (pm) { g.font('bold', 7.8, pm[1]); g.txt(pm[0], cM, g.y + lines.length * 4.4 - 0.2, { align: 'right' }); }
          sub += x[2] || 0; g.y += h;
        });
        subs.push([sec.title, sub]);
        g.font('normal', 9, MID); g.txt('Sous-total ' + sec.title.toLowerCase(), cQ, g.y + 1, { align: 'right' }); g.font('bold', 10, INK); g.txt(g.F(sub), cM, g.y + 1, { align: 'right' });
        g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.line(L, g.y + 4, R, g.y + 4); g.y += 11;
      });
      if (o.fee) subs.push(['Livraison', o.fee]);
      /* La remise est toujours écrite sur la facture et le devis (demande du propriétaire, 12/12/2026). */
      /* Vente d'un chargement (v969) : sa commission (pas « Remise ») et les frais qu'il a payés sont retirés, chacun sur sa ligne ; le total est ce qu'il doit remettre. */
      if (K) lotRows(K, false).forEach(function (x) { subs.push(x); });
      else if (+o.disc > 0) subs.push(['Remise', -Math.round(+o.disc)]);
      if (o.tva) subs.push(['TVA ' + o.tva.rate + ' %', o.tva.amount]);
      // Totaux
      var rows = subs.length > 1 || o.tva || +o.disc > 0 ? subs : [], boxH = 12 + rows.length * 5.5 + 4;
      g.room(boxH + (K ? 29 + (K.argent.length + (K.argent.length > 1 ? 1 : 0)) * 5 : 34)); g.y += 1; /* le cadre du total et le texte du paiement dessous restent sur la même feuille */
      var bx = 112, bw = R - bx, y = g.y;
      g.col('setFillColor', SOFT); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(bx, y, bw, boxH, 2.5, 2.5, 'FD');
      var ln = function (k, v, yy, b) { g.font(b ? 'bold' : 'normal', b ? 11 : 9.5, b ? INK : MID); g.txt(k, bx + 5, yy); g.font('bold', b ? 12 : 10, INK); g.txt(v < 0 ? '- ' + g.F(-v) : g.F(v), R - 5, yy, { align: 'right' }); };
      rows.forEach(function (r, i) { ln(r[0], r[1], y + 7 + i * 5.5); });
      if (rows.length) { g.col('setDrawColor', INK); doc.setLineWidth(0.4); doc.line(bx + 5, y + 7 + rows.length * 5.5 - 2.5, R - 5, y + 7 + rows.length * 5.5 - 2.5); }
      ln(K ? 'Total à remettre' : o.avoir ? 'Total rendu' : o.pro ? (o.tva ? 'Total TTC' : 'Total') : o.quote ? 'Total du devis' : o.tva ? 'Total TTC' : 'Total', K ? K.net : o.total, y + boxH - 5, true);
      /* Bon d'avoir d'un retour (v840) : les pièces exactes rendues, l'état du remboursement ; pas de paiement à demander. */
      if (o.avoir) {
        g.col('setFillColor', o.avoir.off ? [110, 112, 118] : o.avoir.ok ? GREEN : RED); doc.roundedRect(bx, y + boxH + 4, bw, 11, 2.5, 2.5, 'F');
        g.font('bold', 11, WHITE); g.txt(o.avoir.off ? 'Retour annulé' : o.avoir.ok ? 'Remboursé' : 'À confirmer', bx + 5, y + boxH + 11.3); g.font('bold', 13, WHITE); g.txt(g.F(o.total), R - 5, y + boxH + 11.5, { align: 'right' });
        var at = doc.splitTextToSize(g.T(o.avoir.text || ''), bx - L - 8); g.font('normal', 9, MID); g.txt(at, L, y + 7);
        g.y = Math.max(y + boxH + 21, y + 11 + at.length * 4); return g.finish(o.no);
      }
      if (o.quote) {
        g.col('setFillColor', g.ACC); doc.roundedRect(bx, y + boxH + 4, bw, 11, 2.5, 2.5, 'F');
        g.font('bold', 11, WHITE); g.txt(o.pro ? 'Montant proforma' : 'Montant du devis', bx + 5, y + boxH + 11.3); g.font('bold', 13, WHITE); g.txt(g.F(o.total), R - 5, y + boxH + 11.5, { align: 'right' });
        g.font('bold', 12, INK); g.txt('Merci de votre confiance !', L, y + 7);
        /* À gauche : juste le merci et la validité, en face du total. Dessous, toute la largeur : le paiement (tout reste aligné à gauche). */
        g.font('normal', 9, MID); g.txt((o.pro ? 'Cette proforma est valable ' : 'Ce devis est valable ') + (o.validDays || 15) + ' jours.', L, y + 13);
        if (o.pro) g.txt('Elle ne remplace pas la facture définitive.', L, y + 17.5);
        var mt = doc.splitTextToSize(g.T((o.repair ? '' : 'Les prix sont en francs CFA. La disponibilité des pièces est confirmée à la commande. ') + g.payText()), W);
        g.y = y + boxH + 21; g.font('normal', 8.8, MID); g.txt(mt, L, g.y); g.y += mt.length * 3.9 + 4;
        /* Devis de l'atelier : travaux, délai, conditions et signatures (règles d'un devis de garage). */
        if (o.repair) {
          var Q = o.repair, wrap = function (t) { return doc.splitTextToSize(g.T(t), W); };
          var block = function (title, lines) { g.room(9 + lines.length * 4.3); g.font('bold', 10, g.ACC); g.txt(title, L, g.y); g.y += 5; g.font('normal', 9, INK); lines.forEach(function (t) { g.txt(t, L, g.y); g.y += 4.3; }); g.y += 3; };
          if (Q.complaint) block('PANNE SIGNALÉE PAR LE CLIENT', wrap(Q.complaint));
          if (Q.work) block('TRAVAUX À EFFECTUER', wrap(Q.work));
          var cond = ['Délai prévu : ' + (Q.delay ? 'sortie du véhicule le ' + Q.delay : 'à confirmer avec le client') + '.', 'Ce devis est valable ' + (o.validDays || 40) + ' jours à partir de sa date. Les prix sont en francs CFA' + (o.tva ? ', TVA comprise' : '') + '.',
            'Signé par le client, ce devis vaut ordre de réparation.', 'Toute pièce ou tout travail en plus fera l\'objet d\'un nouvel accord du client avant d\'être fait.', 'Les pièces remplacées sont rendues au client s\'il le demande.'];
          if (Q.diagDue) cond.push('Le diagnostic reste dû même si le devis est refusé.');
          if (Q.avenantOf) cond.unshift('Avenant au devis ' + Q.avenantOf + ' : son montant remplace celui du devis accepté.');
          var cl = []; cond.forEach(function (c) { cl = cl.concat(wrap('•  ' + c)); }); block('CONDITIONS', cl);
          g.room(27, null, 268); var y3 = g.y, w2 = (W - 6) / 2;
          g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(L, y3, w2, 24, 2.5, 2.5); doc.roundedRect(L + w2 + 6, y3, w2, 24, 2.5, 2.5);
          g.font('bold', 9.5, INK); g.txt('Pour le garage', L + 4, y3 + 6); g.txt('Bon pour accord, le client', L + w2 + 10, y3 + 6);
          g.font('normal', 8.3, MID); g.txt('Nom, date et cachet', L + 4, y3 + 11); g.txt('Date, nom et signature', L + w2 + 10, y3 + 11);
          g.y = y3 + 27;
        }
        return g.finish(o.no);
      }
      var yb = y + boxH + 5;
      if (K) { K.argent.forEach(function (x, i) { if (i) yb += 5; g.font('normal', 9.5, MID); g.txt(lotPay(x), bx + 5, yb); g.font('bold', 10, INK); g.txt(g.F(x.m), R - 5, yb, { align: 'right' }); }); if (!K.argent.length) yb -= 5; else if (K.argent.length > 1) { yb += 5.5; g.font('bold', 10.5, INK); g.txt('Total remis', bx + 5, yb); g.txt(g.F(K.paid), R - 5, yb, { align: 'right' }); } } /* total des sommes remises (Cheikh, 24/12/2026 : « le total des remis doit être affiché », v972) */
      else if (o.cmd && !(o.paid > 0)) yb -= 5; /* commande sans acompte : pas de ligne « 0 F » */
      else { g.font('normal', 9.5, MID); g.txt((o.cmd ? 'Acompte reçu' : 'Payé') + (o.mode ? ' (' + o.mode + ')' : ''), bx + 5, yb); g.font('bold', 10, INK); g.txt(g.F(o.paid), R - 5, yb, { align: 'right' }); }
      var prev = (o.previous || []).filter(function (x) { return x.left > 0; });
      /* Facture payée en entier : plus de bande verte « Facture soldée 0 F » (le propriétaire, 19/12/2026 : « si la facture est soldée, 0 F, ce n'est pas nécessaire
         de l'afficher », v924) ; « Payé » et le badge « PAYÉE » du haut suffisent. La bande « Reste à payer » reste quand il reste quelque chose. */
      var plus = K && o.left < 0 ? -o.left : 0, bar = o.left > 0 || plus || prev.length; /* plus : remis et frais payés, plus que ce qu'il doit (v970) */
      if (bar) {
        g.col('setFillColor', o.left > 0 ? g.ACC : GREEN); doc.roundedRect(bx, yb + 4, bw, 11, 2.5, 2.5, 'F');
        g.font('bold', 11, WHITE); g.txt(o.left > 0 ? (prev.length ? 'Reste sur cette facture' : K ? 'Reste à nous remettre' : o.cmd ? 'À payer à la remise' : 'Reste à payer') : plus ? 'En votre faveur' : 'Facture soldée', bx + 5, yb + 11.3); g.font('bold', 13, WHITE); g.txt(g.F(plus || o.left), R - 5, yb + 11.5, { align: 'right' });
      }
      if (!prev.length) {
        g.font('bold', 12, INK); g.txt('Merci de votre confiance !', L, y + 7);
        /* Dessous, sur toute la largeur et aligné à gauche : recommandations puis paiement. */
        g.font('normal', 8.8, MID); var mt2 = doc.splitTextToSize(g.T((o.cmd ? o.cmd + ' ' : o.advice ? 'Recommandations pour la prochaine visite : ' + o.advice + '. ' : '') + g.payText()), W);
        g.y = Math.max(yb + (bar ? 21 : 9), y + 13); g.txt(mt2, L, g.y); g.y += mt2.length * 3.9 + 2;
        return g.finish(o.no);
      }
      // Anciennes factures pas encore payées, ajoutées toutes seules
      var pl = prev.reduce(function (t, x) { return t + x.left; }, 0);
      g.font('bold', 9.5, INK); g.txt(doc.splitTextToSize(g.T('Vous avez aussi ' + prev.length + ' ancienne' + (prev.length > 1 ? 's' : '') + ' facture' + (prev.length > 1 ? 's' : '') + ' pas encore payée' + (prev.length > 1 ? 's' : '') + ' : ' + g.F(pl) + '. Le détail est dans votre relevé de compte.'), bx - L - 10), L, y + 7);
      // Le vrai total du jour, visible dès la première page
      g.col('setFillColor', INK); doc.roundedRect(L, y + 17, bx - L - 8, 15, 2.5, 2.5, 'F');
      g.font('normal', 8.5, [205, 205, 210]); g.txt('Total à payer aujourd\'hui, avec les anciennes factures', L + 4, y + 22.5);
      g.font('bold', 13, WHITE); g.txt(g.F(Math.max(0, o.left + pl)), L + 4, y + 29);
      /* Sur la facture, seulement les totaux des anciennes factures (demande de Mandiaye) : le détail de chacune est dans le relevé de compte. */
      g.y = Math.max(yb + 26, y + 41);
      // Total à payer ce jour-là
      g.room(36);
      var y2 = g.y, bx2 = 112, bw2 = R - bx2, tot = o.left + pl;
      g.col('setFillColor', SOFT); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(bx2, y2, bw2, 14, 2.5, 2.5, 'FD');
      g.font('normal', 9.3, MID); g.txt('Reste sur la facture ' + o.no, bx2 + 5, y2 + 6); g.font('bold', 9.8, INK); g.txt(g.F(o.left), R - 5, y2 + 6, { align: 'right' });
      g.font('normal', 9.3, MID); g.txt('Anciennes factures (' + prev.length + ')', bx2 + 5, y2 + 11); g.font('bold', 9.8, INK); g.txt(g.F(pl), R - 5, y2 + 11, { align: 'right' });
      g.col('setFillColor', g.ACC); doc.roundedRect(bx2, y2 + 17, bw2, 12, 2.5, 2.5, 'F');
      g.font('bold', 10.5, WHITE); g.txt('Total à payer au ' + SHORT(o.date || new Date()), bx2 + 5, y2 + 24.6); g.font('bold', 13, WHITE); g.txt(g.F(tot), R - 5, y2 + 24.8, { align: 'right' });
      g.font('bold', 12, INK); g.txt('Merci de votre confiance !', L, y2 + 6);
      g.font('normal', 8.8, MID); var pt = doc.splitTextToSize(g.T(g.payText()), W); g.txt(pt, L, y2 + 36);
      g.y = y2 + 36 + pt.length * 3.9 + 2;
      return g.finish(o.no);
    });
  }

  /* Relevé des créances : o = { client:{name, phone, vehicle}, items:[{no, date:Date, days, legacy, lines:[[désignation, qté×prix, montant]], total, paidBefore, pays:[[Date, mode, montant]], left}] } */
  /* o.sup : relevé de compte d'un fournisseur (demande de Mandiaye, 16/12/2026) : mêmes blocs, mais « Achat », « Fournisseur », pas de « comment payer »
     ni de publicité ; o.credit = avance déjà versée chez lui (payé en trop avant), retirée du reste à payer. */
  function statement(o) {
    var open = o.items.filter(function (x) { return x.left > 0; }), S = !!o.sup, cr = S ? Math.max(0, +o.credit || 0) : 0;
    var totalLeft = open.reduce(function (t, x) { return t + x.left; }, 0), net = Math.max(0, totalLeft - cr);
    var ref = (S ? 'Relevé fournisseur ' : 'Relevé ') + new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()).replace(/-/g, '');
    var what = S ? 'achat' : 'facture';
    return base({ company: o.company && window.SU_COS ? window.SU_COS()[o.company] : undefined, title: S ? 'RELEVÉ DE COMPTE FOURNISSEUR' : 'RELEVÉ DE CRÉANCES', no: null, dateLabel: 'au ' + LONG(new Date()), badge: open.length && net > 0 ? [open.length + ' ' + what + (open.length > 1 ? 's' : '') + ' à payer', RED] : ['À JOUR', GREEN] }).then(function (g) {
      var doc = g.doc, L = g.L, R = g.R, W = g.W, a = g.a; g.noAd = S;
      g.card(L, W, S ? 'Fournisseur' : 'Client', [[o.client.name || (S ? 'Fournisseur' : 'Client'), true], [o.client.phone ? 'Tél. ' + o.client.phone : ''], [o.client.vehicle || '']]);
      g.y += g.lastH + 6;
      if (!open.length) {
        g.font('bold', 13, GREEN); g.txt(S ? 'Rien à payer à ce fournisseur à ce jour.' : 'Aucun reste à payer. Merci de votre confiance !', L, g.y); g.y += 10;
        return g.finish(ref);
      }
      var cQ = 140, cM = R - 3;
      window.SU_NEUF(open).forEach(function (x) { x.pays = window.SU_NEUF(x.pays, function (p) { return p[0]; }); g.openBlock(x); }); /* la plus récente en haut (v1003), comme le relevé du relais */
      // Récapitulatif
      var totalInv = open.reduce(function (t, x) { return t + x.total; }, 0), paidSum = totalInv - totalLeft;
      var ag = [[0, 30, 'Moins de 30 jours'], [31, 90, '1 à 3 mois'], [91, 99999, 'Plus de 3 mois']].map(function (b) { return [b[2], open.filter(function (x) { return x.days >= b[0] && x.days <= b[1]; }).reduce(function (t, x) { return t + x.left; }, 0)]; }).filter(function (b) { return b[1] > 0; });
      var ex = cr ? 5 : 0;
      g.room(44 + ex);
      var y = g.y, bx = 112, bw = R - bx;
      g.col('setFillColor', SOFT); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(bx, y, bw, 14 + ex, 2.5, 2.5, 'FD');
      g.font('normal', 9.3, MID); g.txt(S ? 'Total des achats' : 'Total des factures', bx + 5, y + 6); g.font('bold', 9.8, INK); g.txt(g.F(totalInv), R - 5, y + 6, { align: 'right' });
      g.font('normal', 9.3, GREEN); g.txt('Déjà payé', bx + 5, y + 11); g.txt('- ' + g.F(paidSum), R - 5, y + 11, { align: 'right' });
      if (cr) { g.txt('Avance déjà versée', bx + 5, y + 16); g.txt('- ' + g.F(Math.min(cr, totalLeft)), R - 5, y + 16, { align: 'right' }); }
      g.col('setFillColor', g.ACC); doc.roundedRect(bx, y + 17 + ex, bw, 12, 2.5, 2.5, 'F');
      g.font('bold', 10.5, WHITE); g.txt(S ? 'Reste à payer' : 'Total à payer aujourd\'hui', bx + 5, y + 24.6 + ex); g.font('bold', 13, WHITE); g.txt(g.F(net), R - 5, y + 24.8 + ex, { align: 'right' });
      g.font('bold', 12, INK); g.txt(S ? 'Relevé de nos achats' : 'Merci de votre confiance !', L, y + 6);
      g.font('normal', 8.8, MID); g.txt(doc.splitTextToSize(g.T(S ? 'Ce relevé reprend nos achats chez ce fournisseur pas encore réglés à ce jour.' : 'Ce relevé reprend vos factures pas encore réglées à ce jour.'), bx - L - 10), L, y + 12);
      var ya = y + 12 + 2 * 3.8 + 3;
      if (ag.length > 1) ag.forEach(function (b) { g.font('normal', 8.4, MID); g.txt(b[0], L, ya); g.font('bold', 8.6, INK); g.txt(g.F(b[1]), bx - 12, ya, { align: 'right' }); ya += 4.4; });
      /* Dessous, sur toute la largeur et aligné à gauche : comment payer (pas pour un fournisseur). */
      g.y = Math.max(y + 33 + ex, ya + 1);
      if (!S) { g.font('normal', 8.8, MID); var pt = doc.splitTextToSize(g.T(g.payText()), W); g.txt(pt, L, g.y); g.y += pt.length * 3.9 + 1; }
      return g.finish(ref);
    });
  }

  /* Partager un PDF : sur téléphone, la feuille de partage (WhatsApp) ; sur ordinateur, téléchargement puis WhatsApp. */
  /* Relevés séparés par société : un pour Saloum Automobile, un pour Saloum Univers Services Groupe, chacun avec ses factures, son logo et son compte en banque. */
  function statements(o, fname, msgFor, phone) {
    var a = A(), by = {};
    (o.items || []).forEach(function (x) { if (x.left > 0) { var k = x.company === 'SUNUS' ? 'SUNUS' : 'SA'; (by[k] = by[k] || []).push(x); } });
    var cos = ['SA', 'SUNUS'].filter(function (k) { return by[k]; });
    if (!cos.length) return statement(Object.assign({}, o, { items: [], company: 'SA' })).then(function (blob) { return share(blob, fname + '.pdf', msgFor('SA', 0), phone); });
    return cos.reduce(function (p, k) {
      return p.then(function () {
        var due = by[k].reduce(function (t, x) { return t + x.left; }, 0);
        return statement(Object.assign({}, o, { items: by[k], company: k })).then(function (blob) { return share(blob, fname + (cos.length > 1 ? '-' + (k === 'SA' ? 'Saloum-Automobile' : 'Saloum-Univers-Services-Groupe') : '') + '.pdf', msgFor(k, due), phone); });
      });
    }, Promise.resolve());
  }
  function share(blob, fname, msg, phone) {
    var a = A(); if (window.SU_WALINE) msg = window.SU_WALINE(msg);
    /* Tous les envois au client passent par le logiciel : le document part du numéro de l'entreprise, jamais du téléphone de l'employé. */
    if (waKey(phone) && a.notifyClient) {
      var nm = (/^Bonjour\s+([^,\n]+)/.exec(msg || '') || [])[1] || '', title = fname.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ');
      return a.notifyClient({ phone: phone, name: nm.trim(), title: title }, blob).catch(function () {});
    }
    var file = new File([blob], fname, { type: 'application/pdf' }), wa = waKey(phone);
    if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: fname.replace(/\.pdf$/, ''), text: msg }).catch(function () {});
    saveBlob(blob, fname); a.toast('PDF téléchargé : joignez-le dans la discussion WhatsApp');
    if (wa) window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
    return Promise.resolve();
  }
  function busy(b, fn) { var lab = b.textContent; b.disabled = true; b.textContent = 'Préparation du PDF…'; return fn().then(function (x) { b.disabled = false; b.textContent = lab; return x; }, function () { b.disabled = false; b.textContent = lab; A().toast('PDF impossible pour le moment, réessayez'); }); }

  /* Facture d'une vente de la caisse (ou d'une vente à crédit), avec les paiements reçus depuis. */
  var PAYL = { especes: 'espèces', wave: 'Wave', om: 'Orange Money', credit: 'crédit', virement: 'virement', cheque: 'chèque', echange: 'échange' };
  /* Les paiements d'une facture à crédit (la base ne laisse lire au responsable agro que les paiements agro : agroQ). */
  function salePays(s) {
    var a = A(), Q = a.db.collection('payments').where('saleId', '==', s.id), F = window.SU_FACTEDIT; if (F && F.agroQ) Q = F.agroQ(a, Q, s);
    return Q.get().then(function (q) { var l = []; q.forEach(function (d) { l.push(d.data()); }); return l; });
  }
  /* Payé et reste d'une facture à crédit, retours compris (v995) : l'argent rendu au client (rend) et un avoir dépensé ailleurs (avoirOut) ne changent pas ce qu'il a payé sur la facture ;
     un avoir déduit de ce qu'il doit compte comme payé (av : cette part, écrite « dont avoir »). */
  function payeOf(s, l) {
    var a = A(), p0 = l.reduce(function (t, p) { return t + (p.rend || p.avoirOut ? 0 : +p.amount || 0); }, 0), T = +s.total || 0; if (p0 >= T || !s.id) return Promise.resolve({ paid: p0, av: 0 });
    return a.db.collection('returns').where('saleId', '==', s.id).get().then(function (q) { var v = 0; q.forEach(function (d) { var x = d.data(); if (x.refundMode === 'avoir' && x.st !== 'attente' && x.st !== 'annule') v += +x.amount || 0; }); v = Math.max(0, Math.min(v, T - p0)); return { paid: p0 + v, av: v }; }, function () { return { paid: p0, av: 0 }; });
  }
  var sumP = function (l) { return l.reduce(function (t, p) { return t + (+p.amount || 0); }, 0); };
  /* Facture d'une vente de chargement (le propriétaire, 24/12/2026, photo de la facture de 58 sacs de manioc : « il doit être moins sa commission et les frais, parce que
     tous les frais sont payés à l'avance, avant ces ventes », v969). Avant : la commission s'appelait « Remise » et les frais payés par le vendeur étaient cachés dans « Payé ».
     Rend null si la facture ne vient pas d'un chargement, sinon { com, comTxt, rem (autre remise), frais [{ l, m }], fr (total des frais), net (à remettre), argent [{ d, mode, m }], paid, left }.
     Le reste est toujours le même qu'avant : la part « frais » des paiements (fraisV, ou une avance payée par ses frais) change seulement de place. Les frais à sa charge pas encore
     comptés (pend) sont retirés aussi, ses factures les plus anciennes d'abord, comme lotRemise du relais. Même calcul que lotFac() du relais. */
  function lotOf(s, pays) {
    var a = A(), n = function (v) { return Math.round(+v || 0); }, day = function (v) { var d = v && a.toDate ? a.toDate(v) : null; return d ? d.toISOString().slice(0, 10) : ''; };
    if (!s || !s.id || s.act !== 'agro' || s.pay !== 'credit' || !a.db) return Promise.resolve(null);
    return a.db.collection('cultures').where('kind', '==', 'lot').get().then(function (q) {
      var L = null, X = null; q.forEach(function (d) { if (X) return; var l = d.data(), x = (l.ventes || []).filter(function (v) { return v.id === s.id; })[0]; if (x) { L = l; X = x; } });
      var V = L && (L.vend || []).filter(function (v) { return v.id === X.v; })[0]; if (!V) return null;
      var disc = Math.max(0, n(s.discount)), K = { com: V.garde === false ? 0 : Math.min(disc, n(X.com)), frais: [], argent: [], fr: 0, paid: 0 }, all = sumP(pays);
      K.rem = disc - K.com; K.comTxt = K.com && +V.com && Math.abs(X.q * V.com - K.com) < 1 ? a.qty(X.q) + ' × ' + a.fmt(V.com) + ' F' : '';
      pays.forEach(function (p) {
        var av = p.fromAv ? (L.avances || []).filter(function (x) { return x.id === p.fromAv; })[0] : null, m = n(p.amount); if (!m) return;
        if (p.fraisV || (av && av.frais)) { K.fr += m; return; } K.paid += m; K.argent.push({ d: (av && av.d) || String(p.date || '').slice(0, 10) || day(p.at), mode: (av && av.mode) || p.mode || '', m: m, a: p.fromAv || '' });
      });
      var F = (L.frais || []).filter(function (f) { return f.pv === V.id && f.k !== 'commission' && !f.del; }), pend = F.reduce(function (t, f) { return t + (f.pend ? n(f.m) : 0); }, 0);
      var libre = (L.avances || []).filter(function (x) { return x.v === V.id && n(x.m) > n(x.used); }), ix = L.ventes.indexOf(X), dern = true;
      var autres = pend || libre.length ? L.ventes.filter(function (v) { return v.v === V.id && v !== X; }) : [];
      return Promise.all(autres.map(function (v) { return a.db.collection('sales').doc(v.id).get().then(function (d) {
        var o = d.exists ? d.data() : null; if (!o || o.status === 'annulee') return 0; if (L.ventes.indexOf(v) > ix) { dern = false; return 0; }
        return pend && o.pay === 'credit' ? salePays({ id: v.id, act: 'agro' }).then(function (l) { return Math.max(0, n(o.total) - sumP(l)); }) : 0;
      }); })).then(function (r) {
        var avant = r.reduce(function (t, x) { return t + x; }, 0), left = Math.max(0, n(s.total) - all), p = Math.min(left, Math.max(0, pend - avant)); K.fr += p; K.left = left - p;
        /* Toujours les mêmes chiffres que le chargement (le propriétaire, 24/12/2026 : « corrige la facture pour qu'elle synchronise avec le chargement », v970) : la dernière facture
           du vendeur porte aussi ce qui dépasse, frais plus grands que ce qu'il doit et argent remis en trop ; K.left négatif = en sa faveur. */
        if (dern) { var sp = Math.max(0, pend - avant - p); K.fr += sp; K.left -= sp; libre.forEach(function (x) { var m = n(x.m) - n(x.used), y; K.left -= m; if (x.frais) { K.fr += m; return; } K.paid += m; y = K.argent.filter(function (z) { return z.a === x.id; })[0]; if (y) y.m += m; else K.argent.push({ d: x.d || '', mode: x.mode || '', m: m, a: x.id }); }); }
        K.argent = window.SU_NEUF(K.argent, function (x) { return x.d; }); K.net = n(s.total) - K.fr;
        /* Deux frais du même nom (récolte 87 000 F + 500 F) : une seule ligne (« ajouter les 500 F dans récolte », v970). */
        var FL = []; F.forEach(function (f) { var l = 'Frais : ' + (f.k === 'recolteurs' ? 'Transport des ouvriers' : f.label || 'autre').replace(/^./, function (c) { return c.toLowerCase(); }), y = FL.filter(function (z) { return z.l === l; })[0]; if (y) y.m += n(f.m); else FL.push({ l: l, m: n(f.m) }); });
        if (K.fr) K.frais = FL.length < 9 && FL.reduce(function (t, f) { return t + f.m; }, 0) === K.fr ? FL : [{ l: 'Frais payés par vous', m: K.fr }];
        return K;
      });
    }).catch(function () { return null; });
  }
  /* Les lignes « moins » d'une vente de chargement : commission, autre remise, chaque frais. */
  function lotRows(K, lui) { return (K.com ? [[(lui ? 'Sa commission' : 'Votre commission') + (K.comTxt ? ' (' + K.comTxt + ')' : ''), -K.com]] : []).concat(K.rem > 0 ? [['Remise', -K.rem]] : [], K.frais.map(function (f) { return [lui ? f.l.replace('par vous', 'par lui') : f.l, -f.m]; })); }
  function lotPay(x) { return 'Remis' + (x.d ? ' le ' + x.d.split('-').reverse().join('/') : '') + (PAYL[x.mode] ? ' (' + PAYL[x.mode] + ')' : ''); }
  function saleInvoice(s) {
    var a = A();
    var paysP = s.pay === 'credit' && s.id ? salePays(s).catch(function () { return []; }) : Promise.resolve(null);
    var key = s.clientKey || waKey(s.client && s.client.phone);
    return Promise.all([paysP, openFor(key, s.id), paysP.then(function (l) { return l ? lotOf(s, l) : null; }), paysP.then(function (l) { return l ? payeOf(s, l) : null; })]).then(function (rr) {
      var paid = rr[3] ? rr[3].paid : s.total, previous = rr[1], K = rr[2], groups = {};
      (s.items || []).forEach(function (it) {
        var k = it.kind === 'mo' ? "Main d'œuvre" : it.kind === 'diag' ? 'Diagnostic' : it.kind === 'parking' ? 'Parking' : (window.SU_IS_AGRO && window.SU_IS_AGRO(it.cat)) ? 'Produits' : 'Pièces';
        (groups[k] = groups[k] || []).push([it.name, (it.incl ? (+it.qty > 1 ? a.qty(it.qty) + ' · ' : '') + 'compris' : a.qty(it.qty) + ' × ' + a.fmt(it.price)), Math.round(it.qty * it.price), A().warSub(K && String(it.ref || '').toLowerCase() === String(it.name || '').toLowerCase() ? Object.assign({}, it, { ref: '' }) : it)]);
      });
      var order = ['Pièces', 'Produits', "Main d'œuvre", 'Diagnostic', 'Parking'];
      var d = s.oldAt ? new Date(s.oldAt) : (a.toDate(s.at) || new Date());
      /* Facture au nom de la société choisie au comptoir ; Saloum Univers Services Groupe : montant hors TVA, TVA, total TVA comprise. */
      var CO = s.company && window.SU_COS ? window.SU_COS()[s.company] : null, sub = s.sub || {};
      if (CO && s.act === 'agro') CO = agroCo(CO); /* Saloum Agro : numéros de Cheikh et d'Elhadji */
      return invoice({ company: CO || undefined, tva: sub.tva ? { rate: sub.rate, amount: sub.tva, ht: sub.ht } : null, no: s.no, date: d, client: { name: (s.client && s.client.name) || '', phone: (s.client && s.client.phone) || '', address: (s.client && s.client.address) || '', email: (s.client && s.client.email) || '' }, vehicle: s.vehicle || undefined, info: [s.client && s.client.vehicle ? s.client.vehicle : '', s.driver ? 'Chauffeur : ' + s.driver : ''],
        sections: order.filter(function (k) { return groups[k]; }).map(function (k) { return { title: k, rows: groups[k] }; }), fee: 0, disc: +s.discount || 0,
        total: s.total, paid: Math.min(paid, s.total), mode: s.split && s.split.length ? s.split.map(function (l) { return (l.d ? 'échange (' + l.d + ')' : (PAYL[l.m] || l.m)) + ' ' + a.fmt(l.a) + ' F'; }).join(' + ') : s.pay === 'credit' ? (rr[3] && rr[3].av && !K ? 'dont avoir ' + a.fmt(rr[3].av) + ' F' : '') : PAYL[s.pay] || '', left: K ? K.left : Math.max(0, s.total - paid), lot: K, previous: previous });
    });
  }
  /* Ticket de caisse (demande de Mandiaye, 17/12/2026 : « imprimer en facture POS », « ticket de caisse ») : la même facture sur papier de 80 mm
     (page de 72 mm, la largeur que la tête de l'imprimante thermique imprime), noir et blanc, sans couleur, traits et chiffres en gras.
     Mêmes articles, remise, TVA, total et paiement que la facture PDF ; la longueur suit le nombre d'articles. */
  function grayLogo(im) {
    if (!im || !im.d || window.SU_IMG) return Promise.resolve(im);
    return new Promise(function (ok) {
      var i = new Image(); i.onerror = function () { ok(im); };
      i.onload = function () { try {
        var k = Math.min(1, 500 / (i.naturalWidth || 1)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height);
        var D = x.getImageData(0, 0, c.width, c.height), p = D.data;
        for (var n = 0; n < p.length; n += 4) { var g = 0.3 * p[n] + 0.59 * p[n + 1] + 0.11 * p[n + 2]; g = g > 230 ? 255 : Math.round(g * 0.75); p[n] = p[n + 1] = p[n + 2] = g; p[n + 3] = 255; }
        x.putImageData(D, 0, 0); ok({ d: c.toDataURL('image/png'), w: c.width, h: c.height });
      } catch (e) { ok(im); } };
      i.src = im.d;
    });
  }
  function saleTicket(s) {
    var a = A(), COS = window.SU_COS ? window.SU_COS() : {}, CO = COS[s.company] || COS.SA || {}, C0 = window.SU_COMPANY || {};
    if (s.act === 'agro') CO = agroCo(CO); /* Saloum Agro : numéros de Cheikh et d'Elhadji */
    var lK = null, paidP = s.pay === 'credit' && s.id && a.db ? salePays(s).then(function (l) { return lotOf(s, l).then(function (K) { lK = K; return K ? sumP(l) : payeOf(s, l).then(function (x) { return x.paid; }); }); }).catch(function () { return null; }) : Promise.resolve(null);
    return Promise.all([loadPdf(), imgData(CO.logo || 'img/saloum-automobile.png').then(grayLogo), paidP]).then(function (r) {
      var J = r[0], logo = r[1], paid = r[2], W = 72, X0 = 4, X1 = 68, CW = 64;
      var T = function (v) { return String(v == null ? '' : v).replace(/[\u00a0\u202f]/g, ' ').replace(/[‘’]/g, "'").replace(/\u2212/g, '-').replace(/\s*\u21a9/g, ' (retour)'); };
      var F = function (n) { return T(a.fmt(Math.round(n || 0))) + ' F'; };
      var d = s.oldAt ? new Date(s.oldAt) : (a.toDate(s.at) || new Date()), cl = s.client || {}, V = s.vehicle || {}, sub = s.sub || {};
      var items = s.items || [], art = items.reduce(function (t, i) { return t + Math.round((+i.qty || 0) * (+i.price || 0)); }, 0), disc = +s.discount || 0;
      var spl = (s.split || []).reduce(function (t, l) { return t + (+l.a || 0); }, 0);
      var mode = a.payTxt ? a.payTxt(s) : ''; if (!mode) mode = s.pay === 'credit' ? 'À crédit' : (PAYL[s.pay] || s.pay || ''); mode = mode.charAt(0).toUpperCase() + mode.slice(1);
      var tel = (CO.contacts || []).map(function (c) { return /^(contact|tél\.?)$/i.test(c[0]) ? 'Tél. ' + c[1] : c[0] + ' : ' + c[1]; });
      if (!tel.length && CO.phone) tel = ['Tél. ' + CO.phone];
      var paint = function (doc, on) {
        var y = 4;
        var font = function (st, sz) { doc.setFont('helvetica', st); doc.setFontSize(sz); };
        var cut = function (t, w) { return doc.splitTextToSize(T(t), w); };
        var center = function (t, st, sz, lh) { if (!t) return; font(st, sz); cut(t, CW).forEach(function (l) { y += lh; if (on) doc.text(l, W / 2, y, { align: 'center' }); }); };
        var dash = function (g) { y += g || 3; if (on) { doc.setLineWidth(0.4); for (var x = 3; x < 69; x += 2.6) doc.line(x, y, Math.min(69, x + 1.5), y); } y += 1; };
        /* Un nom et son chiffre sur la même ligne ; s'ils ne tiennent pas ensemble, le chiffre passe à la ligne suivante, jamais coupé ni serré. */
        var row = function (l, v, o) {
          o = o || {}; var sl = o.sz || 9.5, sv = o.vz || sl, ls = o.lb ? 'bold' : 'normal'; if (v === '' || v == null) return;
          font(ls, sl); var lw = doc.getTextWidth(T(l)); font('bold', sv); var vw = doc.getTextWidth(T(v)); y += o.lh || 4.9;
          if (lw + vw + 3 <= CW) { if (on) { font(ls, sl); doc.text(T(l), X0, y); font('bold', sv); doc.text(T(v), X1, y, { align: 'right' }); } return; }
          font(ls, sl); cut(l, CW).forEach(function (t, i) { if (i) y += 4.2; if (on) doc.text(t, X0, y); });
          font('bold', sv); cut(v, CW).forEach(function (t) { y += 4.6; if (on) doc.text(t, X1, y, { align: 'right' }); });
        };
        if (on) { doc.setDrawColor(0); doc.setFillColor(0); doc.setTextColor(0); }
        if (logo && logo.d && logo.w && logo.h) { var rt = logo.w / logo.h, lh = Math.min(16, 40 / rt), lw = lh * rt; if (on) doc.addImage(logo.d, 'PNG', (W - lw) / 2, y, lw, lh); y += lh; }
        center(CO.name || C0.name, 'bold', 11, 5);
        center(CO.address, 'normal', 8.5, 3.9);
        tel.forEach(function (t) { center(t, 'normal', 8.5, 3.9); });
        center([CO.ninea ? 'NINEA ' + CO.ninea : '', CO.rccm ? 'RCCM ' + CO.rccm : ''].filter(Boolean).join(' · '), 'normal', 7.5, 3.6);
        y += 3; if (on) { doc.roundedRect(3, y, 66, 9, 1.6, 1.6, 'F'); doc.setTextColor(255); font('bold', 13); doc.text('TICKET DE CAISSE', W / 2, y + 6.3, { align: 'center' }); doc.setTextColor(0); } y += 9;
        center('Facture ' + (s.no || ''), 'bold', 11.5, 6);
        center(LONG(d) + (HASTIME(d) ? ' à ' + HOUR(d) : ''), 'normal', 9, 4.4);
        dash(2.5);
        row('Client', cl.name || 'Client au comptoir', { sz: 9 });
        if (cl.phone) row('Tél.', cl.phone, { sz: 9 });
        if (V.plate || V.brand || V.model) row('Véhicule', [V.plate, V.brand && String(V.model || '').toLowerCase().indexOf(String(V.brand).toLowerCase()) < 0 ? V.brand + ' ' + (V.model || '') : V.model].filter(Boolean).join(' · '), { sz: 9 });
        if (s.driver) row('Chauffeur', s.driver, { sz: 9 });
        if (s.byName) row('Vendeur', s.byName, { sz: 9 });
        dash();
        items.forEach(function (it, k) {
          font('bold', 9.5); cut(it.name || 'Article', CW).forEach(function (t, i) { y += i ? 4.2 : (k ? 5.2 : 4.6); if (on) doc.text(t, X0, y); });
          row(a.qty(it.qty) + ' x ' + F(it.price), F((+it.qty || 0) * (+it.price || 0)), { sz: 9, vz: 10.5, lh: 4.7 });
          var sm = [it.ref ? 'Réf. ' + it.ref : '', it.serial ? 'N° de série ' + it.serial : '', it.warranty ? 'Garantie : ' + it.warranty : ''].filter(Boolean).join(' · ');
          if (sm) { font('normal', 8); cut(sm, CW).forEach(function (t) { y += 3.7; if (on) doc.text(t, X0, y); }); }
        });
        dash();
        if (disc || sub.tva) row('Sous-total (' + items.length + ' article' + (items.length > 1 ? 's' : '') + ')', F(art));
        if (lK) lotRows(lK, false).forEach(function (x) { row(x[0], '- ' + F(-x[1])); }); else if (disc) row('Remise', '- ' + F(disc));
        if (sub.tva) { row('Total HT', F(sub.ht)); row('TVA ' + (sub.rate || 18) + ' %', F(sub.tva)); }
        y += 3; var top = y; if (on) { doc.setLineWidth(0.9); doc.roundedRect(2.5, top, 67, 11, 1.8, 1.8, 'S'); font('bold', 13); doc.text(lK ? 'À REMETTRE' : 'TOTAL', X0 + 0.5, top + 7.6); font('bold', 14); doc.text(F(lK ? lK.net : s.total), X1 - 0.5, top + 7.6, { align: 'right' }); } y = top + 11;
        y += 1; row('Paiement', mode, { sz: 9.5 });
        if (s.pay === 'especes' && +s.change > 0) row('Monnaie rendue', F(s.change));
        if (lK) { lK.argent.forEach(function (x) { row(lotPay(x), F(x.m)); }); if (lK.argent.length > 1) row('Total remis', F(lK.paid), { lb: true }); row(lK.left < 0 ? 'En votre faveur' : 'Reste à remettre', F(Math.abs(lK.left)), { lb: true, sz: 10.5, vz: 12 }); }
        else if (s.pay === 'credit') { var pd = Math.min(s.total || 0, Math.max(paid == null ? 0 : paid, spl)), left = Math.max(0, (s.total || 0) - pd); row('Déjà payé', F(pd)); row('Reste à payer', F(left), { lb: true, sz: 10.5, vz: 12 }); }
        dash(4.5);
        center('Merci de votre confiance !', 'bold', 11, 5.5);
        if (items.some(function (i) { return i.warranty; })) center('Gardez ce ticket : il sert de garantie.', 'normal', 8.5, 4);
        center(C0.motto, 'italic', 9, 4.2);
        center(SITE, 'normal', 8, 3.9);
        return y + 6;
      };
      var H = Math.max(90, Math.ceil(paint(new J({ unit: 'mm', format: [W, 2000] }), false))), doc = new J({ unit: 'mm', format: [W, H] });
      paint(doc, true);
      return doc.output('blob');
    });
  }
  /* Facture d'une commande de la boutique en ligne. */
  function orderInvoice(o, co) {
    var a = A(), groups = {}, CO = window.SU_COS ? window.SU_COS()[co || o.company || ((window.SU_IS_AGRO && window.SU_IS_AGRO(o.cat)) ? 'SUNUS' : 'SA')] : null;
    (o.items || []).forEach(function (it) { var k = (window.SU_IS_AGRO && window.SU_IS_AGRO(o.cat)) ? 'Produits' : 'Pièces'; (groups[k] = groups[k] || []).push([it.name, a.qty(it.qty) + ' × ' + a.fmt(it.price), Math.round(it.qty * it.price), A().warSub(it)]); });
    var paid = o.paidWith ? (o.paidAmount || o.total) : 0;
    return invoice({ company: CO || undefined, no: o.no, date: new Date(o.createdAt || Date.now()), client: { name: o.name, phone: o.phone }, info: [o.zone ? 'Livraison : ' + o.zone + (o.address ? ', ' + o.address : '') : ''],
      sections: Object.keys(groups).map(function (k) { return { title: k, rows: groups[k] }; }), fee: o.fee || 0,
      total: o.total, paid: Math.min(paid, o.total), mode: o.paidWith ? PAYL[o.paidWith] || o.paidWith : '', left: Math.max(0, o.total - paid) });
  }

  /* Factures à crédit pas encore payées d'un client (sauf une), avec leurs articles et paiements. */
  /* Les factures pas encore payées d'un client, avec le détail : le même calcul dans le logiciel et dans le relais (relevé envoyé avec les rappels). */
  function buildOpen(sales, pays, rets, info, exceptId) {
    var a = A(), out = []; info = info || {};
    sales.forEach(function (s) {
      if (s.pay !== 'credit' || s.status === 'annulee' || s.id === exceptId) return;
      var mp = pays.filter(function (p) { return p.saleId === s.id; }).sort(function (x, y) { return (a.toDate(x.at) || 0) - (a.toDate(y.at) || 0); });
      var av = rets.filter(function (x) { return x.saleId === s.id && x.refundMode === 'avoir'; }).reduce(function (t, x) { return t + (x.amount || 0); }, 0);
      var left = Math.max(0, (s.total || 0) - mp.reduce(function (t, p) { return t + (p.amount || 0); }, 0) - av); if (!(left > 0)) return;
      var d = s.oldAt ? new Date(s.oldAt) : (a.toDate(s.at) || new Date()), od = s.legacy && info.oldDet && info.oldDet[s.no], lines;
      if (od) {
        lines = od.map(function (i) { return [i.n, String(i.q || '').replace(/\s+Par défaut$/i, '') + ' × ' + a.fmt(i.p), i.t]; });
        var diff = Math.round((s.oldTotal || s.total) - od.reduce(function (t, i) { return t + (i.t || 0); }, 0)); if (diff) lines.push([diff < 0 ? 'Remise sur la facture' : 'Frais sur la facture', '', diff]);
      } else { lines = (s.items || []).map(function (i) { return [i.name + (i.ref ? ' · ' + i.ref : ''), a.qty(i.qty) + ' × ' + a.fmt(i.price), Math.round(i.qty * i.price)]; }); if (+s.discount > 0) lines.push(['Remise sur la facture', '', -Math.round(+s.discount)]); }
      var pl = mp.map(function (p) { return [a.toDate(p.at) || new Date(), PAYL[p.mode] || p.mode || '', p.amount || 0]; });
      if (av) pl.push([new Date(), 'avoir', av]);
      out.push({ company: s.company || 'SA', no: s.no, date: d, days: Math.floor((Date.now() - d) / 86400000), legacy: !!s.legacy && !od, lines: lines, total: s.legacy ? (s.oldTotal || s.total) : s.total, paidBefore: s.legacy ? (s.oldPaid || 0) : 0, pays: pl, left: left });
    });
    return out.sort(function (x, y) { return x.date - y.date; });
  }
  function openFor(key, exceptId) {
    var a = A(); if (!key || !a || !a.db) return Promise.resolve([]);
    var db = a.db, get = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { return []; }); };
    var doc = function (k) { return db.collection('clients').doc(k).get().then(function (d) { return d.exists ? d.data() : {}; }).catch(function () { return {}; }); };
    /* Fiches réunies à celle-ci (numéro changé, doublons réunis : « merged ») : leurs factures comptent aussi, comme dans le relais (alsoKeys) et la liste des clients (mainOf). */
    return doc(key).then(function (info) {
      var keys = [key].concat(Array.isArray(info.merged) ? info.merged : []).filter(function (k, i, l) { return k && typeof k === 'string' && l.indexOf(k) === i; }).slice(0, 12);
      var q = function (c) { return Promise.all(keys.map(function (k) { return get(db.collection(c).where('clientKey', '==', k)); })).then(function (r) { return [].concat.apply([], r); }); };
      return Promise.all([q('sales'), q('payments'), q('returns'), Promise.all(keys.slice(1).map(doc))]).then(function (r) {
        var od = {}; r[3].concat([info]).forEach(function (x) { if (x && x.oldDet) Object.keys(x.oldDet).forEach(function (n) { od[n] = x.oldDet[n]; }); }); /* détail des factures d'avant, sur l'une ou l'autre fiche */
        return buildOpen(r[0], r[1], r[2], Object.assign({}, info, { oldDet: od }), exceptId);
      });
    });
  }

  /* Toujours choisir la société : Saloum Automobile (sans TVA) ou Saloum Univers Services Groupe (TVA 18 %). */
  function pickCo(def, cb, title) {
    var a = A();
    a.sheet('<h2>' + (title || 'Au nom de quelle société ?') + '</h2><div class="grid2f"><button type="button" class="btn co-b' + (def === 'SA' ? '' : ' ghost') + '" data-co="SA"><b>Saloum Automobile</b><small>sans TVA</small></button><button type="button" class="btn co-b' + (def === 'SUNUS' ? '' : ' ghost') + '" data-co="SUNUS"><b>Saloum Univers Services Groupe</b><small>TVA 18 %</small></button></div>', function (el, close) {
      el.querySelectorAll('[data-co]').forEach(function (b) { b.onclick = function () { close(); cb(b.dataset.co); }; });
    });
  }
  function coTax(co, ht) { var C = window.SU_COS ? window.SU_COS()[co] : null, rate = C && C.tva ? +C.tva : 0, tva = Math.round(ht * rate / 100); return { CO: C, rate: rate, ht: ht, tva: tva, ttc: ht + tva }; }
  /* Devis au même format que la facture. pro = facture proforma (15/12/2026) : mêmes articles, prix et numéro que le devis, autre titre, sans les conditions ni les signatures du garage. */
  function quote(d, pro) {
    var a = A(), groups = {};
    (d.items || []).forEach(function (it) {
      var k = it.kind === 'mo' ? "Main d'œuvre" : it.kind === 'diag' ? 'Diagnostic' : (window.SU_IS_AGRO && window.SU_IS_AGRO(it.cat)) ? 'Produits' : 'Pièces';
      (groups[k] = groups[k] || []).push([it.name, a.qty(it.qty) + ' × ' + a.fmt(it.price), Math.round(it.qty * it.price), A().warSub(it)]);
    });
    var t = d.oldAt ? new Date(d.oldAt) : (a.toDate(d.at) || new Date());
    var X = coTax(d.company || 'SA', d.sub && d.sub.ht != null ? d.sub.ht : d.total), RQ = d.kind === 'rep' && d.repair ? d.repair : null;
    /* Devis ou proforma de produits agro enregistré sans TVA : sans TVA aussi sur le PDF, avec les numéros de Saloum Agro. */
    if (X.rate && d.sub && d.sub.rate === 0) { X.rate = 0; X.tva = 0; X.ttc = X.ht; if (X.CO) X.CO = agroCo(X.CO); }
    return invoice({ quote: true, pro: !!pro, company: X.CO || undefined, tva: X.rate ? { rate: X.rate, amount: X.tva, ht: X.ht } : null, validDays: d.validDays || 15, no: d.no, date: t, client: { name: (d.client && d.client.name) || 'Client', phone: (d.client && d.client.phone) || '' }, info: RQ ? [] : [d.vehicle ? 'Véhicule : ' + d.vehicle : ''], vehicle: RQ && d.veh ? d.veh : undefined,
      repair: RQ && !pro ? { complaint: RQ.complaint, work: RQ.work, delay: RQ.delay ? RQ.delay.split('-').reverse().join('/') : '', diagDue: RQ.diagDue } : undefined,
      sections: ['Pièces', 'Produits', "Main d'œuvre", 'Diagnostic'].filter(function (k) { return groups[k]; }).map(function (k) { return { title: k, rows: groups[k] }; }), disc: +d.discount || 0, total: X.ttc, paid: 0, left: X.ttc });
  }

  /* Bon de commande d'un client (v1030, js/pourclient.js) : la pièce commandée pour lui, son acompte, ce qu'il paiera à la remise. Ce n'est pas une facture.
     x = { dep: acompte reçu, modes, due: 'jj/mm/aa', arr: la pièce est arrivée } */
  function clientOrder(d, x) {
    var a = A(), rows = (d.items || []).map(function (it) { return [it.name, a.qty(it.qty) + ' × ' + a.fmt(it.price), Math.round(it.qty * it.price), a.warSub(it)]; }), X = coTax(d.company || 'SA', d.sub && d.sub.ht != null ? d.sub.ht : d.total), k = Math.round(+x.dep || 0), off = d.status === 'annule', fin = d.status === 'vendu';
    return invoice({ cmd: off ? 'Cette commande est annulée.' : fin ? 'Commande remise au client' + (d.saleNo ? ', facture ' + d.saleNo : '') + '.' : (x.arr ? 'La pièce est arrivée, nous la gardons pour vous.' : x.due ? 'Arrivée prévue le ' + x.due + '. Nous vous prévenons dès que la pièce est là.' : 'Nous vous prévenons dès que la pièce est là.') + (k ? ' Votre acompte est déduit à la remise.' : '') + ' Ce bon n\'est pas une facture.', title: 'COMMANDE CLIENT', badge: off ? ['ANNULÉE', [110, 112, 118]] : fin ? ['REMISE', GREEN] : x.arr ? ['ARRIVÉE', GREEN] : ['EN COURS', [110, 112, 118]], company: X.CO || undefined, tva: X.rate ? { rate: X.rate, amount: X.tva, ht: X.ht } : null, no: d.no, date: a.toDate(d.at) || new Date(),
      client: { name: (d.client && d.client.name) || 'Client', phone: (d.client && d.client.phone) || '' }, info: [d.vehicle ? 'Véhicule : ' + d.vehicle : ''], sections: [{ title: 'Pièces', rows: rows }], total: X.ttc, paid: k, mode: x.modes || '', left: off || fin ? 0 : Math.max(0, X.ttc - k) });
  }

  /* Rapport en PDF (Rapports, tableau de bord…) : titre, période, chiffres clés, puis un tableau sur plusieurs pages si besoin.
     o = { name, period, kpis: [[nom, valeur]], head: [colonnes], rows: [[cellules]] } ; la 1re colonne est le texte, les autres sont alignées à droite. */
  function report(o) {
    return base({ title: o.title || 'RAPPORT', no: o.no || '', company: o.company }).then(function (g) {
      var doc = g.doc, L = g.L, R = g.R, W = g.W, n = (o.head || []).length, cw = n > 1 ? Math.min(30, (W - 70) / (n - 1)) : 0, x1 = R - cw * (n - 1);
      g.font('bold', 14, INK); g.txt(o.name || 'Rapport', L, g.y); g.y += 6;
      if (o.period) { g.font('normal', 9.5, MID); g.txt(o.period, L, g.y); g.y += 7; } else g.y += 2;
      var k = o.kpis || []; if (k.length) { var bw = (W - (k.length - 1) * 4) / k.length;
        k.forEach(function (x, i) { var bx = L + i * (bw + 4); g.col('setFillColor', SOFT); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(bx, g.y, bw, 16, 2, 2, 'FD'); g.font('normal', 8, MID); g.txt(String(x[0]).toUpperCase(), bx + 4, g.y + 5.5); g.font('bold', 12, INK); g.txt(x[1], bx + 4, g.y + 12.5); });
        g.y += 23; }
      var head = function () { g.col('setFillColor', INK); doc.roundedRect(L, g.y - 5, W, 8, 1.5, 1.5, 'F'); g.font('bold', 8.5, WHITE); (o.head || []).forEach(function (h, i) { if (!i) g.txt(h, L + 3, g.y); else g.txt(h, x1 + cw * i - 2, g.y, { align: 'right' }); }); g.y += 7; };
      if (n) head();
      (o.rows || []).forEach(function (r, j) {
        g.font('normal', 9, INK); var lines = doc.splitTextToSize(g.T(r[0]), x1 - L - 6).slice(0, 3), h = lines.length * 4.2 + 2.4;
        g.room(h, head, 268); if (j % 2 === 0) { g.col('setFillColor', SOFT); doc.rect(L, g.y - 4.2, W, h, 'F'); }
        g.txt(lines, L + 3, g.y); r.slice(1).forEach(function (c, i) { g.font(i === r.length - 2 ? 'bold' : 'normal', 9, INK); g.txt(String(c == null ? '' : c), x1 + cw * (i + 1) - 2, g.y, { align: 'right' }); });
        g.y += h;
      });
      if (!(o.rows || []).length) { g.font('italic', 9.5, MID); g.txt('Aucune ligne pour cette période.', L + 3, g.y + 2); g.y += 8; }
      g.y += 4; return g.finish(o.name || 'Rapport');
    });
  }
  /* Fiche de réception (ou de sortie) du véhicule : même modèle que les factures, avec le schéma des dégâts, l'accord du client et sa signature.
     o : company, title, no, date, client {name, phone}, dropBy, vehicle {plate, brand, model, vin, km, fuel}, car (image du schéma), dmg [[n°, zone, dégâts]],
         sections [[titre, [[libellé, valeur], …]]], clauses [texte], signTitle, sign {img, name, at} ou null, signNote, given + givenLabel (sans signature : « VÉHICULE REÇU » ou « VÉHICULE REMIS », la signature est facultative), rec (réceptionnaire), notice. */
  function reception(o) {
    var ORANGE = [196, 90, 15];
    return base({ company: o.company, title: o.title || 'FICHE DE RÉCEPTION', no: o.no, dateLabel: o.date ? LONG(o.date) : null, badge: o.sign ? ['SIGNÉE', GREEN] : o.given ? [o.givenLabel || 'VÉHICULE REMIS', GREEN] : ['À SIGNER', ORANGE] }).then(function (g) {
      var doc = g.doc, L = g.L, R = g.R, W = g.W, a = g.a, half = (W - 6) / 2, V = o.vehicle || {};
      var cl = [[o.client.name || 'Client', true], [o.client.phone ? 'Tél. ' + o.client.phone : ''], [o.dropBy ? 'Déposé par ' + o.dropBy : '']];
      var vl = [[[V.brand, V.model].filter(Boolean).join(' ')], [V.vin ? 'VIN : ' + V.vin : ''], [[V.fuel, V.km ? a.fmt(V.km) + ' km' : ''].filter(Boolean).join(' · ')]];
      var hh = 34; g.card(L, half, 'Client', cl, null, hh); g.card(L + half + 6, half, 'Véhicule', vl, V.plate || '—', hh); g.y += hh + 8;
      var head = function (t) { g.room(16); g.font('bold', 10, g.ACC); g.txt(t.toUpperCase(), L, g.y); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.line(L, g.y + 1.8, R, g.y + 1.8); g.y += 7; };
      var row = function (l, v) { var t = doc.splitTextToSize(g.T(v || '—'), W - 60); g.room(t.length * 4.3 + 1.5); g.font('normal', 9, MID); g.txt(l, L, g.y); g.font('bold', 9, INK); g.txt(t, L + 60, g.y); g.y += t.length * 4.3 + 1.3; };
      // Carrosserie : le schéma à gauche, les dégâts numérotés à droite.
      head('Carrosserie');
      var ih = 64, iw = o.car ? ih * o.car.w / o.car.h : 0; g.room(ih + 4);
      if (o.car) doc.addImage(o.car.d, 'PNG', L, g.y - 2, iw, ih);
      var yy = g.y + 2, x2 = L + iw + 8;
      if (!o.dmg.length) { g.font('normal', 9.5, MID); g.txt('Aucun dégât noté.', x2, yy); }
      o.dmg.forEach(function (d) { g.col('setFillColor', ORANGE); doc.circle(x2 + 2.4, yy - 1.3, 2.4, 'F'); g.font('bold', 7.5, WHITE); g.txt(String(d[0]), x2 + 2.4, yy - 0.3, { align: 'center' }); var t = doc.splitTextToSize(g.T(d[1] + ' : ' + d[2]), R - x2 - 7); g.font('bold', 9, INK); g.txt(t, x2 + 7, yy); yy += t.length * 4.3 + 2; });
      g.y = Math.max(g.y + ih + 3, yy + 2);
      (o.sections || []).forEach(function (s) { if (!s[1].length) return; head(s[0]); s[1].forEach(function (x) { row(x[0], x[1]); }); g.y += 3; });
      // L'accord du client et les deux signatures.
      head(o.signTitle || 'Accord du client');
      (o.clauses || []).forEach(function (c) { var t = doc.splitTextToSize(g.T('• ' + c), W); g.room(t.length * 4.3 + 1); g.font('normal', 9, INK); g.txt(t, L, g.y); g.y += t.length * 4.3 + 1; });
      g.y += 3; g.room(36);
      g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(L, g.y, half, 32, 2, 2, 'S'); doc.roundedRect(L + half + 6, g.y, half, 32, 2, 2, 'S');
      g.font('bold', 7.5, MID); g.txt('SIGNATURE DU CLIENT', L + 4, g.y + 5); g.txt('POUR L\'ATELIER', L + half + 10, g.y + 5);
      if (o.sign && o.sign.img) { try { doc.addImage(o.sign.img, 'PNG', L + 4, g.y + 7, 54, 18); } catch (e) {} g.font('normal', 7.8, MID); g.txt([o.sign.name, o.sign.at].filter(Boolean).join(' · '), L + 4, g.y + 29.5); }
      else { g.font('normal', 9, o.given ? MID : ORANGE); g.txt(doc.splitTextToSize(g.T(o.signNote || 'À signer'), half - 8), L + 4, g.y + 14); } /* sortie sans signature : on écrit à qui le véhicule a été remis */
      g.font('bold', 9.5, INK); g.txt(o.rec || '', L + half + 10, g.y + 15); g.font('normal', 8, MID); g.txt('Réceptionnaire', L + half + 10, g.y + 20);
      g.y += 38;
      if (o.notice) { var nt = doc.splitTextToSize(g.T(o.notice), W); g.room(nt.length * 3.7 + 2); g.font('normal', 7.5, MID); g.txt(nt, L, g.y); g.y += nt.length * 3.7 + 2; }
      return g.finish(o.no || 'Fiche');
    });
  }
  /* Le diagnostic en photos (demande du propriétaire, 29/12/2026, v1034) : problème constaté, résultat du diagnostic, après réparation.
     o : company, no, date, client {name, phone}, vehicle {plate, brand, model, vin, km, fuel}, sections [[titre, texte, [photos { d, w, h, note, at }]]] ; une partie sans texte ni photo n'est pas écrite. */
  function diagnosis(o) {
    return base({ company: o.company, title: 'DIAGNOSTIC', no: o.no, dateLabel: o.date ? LONG(o.date) : null }).then(function (g) {
      var doc = g.doc, L = g.L, R = g.R, W = g.W, a = g.a, half = (W - 6) / 2, V = o.vehicle || {}, ch = 62;
      g.card(L, half, 'Client', [[o.client.name || 'Client', true], [o.client.phone ? 'Tél. ' + o.client.phone : '']], null, 34);
      g.card(L + half + 6, half, 'Véhicule', [[[V.brand, V.model].filter(Boolean).join(' ')], [V.vin ? 'VIN : ' + V.vin : ''], [[V.fuel, V.km ? a.fmt(V.km) + ' km' : ''].filter(Boolean).join(' · ')]], V.plate || '—', 34); g.y += 42;
      (o.sections || []).forEach(function (s) {
        var pics = s[2] || []; if (!s[1] && !pics.length) return;
        var t = s[1] ? doc.setFont('helvetica', 'normal') && doc.setFontSize(10) && doc.splitTextToSize(g.T(s[1]), W) : [];
        g.room(9 + Math.min(t.length, 3) * 4.8 + (pics.length && t.length < 4 ? ch + 9 : 0)); /* un titre ne reste jamais seul en bas d'une page */
        g.font('bold', 11, g.ACC); g.txt(s[0].toUpperCase(), L, g.y); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.line(L, g.y + 1.8, R, g.y + 1.8); g.y += 7.5;
        t.forEach(function (x) { g.room(4.8); g.font('normal', 10, INK); g.txt(x, L, g.y); g.y += 4.8; }); if (t.length) g.y += 2;
        for (var k = 0; k < pics.length; k += 2) {
          g.room(ch + 9); var y0 = g.y - 3;
          pics.slice(k, k + 2).forEach(function (p, c) {
            var x = L + c * (half + 6), z = Math.min(half / p.w, ch / p.h), iw = p.w * z, ih = p.h * z;
            g.col('setFillColor', SOFT); doc.rect(x, y0, half, ch, 'F');
            try { doc.addImage(p.d, 'JPEG', x + (half - iw) / 2, y0 + (ch - ih) / 2, iw, ih); } catch (e) {}
            var dt = SHORT(new Date(p.at || Date.now())); g.font('normal', 8, MID); var dw = doc.getTextWidth(g.T(dt)); g.txt(dt, x + half, y0 + ch + 4.3, { align: 'right' });
            if (p.note) { g.font('bold', 8.8, INK); g.txt(doc.splitTextToSize(g.T(p.note), half - dw - 4)[0], x, y0 + ch + 4.3); }
          });
          g.y = y0 + ch + 11;
        }
        g.y += 3;
      });
      return g.finish(o.no || 'Diagnostic');
    });
  }
  window.SU_DOCS = { pdfLib: loadPdf, diagnosis: diagnosis, reception: reception, report: report, statements: statements, pickCo: pickCo, coTax: coTax, quote: quote, proforma: function (d) { return quote(d, true); }, clientOrder: clientOrder, openFor: openFor, buildOpen: buildOpen, invoice: invoice, statement: statement, share: share, busy: busy, saleInvoice: saleInvoice, saleTicket: saleTicket, lotOf: lotOf, lotRows: lotRows, lotPay: lotPay, orderInvoice: orderInvoice, saveBlob: saveBlob, PAYL: PAYL };
})();
