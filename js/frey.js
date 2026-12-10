/* Gestion SU — module Catalogue FREY (demande du propriétaire, 10/12/2026 : « Frey m'a envoyé le catalogue »).
   Le catalogue des pièces BMW et MINI de notre fournisseur FREY (fichier data/frey.json, tiré de leur fichier Excel) :
   nom, référence BMW d'origine, numéro FREY, modèles, moteurs, références équivalentes.
   On cherche par référence, numéro FREY, nom ou modèle ; chaque ligne dit si nous avons déjà la pièce (« Chez nous ») ou
   propose « + Nouveau produit » (fiche préremplie) pour la commander chez FREY. Rien n'est écrit sans geste de l'utilisateur. */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  var CAT = null, loading = null;
  /* [oem, numéro FREY, nom anglais, modèles, moteurs, équivalentes, photo] */
  function load() {
    if (CAT) return Promise.resolve(CAT);
    if (loading) return loading;
    loading = Promise.all([fetch('data/frey.json?v=1').then(function (r) { return r.json(); }), fetch('data/frey-fr.json?v=1').then(function (r) { return r.json(); }).catch(function () { return {}; })]).then(function (R) { var F = R[1]; CAT = R[0]; CAT.forEach(function (x) { x[7] = F[x[2]] || x[2]; }); return CAT; }); /* x[7] = nom en français */
    return loading;
  }
  var dig = function (s) { return String(s || '').replace(/\D/g, ''); };
  function keysOf(x) { return [x[0]].concat(x[5] ? x[5].split(',') : []).map(dig).filter(function (d) { return d.length >= 7; }); }
  /* Nos produits rangés par référence (11 chiffres et 7 derniers), pour dire « Chez nous ». */
  function ourIndex(L) {
    var full = {}, suf = {};
    (L || []).forEach(function (p) {
      [p.ref || ''].concat(p.aka || []).forEach(function (k) { var d = dig(k); if (d.length >= 11) full[d] = p; if (d.length >= 7) suf[d.slice(-7)] = p; });
    });
    return function (x) { var ks = keysOf(x), i; for (i = 0; i < ks.length; i++) if (full[ks[i]]) return full[ks[i]]; for (i = 0; i < ks.length; i++) if (suf[ks[i].slice(-7)]) return suf[ks[i].slice(-7)]; return null; };
  }
  window.SU_FREY = { load: load };

  window.SU_VIEWS.frey = function (arg) {
    var a = A(), esc = a.esc, q = arg ? decodeURIComponent(arg) : '', shown = 40, prods = [], ours = ourIndex([]), tmr = 0, onlyNew = false;
    a.shell('frey', '<div class="stack"><div class="head"><div><h1>Catalogue FREY</h1><div class="muted">Les pièces BMW et MINI de notre fournisseur FREY. Cherchez par référence BMW, numéro FREY, nom (en anglais) ou modèle (F30, E90…). « Chez nous » : nous avons déjà la fiche. Sinon, « + Nouveau produit » crée la fiche, prête pour la commande.</div></div></div>' +
      '<label class="search">' + a.I.search + '<input id="fyQ" type="search" autocomplete="off" placeholder="Référence, numéro FREY, nom ou modèle" aria-label="Chercher dans le catalogue FREY" value="' + esc(q) + '"></label>' +
      '<div class="chips"><button type="button" class="chip on" data-f="0">Toutes</button><button type="button" class="chip" data-f="1">Pas encore chez nous</button></div>' +
      '<div class="small muted" id="fyN"></div><div class="card list" id="fyL"><div class="empty">Chargement du catalogue…</div></div><div id="fyMore"></div></div>');
    var $ = function (id) { return document.getElementById(id); };
    var match = function (x, t, td) {
      if (!t) return true;
      if (td.length >= 5 && keysOf(x).concat([dig(x[1])]).some(function (k) { return k.indexOf(td) >= 0; })) return true;
      var h = (x[7] + ' ' + x[2] + ' ' + x[3] + ' ' + x[4] + ' ' + x[1]).toLowerCase();
      return t.split(/\s+/).every(function (w) { return h.indexOf(w) >= 0; });
    };
    var draw = function () {
      if (!$('fyL') || !CAT) return;
      var t = q.trim().toLowerCase(), td = dig(q), L = CAT.filter(function (x) { return match(x, t, td) && (!onlyNew || !ours(x)); });
      $('fyN').textContent = L.length + ' pièce(s) sur ' + CAT.length + (t ? ' pour « ' + q.trim() + ' »' : '');
      $('fyL').innerHTML = L.slice(0, shown).map(function (x) {
        var p = ours(x), i = CAT.indexOf(x);
        return '<div class="item" style="flex-wrap:wrap"><div class="grow"><b>' + esc(x[7]) + '</b>' + (x[7] !== x[2] ? ' <span class="muted small">' + esc(x[2]) + '</span>' : '') +
          '<div class="small">Réf. BMW <b>' + esc(x[0]) + '</b> · FREY <b>' + esc(x[1]) + '</b></div>' +
          (x[3] ? '<div class="small muted">🚗 ' + esc(x[3]) + (x[4] ? ' · moteur ' + esc(x[4]) : '') + '</div>' : '') +
          (x[5] ? '<div class="small muted">Aussi : ' + esc(x[5].split(',').join(', ')) + '</div>' : '') + '</div>' +
          (p ? '<a class="badge ok" href="#/stock/' + encodeURIComponent(p.id) + '" title="' + esc(p.name || '') + '">✔ Chez nous</a>'
            : (a.S.owner ? '<button type="button" class="btn ghost sm" data-new="' + i + '">+ Nouveau produit</button>' : '<span class="badge">Pas chez nous</span>')) + '</div>';
      }).join('') || '<div class="empty">Aucune pièce trouvée.</div>';
      $('fyMore').innerHTML = L.length > shown ? '<button type="button" class="btn ghost full" id="moreBtn">Afficher plus (' + (L.length - shown) + ')</button>' : '';
      if ($('moreBtn')) $('moreBtn').onclick = function () { shown += 40; draw(); };
      [].forEach.call($('fyL').querySelectorAll('[data-new]'), function (b) { b.onclick = function () { var x = CAT[+b.dataset.new]; if (window.SU_STOCK) SU_STOCK.editSheet(null, { name: x[7], ref: x[0] }); }; });
    };
    $('fyQ').oninput = function () { var v = this.value; clearTimeout(tmr); tmr = setTimeout(function () { q = v; shown = 40; draw(); }, 170); };
    [].forEach.call(document.querySelectorAll('.chips [data-f]'), function (b) { b.onclick = function () { onlyNew = b.dataset.f === '1'; [].forEach.call(document.querySelectorAll('.chips [data-f]'), function (c) { c.classList.toggle('on', c === b); }); shown = 40; draw(); }; });
    if (window.SU_STOCK && SU_STOCK.watchProducts) SU_STOCK.watchProducts(function (L) { if (L) { prods = L; ours = ourIndex(prods); draw(); } });
    load().then(draw, function () { if ($('fyL')) $('fyL').innerHTML = '<div class="empty">Le catalogue n\'a pas pu être chargé. <button type="button" class="btn ghost sm" onclick="location.reload()">Réessayer</button></div>'; });
  };
})();
