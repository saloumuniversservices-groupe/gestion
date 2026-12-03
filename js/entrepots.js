/* Gestion SU — module Entrepôts.
   Les lieux de stock (Cité Keur Gorgui, SA BISNESS, Ngayen Daour…) rangés dans un seul menu.
   #/entrepots : la valeur de tous les dépôts, puis un cadre par entrepôt (pièces, quantité, valeurs au prix d'achat et au prix de vente, ruptures).
   #/entrepots/<nom> : le stock de cet entrepôt, pièce par pièce, avec la recherche.
   Les propriétaires ajoutent ou retirent un entrepôt (même fenêtre que dans Produits et stock).
   Rayons : #/rayons et #/rayons/<nom>, même présentation. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function S() { return window.SU_STOCK; }
  function qty(p, s) { var v = p.stock && p.stock[s]; return typeof v === 'number' ? v : 0; }
  function priceOf(p) { return p.promo > 0 && p.promo < p.price ? p.promo : (p.price || 0); }
  /* Les valeurs d'un stock : prix d'achat (privé : gérant et comptable) et prix de vente. */
  function vals(l, s) {
    var o = { n: 0, u: 0, det: 0, achat: 0, detC: 0, noAchat: 0, out: 0 }, cc = S().canCost && S().canCost();
    (l || []).forEach(function (p) {
      var q = s ? qty(p, s) : S().SITES.reduce(function (t, x) { return t + Math.max(0, qty(p, x)); }, 0);
      if (q > 0) {
        o.n++; o.u += q; o.det += q * (p.price || 0);
        if (cc) { var c = S().costOf(p.id); if (c > 0) { o.achat += q * c; o.detC += q * (p.price || 0); } else o.noAchat++; }
      } else if (p.stock && (s ? typeof p.stock[s] === 'number' : S().SITES.some(function (x) { return typeof p.stock[x] === 'number'; }))) o.out++;
    });
    o.cc = cc; return o;
  }
  /* Les cadres de chiffres, comme sur la fiche d'une pièce. */
  function kpis(a, o) {
    var k = function (t, v, sub, cls) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + v + '</div><div class="small muted">' + sub + '</div></div>'; };
    var marge = o.detC > 0 ? Math.round((o.detC - o.achat) / o.detC * 100) : null;
    return '<div class="grid4">' +
      k('Pièces en stock', a.fmt(o.u), a.fmt(o.n) + ' sorte' + (o.n > 1 ? 's' : '') + ' de pièces') +
      (o.cc ? k('Valeur au prix d\'achat', a.fmt(o.achat) + ' F', (marge !== null ? 'Marge ' + marge + ' %' : 'Non renseigné') + (o.noAchat ? ' · ' + a.fmt(o.noAchat) + ' sans prix d\'achat' : '')) : '') +
      k('Valeur au prix de vente', a.fmt(o.det) + ' F', o.cc && o.achat ? 'Bénéfice possible : ' + a.fmt(o.detC - o.achat) + ' F' : 'Si tout est vendu') +
      k('En rupture', a.fmt(o.out), o.out ? 'pièce' + (o.out > 1 ? 's' : '') + ' à commander' : 'Aucune', o.out ? 'warn' : '') + '</div>';
  }
  var st = { q: '', shown: 60, fam: '' };

  window.SU_VIEWS.entrepots = function (arg) {
    var a = A(), esc = a.esc;
    if (arg) return one(decodeURIComponent(arg));
    var owner = !!(a.OWNERS && a.OWNERS[a.S.email]);
    a.shell('entrepots', '<div class="stack"><div class="head"><div><h1>Entrepôts</h1><div class="muted small">Où se trouvent les pièces, et combien il en reste</div></div>' +
      (owner ? '<button class="btn ghost" id="epSites">Ajouter ou retirer un entrepôt</button>' : '') + '</div>' +
      '<div class="stack" id="epL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var b = document.getElementById('epSites'); if (b) b.onclick = function () { if (S().sitesSheet) S().sitesSheet(); };
    S().watchProducts(function (l) {
      var el = document.getElementById('epL'); if (!el) return;
      var L = S().SITES.slice();
      /* En haut : tous les dépôts ensemble ; puis chaque entrepôt avec ses chiffres. */
      var T = vals(l, '');
      el.innerHTML = '<div class="card pad stack" style="gap:10px;border:2px solid var(--vert)"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><h2 style="margin:0">Tous les dépôts</h2><span class="small muted">' + a.fmt(L.length) + ' entrepôt' + (L.length > 1 ? 's' : '') + '</span></div>' + kpis(a, T) + '</div>' +
        (L.length ? L.map(function (s) {
          var o = vals(l, s);
          return '<div class="card pad stack" style="gap:10px"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><h2 style="margin:0">' + esc(s) + '</h2>' +
            '<a class="btn sm" href="#/entrepots/' + encodeURIComponent(s) + '">Voir le stock ›</a></div>' +
            (o.n || o.out ? kpis(a, o) : '<div class="empty">Vide : aucune pièce pour le moment.</div>') + '</div>';
        }).join('') : '<div class="card"><div class="empty">Aucun entrepôt.</div></div>');
    });
  };

  /* Le stock d'un entrepôt : seulement les pièces qui y sont, la plus grande quantité d'abord. */
  function one(site) {
    var a = A(), esc = a.esc, all = [];
    st.shown = 60; st.fam = '';
    a.shell('entrepots', '<div class="stack"><a href="#/entrepots" class="small">‹ Entrepôts</a><div class="head"><div><h1>' + esc(site) + '</h1><div class="muted small" id="eoN">Chargement…</div></div></div><div id="eoV"></div><h2 style="margin:6px 0 0">Les pièces</h2>' +
      '<label class="search">' + a.I.search + '<input id="eoQ" type="search" autocomplete="off" placeholder="Chercher une pièce (nom ou référence)" value="' + esc(st.q) + '"></label>' +
      '<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><div class="chips" id="eoF" style="margin:0"><button class="chip on" data-f="in">En stock</button><button class="chip" data-f="out">En rupture</button></div>' +
      '<label class="row small muted" style="gap:6px">Rayon : <select class="input sm-input" id="eoFam"><option value="">Tous les rayons</option></select></label></div>' +
      '<div class="card list" id="eoL"><div class="empty">Chargement…</div></div><div id="eoMore"></div></div>');
    var f = 'in', tq = null, pf = null;
    /* Rayons de cet entrepôt, avec le nombre de pièces en stock dans chacun. */
    var drawFam = function () {
      var sel = document.getElementById('eoFam'); if (!sel) return; var m = {}, none = 0;
      all.forEach(function (p) { if (qty(p, site) <= 0) return; if (p.family) m[p.family] = (m[p.family] || 0) + 1; else none++; });
      var h = '<option value="">Tous les rayons</option>' + Object.keys(m).sort(function (x, y) { return x.localeCompare(y, 'fr'); }).map(function (k) { return '<option value="' + esc(k) + '"' + (k === st.fam ? ' selected' : '') + '>' + esc(k) + ' (' + m[k] + ')</option>'; }).join('') + (none ? '<option value="-"' + (st.fam === '-' ? ' selected' : '') + '>Sans rayon (' + none + ')</option>' : '');
      if (sel._h !== h) { sel.innerHTML = h; sel._h = h; }
    };
    var draw = function () {
      var el = document.getElementById('eoL'); if (!el) return; drawFam();
      var q = st.q.trim().toLowerCase();
      var l = all.filter(function (p) {
        var n = qty(p, site); if (f === 'in' ? n <= 0 : !(p.stock && typeof p.stock[site] === 'number' && n <= 0)) return false;
        if (st.fam && (st.fam === '-' ? p.family : p.family !== st.fam)) return false;
        return !q || (pf ? pf.hay({ nom: p.name, ref: p.ref, code: p.barcode }) : [p.name, p.ref, p.barcode].join(' ')).toLowerCase().indexOf(q) >= 0;
      }).sort(function (x, y) { return qty(y, site) - qty(x, site) || String(x.name).localeCompare(String(y.name)); });
      document.getElementById('eoN').textContent = 'Entrepôt · ' + a.fmt(l.length) + ' pièce' + (l.length > 1 ? 's' : '') + (f === 'in' ? ' en stock' : ' en rupture') + (q ? ' pour cette recherche' : '');
      var ev = document.getElementById('eoV'), kh = kpis(a, vals(all, site)); if (ev._h !== kh) { ev.innerHTML = kh; ev._h = kh; }
      el.innerHTML = l.length ? l.slice(0, st.shown).map(function (p) {
        return '<a class="item" href="#/stock/' + encodeURIComponent(p.id) + '" style="text-decoration:none;color:inherit">' + S().thumb(p, 36) +
          '<span class="grow">' + esc(p.name) + (p.ref ? '<div class="small muted">' + esc(p.ref) + '</div>' : '') + '</span>' +
          '<span class="muted small" style="text-align:right">' + a.fmt(p.price || 0) + ' F' + '</span><b style="min-width:48px;text-align:right">' + a.fmt(qty(p, site)) + '</b></a>';
      }).join('') : '<div class="empty">' + (f === 'in' ? 'Aucune pièce dans cet entrepôt' + (q ? ' pour cette recherche' : '') + '.' : 'Aucune rupture.') + '</div>';
      /* Liste longue : on affiche par morceaux (« Afficher plus » se fait tout seul en descendant). */
      document.getElementById('eoMore').innerHTML = l.length > st.shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(l.length - st.shown) + ')</button>' : '';
      var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { st.shown += 60; draw(); };
    };
    /* Même règle que les autres recherches : elle monte dans la barre du haut, avec le filtre « Tout ▾ » choisi avant d'écrire. */
    pf = window.SU_FIND ? window.SU_FIND.pageFilter('eoQ', 'entrepot', [['tout', 'Tout'], ['nom', 'Nom', 'Nom de la pièce'], ['ref', 'Référence', 'Référence de la pièce'], ['code', 'Code-barres', 'Code-barres de la pièce']], function () { st.shown = 60; draw(); }) : null;
    document.getElementById('eoQ').oninput = function () { st.q = this.value; clearTimeout(tq); tq = setTimeout(function () { st.shown = 60; draw(); }, 170); };
    document.getElementById('eoF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); st.shown = 60; draw(); };
    document.getElementById('eoFam').onchange = function () { st.fam = this.value; st.shown = 60; draw(); };
    S().watchProducts(function (l) { all = l || []; draw(); });
  }
  /* ---------- Rayons : une page par rayon, comme les entrepôts ----------
     #/rayons : un cadre par rayon (pièces, valeurs, ruptures). #/rayons/<nom> : les pièces du rayon, dans tous les entrepôts ou un seul. */
  function famOf(l, fam) { return (l || []).filter(function (p) { return fam === '-' ? !p.family : p.family === fam; }); }
  window.SU_VIEWS.rayons = function (arg) {
    var a = A(), esc = a.esc;
    if (arg) return oneFam(decodeURIComponent(arg));
    a.shell('rayons', '<div class="stack"><div class="head"><div><h1>Rayons</h1><div class="muted small">Les pièces rangées par famille, dans tous les entrepôts</div></div></div>' +
      '<div class="stack" id="raL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    S().watchProducts(function (l) {
      var el = document.getElementById('raL'); if (!el) return; l = l || [];
      if (window.SU_SETFAMS) window.SU_SETFAMS(l);
      var m = {}; l.forEach(function (p) { m[p.family || '-'] = 1; });
      var F = Object.keys(m).filter(function (k) { return k !== '-'; }).sort(function (x, y) { return x.localeCompare(y, 'fr'); }); if (m['-']) F.push('-');
      el.innerHTML = F.length ? F.map(function (f) {
        var o = vals(famOf(l, f), '');
        return '<div class="card pad stack" style="gap:10px"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><h2 style="margin:0">' + (f === '-' ? 'Sans rayon' : esc(f)) + '</h2>' +
          '<a class="btn sm" href="#/rayons/' + encodeURIComponent(f) + '">Voir les pièces ›</a></div>' + kpis(a, o) + '</div>';
      }).join('') : '<div class="card"><div class="empty">Aucun rayon : donnez un rayon aux pièces (fiche de la pièce › Modifier).</div></div>';
    });
  };
  function oneFam(fam) {
    var a = A(), esc = a.esc, all = [], f = 'in', site = '', tq = null, pf = null, shown = 60;
    a.shell('rayons', '<div class="stack"><a href="#/rayons" class="small">‹ Rayons</a><div class="head"><div><h1>' + (fam === '-' ? 'Sans rayon' : esc(fam)) + '</h1><div class="muted small" id="raN">Chargement…</div></div></div><div id="raV"></div><h2 style="margin:6px 0 0">Les pièces</h2>' +
      '<label class="search">' + a.I.search + '<input id="raQ" type="search" autocomplete="off" placeholder="Chercher une pièce (nom ou référence)"></label>' +
      '<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><div class="chips" id="raF" style="margin:0"><button class="chip on" data-f="in">En stock</button><button class="chip" data-f="out">En rupture</button></div>' +
      '<label class="row small muted" style="gap:6px">Entrepôt : <select class="input sm-input" id="raS"><option value="">Tous les entrepôts</option>' + S().SITES.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="card list" id="raL"><div class="empty">Chargement…</div></div><div id="raMore"></div></div>');
    var tot = function (p) { return site ? qty(p, site) : S().SITES.reduce(function (t, x) { return t + Math.max(0, qty(p, x)); }, 0); };
    var draw = function () {
      var el = document.getElementById('raL'); if (!el) return;
      var q = (document.getElementById('raQ').value || '').trim().toLowerCase(), mine = famOf(all, fam);
      var kh = kpis(a, vals(mine, site)), ev = document.getElementById('raV'); if (ev._h !== kh) { ev.innerHTML = kh; ev._h = kh; }
      var l = mine.filter(function (p) {
        var n = tot(p); if (f === 'in' ? n <= 0 : n > 0) return false;
        return !q || (pf ? pf.hay({ nom: p.name, ref: p.ref, code: p.barcode }) : [p.name, p.ref, p.barcode].join(' ')).toLowerCase().indexOf(q) >= 0;
      }).sort(function (x, y) { return tot(y) - tot(x) || String(x.name).localeCompare(String(y.name)); });
      document.getElementById('raN').textContent = 'Rayon · ' + (site || 'tous les entrepôts') + ' · ' + a.fmt(l.length) + ' pièce' + (l.length > 1 ? 's' : '') + (f === 'in' ? ' en stock' : ' en rupture');
      el.innerHTML = l.length ? l.slice(0, shown).map(function (p) {
        var where = S().SITES.filter(function (x) { return qty(p, x) > 0; }).map(function (x) { return x + ' : ' + a.fmt(qty(p, x)); }).join(' · ');
        return '<a class="item" href="#/stock/' + encodeURIComponent(p.id) + '" style="text-decoration:none;color:inherit">' + S().thumb(p, 36) +
          '<span class="grow">' + esc(p.name) + '<div class="small muted">' + esc([p.ref, site ? '' : where].filter(Boolean).join(' · ')) + '</div></span>' +
          '<span class="muted small">' + a.fmt(p.price || 0) + ' F</span><b style="min-width:48px;text-align:right">' + a.fmt(tot(p)) + '</b></a>';
      }).join('') : '<div class="empty">Aucune pièce' + (q ? ' pour cette recherche' : '') + '.</div>';
      document.getElementById('raMore').innerHTML = l.length > shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(l.length - shown) + ')</button>' : '';
      var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { shown += 60; draw(); };
    };
    pf = window.SU_FIND ? window.SU_FIND.pageFilter('raQ', 'rayon', [['tout', 'Tout'], ['nom', 'Nom', 'Nom de la pièce'], ['ref', 'Référence', 'Référence de la pièce'], ['code', 'Code-barres', 'Code-barres de la pièce']], function () { shown = 60; draw(); }) : null;
    document.getElementById('raQ').oninput = function () { clearTimeout(tq); tq = setTimeout(function () { shown = 60; draw(); }, 170); };
    document.getElementById('raF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); shown = 60; draw(); };
    document.getElementById('raS').onchange = function () { site = this.value; shown = 60; draw(); };
    S().watchProducts(function (l) { all = l || []; if (window.SU_SETFAMS) window.SU_SETFAMS(all); draw(); });
  }
})();
