/* Documents PDF au format de la facture Saloum Automobile : facture (caisse, boutique) et relevé des créances d'un client.
   Fabriqués sur l'appareil avec jsPDF, rien n'est envoyé ailleurs. */
(function () {
  var A = function () { return window.SU; };
  var SITE = 'saloumuniversservices-groupe.com', SHOP = 'https://' + SITE + '/boutique-auto.html';
  var RED = [200, 16, 30], INK = [22, 22, 24], MID = [95, 98, 104], SOFT = [246, 246, 247], LINE = [226, 227, 230], GREEN = [22, 128, 61], WHITE = [255, 255, 255];

  var pdfLib = null, qrLib = null;
  function loadPdf() {
    if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
    if (pdfLib) return pdfLib;
    pdfLib = new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/jspdf.umd.min.js'; sc.onload = function () { ok(window.jspdf.jsPDF); }; sc.onerror = function () { pdfLib = null; ko(); }; document.head.appendChild(sc); });
    return pdfLib;
  }
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (qrLib) return qrLib;
    qrLib = new Promise(function (ok) { var sc = document.createElement('script'); sc.src = 'js/vendor/qrcode.js'; sc.onload = function () { ok(window.qrcode); }; sc.onerror = function () { qrLib = null; ok(null); }; document.head.appendChild(sc); });
    return qrLib;
  }
  function imgData(src) {
    return new Promise(function (ok) { var i = new Image(); i.onload = function () { var c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); try { ok({ d: c.toDataURL('image/png'), w: i.naturalWidth, h: i.naturalHeight }); } catch (e) { ok(null); } }; i.onerror = function () { ok(null); }; i.src = src; });
  }
  function saveBlob(blob, name) { var u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); }
  function waKey(p) { var d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d.length >= 11 ? d : ''; }
  var LONG = function (d) { return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Africa/Dakar' }).format(d); };
  var SHORT = function (d) { return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Dakar' }).format(d); };

  /* Base commune : en-tête, publicité, pied de page noir. */
  function base(opt) {
    return Promise.all([loadPdf(), imgData('img/saloum-automobile.png'), loadQr()]).then(function (res) {
      var J = res[0], logo = res[1], QR = res[2], doc = new J({ unit: 'mm', format: 'a4' }), a = A(), C = window.SU_COMPANY || {};
      var g = { doc: doc, L: 14, R: 196, W: 182, y: 0, a: a, C: C };
      g.T = function (v) { return String(v == null ? '' : v).replace(/[  ]/g, ' ').replace(/[‘’]/g, "'"); };
      g.F = function (n) { return g.T(a.fmt(Math.round(n || 0))) + ' F'; };
      g.col = function (fn, c) { doc[fn](c[0], c[1], c[2]); };
      g.txt = function (t, x, yy, o) { doc.text(Array.isArray(t) ? t.map(g.T) : g.T(t), x, yy, o || {}); };
      g.font = function (st, sz, c) { doc.setFont('helvetica', st); doc.setFontSize(sz); g.col('setTextColor', c || INK); };
      g.band = function () { g.col('setFillColor', RED); doc.rect(0, 0, 210, 4, 'F'); g.col('setFillColor', INK); doc.rect(0, 4, 210, 1.2, 'F'); };
      g.room = function (h, again) { if (g.y + h > 250) { doc.addPage(); g.band(); g.y = 18; if (again) again(); } };
      g.badge = function (t, xr, yy, c) { g.font('bold', 8, WHITE); var w = doc.getTextWidth(g.T(t)) + 8; g.col('setFillColor', c); doc.roundedRect(xr - w, yy, w, 6.2, 3.1, 3.1, 'F'); g.txt(t, xr - w / 2, yy + 4.3, { align: 'center' }); return w; };
      // En-tête
      g.band(); var y = 14, L = g.L, R = g.R;
      if (logo) { var lw = 58, lh = lw * logo.h / logo.w; if (lh > 24) { lh = 24; lw = lh * logo.w / logo.h; } doc.addImage(logo.d, 'PNG', L, y - 2, lw, lh); }
      else { g.font('bold', 18, INK); g.txt('SALOUM', L, y + 8); g.font('bold', 18, RED); g.txt('AUTOMOBILE', L + 34, y + 8); }
      g.font('bold', 9, RED); g.txt(SITE, L, y + 26); doc.link(L, y + 22.5, doc.getTextWidth(SITE), 5, { url: 'https://' + SITE });
      g.font('bold', opt.title.length > 10 ? 20 : 26, RED); g.txt(opt.title, R, y + 8, { align: 'right' });
      if (opt.no) { g.font('normal', 9.5, MID); g.txt('N°', R - 30, y + 15, { align: 'right' }); g.font('bold', 10.5, INK); g.txt(opt.no, R, y + 15, { align: 'right' }); }
      g.font('normal', 9, MID); g.txt(opt.dateLabel || LONG(new Date()), R, y + 20.5, { align: 'right' });
      if (opt.badge) g.badge(opt.badge[0], R, y + 24, opt.badge[1]);
      g.y = 50;
      g.card = function (x, w, title, lines, plate) {
        var yy0 = g.y; g.col('setFillColor', SOFT); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(x, yy0, w, 30, 2.5, 2.5, 'FD');
        g.col('setFillColor', RED); doc.rect(x, yy0 + 4, 1.2, 9, 'F');
        g.font('bold', 7.5, MID); g.txt(title.toUpperCase(), x + 5, yy0 + 7);
        var yy = yy0 + 13.5;
        if (plate) { g.font('bold', 11, INK); var pw = doc.getTextWidth(g.T(plate)) + 6; g.col('setFillColor', WHITE); g.col('setDrawColor', INK); doc.setLineWidth(0.5); doc.roundedRect(x + 5, yy - 4.6, pw, 6.6, 1, 1, 'FD'); g.txt(plate, x + 8, yy); yy += 6.5; }
        lines.filter(function (l) { return l[0]; }).forEach(function (l) { g.font(l[1] ? 'bold' : 'normal', l[1] ? 11.5 : 9, l[1] ? INK : MID); g.txt(doc.splitTextToSize(g.T(l[0]), w - 10)[0], x + 5, yy); yy += l[1] ? 5.6 : 4.6; });
      };
      g.finish = function (ref) {
        // Publicité : la boutique en ligne, avec un code QR
        var py = 252; if (g.y > 251.5) { doc.addPage(); g.band(); }
        g.col('setFillColor', [255, 245, 245]); g.col('setDrawColor', [245, 205, 208]); doc.setLineWidth(0.3); doc.roundedRect(L, py, g.W, 20.5, 2.5, 2.5, 'FD');
        g.col('setFillColor', RED); doc.rect(L, py + 4, 1.4, 14, 'F');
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
        g.font('bold', 13, RED); g.txt(SITE, tx, py + 13.5); doc.link(tx, py + 9.5, doc.getTextWidth(SITE), 5.5, { url: SHOP });
        g.font('normal', 8.3, MID); g.txt('Boutique Saloum Automobile · Boutique Agro : fruits, légumes et poissons · livraison à Dakar et en région', tx, py + 18.5);
        var n = doc.getNumberOfPages(), C = g.C;
        for (var i = 1; i <= n; i++) {
          doc.setPage(i);
          g.col('setFillColor', INK); doc.rect(0, 276, 210, 21, 'F'); g.col('setFillColor', RED); doc.rect(0, 274.8, 210, 1.2, 'F');
          g.font('bold', 9, WHITE); g.txt('Saloum Automobile · ' + (C.name || ''), L, 283);
          g.font('normal', 7.8, [205, 205, 210]);
          g.txt([C.address].concat((C.contacts || []).map(function (c) { return c[0] + ' ' + c[1]; })).concat([SITE]).filter(Boolean).join('   ·   '), L, 288);
          g.txt([C.rccm ? 'RCCM ' + C.rccm : '', C.ninea ? 'NINEA ' + C.ninea : ''].filter(Boolean).join('   ·   '), L, 292.5);
          g.txt(ref + '  ·  page ' + i + '/' + n, R, 292.5, { align: 'right' });
        }
        return doc.output('blob');
      };
      g.payText = function () {
        var P = (window.SU_SHOP && window.SU_SHOP.pay) || {}, w = (P.wave && P.wave.number) || (window.SU_SHOP && window.SU_SHOP.wave) || '77 948 36 90', o = P.om && P.om.number;
        return 'Paiement en espèces, ou à distance par Wave' + (o && o !== w ? ' au ' + w + ' ou Orange Money au ' + o : ' ou Orange Money au ' + w) + ', avec votre nom en motif. Pour toute question : ' + (C.contacts || []).map(function (c) { return c[0] + ' ' + c[1]; }).join(' ou ') + '.';
      };
      return g;
    });
  }

  /* Facture : o = { no, title?, client:{name, phone}, info:[lignes], vehicle:{plate, model, km}?, sections:[{title, rows:[[désignation, qté×prix, montant, sous-ligne]]}], fee?, total, paid, mode, left } */
  function invoice(o) {
    return base({ title: 'FACTURE', no: o.no, dateLabel: o.date ? LONG(o.date) : null, badge: o.left > 0 ? [o.paid > 0 ? 'ACOMPTE REÇU' : 'À PAYER', RED] : ['PAYÉE', GREEN] }).then(function (g) {
      var doc = g.doc, L = g.L, R = g.R, W = g.W, a = g.a, half = (W - 6) / 2;
      if (o.vehicle && (o.vehicle.plate || o.vehicle.model)) {
        g.card(L, half, 'Facturé à', [[o.client.name || 'Client', true], [o.client.phone ? 'Tél. ' + o.client.phone : '']].concat((o.info || []).map(function (x) { return [x]; })));
        g.card(L + half + 6, half, 'Véhicule', [[o.vehicle.model || ''], [o.vehicle.km ? a.fmt(o.vehicle.km) + ' km' : '']], o.vehicle.plate || '—');
      } else g.card(L, W, 'Facturé à', [[o.client.name || 'Client au comptoir', true], [o.client.phone ? 'Tél. ' + o.client.phone : '']].concat((o.info || []).map(function (x) { return [x]; })));
      g.y += 40;
      var cQ = 140, cM = R - 3;
      var head = function () { g.col('setFillColor', INK); doc.roundedRect(L, g.y - 5.5, W, 9, 1.5, 1.5, 'F'); g.font('bold', 8.5, WHITE); g.txt('DÉSIGNATION', L + 4, g.y); g.txt('QTÉ × PRIX', cQ, g.y, { align: 'right' }); g.txt('MONTANT', cM, g.y, { align: 'right' }); g.y += 9; };
      head();
      var subs = [];
      o.sections.forEach(function (sec) {
        if (!sec.rows.length) return; g.room(18, head);
        var t = sec.title.toUpperCase(); g.font('bold', 9.5, RED); g.txt(t, L + 4, g.y); g.col('setDrawColor', RED); doc.setLineWidth(0.4); doc.line(L + 4, g.y + 1.4, L + 4 + doc.getTextWidth(g.T(t)), g.y + 1.4); g.y += 6.5;
        var sub = 0;
        sec.rows.forEach(function (x, k) {
          g.font('normal', 9.5, INK); var lines = doc.splitTextToSize(g.T(x[0]), cQ - L - 40), h = lines.length * 4.4 + 3.2 + (x[3] ? 3.6 : 0); g.room(h, head);
          if (k % 2 === 0) { g.col('setFillColor', SOFT); doc.rect(L, g.y - 4.4, W, h, 'F'); }
          g.txt(lines, L + 4, g.y); if (x[3]) { g.font('normal', 8, MID); g.txt(x[3], L + 4, g.y + lines.length * 4.4 - 0.2); }
          g.font('normal', 9, MID); g.txt(x[1] || '', cQ, g.y, { align: 'right' }); g.font('bold', 9.5, INK); g.txt(g.F(x[2]), cM, g.y, { align: 'right' });
          sub += x[2] || 0; g.y += h;
        });
        subs.push([sec.title, sub]);
        g.font('normal', 9, MID); g.txt('Sous-total ' + sec.title.toLowerCase(), cQ, g.y + 1, { align: 'right' }); g.font('bold', 10, INK); g.txt(g.F(sub), cM, g.y + 1, { align: 'right' });
        g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.line(L, g.y + 4, R, g.y + 4); g.y += 11;
      });
      if (o.fee) subs.push(['Livraison', o.fee]);
      // Totaux
      var rows = subs.length > 1 ? subs : [], boxH = 12 + rows.length * 5.5 + 4;
      g.room(boxH + 17); g.y += 1;
      var bx = 112, bw = R - bx, y = g.y;
      g.col('setFillColor', SOFT); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(bx, y, bw, boxH, 2.5, 2.5, 'FD');
      var ln = function (k, v, yy, b) { g.font(b ? 'bold' : 'normal', b ? 11 : 9.5, b ? INK : MID); g.txt(k, bx + 5, yy); g.font('bold', b ? 12 : 10, INK); g.txt(g.F(v), R - 5, yy, { align: 'right' }); };
      rows.forEach(function (r, i) { ln(r[0], r[1], y + 7 + i * 5.5); });
      if (rows.length) { g.col('setDrawColor', INK); doc.setLineWidth(0.4); doc.line(bx + 5, y + 7 + rows.length * 5.5 - 2.5, R - 5, y + 7 + rows.length * 5.5 - 2.5); }
      ln('Total', o.total, y + boxH - 5, true);
      var yb = y + boxH + 5;
      g.font('normal', 9.5, MID); g.txt('Payé' + (o.mode ? ' (' + o.mode + ')' : ''), bx + 5, yb); g.font('bold', 10, INK); g.txt(g.F(o.paid), R - 5, yb, { align: 'right' });
      g.col('setFillColor', o.left > 0 ? RED : GREEN); doc.roundedRect(bx, yb + 4, bw, 11, 2.5, 2.5, 'F');
      g.font('bold', 11, WHITE); g.txt(o.left > 0 ? 'Reste à payer' : 'Facture soldée', bx + 5, yb + 11.3); g.font('bold', 13, WHITE); g.txt(g.F(o.left), R - 5, yb + 11.5, { align: 'right' });
      g.font('bold', 12, INK); g.txt('Merci de votre confiance !', L, y + 7);
      g.font('normal', 8.8, MID); g.txt(doc.splitTextToSize(g.T(g.payText()), bx - L - 10), L, y + 13);
      g.y = yb + 15.5;
      return g.finish(o.no);
    });
  }

  /* Relevé des créances : o = { client:{name, phone, vehicle}, items:[{no, date:Date, days, legacy, lines:[[désignation, qté×prix, montant]], total, paidBefore, pays:[[Date, mode, montant]], left}] } */
  function statement(o) {
    var open = o.items.filter(function (x) { return x.left > 0; });
    var totalLeft = open.reduce(function (t, x) { return t + x.left; }, 0);
    var ref = 'Relevé ' + new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()).replace(/-/g, '');
    return base({ title: 'RELEVÉ DE CRÉANCES', no: null, dateLabel: 'au ' + LONG(new Date()), badge: open.length ? [open.length + ' facture' + (open.length > 1 ? 's' : '') + ' à payer', RED] : ['À JOUR', GREEN] }).then(function (g) {
      var doc = g.doc, L = g.L, R = g.R, W = g.W, a = g.a;
      g.card(L, W, 'Client', [[o.client.name || 'Client', true], [o.client.phone ? 'Tél. ' + o.client.phone : ''], [o.client.vehicle || '']]);
      g.y += 36;
      if (!open.length) {
        g.font('bold', 13, GREEN); g.txt('Aucun reste à payer. Merci de votre confiance !', L, g.y); g.y += 10;
        return g.finish(ref);
      }
      var cQ = 140, cM = R - 3;
      open.forEach(function (x) {
        var nLines = x.lines.length || 1, need = 18 + nLines * 6 + (x.pays.length + (x.paidBefore ? 1 : 0)) * 5 + 14;
        g.room(Math.min(need, 80));
        // Bandeau de la facture : date, numéro, ancienneté
        g.col('setFillColor', INK); doc.roundedRect(L, g.y - 5.5, W, 9, 1.5, 1.5, 'F');
        g.font('bold', 9, WHITE); g.txt('Facture ' + x.no + '  ·  ' + SHORT(x.date), L + 4, g.y);
        var dl = x.days <= 0 ? "aujourd'hui" : x.days === 1 ? '1 jour' : x.days + ' jours';
        g.font('bold', 8, WHITE); var bw = doc.getTextWidth(g.T(dl)) + 7; g.col('setFillColor', x.days > 30 ? RED : [110, 112, 118]); doc.roundedRect(R - bw - 2, g.y - 4, bw, 6, 3, 3, 'F'); g.txt(dl, R - 2 - bw / 2, g.y, { align: 'center' });
        g.y += 8;
        // Détails
        if (x.legacy) { g.font('italic', 9, MID); g.txt('Facture de l\'ancien logiciel : aucun article enregistré', L + 4, g.y); g.y += 6; }
        else x.lines.forEach(function (l, k) {
          g.font('normal', 9.3, INK); var lines = doc.splitTextToSize(g.T(l[0]), cQ - L - 40), h = lines.length * 4.3 + 2;
          g.room(h); if (k % 2 === 0) { g.col('setFillColor', SOFT); doc.rect(L, g.y - 4.2, W, h, 'F'); }
          g.txt(lines, L + 4, g.y); g.font('normal', 8.8, MID); g.txt(l[1] || '', cQ, g.y, { align: 'right' }); g.font('normal', 9.3, INK); g.txt((l[2] < 0 ? '- ' : '') + g.F(Math.abs(l[2])), cM, g.y, { align: 'right' });
          g.y += h;
        });
        g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.line(L, g.y - 1.5, R, g.y - 1.5); g.y += 3;
        g.font('normal', 9.3, MID); g.txt('Total de la facture', L + 4, g.y); g.font('bold', 9.8, INK); g.txt(g.F(x.total), cM, g.y, { align: 'right' }); g.y += 5;
        g.font('normal', 9, GREEN);
        if (x.paidBefore) { g.txt('Déjà payé', L + 4, g.y); g.txt('- ' + g.F(x.paidBefore), cM, g.y, { align: 'right' }); g.y += 5; }
        x.pays.forEach(function (p) { g.txt('Payé le ' + SHORT(p[0]) + (p[1] ? ' · ' + p[1] : ''), L + 4, g.y); g.txt('- ' + g.F(p[2]), cM, g.y, { align: 'right' }); g.y += 5; });
        g.col('setFillColor', [253, 236, 236]); doc.rect(L, g.y - 4, W, 7, 'F');
        g.font('bold', 9.8, RED); g.txt('Reste sur cette facture', L + 4, g.y + 0.6); g.txt(g.F(x.left), cM, g.y + 0.6, { align: 'right' });
        g.y += 11;
      });
      // Récapitulatif
      var totalInv = open.reduce(function (t, x) { return t + x.total; }, 0), paidSum = totalInv - totalLeft;
      var ag = [[0, 30, 'Moins de 30 jours'], [31, 90, '1 à 3 mois'], [91, 99999, 'Plus de 3 mois']].map(function (b) { return [b[2], open.filter(function (x) { return x.days >= b[0] && x.days <= b[1]; }).reduce(function (t, x) { return t + x.left; }, 0)]; }).filter(function (b) { return b[1] > 0; });
      g.room(31);
      var y = g.y, bx = 112, bw = R - bx;
      g.col('setFillColor', SOFT); g.col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(bx, y, bw, 14, 2.5, 2.5, 'FD');
      g.font('normal', 9.3, MID); g.txt('Total des factures', bx + 5, y + 6); g.font('bold', 9.8, INK); g.txt(g.F(totalInv), R - 5, y + 6, { align: 'right' });
      g.font('normal', 9.3, GREEN); g.txt('Déjà payé', bx + 5, y + 11); g.txt('- ' + g.F(paidSum), R - 5, y + 11, { align: 'right' });
      g.col('setFillColor', RED); doc.roundedRect(bx, y + 17, bw, 12, 2.5, 2.5, 'F');
      g.font('bold', 10.5, WHITE); g.txt('Total à payer aujourd\'hui', bx + 5, y + 24.6); g.font('bold', 13, WHITE); g.txt(g.F(totalLeft), R - 5, y + 24.8, { align: 'right' });
      g.font('bold', 12, INK); g.txt('Merci de votre confiance !', L, y + 6);
      g.font('normal', 8.8, MID); var pt = doc.splitTextToSize(g.T('Ce relevé reprend vos factures pas encore réglées à ce jour. ' + g.payText()), bx - L - 10); g.txt(pt, L, y + 12);
      var ya = y + 12 + pt.length * 3.8 + 3;
      if (ag.length > 1) ag.forEach(function (b) { g.font('normal', 8.4, MID); g.txt(b[0], L, ya); g.font('bold', 8.6, INK); g.txt(g.F(b[1]), bx - 12, ya, { align: 'right' }); ya += 4.4; });
      g.y = Math.max(y + 31, ya);
      return g.finish(ref);
    });
  }

  /* Partager un PDF : sur téléphone, la feuille de partage (WhatsApp) ; sur ordinateur, téléchargement puis WhatsApp. */
  function share(blob, fname, msg, phone) {
    var a = A(), file = new File([blob], fname, { type: 'application/pdf' }), wa = waKey(phone);
    if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: fname.replace(/\.pdf$/, ''), text: msg }).catch(function () {});
    saveBlob(blob, fname); a.toast('PDF téléchargé : joignez-le dans la discussion WhatsApp');
    if (wa) window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
    return Promise.resolve();
  }
  function busy(b, fn) { var lab = b.textContent; b.disabled = true; b.textContent = 'Préparation du PDF…'; return fn().then(function (x) { b.disabled = false; b.textContent = lab; return x; }, function () { b.disabled = false; b.textContent = lab; A().toast('PDF impossible pour le moment, réessayez'); }); }

  /* Facture d'une vente de la caisse (ou d'une vente à crédit), avec les paiements reçus depuis. */
  var PAYL = { especes: 'espèces', wave: 'Wave', om: 'Orange Money', credit: 'crédit', virement: 'virement' };
  function saleInvoice(s) {
    var a = A();
    var paidP = s.pay === 'credit' && s.id ? a.db.collection('payments').where('saleId', '==', s.id).get().then(function (q) { var t = 0; q.forEach(function (d) { t += d.data().amount || 0; }); return t; }).catch(function () { return 0; }) : Promise.resolve(s.total);
    return paidP.then(function (paid) {
      var groups = {};
      (s.items || []).forEach(function (it) {
        var k = it.kind === 'mo' ? "Main d'œuvre" : it.kind === 'diag' ? 'Diagnostic' : (window.SU_IS_AGRO && window.SU_IS_AGRO(it.cat)) ? 'Produits' : 'Pièces';
        (groups[k] = groups[k] || []).push([it.name, a.fmt(it.qty) + ' × ' + a.fmt(it.price), Math.round(it.qty * it.price), it.ref ? 'Réf. ' + it.ref : '']);
      });
      var order = ['Pièces', 'Produits', "Main d'œuvre", 'Diagnostic'];
      var d = s.oldAt ? new Date(s.oldAt) : (a.toDate(s.at) || new Date());
      return invoice({ no: s.no, date: d, client: { name: (s.client && s.client.name) || '', phone: (s.client && s.client.phone) || '' }, info: [s.client && s.client.vehicle ? s.client.vehicle : ''],
        sections: order.filter(function (k) { return groups[k]; }).map(function (k) { return { title: k, rows: groups[k] }; }), fee: 0,
        total: s.total, paid: Math.min(paid, s.total), mode: s.pay === 'credit' ? '' : PAYL[s.pay] || '', left: Math.max(0, s.total - paid) });
    });
  }
  /* Facture d'une commande de la boutique en ligne. */
  function orderInvoice(o) {
    var a = A(), groups = {};
    (o.items || []).forEach(function (it) { var k = (window.SU_IS_AGRO && window.SU_IS_AGRO(o.cat)) ? 'Produits' : 'Pièces'; (groups[k] = groups[k] || []).push([it.name, a.fmt(it.qty) + ' × ' + a.fmt(it.price), Math.round(it.qty * it.price), it.ref ? 'Réf. ' + it.ref : '']); });
    var paid = o.paidWith ? (o.paidAmount || o.total) : 0;
    return invoice({ no: o.no, date: new Date(o.createdAt || Date.now()), client: { name: o.name, phone: o.phone }, info: [o.zone ? 'Livraison : ' + o.zone + (o.address ? ', ' + o.address : '') : ''],
      sections: Object.keys(groups).map(function (k) { return { title: k, rows: groups[k] }; }), fee: o.fee || 0,
      total: o.total, paid: Math.min(paid, o.total), mode: o.paidWith ? PAYL[o.paidWith] || o.paidWith : '', left: Math.max(0, o.total - paid) });
  }

  window.SU_DOCS = { invoice: invoice, statement: statement, share: share, busy: busy, saleInvoice: saleInvoice, orderInvoice: orderInvoice, saveBlob: saveBlob, PAYL: PAYL };
})();
