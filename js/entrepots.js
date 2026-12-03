/* Gestion SU — module Entrepôts.
   Les lieux de stock (Cité Keur Gorgui, SA BISNESS, Ngayen Daour…) rangés dans un seul menu.
   #/entrepots : un cadre par entrepôt (pièces en stock, quantité, valeur au prix de vente, ruptures).
   #/entrepots/<nom> : le stock de cet entrepôt, pièce par pièce, avec la recherche.
   Les propriétaires ajoutent ou retirent un entrepôt (même fenêtre que dans Produits et stock). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function S() { return window.SU_STOCK; }
  function qty(p, s) { var v = p.stock && p.stock[s]; return typeof v === 'number' ? v : 0; }
  function priceOf(p) { return p.promo > 0 && p.promo < p.price ? p.promo : (p.price || 0); }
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
      el.innerHTML = L.length ? L.map(function (s) {
        var n = 0, u = 0, v = 0, out = 0;
        (l || []).forEach(function (p) { var q = qty(p, s); if (q > 0) { n++; u += q; v += q * priceOf(p); } else if (p.stock && typeof p.stock[s] === 'number') out++; });
        return '<a class="card pad stack" style="gap:6px;text-decoration:none;color:inherit" href="#/entrepots/' + encodeURIComponent(s) + '">' +
          '<b style="font-size:17px">' + esc(s) + '</b>' +
          '<div class="small muted">' + (n ? a.fmt(n) + ' pièce' + (n > 1 ? 's' : '') + ' différente' + (n > 1 ? 's' : '') + ' · ' + a.fmt(u) + ' en tout' : 'Vide : aucune pièce pour le moment') + '</div>' +
          (n ? '<div>Valeur au prix de vente : <b>' + a.fmt(v) + ' F</b></div>' : '') +
          (out ? '<div class="small" style="color:var(--orange)">' + a.fmt(out) + ' pièce' + (out > 1 ? 's' : '') + ' en rupture</div>' : '') +
          '<span class="small" style="color:var(--vert)">Voir le stock ›</span></a>';
      }).join('') : '<div class="card"><div class="empty">Aucun entrepôt.</div></div>';
    });
  };

  /* Le stock d'un entrepôt : seulement les pièces qui y sont, la plus grande quantité d'abord. */
  function one(site) {
    var a = A(), esc = a.esc, all = [];
    st.shown = 60;
    a.shell('entrepots', '<div class="stack"><a href="#/entrepots" class="small">‹ Entrepôts</a><div class="head"><div><h1>' + esc(site) + '</h1><div class="muted small" id="eoN">Chargement…</div></div></div>' +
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
      var tot = l.reduce(function (t, p) { return t + qty(p, site) * priceOf(p); }, 0);
      document.getElementById('eoN').textContent = a.fmt(l.length) + ' pièce' + (l.length > 1 ? 's' : '') + (f === 'in' ? ' · valeur au prix de vente : ' + a.fmt(tot) + ' F' : ' en rupture');
      el.innerHTML = l.length ? l.slice(0, st.shown).map(function (p) {
        return '<a class="item" href="#/stock/' + encodeURIComponent(p.id) + '" style="text-decoration:none;color:inherit">' + S().thumb(p, 36) +
          '<span class="grow">' + esc(p.name) + (p.ref ? '<div class="small muted">' + esc(p.ref) + '</div>' : '') + '</span>' +
          '<span class="muted small">' + a.fmt(priceOf(p)) + ' F</span><b style="min-width:48px;text-align:right">' + a.fmt(qty(p, site)) + '</b></a>';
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
