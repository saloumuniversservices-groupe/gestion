/* Gestion SU — module imprimer et partager un document (Cheikh, 31/12/2026, photo du reçu d'eau ouvert sur son téléphone :
   « toutes ces touches doivent marcher, pour que je puisse imprimer directement pour les clients qui n'ont pas de numéro », v1052).
   Avant, sur téléphone : « Imprimer » ouvrait le PDF à côté (menu ⋮ puis Imprimer) et rien ne venait dans le logiciel installé ; un fichier sans « .pdf » dans son nom
   (le reçu d'eau) ne s'ouvrait pas une fois téléchargé, et le téléphone refusait de le partager sans le dire.
   1) print(pdf) : sur Android, la fenêtre « Imprimer » du téléphone s'ouvre tout de suite, avec seulement le document (styles « #suPrint » à la fin de css/app.css) :
      un ticket garde sa largeur (72 mm), une facture prend toute la page. Le document reste prêt derrière (Android le redemande quand on change d'imprimante), il part au toucher suivant.
      Rend true si la fenêtre s'est ouverte ; ailleurs ou en cas de panne, l'ancienne façon (old).
   2) share(fichier) : vers une application du téléphone (celle de l'imprimante, WhatsApp…) ; pas possible : le fichier est enregistré, et c'est dit.
   3) photo(pdf) : la 1re page en image. name(nom) : ajoute « .pdf » s'il manque.
   Utilisé par la visionneuse et les petites touches des documents (js/recherche.js) et par les reçus d'eau (js/prive.js). */
(function () {
  'use strict';
  var toast = function (t) { if (window.SU) window.SU.toast(t); }, PRT = null;
  function name(n) { n = String(n || 'Document'); return /\.(pdf|png|jpe?g)$/i.test(n) ? n : n + '.pdf'; }
  /* Les pages d'un PDF en images (px = largeur), avec la largeur du papier en mm. */
  function pages(pdf, px) {
    return Promise.all([pdf.arrayBuffer(), window.SU_FIND.loadPdfJs()]).then(function (r) { return r[1].getDocument({ data: new Uint8Array(r[0]), isEvalSupported: false }).promise; }).then(function (doc) {
      if (doc.numPages > 60) throw new Error('trop de pages'); var out = [], chain = Promise.resolve();
      for (var i = 1; i <= doc.numPages; i++) (function (n) {
        chain = chain.then(function () { return doc.getPage(n); }).then(function (pg) {
          var v0 = pg.getViewport({ scale: 1 }), mm = v0.width / 72 * 25.4, vp = pg.getViewport({ scale: (px || (mm < 90 ? 1152 : 1654)) / v0.width }), c = document.createElement('canvas'), g;
          c.width = Math.round(vp.width); c.height = Math.round(vp.height); g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          return pg.render({ canvasContext: g, viewport: vp }).promise.then(function () { return new Promise(function (ok, ko) { c.toBlob(function (b) { c.width = c.height = 0; if (!b) return ko(); out.push({ b: b, mm: mm }); ok(); }, 'image/png'); }); });
        });
      })(i);
      return chain.then(function () { return out; });
    });
  }
  function off() {
    if (!PRT) return; var P = PRT; PRT = null; document.removeEventListener('pointerdown', P.off, true);
    if (P.box.parentNode) P.box.parentNode.removeChild(P.box); document.body.classList.remove('su-prt'); P.u.forEach(function (u) { URL.revokeObjectURL(u); });
  }
  function phone(pdf) {
    return pages(pdf).then(function (L) {
      off(); var box = document.createElement('div'), u = L.map(function (p) { return URL.createObjectURL(p.b); }), P = { box: box, u: u, t: Date.now() };
      P.off = function () { if (Date.now() - P.t > 1500) off(); }; PRT = P; box.id = 'suPrint'; if (L[0].mm < 90) box.className = 'tk';
      box.innerHTML = '<style>@media print{@page{margin:0}}</style>' + u.map(function (x) { return '<img alt="" src="' + x + '">'; }).join(''); document.body.appendChild(box);
      return Promise.all([].map.call(box.querySelectorAll('img'), function (im) { return im.decode ? im.decode().catch(function () {}) : new Promise(function (ok) { if (im.complete) ok(); else im.onload = im.onerror = ok; }); })).then(function () {
        /* La fenêtre d'impression couvre le logiciel : c'est à cela qu'on voit qu'elle s'est ouverte. */
        return new Promise(function (ok) {
          var t0 = Date.now(), tm = 0, end = function (v) { window.removeEventListener('blur', yes); document.removeEventListener('visibilitychange', vis); clearTimeout(tm); ok(v); },
            yes = function () { end(true); }, vis = function () { if (document.hidden) end(true); };
          window.addEventListener('blur', yes); document.addEventListener('visibilitychange', vis);
          tm = setTimeout(function () { end(document.hidden || !document.hasFocus() || Date.now() - t0 > 7000); }, 5000);
          document.body.classList.add('su-prt'); P.t = Date.now(); document.addEventListener('pointerdown', P.off, true);
          window.print(); if (Date.now() - t0 > 900) end(true);
        });
      });
    });
  }
  /* old : l'ancienne façon (ordinateur : la fenêtre d'impression ; iPhone : le PDF s'ouvre). */
  function print(pdf, old) {
    var o = function () { old(); return true; };
    if (!/Android/i.test(navigator.userAgent) || !window.print) return Promise.resolve(o());
    return phone(pdf).then(function (ok) { if (!ok) toast('L\'impression ne s\'est pas ouverte ? Touchez « Partager », puis l\'application de votre imprimante'); return ok; }, o);
  }
  function share(blob, fname, mt, text) {
    var f = null, o, save = function () { window.SU_DOCS.saveBlob(blob, fname); toast('Cet appareil ne sait pas partager : fichier enregistré'); };
    try { f = new File([blob], fname, { type: mt }); } catch (e) {}
    if (!f || !navigator.canShare || !navigator.canShare({ files: [f] })) { save(); return Promise.resolve(false); }
    o = { files: [f], title: fname.replace(/\.\w+$/, '') }; if (text) o.text = text;
    return navigator.share(o).then(function () { return true; }, function (e) { if (e && e.name === 'NotAllowedError') toast('C\'est prêt : touchez encore'); else if (!e || e.name !== 'AbortError') save(); return false; });
  }
  window.SU_PRINT = { name: name, print: print, share: share, photo: function (pdf) { return pages(pdf, 1240).then(function (l) { return l[0].b; }); } };
})();
