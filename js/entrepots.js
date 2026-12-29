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
      } else if (!p.own && p.stock && (s ? /* notre production à zéro : en récolte, pas en rupture (v831) */ typeof p.stock[s] === 'number' : S().SITES.some(function (x) { return typeof p.stock[x] === 'number'; }))) o.out++;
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
    var FX = S().fixKit ? S().fixKit(function () { st.shown = 60; draw(); }) : null;
    a.shell('entrepots', '<div class="stack"><a href="#/entrepots" class="small">‹ Entrepôts</a><div class="head"><div><h1>' + esc(site) + '</h1><div class="muted small" id="eoN">Chargement…</div></div></div><div id="eoV"></div><h2 style="margin:6px 0 0">Les pièces</h2>' +
      '<label class="search">' + a.I.search + '<input id="eoQ" type="search" autocomplete="off" placeholder="Chercher une pièce (nom ou référence)" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="eoF"><button class="chip on" data-f="in">En stock</button><button class="chip" data-f="out">En rupture</button></div>' + (FX ? FX.bar() : '') +
      '<div class="card list" id="eoL"><div class="empty">Chargement…</div></div><div id="eoMore"></div></div>');
    var f = 'in', tq = null, pf = null;
    var draw = function () {
      var el = document.getElementById('eoL'); if (!el) return;
      var q = st.q.trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null; if (QR) q = '';
      /* Pas ici : on dit « en rupture ici » et où il en reste. */
      var elsewhere = function (p) { if (qty(p, site) > 0) return ''; var o = S().SITES.filter(function (x) { return x !== site && qty(p, x) > 0; }).map(function (x) { return x + ' : ' + a.fmt(qty(p, x)); }).join(' · '); return '<div class="small" style="color:var(--rouge)">' + (p.own ? 'pas en stock ici' : 'en rupture ici') + (o ? ' · ' + esc(o) : '') + '</div>'; };
      var l = all.filter(function (p) {
        var n = qty(p, site); if (!q && (f === 'in' ? n <= 0 : (p.own || !(p.stock && typeof p.stock[site] === 'number' && n <= 0)))) return false; /* en cherchant : tout, ruptures comprises (v1004) */
        if (!(!window.SU_FIND || !window.SU_FIND.dateOk || window.SU_FIND.dateOk('entrepot', [p.createdAt, p.updatedAt], QR))) return false;
        return true;
      });
      if (q) l = window.SU_CHERCHE(l, q, { f: pf ? pf.k() : 'tout' }); else l.sort(function (x, y) { return qty(y, site) - qty(x, site) || String(x.name).localeCompare(String(y.name)); });
      if (FX) l = FX.apply(l);
      document.getElementById('eoN').textContent = 'Entrepôt · ' + a.fmt(l.length) + ' pièce' + (l.length > 1 ? 's' : '') + (q ? ' pour cette recherche' : f === 'in' ? ' en stock' : ' en rupture');
      var ev = document.getElementById('eoV'), kh = kpis(a, vals(all, site)); if (ev._h !== kh) { ev.innerHTML = kh; ev._h = kh; }
      el.innerHTML = (FX ? FX.banner() : '') + (l.length ? l.slice(0, st.shown).map(function (p) {
        return (FX ? FX.head(p) : '') + '<a class="item" href="#/stock/' + encodeURIComponent(p.id) + '" style="text-decoration:none;color:inherit">' + S().thumb(p, 36) +
          '<span class="grow">' + esc(p.name) + (p.ref ? '<div class="small muted">' + esc(p.ref) + '</div>' : '') + (S().placeLine ? S().placeLine(p) : '') + (q ? elsewhere(p) : '') + '</span>' + (FX ? FX.shot(p) : '') +
          '<span class="muted small" style="text-align:right">' + a.fmt(p.price || 0) + ' F' + '</span><b style="min-width:48px;text-align:right">' + a.fmt(qty(p, site)) + '</b></a>';
      }).join('') : '<div class="empty">' + (FX && FX.on ? 'Rien à compléter ici.' : f === 'in' ? 'Aucune pièce dans cet entrepôt' + (q ? ' pour cette recherche' : '') + '.' : 'Aucune rupture.') + '</div>');
      /* Liste longue : on affiche par morceaux (« Afficher plus » se fait tout seul en descendant). */
      document.getElementById('eoMore').innerHTML = l.length > st.shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(l.length - st.shown) + ')</button>' : '';
      var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { st.shown += 60; draw(); };
    };
    /* Même règle que les autres recherches : elle monte dans la barre du haut, avec le filtre « Tout ▾ » choisi avant d'écrire. */
    if (FX) FX.wire(document.getElementById('eoL'));
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('eoQ', 'entrepot', function () { st.shown = 60; draw(); });
    pf = window.SU_FIND ? window.SU_FIND.pageFilter('eoQ', 'entrepot', [['tout', 'Tout'], ['nom', 'Nom', 'Nom de la pièce'], ['ref', 'Référence', 'Référence de la pièce'], ['code', 'Code-barres', 'Code-barres de la pièce']], function () { st.shown = 60; draw(); }) : null;
    if (window.SU_STOCK && window.SU_STOCK.addBtn) window.SU_STOCK.addBtn(document.getElementById('eoQ'));
    document.getElementById('eoQ').oninput = function () { st.q = this.value; clearTimeout(tq); tq = setTimeout(function () { st.shown = st.q.trim() ? window.SU_CHERCHE.N : 60; draw(); }, 170); };
    document.getElementById('eoF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); st.shown = 60; draw(); };
    S().watchProducts(function (l) { all = l || []; draw(); });
  }
  /* ---------- Rayons : une page par rayon, comme les entrepôts ----------
     #/rayons : un cadre par rayon (pièces, valeurs, ruptures). #/rayons/<nom> : les pièces du rayon, dans tous les entrepôts ou un seul. */
  /* Ranger une pièce dans un rayon (ou la sortir) : seuls les propriétaires changent les fiches des pièces. */
  function setFam(p, fam) {
    var a = A(); return a.db.collection('products').doc(p.id).update({ family: fam, updatedAt: Date.now(), updatedBy: a.S.tag || a.S.email })
      .then(function () { a.log('stock', a.myName() + ' : « ' + p.name + ' » ' + (fam ? 'rangé dans le rayon ' + fam : 'retiré de son rayon') + (p.family ? ' (avant : ' + p.family + ')' : '')); a.toast(fam ? 'Rangé dans « ' + fam + ' »' : 'Retiré du rayon'); })
      .catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
  }
  function famNames(l) { var m = {}; (l || []).forEach(function (p) { if (p.family) m[p.family] = 1; }); return Object.keys(m).sort(function (x, y) { return x.localeCompare(y, 'fr'); }); }
  function famOf(l, fam) { return (l || []).filter(function (p) { return fam === '-' ? !p.family : p.family === fam; }); }
  window.SU_VIEWS.rayons = function (arg) {
    var a = A(), esc = a.esc;
    if (arg) return oneFam(decodeURIComponent(arg));
    a.shell('rayons', '<div class="stack"><div class="head"><div><h1>Rayons</h1><div class="muted small">Les pièces rangées par famille, dans tous les entrepôts</div></div>' + (a.S.owner ? '<button class="btn" id="raNew">Nouveau rayon</button>' : '') + '</div>' +
      '<div class="stack" id="raL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var nb = document.getElementById('raNew'); if (nb) nb.onclick = function () { a.askText('Nouveau rayon', 'ex. Freinage, Embrayage, Pneus…', 'Créer').then(function (n) { n = String(n || '').trim().slice(0, 60); if (n.length < 2) return; location.hash = '#/rayons/' + encodeURIComponent(n); }); };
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
    var FX = S().fixKit ? S().fixKit(function () { shown = 60; draw(); }) : null;
    a.shell('rayons', '<div class="stack"><a href="#/rayons" class="small">‹ Rayons</a><div class="head"><div><h1>' + (fam === '-' ? 'Sans rayon' : esc(fam)) + '</h1><div class="muted small" id="raN">Chargement…</div></div></div><div id="raV"></div><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px"><h2 style="margin:0">Les pièces</h2>' + (a.S.owner && fam !== '-' ? '<button class="btn" id="raAdd">Ajouter une pièce à ce rayon</button>' : '') + '</div>' +
      '<label class="search">' + a.I.search + '<input id="raQ" type="search" autocomplete="off" placeholder="Chercher une pièce (nom ou référence)"></label>' +
      '<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><div class="chips" data-liste="1" id="raF" style="margin:0"><button class="chip on" data-f="in">En stock</button><button class="chip" data-f="out">En rupture</button></div>' +
      '<label class="row small muted" style="gap:6px">Entrepôt : <select class="input sm-input" id="raS"><option value="">Tous les entrepôts</option>' + S().SITES.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label></div>' + (FX ? FX.bar() : '') +
      '<div class="card list" id="raL"><div class="empty">Chargement…</div></div><div id="raMore"></div></div>');
    var tot = function (p) { return site ? qty(p, site) : S().SITES.reduce(function (t, x) { return t + Math.max(0, qty(p, x)); }, 0); };
    var draw = function () {
      var el = document.getElementById('raL'); if (!el) return;
      var q = (document.getElementById('raQ').value || '').trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null, mine = famOf(all, fam);
      if (QR) q = '';
      var kh = kpis(a, vals(mine, site)), ev = document.getElementById('raV'); if (ev._h !== kh) { ev.innerHTML = kh; ev._h = kh; }
      var l = mine.filter(function (p) {
        var n = tot(p); if (!q && (f === 'in' ? n <= 0 : (n > 0 || p.own))) return false; /* en cherchant : tout, ruptures comprises (v1004) */
        if (!(!window.SU_FIND || !window.SU_FIND.dateOk || window.SU_FIND.dateOk('rayon', [p.createdAt, p.updatedAt], QR))) return false;
        return true;
      });
      if (q) l = window.SU_CHERCHE(l, q, { f: pf ? pf.k() : 'tout' }); else l.sort(function (x, y) { return tot(y) - tot(x) || String(x.name).localeCompare(String(y.name)); });
      if (FX) l = FX.apply(l);
      document.getElementById('raN').textContent = 'Rayon · ' + (site || 'tous les entrepôts') + ' · ' + a.fmt(l.length) + ' pièce' + (l.length > 1 ? 's' : '') + (q ? ' pour cette recherche' : f === 'in' ? ' en stock' : ' en rupture');
      el.innerHTML = (FX ? FX.banner() : '') + (l.length ? l.slice(0, shown).map(function (p) {
        var where = S().SITES.filter(function (x) { return qty(p, x) > 0; }).map(function (x) { return x + ' : ' + a.fmt(qty(p, x)); }).join(' · ');
        return (FX ? FX.head(p) : '') + '<a class="item" href="#/stock/' + encodeURIComponent(p.id) + '" style="text-decoration:none;color:inherit">' + S().thumb(p, 36) +
          '<span class="grow">' + esc(p.name) + '<div class="small muted">' + esc([p.ref, site ? '' : where].filter(Boolean).join(' · ')) + '</div>' + (S().placeLine ? S().placeLine(p) : '') + '</span>' + (FX ? FX.shot(p) : '') +
          '<span class="muted small">' + a.fmt(p.price || 0) + ' F</span><b style="min-width:48px;text-align:right">' + a.fmt(tot(p)) + '</b>' +
          (a.S.owner ? '<button type="button" class="btn sm ghost" data-mv="' + esc(p.id) + '">' + (fam === '-' ? 'Ranger' : 'Changer') + '</button>' : '') + '</a>';
      }).join('') : '<div class="empty">' + (FX && FX.on ? 'Rien à compléter ici' : 'Aucune pièce' + (q ? ' pour cette recherche' : (mine.length ? '' : ' dans ce rayon pour le moment' + (a.S.owner && fam !== '-' ? ' : touchez « Ajouter une pièce à ce rayon »' : '')))) + '.</div>');
      document.getElementById('raMore').innerHTML = l.length > shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(l.length - shown) + ')</button>' : '';
      var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { shown += 60; draw(); };
      el.querySelectorAll('[data-mv]').forEach(function (b) { b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); var p = all.filter(function (x) { return x.id === b.dataset.mv; })[0]; if (p) moveSheet(p); }; });
    };
    /* Changer une pièce de rayon (ou la sortir du rayon). */
    var moveSheet = function (p) {
      var F = famNames(all).filter(function (x) { return x !== p.family; });
      a.sheet('<h2>' + esc(p.name) + '</h2><p class="muted" style="margin:0">Rayon actuel : <b>' + esc(p.family || 'aucun') + '</b></p>' +
        '<label class="field"><span>Nouveau rayon</span><input class="input" id="mvF" maxlength="60" list="mvL" placeholder="Choisir ou écrire un rayon"><datalist id="mvL">' + F.map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist></label>' +
        '<button class="btn full" id="mvGo">Ranger dans ce rayon</button>' + (p.family ? '<button class="btn ghost full" id="mvOut">Retirer de son rayon</button>' : ''), function (el, close) {
          el.querySelector('#mvGo').onclick = function () { var n = el.querySelector('#mvF').value.trim().slice(0, 60); if (n.length < 2) return a.toast('Choisissez ou écrivez le rayon'); close(); setFam(p, n); };
          var o = el.querySelector('#mvOut'); if (o) o.onclick = function () { close(); setFam(p, ''); };
        });
    };
    /* Ajouter une pièce à ce rayon : on la cherche par son nom, sa référence ou son code-barres. */
    var ab = document.getElementById('raAdd'); if (ab) ab.onclick = function () {
      a.sheet('<h2>Ajouter une pièce à « ' + esc(fam) + ' »</h2><label class="search">' + a.I.search + '<input id="adQ" type="search" autocomplete="off" placeholder="Nom, référence ou code-barres"></label>' + (a.sortBar ? a.sortBar('pieces') : '') + '<div class="card list" id="adL"><div class="empty">Écrivez au moins 2 lettres.</div></div>', function (el, close) {
        var q = el.querySelector('#adQ'), L = el.querySelector('#adL');
        if (window.SU_STOCK && window.SU_STOCK.addBtn) window.SU_STOCK.addBtn(q);
        q.oninput = function () {
          var t = q.value.trim().toLowerCase(); if (t.length < 2) { L.innerHTML = '<div class="empty">Écrivez au moins 2 lettres.</div>'; return; }
          var m = window.SU_CHERCHE(all.filter(function (p) { return p.family !== fam; }), t), pt = window.SU_CHERCHE.part(L, t, m, 30, function () { q.oninput(); });
          L.innerHTML = m.length ? pt.l.map(function (p) { return window.SU_STOCK.pickRow(p, 'data-ad="' + esc(p.id) + '"', { extra: '<span>' + esc(p.family ? 'rayon actuel : ' + p.family : 'sans rayon') + '</span>' }); }).join('') + pt.h /* lignes horizontales comme Nouvelle vente (13/12/2026) */ : '<div class="empty">Aucune pièce trouvée.</div>';
        };
        L.onclick = function (e) { var b = e.target.closest('[data-ad]'); if (!b) return; var p = all.filter(function (x) { return x.id === b.dataset.ad; })[0]; if (!p) return; b.disabled = true; setFam(p, fam).then(function () { b.remove(); }); };
        el.addEventListener('su-sort', function () { q.oninput(); });
        setTimeout(function () { q.focus(); }, 200);
      });
    };
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('raQ', 'rayon', function () { shown = 60; draw(); });
    pf = window.SU_FIND ? window.SU_FIND.pageFilter('raQ', 'rayon', [['tout', 'Tout'], ['nom', 'Nom', 'Nom de la pièce'], ['ref', 'Référence', 'Référence de la pièce'], ['code', 'Code-barres', 'Code-barres de la pièce']], function () { shown = 60; draw(); }) : null;
    if (window.SU_STOCK && window.SU_STOCK.addBtn) window.SU_STOCK.addBtn(document.getElementById('raQ'));
    if (FX) FX.wire(document.getElementById('raL'));
    document.getElementById('raQ').oninput = function () { var v = this.value.trim(); clearTimeout(tq); tq = setTimeout(function () { shown = v ? window.SU_CHERCHE.N : 60; draw(); }, 170); };
    document.getElementById('raF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); shown = 60; draw(); };
    document.getElementById('raS').onchange = function () { site = this.value; shown = 60; draw(); };
    S().watchProducts(function (l) { all = l || []; if (window.SU_SETFAMS) window.SU_SETFAMS(all); draw(); });
  }
})();
