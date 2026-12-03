/* Gestion SU — module Entrepôts.
   Les lieux de stock (Cité Keur Gorgui, SA BISNESS, Ngayen Daour…) rangés dans un seul menu.
   #/entrepots : la valeur de tous les dépôts, puis un cadre par entrepôt (pièces, quantité, valeurs au prix d'achat, en gros et au détail, ruptures).
   #/entrepots/<nom> : le stock de cet entrepôt, pièce par pièce, avec la recherche.
   Les propriétaires ajoutent ou retirent un entrepôt (même fenêtre que dans Produits et stock). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function S() { return window.SU_STOCK; }
  function qty(p, s) { var v = p.stock && p.stock[s]; return typeof v === 'number' ? v : 0; }
  function priceOf(p) { return p.promo > 0 && p.promo < p.price ? p.promo : (p.price || 0); }
  /* Les trois valeurs d'un stock : prix d'achat (privé : gérant et comptable), prix en gros, prix au détail. */
  function vals(l, s) {
    var o = { n: 0, u: 0, det: 0, gros: 0, achat: 0, noGros: 0, noAchat: 0, out: 0 }, cc = S().canCost && S().canCost();
    (l || []).forEach(function (p) {
      var q = s ? qty(p, s) : S().SITES.reduce(function (t, x) { return t + Math.max(0, qty(p, x)); }, 0);
      if (q > 0) {
        o.n++; o.u += q; o.det += q * (p.price || 0);
        if (p.priceGros > 0) o.gros += q * p.priceGros; else o.noGros++;
        if (cc) { var c = S().costOf(p.id); if (c > 0) o.achat += q * c; else o.noAchat++; }
      } else if (s && p.stock && typeof p.stock[s] === 'number') o.out++;
    });
    o.cc = cc; return o;
  }
  function valHtml(a, o) {
    return '<div class="card list" style="margin:2px 0">' +
      (o.cc ? '<div class="item"><span class="grow">Valeur au prix d\'achat</span><b>' + a.fmt(o.achat) + ' F</b></div>' : '') +
      '<div class="item"><span class="grow">Valeur au prix en gros</span><b>' + a.fmt(o.gros) + ' F</b></div>' +
      '<div class="item"><span class="grow">Valeur au prix au détail</span><b>' + a.fmt(o.det) + ' F</b></div></div>' +
      ((o.cc && o.noAchat) || o.noGros ? '<div class="small muted">' + [o.cc && o.noAchat ? a.fmt(o.noAchat) + ' pièce(s) sans prix d\'achat' : '', o.noGros ? a.fmt(o.noGros) + ' pièce(s) sans prix en gros' : ''].filter(Boolean).join(' · ') + ' : elles ne comptent pas dans cette valeur.</div>' : '');
  }
  var st = { q: '', shown: 60 };

  window.SU_VIEWS.entrepots = function (arg) {
    var a = A(), esc = a.esc;
    if (arg) return one(decodeURIComponent(arg));
    var owner = !!(a.OWNERS && a.OWNERS[a.S.email]);
    a.shell('entrepots', '<div class="stack"><div class="head"><div><h1>Entrepôts</h1><div class="muted small">Où se trouvent les pièces, et combien il en reste</div></div>' +
      (owner ? '<button class="btn ghost" id="epSites">Ajouter ou retirer un entrepôt</button>' : '') + '</div>' +
      '<div class="grid2" id="epL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var b = document.getElementById('epSites'); if (b) b.onclick = function () { if (S().sitesSheet) S().sitesSheet(); };
    S().watchProducts(function (l) {
      var el = document.getElementById('epL'); if (!el) return;
      var L = S().SITES.slice();
      /* En haut : la valeur de tous les dépôts ensemble. */
      var T = vals(l, '');
      el.innerHTML = '<div class="card pad stack" style="gap:6px;grid-column:1/-1;border:2px solid var(--vert)"><b style="font-size:17px">Tous les dépôts</b>' +
        '<div class="small muted">' + a.fmt(T.n) + ' pièces différentes · ' + a.fmt(T.u) + ' en tout</div>' + valHtml(a, T) + '</div>' +
        (L.length ? L.map(function (s) {
        var o = vals(l, s);
        return '<a class="card pad stack" style="gap:6px;text-decoration:none;color:inherit" href="#/entrepots/' + encodeURIComponent(s) + '">' +
          '<b style="font-size:17px">' + esc(s) + '</b>' +
          '<div class="small muted">' + (o.n ? a.fmt(o.n) + ' pièce' + (o.n > 1 ? 's' : '') + ' différente' + (o.n > 1 ? 's' : '') + ' · ' + a.fmt(o.u) + ' en tout' : 'Vide : aucune pièce pour le moment') + '</div>' +
          (o.n ? valHtml(a, o) : '') +
          (o.out ? '<div class="small" style="color:var(--orange)">' + a.fmt(o.out) + ' pièce' + (o.out > 1 ? 's' : '') + ' en rupture</div>' : '') +
          '<span class="small" style="color:var(--vert)">Voir le stock ›</span></a>';
      }).join('') : '<div class="card"><div class="empty">Aucun entrepôt.</div></div>');
    });
  };

  /* Le stock d'un entrepôt : seulement les pièces qui y sont, la plus grande quantité d'abord. */
  function one(site) {
    var a = A(), esc = a.esc, all = [];
    st.shown = 60;
    a.shell('entrepots', '<div class="stack"><a href="#/entrepots" class="small">‹ Entrepôts</a><div class="head"><div><h1>' + esc(site) + '</h1><div class="muted small" id="eoN">Chargement…</div></div></div><div id="eoV"></div>' +
      '<label class="search">' + a.I.search + '<input id="eoQ" type="search" autocomplete="off" placeholder="Chercher une pièce (nom ou référence)" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="eoF"><button class="chip on" data-f="in">En stock</button><button class="chip" data-f="out">En rupture</button></div>' +
      '<div class="card list" id="eoL"><div class="empty">Chargement…</div></div><div id="eoMore"></div></div>');
    var f = 'in', tq = null;
    var draw = function () {
      var el = document.getElementById('eoL'); if (!el) return;
      var q = st.q.trim().toLowerCase();
      var l = all.filter(function (p) {
        var n = qty(p, site); if (f === 'in' ? n <= 0 : !(p.stock && typeof p.stock[site] === 'number' && n <= 0)) return false;
        return !q || [p.name, p.ref, p.barcode].join(' ').toLowerCase().indexOf(q) >= 0;
      }).sort(function (x, y) { return qty(y, site) - qty(x, site) || String(x.name).localeCompare(String(y.name)); });
      var o = vals(l, site);
      document.getElementById('eoN').textContent = a.fmt(l.length) + ' pièce' + (l.length > 1 ? 's' : '') + (f === 'in' ? '' : ' en rupture');
      document.getElementById('eoV').innerHTML = f === 'in' && l.length ? valHtml(a, o) : '';
      el.innerHTML = l.length ? l.slice(0, st.shown).map(function (p) {
        return '<a class="item" href="#/stock/' + encodeURIComponent(p.id) + '" style="text-decoration:none;color:inherit">' + S().thumb(p, 36) +
          '<span class="grow">' + esc(p.name) + (p.ref ? '<div class="small muted">' + esc(p.ref) + '</div>' : '') + '</span>' +
          '<span class="muted small" style="text-align:right">' + a.fmt(p.price || 0) + ' F' + (p.priceGros > 0 ? '<br>gros ' + a.fmt(p.priceGros) + ' F' : '') + '</span><b style="min-width:48px;text-align:right">' + a.fmt(qty(p, site)) + '</b></a>';
      }).join('') : '<div class="empty">' + (f === 'in' ? 'Aucune pièce dans cet entrepôt' + (q ? ' pour cette recherche' : '') + '.' : 'Aucune rupture.') + '</div>';
      /* Liste longue : on affiche par morceaux (« Afficher plus » se fait tout seul en descendant). */
      document.getElementById('eoMore').innerHTML = l.length > st.shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(l.length - st.shown) + ')</button>' : '';
      var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { st.shown += 60; draw(); };
    };
    document.getElementById('eoQ').oninput = function () { st.q = this.value; clearTimeout(tq); tq = setTimeout(function () { st.shown = 60; draw(); }, 170); };
    document.getElementById('eoF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); st.shown = 60; draw(); };
    S().watchProducts(function (l) { all = l || []; draw(); });
  }
})();
