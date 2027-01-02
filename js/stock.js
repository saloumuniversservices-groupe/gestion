/* Gestion SU — module Produits et stock.
   Stock par lieu dans products.stock {lieu: quantité}, total dans products.qty.
   Chaque changement passe par un mouvement (stockMoves), jamais modifiable ni effaçable. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var CATS = window.SU_CATS || [], UNITS = window.SU_UNITS || {}, COND = window.SU_COND || {};
  /* Marques de pièces proposées (on peut en écrire une autre). */
  var PBRANDS = ['BMW (origine)', 'Bosch', 'Mann-Filter', 'Mahle', 'Febi Bilstein', 'Lemförder', 'Meyle', 'Sachs', 'Bilstein', 'Valeo', 'Brembo', 'ATE', 'TRW', 'NGK', 'Hella', 'Pierburg', 'INA', 'SKF', 'Elring', 'Victor Reinz', 'Continental', 'Denso', 'Gates', 'Ridex', 'Topran', 'Vaico'];
  var SITES = (window.SU_SITES || []).filter(function (s) { return s !== 'Tous les lieux'; });
  var ALL = 'Tous les lieux';
  var st = { filter: 'tous', q: '', site: ALL, shown: 60 };
  var FC = { fruits: 'agro', legumes: 'legumes', cereales: 'cereales', poissons: 'tilapia', pepiniere: 'pep' };
  /* Pépinière (v975) : un plant (`pep`) a sa propre touche ; il n'est plus compté avec les fruits et les légumes. */
  var PEPS = window.SU_PEP || [];
  function inFC(p, k) { return FC[k] === 'pep' ? !!p.pep : !p.pep && p.cat === FC[k]; }
  function pepOf(p) { return p && p.pep ? PEPS.filter(function (x) { return x.id === p.pep; })[0] || PEPS[PEPS.length - 1] : null; }
  function catLab(p) { var x = pepOf(p); return x ? x.label : catOf(p.cat).label; }
  function cropT(p) { return p && p.pep ? 'En pépinière' : 'En récolte'; }
  /* Comment l'ancien logiciel comptait ses alertes (au 03/12/2026), pour que personne ne soit surpris par la différence. */
  var OLD_AL = { n: 3959, out: 3612, wh: 3, site: 781, siteOut: 434 };
  function oldAlertNote() {
    var f = A().fmt;
    return '<div class="note small">Ici, chaque pièce compte une seule fois. Avant, le compte affichait ' + f(OLD_AL.n) + ' alertes (dont ' + f(OLD_AL.out) + ' ruptures) : il comptait chaque pièce dans chacun de ses ' + OLD_AL.wh +
      ' entrepôts, même vides, et même les pièces qu\'on ne vend plus. Pour Cité Keur Gorgui seul, il en comptait ' + f(OLD_AL.site) + ' (dont ' + f(OLD_AL.siteOut) + ' ruptures). La cloche du tableau de bord montre seulement les pièces vendues ces 6 derniers mois.</div>';
  }
  function families(list) { var m = {}; (list || cache.products || []).forEach(function (p) { if (p.family) m[p.family] = 1; }); return Object.keys(m).sort(function (x, y) { return x.localeCompare(y, 'fr'); }); }
  st.fam = '';
  var cache = { products: null, priv: {} };

  function A() { return window.SU; }
  function catOf(id) { return CATS.filter(function (c) { return c.id === id; })[0] || { label: id || '—', shop: '' }; }
  function shopBadge(cat) {
    var s = catOf(cat).shop;
    return s === 'auto' ? '<span class="badge auto">Auto</span>' : s === 'agro' ? '<span class="badge">Agro</span>' : '<span class="badge grey">' + A().esc(catOf(cat).label) + '</span>';
  }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function qtyAt(p, site) {
    if (site === ALL) return typeof p.qty === 'number' ? p.qty : null;
    return p.stock && typeof p.stock[site] === 'number' ? p.stock[site] : (typeof p.qty === 'number' ? 0 : null);
  }
  function alertOf(p) { return typeof p.alertAt === 'number' ? p.alertAt : (window.SU_DEFAULT_ALERT || 0); }
  /* Notre production (own) n'est jamais « en rupture » (le propriétaire, 16/12/2026 : « ce qui est en récolte ne doit pas dire en rupture », v831) :
     la vente décide de la récolte, donc un stock pesé à zéro veut dire « en récolte » (niveau crop), pas « rupture ». */
  function level(p, site) {
    var q = qtyAt(p, site);
    if (p.own && (q === null ? p.inStock === false : q <= 0)) return 'crop';
    if (q === null) return p.inStock === false ? 'out' : 'unknown';
    if (q <= 0) return 'out';
    if (q <= alertOf(p)) return 'low';
    return 'ok';
  }
  /* Un sac a son poids (demande du propriétaire, 15/12/2026 : « si on met le sac, pouvoir mettre le nombre de kg par sac, comme ça il calcule le nombre de kg ») :
     `sacKg` sur la fiche d'un produit vendu au sac. unitOf() → « sac de 50 kg » ; kgTxt(p, 12) → « (600 kg) ». */
  function unitBase(p) { return UNITS[p.unit] || p.unit || 'pièce'; }
  function sacKg(p) { return p && p.unit === 'sac' && +p.sacKg > 0 ? +p.sacKg : 0; }
  function kgTxt(p, n) { var k = sacKg(p); return k ? ' (' + A().qty(Math.round(Math.abs(+n || 0) * k * 100) / 100) + ' kg)' : ''; }
  function unitOf(p) { var k = sacKg(p); return unitBase(p) + (k ? ' de ' + A().qty(k) + ' kg' : ''); }
  function unitN(p, n) { var u = unitBase(p); return Math.abs(n) > 1 && u !== 'kg' && !/s$/.test(u) ? u + 's' : u; }
  function stockBadge(p, site) {
    var q = qtyAt(p, site), l = level(p, site), u = unitBase(p);
    if (l === 'unknown') return '<span class="badge grey">Stock non compté</span>';
    if (l === 'crop') return '<span class="badge">' + cropT(p) + '</span>';
    if (l === 'out') return '<span class="badge out">Rupture</span>';
    if (l === 'low') return '<span class="badge warn">' + A().fmt(q) + ' · seuil ' + alertOf(p) + '</span>';
    return '<span class="badge">' + A().fmt(q) + ' ' + A().esc(u === 'pièce' ? 'en stock' : unitN(p, q)) + kgTxt(p, q) + '</span>';
  }
  function thumb(p, size) {
    /* Ordre : la photo de la fiche ; sinon la grande photo envoyée par FREY pour cette référence (14/12/2026, SU_FREY.photo, rien n'est écrit sur la fiche).
       Plus de petite photo (champ thumb, 92 px) depuis la v1012 (le propriétaire, 26/12/2026 : « supprimer toutes les petites photos ») : sans photo, le cube gris. */
    var s = size || 44, own = p.photo || (p.photos && p.photos[0]), src = own || (window.SU_FREY && SU_FREY.photo ? SU_FREY.photo(p) : '');
    /* Une grande vignette (page du produit, fiche de la caisse) se touche pour voir la photo en grand. */
    /* Photo de FREY (freyPic, 26/12/2026) : la petite est dans la liste, la grande (photos[1]) s'ouvre quand on la touche. */
    var big = p.freyPic && src === p.photo && p.photos && p.photos[1] ? p.photos[1] : src;
    var zoom = src && s >= 64 ? ' thumb-zoom" data-big="' + A().esc(big) + '" data-bign="' + A().esc(p.name || '') : '';
    return src ? '<img class="thumb' + zoom + '" src="' + A().esc(src) + '" alt="" style="width:' + s + 'px;height:' + s + 'px" loading="lazy">'
      : '<span class="thumb ph" style="width:' + s + 'px;height:' + s + 'px">' + A().I.cube + '</span>';
  }
  /* Toucher une photo de pièce (page du produit, fiche de la caisse, Catalogue FREY) : elle s'ouvre en grand dans une fenêtre du logiciel. */
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.classList || !t.classList.contains('thumb-zoom')) return;
    var src = t.getAttribute('data-big'); if (!src || !A() || !A().sheet) return;
    e.preventDefault();
    A().sheet('<h2>' + A().esc(t.getAttribute('data-bign') || 'Photo de la pièce') + '</h2><img class="ph-big" src="' + A().esc(src) + '" alt="Photo de la pièce">', function (sh) {
      setTimeout(function () { sh._g = null; }, 0); /* une photo regardée n'est pas un travail en cours */
    });
  });
  /* Fiches produits (nom, prix…) : seuls les propriétaires les modifient. Magasinier et agro : entrées et sorties de stock. */
  var canEdit = function (cat) { return A().S.owner; };
  var canMove = function (cat) { var a = A(); return a.S.owner || a.can(['magasinier']) || (a.can(['agro']) && SU_IS_AGRO(cat)); };
  var canCost = function () { return A().can(['comptable']); };
  var canImport = function () { return A().S.owner; };

  /* Valeur du stock (demande de Mandiaye, 17/12/2026 : la voir aussi sur la page d'une commande) : UN SEUL calcul pour le tableau de bord
     (« Valeur du stock ») et la page d'une commande. Toutes les fiches, comme le tableau de bord (fiches réunies et familles comprises), sauf les services ;
     seulement les quantités au-dessus de 0. c = au prix d'achat (productsPrivate.cost), r = au prix de détail. site vide = tous les lieux. */
  function stockVal(list, cost, site) {
    var v = { c: 0, r: 0 }; cost = cost || {};
    (list || []).forEach(function (p) { if (!p || p.unit === 'service') return; var q = site ? (p.stock || {})[site] : p.qty; if (typeof q !== 'number' || !(q > 0)) return; v.c += q * (cost[p.id] || 0); v.r += q * (p.price || 0); });
    return v;
  }
  window.SU_STOCKVAL = stockVal;
  function stockValue(site) { if (!cache.raw) return null; var c = {}; Object.keys(cache.priv || {}).forEach(function (k) { c[k] = (cache.priv[k] || {}).cost || 0; }); return stockVal(cache.raw, c, site); }
  /* Pièce créée sans prix (panier ou catalogue du fournisseur) : cachée de la boutique tant qu'elle n'a pas de prix de vente ;
     dès qu'un prix est mis, où que ce soit (fiche, Prix et références, WhatsApp), elle s'affiche toute seule (le propriétaire, 26/12/2026).
     Fait sur l'appareil du gérant ou du compte de l'entreprise, les seuls à écrire toutes les fiches. */
  var AVD = {};
  function visTxt(p) { return p.visible === false ? (p.autoVis === true && !(+p.price > 0) ? 'cachée : en ligne dès qu\'elle a un prix' : 'hors ligne') : 'en ligne sur la boutique'; }
  function autoVis(list) {
    var a = A(); if (!a || !a.S || !a.S.owner || a.S.ro || !list || !list.length) return;
    var L = list.filter(function (p) { return p && p.id && p.autoVis === true && +p.price > 0 && !p.mergedInto && !p.hasVariants && !AVD[p.id]; }).slice(0, 60); if (!L.length) return;
    var b = a.db.batch(), now = Date.now(); L.forEach(function (p) { AVD[p.id] = 1; b.update(a.db.collection('products').doc(p.id), { visible: true, autoVis: false, autoVisAt: now, updatedAt: now, updatedBy: a.S.tag || '' }); });
    b.commit().then(function () { a.toast(L.length === 1 ? '« ' + L[0].name + ' » a maintenant un prix : elle est sur la boutique' : L.length + ' pièces ont maintenant un prix : elles sont sur la boutique'); if (a.log) a.log('stock', 'Sur la boutique toute seule (prix mis) : ' + L.slice(0, 5).map(function (p) { return p.name; }).join(', ') + (L.length > 5 ? '… (' + L.length + ' pièces)' : '')); },
      function () { L.forEach(function (p) { delete AVD[p.id]; }); });
  }
  /* v1064 : du 26/12/2026 au 01/01/2027, un nouveau produit recevait « on » comme « Aussi appelée » (la case cachée « C'est notre production » lue comme un nom). Jamais montré, et retiré de la fiche par l'appareil du gérant ; rien d'autre n'est touché. */
  var ONF = {};
  function onFix(list) {
    var a = A(), L = (list || []).filter(function (p) { if (!p || p.nameOwn !== 'on') return false; p.nameOwn = ''; p.aka = (p.aka || []).filter(function (x) { return x !== 'on'; }); return true; });
    if (!L.length || !a || !a.S || !a.S.owner || a.S.ro) return; L = L.filter(function (p) { return p.id && !ONF[p.id]; }).slice(0, 200); if (!L.length) return;
    var b = a.db.batch(), now = Date.now(); L.forEach(function (p) { ONF[p.id] = 1; b.update(a.db.collection('products').doc(p.id), { nameOwn: '', aka: p.aka, updatedAt: now, updatedBy: a.S.tag || '' }); });
    b.commit().then(function () { if (a.log) a.log('stock', 'Le mot « on » retiré de « Aussi appelée » sur ' + L.length + ' fiche' + (L.length > 1 ? 's' : '') + ' : ' + L.slice(0, 5).map(function (p) { return p.name; }).join(', ')); }, function () { L.forEach(function (p) { delete ONF[p.id]; }); });
  }
  function watchProducts(cb) {
    var a = A();
    a.sub(SU_DATA.products.onSnapshot(function (q) {
      var l = [], raw = []; q.forEach(function (d) { var p = d.data(); p.id = d.id; raw.push(p); if (p.hasVariants || p.mergedInto) return; /* fiche fusionnée dans une autre : cachée, rien n'est effacé */ /* famille de l'ancien logiciel, remplacée par ses pièces */ p.id = d.id; l.push(p); });
      l.sort(function (x, y) { return String(x.name || '').localeCompare(String(y.name || ''), 'fr'); });
      cache.products = l; cache.raw = raw; onFix(raw); autoVis(l); cb(l);
    }, function () { cb(null); }));
    if (canCost()) a.sub(SU_DATA.priv.onSnapshot(function (q) {
      cache.priv = {}; q.forEach(function (d) { cache.priv[d.id] = d.data(); }); cb(cache.products);
    }, function () {}));
  }

  // ---------- Liste ----------
  window.SU_VIEWS.stock = function (arg) {
    if (arg) return viewProduct(arg);
    /* Arrivée depuis la cloche (« Voir toutes les pièces à commander ») : le bon filtre est déjà choisi. */
    if (window.SU_STOCK_F) { st.filter = window.SU_STOCK_F; st.shown = 60; window.SU_STOCK_F = null; }
    var a = A(), esc = a.esc;
    var FX = fixKit(function () { st.shown = 60; draw(); });
    var chips = [['tous', 'Tous'], ['auto', 'Auto'], ['fruits', 'Fruits'], ['legumes', 'Légumes'], ['cereales', 'Céréales'], ['poissons', 'Poissons'], ['pepiniere', 'Pépinière'], ['commander', 'À commander'], ['rupture', 'Rupture'], ['horsligne', 'Hors ligne']]; if (a.agroOnly && a.agroOnly()) chips = chips.filter(function (c) { return c[0] !== 'auto'; });
    /* Les véhicules à revendre sont aussi dans la liste des produits (Mandiaye, 31/12/2026, v1063) ; chacun garde sa seule fiche (js/revente.js). */
    var RV = window.SU_RESALE && window.SU_RESALE.ok && window.SU_RESALE.ok() ? window.SU_RESALE : null, cars = []; if (RV) chips.splice(2, 0, ['vehicules', 'Véhicules']); else if (st.filter === 'vehicules') st.filter = 'tous';
    a.shell('stock',
      '<div class="stack"><div class="head"><div><h1>Produits</h1><div class="muted" id="pCount">Chargement…</div></div><div class="row">' +
      (canImport() ? '<button class="btn ghost" id="impBtn">Importer</button>' : '') +
      ((window.SU_OPTS || {}).labels !== false && a.can(['magasinier']) ? '<button class="btn ghost" id="labBtn">Étiquettes QR</button>' : '') +
      /* Les lieux du stock se gèrent dans le menu Entrepôts (une seule place). */
      (a.S.owner ? '<button class="btn" id="addBtn">Nouveau produit</button>' : '') + '</div></div>' +
      '<label class="search">' + a.I.search + '<input id="pq" type="search" autocomplete="off" placeholder="Nom, référence, code-barres, modèle…" aria-label="Chercher un produit" value="' + esc(st.q) + '">' +
      ('BarcodeDetector' in window ? '<button class="icon-btn" id="scanBtn" type="button" aria-label="Scanner un code-barres">' + SCAN + '</button>' : '') + '</label>' +
      '<div class="chips" id="pChips">' + chips.map(function (c) { return '<button class="chip' + (st.filter === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '<span class="cnt" data-c="' + c[0] + '"></span></button>'; }).join('') + '</div>' + FX.bar() + '<div id="pOld"></div>' +
      /* Le rayon et le lieu se trouvent dans les menus Rayons et Entrepôts (une seule place pour chaque chose). */
      '<div class="card list" id="pList"><div class="empty">Chargement…</div></div>' +
      '<div id="pMore"></div></div>');
    var list = [];
    var draw = function () {
      var el = document.getElementById('pList'); if (!el) return;
      if (list === null) { el.innerHTML = '<div class="empty">Lecture refusée.</div>'; return; }
      var QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(st.q) : null, q = QR ? '' : norm(st.q), pf = st.pf;
      var vh = RV ? RV.rows(cars, QR ? '' : String(st.q || '').trim()) : { n: 0, h: '' }, counts = { tous: 0, vehicules: vh.n, auto: 0, fruits: 0, legumes: 0, cereales: 0, poissons: 0, pepiniere: 0, commander: 0, rupture: 0, horsligne: 0 };
      var match = list.filter(function (p) {
        if (a.agroOnly && a.agroOnly() && !SU_IS_AGRO(p.cat)) return false; /* responsable agro : seulement les produits agro */
        if (!(!window.SU_FIND || !window.SU_FIND.dateOk || window.SU_FIND.dateOk('stock', [p.createdAt, p.updatedAt], QR))) return false;
        return true;
      });
      if (q) match = window.SU_CHERCHE(match, q, { f: pf ? pf.k() : 'tout', extra: function (p) { return [catLab(p)]; } }); /* le plus conforme d'abord, ruptures comprises (v1004) */
      match.forEach(function (p) {
        var l = level(p, st.site), sh = catOf(p.cat).shop;
        counts.tous++; if (sh === 'auto') counts.auto++; for (var k in FC) if (inFC(p, k)) counts[k]++;
        if ((l === 'low' && !p.own) || l === 'out') counts.commander++; if (l === 'out') counts.rupture++; if (p.visible === false) counts.horsligne++; /* notre production ne se commande pas */
      });
      document.querySelectorAll('#pChips .cnt').forEach(function (c) { var n = counts[c.dataset.c]; c.textContent = n ? ' · ' + a.fmt(n) : ''; });
      var f = st.filter;
      var po = document.getElementById('pOld'); if (po) po.innerHTML = '';
      var rows = match.filter(function (p) {
        var l = level(p, st.site), sh = catOf(p.cat).shop;
        if (st.fam && p.family !== st.fam) return false;
        return f === 'vehicules' ? false : f === 'tous' || (f === 'auto' && sh === 'auto') || (FC[f] && inFC(p, f)) || (f === 'commander' && ((l === 'low' && !p.own) || l === 'out')) || (f === 'rupture' && l === 'out') || (f === 'horsligne' && p.visible === false);
      });
      var fs = document.getElementById('pFam');
      if (fs) { var fams = families(list.filter(function (p) { var sh = catOf(p.cat).shop; return f === 'auto' ? sh === 'auto' : FC[f] ? inFC(p, f) : true; })); if (st.fam && fams.indexOf(st.fam) < 0) fams.push(st.fam); var html = '<option value="">Tous les rayons</option>' + fams.map(function (x) { return '<option' + (x === st.fam ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join(''); if (fs.dataset.h !== html) { fs.innerHTML = html; fs.dataset.h = html; } fs.parentNode.hidden = !fams.length; }
      rows = FX.apply(rows); var vOn = !FX.on && (f === 'vehicules' || (f === 'tous' && !st.fam)) && vh.n > 0;
      var c = document.getElementById('pCount'), ct = f === 'vehicules' ? vh.n + ' véhicule' + (vh.n > 1 ? 's' : '') + ' à revendre' : a.fmt(list.length) + ' produit' + (list.length > 1 ? 's' : '') + (rows.length !== list.length ? ' · ' + a.fmt(rows.length) + ' affiché' + (rows.length > 1 ? 's' : '') : '') + (vOn ? ' · ' + vh.n + ' véhicule' + (vh.n > 1 ? 's' : '') + ' à revendre' : '');
      /* Une recherche en cours se voit et s'enlève d'une touche (v808, le propriétaire, 15/12/2026 : « la liste des produits n'affiche pas » :
         une recherche gardée dans la case du haut ne montrait qu'un produit, sans rien pour le dire). */
      if (c) { if (String(st.q || '').trim()) c.innerHTML = esc(ct) + ' · recherche « ' + esc(String(st.q).trim().slice(0, 40)) + ' » <button type="button" class="btn sm ghost p-all" id="pAll" data-nogarde>Tout afficher</button>'; else c.textContent = ct; }
      st.rows = rows;
      el.innerHTML = FX.banner() + (vOn ? vh.h : '') + (f === 'vehicules' ? (vOn ? '' : '<div class="empty">' + (cars.length ? 'Aucun véhicule pour cette recherche.' : 'Aucun véhicule à revendre pour le moment. Touchez « Nouveau véhicule » pour ajouter le premier.') + '</div>') : rows.length ? rows.slice(0, st.shown).map(function (p) {
        var price = p.promo ? '<s class="muted">' + a.fmt(p.price) + '</s> ' + a.fmt(p.promo) : a.fmt(p.price);
        return '<a class="item" href="#/stock/' + encodeURIComponent(p.id) + '">' + thumb(p) + '<div class="grow"><div class="ellipsis"><b>' + esc(p.name || 'Sans nom') + '</b></div>' +
          '<div class="small muted ellipsis">' + (p.ref ? esc(p.ref) + ' · ' : '') + (p.refFrey ? 'FREY ' + esc(p.refFrey) + ' · ' : '') + esc(catOf(p.cat).shop === 'auto' ? 'Pièce auto' : catLab(p)) + ' · ' + price + ' F' + (p.unit && p.unit !== 'piece' ? '/' + esc(unitOf(p)) : '') + (p.visible === false ? ' · ' + visTxt(p) : '') + '</div>' + placeLine(p) + '</div>' + FX.shot(p) + stockBadge(p, st.site) + '</a>';
      }).map(function (h, i) { return FX.head(rows[i]) + h; }).join('') : vOn ? '' : '<div class="empty">' + (FX.on ? 'Rien à compléter ici.' : list.length ? 'Aucun produit pour cette recherche.' : 'Aucun produit pour le moment.' + (a.can(['magasinier', 'agro']) ? ' Ajoutez-en un ou importez votre liste.' : '')) + '</div>');
      var more = document.getElementById('pMore');
      if (more) {
        more.innerHTML = rows.length > st.shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(rows.length - st.shown) + ' restants)</button>' : '';
        var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { st.shown += 100; draw(); };
      }
    };
    document.getElementById('pq').oninput = function (e) { st.q = e.target.value; st.shown = st.q.trim() ? window.SU_CHERCHE.N : 60; draw(); };
    document.getElementById('pCount').onclick = function (e) { if (!e.target.closest('#pAll')) return; var i = document.getElementById('pq'); if (i) { i.value = ''; i.setAttribute('data-gu', '1'); } st.q = ''; st.shown = 60; draw(); }; /* data-gu : la case vide est retenue, la recherche ne revient pas */
    FX.wire(document.getElementById('pList'));
    /* Petit filtre avant d'écrire : chercher seulement dans le nom (les modèles de voiture y sont écrits), la référence ou le code-barres. */
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('pq', 'stock', function () { st.shown = 60; draw(); });
    st.pf = window.SU_FIND ? window.SU_FIND.pageFilter('pq', 'stock', [['tout', 'Tout'], ['nom', 'Nom', 'Nom de la pièce'], ['ref', 'Référence', 'Référence de la pièce'], ['code', 'Code-barres', 'Code-barres']], function () { st.shown = 60; draw(); }) : null;
    document.getElementById('pChips').onclick = function (e) {
      var b = e.target.closest('[data-f]'); if (!b) return; st.filter = b.dataset.f; st.shown = 60;
      this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); addLook(); draw();
    };
    var addLook = function () { var n = document.getElementById('addBtn'); if (n && n.lastChild) { var t = st.filter === 'vehicules' ? 'Nouveau véhicule' : 'Nouveau produit'; if (n.textContent.trim() !== t) n.textContent = t; } }; addLook();
    var pf = document.getElementById('pFam'); if (pf) pf.onchange = function () { st.fam = this.value; st.shown = 60; draw(); };
    var ps = document.getElementById('pSite'); if (ps) ps.onchange = function () { st.site = this.value; draw(); };
    var ab = document.getElementById('addBtn'); if (ab) ab.onclick = function () { if (st.filter === 'vehicules' && RV) return RV.add(); editSheet(null); };
    var sb = document.getElementById('siteBtn'); if (sb) sb.onclick = function () { sitesSheet(); };
    var ib = document.getElementById('impBtn'); if (ib) ib.onclick = importSheet;
    var lb = document.getElementById('labBtn'); if (lb) lb.onclick = function () { labelSheet(st.rows || []); };
    var sb = document.getElementById('scanBtn'); if (sb) sb.onclick = function () { scan(function (code) {
      var pid = codeToId(code); if (pid) { location.hash = '#/stock/' + encodeURIComponent(pid); return; } var i = document.getElementById('pq'); if (i) { i.value = code; st.q = code; draw(); } }); };
    var lOK = false; watchProducts(function (l) { list = l; lOK = true; draw(); }); if (RV) RV.watch(function (l) { cars = l; if (lOK) draw(); });
  };

  // ---------- Fiche produit ----------
  function viewProduct(id) {
    var a = A(), esc = a.esc;
    a.shell('stock', '<div class="stack" id="pv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var p = null, moves = [];
    var draw = function () {
      var el = document.getElementById('pv'); if (!el) return;
      if (!p) { el.innerHTML = '<a href="#/stock" class="small">‹ Produits</a><div class="card"><div class="empty">Produit introuvable ou supprimé.</div></div>'; return; }
      var priv = cache.priv[p.id] || {}, l = level(p, ALL), q = qtyAt(p, ALL);
      var sites = SITES.slice(); Object.keys(p.stock || {}).forEach(function (s) { if (sites.indexOf(s) < 0) sites.push(s); });
      var price = p.promo ? a.fmt(p.promo) + ' F <s class="muted small">' + a.fmt(p.price) + '</s>' : a.fmt(p.price) + ' F';
      var margin = canCost() && priv.cost ? Math.round(((p.promo || p.price) - priv.cost) / (p.promo || p.price) * 100) : null;
      el.innerHTML = '<a href="#/stock" class="small">‹ Produits</a>' +
        '<div class="head"><div class="row" style="align-items:center">' + thumb(p, 64) + '<div><h1 style="font-size:22px">' + esc(p.name) + '</h1><div class="muted small">' + (refTxt(p) ? esc(refTxt(p)) + ' · ' : '') + esc(catLab(p)) + ' · ' + visTxt(p) + '</div>' + (akaOf(p).length ? '<div class="muted small">Aussi appelée : ' + esc(akaOf(p).join(', ')) + '</div>' : '') + placeHTML(p, true) + (canEdit(p.cat) && !A().S.ro ? '<div class="row" style="gap:6px;margin-top:4px">' + (p.ref ? '<button type="button" class="btn sm ghost" id="pLab">Imprimer l\'étiquette</button>' : '<button type="button" class="btn sm ghost" id="pGenRef">Donner une réf.</button>') + '</div>' : '') + '</div></div>' +
        (canEdit(p.cat) ? '<button class="btn ghost" id="edBtn">Modifier</button>' : '') + '</div>' +
        '<div class="grid4">' +
        '<div class="card kpi"><div class="t">Prix de vente</div><div class="v">' + price + '</div><div class="small muted">par ' + esc(unitOf(p)) + '</div></div>' +
        (canCost() ? '<div class="card kpi"><div class="t">Prix d\'achat</div><div class="v">' + (priv.cost ? a.fmt(priv.cost) + ' F' : '—') + '</div><div class="small muted">' + (margin !== null ? 'Marge ' + margin + ' %' : priv.noCost && !(priv.cost > 0) ? 'Sans prix d\'achat (0 F)' : 'Non renseigné') + (priv.avg ? ' · coût moyen ' + a.fmt(priv.avg) + ' F' : '') + '</div></div>' : '') +
        '<div class="card kpi"><div class="t">En stock</div><div class="v ' + (l === 'ok' ? 'ok' : (l === 'unknown' || l === 'crop') ? '' : 'warn') + '">' + (q === null ? '—' : a.fmt(q)) + '</div><div class="small muted">' + (l === 'crop' ? cropT(p) : 'Seuil d\'alerte : ' + alertOf(p)) + '</div></div>' +
        (p.barcode ? '<div class="card kpi"><div class="t">Code-barres</div><div class="v" style="font-size:16px">' + esc(p.barcode) + '</div></div>' : '') + '</div>' +
        (l === 'low' ? '<div class="note warn">Sous le seuil d\'alerte (' + alertOf(p) + '). ' + (p.own ? 'Il en reste peu.' : 'Il faut en commander.') + '</div>' : l === 'crop' ? '<div class="note">' + (p.pep ? 'En pépinière : nos plants se vendent sans stock compté, la vente les note toute seule. Pour suivre leur nombre, faites une « Entrée de stock ».</div>' : 'En récolte : ce produit de notre production se vend sans stock pesé, la vente note la récolte toute seule. Sur la boutique en ligne : « En récolte · disponible sur commande ».</div>') : l === 'out' ? '<div class="note warn">En rupture : la boutique affiche « indisponible ».</div>' : l === 'unknown' ? '<div class="note">Ce produit n\'a pas encore été compté. Faites une « Entrée » ou « Corriger » pour enregistrer le stock réel.</div>' : '') +
        (window.SU_CCLI && window.SU_CCLI.keepTxt(p.id) ? '<div class="note"><div><b>' + esc(window.SU_CCLI.keepTxt(p.id)) + '</b> <a href="' + window.SU_CCLI.URL + '">Voir les commandes clients ›</a></div></div>' : '') + /* pièce arrivée pour un client (v1030) */
        '<div class="card"><div class="card-h">Stock par lieu</div><div class="list">' + sites.map(function (s) { var v = p.stock && typeof p.stock[s] === 'number' ? p.stock[s] : null; return '<div class="item"><span class="grow">' + esc(s) + '</span><b>' + (v === null ? '—' : a.fmt(v) + ' ' + esc(unitN(p, v))) + '</b></div>'; }).join('') + '</div></div>' +
        /* La carte « Récolte et chargements » n'est plus sur la page du produit (demande du propriétaire, 19/12/2026, v931) : ce détail est dans Notre production › « Les récoltes ». */
        '' +
        (canMove(p.cat) ? '<div class="grid3 btns"><button class="btn ghost" data-mv="entree">Entrée de stock</button><button class="btn ghost" data-mv="sortie">Sortie de stock</button><button class="btn ghost" data-mv="correction">Corriger</button></div>' + (SITES.length > 1 ? '<button class="btn ghost full" id="pXfer" style="margin-top:8px">Transférer vers un autre lieu</button>' : '') : '') +
        '<div class="card"><div class="card-h">Mouvements <span class="muted small">personne ne peut les effacer</span></div><div class="list" id="mvList">' +
        (moves.length ? moves.slice(0, 40).map(function (m) {
          var d = a.toDate(m.at) || new Date(), sign = m.delta > 0 ? '+' : '';
          return '<div class="item" style="align-items:flex-start"><div class="grow"><b>' + esc(MVL[m.type] || m.type) + ' ' + sign + a.fmt(m.delta) + '</b> <span class="muted small">→ ' + a.fmt(m.after) + '</span><div class="small muted">' + esc(m.site) + (m.reason ? ' · ' + esc(m.reason) : '') + ' · ' + esc(m.byName || m.by) + '</div></div><span class="small muted">' + esc(a.cap(a.D_DAY.format(d))) + ' ' + a.D_TIME.format(d) + '</span></div>';
        }).join('') : '<div class="empty">Aucun mouvement pour le moment.</div>') + '</div></div>' +
        (p.desc ? '<div class="card"><div class="card-h">Description</div><div style="padding:12px 14px;white-space:pre-line">' + esc(p.desc) + '</div></div>' : '') + '<div id="pSer"></div>';
      /* Numéros de série recopiés (ex. courroies FREY) : visibles par le gérant. */
      if (a.S.owner || a.hasPerm('chiffres')) a.db.collection('ownerData').doc('old-ref-serials').get().then(function (d) { var x = d.exists && (d.data().list || {})[p.id], b = document.getElementById('pSer'); if (!x || !b) return;
        b.innerHTML = '<div class="card"><div class="card-h">Numéros de série <span class="muted small">' + x.serials.length + '</span></div><div class="list">' + x.serials.map(function (z) { return '<div class="item"><span class="grow"><b>' + esc(z.no) + '</b><div class="small muted">' + esc([z.site, z.supplier].filter(Boolean).join(' · ')) + '</div></span><span class="badge">' + esc(z.status || '') + '</span></div>'; }).join('') + '</div></div>'; }).catch(function () {});
      var eb = document.getElementById('edBtn'); if (eb) eb.onclick = function () { editSheet(p); };
      var gr = document.getElementById('pGenRef'); if (gr) gr.onclick = function () { refSheet(p); };
      var lb = document.getElementById('pLab'); if (lb) lb.onclick = function () { labelPrint(p, 1); };
      el.querySelectorAll('[data-mv]').forEach(function (b) { b.onclick = function () { moveSheet(p, b.dataset.mv); }; });
      var xf = el.querySelector('#pXfer'); if (xf) xf.onclick = function () { xferSheet(p); };
    };
    var asked = false; a.sub(a.db.collection('products').doc(id).onSnapshot(function (d) { p = d.exists ? Object.assign({ id: d.id }, d.data()) : null; if (p && a.agroOnly && a.agroOnly() && !SU_IS_AGRO(p.cat)) p = null;
      draw();
      /* pièce pas encore remplie, ouverte par le gérant : l'assistant la remplit (17/12/2026) ; la page se redessine toute seule quand la fiche change */
      if (p && !asked) { asked = true; if (needFill(p) && a.S.owner && !a.S.ro) { var pv = placeVague(p), nf = needFr(p); if ((pv || nf) && !FILLED[p.id]) a.toast('L\'assistant cherche ' + (pv && nf ? 'l\'emplacement et le nom BMW' : pv ? 'l\'emplacement' : 'le nom BMW') + ' de cette pièce…'); fillOne(Object.assign({}, p)).then(function (j) { if (!j || !j.ok) return; if (j.origine) a.toast((j.rempli ? 'Emplacement trouvé. ' : '') + 'Nom d\'origine trouvé : ' + j.origine + '. Votre nom reste dans « Aussi appelée ».'); else if (j.nom) a.toast('Orthographe du nom corrigée : ' + j.nom); else if (j.fr) a.toast((j.rempli ? 'Emplacement trouvé. ' : '') + (j.frLu ? 'Nom BMW trouvé : ' : 'Nom en français (traduit) : ') + j.fr); else if (pv) a.toast(j.rempli ? 'Emplacement trouvé par l\'assistant' : 'Emplacement pas trouvé'); }); } } }, function () { p = null; draw(); }));
    if (canCost()) a.sub(a.db.collection('productsPrivate').doc(id).onSnapshot(function (d) { cache.priv[id] = d.exists ? d.data() : {}; draw(); }, function () {}));
    a.sub(a.db.collection('stockMoves').where('productId', '==', id).onSnapshot(function (q) {
      moves = []; q.forEach(function (d) { moves.push(d.data()); });
      moves.sort(function (x, y) { return (a.toDate(y.at) || new Date()) - (a.toDate(x.at) || new Date()); }); draw();
    }, function () {}));
  }
  /* Récolté depuis le début (le propriétaire, 19/12/2026 : « une carte retient le nombre de sacs récoltés depuis le début des récoltes, pour toutes les cultures » ;
     « après les ventes, nous voulons toujours savoir combien un champ a donné ; au moment de la récolte, on sait combien de sacs on a, pas le contraire ») :
     chaque mouvement « Production (récolte, pêche) » (Notre production, Suivi des cultures, récolte notée au chargement, sortie du stockage, stock de départ)
     plus ce qui est encore au stockage ; le champ est lu dans le texte du mouvement ; la récolte notée d'après une vente est comptée à part. */
  var HPROD = 'Production (récolte, pêche)', HQUAL = ['Extra', 'Catégorie I', 'Catégorie II'];
  function h3(n) { return Math.round((+n || 0) * 1000) / 1000; }
  function hDay(m) { var d = String(m.doc || ''); if (/^recolte:\d{4}-\d{2}-\d{2}$/.test(d)) return d.slice(8); var t = A().toDate(m.at); return t ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(t) : ''; }
  /* Récolte annulée par une erreur (le propriétaire, 19/12/2026 : « Maïs c'est seulement 37 sacs pas 74 », v917) : le 16/12, le maïs avait été noté deux fois à Ngayen Daour
     (comptage + récolte de 37 sacs), puis retiré par une sortie « Erreur de comptage » de 74 sacs ; la récolte restait comptée. Maintenant, dans un même lieu,
     une sortie dont le motif dit « erreur » enlève d'abord les autres entrées faites avant elle (comptage, correction), puis les récoltes notées avant elle.
     Les mouvements ne changent pas : seul le compte des récoltes en tient compte. */
  function harvFix(moves) {
    var a = A(), g = {}, cut = [], tm = function (m) { var t = a.toDate(m.at); return t ? t.getTime() : 0; };
    (moves || []).forEach(function (m, i) { var k = (m.productId || '') + '|' + (m.site || ''); (g[k] = g[k] || []).push({ m: m, i: i }); });
    Object.keys(g).forEach(function (k) {
      var pool = 0, prod = [];
      g[k].sort(function (x, y) { return tm(x.m) - tm(y.m); }).forEach(function (o) {
        var rs = String(o.m.reason || ''), d = +o.m.delta || 0;
        if (rs.indexOf(HPROD) === 0 && d > 0) { prod.push({ i: o.i, q: d }); return; }
        if (d > 0) { pool += d; return; }
        if (d < 0 && /erreur/i.test(rs)) { var e = -d, t = Math.min(pool, e); pool -= t; e -= t; for (var j = prod.length - 1; j >= 0 && e > 0; j--) { var u = Math.min(prod[j].q, e); prod[j].q -= u; e -= u; } }
      });
      prod.forEach(function (c) { cut[c.i] = h3(c.q); });
    });
    return (moves || []).map(function (m, i) { return cut[i] !== undefined && cut[i] !== +m.delta ? Object.assign({}, m, { delta: cut[i], hcut: true }) : m; });
  }
  function harvOf(moves, store) {
    moves = harvFix(moves);
    var R = {}, add = function (pid, q, ch, ven, d) { if (!pid || !(q > 0)) return; var r = R[pid] || (R[pid] = { q: 0, vente: 0, champ: {}, first: '' }); r.q = h3(r.q + q); if (ven) r.vente = h3(r.vente + q); else { ch = ch || ''; r.champ[ch] = h3((r.champ[ch] || 0) + q); } if (d && (!r.first || d < r.first)) r.first = d; };
    (moves || []).forEach(function (m) {
      var rs = String(m.reason || ''); if (rs.indexOf(HPROD) !== 0 || !(+m.delta > 0)) return;
      var parts = rs.slice(HPROD.length).split('·').map(function (x) { return x.trim(); }).filter(Boolean), ven = parts.some(function (x) { return /après la vente|après les chargements/i.test(x); });
      add(m.productId, +m.delta, parts.filter(function (x) { return HQUAL.indexOf(x) < 0 && !/après la vente|stockage|stock de départ|chargement|^[\d=]/i.test(x); }).join(' · '), ven, hDay(m));
    });
    (store || []).forEach(function (x) { var out = 0; (x.outs || []).forEach(function (o) { if (o.k !== 'perte') out += +o.q || 0; }); add(x.pid, h3((+x.q || 0) - out), x.champ || '', false, x.day || ''); });
    return R;
  }
  /* Les lignes d'un produit : récolté depuis le début, chaque champ, la part notée d'après les ventes, puis ce que la page ajoute (stock, chargements…). */
  function harvBlock(p, r, extra, head) {
    var a = A(), esc = a.esc, u = function (n) { n = h3(n); return a.qty(n) + ' ' + esc(unitN(p, n)) + kgTxt(p, n); }, frD = function (d) { return String(d || '').split('-').reverse().join('/'); };
    r = r || { q: 0, vente: 0, champ: {}, first: '' };
    var ch = Object.keys(r.champ).filter(function (k) { return r.champ[k] > 0; }).sort(function (x, y) { return r.champ[y] - r.champ[x]; });
    return '<div class="item"><div class="grow"><b>' + (head ? esc(p.name) : 'Récolté depuis le début') + '</b><div class="small muted">' + (head ? 'Récolté depuis le début' + (r.first ? ', depuis le ' + frD(r.first) : '') : r.first ? 'depuis le ' + frD(r.first) : 'pas encore de récolte notée') + '</div></div><b>' + u(r.q) + '</b></div>' +
      ch.map(function (c) { return '<div class="item hv-c"><span class="grow small">' + (c ? '🌱 ' + esc(c) : 'Champ pas noté') + '</span><span class="small"><b>' + u(r.champ[c]) + '</b></span></div>'; }).join('') +
      (r.vente > 0 ? '<div class="item hv-c"><span class="grow small muted">Noté sans champ, d\'après les ventes ou les chargements (la récolte n\'avait pas été comptée)</span><span class="small">' + u(r.vente) + '</span></div>' : '') +
      (extra || []).filter(Boolean).map(function (x) { return '<div class="item hv-c"><span class="grow small">' + esc(x[0]) + '</span><span class="small"><b>' + u(x[1]) + '</b></span></div>'; }).join('');
  }
  /* Les récoltes de plusieurs produits : leurs mouvements et le stockage. */
  function harvLoad(pids, cb) {
    var a = A(), out = [], st = null, ch = []; for (var i = 0; i < pids.length; i += 10) ch.push(pids.slice(i, i + 10));
    Promise.all(ch.map(function (c) { return a.db.collection('stockMoves').where('productId', 'in', c).get().then(function (q) { q.forEach(function (d) { out.push(d.data()); }); }).catch(function () {}); })
      .concat([a.db.collection('cultures').where('kind', '==', 'stockage').get().then(function (q) { st = []; q.forEach(function (d) { st.push(d.data()); }); }).catch(function () {})]))
      .then(function () { cb(harvOf(out, st)); });
  }
  /* Les chargements d'un produit : ce qui est encore sur la route (pas vendu, pas perdu ni revenu) et ce qu'ils ont vendu (factures annulées à part). */
  /* Chargements de chaque produit (une seule lecture) : sur les chargements en cours pas encore vendus (road), vendu (sold), chargements pas encore reliés au stock (old).
     Utilisé par la page du produit (lotsOf) et par Notre production (lotsMap, 19/12/2026 : le détail des récoltes et des chargements s'affiche seulement là, plus sur la page Chargements). */
  function lotsMap(cb) {
    var a = A();
    a.db.collection('cultures').where('kind', '==', 'lot').get().then(function (q) {
      var L = [], O = {}; q.forEach(function (d) { var x = d.data(); if (!x.pid) return; if (!(x.stk && x.stk.on) && (x.vend || []).length) O[x.pid] = (O[x.pid] || 0) + 1; if (!x.aband) L.push(x); });
      var ids = []; L.forEach(function (x) { (x.ventes || []).forEach(function (v) { if (v.id && ids.indexOf(v.id) < 0) ids.push(v.id); }); });
      return Promise.all(ids.map(function (id) { return a.db.collection('sales').doc(id).get().then(function (d) { return d.exists && d.data().status === 'annulee' ? id : null; }).catch(function () { return null; }); })).then(function (xs) {
        var X = {}, M = {}; xs.forEach(function (id) { if (id) X[id] = 1; });
        var at = function (pid) { return M[pid] = M[pid] || { road: 0, sold: 0, n: 0, old: O[pid] || 0 }; };
        L.forEach(function (x) { var r = at(x.pid), s1 = 0, pl = 0; (x.ventes || []).forEach(function (v) { if (!X[v.id]) s1 += +v.q || 0; }); (x.pertes || []).forEach(function (z) { pl += +z.q || 0; }); r.sold = h3(r.sold + s1); r.n++; if (x.status !== 'fini') r.road = h3(r.road + Math.max(0, (+x.q || 0) - s1 - pl)); });
        Object.keys(O).forEach(at);
        cb(M);
      });
    }).catch(function () { cb(null); });
  }
  function lotsOf(pid, cb) { lotsMap(function (M) { cb(M ? (M[pid] || { road: 0, sold: 0, n: 0, old: 0 }) : null); }); }
  var MVL = { entree: 'Entrée', sortie: 'Sortie', correction: 'Correction', vente: 'Vente', retour: 'Retour', transfert: 'Transfert', import: 'Import' };
  var REASONS = {
    entree: ['Achat fournisseur', 'Retour client', 'Production (récolte, pêche)', 'Autre'],
    sortie: ['Casse ou perte', 'Usage atelier', 'Échantillon ou don', 'Péremption', 'Autre'],
    correction: ['Inventaire (comptage)', 'Erreur de saisie', 'Autre']
  };

  // ---------- Mouvement de stock (transaction : produit + mouvement + journal) ----------
  function moveSheet(p, type) {
    var a = A(), esc = a.esc;
    var site0 = st.site !== ALL ? st.site : (SITES[0] || 'Principal');
    var title = { entree: 'Entrée en stock', sortie: 'Sortie de stock', correction: 'Corriger le stock' }[type];
    a.sheet('<h2>' + title + '</h2><div class="muted small">' + esc(p.name) + '</div>' +
      (SITES.length > 1 ? '<label class="field"><span>Lieu</span><select class="input" id="mSite">' + SITES.map(function (s) { return '<option' + (s === site0 ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>' : '') +
      '<label class="field"><span>' + (type === 'correction' ? 'Quantité réelle comptée' : 'Quantité') + ' (' + esc(unitOf(p)) + ')</span><input class="input" id="mQty" type="number" inputmode="decimal" min="0" step="any"></label>' +
      '<div class="muted small" id="mNow"></div>' +
      '<label class="field"><span>Raison</span><select class="input" id="mWhy">' + REASONS[type].map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Précision (facultatif)</span><input class="input" id="mNote" maxlength="120" placeholder="Fournisseur, numéro de facture, remarque…"></label>' +
      '<div id="mErr" class="small" style="color:var(--orange)" hidden></div>' +
      '<button class="btn full" id="mGo">Enregistrer</button>',
      function (el, close) {
        var siteSel = el.querySelector('#mSite'), site = function () { return siteSel ? siteSel.value : site0; };
        var showNow = function () { var v = p.stock && typeof p.stock[site()] === 'number' ? p.stock[site()] : 0; el.querySelector('#mNow').textContent = 'Stock actuel à ' + site() + ' : ' + a.fmt(v) + ' ' + unitN(p, v); };
        showNow(); if (siteSel) siteSel.onchange = showNow;
        el.querySelector('#mGo').onclick = function () {
          var n = parseFloat(String(el.querySelector('#mQty').value).replace(',', '.')), err = el.querySelector('#mErr');
          var fail = function (m) { err.textContent = m; err.hidden = false; };
          if (!(n >= 0) || (type !== 'correction' && !(n > 0))) return fail('Écrivez une quantité valable.');
          var reason = el.querySelector('#mWhy').value + (el.querySelector('#mNote').value.trim() ? ' · ' + el.querySelector('#mNote').value.trim() : '');
          var btn = this; btn.disabled = true;
          applyMove(p.id, site(), type, n, reason).then(function (r) {
            close(); a.toast('Stock enregistré : ' + a.fmt(r.after) + ' ' + unitN(p, r.after));
          }).catch(function (e) { btn.disabled = false; fail(e && e.message === 'NEG' ? 'Le stock ne peut pas devenir négatif.' : 'Enregistrement refusé (' + (e.code || e.message || 'erreur') + ').'); });
        };
      });
  }
  /* Transfert d'un lieu à un autre : sort d'un lieu et entre dans l'autre d'un seul coup ; le stock total ne change pas. */
  function xferSheet(p) {
    var a = A(), esc = a.esc, q = function (s) { return p.stock && typeof p.stock[s] === 'number' ? p.stock[s] : 0; };
    var from0 = SITES.slice().sort(function (x, y) { return q(y) - q(x); })[0], to0 = SITES.filter(function (s) { return s !== from0; })[0];
    var opts = function (sel) { return SITES.map(function (s) { return '<option' + (s === sel ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join(''); };
    a.sheet('<h2>Transférer vers un autre lieu</h2><div class="muted small">' + esc(p.name) + '</div>' +
      '<label class="field"><span>Du lieu</span><select class="input" id="xF">' + opts(from0) + '</select></label><label class="field"><span>Vers le lieu</span><select class="input" id="xT">' + opts(to0) + '</select></label>' +
      '<label class="field"><span>Quantité (' + esc(unitOf(p)) + ')</span><input class="input" id="xQ" type="number" inputmode="decimal" min="0" step="any"></label>' +
      '<label class="field"><span>Précision (facultatif)</span><input class="input" id="xN" maxlength="100" placeholder="Qui transporte, remarque…"></label>' +
      '<div class="card list" id="xP"></div><div id="xE" class="small" style="color:var(--orange)" hidden></div><button class="btn full" id="xGo" style="margin-top:10px">Enregistrer le transfert</button>',
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, n = function () { return parseFloat(String($('xQ').value).replace(',', '.')) || 0; };
        var show = function () { var f = $('xF').value, t = $('xT').value, v = n(); $('xP').innerHTML = [[f, -v], [t, v]].map(function (r) { return '<div class="item"><span class="grow">' + esc(r[0]) + '<div class="small muted">avant : ' + a.fmt(q(r[0])) + '</div></span><b>après : ' + a.fmt(Math.round((q(r[0]) + r[1]) * 1000) / 1000) + '</b></div>'; }).join(''); };
        $('xF').onchange = $('xT').onchange = $('xQ').oninput = show; show();
        $('xGo').onclick = function () {
          var f = $('xF').value, t = $('xT').value, v = n(), err = $('xE'), fail = function (m) { err.textContent = m; err.hidden = false; };
          if (f === t) return fail('Choisissez deux lieux différents.'); if (!(v > 0)) return fail('Écrivez une quantité valable.');
          var btn = this, note = $('xN').value.trim().slice(0, 100), ref = a.db.collection('products').doc(p.id), m1 = a.db.collection('stockMoves').doc(), m2 = a.db.collection('stockMoves').doc(), out = {};
          btn.disabled = true;
          a.db.runTransaction(function (tx) {
            return tx.get(ref).then(function (d) {
              if (!d.exists) throw new Error('Produit introuvable');
              var x = d.data(), stock = Object.assign({}, x.stock || {}), bf = typeof stock[f] === 'number' ? stock[f] : 0, bt = typeof stock[t] === 'number' ? stock[t] : 0;
              if (bf - v < 0) throw new Error('NEG');
              stock[f] = Math.round((bf - v) * 1000) / 1000; stock[t] = Math.round((bt + v) * 1000) / 1000;
              var total = Object.keys(stock).reduce(function (s, k) { return s + (+stock[k] || 0); }, 0);
              tx.update(ref, { stock: stock, qty: total, inStock: total > 0, updatedAt: Date.now(), updatedBy: a.S.tag });
              var base = { productId: p.id, name: String(x.name || '').slice(0, 120), type: 'transfert', by: a.S.email, byName: a.myName(), at: a.TS() };
              tx.set(m1, Object.assign({ site: f, delta: -v, after: stock[f], reason: ('Transfert vers ' + t + (note ? ' · ' + note : '')).slice(0, 160) }, base));
              tx.set(m2, Object.assign({ site: t, delta: v, after: stock[t], reason: ('Transfert depuis ' + f + (note ? ' · ' + note : '')).slice(0, 160) }, base));
              out = { name: x.name };
            });
          }).then(function () { a.log('stock', a.myName() + ' : transfert de ' + a.fmt(v) + ' « ' + out.name + ' » de ' + f + ' vers ' + t + (note ? ' (' + note + ')' : '')); close(); a.toast('Transfert enregistré'); })
            .catch(function (e) { btn.disabled = false; fail(e && e.message === 'NEG' ? 'Il n\'y a pas assez de stock à ' + f + '.' : 'Enregistrement refusé (' + (e.code || e.message || 'erreur') + ').'); });
        };
      });
  }
  /* Lieux du stock (gérant) : créer, fermer, rouvrir. On ne ferme un lieu que vide : il faut d'abord tout transférer.
     Les lieux fermés restent dans l'historique (mouvements, ventes) mais ne sont plus proposés. */
  function siteList() {
    var L = window.SU_SITES_ALL;
    if (Array.isArray(L) && L.length) return L.map(function (x) { return Object.assign({}, x); });
    return SITES.map(function (n) { return { name: n, closed: false }; });
  }
  function saveSites(L) { var a = A(); return a.db.collection('settings').doc('sites').set({ list: L, updatedAt: Date.now(), updatedBy: a.S.tag }); }
  function siteCounts() {
    return A().db.collection('products').get().then(function (q) {
      var C = {}; q.forEach(function (d) { var x = d.data(), s = x.stock || {}; Object.keys(s).forEach(function (k) { var v = +s[k] || 0; if (v > 0) { var c = C[k] = C[k] || { n: 0, q: 0, items: [] }; c.n++; c.q += v; c.items.push({ id: d.id, name: x.name || '', v: v }); } }); });
      return C;
    });
  }
  function sitesSheet() {
    var a = A(), esc = a.esc;
    a.sheet('<h2>Lieux du stock</h2><div class="muted small">Magasin, dépôt, ferme… Pour fermer un lieu, il faut d\'abord transférer tout son stock vers un autre lieu.</div><div class="card list" id="lsL"><div class="empty">Calcul du stock de chaque lieu…</div></div>' +
      '<div class="card"><div class="card-h">Nouveau lieu</div><div class="row" style="gap:8px"><input class="input grow" id="lsN" maxlength="40" placeholder="ex. Dépôt Rufisque"><button class="btn" id="lsAdd">Créer</button></div><div id="lsE" class="small" style="color:var(--orange)" hidden></div></div>',
      function (el, close) {
        var L = siteList(), C = {};
        var draw = function () {
          el.querySelector('#lsL').innerHTML = L.map(function (x, i) {
            var c = C[x.name] || { n: 0, q: 0 };
            return '<div class="item"><div class="grow"><b>' + esc(x.name) + '</b>' + (x.closed ? ' <span class="badge grey">fermé</span>' : '') + '<div class="small muted">' + (c.n ? a.fmt(c.n) + ' produit' + (c.n > 1 ? 's' : '') + ' · ' + a.fmt(Math.round(c.q)) + ' unités' : 'vide') + '</div></div>' +
              (x.closed ? '<button class="btn sm ghost" data-re="' + i + '">Rouvrir</button>' : '<button class="btn sm ghost" data-cl="' + i + '">Fermer</button>') + '</div>';
          }).join('');
        };
        var refresh = function () { return siteCounts().then(function (x) { C = x; draw(); }); };
        draw(); refresh().catch(function () {});
        var err = function (m) { var e = el.querySelector('#lsE'); e.textContent = m; e.hidden = !m; };
        el.querySelector('#lsAdd').onclick = function () {
          var n = el.querySelector('#lsN').value.trim().replace(/\s+/g, ' ');
          if (n.length < 2) return err('Écrivez le nom du lieu.');
          if (/^tous/i.test(n) || /[.\/\[\]*`~]/.test(n)) return err('Ce nom n\'est pas possible. Évitez les signes . / [ ] *');
          var same = L.filter(function (x) { return x.name.toLowerCase() === n.toLowerCase(); })[0];
          if (same) return err(same.closed ? 'Ce lieu existe déjà (fermé) : touchez « Rouvrir ».' : 'Ce lieu existe déjà.');
          var b = this; b.disabled = true; err('');
          var N = L.concat([{ name: n, closed: false, createdAt: Date.now(), createdBy: a.S.tag }]);
          saveSites(N).then(function () { L = N; draw(); el.querySelector('#lsN').value = ''; b.disabled = false; a.log('stock', a.myName() + ' a créé le lieu de stock « ' + n + ' »'); a.toast('Lieu créé'); })
            .catch(function (e) { b.disabled = false; err('Refusé (' + (e.code || 'erreur') + ')'); });
        };
        el.querySelector('#lsL').onclick = function (e) {
          var r = e.target.closest('[data-re]'), c = e.target.closest('[data-cl]');
          if (r) { var i = +r.dataset.re, N = L.slice(); N[i] = Object.assign({}, N[i], { closed: false, reopenedAt: Date.now(), reopenedBy: a.S.email }); r.disabled = true;
            saveSites(N).then(function () { L = N; draw(); a.log('stock', a.myName() + ' a rouvert le lieu de stock « ' + N[i].name + ' »'); a.toast('Lieu rouvert'); }).catch(function () { r.disabled = false; a.toast('Refusé'); }); return; }
          if (c) closeSite(L[+c.dataset.cl].name, function () { close(); }); /* par-dessus (règle du Retour, v956) : le Retour ramène à la liste des lieux ; le lieu fermé, elle se ferme */
        };
      });
  }
  function closeSite(name, done) {
    var a = A(), esc = a.esc;
    var others = siteList().filter(function (x) { return !x.closed && x.name !== name; }).map(function (x) { return x.name; });
    a.sheet('<h2>Fermer « ' + esc(name) + ' »</h2><div id="csB"><div class="empty">Vérification…</div></div>', function (el, close) {
      var box = el.querySelector('#csB');
      Promise.all([siteCounts(), a.db.collection('staff').where('site', '==', name).get()]).then(function (r) {
        var c = r[0][name] || { n: 0, q: 0, items: [] }, staff = []; r[1].forEach(function (d) { var x = d.data(); if (x.active !== false) staff.push(x.name || x.email); });
        if (c.n) {
          if (!others.length) { box.innerHTML = '<div class="note warn">Il reste du stock ici et il n\'y a aucun autre lieu ouvert. Créez d\'abord le lieu qui va le recevoir.</div>'; return; }
          box.innerHTML = '<div class="note warn">Ce lieu n\'est pas vide : <b>' + a.fmt(c.n) + ' produit' + (c.n > 1 ? 's' : '') + '</b> (' + a.fmt(Math.round(c.q)) + ' unités). Il faut d\'abord tout transférer.</div>' +
            '<div class="card list">' + c.items.slice(0, 8).map(function (x) { return '<div class="item"><span class="grow ellipsis">' + esc(x.name) + '</span><b>' + a.fmt(x.v) + '</b></div>'; }).join('') + (c.n > 8 ? '<div class="item small muted">… et ' + a.fmt(c.n - 8) + ' autres</div>' : '') + '</div>' +
            '<label class="field"><span>Tout transférer vers</span><select class="input" id="csT">' + others.map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select></label>' +
            '<button class="btn full" id="csGo">Tout transférer</button><div class="small muted" id="csP" style="margin-top:6px"></div>';
          el.querySelector('#csGo').onclick = function () {
            var b = this, to = el.querySelector('#csT').value; b.disabled = true;
            moveAll(name, to, function (d, t) { el.querySelector('#csP').textContent = 'Transfert : ' + a.fmt(d) + ' / ' + a.fmt(t) + ' produits…'; })
              .then(function (n) { a.log('stock', a.myName() + ' : tout le stock de « ' + name + ' » transféré vers « ' + to + ' » (' + a.fmt(n) + ' produits) avant fermeture'); close(); a.toast('Stock transféré'); closeSite(name, done); })
              .catch(function (e) { b.disabled = false; el.querySelector('#csP').textContent = 'Arrêté (' + (e.code || e.message || 'erreur') + '). Touchez encore pour finir : ce qui est fait reste fait.'; });
          };
          return;
        }
        if (staff.length) { box.innerHTML = '<div class="note warn">Le stock est vide, mais ces employés travaillent encore ici : <b>' + esc(staff.join(', ')) + '</b>. Changez leur lieu de travail dans Équipe, puis fermez.</div>'; return; }
        box.innerHTML = '<div class="note">Le lieu est vide. Une fois fermé, il n\'est plus proposé (comptoir, achats, transferts). L\'historique reste. Vous pourrez le rouvrir.</div><button class="btn full" id="csOk">Fermer le lieu</button>';
        el.querySelector('#csOk').onclick = function () {
          var b = this; b.disabled = true;
          var N = siteList().map(function (x) { return x.name === name ? Object.assign({}, x, { closed: true, closedAt: Date.now(), closedBy: a.S.email }) : x; });
          saveSites(N).then(function () { a.log('stock', a.myName() + ' a fermé le lieu de stock « ' + name + ' » (vide)'); close(); a.toast('Lieu fermé'); if (done) done(); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      }).catch(function () { box.innerHTML = '<div class="empty">Vérification impossible pour le moment.</div>'; });
    });
  }
  /* Tout le stock d'un lieu vers un autre : quantités relues juste avant, deux mouvements par produit (sortie et entrée). */
  function moveAll(from, to, prog) {
    var a = A(), db = a.db, inc = firebase.firestore.FieldValue.increment, FP = firebase.firestore.FieldPath;
    return siteCounts().then(function (C) {
      var items = (C[from] || { items: [] }).items, done = 0, chunks = [];
      for (var i = 0; i < items.length; i += 120) chunks.push(items.slice(i, i + 120));
      return chunks.reduce(function (p, ch) {
        return p.then(function () {
          var b = db.batch();
          ch.forEach(function (x) {
            b.update(db.collection('products').doc(x.id), new FP('stock', from), inc(-x.v), new FP('stock', to), inc(x.v), 'updatedAt', Date.now(), 'updatedBy', a.S.tag);
            var base = { productId: x.id, name: String(x.name).slice(0, 120), type: 'transfert', by: a.S.email, byName: a.myName(), at: a.TS() };
            b.set(db.collection('stockMoves').doc(), Object.assign({ site: from, delta: -x.v, after: 0, reason: 'Transfert vers ' + to + ' · fermeture du lieu' }, base));
            b.set(db.collection('stockMoves').doc(), Object.assign({ site: to, delta: x.v, reason: 'Transfert depuis ' + from + ' · fermeture du lieu' }, base));
          });
          return b.commit().then(function () { done += ch.length; if (prog) prog(done, items.length); });
        });
      }, Promise.resolve()).then(function () { return items.length; });
    });
  }
  /* Utilisé aussi par la caisse et les commandes. delta > 0 entre, < 0 sort ; correction = quantité absolue. */
  function applyMove(productId, site, type, n, reason, extra) {
    /* Main d'œuvre, diagnostic, services : pas de produit en stock, rien à bouger. */
    if (!productId) return Promise.resolve();
    var a = A(), ref = a.db.collection('products').doc(productId), mref = a.db.collection('stockMoves').doc();
    var out = {};
    return a.db.runTransaction(function (tx) {
      return tx.get(ref).then(function (d) {
        if (!d.exists) throw new Error('Produit introuvable');
        var p = d.data(), stock = Object.assign({}, p.stock || {}), before = typeof stock[site] === 'number' ? stock[site] : 0;
        var after = type === 'correction' ? n : (type === 'sortie' || type === 'vente' ? before - n : before + n);
        if (after < 0) throw new Error('NEG');
        stock[site] = Math.round(after * 1000) / 1000;
        var total = Object.keys(stock).reduce(function (s, k) { return s + (+stock[k] || 0); }, 0);
        tx.update(ref, { stock: stock, qty: total, inStock: total > 0, updatedAt: Date.now(), updatedBy: a.S.tag });
        var m = { productId: productId, name: String(p.name || '').slice(0, 120), site: site, type: type, delta: Math.round((after - before) * 1000) / 1000, after: stock[site], reason: String(reason || '').slice(0, 160), by: a.S.email, byName: a.myName(), at: a.TS() };
        if (extra) m.doc = String(extra).slice(0, 40);
        tx.set(mref, m);
        out = { after: stock[site], name: p.name, delta: m.delta };
      });
    }).then(function () {
      if (type !== 'vente') a.log(type === 'correction' ? 'stock' : 'stock', a.myName() + ' : ' + (MVL[type] || type).toLowerCase() + ' ' + (out.delta > 0 ? '+' : '') + a.fmt(out.delta) + ' « ' + out.name + ' » (' + site + ', ' + reason + ')');
      return out;
    });
  }
  window.SU_SCAN = function (cb) { scan(cb); };
  window.SU_STOCK = { needFr: needFr, wasFilled: function (id) { return !!FILLED[id]; }, autoVis: autoVis, visTxt: visTxt, refTxt: refTxt, refHTML: refHTML, akaOf: akaOf, origName: origName, origSwap: origSwap, catLab: catLab, cropT: cropT, harvOf: harvOf, harvFix: harvFix, harvBlock: harvBlock, harvLoad: harvLoad, lotsOf: lotsOf, lotsMap: lotsMap, stockValue: stockValue, pickRow: pickRow, fillOne: fillOne, needFill: needFill, applyMove: applyMove, unitN: unitN, sacKg: sacKg, kgTxt: kgTxt, watchProducts: watchProducts, catOf: catOf, unitOf: unitOf, qtyAt: qtyAt, thumb: thumb, stockBadge: stockBadge, SITES: SITES, sitesSheet: function () { sitesSheet(); }, addBtn: function (i, d, m) { return addBtn(i, d, m); }, addSheet: function (o) { editSheet(null, o || {}); }, editSheet: function (p, o) { editSheet(p, o || {}); }, canCost: function () { return canCost(); }, costOf: function (id) { return ((cache.priv || {})[id] || {}).cost || 0; }, minOf: minOf, pxGate: pxGate, nextRef: nextRef, placeOf: placeOf, placeHTML: placeHTML, placeTxt: placeTxt, placeLine: placeLine, refSheet: function (p, d) { refSheet(p, d); }, labelPrint: function (p, n) { labelPrint(p, n); }, refShow: refShow, refHit: refHit, dupGroups: dupGroups, placeFind: placeFind, photosToCloud: photosToCloud, shoot: shoot, isData: isData, hasPhoto: function (p) { return !!(p && (p.photo || (p.photos || []).length)); }, placeVague: placeVague, mergeSheet: function (g, d) { mergeSheet(g, d); }, fixKit: fixKit, fixTest: fixTest };


  // ---------- Ajouter / modifier un produit ----------
  function editSheet(p, opt) {
    opt = opt || {};
    var a = A(), esc = a.esc, isNew = !p; var fc = FC[st.filter]; /* onglet « Pépinière » de Produits, ou de Nouvelle vente (opt.pep) */ var pep0 = isNew && (opt.pep || (!opt.agro && fc === 'pep')); if (fc === 'pep') fc = 'legumes'; if (opt.agro) fc = opt.cat || 'agro'; if (pep0) fc = 'legumes'; p = p || (opt.own ? { name: opt.name || '', cat: 'agro', unit: 'kg', visible: true, own: true } : { name: opt.name || '', cat: fc || (a.can(['magasinier']) ? 'bmw' : 'agro'), unit: (fc || !a.can(['magasinier'])) ? 'kg' : 'piece', visible: true }); if (isNew && opt.ref && !p.ref) p.ref = opt.ref; if (isNew && opt.refFrey && !p.refFrey) p.refFrey = opt.refFrey; if (isNew && opt.place && !p.place) p.place = opt.place;
    /* Notre production (fruits, légumes, poissons) : pas de fournisseur ni de prix d'achat ; vendue par Saloum Univers Services Groupe, sans TVA. */
    var own = !!p.own;
    var priv = cache.priv[p.id] || {};
    var photos = (p.photos && p.photos.length ? p.photos.slice() : (p.photo ? [p.photo] : []));
    if (pep0) { p.pep = 'legumes'; p.unit = 'plant'; }
    /* Qui ne crée que des produits agro (v975) : Elhadji (rôle agro) et Cheikh (lecture + agro) ; et tout le monde pendant une vente « Saloum Agro » (opt.agro). */
    var agw = isNew && !own && (opt.agro || (a.S.ro ? a.S.agroRw : !a.S.owner && a.can(['agro']))); if (agw && !SU_IS_AGRO(p.cat)) { p.cat = 'agro'; p.unit = 'kg'; }
    var cats = CATS.filter(function (c) { return own || agw ? SU_IS_AGRO(c.id) : canEdit(c.id) && (!isNew || !FC[st.filter] || SU_IS_AGRO(c.id)) && (!isNew || st.filter !== 'auto' || c.id === 'bmw'); });
    /* Un véhicule a sa propre fiche (achat, frais, vente, bénéfice) : la choisir ici ouvre « Nouveau véhicule à revendre » par-dessus (v1063). */
    var vhOk = isNew && !own && !agw && !opt.done && !a.S.ro && window.SU_RESALE && window.SU_RESALE.add && (a.S.owner || a.can(['comptable']));
    a.sheet('<h2>' + (own ? (isNew ? 'Nouveau produit de notre production' : 'Modifier notre produit') : isNew ? 'Nouveau produit' : 'Modifier le produit') + '</h2>' +
      (own ? '<div class="note">Notre propre production : pas de prix d\'achat. Vendu par Saloum Univers Services Groupe, sans TVA.</div>' : '') +
      /* Une seule photo de l'étiquette remplit la fiche (demande du propriétaire, 08/12/2026) : nom, référence, marque, catégorie, place exacte (cherchée chez BMW) et photo. */
      (own || a.S.ro ? '' : '<div class="lab-auto"><button type="button" class="btn" id="eLab">' + a.I.camera + ' Photo de l\'étiquette</button><div class="small"><b>Tout se remplit :</b> nom, référence, marque, place dans la voiture et photo. Il reste les prix.</div><div class="small" id="eLabI" hidden></div></div>') +
      '<label class="field"><span>Nom du produit</span><input class="input" id="eName" maxlength="120" placeholder="' + (p.pep ? 'ex. tomate, manguier greffé' : '') + '" value="' + esc(p.name || '') + '"></label>' +
      /* Place dans la voiture : vide = trouvée toute seule (groupe BMW de la référence, ou le nom). */
      /* Seulement pour les pièces auto : jamais sur un fruit, un légume, une céréale ou un poisson (15/12/2026). */
      '<label class="field" id="ePlaceL"' + (SU_IS_AGRO(p.cat) ? ' style="display:none"' : '') + '><span>Place dans la voiture</span><input class="input" id="ePlace" maxlength="80" placeholder="' + esc(placeOf(Object.assign({}, p, { place: '' })).t || 'ex. porte avant droite, sous le capot') + '" value="' + esc(p.place || '') + '"></label>' +
      '<div class="grid2f"><label class="field"><span>Catégorie</span><select class="input" id="eCat">' + cats.map(function (c) { return '<option value="' + c.id + '"' + (c.id === p.cat && !p.pep ? ' selected' : '') + '>' + esc(c.label) + '</option>'; }).join('') +
        /* Pépinière : trois choix de plus, avec les catégories agro (v975). */
        (cats.some(function (c) { return SU_IS_AGRO(c.id); }) ? PEPS.map(function (x) { return '<option value="pep:' + x.id + '"' + (p.pep && pepOf(p).id === x.id ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') : '') + (vhOk ? '<option value="vehicule">Véhicule à revendre</option>' : '') + '</select></label>' +
      '<label class="field"><span>Vendu par</span><select class="input" id="eUnit">' + Object.keys(UNITS).map(function (k) { return '<option value="' + k + '"' + (k === (p.unit || 'piece') ? ' selected' : '') + '>' + UNITS[k] + '</option>'; }).join('') + '</select></label></div>' +
      /* Notre production, choisie en créant le produit (v975) : pas de prix d'achat, et il se vend même sans stock compté. */
      (isNew && !own ? '<label class="row" id="eOwnL" style="gap:8px;align-items:flex-start' + (SU_IS_AGRO(p.cat) ? '' : ';display:none') + '"><input type="checkbox" id="eOwn"' + (opt.agro || p.pep ? ' checked' : '') + ' style="width:20px;height:20px;flex:none;accent-color:var(--vert)"><div><b>C\'est notre production</b><div class="small muted">Pas de prix d\'achat ; il se vend même si le stock n\'est pas compté. Décochez si nous l\'avons acheté pour le revendre.</div></div></label>' : '') +
      /* Vendu au sac : le poids d'un sac, et le prix du kilo si on le connaît ; le prix du sac et les kilos se calculent tout seuls (15/12/2026). */
      '<div id="eSacB"' + (p.unit === 'sac' ? '' : ' style="display:none"') + '><div class="grid2f"><label class="field"><span>Poids d\'un sac (kg)</span><input class="input" id="eSac" type="number" inputmode="decimal" min="0" step="any" placeholder="ex. 50" value="' + (+p.sacKg > 0 ? +p.sacKg : '') + '"></label>' +
      '<label class="field"><span>Prix du kg (F)</span><input class="input" id="eKgP" type="number" inputmode="decimal" min="0" step="any" placeholder="le prix du sac se calcule" value="' + (+p.sacKg > 0 && p.price > 0 ? Math.round(p.price / p.sacKg * 100) / 100 : '') + '"></label></div><div class="small muted" id="eSacI"></div></div><div class="small muted" id="eUniI" style="display:none"></div>' +
      /* Le rayon se donne dans le menu Rayons (bouton « Ajouter une pièce à ce rayon »). */
      /* Référence d'origine (demande du propriétaire, 07/12/2026) : scanner le code-barres de l'étiquette, ou la photographier (l'assistant lit le numéro).
         Laissée vide : le numéro écrit dans le nom, sinon une référence à nous (SA-00001, AG-00001), donnée à l'enregistrement. */
      '<div class="grid2f"><label class="field"><span id="eRefT">' + (p.cat === 'bmw' ? 'Référence d\'origine (BMW)' : 'Référence d\'origine') + '</span><div class="row"><input class="input" id="eRef" maxlength="60" placeholder="vide = donnée toute seule" value="' + esc(p.ref || '') + '">' +
        ('BarcodeDetector' in window ? '<button class="icon-btn" type="button" id="eRScan" aria-label="Scanner la référence" title="Scanner le code-barres de l\'étiquette">' + SCAN + '</button>' : '') +
        '<button class="icon-btn" type="button" id="eRPh" aria-label="Photo de l\'étiquette" title="Photographier l\'étiquette : l\'assistant lit la référence">' + a.I.camera + '</button></div><div class="small muted" id="eRInfo"></div></label>' +
      '<label class="field"><span>Code-barres</span><div class="row"><input class="input" id="eBar" maxlength="40" inputmode="numeric" value="' + esc(p.barcode || '') + '">' + ('BarcodeDetector' in window ? '<button class="icon-btn" type="button" id="eScan" aria-label="Scanner">' + SCAN + '</button>' : '') + '</div></label></div>' +
      '<div class="grid2f"><label class="field"><span id="ePriceT">' + (p.unit === 'sac' ? 'Prix de vente du sac (F)' : 'Prix de vente (F)') + '</span><input class="input" id="ePrice" type="number" inputmode="numeric" min="0" value="' + (p.price || '') + '"></label>' +
      '<label class="field"><span>Prix promo (F, facultatif)</span><input class="input" id="ePromo" type="number" inputmode="numeric" min="0" value="' + (p.promo || '') + '"></label></div>' +
      /* Prix en gros (demande du propriétaire, 07/12/2026) : le plus bas prix permis quand un client demande une réduction. Privé comme le prix d'achat. */
      (canCost() ? '<label class="field"><span>Prix en gros (F) · minimum permis · privé</span><input class="input" id="eGros" type="number" inputmode="numeric" min="0" value="' + (priv.gros || '') + '"></label>' : '') +
      '<div class="grid2f">' + (canCost() && !own ? '<label class="field" id="eCostL"><span>Prix d\'achat (F) · privé</span><input class="input" id="eCost" type="number" inputmode="numeric" min="0" value="' + (priv.cost || (isNew && opt.cost) || '') + '"></label>' : '') +
      '<label class="field"><span>Seuil d\'alerte</span><input class="input" id="eAlert" type="number" inputmode="numeric" min="0" value="' + alertOf(p) + '"></label></div>' +
      '<div id="eAuto"' + (p.cat === 'bmw' ? '' : ' hidden') + '>' +
      /* 2e case (Cheikh, 26/12/2026, v1014) : la référence FREY ; la pièce se trouve en écrivant l'une ou l'autre. */
      '<label class="field"><span>Référence FREY</span><input class="input" id="eRefF" maxlength="40" autocomplete="off" placeholder="vide si la pièce n\'est pas chez FREY" value="' + esc(p.refFrey || '') + '"></label>' +
      /* Le nom BMW en français (v1016), montré dans « Aussi appelée » ; « traduit » = pas encore vérifié mot pour mot chez BMW. */
      '<label class="field"><span>Nom BMW en français</span><input class="input" id="eBmwFr" maxlength="90" autocomplete="off" placeholder="le nom d\'origine de la pièce" value="' + esc(p.bmwFr || '') + '"></label>' +
      '<p class="small" style="margin:-4px 0 8px">' + (p.bmwFr && p.bmwFrSrc === 'traduit' ? '<span class="muted">Ce nom est traduit du catalogue, pas encore vérifié chez BMW. </span>' : p.bmwFr && p.bmwFrSrc === 'bmw' && p.bmwFrWhy ? '<span class="muted">Nom lu chez BMW par l\'assistant (' + esc(p.bmwFrWhy) + '). </span>' : '') + '<a href="#" id="eBmwSee" style="color:var(--vert);font-weight:600">Voir le nom de cette référence chez BMW ›</a></p>' +
      (p.nameOwn ? '<label class="field"><span>Aussi appelée (votre nom)</span><input class="input" id="eOwn" maxlength="120" autocomplete="off" value="' + esc(p.nameOwn) + '"></label><p class="small muted" style="margin:-4px 0 8px">Votre nom reste dans le logiciel seulement : il n\'est ni sur les factures ni sur la boutique. On trouve la pièce en écrivant l\'un ou l\'autre nom.</p>'
        : p.id ? '<p class="small muted" style="margin:-4px 0 8px">Le nom BMW écrit ici prend la place du nom de la fiche (factures, boutique) ; votre nom passe dans « Aussi appelée » et reste dans le logiciel.</p>' : '') +
      '<div class="grid2f"><label class="field"><span>État</span><select class="input" id="eCond">' + Object.keys(COND).map(function (k) { return '<option value="' + k + '"' + (k === p.cond ? ' selected' : '') + '>' + COND[k] + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Garantie</span><input class="input" id="eWar" maxlength="60" placeholder="ex. 3 mois" value="' + esc(p.warranty || '') + '"></label></div>' +
      '<label class="field"><span>Marque de la pièce</span><input class="input" id="ePB" list="ePBL" maxlength="40" placeholder="ex. BMW, Bosch, Febi, Lemförder…" value="' + esc(p.partBrand || '') + '"><datalist id="ePBL">' + PBRANDS.map(function (b) { return '<option value="' + esc(b) + '">'; }).join('') + '</datalist></label>' +
      '<label class="field"><span>Véhicules compatibles (séparés par des virgules)</span><input class="input" id="eModels" maxlength="300" placeholder="Série 3, X5, Toyota Corolla…" value="' + esc((p.models || []).join(', ')) + '"></label></div>' +
      '<label class="field"><span>Description (facultatif)</span><textarea class="input" id="eDesc" rows="3" maxlength="1500" style="height:auto;padding:10px 12px">' + esc(p.desc || '') + '</textarea></label>' +
      '<div class="field"><span>Photos (4 au maximum)</span><div class="photos" id="ePh"></div><label class="btn ghost" style="width:max-content">Ajouter des photos<input type="file" id="eFile" accept="image/*" multiple hidden></label></div>' +
      '<label class="row" style="gap:8px"><input type="checkbox" id="eVis"' + (p.visible === false && p.autoVis !== true ? '' : ' checked') + ' style="width:20px;height:20px;accent-color:var(--vert)"> Afficher sur la boutique en ligne</label>' +
      (p.autoVis === true ? '<div class="small muted" style="margin:2px 0 10px 28px">Cette pièce est cachée tant qu\'elle n\'a pas de prix. Dès que vous mettez un prix de vente, elle s\'affiche toute seule sur la boutique. Décochez la case pour la garder cachée.</div>' : '') +
      (opt.noQty ? '<div class="note small">La quantité s\'écrit dans la fenêtre d\'avant, pas ici.</div>' : isNew ? '<div class="grid2f"><label class="field"><span>Stock de départ</span><input class="input" id="eQty" type="number" inputmode="decimal" min="0" step="any" placeholder="0"></label>' +
        (SITES.length > 1 ? '<label class="field"><span>Lieu</span><select class="input" id="eSite">' + SITES.map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select></label>' : '') + '</div>' : '') +
      '<div id="eErr" class="small" style="color:var(--orange)" hidden></div>' +
      '<button class="btn full" id="eGo">' + (isNew ? 'Créer le produit' : 'Enregistrer') + '</button>' +
      (!isNew && a.S.owner ? '<button class="btn danger full" id="eDel">Supprimer le produit</button>' : ''),
      function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); };
        var drawPh = function () {
          $('ePh').innerHTML = photos.map(function (src, i) { return '<span class="ph-item"><img src="' + esc(src) + '" alt=""><button type="button" class="icon-btn btn-retirer" data-rm="' + i + '" aria-label="Retirer la photo">Retirer</button></span>'; }).join('') || '<span class="muted small">Aucune photo.</span>';
        };
        drawPh();
        $('ePh').onclick = function (e) { var b = e.target.closest('[data-rm]'); if (b) { photos.splice(+b.dataset.rm, 1); drawPh(); } };
        $('eFile').onchange = function () { [].slice.call(this.files, 0, Math.max(0, 4 - photos.length)).forEach(function (f) { shrink(f, function (d) { if (photos.length < 4) { photos.push(d); drawPh(); } }, 3840, 0.9); }); this.value = ''; }; /* photos en pleine qualité (jusqu'à 3840 px), gardées chez Cloudflare à l'enregistrement */
        /* Catégorie choisie : une vraie catégorie, ou « pep:… » = un plant de pépinière (sa catégorie agro + la marque pep). */
        var pepV = function () { var v = $('eCat').value; return v.indexOf('pep:') === 0 ? v.slice(4) : ''; }, catV = function () { var x = pepV(); return x ? pepOf({ pep: x }).cat : $('eCat').value; };
        var isOwn = function () { return own || !!($('eOwn') && $('eOwn').checked && SU_IS_AGRO(catV())); }, uSet = !isNew, oSet = false, nSet = false;
        var ownLook = function () { var c = $('eCostL'), L = $('eLab') && $('eLab').parentNode; if (c) c.style.display = isOwn() ? 'none' : ''; if (L) L.style.display = SU_IS_AGRO(catV()) ? 'none' : ''; };
        /* « Tomate » en pépinière devient « Plant de tomate » (jamais confondu avec la tomate) ; remis autrement à la main, on n'y touche plus. */
        var pepName = function () { var e = $('eName'), n = e.value.trim(), t; if (!pepV() || nSet || !isNew || n.length < 2) return; t = window.SU_PEP_NOM(n); if (t !== n) { e.value = t; nSet = true; } };
        var catLook = function (first) {
          var c = catV(), pv = pepV(); $('eAuto').hidden = c !== 'bmw'; if ($('eRefT')) $('eRefT').textContent = c === 'bmw' ? 'Référence d\'origine (BMW)' : 'Référence d\'origine'; $('ePlaceL').style.display = SU_IS_AGRO(c) ? 'none' : ''; $('eName').placeholder = pv ? 'ex. tomate, manguier greffé' : '';
          if (isNew && !first && !uSet) { var u = $('eUnit'), w = pv ? 'plant' : u.value === 'plant' ? (SU_IS_AGRO(c) ? 'kg' : 'piece') : u.value; if (w !== u.value) { u.value = w; sacSync('unit'); } }
          if ($('eOwnL')) { $('eOwnL').style.display = SU_IS_AGRO(c) ? '' : 'none'; if (!first && !oSet) $('eOwn').checked = !!(opt.agro || pv); }
          pepName(); ownLook(); uniLook();
        };
        var cat1 = $('eCat').value;
        $('eCat').onchange = function () { if (this.value === 'vehicule') { this.value = cat1; window.SU_RESALE.add({ name: $('eName').value.trim(), done: close }); return; } cat1 = this.value; catLook(false); }; $('eName').addEventListener('change', pepName); if ($('eOwn')) $('eOwn').onchange = function () { oSet = true; ownLook(); };
        /* Sac : poids du sac × prix du kg = prix du sac (et l'inverse), montré tout de suite. */
        /* Pépinière vendue par ligne (v1022) : sous « Vendu par », un mot dit ce qu'est une ligne (un rang de plants), et le rappelle pour un plant. */
        var uniLook = function () { var uI = $('eUniI'), uv = $('eUnit').value; if (!uI) return; uI.textContent = uv === 'ligne' ? 'Vendu par ligne : une ligne est un rang de plants de la pépinière. Le prix écrit est celui d\'une ligne.' : pepV() && uv === 'plant' ? 'Pépinière : si ces plants se vendent par ligne (un rang), choisissez « ligne » dans « Vendu par ».' : ''; uI.style.display = uI.textContent ? '' : 'none'; };
        var sacNum = function () { return $('eUnit').value === 'sac' ? Math.round((parseFloat(String($('eSac').value).replace(',', '.')) || 0) * 1000) / 1000 : 0; };
        var sacSync = function (from) {
          var isSac = $('eUnit').value === 'sac', kg = sacNum(), kp = parseFloat(String($('eKgP').value).replace(',', '.')) || 0, pr = +$('ePrice').value || 0;
          $('eSacB').style.display = isSac ? '' : 'none'; $('ePriceT').textContent = isSac ? 'Prix de vente du sac (F)' : $('eUnit').value === 'ligne' ? 'Prix de vente d\'une ligne (F)' : 'Prix de vente (F)'; uniLook();
          if (kg > 0) {
            if ((from === 'kgp' || from === 'sac') && kp > 0) { pr = Math.round(kp * kg); $('ePrice').value = pr; }
            else if (from !== 'kgp' && pr > 0) $('eKgP').value = Math.round(pr / kg * 100) / 100;
          }
          $('eSacI').textContent = !isSac ? '' : kg > 0 && pr > 0 ? 'Un sac de ' + a.qty(kg) + ' kg : ' + a.fmt(pr) + ' F le sac, soit ' + a.fmt(Math.round(pr / kg)) + ' F le kg.' : kg > 0 ? 'Écrivez le prix du kg : le prix du sac se calcule tout seul.' : 'Écrivez le poids d\'un sac : le logiciel calcule les kilos tout seul.';
        };
        $('eUnit').onchange = function () { uSet = true; sacSync('unit'); }; $('eSac').oninput = function () { sacSync('sac'); }; $('eKgP').oninput = function () { sacSync('kgp'); }; $('ePrice').addEventListener('input', function () { sacSync('price'); }); sacSync('init'); catLook(true);
        if ($('eScan')) $('eScan').onclick = function () { scan(function (c) { $('eBar').value = c; }); };
        var rInfo = function (t) { $('eRInfo').textContent = t || ''; };
        if ($('eRScan')) $('eRScan').onclick = function () { scan(function (c) { var r = refClean(c); $('eRef').value = r; if (!$('eBar').value) $('eBar').value = c; rInfo('Référence scannée : vérifiez qu\'elle est bien celle écrite sur l\'étiquette.'); }); };
        /* « Voir le nom chez BMW » (v1017) : la page de cette référence dans un catalogue BMW en français s'ouvre à côté ; on y lit le vrai nom et on l'écrit dans la case.
           Une page à la fois, à la main : on ne recopie jamais un catalogue en masse (ses mentions légales l'interdisent). */
        if ($('eBmwSee')) $('eBmwSee').onclick = function (ev) {
          ev.preventDefault();
          var r = String($('eRef').value || '').replace(/\s/g, '').toUpperCase().match(/^[0-9A-Z]{11}/);
          if (!r || /^(SA|AG)/.test(r[0])) return a.toast('Écrivez d\'abord la référence BMW complète (11 chiffres).');
          window.open('https://www.pieces-bmw.fr/bmw-voiture/affectation_pieces_detachees/' + r[0], '_blank', 'noopener');
        };
        var AP = null, lab = $('eLab');
        if (lab) lab.onclick = function () {
          var li = $('eLabI'), say = function (t, bad) { li.hidden = !t; li.textContent = t; li.style.color = bad ? 'var(--rouge)' : 'var(--vert)'; };
          refPhoto(function (t) { say(t); }, function (r, sm) {
            if (sm && !photos.length) { photos.push(sm); drawPh(); }
            if (!r || !(r.reference || r.designation)) return say('L\'étiquette ne se lit pas. Reprenez la photo de plus près, bien éclairée, sans reflet.', true);
            var ref = refClean(r.reference || ''), nm = String(r.designation || '').trim().slice(0, 120);
            if (ref) $('eRef').value = ref;
            if (nm && !$('eName').value.trim()) $('eName').value = nm;
            if (/^\d{11}$/.test(ref) || /BMW|MINI/i.test(r.marque || '')) { var cs = $('eCat'); if (cs && [].some.call(cs.options, function (o) { return o.value === 'bmw'; })) { cs.value = 'bmw'; $('eAuto').hidden = false; $('ePlaceL').style.display = ''; } }
            if (r.marque && $('ePB') && !$('ePB').value.trim()) $('ePB').value = String(r.marque).slice(0, 40);
            var other = ref && (cache.products || []).filter(function (x) { return x.id !== p.id && x.ref === ref; })[0];
            if (other) say('⚠ « ' + other.name + ' » a déjà cette référence : ouvrez plutôt cette fiche.', true);
            else say('Lu : ' + [nm, r.ecrit || ref, r.marque].filter(Boolean).join(' · ') + (r.sur === false ? ' · pas sûr, comparez avec l\'étiquette' : '') + '. Recherche de la place chez BMW…');
            var n = $('eName').value.trim() || nm; if (!n || !window.SU_CLIENTS || $('ePlace').value.trim()) return;
            window.SU_CLIENTS.waCall('/wa/ref', { mode: 'places', web: true, items: [{ i: 0, n: n, r: ref }] }).then(function (j) {
              var x = (j && j.r || [])[0], pl = x && String(x.place || '').trim().slice(0, 320); if (!document.body.contains(lab)) return;
              if (!pl) { if (!other) say(li.textContent.replace(/ Recherche de la place chez BMW…$/, ' La place sera cherchée toute seule après l\'enregistrement.')); return; }
              if (!$('ePlace').value.trim()) { $('ePlace').value = pl; AP = { place: pl, v: x.web ? 3 : 1, why: String(x.source || x.nom_bmw || '').slice(0, 120) }; }
              if (!other) say(li.textContent.replace(/ Recherche de la place chez BMW…$/, ' Place trouvée' + (x.web ? ' chez BMW' : '') + '. Écrivez les prix, puis « Créer le produit ».'));
            }, function () {});
          });
        };
        $('eRPh').onclick = function () { refPhoto(rInfo, function (r, sm) {
          /* La photo de la pièce (son étiquette) devient la photo du produit s'il n'en a pas (demande du propriétaire, 08/12/2026 : tout automatique). */
          if (sm && !photos.length) { photos.push(sm); drawPh(); }
          if (!r || !r.reference) return rInfo('Référence pas trouvée sur la photo. Reprenez-la de plus près, bien éclairée, ou écrivez-la.');
          if (!$('ePlace').value.trim() && r.designation) { var pl = placeOf({ name: r.designation, ref: r.reference }).t; if (pl) $('ePlace').placeholder = pl; }
          $('eRef').value = refClean(r.reference); if (!$('eName').value.trim() && r.designation) $('eName').value = String(r.designation).slice(0, 120);
          rInfo('Lu sur l\'étiquette : ' + (r.ecrit || r.reference) + (r.marque ? ' (' + r.marque + ')' : '') + (r.sur ? '' : ' · pas sûr, comparez avec l\'étiquette'));
        }); };
        $('eGo').onclick = function saveP() {
          var err = $('eErr'), fail = function (m) { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center' }); };
          var name = $('eName').value.trim(), price = +$('ePrice').value || 0, promo = +$('ePromo').value || 0;
          if (name.length < 2) return fail('Écrivez le nom du produit.');
          if (!(price > 0)) return fail('Écrivez le prix de vente.');
          var ow = isOwn(), costOn = canCost() && !!$('eCost') && !ow, gros = $('eGros') ? Math.round(+$('eGros').value || 0) : 0, cst = costOn ? Math.round(+$('eCost').value || 0) : 0;
          if (gros > price) return fail('Le prix en gros doit être plus bas que le prix de vente.');
          if (gros > 0 && promo > 0 && promo < price && promo < gros) return fail('Le prix promo ne peut pas être plus bas que le prix en gros (' + a.fmt(gros) + ' F).');
          if (gros > 0 && cst > 0 && gros <= cst && !saveP.okG) { var me0 = this; a.ask('Le prix en gros (' + a.fmt(gros) + ' F) n\'est pas plus haut que le prix d\'achat (' + a.fmt(cst) + ' F). Enregistrer quand même ?', 'Enregistrer quand même', true).then(function (ok) { if (ok) { saveP.okG = 1; saveP.call(me0); } }); return; } saveP.okG = 0;
          var d = { name: name, cat: catV(), family: p.family || '', unit: $('eUnit').value, ref: $('eRef').value.trim(), place: ($('ePlace') ? $('ePlace').value.trim() : p.place || ''), placeSrc: ($('ePlace') && $('ePlace').value.trim() !== String(p.place || '')) ? '' : (p.placeSrc || ''), barcode: $('eBar').value.trim(), price: price, promo: promo > 0 && promo < price ? promo : 0,
            alertAt: Math.max(0, +$('eAlert').value || 0), desc: $('eDesc').value.trim(), visible: $('eVis').checked, photo: photos[0] || '', photos: photos, updatedAt: Date.now(), updatedBy: a.S.tag };
          if (!isNew && p.autoVis === true) { /* créée sans prix : cachée, puis en ligne toute seule dès qu'elle a un prix (v1015) */ if (!$('eVis').checked) d.autoVis = false; else if (price > 0) { d.visible = true; d.autoVis = false; d.autoVisAt = Date.now(); } else d.visible = false; }
          if (d.unit === 'sac') d.sacKg = sacNum(); else if (p.sacKg) d.sacKg = 0;
          if (pepV()) d.pep = pepV(); else if (p.pep) d.pep = '';
          if (ow) { d.own = true; if (!SU_IS_AGRO(d.cat)) d.cat = 'agro'; }
          if (d.cat === 'bmw' && $('eBmwFr')) { var bf = $('eBmwFr').value.trim().replace(/\s+/g, ' ').slice(0, 90); if (bf !== String(p.bmwFr || '')) { d.bmwFr = bf; d.bmwFrSrc = bf ? 'main' : ''; if (bf) { var ak = (p.aka || []).slice(); if (ak.map(norm).indexOf(norm(bf)) < 0) { ak.push(bf); d.aka = ak.slice(-30); }
              /* v1021 : le nom d'origine écrit à la main prend la place du nom ; le nom d'avant passe dans « Aussi appelée » (nameOwn) ; pas si le nom vient d'être changé à la main */
              var sw = !isNew && name === String(p.name || '').trim() ? origSwap(p, bf) : null;
              if (sw) { d.name = sw.name; d.nameOwn = sw.nameOwn; d.nameChk = p.nameChk || Date.now(); d.nameSwapAt = Date.now(); var ak2 = (d.aka || p.aka || []).slice(); if (ak2.map(norm).indexOf(norm(sw.nameOwn)) < 0) ak2.push(sw.nameOwn); d.aka = ak2.slice(-30); } } } }
          if ($('eOwn') && $('eOwn').type !== 'checkbox') { var ow2 = $('eOwn').value.trim().replace(/\s+/g, ' ').slice(0, 120); if (ow2 !== String(p.nameOwn || '')) { d.nameOwn = ow2; if (ow2) { var ak3 = (d.aka || p.aka || []).slice(); if (ak3.map(norm).indexOf(norm(ow2)) < 0) ak3.push(ow2); d.aka = ak3.slice(-30); } } }
          if (d.cat === 'bmw') { if ($('eRefF')) d.refFrey = $('eRefF').value.trim().slice(0, 40); d.cond = $('eCond').value; d.warranty = $('eWar').value.trim(); d.partBrand = $('ePB').value.trim().slice(0, 40); d.models = $('eModels').value.split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 40); }
          /* Pas de référence : le numéro d'origine écrit dans le nom, sinon une référence à nous (SA- pièces, AG- agro). */
          if (!d.ref) { var nr = refFromName(name); if (!nr || (cache.products || []).some(function (x) { return x.id !== p.id && x.ref === nr; })) nr = nextRef(SU_IS_AGRO(d.cat) || ow); d.ref = nr; $('eRef').value = nr; }
          var dup = (cache.products || []).filter(function (x) { return x.id !== p.id && ((d.ref && x.ref === d.ref) || (d.barcode && x.barcode === d.barcode)); })[0];
          if (dup) return fail('« ' + dup.name + ' » a déjà cette référence ou ce code-barres.');
          if (costOn && d.unit !== 'service' && !((+$('eCost').value || 0) > 0)) return fail('Écrivez le prix d\'achat : chaque pièce doit avoir son prix d\'achat pour que le bénéfice soit juste.');
          if (costOn && (+$('eCost').value || 0) > (d.promo || d.price || 0) && (d.promo || d.price) > 0 && !saveP.ok) { var me = this; a.ask('Attention : le prix de vente (' + a.fmt(d.promo || d.price) + ' F) est plus bas que le prix d\'achat (' + a.fmt(+$('eCost').value) + ' F). Vous perdez de l\'argent sur chaque vente. Enregistrer quand même ?', 'Enregistrer quand même', true).then(function (ok) { if (ok) { saveP.ok = 1; saveP.call(me); } }); return; } saveP.ok = 0;
          /* Jamais de doublon : un produit avec le même nom existe déjà ? */
          var nN = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ''); };
          if (isNew && a.dupGate(this, function () { return (cache.products || []).filter(function (x) { return !x.archived && nN(x.name) === nN(name); }).map(function (x) { return x.name + (x.ref ? ' (réf. ' + x.ref + ')' : '') + ' · ' + a.fmt(x.price || 0) + ' F'; }); }, 'Ce produit')) return;
          var btn = this; btn.disabled = true;
          var ref = isNew ? a.db.collection('products').doc() : a.db.collection('products').doc(p.id);
          var q0 = isNew && $('eQty') ? parseFloat(String($('eQty').value).replace(',', '.')) || 0 : 0, site = isNew ? ($('eSite') ? $('eSite').value : (SITES[0] || 'Principal')) : '';
          if (isNew) { d.stock = {}; d.stock[site] = 0; d.qty = 0; d.inStock = false; d.createdAt = Date.now(); d.createdBy = a.S.tag; }
          if (d.photos.some(isData)) btn.textContent = 'Envoi des photos chez Cloudflare…';
          var w = cloudPhotos(d.photos, ref.id).then(function (ph) { d.photos = ph; d.photo = ph[0] || ''; return isNew ? ref.set(d) : ref.update(d); });
          w.then(function () {
            var jobs = [];
            if (canCost() && (costOn || $('eGros'))) { var pv = {}; if (costOn) { var cost = +$('eCost').value || 0; if (cost !== (priv.cost || 0)) pv.cost = cost; } if ($('eGros') && gros !== (priv.gros || 0)) pv.gros = gros;
              if (Object.keys(pv).length) { pv.updatedAt = Date.now(); pv.updatedBy = a.S.email; jobs.push(a.db.collection('productsPrivate').doc(ref.id).set(pv, { merge: true })); } }
            if (AP && d.place === AP.place) jobs.push(ref.update({ placeSrc: 'auto', placeV: AP.v, placeWhy: AP.why, placeAt: Date.now() }));
            if (isNew && q0 > 0) jobs.push(applyMove(ref.id, site, 'entree', q0, ow ? 'Production (récolte, pêche) · stock de départ' : 'Stock de départ'));
            a.log('stock', a.myName() + (isNew ? ' a créé le produit « ' : ' a modifié le produit « ') + name + ' »' + (!isNew && p.price !== price ? ' (prix ' + a.fmt(p.price) + ' → ' + a.fmt(price) + ' F)' : ''));
            return Promise.all(jobs);
          }).then(function () { close(); a.toast(isNew ? 'Produit créé' : 'Produit enregistré');
            /* Créé depuis une autre page (vente, achat, facture, réparation…) : on reste sur cette page et le produit lui est rendu. */
            if (isNew && opt.done) { var np = Object.assign({ id: ref.id }, d); np.qty = q0; np.stock = {}; np.stock[site] = q0; np.inStock = q0 > 0; opt.done(np); }
            else if (isNew && !own) location.hash = '#/stock/' + ref.id; })
            .catch(function (e) { btn.disabled = false; fail('Enregistrement refusé (' + (e.code || e.message || 'erreur') + ').'); });
        };
        if ($('eDel')) $('eDel').onclick = function () {
          var b = this; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Confirmer : supprimer « ' + p.name + ' » (les mouvements restent)'; return; }
          b.disabled = true;
          a.db.collection('products').doc(p.id).delete().then(function () { a.log('stock', a.myName() + ' a supprimé le produit « ' + p.name + ' »'); close(); a.toast('Produit supprimé'); location.hash = '#/stock'; })
            .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* « Nouveau produit » partout où l'on choisit un produit (demande du propriétaire, 05/12/2026) : la même fenêtre complète que dans Produits
     (nom, référence, quantité, lieu, prix d'achat, prix de vente). La touche se met sous la case de recherche ; ce qui est écrit dans la case
     devient le nom. Une fois créé, le produit est connu partout (la liste des produits est la même pour tout le logiciel).
     `done(produit)` : ce que la page fait du nouveau produit ; sans `done`, il est cherché tout seul dans la case. */
  /* `more()` (facultatif, v975) : ce que la page sait déjà au moment où l'on touche ({ agro: true } pendant une vente Saloum Agro, pep, cat = l'onglet ouvert).
     Le responsable agro (Elhadji) a aussi la touche : il crée des produits agro (règle de la base du 15/12/2026). */
  function addBtn(input, done, more) {
    var a = A(); if (!input || !(a.S.owner || a.can(['agro']))) return null;
    var host = (input.closest && input.closest('label')) || input, nx = host.nextElementSibling; if (nx && nx.classList && nx.classList.contains('su-newp')) return nx;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost su-newp'; b.textContent = '+ Nouveau produit';
    /* Sur certaines pages la case de recherche est dans la barre du haut : la touche va alors dans l'en-tête de la page, pas dans la barre. */
    if (input.closest && input.closest('.topbar')) {
      var hd = document.querySelector('#main .head') || document.querySelector('#main .stack') || document.getElementById('main'); if (!hd) return null;
      var old = hd.querySelector('.su-newp'); if (old) return old;
      b.className += ' su-newp-h'; if (hd.classList.contains('head')) hd.appendChild(b); else hd.insertBefore(b, hd.firstChild);
    } else host.parentNode.insertBefore(b, host.nextSibling);
    b.onclick = function () {
      var open = function () { var M = more ? more() || {} : {}; editSheet(null, { agro: !!M.agro, pep: !!M.pep, cat: M.cat || '', noQty: !!M.noQty, cost: M.cost || 0, name: String(input.value || '').trim().slice(0, 120), done: function (np) {
        if (done) return done(np); if (M.after) M.after(np);
        input.value = np.ref || np.name; var fire = function () { try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {} }; fire(); setTimeout(fire, 900);
      } }); };
      /* La liste des produits sert à refuser une référence déjà prise : on la charge si la page ne l'a pas encore fait. */
      if (cache.products && cache.products.length) return open();
      SU_DATA.products.get().then(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); if (x.hasVariants) return; x.id = d.id; l.push(x); }); cache.products = l; open(); }, open);
    };
    return b;
  }
  /* ---------- Photos des produits chez Cloudflare (demande du propriétaire, 08/12/2026 : « tout enregistrer à Cloudflare », photos nettes) ----------
     Une photo prise ou choisie est gardée en pleine qualité (jusqu'à 3840 px, la qualité de l'appareil photo, sans rien inventer) dans R2
     (relais PUT /o/photos/p-<produit>/…, publique sur medias.saloumuniversservices-groupe.com) ; la fiche du produit ne garde que l'adresse. */
  var MEDIA = 'https://medias.saloumuniversservices-groupe.com/', RELAY_URL = 'https://saloum-envoi.mbow72816.workers.dev';
  function isData(s) { return /^data:image\//.test(String(s || '')); }
  function photoUp(src, pid) {
    var path = 'photos/p-' + String(pid || 'x').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.jpg';
    return fetch(src).then(function (r) { return r.blob(); }).then(function (blob) {
      return firebase.auth().currentUser.getIdToken().then(function (tok) { return fetch(RELAY_URL + '/o/' + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'image/jpeg' }, body: blob }); });
    }).then(function (r) { if (!r.ok) throw new Error('envoi ' + r.status); return MEDIA + path; });
  }
  function cloudPhotos(list, pid) { return Promise.all((list || []).map(function (s) { return isData(s) ? photoUp(s, pid) : s; })); }
  /* Les photos déjà gardées dans la fiche (anciennes, en texte) passent chez Cloudflare, sans rien perdre. */
  function photosToCloud(list, info) {
    var a = A(), todo = (list || cache.products || []).filter(function (p) { return isData(p.photo) || (p.photos || []).some(isData); }), k = 0, ok = 0;
    var next = function () {
      if (k >= todo.length) return Promise.resolve(ok);
      var p = todo[k++]; if (info) info('Photos chez Cloudflare… ' + k + ' / ' + todo.length);
      var ph = (p.photos && p.photos.length ? p.photos : (p.photo ? [p.photo] : []));
      return cloudPhotos(ph, p.id).then(function (L) { return a.db.collection('products').doc(p.id).update({ photos: L, photo: L[0] || '', updatedAt: Date.now(), updatedBy: a.S.tag }).then(function () { ok++; }); }).then(next, next);
    };
    return next().then(function (n) { if (n) a.log('stock', a.myName() + ' : ' + n + ' fiche(s) produit ont leurs photos chez Cloudflare'); return n; });
  }
  /* Photographier une pièce depuis une liste (touche 📷) : l'appareil photo s'ouvre, la photo part chez Cloudflare et devient la 1re photo de la fiche. */
  function shoot(p, done) {
    var a = A(), inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return; a.toast('Envoi de la photo…');
      shrink(f, function (d) {
        photoUp(d, p.id).then(function (u) { var L = [u].concat((p.photos && p.photos.length ? p.photos : (p.photo ? [p.photo] : [])).filter(function (x) { return x !== u; })).slice(0, 4); p.photos = L; p.photo = u;
          return a.db.collection('products').doc(p.id).update({ photos: L, photo: u, updatedAt: Date.now(), updatedBy: a.S.tag }); })
          .then(function () { a.toast('Photo enregistrée'); if (done) done(); }, function () { a.toast('Envoi impossible, réessayez'); });
      }, 3840, 0.9);
    };
    inp.click();
  }
  function shrink(file, cb, m, qu) {
    var img = new Image(), url = URL.createObjectURL(file); m = m || 720;
    img.onload = function () {
      var k = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); cb(c.toDataURL('image/jpeg', qu || 0.68));
    };
    img.onerror = function () { A().toast('Image illisible'); };
    img.src = url;
  }

  /* ---------- Place de la pièce dans la voiture (demande du propriétaire, 08/12/2026 : « leur place dans le véhicule ») ----------
     1) écrite à la main sur la fiche du produit (p.place) ; sinon 2) le groupe BMW donné par les 2 premiers chiffres d'une référence complète
     (ex. 51 33 7 182 133 → 51 = équipement de carrosserie) ; sinon 3) le nom de la pièce (lève-vitre → portière, phare → avant…).
     Le côté (avant / arrière, droit / gauche) est lu dans le nom. */
  var BMW_GRP = { '11': 'Moteur', '12': 'Électricité du moteur (sous le capot)', '13': 'Injection, alimentation (sous le capot)', '16': 'Réservoir et conduites de carburant (sous la voiture)', '17': 'Refroidissement (avant, sous le capot)', '18': 'Échappement (sous la voiture)',
    '21': 'Embrayage (entre moteur et boîte)', '22': 'Supports du moteur et de la boîte', '23': 'Boîte de vitesses', '24': 'Boîte automatique', '25': 'Levier de vitesses (habitacle)', '26': 'Arbre de transmission (sous la voiture)', '27': 'Boîte de transfert 4x4 (sous la voiture)',
    '31': 'Train avant, suspension avant (roues avant)', '32': 'Direction', '33': 'Train arrière, pont arrière (roues arrière)', '34': 'Freins (aux roues)', '35': 'Pédales (pieds du conducteur)', '36': 'Roues, jantes, pneus', '37': 'Suspension (ressorts, amortisseurs)',
    '41': 'Carrosserie (caisse, portes, capot, coffre)', '51': 'Équipement de carrosserie (pare-chocs, garnitures, vitres, rétroviseurs)', '52': 'Sièges (habitacle)', '54': 'Toit ouvrant', '61': 'Électricité (faisceaux, modules, commandes)', '62': 'Tableau de bord, compteur (habitacle)',
    '63': 'Éclairage (phares, feux)', '64': 'Chauffage, climatisation', '65': 'Radio, écran, navigation, caméras', '66': 'Radars et aides à la conduite', '67': 'Moteurs électriques (vérins, actionneurs)', '71': 'Outillage, roue de secours (coffre)', '72': 'Sécurité (airbags, ceintures)',
    '82': 'Accessoires', '83': 'Huiles et liquides', '84': 'Téléphone, communication' };
  var PLACE_KW = [[/L[EÈ]VE.?VITRE|LEVE.?GLACE|MECANISME DE VITRE/, 'Portière (lève-vitre, dans la porte)'], [/SI[EÈ]GE/, 'Sièges (habitacle)'], [/COMPTEUR|TABLEAU DE BORD/, 'Tableau de bord, compteur (habitacle)'],
    [/ECRAN|ÉCRAN|RADIO|NAVIGATION|\bCIC\b|\bNBT\b|IDRIVE|HAUT.?PARLEUR|CAM[EÉ]RA|MODULE T[EÉ]L[EÉ]PHON|TELEPONIQUE|COMBOX/, 'Multimédia : écran, radio, caméras (habitacle)'], [/AIRBAG|CEINTURE/, 'Sécurité (airbags, ceintures)'],
    [/PHARE|\bFEU\b|FEUX|CLIGNOTANT|AMPOULE|ANTI.?BROUILLARD|XENON|X[EÉ]NON/, 'Éclairage (phares, feux)'], [/R[EÉ]TRO/, 'Rétroviseur (portière)'], [/PARE.?BRISE|LUNETTE|\bVITRE\b|\bGLACE\b/, 'Vitres'],
    [/PARE.?CHOC|CALANDRE|\bCAPOT\b|\bAILE\b|PORTI[EÈ]RE|\bPORTE\b|HAYON|COFFRE|GRILLE|SPOILER|BAGUETTE|GARNITURE|POIGN[EÉ]E|\bLOGO\b|EMBL[EÈ]ME|SIGLE/, 'Carrosserie'], [/CLIM|CHAUFFAGE|COMPRESSEUR|CONDENSEUR|[EÉ]VAPORATEUR|PULSEUR|VENTILATION/, 'Chauffage, climatisation'],
    [/RADIATEUR|\bVASE\b|THERMOSTAT|POMPE.{0,3}EAU|DURITE|MOTO.?VENTILATEUR|VENTILATEUR/, 'Refroidissement (avant, sous le capot)'], [/[EÉ]CHAPPEMENT|QUEU+E? DE POIS|SILENCIEUX|CATALYSEUR|\bFAP\b|LAMBDA/, 'Échappement (sous la voiture)'],
    [/\bABS\b|BLOC HYDRAULIQUE|GROUPE HYDRAULIQUE|\bDSC\b/, 'Freins : bloc ABS (sous le capot)'], [/FREIN|PLAQUETTE|\bDISQUE|[EÉ]TRIER|MA[IÎ]TRE.?CYLINDRE/, 'Freins (aux roues)'], [/AMORTISSEUR|RESSORT|TRIANGLE|\bBRAS\b|ROTULE|SILENT|BIELLETTE|BARRE STAB|MOYEU|ROULEMENT|BERCEAU|SUSPENSION/, 'Train roulant, suspension (aux roues)'],
    [/DIRECTION|CR[EÉ]MAILL[EÈ]RE|COLONNE/, 'Direction'], [/BO[IÎ]TE DE VITESSE|EMBRAYAGE|VOLANT MOTEUR|CARDAN|TRANSMISSION|\bPONT\b|DIFF[EÉ]RENTIEL|CONVERTISSEUR/, 'Boîte et transmission'],
    [/JANTE|PNEU|\bROUE\b/, 'Roues'], [/MODULE|CALCULATEUR|BO[IÎ]TIER|FAISCEAU|CAPTEUR|SONDE|COMMANDE|CONTACTEUR|BOUTON|INTERRUPTEUR|BATTERIE|ALTERNATEUR|D[EÉ]MARREUR|ACTIONNEUR/, 'Électricité, modules'],
    [/MOTEUR|CULASSE|PISTON|BIELLE|VILEBREQUIN|TURBO|INJECTEUR|BOUGIE|COURROIE|DISTRIBUTION|CARTER|SOUPAPE|ARBRE [AÀ] CAME|ARRET D.HUILE|POMPE.{0,3}HUILE|CULBUTEUR|RENIFLARD|COLLECTEUR|ADMISSION|PAPILLON|VANOS|BOBINE/, 'Moteur (sous le capot)'], [/HUILE|LIQUIDE|ADBLUE|FILTRE/, 'Entretien (huiles, filtres)']];
  function sideOf(name) {
    var n = ' ' + String(name || '').toUpperCase().replace(/[^A-ZÀ-Ü0-9]+/g, ' ') + ' ', f = '', s = '';
    if (/ AVANT | AV | AVD | AVG /.test(n)) f = 'avant'; else if (/ ARRI[EÈ]RE | ARR | AR | ARD | ARG /.test(n)) f = 'arrière';
    if (/ DROIT | DROITE | DROIE | DT | DR | AVD | ARD | (AV|AR|AVANT|ARRI[EÈ]RE) D /.test(n)) s = 'droit'; else if (/ GAUCHE | GCHE | GA | AVG | ARG | (AV|AR|AVANT|ARRI[EÈ]RE) G /.test(n)) s = 'gauche';
    return [f, s].filter(Boolean).join(' ');
  }
  function placeOf(p) {
    p = p || {}; if (String(p.place || '').trim()) return { t: String(p.place).trim(), src: p.placeSrc === 'auto' ? 'assistant' : 'fiche' };
    var r = String(p.ref || '').toUpperCase().replace(/[^0-9A-Z]/g, ''), z = '', src = '', sd = sideOf(p.name);
    if (/^\d{4}[0-9A-Z]{7}$/.test(r) && BMW_GRP[r.slice(0, 2)]) { z = BMW_GRP[r.slice(0, 2)]; src = 'groupe BMW ' + r.slice(0, 2); }
    var nm = String(p.name || '').toUpperCase(), k = PLACE_KW.filter(function (x) { return x[0].test(nm); })[0];
    if (k && (!z || ((/^Électricité \(faisceaux/.test(z) || /^Équipement de carrosserie/.test(z)) && !/^Électricité, modules/.test(k[1])))) { z = k[1]; src = 'nom'; }
    if (!z) return { t: '', src: '' };
    return { t: z + (sd ? ' · ' + sd : ''), src: src };
  }
  function placeTxt(p) { return placeOf(p).t; }
  /* Une ligne de produit à choisir (devis, facture, ajustement…), comme la liste de Nouvelle vente (demande du propriétaire, 09/12/2026 :
     « horizontal partout, comme Nouvelle vente, sans exceptions ») : photo, nom, référence, 📍 place, prix, stock, « Ajouter ». */
  function pickRow(p, attr, o) {
    o = o || {}; var a = A(), esc = a.esc, pl = p.unit === 'service' ? '' : placeTxt(p), q = p.unit === 'service' ? null : qtyAt(p, o.site || ALL);
    return '<button type="button" class="pl-row" ' + (attr || '') + '>' + thumb(p, 36) + '<span class="pl-m"><span class="pl-n">' + esc(p.name || '') + '</span><span class="pl-d">' +
      (refHTML(p) ? '<span>' + refHTML(p) + '</span>' : '') + (pl ? '<span>📍 ' + esc(pl) + '</span>' : '') + (p.unit === 'service' ? '<span>Service</span>' : '') + (p.warranty ? '<span>🛡 ' + esc(p.warranty) + '</span>' : '') + (window.SU_CCLI && window.SU_CCLI.keepTxt(p.id) ? '<span class="pl-out">' + esc(window.SU_CCLI.keepTxt(p.id)) + '</span>' : '') + (o.extra || '') + '</span></span>' +
      (o.noPrice ? '' : '<span class="pl-p"><b>' + a.fmt(p.promo || p.price || 0) + ' F</b><span class="small ' + (q !== null && q <= 0 && !p.own ? 'pl-out' : 'muted') + '">' + (q === null ? '' : q <= 0 ? (p.own ? cropT(p).toLowerCase() : 'rupture') : 'stock ' + a.qty(q)) + '</span></span>') +
      '<span class="pl-cart"><span>' + esc(o.btn || '+ Ajouter') + '</span></span></button>';
  }
  function placeLine(p) { var t = placeTxt(p); return t ? '<div class="small muted ellipsis">📍 ' + A().esc(t) + '</div>' : ''; }
  function placeHTML(p, small) { var a = A(), o = placeOf(p); return o.t ? '<div class="' + (small ? 'small ' : '') + 'muted">📍 Dans la voiture : <b>' + a.esc(o.t) + '</b>' + (o.src && o.src !== 'fiche' ? ' <span class="small">(' + (o.src === 'assistant' ? (+p.placeV >= 3 ? 'endroit exact vérifié chez BMW par l\'assistant' : +p.placeV >= 2 ? 'vérifiée chez BMW par l\'assistant' + (p.placeWhy ? ' · ' + a.esc(p.placeWhy) : '') : 'trouvée par l\'assistant') : 'd\'après ' + a.esc(o.src === 'nom' ? 'le nom' : 'la référence, ' + o.src)) + ')</span>' : '') + '</div>' : ''; }

  /* ---------- Trouver la place tout seul (demande du propriétaire, 08/12/2026 : « que le logiciel trouve tout seul l'emplacement ») ----------
     Les pièces sans place (ni case remplie, ni groupe BMW, ni mot connu du nom) sont envoyées à l'assistant (relais /wa/ref, mode « places », Opus),
     par paquets de 40 : il répond où se trouve chaque pièce d'après son nom et sa référence. La place est enregistrée sur la fiche (products.place,
     placeSrc « auto », affichée « trouvée par l'assistant ») ; une place écrite à la main n'est jamais remplacée. */
  /* Place « à préciser » : pas de place écrite (déduite seulement du groupe ou du nom), ou trouvée par l'assistant sans recherche chez BMW. */
  function placeVague(p) { p = p || {}; var o = placeOf(p); return !o.t || o.src === 'nom' || /^groupe BMW/.test(o.src) || (p.placeSrc === 'auto' && !(+p.placeV >= 3)); }
  /* La pièce que Mandiaye ouvre se remplit toute seule (décision du propriétaire, 17/12/2026 : « il cherche seulement les pièces que Mandiaye ouvre ;
     si elle n'est pas remplie, il la remplit tout seul ») : plus de travail de fond chez l'assistant toutes les 5 minutes (il avait vidé le crédit Claude dans la nuit).
     À l'ouverture d'une pièce par le gérant (page du produit, fiche de Nouvelle vente) : si sa place est « à préciser », le relais cherche seulement son emplacement
     (/wa/remplir, une seule pièce) et l'écrit ; jamais le nom (17/12/2026). La page se met à jour toute seule. Une pièce essayée n'est pas refaite avant 7 jours. */
  var FILLED = {};
  function needFill(p) {
    if (!p || !p.id || p.own || p.hasVariants || p.mergedInto || SU_IS_AGRO(p.cat) || p.unit === 'service' || String(p.name || '').trim().length < 3) return false;
    var tried = +p.infoTry > Date.now() - 7 * 864e5 || +p.placeTry > Date.now() - 7 * 864e5;
    return (!tried && placeVague(p)) || !p.nameChk || needFr(p); /* l'emplacement, l'orthographe du nom une seule fois (17/12/2026) et le nom BMW en français (v1018) : jamais la référence ; le nom d'origine lu chez BMW prend la place du nom (v1021) */
  }
  /* Le nom BMW en français reste à chercher (le propriétaire, 26/12/2026, v1018 : « on peut laisser la tâche à l'assistant, mais seulement si le gérant ouvre la pièce ») :
     une référence BMW de 11 chiffres, un nom pas encore lu chez BMW ni écrit à la main, pas essayé depuis 90 jours (v1020 : essai sur trois vraies pièces,
     le nom a été lu pour une sur trois ; une pièce essayée n'est pas refaite avant 90 jours). Même règle que fillOne() du relais. */
  function needFr(p) {
    if (!p || !p.id || p.own || p.hasVariants || p.mergedInto || SU_IS_AGRO(p.cat) || p.unit === 'service') return false;
    return /^\d{11}/.test(String(p.ref || '').replace(/\s/g, '')) && ['bmw', 'main'].indexOf(String(p.bmwFrSrc || '')) < 0 && !(+p.bmwFrTry > Date.now() - 90 * 864e5);
  }
  function fillOne(p) {
    var a = A(); if (!(a.S.owner && !a.S.ro) || !window.SU_CLIENTS || !needFill(p) || FILLED[p.id]) return Promise.resolve(false); FILLED[p.id] = 1;
    return window.SU_CLIENTS.waCall('/wa/remplir', { id: p.id }).then(function (j) { if (j && j.f) Object.keys(j.f).forEach(function (k) { p[k] = j.f[k]; }); return j || null; }, function () { return null; });
  }
  function placeFind(list, info) {
    var a = A(); if (!window.SU_CLIENTS) return Promise.resolve(0);
    var todo = (list || []).filter(function (p) { return p && p.id && placeVague(p) && !SU_IS_AGRO(p.cat) && String(p.name || '').trim().length >= 3; }), done = 0, k = 0;
    var step = function () {
      if (k >= todo.length) return Promise.resolve(done);
      var part = todo.slice(k, k + 8); k += 8; if (info) info('Recherche chez BMW… ' + Math.min(k, todo.length) + ' / ' + todo.length);
      return window.SU_CLIENTS.waCall('/wa/ref', { mode: 'places', web: true, items: part.map(function (p, i) { return { i: i, n: p.name, r: p.ref || '' }; }) }).then(function (j) {
        var jobs = (j && j.r || []).filter(function (x) { return x && part[x.i] && String(x.place || '').trim(); }).map(function (x) {
          var p = part[x.i], pl = String(x.place).trim().slice(0, 320), d = { place: pl, placeSrc: 'auto', placeV: x.web ? 3 : 1, placeWhy: String(x.source || x.nom_bmw || '').slice(0, 120), placeAt: Date.now(), updatedAt: Date.now(), updatedBy: a.S.tag };
          p.place = pl; p.placeSrc = 'auto'; p.placeV = d.placeV; p.placeWhy = d.placeWhy;
          return canEdit(p.cat) && !a.S.ro ? a.db.collection('products').doc(p.id).update(d).then(function () { done++; }, function () {}) : (done++, null);
        });
        return Promise.all(jobs);
      }, function () {}).then(step);
    };
    return step().then(function (n) { if (n) a.log('stock', a.myName() + ' : l\'assistant a trouvé la place de ' + n + ' pièce(s)'); return n; });
  }
  /* ---------- Références (demande du propriétaire, 07/12/2026) ----------
     D'abord la vraie référence d'origine : scan du code-barres de l'étiquette, photo de l'étiquette lue par l'assistant (relais /wa/ref),
     ou le numéro déjà écrit dans le nom (ex. « APPAREILLE LEVE VITRE · 41714592 »). En dernier recours, une référence à nous : SA-00001 (pièces), AG-00001 (agro). */
  function refClean(r) { var t = String(r || '').trim(); return /^[\d .\-]+$/.test(t) ? t.replace(/[^\d]/g, '') : t.replace(/\s+/g, ' ').slice(0, 60); }
  function refFromName(name) { var m = String(name || '').match(/(?:^|\D)(\d{7,11})(?!\d)/); return m ? m[1] : ''; }
  function nextRef(agro, taken) {
    var pre = agro ? 'AG-' : 'SA-', n = 0, re = new RegExp('^' + pre + '(\\d+)$');
    (cache.products || []).forEach(function (x) { var m = String(x.ref || '').match(re); if (m) n = Math.max(n, +m[1]); });
    (taken || []).forEach(function (r) { var m = String(r || '').match(re); if (m) n = Math.max(n, +m[1]); });
    return pre + ('0000' + (n + 1)).slice(-5);
  }
  function refPhoto(info, done) {
    var a = A(), inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return; if (info) info('Lecture de l\'étiquette…');
      shrink(f, function (d) {
        if (!window.SU_CLIENTS) { if (info) info(''); return done(null); }
        shrink(f, function (sm) { window.SU_CLIENTS.waCall('/wa/ref', { type: 'image/jpeg', data: String(d).split(',')[1] || '' }).then(function (j) { done(j && j.r || null, sm); }, function () { done(null, sm); }); });
      }, 1600, 0.85);
    };
    inp.click();
  }
  /* ---------- Donner une référence à une pièce (demande du propriétaire, 08/12/2026) ----------
     Petite touche « Donner une réf. » là où la référence manque : scanner l'étiquette, photo de l'étiquette, numéro écrit dans le nom,
     catalogue BMW (page Pièce par le VIN), ou, pour une pièce d'occasion sans étiquette, un numéro créé ici, du même genre que ceux de BMW
     (11 chiffres, groupe de la pièce en tête : 34 = freins, 51 = carrosserie…, puis 99 et un compteur). Jamais deux produits avec la même référence ;
     mêmes 7 derniers chiffres qu'un autre produit = montré, il faut toucher une 2e fois. L'étiquette s'imprime ensuite pour la coller sur la pièce. */
  var GRP_KW = [[/FREIN|\bABS\b|DISQUE|PLAQUETTE|[EÉ]TRIER/, '34'], [/L[EÈ]VE.?VITRE|LEVE.?GLACE|PORTI[EÈ]RE|SERRURE|POIGN[EÉ]E|R[EÉ]TRO|PARE.?CHOC|CAPOT|\bAILE\b|CALANDRE|HAYON|COFFRE/, '51'],
    [/PHARE|\bFEUX?\b|OPTIQUE|ANTIBROUILLARD/, '63'], [/AMORTISSEUR|SUSPENSION|\bBRAS\b|ROTULE|TRIANGLE|SILENT|MOYEU/, '31'], [/DIRECTION|CR[EÉ]MAILL[EÈ]RE/, '32'],
    [/BO[IÎ]TE|EMBRAYAGE/, '21'], [/RADIATEUR|THERMOSTAT|POMPE [AÀ] EAU|REFROID|VASE/, '17'], [/[EÉ]CHAPPEMENT|CATALY|SILENCIEUX|QUEUE?\b/, '18'],
    [/CLIM|COMPRESSEUR|CONDENSEUR|[EÉ]VAPORATEUR|PULSEUR/, '64'], [/SI[EÈ]GE/, '52'], [/COMPTEUR|TABLEAU DE BORD/, '62'], [/ALTERNATEUR|D[EÉ]MARREUR|BOUGIE|BOBINE/, '12'],
    [/INJECT|POMPE [AÀ] (?:ESSENCE|CARBURANT|GASOIL)|ADMISSION|PAPILLON/, '13'], [/CAPTEUR|CALCULATEUR|MODULE|FAISCEAU|BATTERIE|FUSIBLE|RELAIS/, '61'], [/JANTE|\bROUE\b|PNEU/, '36'],
    [/MOTEUR|CULASSE|PISTON|TURBO|COURROIE|CARTER|FILTRE|DISTRIBUTION/, '11']];
  function grpOf(p) {
    var r = String(p.ref || '').replace(/\D/g, ''); if (r.length === 11) return r.slice(0, 2);
    var n = String(p.name || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), m = refFromName(p.name);
    if (m && m.length === 11) return m.slice(0, 2);
    for (var i = 0; i < GRP_KW.length; i++) if (GRP_KW[i][0].test(n) || GRP_KW[i][0].test(String(p.name || '').toUpperCase())) return GRP_KW[i][1];
    return '00';
  }
  function ownRef(p) {
    var g = grpOf(p), n = 0, re = /^\d{2}99(\d{7})$/;
    (cache.products || []).forEach(function (x) { var m = String(x.ref || '').match(re); if (m) n = Math.max(n, +m[1]); });
    var r; do { n++; r = g + '99' + ('000000' + n).slice(-7); } while (refHit(r).same);
    return r;
  }
  /* Deux références (Cheikh, 26/12/2026, v1014 : « ça doit avoir deux cases et on doit les trouver en tapant n'importe laquelle des deux, comme dans le site de FREY ») :
     la référence d'origine BMW (ref) et la référence FREY (refFrey). refTxt(p) = « Réf. BMW … · FREY … » (sans référence FREY : « Réf. … », comme avant) ; refHTML(p) = le même, numéros en gras ;
     akaOf(p) = ses autres noms ; pour une pièce qui a les deux références, les autres références (anciennes, de remplacement) ne sont plus montrées (elles restent cherchables). */
  function refTxt(p) { var r = p && p.ref ? refShow(p.ref) : '', f = String((p && p.refFrey) || '').trim(); return f ? (r ? 'Réf. BMW ' + r + ' · ' : 'Réf. ') + 'FREY ' + f : r ? 'Réf. ' + r : ''; }
  function refHTML(p) { var e = A().esc, r = p && p.ref ? refShow(p.ref) : '', f = String((p && p.refFrey) || '').trim(); return f ? (r ? 'Réf. BMW <b>' + e(r) + '</b> · ' : 'Réf. ') + 'FREY <b>' + e(f) + '</b>' : r ? 'Réf. <b>' + e(r) + '</b>' : ''; }
  /* « Aussi appelée » en français (le propriétaire, 26/12/2026, v1016 : « Aussi appelée peut prendre le nom d'origine BMW en français pour tous les produits ») :
     bmwFr = le nom BMW de la pièce en français, montré en premier ; quand il existe, les noms en anglais (bmwName, frey.n) ne sont plus montrés
     (ils restent dans aka, donc on trouve toujours la pièce en les écrivant) ; il n'est pas répété s'il est déjà le nom de la fiche. */
  function akaOf(p) {
    var k = [].concat((p && p.aka) || []).filter(Boolean);
    if (p && p.refFrey) k = k.filter(function (x) { x = String(x); return !(x.replace(/\D/g, '').length >= 5 && x.replace(/[^a-z]/gi, '').length <= 4); });
    /* v1021 : le nom du gérant (nameOwn), quand le nom d'origine a pris la place du nom de la fiche : montré en premier, dans le logiciel seulement. */
    var own = String((p && p.nameOwn) || '').trim(), no = norm(own), first = own && no !== norm(p.name) ? [own] : [];
    if (own) k = k.filter(function (x) { return norm(x) !== no; });
    var b = String((p && p.bmwFr) || '').trim(); if (!b) return first.concat(k);
    var nb = norm(b), hide = [nb, norm(p.bmwName), norm((p.frey || {}).n), norm(p.nameAuto), norm(p.offName), norm(p.name), norm(p.bmwFrOld)]; /* bmwFrOld = le nom traduit d'avant, remplacé par le vrai nom BMW (v1018) */
    k = k.filter(function (x) { var n = norm(x); return n && hide.indexOf(n) < 0 && n.indexOf(nb + ' ') !== 0; });
    return first.concat(norm(p.name).indexOf(nb) === 0 ? [] : [b], k);
  }
  /* Le nom d'origine à la place du nom de la fiche (le propriétaire, 26/12/2026, v1021 : « le nom d'origine à la place de celui du gérant, celui du gérant à la place
     d'Aussi appelée, et à la recherche les deux noms affichent la pièce », « le nom d'origine dans les factures », « celui du gérant reste seulement dans le logiciel ») :
     origName(p, fr) = le nom d'origine en français suivi des codes des voitures (au plus 4, règle du 10/12/2026) : le nom déjà fait avec ses codes (nameAuto) s'il commence
     par ce nom, sinon les codes écrits dans le nom du gérant, sinon ceux des véhicules compatibles. origSwap(p, fr) = ce qu'il faut écrire sur la fiche, ou null s'il n'y a rien
     à faire (pas une pièce auto, déjà fait, le nom est déjà celui d'origine). Seulement pour un nom lu chez le constructeur ou écrit à la main, jamais pour un nom traduit.
     Même règle que nomOrig() du relais : les deux changent ensemble. */
  function origName(p, fr) {
    fr = String(fr || (p && p.bmwFr) || '').trim().replace(/\s+/g, ' '); if (!fr || !p) return '';
    var nf = norm(fr), au = String(p.nameAuto || '').trim(); if (au && norm(au).indexOf(nf) === 0) return au.slice(0, 120);
    var rx = /^(?:[EFGUIR]\d{2}|[BNMS]\d{2}[A-Z]?\d{0,2})$/, pick = function (s) { return String(s || '').toUpperCase().split(/[^A-Z0-9]+/).filter(function (w) { return rx.test(w); }); };
    var c = pick(p.nameOwn || p.name); if (!c.length) c = pick([].concat(p.models || []).join(' '));
    var had = nf.split(' '), out = []; c.forEach(function (w) { if (out.indexOf(w) < 0 && had.indexOf(w.toLowerCase()) < 0 && out.length < 4) out.push(w); });
    return (fr + (out.length ? ' ' + out.join(' ') : '')).slice(0, 120);
  }
  function origSwap(p, fr) {
    fr = String(fr || (p && p.bmwFr) || '').trim(); if (!p || p.cat !== 'bmw' || p.mergedInto || p.nameOwn || !fr) return null;
    var cur = String(p.name || '').trim(), n = origName(p, fr); if (!cur || !n || norm(cur).indexOf(norm(fr)) === 0 || norm(n) === norm(cur)) return null;
    return { name: n, nameOwn: cur };
  }
  function refShow(r) { r = String(r || ''); return /^\d{11}$/.test(r) ? r.replace(/^(\d\d)(\d\d)(\d)(\d{3})(\d{3})$/, '$1 $2 $3 $4 $5') : r; }
  function refHit(r, pid) {
    var c = String(r || '').replace(/\s/g, '').toUpperCase(), d = c.replace(/\D/g, ''), same = null, near = null;
    if (!c) return {};
    (cache.products || []).forEach(function (x) {
      if (x.id === pid || x.deleted) return;
      var xr = String(x.ref || '').replace(/\s/g, '').toUpperCase(), xb = String(x.barcode || '').replace(/\s/g, '').toUpperCase(), xd = xr.replace(/\D/g, '');
      if (xr === c || xb === c) { same = same || x; return; }
      if (d.length >= 7 && xd.length >= 7 && d === c && xd === xr && d.slice(-7) === xd.slice(-7)) near = near || x;
    });
    return { same: same, near: near };
  }
  function refSheet(p, done) {
    var a = A(), esc = a.esc, fromName = refFromName(p.name), occ = p.cond === 'occasion';
    a.sheet('<h2>Donner une référence</h2><div class="muted small" style="margin-top:-6px">' + esc(p.name) + '</div>' +
      '<div class="grid2f" style="margin-top:10px">' +
      ('BarcodeDetector' in window ? '<button type="button" class="btn ghost" id="rgSc">' + SCAN + ' Scanner l\'étiquette</button>' : '') +
      '<button type="button" class="btn ghost" id="rgPh">Photo de l\'étiquette</button>' +
      '<button type="button" class="btn ghost" id="rgBmw">Chercher chez BMW (par le VIN)</button>' +
      '<button type="button" class="btn ghost" id="rgOcc">Pièce d\'occasion : créer un numéro</button></div>' +
      (fromName ? '<button type="button" class="btn ghost full" id="rgNm" style="margin-top:8px">Prendre le numéro écrit dans le nom : <b>' + esc(fromName) + '</b></button>' : '') +
      '<div class="small muted" id="rgInfo" style="margin:8px 0 2px"></div>' +
      '<label class="field"><span>Référence</span><input class="input" id="rgR" maxlength="60" placeholder="ex. 34526771776" autocomplete="off"></label>' +
      '<label class="row" style="gap:8px;margin:4px 0 10px"><input type="checkbox" id="rgPr"' + (occ ? ' checked' : '') + ' style="width:20px;height:20px;accent-color:var(--vert)"> Imprimer l\'étiquette à coller sur la pièce</label>' +
      '<button class="btn full" id="rgOk">Enregistrer la référence</button>', function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); }, info = function (t) { $('rgInfo').textContent = t || ''; }, made = false;
        var put = function (r, t) { $('rgR').value = refClean(r); info(t || ''); var w = $('rgOk').parentNode.querySelector('.su-dup'); if (w) w.remove(); $('rgOk')._ok = false; };
        if ($('rgSc')) $('rgSc').onclick = function () { scan(function (c) { put(c, 'Lu sur le code-barres.'); }); };
        $('rgPh').onclick = function () { refPhoto(info, function (r) { if (!r || !(r.reference || r.ecrit)) return info('Référence pas trouvée sur la photo : reprenez-la de plus près.'); put(r.reference || r.ecrit, 'Lu sur l\'étiquette : ' + (r.ecrit || r.reference) + (r.sur ? '' : ' · pas sûr, comparez avec l\'étiquette')); }); };
        $('rgBmw').onclick = function () { close(); location.hash = '#/vin'; a.toast('Trouvez la pièce dans le catalogue, puis revenez donner sa référence'); };
        $('rgOcc').onclick = function () { made = true; $('rgPr').checked = true; put(ownRef(p), 'Numéro créé pour cette pièce d\'occasion (même forme que BMW, groupe ' + grpOf(p) + '). Collez l\'étiquette sur la pièce.'); };
        if ($('rgNm')) $('rgNm').onclick = function () { put(fromName, 'Numéro pris dans le nom.'); };
        $('rgOk').onclick = function () {
          var b = this, r = refClean($('rgR').value); if (!r) return a.toast('Écrivez, scannez ou créez la référence');
          var h = refHit(r, p.id);
          if (h.same) return a.toast('Déjà prise par : ' + h.same.name + ' (jamais deux produits avec la même référence)');
          if (h.near && !b._ok) { b._ok = true; var box = document.createElement('div'); box.className = 'note warn su-dup'; box.innerHTML = '<b>Peut-être la même pièce</b><br>« ' + esc(h.near.name) + ' » a la référence ' + esc(h.near.ref) + ' (mêmes 7 derniers chiffres). Vérifiez ; touchez encore pour enregistrer quand même.'; b.parentNode.insertBefore(box, b); return; }
          b.disabled = true; var d = { ref: r, updatedAt: Date.now(), updatedBy: a.S.tag }; if (made && !p.cond && p.cat === 'bmw') d.cond = 'occasion';
          a.db.collection('products').doc(p.id).update(d).then(function () {
            p.ref = r; if (d.cond) p.cond = d.cond; a.log('stock', a.myName() + ' a donné la référence ' + r + ' à « ' + p.name + ' »' + (made ? ' (numéro créé, pièce d\'occasion)' : ''));
            a.toast('Référence enregistrée'); var pr = $('rgPr').checked; close(); if (pr) labelPrint(p, 1); if (done) done(r);
          }, function () { b.disabled = false; a.toast('Enregistrement refusé, réessayez'); });
        };
      });
  }
  /* Étiquette à coller sur la pièce : nom, référence en gros (groupée comme BMW), état, code QR qui contient la référence (le scanner du logiciel la retrouve). */
  function labelPrint(p, n) {
    var a = A(), esc = a.esc, w = window.open('', '_blank'); if (!w) return a.toast('Autorisez les fenêtres pour imprimer');
    w.document.write('<p style="font:14px sans-serif;padding:20px">Préparation de l\'étiquette…</p>');
    loadQr().then(function (Q) {
      var C = window.SU_COND || {}, cell = '<div class="lab"><div class="t"><b>' + esc(p.name || '') + '</b><i>' + esc(refShow(p.ref)) + '</i>' + (p.cond ? '<span>' + esc(C[p.cond] || p.cond) + '</span>' : '') + '<small>Saloum Automobile</small></div>' + qrSvg(Q, String(p.ref)) + '</div>', cells = '';
      for (var i = 0; i < Math.max(1, Math.min(60, n || 1)); i++) cells += cell;
      w.document.open();
      w.document.write('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Étiquette ' + esc(p.ref) + '</title><style>@page{size:A4;margin:8mm}body{margin:0;font-family:Arial,sans-serif}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}.lab{border:0.3mm dashed #bbb;border-radius:2mm;height:30mm;padding:2mm 2.5mm;display:flex;gap:2mm;align-items:center;break-inside:avoid;overflow:hidden}.t{flex:1;min-width:0;display:flex;flex-direction:column;gap:0.7mm;font-size:8pt;line-height:1.15}.t b{font-size:8pt;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.t i{font-style:normal;font-weight:700;font-size:12pt;letter-spacing:.3px}.t span{color:#444}.t small{color:#c8101e;font-size:6.5pt;font-weight:700}svg{width:22mm;height:22mm;flex:0 0 22mm}.bar{font:13px Arial;padding:8px 0 10px}@media print{.bar{display:none}}</style></head><body><div class="bar">Étiquette de ' + esc(p.name || '') + ' · <button onclick="print()">Imprimer</button></div><div class="grid">' + cells + '</div><script>setTimeout(function(){print()},500)<\/script></body></html>');
      w.document.close();
      a.log('stock', a.myName() + ' a imprimé l\'étiquette de « ' + p.name + ' » (' + p.ref + ')');
    }).catch(function () { w.close(); a.toast('Impossible de préparer l\'étiquette, réessayez'); });
  }
  /* ---------- Fiches en double et fusion (demande du propriétaire, 08/12/2026 : « jamais de doublons ») ----------
     Deux fiches sont en double si elles ont le même nom (sans tenir compte des accents, espaces, tirets) ou la même référence (mêmes 7 derniers chiffres).
     Fusionner : on garde une fiche ; le stock des autres y passe par de vrais mouvements (sortie / entrée « Fusion »), ce qui lui manque est repris
     (référence, code-barres, photo, place, prix, prix d'achat…), les anciens noms et références restent cherchables (aka). Les autres fiches sont
     cachées (mergedInto), jamais effacées : factures, mouvements et historique ne bougent pas. */
  function normN(t) { return String(t || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, ''); }
  /* Fiches à compléter partout où les produits s'affichent (demande du propriétaire, 08/12/2026 : « sans exceptions ») :
     fixKit(redraw) = la rangée de touches (bar), le filtre (apply), l'en-tête « Fusionner… » des doublons (head), la bannière (banner),
     la touche 📷 (shot) et les gestes (wire). Branché : Nouvelle vente, Produits, Entrepôts, Rayons, Nouvel achat, Pièce par le VIN. */
  var FIXK = [['ref', 'Sans réf.'], ['prix', 'Sans prix'], ['nom', 'Sans nom'], ['place', 'Place à préciser'], ['photo', 'Sans photo'], ['dbl', 'En double']], fixN = 0;
  function fixTest(k, p) {
    if (k === 'ref') return !String(p.ref || '').trim();
    if (k === 'prix') return !(+p.price > 0) && p.unit !== 'service';
    if (k === 'nom') { var n = String(p.name || '').trim(); return n.length < 3 || /^[\d\s.\-]+$/.test(n); }
    if (k === 'photo') return !(p.photo || (p.photos || []).length);
    if (k === 'place') return !SU_IS_AGRO(p.cat) && p.unit !== 'service' && !!placeVague(p);
    return false;
  }
  function fixKit(redraw) {
    var a = A(), esc = a.esc, rw = a.S.owner && !a.S.ro, k = { on: '', id: 'fx' + (++fixN), grps: [], pl: [], ps: [], n: 0 }, heads = {};
    var P = function (x) { return x && x.p && x.p.id ? x.p : x; };
    var bar = function () { return document.querySelector('[data-fixbar="' + k.id + '"]'); };
    k.bar = function () { return a.S.owner ? '<div class="chips pos-fix" data-liste="opt" data-lab="Fiches à compléter" data-fixbar="' + k.id + '" role="group" aria-label="Fiches à compléter">' + FIXK.map(function (f) { return '<button type="button" class="chip" data-f="' + f[0] + '">' + f[1] + ' <span class="fx-n"></span></button>'; }).join('') + '</div>' : ''; };
    k.apply = function (l) {
      heads = {}; k.grps = []; k.pl = []; var b = bar(); if (!b) return l;
      var ps = k.ps = (l || []).map(P), dg = dupGroups(ps);
      [].forEach.call(b.querySelectorAll('[data-f]'), function (x) { var f = x.dataset.f, n = f === 'dbl' ? dg.length : ps.filter(function (p) { return fixTest(f, p); }).length; x.querySelector('.fx-n').textContent = '(' + a.fmt(n) + ')'; x.classList.toggle('on', k.on === f); });
      if (!k.on) return l;
      if (k.on === 'dbl') { var by = {}, out = []; (l || []).forEach(function (x) { by[P(x).id] = x; }); k.grps = dg; dg.forEach(function (g, i) { heads[g.items[0].id] = i; g.items.forEach(function (p) { if (by[p.id]) out.push(by[p.id]); }); }); k.n = dg.length; return out; }
      var r = (l || []).filter(function (x) { return fixTest(k.on, P(x)); }); if (k.on === 'place') k.pl = r.map(P); k.n = r.length; return r;
    };
    k.head = function (x) { var p = P(x), i = p && heads[p.id]; if (i === undefined) return ''; var g = k.grps[i]; return '<div class="pl-grp fx-grp"><span><b>' + g.items.length + ' fiches</b> · ' + esc(g.why) + '</span>' + (rw ? '<button type="button" class="btn sm" data-fxmerge="' + i + '">Fusionner…</button>' : '') + '</div>'; };
    k.banner = function () {
      if (!rw || !k.on || k.on === 'dbl') return '';
      if (k.on === 'photo') { var old = k.ps.filter(function (p) { return isData(p.photo) || (p.photos || []).some(isData); }).length; return '<div class="pl-grp fx-grp"><span><b>' + a.fmt(k.n) + ' pièce(s)</b> sans photo · touchez 📷 : l\'appareil photo s\'ouvre, la photo part chez Cloudflare' + (old ? ' · ' + old + ' fiche(s) gardent encore leurs photos à l\'ancienne' : '') + '</span>' + (old ? '<button type="button" class="btn sm" data-fxcloud="1">Ranger chez Cloudflare</button>' : '') + '</div>'; }
      if (k.on === 'place' && k.n) return '<div class="pl-grp fx-grp"><span><b>' + a.fmt(k.n) + ' pièce(s)</b> dont la place est à préciser · l\'assistant cherche la place d\'une pièce quand vous l\'ouvrez</span><button type="button" class="btn sm" data-fxplace="1">Chercher chez BMW maintenant</button></div>';
      return '';
    };
    k.shot = function (x) { var p = P(x); return k.on === 'photo' && rw && p ? '<button type="button" class="pl-shot" data-fxshot="' + esc(p.id) + '" aria-label="Photographier ' + esc(p.name) + '">📷</button>' : ''; };
    k.empty = function () { return k.on ? 'Rien à compléter ici.' : ''; };
    k.wire = function (list) {
      var b = bar(); if (b) b.onclick = function (e) { var x = e.target.closest('[data-f]'); if (!x) return; k.on = k.on === x.dataset.f ? '' : x.dataset.f; redraw(); };
      if (!list || list._fx) return; list._fx = 1;
      list.addEventListener('click', function (e) {
        var t = e.target, s = t.closest('[data-fxshot]'), m = t.closest('[data-fxmerge]'), c = t.closest('[data-fxcloud]'), pb = t.closest('[data-fxplace]');
        if (!s && !m && !c && !pb) return; e.preventDefault(); e.stopImmediatePropagation();
        if (s) { var sp = k.ps.filter(function (p) { return p.id === s.dataset.fxshot; })[0]; if (sp) shoot(sp, function () { redraw(); var nx = list.querySelector('[data-fxshot]'); if (nx) { nx.classList.add('pl-next'); try { nx.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (z) {} } }); return; }
        if (m) { var g = k.grps[+m.dataset.fxmerge]; if (g) mergeSheet(g, redraw); return; }
        if (c) { c.disabled = true; photosToCloud(k.ps, function (txt) { c.textContent = txt; }).then(function (n) { a.toast(n + ' fiche(s) : photos chez Cloudflare'); redraw(); }); return; }
        pb.disabled = true; placeFind(k.pl, function (txt) { pb.textContent = txt; }).then(function (n) { a.toast(n ? 'Place trouvée pour ' + n + ' pièce(s)' : 'Aucune place trouvée'); redraw(); });
      }, true);
    };
    return k;
  }
  function dupGroups(list) {
    var par = {}, find = function (x) { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }, why = {}, byN = {}, byR = {};
    (list || []).forEach(function (p) { par[p.id] = p.id; });
    var join = function (x, y, w) { var r1 = find(x), r2 = find(y), ws = (why[r1] || '').split(' · ').concat((why[r2] || '').split(' · '), [w]).filter(function (v, k, arr) { return v && arr.indexOf(v) === k; }); if (r1 !== r2) par[r2] = r1; why[r1] = ws.join(' · '); };
    (list || []).forEach(function (p) {
      var n = normN(p.nameOwn || p.name); /* v1021 : le nom du gérant, sinon deux qualités d'une même pièce (même nom d'origine) seraient dites « en double » */ if (n.length >= 3) { if (byN[n]) join(byN[n], p.id, 'même nom'); else byN[n] = p.id; }
      var r = String(p.ref || '').replace(/\s/g, '').toUpperCase(), d = r.replace(/\D/g, ''), k = d.length >= 7 && d === r ? 'd' + d.slice(-7) : r ? 'r' + r : '';
      if (k) { if (byR[k]) join(byR[k], p.id, 'même référence'); else byR[k] = p.id; }
    });
    var g = {}; (list || []).forEach(function (p) { var r = find(p.id); (g[r] = g[r] || []).push(p); });
    return Object.keys(g).filter(function (k) { return g[k].length > 1; }).map(function (k) { return { items: g[k], why: why[k] || 'même nom' }; });
  }
  function mergeSheet(grp, done) {
    var a = A(), esc = a.esc, tot = function (p) { return Object.keys(p.stock || {}).reduce(function (s, k) { return s + (+p.stock[k] || 0); }, 0); };
    var score = function (p) { return (p.ref ? 4 : 0) + (p.price > 0 ? 2 : 0) + (p.photo ? 1 : 0) + tot(p) / 1000; };
    var items = grp.items.slice().sort(function (x, y) { return score(y) - score(x); });
    if (!a.S.manager && !(a.S.owner && !a.S.ro)) return a.toast('Seul le gérant peut fusionner des fiches');
    a.sheet('<h2>Fusionner les fiches en double</h2><div class="muted small" style="margin-top:-6px">' + esc(grp.why) + ' · ' + items.length + ' fiches. Choisissez celle à garder ; les autres y seront réunies.</div>' +
      '<div class="list" style="margin-top:8px">' + items.map(function (p, i) {
        return '<label class="item" style="gap:10px;align-items:center"><input type="radio" name="mk" value="' + esc(p.id) + '"' + (i ? '' : ' checked') + ' style="width:20px;height:20px;accent-color:var(--vert)">' + thumb(p, 40) +
          '<span class="grow"><b>' + esc(p.name || '(sans nom)') + '</b><br><span class="small muted">' + (p.ref ? 'Réf. ' + esc(refShow(p.ref)) : 'Sans référence') + ' · ' + (p.price > 0 ? a.fmt(p.price) + ' F' : 'sans prix') + ' · stock ' + a.fmt(tot(p)) + '</span></span></label>';
      }).join('') + '</div>' +
      '<div class="note small" style="margin:8px 0">Le stock des autres fiches passe dans la fiche gardée (mouvements « Fusion »). Ce qui manque à la fiche gardée (référence, photo, place, prix…) est repris. Rien n\'est effacé : les factures d\'avant restent.</div>' +
      '<button class="btn full" id="mgOk">Fusionner</button>', function (el, close) {
        el.querySelector('#mgOk').onclick = function () {
          var b = this, keep = (el.querySelector('input[name=mk]:checked') || {}).value, A1 = items.filter(function (x) { return x.id === keep; })[0], rest = items.filter(function (x) { return x.id !== keep; });
          if (!A1) return;
          var neg = rest.filter(function (x) { return Object.keys(x.stock || {}).some(function (k) { return +x.stock[k] < 0; }); })[0];
          if (neg) return a.toast('« ' + neg.name + ' » a un stock négatif : corrigez-le d\'abord');
          if (!b._ok) { b._ok = true; b.textContent = 'Touchez encore pour fusionner ' + rest.length + ' fiche(s) dans « ' + (A1.name || '') + ' »'; return; }
          b.disabled = true; b.textContent = 'Fusion en cours…';
          var mv = [], up = { updatedAt: Date.now(), updatedBy: a.S.tag }, aka = (A1.aka || []).slice(), cur = Object.assign({}, A1), privJobs = [];
          rest.forEach(function (x) {
            Object.keys(x.stock || {}).forEach(function (k) { var q = +x.stock[k] || 0; if (q > 0) mv.push([x, k, q]); });
            ['ref', 'barcode', 'photo', 'place', 'cond', 'warranty', 'partBrand', 'desc', 'family'].forEach(function (f) { if (!cur[f] && x[f]) { up[f] = cur[f] = x[f]; } });
            if (!(cur.price > 0) && x.price > 0) up.price = cur.price = x.price;
            if ((x.photos || []).length && !(cur.photos || []).length) up.photos = cur.photos = x.photos;
            if ((x.models || []).length) { var m = (cur.models || []).slice(); x.models.forEach(function (y) { if (m.indexOf(y) < 0) m.push(y); }); up.models = cur.models = m.slice(0, 40); }
            [x.name, x.ref, x.barcode].forEach(function (t) { if (t && t !== cur.name && t !== cur.ref && aka.indexOf(t) < 0) aka.push(t); });
          });
          if (aka.length) up.aka = aka.slice(0, 30);
          if (canCost()) privJobs = [keep].concat(rest.map(function (x) { return x.id; })).map(function (id) { return a.db.collection('productsPrivate').doc(id).get().then(function (d) { return d.exists ? d.data() : {}; }, function () { return {}; }); });
          var why = 'Fusion · ' + String(A1.name || '').slice(0, 60);
          mv.reduce(function (pr, m) { return pr.then(function () { return applyMove(m[0].id, m[1], 'sortie', m[2], why, 'fusion:' + keep).then(function () { return applyMove(keep, m[1], 'entree', m[2], 'Fusion · ' + String(m[0].name || '').slice(0, 60), 'fusion:' + keep); }); }); }, Promise.resolve())
            .then(function () { return a.db.collection('products').doc(keep).update(up); })
            .then(function () { return Promise.all(privJobs); })
            .then(function (pv) {
              var jobs = [];
              if (pv && pv.length) { var k0 = pv[0] || {}, add = {}; pv.slice(1).forEach(function (o) { ['cost', 'gros', 'rev', 'avg'].forEach(function (f) { if (!(k0[f] > 0) && o[f] > 0 && !(add[f] > 0)) add[f] = o[f]; }); }); if (Object.keys(add).length) { add.updatedAt = Date.now(); add.updatedBy = a.S.email; jobs.push(a.db.collection('productsPrivate').doc(keep).set(add, { merge: true })); } }
              rest.forEach(function (x) { jobs.push(a.db.collection('products').doc(x.id).update({ mergedInto: keep, visible: false, mergedAt: Date.now(), mergedBy: a.S.tag, updatedAt: Date.now(), updatedBy: a.S.tag })); });
              return Promise.all(jobs);
            })
            .then(function () { a.log('stock', a.myName() + ' a fusionné ' + rest.map(function (x) { return '« ' + x.name + ' »'; }).join(', ') + ' dans « ' + A1.name + ' »'); a.toast('Fiches fusionnées'); close(); if (done) done(keep); },
              function (e) { b.disabled = false; b._ok = false; b.textContent = 'Fusionner'; a.toast('Fusion arrêtée : ' + (e && e.message === 'NEG' ? 'stock insuffisant' : 'réessayez') + '. Ce qui est fait reste noté.'); });
        };
      });
  }
  /* ---------- Prix minimum (demande du propriétaire, 07/12/2026) ----------
     Le prix en gros (productsPrivate.gros, jamais vu du vendeur) est le plus bas prix permis quand un client demande une réduction.
     Sans prix en gros : toujours plus que le prix d'achat (jamais au prix d'achat). Seul Mandiaye (et le compte de l'entreprise : SU_OWNERS, S.manager)
     descend plus bas, en touchant une 2e fois la touche. Branché : caisse, devis, « Modifier la facture », pièce d'une réparation, et le relais. */
  function minOf(pid) {
    var a = A(); if (!pid || !canCost()) return Promise.resolve({ min: 0 });
    var get = function (c) { return a.db.collection(c).doc(pid).get().then(function (d) { return d.exists ? d.data() : {}; }, function () { return {}; }); };
    var pp = (cache.products || []).filter(function (x) { return x.id === pid; })[0];
    return Promise.all([pp ? pp : get('products'), cache.priv && cache.priv[pid] ? cache.priv[pid] : get('productsPrivate')]).then(function (r) {
      var p = r[0] || {}, c = r[1] || {}, g = Math.round(+c.gros || 0), k = Math.round(+c.cost || 0);
      if (p.unit === 'service') return { min: 0 };
      var px = Math.round(+p.price || 0); return g > 0 ? { min: g, src: 'gros', px: px } : (!p.own && k > 0) ? { min: k + 1, src: 'achat', px: px } : { min: 0, px: px };
    });
  }
  /* pxGate : au début d'un onclick (comme SU.dupGate). Prix bons : la touche continue toute seule. Prix trop bas : montré au-dessus de la touche ;
     Mandiaye touche encore pour vendre quand même, les autres doivent remonter le prix. lines : [{ pid, name, price, unit?, kind? }]. */
  function pxGate(btn, lines) {
    var a = A(); if (!btn) return false;
    if (btn._pxOk) { btn._pxOk = false; return false; }
    if (btn._pxBusy) return true;
    lines = (lines || []).filter(function (l) { return l && l.pid && l.unit !== 'service' && l.kind !== 'mo' && l.kind !== 'diag'; });
    if (!lines.length || !canCost()) return false;
    btn._pxBusy = true; var was = btn.disabled; btn.disabled = true;
    var old = btn.parentNode && btn.parentNode.querySelector('.su-px'); if (old) old.remove();
    var pass = function () { btn._pxBusy = false; btn.disabled = was; btn._pxOk = true; if (btn.onclick) btn.onclick.call(btn); };
    Promise.all(lines.map(function (l) { return minOf(l.pid).then(function (m) { var v = Math.round(+l.price || 0); return m.min > 0 && v < m.min ? { l: l, m: m } : m.px > 0 && v >= 5 * m.px ? { l: l, m: m, hi: true } : null; }); })).then(function (r) {
      var all = r.filter(Boolean), bad = all.filter(function (b) { return !b.hi; }), hi = all.filter(function (b) { return b.hi; }); if (!all.length) return pass();
      btn._pxBusy = false; btn.disabled = was; var boss = !!a.S.manager;
      /* Prix écrit au moins 5 fois plus haut que celui de la fiche : presque toujours un zéro en trop (v987). On le montre, une 2e touche continue. */
      if (!bad.length) { var bh = document.createElement('div'); bh.className = 'note warn su-px'; bh.innerHTML = '<div><b>Prix très haut : un zéro en trop ?</b><br>' + hi.slice(0, 6).map(function (b) { return '• ' + a.esc(b.l.name || '') + ' : ' + a.fmt(b.l.price) + ' F, la fiche dit ' + a.fmt(b.m.px) + ' F'; }).join('<br>') + '<br>Corrigez, ou touchez encore la touche si c\'est bien ce prix.</div>'; if (btn.parentNode) btn.parentNode.insertBefore(bh, btn); try { bh.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} btn._pxOk = true; return a.toast('Prix très haut : vérifiez les zéros'); }
      var box = document.createElement('div'); box.className = 'note warn su-px';
      box.innerHTML = '<div><b>Prix trop bas</b><br>' + bad.slice(0, 6).map(function (b) { return '• ' + a.esc(b.l.name || '') + ' : ' + a.fmt(b.l.price) + ' F, minimum ' + a.fmt(b.m.min) + ' F' + (b.m.src === 'gros' ? ' (prix en gros)' : ' (plus que le prix d\'achat)'); }).join('<br>') +
        '<br>' + (boss ? 'Vous pouvez vendre plus bas : touchez de nouveau la touche pour confirmer.' : 'Seul Mandiaye peut vendre sous ce prix. Remontez le prix.') + '</div>';
      if (btn.parentNode) btn.parentNode.insertBefore(box, btn); try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      if (boss) btn._pxOk = true;
      a.toast(boss ? 'Prix sous le minimum : touchez encore pour confirmer' : 'Prix trop bas : seul Mandiaye peut vendre sous ce prix');
    }, pass);
    return true;
  }
  /* ---------- Prix et références à compléter (demande du propriétaire, 07/12/2026, menu Produits, #/prix) ----------
     Les produits sans prix de vente, sans prix d'achat, sans prix en gros ou sans référence : on écrit ce qui manque ligne par ligne, sans ouvrir chaque fiche. */
  window.SU_VIEWS.prix = function (tab) {
    var a = A(), esc = a.esc;
    if (!a.S.owner || !canCost()) { a.shell('prix', '<div class="stack"><div class="empty">Réservé au gérant.</div></div>'); return; }
    var T = [['vente', 'Sans prix de vente'], ['achat', 'Prix d\'achat à remplir'], ['gros', 'Sans prix en gros'], ['ref', 'Sans référence']];
    var cur = T.some(function (t) { return t[0] === tab; }) ? tab : 'vente', q = '', shown = 40, all = [], tmr = 0, RO = a.S.ro;
    a.shell('prix', '<div class="stack"><div class="head"><div><h1>Prix et références à compléter</h1><div class="muted">Écrivez ce qui manque, ligne par ligne. Le prix en gros est le plus bas prix permis quand un client demande une réduction ; sans prix en gros, on vend toujours plus cher que le prix d\'achat.</div></div></div>' +
      '<div class="chips" id="pxT"></div><label class="search">' + a.I.search + '<input id="pxQ" type="search" autocomplete="off" placeholder="Chercher : nom ou référence" aria-label="Chercher un produit"></label>' +
      '<div id="pxB"></div><div class="card list" id="pxL"><div class="empty">Chargement…</div></div><div id="pxMore"></div></div>');
    var $ = function (id) { return document.getElementById(id); };
    var need = function (p, k) {
      var pv = (cache.priv || {})[p.id] || {}, svc = p.unit === 'service';
      if (k === 'vente') return !(+p.price > 0);
      if (k === 'achat') return !svc && !p.own && !pv.noCost && pv.kind !== 'service' && !(+pv.cost > 0);
      if (k === 'gros') return !svc && !(+pv.gros > 0);
      return !String(p.ref || '').trim();
    };
    var rows = function () { return window.SU_CHERCHE(all.filter(function (p) { return !p.archived && need(p, cur); }), q); };
    var propose = function (p, taken) { var r = refFromName(p.name); if (r && !all.some(function (x) { return x.id !== p.id && x.ref === r; }) && taken.indexOf(r) < 0) return r; return nextRef(SU_IS_AGRO(p.cat) || p.own, taken); };
    var draw = function () {
      if (!$('pxL')) return;
      $('pxT').innerHTML = T.map(function (t) { var n = all.filter(function (p) { return !p.archived && need(p, t[0]); }).length; return '<button type="button" class="chip' + (t[0] === cur ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + ' (' + a.fmt(n) + ')</button>'; }).join('');
      var l = rows(), taken = [];
      $('pxB').innerHTML = cur === 'ref' && l.length && !RO ? '<button class="btn ghost" id="pxAll">Donner une référence à toutes (' + a.fmt(l.length) + ')</button>' : '';
      $('pxL').innerHTML = l.length ? l.slice(0, shown).map(function (p) {
        var pv = (cache.priv || {})[p.id] || {}, svc = p.unit === 'service', inp = function (k, v, ph) { return '<label class="field" style="flex:1 1 110px;margin:0"><span>' + ph + '</span><input class="input" type="number" inputmode="numeric" min="0" data-k="' + k + '" value="' + (v > 0 ? Math.round(v) : '') + '"' + (RO ? ' disabled' : '') + '></label>'; };
        var body = cur === 'ref'
          ? '<div class="row" style="gap:6px;flex-wrap:wrap"><input class="input" style="flex:1 1 150px" data-k="ref" maxlength="60" placeholder="' + esc(propose(p, taken)) + '"' + (RO ? ' disabled' : '') + '>' + (function () { taken.push(propose(p, taken)); return ''; })() +
            ('BarcodeDetector' in window ? '<button type="button" class="icon-btn" data-sc="1" aria-label="Scanner la référence" title="Scanner le code-barres">' + SCAN + '</button>' : '') +
            '<button type="button" class="icon-btn" data-ph="1" aria-label="Photo de l\'étiquette" title="Photographier l\'étiquette">' + a.I.camera + '</button></div><div class="small muted" data-inf="1">Vide : la référence grise est donnée.</div>'
          : '<div class="row" style="gap:6px;flex-wrap:wrap">' + (svc || p.own ? '' : inp('cost', pv.cost, 'Prix d\'achat')) + (svc ? '' : inp('gros', pv.gros, 'Prix en gros')) + inp('price', p.price, 'Prix de vente') + '</div>' + (cur === 'achat' && !RO ? '<button type="button" class="btn sm ghost" data-z0="1" style="margin-top:6px">Sans prix d\'achat</button>' : '');
        return '<div class="item" data-id="' + esc(p.id) + '" style="display:block"><div class="row" style="gap:8px"><span class="grow"><b>' + esc(p.name || '') + '</b><div class="small muted">' + esc(p.ref ? 'Réf. ' + p.ref : 'Sans référence') + ' · ' + esc(catOf(p.cat).label || '') + '</div></span>' +
          (RO ? '' : '<button type="button" class="btn sm" data-go="1">Enregistrer</button>') + '</div>' + body + '</div>';
      }).join('') : '<div class="empty">Rien à compléter ici.</div>';
      $('pxMore').innerHTML = l.length > shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(l.length - shown) + ' restants)</button>' : '';
      var mb = $('moreBtn'); if (mb) mb.onclick = function () { shown += 40; draw(); };
      var ab = $('pxAll'); if (ab) ab.onclick = function () {
        if (!this.dataset.s) { this.dataset.s = 1; this.textContent = 'Confirmer : ' + a.fmt(l.length) + ' références (numéro du nom, sinon SA- / AG-)'; return; }
        this.disabled = true; var tk = [], jobs = l.map(function (p) { var r = propose(p, tk); tk.push(r); return a.db.collection('products').doc(p.id).update({ ref: r, updatedAt: Date.now(), updatedBy: a.S.tag }); });
        Promise.all(jobs).then(function () { a.log('stock', a.myName() + ' a donné une référence à ' + l.length + ' produit(s)'); a.toast('Références données'); }, function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    };
    $('pxT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; cur = b.dataset.t; shown = 40; try { history.replaceState(null, '', '#/prix/' + cur); } catch (x) {} draw(); };
    $('pxQ').oninput = function () { var v = this.value.trim(); clearTimeout(tmr); tmr = setTimeout(function () { q = v; shown = v ? window.SU_CHERCHE.N : 40; draw(); }, 170); };
    $('pxL').onclick = function (e) {
      var it = e.target.closest('[data-id]'); if (!it) return; var p = all.filter(function (x) { return x.id === it.dataset.id; })[0]; if (!p) return;
      var inf = function (t) { var x = it.querySelector('[data-inf]'); if (x) x.textContent = t; }, rf = it.querySelector('[data-k="ref"]');
      if (e.target.closest('[data-sc]')) return scan(function (c) { rf.value = refClean(c); inf('Scannée : vérifiez avec l\'étiquette, puis Enregistrer.'); });
      if (e.target.closest('[data-ph]')) return refPhoto(inf, function (r) { if (!r || !r.reference) return inf('Référence pas trouvée sur la photo : reprenez-la de plus près, ou écrivez-la.'); rf.value = refClean(r.reference); inf('Lu sur l\'étiquette : ' + (r.ecrit || r.reference) + (r.sur ? '' : ' · pas sûr, comparez') + '. Puis Enregistrer.'); });
      var z0 = e.target.closest('[data-z0]'); if (z0) { /* pas acheté : 0 F d'achat, ce n'est pas un oubli (demande du propriétaire, 15/12/2026) */
        z0.disabled = true; return a.db.collection('productsPrivate').doc(p.id).set({ noCost: true, updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true }).then(function () { a.log('stock', a.myName() + ' a marqué « ' + p.name + ' » sans prix d\'achat'); a.toast('Noté : sans prix d\'achat'); }, function (er) { z0.disabled = false; a.toast('Refusé (' + (er.code || 'erreur') + ')'); });
      }
      var go = e.target.closest('[data-go]'); if (!go) return;
      var v = function (k) { var x = it.querySelector('[data-k="' + k + '"]'); return x ? Math.round(+x.value || 0) : null; }, pv0 = (cache.priv || {})[p.id] || {};
      if (cur === 'ref') {
        var r = refClean(rf.value) || rf.placeholder; if (!r) return;
        var dup = all.filter(function (x) { return x.id !== p.id && x.ref === r; })[0]; if (dup) return a.toast('« ' + dup.name + ' » a déjà la référence ' + r);
        go.disabled = true; return a.db.collection('products').doc(p.id).update({ ref: r, updatedAt: Date.now(), updatedBy: a.S.tag }).then(function () { a.log('stock', a.myName() + ' a donné la référence ' + r + ' à « ' + p.name + ' »'); a.toast('Référence enregistrée'); }, function (er) { go.disabled = false; a.toast('Refusé (' + (er.code || 'erreur') + ')'); });
      }
      var price = v('price'), cost = v('cost'), gros = v('gros'), pr = price || +p.price || 0, ct = cost || +pv0.cost || 0, gr = gros || 0;
      if (!(pr > 0)) return a.toast('Écrivez le prix de vente');
      if (gr > pr) return a.toast('Le prix en gros doit être plus bas que le prix de vente');
      if (ct > 0 && gr > 0 && gr <= ct && !go.dataset.ok) { go.dataset.ok = 1; return a.toast('Le prix en gros n\'est pas plus haut que le prix d\'achat : touchez encore pour enregistrer quand même'); }
      if (ct > 0 && ct >= pr && !go.dataset.ok2) { go.dataset.ok2 = 1; return a.toast('Le prix de vente n\'est pas plus haut que le prix d\'achat : touchez encore pour enregistrer quand même'); }
      var jobs = [], pv = {}; if (price && price !== +p.price) jobs.push(a.db.collection('products').doc(p.id).update({ price: price, updatedAt: Date.now(), updatedBy: a.S.tag }));
      if (cost && cost !== +pv0.cost) pv.cost = cost; if (gros && gros !== +pv0.gros) pv.gros = gros;
      if (Object.keys(pv).length) { pv.updatedAt = Date.now(); pv.updatedBy = a.S.email; jobs.push(a.db.collection('productsPrivate').doc(p.id).set(pv, { merge: true })); }
      if (!jobs.length) return a.toast('Rien de nouveau à enregistrer');
      go.disabled = true;
      Promise.all(jobs).then(function () { a.log('stock', a.myName() + ' a complété les prix de « ' + p.name + ' »' + (price ? ' (vente ' + a.fmt(price) + ' F)' : '') + (gros ? ' (en gros ' + a.fmt(gros) + ' F)' : '')); a.toast('Prix enregistrés'); }, function (er) { go.disabled = false; a.toast('Refusé (' + (er.code || 'erreur') + ')'); });
    };
    watchProducts(function (l) { if (l) { all = l; draw(); } });
  };

  /* ---------- Trouver une pièce par le VIN (demande du propriétaire, 08/12/2026, menu Produits, #/vin) ----------
     Mandiaye ne retient pas toutes les références : tout se fait entre le téléphone, la pièce et le logiciel, sans écrire.
     1. Le VIN (7 à 17 caractères) : écrit, scanné (code-barres) ou lu sur la photo de la carte grise / du pare-brise (relais /wa/cg).
     2. Le catalogue BMW de cette voiture (RealOEM, 7zap, Leebmann24) s'ouvre avec le VIN copié : toutes les pièces, les dessins et leur place.
     3. Une capture d'écran du catalogue est lue (relais /wa/ref, mode catalogue) : chaque pièce est cherchée dans notre stock, sinon « + Nouveau produit ».
     4. Le logiciel apprend : les pièces déjà vendues ou posées sur cette voiture et sur le même modèle (code type du VIN, ou le modèle écrit). */
  window.SU_VIEWS.vin = function (arg) {
    var a = A(), esc = a.esc, vin = a.vinClean ? a.vinClean(decodeURIComponent(arg || '')) : '', prods = [], cat = null;
    var $ = function (id) { return document.getElementById(id); };
    a.shell('vin', '<div class="stack su-pad"><div class="head"><div><h1>Trouver une pièce par le VIN</h1><div class="muted">Le VIN, puis le catalogue BMW de la voiture : toutes ses pièces, leur dessin et leur place. Le logiciel cherche ensuite chaque pièce dans notre stock.</div></div></div>' +
      '<div class="card"><div class="card-h">1. Le VIN de la voiture</div><div class="row" style="gap:6px;flex-wrap:wrap"><input class="input" id="vnQ" style="flex:1 1 200px;text-transform:uppercase" maxlength="20" autocomplete="off" placeholder="VIN : 7 à 17 caractères" value="' + esc(vin) + '">' +
        ('BarcodeDetector' in window ? '<button type="button" class="icon-btn" id="vnSc" aria-label="Scanner le VIN" title="Scanner le code-barres du VIN">' + SCAN + '</button>' : '') + '</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px"><button type="button" class="btn ghost sm" id="vnCG">Photo de la carte grise ou du VIN</button><button type="button" class="btn ghost sm" id="vnCGg">Choisir une photo (galerie)</button>' + (a.cgWaOk && a.cgWaOk() ? '<button type="button" class="btn ghost sm" id="vnCGw">Photo reçue sur WhatsApp</button>' : '') + '<button type="button" class="btn sm" id="vnGo">Voir cette voiture</button></div><div class="small muted" id="vnI"></div></div>' +
      '<div id="vnR"></div></div>');
    var info = function (t) { $('vnI').textContent = t || ''; };
    var refit = null; /* la liste « Nos pièces pour cette voiture » se refait une fois si les produits arrivent après la voiture */
    watchProducts(function (l) { if (l) { prods = l; if (refit) { var f = refit; refit = null; f(); } } });
    var norm = function (r) { return String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    var findRef = function (r) { var n = norm(r); if (n.length < 7) return []; var s7 = n.slice(-7); return prods.filter(function (p) { var q = norm(p.ref); return q && !p.archived && (q === n || (q.length >= 7 && (n.slice(-q.length) === q || q.slice(-7) === s7))); }); };
    var mkey = function (m) { return String(m || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); };
    var once = function (k) { return new Promise(function (ok) { var un = a.live(k).onSnapshot(function (q) { setTimeout(function () { un(); }, 0); ok(q.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); })); }, function () { ok([]); }); }); };
    var stockLine = function (p) { var q = +qtyAt(p, ALL) || 0; return '<a class="small" href="#/stock/' + encodeURIComponent(p.id) + '">En stock : ' + a.qty(q) + ' · ' + a.fmt(p.promo || p.price || 0) + ' F</a>'; };
    var show = function () {
      var v = a.vinClean($('vnQ').value); $('vnQ').value = v; var bad = a.vinBad(v); if (!v) return info('Écrivez, scannez ou photographiez le VIN.'); if (bad) return info(bad);
      try { history.replaceState(null, '', '#/vin/' + v); } catch (e) {}
      var s7 = v.slice(-7), tc = a.vinType(v);
      $('vnR').innerHTML = '<div class="empty">Chargement…</div>';
      Promise.all([once('vehicles'), once('repairs'), once('sales')]).then(function (R) {
        var vs = R[0].filter(function (x) { var w = a.vinClean(x.vin); return w && w.slice(-7) === s7; }), car = vs[0] || {};
        var full = v.length === 17 ? v : (a.vinClean(car.vin).length === 17 ? a.vinClean(car.vin) : v); tc = a.vinType(full); var mk = mkey(car.model);
        var same = function (w, model) { w = a.vinClean(w); if (w && w.slice(-7) === s7) return 'car'; if (tc && a.vinType(w) === tc) return 'mod'; if (mk && mkey(model) === mk) return 'mod'; return ''; };
        var used = {};
        var add = function (pid, name, k, at) { if (!pid) return; var u = used[pid] || (used[pid] = { pid: pid, name: name, car: 0, mod: 0, at: 0 }); u[k]++; u.at = Math.max(u.at, at || 0); };
        R[1].forEach(function (r) { if (r.status === 'annulee') return; var k = same(r.vin, r.model); if (k) (r.parts || []).forEach(function (p) { add(p.pid, p.name, k, r.updatedAt || r.createdAt); }); });
        R[2].forEach(function (s) { if (s.status === 'annulee' || !s.vehicle) return; var k = same(s.vehicle.vin, s.vehicle.model); if (k) (s.items || []).forEach(function (i) { add(i.pid, i.name, k, s.createdAt); }); });
        var U = Object.keys(used).map(function (k) { return used[k]; }).sort(function (x, y) { return (y.car - x.car) || (y.mod - x.mod) || (y.at - x.at); });
        var links = [['RealOEM', 'https://www.realoem.com/bmw/enUS/select?vin=' + s7], ['7zap', 'https://7zap.com/en/catalog/cars/bmw/'], ['Leebmann24', 'https://leebmann24.com/']];
        $('vnR').innerHTML =
          '<div class="card"><div class="card-h">La voiture</div>' + (vs.length ? vs.map(function (x) { return '<div><span class="plate">' + esc(x.plate || x.id) + '</span> <b>' + esc([x.brand, x.model, x.year].filter(Boolean).join(' ')) + '</b>' + (x.clientName ? ' · ' + esc(x.clientName) : '') + '</div>'; }).join('') : '<div class="muted">Pas encore enregistrée chez nous.</div>') +
            '<div class="small muted">VIN ' + esc(full) + (full.length < 17 ? ' (7 derniers : ' + esc(s7) + ')' : '') + (tc ? ' · code type BMW ' + esc(tc) : '') + '</div></div>' +
          '<div class="card" id="vnFit"></div>' +
          /* Toutes les pièces de la voiture (demande du propriétaire, 08/12/2026) : RealOEM d'abord (gratuit, la voiture déjà choisie par le VIN, s'ouvre à côté :
             il refuse d'être dans un cadre) ; 7zap reste dans la page mais demande maintenant une inscription gratuite pour les dessins (vu le 08/12/2026). */
          '<div class="card"><div class="card-h">2. Toutes les pièces de cette voiture</div><div class="small muted">Touchez « Ouvrir le catalogue BMW » : il s\'ouvre à côté, la voiture déjà choisie par le VIN. Touchez « Browse Parts », puis le groupe (moteur, freins, carrosserie…), puis le dessin : chaque pièce a son numéro sur le dessin et sa référence.</div>' +
            '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px"><a class="btn sm" target="_blank" rel="noopener" data-cp="1" href="' + links[0][1] + '">Ouvrir le catalogue BMW</a><button type="button" class="btn ghost sm" id="vnCp">Copier le VIN</button></div>' +
            '<div class="small muted" style="margin-top:8px">Autre catalogue, dans la page (7zap : il demande une inscription gratuite pour voir les dessins) :</div><div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px"><button type="button" class="btn ghost sm" data-z="vin">7zap par le VIN</button><button type="button" class="btn ghost sm" data-z="mod">7zap par le modèle</button></div>' +
            '<div id="vnZ" hidden style="margin-top:8px"><div class="row" style="gap:6px;align-items:center;margin-bottom:6px"><span class="small muted grow">VIN : <b>' + esc(full) + '</b></span><button type="button" class="btn ghost sm" id="vnZx">Fermer le catalogue</button></div>' +
              '<iframe id="vnZf" title="Catalogue des pièces BMW" style="width:100%;height:78vh;border:1px solid var(--ligne,#d6e3cf);border-radius:12px;background:#fff" referrerpolicy="no-referrer" loading="lazy"></iframe>' +
              '<div class="small muted" style="margin-top:6px">Pièce trouvée ? Faites une capture d\'écran du dessin avec sa liste, puis « Lire la capture du catalogue » plus bas.</div></div>' +
            '<div class="small muted" style="margin-top:8px">Autres catalogues (s\'ouvrent à part) :</div><div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px">' + links.slice(1).map(function (l) { return '<a class="btn ghost sm" target="_blank" rel="noopener" data-cp="1" href="' + l[1] + '">' + l[0] + '</a>'; }).join('') + '</div></div>' +
          '<div class="card"><div class="card-h">3. La pièce trouvée dans le catalogue</div><div class="small muted">Faites une capture d\'écran de la page du catalogue (avec les références), puis touchez ici : chaque pièce est cherchée dans notre stock.</div>' +
            '<button type="button" class="btn sm" id="vnCat" style="margin-top:8px">Lire la capture du catalogue</button><div class="small muted" id="vnCi"></div><div id="vnCL"></div></div>' +
          '<div class="card"><div class="card-h">Déjà utilisées <span class="muted small">' + U.length + '</span></div><div class="small muted">Pièces déjà vendues ou posées sur cette voiture et sur le même modèle.</div><div class="list">' +
            (U.length ? U.slice(0, 60).map(function (u) { var p = prods.filter(function (x) { return x.id === u.pid; })[0]; return '<div class="item" style="display:block"><b>' + esc(p ? p.name : u.name || '') + '</b>' + (p && p.ref ? ' <span class="small muted">Réf. ' + esc(p.ref) + '</span>' : '') +
              (p ? placeHTML(p, true) : '') + '<div class="small muted">' + (u.car ? 'Cette voiture : ' + u.car + ' fois' : '') + (u.car && u.mod ? ' · ' : '') + (u.mod ? 'Même modèle : ' + u.mod + ' fois' : '') + '</div>' + (p ? stockLine(p) : '') + '</div>'; }).join('') : '<div class="empty">Rien encore : le logiciel apprend à chaque vente et réparation de cette voiture ou de ce modèle.</div>') + '</div></div>';
        /* Nos pièces pour cette voiture (demande du propriétaire, 08/12/2026 : « toutes les pièces adaptées à cette voiture doivent s'afficher, dire si c'est disponible ou pas et leur prix ») :
           code du châssis (F30…) et du moteur (B48…) tirés de la fiche de la voiture, cherchés dans le nom, les véhicules compatibles et les autres noms de chaque pièce ;
           les modèles voisins (même plateforme, ex. F30 / F31) sont montrés à part, « à vérifier ». */
        var fitDraw = function () {
          var bx = $('vnFit'); if (!bx) return;
          if (!prods.length) { refit = fitDraw; bx.innerHTML = '<div class="card-h">Nos pièces pour cette voiture</div><div class="empty">Chargement…</div>'; return; }
          var txt = vs.map(function (x) { return [x.model, x.engine, x.motor, x.brand].join(' '); }).join(' ').toUpperCase();
          var CH = {}, EN = {}; (txt.match(/\b[EFGIU]\d{2}\b/g) || []).forEach(function (c) { CH[c] = 1; }); (txt.match(/\b[BNMS]\d{2}\b/g) || []).forEach(function (c) { if (!CH[c]) EN[c] = 1; });
          var FAM = ['F30 F31 F34 F35 F80', 'F32 F33 F36 F82 F83', 'F20 F21 F22 F23 F87', 'F10 F11 F18 F07', 'G30 G31 G38 G32', 'G20 G21 G28 G80 G81', 'G22 G23 G26 G82 G83', 'G11 G12', 'F01 F02 F03 F04', 'E90 E91 E92 E93', 'E60 E61', 'F15 F85', 'F16 F86', 'E70 E71 E72', 'G05 G06 G07', 'F25 F26', 'G01 G02 G08', 'F48 F49 F39', 'E81 E82 E87 E88'];
          var NB = {}; Object.keys(CH).forEach(function (c) { FAM.forEach(function (f) { var l = f.split(' '); if (l.indexOf(c) >= 0) l.forEach(function (y) { if (!CH[y]) NB[y] = 1; }); }); });
          var ck = Object.keys(CH), ek = Object.keys(EN), nk = Object.keys(NB);
          if (!ck.length && !ek.length) { bx.innerHTML = '<div class="card-h">Nos pièces pour cette voiture</div><div class="small muted">Le modèle de la voiture n\'a pas de code BMW (F30, G05…). Écrivez-le sur la fiche du véhicule (Clients › Véhicules), ou prenez la carte grise en photo : la liste se fera toute seule.</div>'; return; }
          var has = function (h, k) { return k.filter(function (c) { return new RegExp('(^|[^A-Z0-9])' + c + '([^A-Z0-9]|$)').test(h); }); };
          var L = [];
          prods.forEach(function (p) {
            if (!p || p.archived || p.mergedInto || p.own || p.unit === 'service' || SU_IS_AGRO(p.cat)) return;
            var h = [p.name, (p.models || []).join(' '), (p.aka || []).join(' ')].join(' ').toUpperCase(), c = has(h, ck), e = has(h, ek), n = c.length ? [] : has(h, nk);
            if (!c.length && !e.length && !n.length) return;
            L.push({ p: p, q: +qtyAt(p, ALL) || 0, k: c.length ? 0 : e.length ? 1 : 2, why: c.length ? c.join(', ') + ' dans la fiche' : e.length ? 'même moteur ' + e.join(', ') : 'modèle voisin ' + n.join(', ') + ' (à vérifier)' });
          });
          L.sort(function (x, y) { return (x.k - y.k) || ((y.q > 0) - (x.q > 0)) || String(x.p.name).localeCompare(String(y.p.name)); });
          var dispo = L.filter(function (x) { return x.q > 0; }).length, F = 'all', Q = '', N = 60, FX = fixKit(function () { N = 60; draw(); });
          bx.innerHTML = '<div class="card-h">Nos pièces pour cette voiture <span class="muted small">' + L.length + '</span></div>' +
            '<div class="small muted">Pièces de notre stock faites pour ' + esc(ck.concat(ek).join(', ')) + (nk.length ? ' (et les modèles voisins ' + esc(nk.join(', ')) + ', à vérifier)' : '') + ' : disponibles d\'abord, avec leur prix.</div>' +
            '<div class="chips" id="vnFc" style="margin-top:8px"><button type="button" class="chip on" data-f="all">Toutes · ' + L.length + '</button><button type="button" class="chip" data-f="ok">Disponibles · ' + dispo + '</button><button type="button" class="chip" data-f="no">Pas en stock · ' + (L.length - dispo) + '</button></div>' +
            FX.bar() + '<input class="input" id="vnFq" style="margin-top:8px" placeholder="Chercher dans ces pièces (nom, référence)…" autocomplete="off"><div class="list" id="vnFl"></div>';
          var draw = function () {
            var R = window.SU_CHERCHE(L.filter(function (x) { return F === 'all' || (F === 'ok') === (x.q > 0); }), Q, { get: function (x) { return x.p; } });
            R = FX.apply(R);
            $('vnFl').innerHTML = FX.banner() + (R.length ? R.slice(0, N).map(function (x) { var p = x.p, ok = x.q > 0;
              return FX.head(x) + '<a class="item" style="display:block;text-decoration:none;color:inherit" href="#/stock/' + encodeURIComponent(p.id) + '"><b>' + esc(p.name || '') + '</b>' + (p.ref ? ' <span class="small muted">Réf. ' + esc(refShow(p.ref)) + '</span>' : '') + placeHTML(p, true) +
                '<div style="margin-top:4px;font-weight:700;color:var(' + (ok ? '--vert' : '--rouge') + ')">' + (ok ? '✔ Disponible : ' + a.qty(x.q) : '✖ Pas en stock') + ' · ' + a.fmt(p.promo || p.price || 0) + ' F' + (p.promo && p.price > p.promo ? ' <s class="muted small">' + a.fmt(p.price) + ' F</s>' : '') + '</div>' +
                '<div class="small muted">' + esc(x.why) + '</div>' + FX.shot(x) + '</a>'; }).join('') : '<div class="empty">' + (FX.on ? 'Rien à compléter ici.' : 'Aucune pièce ici.') + '</div>') +
              (R.length > N ? '<button type="button" class="btn ghost sm" id="moreBtn" style="margin-top:8px">Afficher plus (' + (R.length - N) + ')</button>' : '');
            var mb = $('moreBtn'); if (mb) mb.onclick = function () { N += 60; draw(); };
          };
          FX.wire($('vnFl'));
          [].forEach.call(bx.querySelectorAll('#vnFc [data-f]'), function (b) { b.onclick = function () { F = b.dataset.f; [].forEach.call(bx.querySelectorAll('#vnFc [data-f]'), function (x) { x.classList.toggle('on', x === b); }); N = 60; draw(); }; });
          var tq; $('vnFq').oninput = function () { clearTimeout(tq); var v = this.value; tq = setTimeout(function () { Q = v.trim(); N = Q ? window.SU_CHERCHE.N : 60; draw(); }, 170); };
          draw();
        };
        fitDraw();
        var cpv = function () { try { navigator.clipboard.writeText(full); a.toast('VIN copié : ' + full); } catch (e) {} };
        [].forEach.call($('vnR').querySelectorAll('[data-z]'), function (b) { b.onclick = function () { cpv(); $('vnZ').hidden = false; $('vnZf').src = b.dataset.z === 'vin' ? 'https://7zap.com/en/vin-decoder/bmw/' : 'https://7zap.com/en/catalog/cars/bmw/'; try { $('vnZ').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} }; });
        $('vnCp').onclick = cpv; $('vnZx').onclick = function () { $('vnZ').hidden = true; $('vnZf').src = 'about:blank'; };
        [].forEach.call($('vnR').querySelectorAll('[data-cp]'), function (b) { b.onclick = function () { try { navigator.clipboard.writeText(full); a.toast('VIN copié : ' + full); } catch (e) {} }; });
        $('vnCat').onclick = function () {
          var ci = function (t) { $('vnCi').textContent = t || ''; }, inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
          inp.onchange = function () { var f = inp.files && inp.files[0]; if (!f) return; ci('Lecture de la capture…');
            shrink(f, function (d) { window.SU_CLIENTS.waCall('/wa/ref', { mode: 'catalogue', type: 'image/jpeg', data: String(d).split(',')[1] || '' }).then(function (j) { cat = j && j.r; drawCat(ci); }, function () { ci('Lecture impossible : réessayez.'); }); }, 2000, 0.9); };
          inp.click();
        };
      });
    };
    var drawCat = function (ci) {
      var L = (cat && cat.lignes) || []; if (!L.length) { ci('Aucune pièce lue : la capture doit montrer la liste des pièces avec leurs références.'); $('vnCL').innerHTML = ''; return; }
      ci((cat.groupe ? cat.groupe + ' · ' : '') + L.length + ' pièce(s) lue(s)' + (cat.sur === false ? ' · lecture pas sûre : comparez avec la capture' : '') + '.');
      $('vnCL').innerHTML = '<div class="list">' + L.map(function (l, i) { var hit = findRef(l.reference), r = norm(l.reference);
        return '<div class="item" style="display:block"><b>' + (l.pos ? esc(l.pos) + '. ' : '') + esc(l.nom || '') + '</b> <span class="small muted">Réf. ' + esc(r.replace(/^(\d{2})(\d{2})(\d)(\w{3})(\w{3})$/, '$1 $2 $3 $4 $5')) + (l.qte ? ' · qté ' + esc(l.qte) : '') + (l.note ? ' · ' + esc(l.note) : '') + '</span>' + (l.place || cat.groupe ? '<div class="small muted">📍 Dans la voiture : <b>' + esc(l.place || cat.groupe) + '</b></div>' : '') +
          (hit.length ? hit.map(function (p) { return '<div>' + esc(p.name) + ' · ' + stockLine(p) + '</div>'; }).join('') : '<div class="small">Pas dans notre stock. ' + (a.S.owner && !a.S.ro ? '<button type="button" class="btn ghost sm" data-np="' + i + '">+ Nouveau produit</button>' : '') + '</div>') + '</div>'; }).join('') + '</div>';
      /* Enregistré tout seul : la place dans la voiture lue sur le catalogue va sur nos produits qui n'en ont pas encore. */
      if (a.S.owner && !a.S.ro) { var up = 0; L.forEach(function (l) { var pl = l.place || cat.groupe; if (!pl) return; findRef(l.reference).forEach(function (p) { if (!String(p.place || '').trim() && canEdit(p.cat)) { up++; p.place = pl; a.db.collection('products').doc(p.id).update({ place: String(pl).slice(0, 80), updatedAt: Date.now(), updatedBy: a.S.tag }).catch(function () {}); } }); }); if (up) a.toast('Place dans la voiture enregistrée sur ' + up + ' produit(s)'); }
      [].forEach.call($('vnCL').querySelectorAll('[data-np]'), function (b) { b.onclick = function () { var l = L[+b.dataset.np]; editSheet(null, { name: String(l.nom || '').toUpperCase(), ref: norm(l.reference), place: l.place || cat.groupe || '' }); }; });
    };
    $('vnGo').onclick = show;
    $('vnQ').onkeydown = function (e) { if (e.key === 'Enter') show(); };
    if ($('vnSc')) $('vnSc').onclick = function () { scan(function (c) { $('vnQ').value = a.vinClean(c); show(); }); };
    var onCg = function (r) { if (!r || !r.vin) return info('VIN pas trouvé sur la photo : reprenez-la de plus près, bien éclairée.'); $('vnQ').value = a.vinClean(r.vin); info('Lu : ' + [r.plaque, r.marque, r.modele, r.annee].filter(Boolean).join(' · ') + (r.sur === false ? ' · pas sûr, comparez avec la carte' : '') + (r.doute ? ' · ' + r.doute : '')); show(); };
    var cgGo = function (gal) { (gal === 'wa' ? a.cgWa : a.cgPhoto)(info, onCg, gal); };
    $('vnCG').onclick = function () { cgGo(false); }; $('vnCGg').onclick = function () { cgGo(true); }; if ($('vnCGw')) $('vnCGw').onclick = function () { cgGo('wa'); };
    /* Sur l'ordinateur : une photo copiée dans WhatsApp (clic droit › Copier) se colle ici (Ctrl + V), ou se glisse sur la page (demande du propriétaire, 08/12/2026). */
    var pick = function (f) { if (f && /^image\//.test(f.type || '') && a.cgBlob) a.cgBlob(f, info, onCg); };
    var root = $('vnQ').closest('.stack') || document.body;
    root.addEventListener('dragover', function (e) { e.preventDefault(); });
    root.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) { e.preventDefault(); pick(f); } });
    var onPaste = function (e) { if (!$('vnQ')) return document.removeEventListener('paste', onPaste); var it = [].slice.call((e.clipboardData && e.clipboardData.items) || []).filter(function (x) { return x.kind === 'file' && /^image\//.test(x.type); })[0]; if (it) { e.preventDefault(); pick(it.getAsFile()); } };
    document.addEventListener('paste', onPaste);
    if (vin) show();
  };

  /* Photo partagée depuis l'application WhatsApp (ou la galerie) du téléphone : WhatsApp › appui long sur la photo › Partager › Gestion SU
     (logiciel installé). sw.js la garde (« /_partage/photo ») et ouvre #/partage : on la lit comme une carte grise, puis Pièce par le VIN (demande du propriétaire, 08/12/2026). */
  window.SU_VIEWS.partage = function () {
    var a = A(), $ = function (id) { return document.getElementById(id); };
    a.shell('vin', '<div class="stack"><div class="head"><div><h1>Photo reçue de WhatsApp</h1><div class="muted">La photo partagée depuis WhatsApp ou la galerie du téléphone. Elle n\'est pas enregistrée dans le téléphone.</div></div></div><div class="card" id="ptC"><div class="empty">Chargement…</div></div></div>');
    var key = '/_partage/photo';
    (window.caches ? caches.match(key) : Promise.resolve(null)).then(function (res) { return res ? res.blob() : null; }).then(function (bl) {
      var C = $('ptC'); if (!C) return;
      if (!bl) { C.innerHTML = '<div class="empty">Aucune photo reçue.</div><div class="small muted">Dans WhatsApp : appui long sur la photo › Partager › Gestion SU. Il faut que le logiciel soit installé sur le téléphone (menu de Chrome › « Installer l\'application »).</div>'; return; }
      var u = URL.createObjectURL(bl);
      C.innerHTML = '<img src="' + u + '" alt="Photo reçue" style="max-width:100%;max-height:50vh;border-radius:12px;display:block;margin:0 auto">' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px"><button type="button" class="btn sm" id="ptCg">Lire la carte grise ou le VIN</button><button type="button" class="btn ghost sm" id="ptNo">Laisser</button></div><div class="small muted" id="ptI"></div>';
      var info = function (t) { if ($('ptI')) $('ptI').textContent = t || ''; }, drop = function () { if (window.caches) caches.keys().then(function (k) { k.forEach(function (n) { caches.open(n).then(function (ca) { ca.delete(key); }); }); }); };
      $('ptNo').onclick = function () { drop(); location.hash = '#/vin'; };
      $('ptCg').onclick = function () { var b = this; b.disabled = true; a.cgBlob(bl, info, function (r) { b.disabled = false; if (!r || !r.vin) return info('VIN pas trouvé sur la photo : il faut une photo nette de la carte grise ou du VIN.'); drop(); a.toast('Lu : ' + [r.plaque, r.marque, r.modele].filter(Boolean).join(' · ')); location.hash = '#/vin/' + encodeURIComponent(a.vinClean(r.vin)); }); };
    });
  };

  // ---------- Scanner un code-barres avec l'appareil photo ----------
  var SCAN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7V5h3M17 5h3v2M20 17v2h-3M7 19H4v-2M8 9v6M11 9v6M14 9v6M17 9v6"/></svg>';
  function scan(done) {
    var a = A(), stream = null, timer = null;
    a.sheet('<h2>Scanner un code-barres</h2><video id="sv" playsinline muted style="width:100%;border-radius:8px;background:#000;max-height:50vh"></video><div class="muted small" id="sMsg">Placez le code-barres devant l\'appareil photo.</div>',
      function (el, close) {
        var stop = function () { clearInterval(timer); if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); };
        var obs = new MutationObserver(function () { if (!document.body.contains(el)) { stop(); obs.disconnect(); } });
        obs.observe(document.body, { childList: true });
        var det; try { det = new window.BarcodeDetector(); } catch (e) { el.querySelector('#sMsg').textContent = 'Scanner non disponible sur cet appareil.'; return; }
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (s) {
          stream = s; var v = el.querySelector('#sv'); v.srcObject = s; v.play();
          timer = setInterval(function () {
            det.detect(v).then(function (r) { if (r && r[0]) { stop(); close(); done(r[0].rawValue); } }).catch(function () {});
          }, 400);
        }).catch(function () { el.querySelector('#sMsg').textContent = 'Accès à l\'appareil photo refusé.'; });
      });
  }


  /* Code QR d'un produit : l'adresse de sa fiche sur la boutique. Le client peut le scanner aussi. */
  function qrUrl(p) { return 'https://saloumuniversservices-groupe.com/boutique.html#p=' + encodeURIComponent(p.id); }
  function codeToId(code) { var m = String(code || '').match(/[#?&]p=([^&#\s]+)/); return m ? decodeURIComponent(m[1]) : ''; }
  var qrLib = null;
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    return qrLib || (qrLib = new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/qrcode.js'; sc.onload = function () { ok(window.qrcode); }; sc.onerror = function () { qrLib = null; ko(); }; document.head.appendChild(sc); }));
  }
  function qrSvg(Q, text) {
    var q = Q(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + c + ' ' + r + 'h1v1h-1z';
    return '<svg viewBox="-1 -1 ' + (n + 2) + ' ' + (n + 2) + '" shape-rendering="crispEdges"><rect x="-1" y="-1" width="' + (n + 2) + '" height="' + (n + 2) + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  function labelSheet(rows) {
    var a = A(), esc = a.esc;
    a.sheet('<h2>Étiquettes QR</h2><p class="muted small" style="margin:0">Une étiquette par produit, avec le nom, la référence, le prix et un code QR. Scannez-le avec le logiciel pour ouvrir la fiche ; un client qui le scanne arrive sur la boutique.</p>' +
      '<div class="field"><span>Quels produits</span><div class="roles">' +
      '<label class="choice"><input type="radio" name="lw" value="list" checked><b>La liste affichée (' + a.fmt(Math.min(rows.length, 300)) + ')</b></label>' +
      '<label class="choice"><input type="radio" name="lw" value="one"><b>Un seul produit, plusieurs fois</b></label></div></div>' +
      '<div id="lOne" hidden><label class="field"><span>Produit</span><input class="input" id="lQ" type="search" autocomplete="off" placeholder="Nom ou référence"></label><div class="card list" id="lR" style="max-height:300px;overflow:auto;padding:0"></div><div id="lCh"></div></div>' +
      '<label class="field" id="lNb" hidden><span>Nombre d\'étiquettes</span><input class="input" id="lN" type="number" min="1" max="60" value="12"></label>' +
      '<label class="row" style="gap:8px"><input type="checkbox" id="lPr" checked style="width:20px;height:20px;accent-color:var(--vert)"> Afficher le prix</label>' +
      '<button class="btn full" id="lGo">Préparer l\'impression</button>', function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); };
        el.querySelectorAll('input[name=lw]').forEach(function (r) { r.onchange = function () { var one = el.querySelector('input[name=lw]:checked').value === 'one'; $('lOne').hidden = !one; $('lNb').hidden = !one; }; });
        /* Produit choisi dans une liste horizontale, comme Nouvelle vente (13/12/2026). */
        var lSel = null, lRes = function () { var t = String($('lQ').value || '').trim().toLowerCase(); $('lR').innerHTML = t.length < 2 ? '<div class="empty">Écrivez au moins 2 lettres.</div>' : (function () { var pt = window.SU_CHERCHE.part($('lR'), t, window.SU_CHERCHE(cache.products || [], t), 30, lRes); return pt.l.map(function (p) { return pickRow(p, 'data-lp="' + esc(p.id) + '"', { btn: 'Choisir' }); }).join('') + pt.h; })() || '<div class="empty">Aucun produit.</div>'; };
        $('lQ').oninput = lRes; lRes();
        $('lR').onclick = function (e) { var b = e.target.closest('[data-lp]'); if (!b) return; lSel = (cache.products || []).filter(function (x) { return x.id === b.dataset.lp; })[0]; $('lCh').innerHTML = lSel ? '<div class="note small"><div>Produit choisi : <b>' + esc(lSel.name) + '</b></div></div>' : ''; };
        $('lGo').onclick = function () {
          var one = el.querySelector('input[name=lw]:checked').value === 'one', list = rows.slice(0, 300);
          if (one) { var p = lSel; if (!p) return a.toast('Choisissez un produit de la liste'); list = []; for (var i = 0; i < Math.min(60, Math.max(1, +$('lN').value || 1)); i++) list.push(p); }
          if (!list.length) return a.toast('Aucun produit dans la liste');
          var w = window.open('', '_blank'); if (!w) return a.toast('Autorisez les fenêtres pour imprimer');
          w.document.write('<p style="font:14px sans-serif;padding:20px">Préparation des étiquettes…</p>');
          var showPrice = $('lPr').checked; close();
          loadQr().then(function (Q) {
            var C = window.SU_COMPANY || {};
            var cells = list.map(function (p) {
              var pr = p.promo || p.price || 0;
              return '<div class="lab"><div class="t"><b>' + esc(p.name || '') + '</b>' + (p.ref ? '<span>' + esc(p.ref) + '</span>' : '') + (showPrice && pr ? '<i>' + a.fmt(pr) + ' F</i>' : '') + '<small>' + esc(SU_IS_AGRO(p.cat) ? 'Saloum Univers Services' : 'Saloum Automobile') + '</small></div>' + qrSvg(Q, qrUrl(p)) + '</div>';
            }).join('');
            w.document.open();
            w.document.write('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Étiquettes QR</title><style>@page{size:A4;margin:8mm}body{margin:0;font-family:Arial,sans-serif}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}.lab{border:0.3mm dashed #bbb;border-radius:2mm;height:30mm;padding:2mm 2.5mm;display:flex;gap:2mm;align-items:center;break-inside:avoid;overflow:hidden}.t{flex:1;min-width:0;display:flex;flex-direction:column;gap:0.6mm;font-size:8pt;line-height:1.15}.t b{font-size:8.5pt;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.t span{color:#444}.t i{font-style:normal;font-weight:700;font-size:10pt}.t small{color:#c8101e;font-size:6.5pt;font-weight:700}svg{width:24mm;height:24mm;flex:0 0 24mm}.bar{font:13px Arial;padding:8px 0 10px}@media print{.bar{display:none}}</style></head><body><div class="bar">' + list.length + ' étiquette(s) · <button onclick="print()">Imprimer</button></div><div class="grid">' + cells + '</div><script>setTimeout(function(){print()},500)<\/script></body></html>');
            w.document.close();
            a.log('stock', a.myName() + ' a imprimé ' + list.length + ' étiquette(s) QR');
          }).catch(function () { w.close(); a.toast('Impossible de préparer les codes QR, réessayez'); });
        };
      });
  }
  window.SU_CODE_TO_ID = function (c) { return codeToId(c); };
  // ---------- Importer une liste (CSV) ----------
  function importSheet() {
    var a = A(), esc = a.esc, rows = [];
    a.sheet('<h2>Importer des produits</h2>' +
      '<p class="muted small" style="margin:0">Préparez la liste des produits en fichier CSV (ou Excel enregistré en CSV), puis choisissez-le ici. Colonnes reconnues : nom, référence, code-barres, prix, prix d\'achat, stock, seuil, catégorie.</p>' +
      '<label class="btn ghost" style="width:max-content">Choisir le fichier CSV<input type="file" id="iFile" accept=".csv,text/csv,text/plain" hidden></label>' +
      '<div class="grid2f"><label class="field"><span>Catégorie par défaut</span><select class="input" id="iCat">' + CATS.filter(function (c) { return canEdit(c.id) && (!FC[st.filter] || SU_IS_AGRO(c.id)) && (st.filter !== 'auto' || c.id === 'bmw'); }).map(function (c) { return '<option value="' + c.id + '">' + esc(c.label) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Lieu du stock</span><select class="input" id="iSite">' + (SITES.length ? SITES : ['Principal']).map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="row" style="gap:8px"><input type="checkbox" id="iVis" checked style="width:20px;height:20px;accent-color:var(--vert)"> Afficher les produits sur la boutique</label>' +
      '<div id="iPrev" class="small"></div><div id="iErr" class="small" style="color:var(--orange)" hidden></div>' +
      '<button class="btn full" id="iGo" disabled>Importer</button>',
      function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); };
        $('iFile').onchange = function () {
          var f = this.files[0]; if (!f) return;
          var r = new FileReader();
          r.onload = function () {
            rows = parseCSV(String(r.result));
            var exist = {}; (cache.products || []).forEach(function (p) { if (p.ref) exist[p.ref] = 1; if (p.barcode) exist['#' + p.barcode] = 1; });
            var dups = rows.filter(function (x) { return (x.ref && exist[x.ref]) || (x.barcode && exist['#' + x.barcode]); }).length;
            rows = rows.filter(function (x) { return !((x.ref && exist[x.ref]) || (x.barcode && exist['#' + x.barcode])); });
            $('iPrev').innerHTML = rows.length ? '<b>' + a.fmt(rows.length) + ' produits prêts à importer</b>' + (dups ? ' · ' + dups + ' déjà présents ignorés' : '') + '<div class="card list" style="margin-top:8px">' + rows.slice(0, 5).map(function (x) { return '<div class="item"><span class="grow ellipsis">' + esc(x.name) + (x.ref ? ' · ' + esc(x.ref) : '') + '</span><b>' + a.fmt(x.price) + ' F</b><span class="muted">' + a.qty(x.qty) + '</span></div>'; }).join('') + '</div>' + (rows.length > 5 ? '<div class="muted">… et ' + a.fmt(rows.length - 5) + ' autres.</div>' : '') : 'Aucun produit lisible dans ce fichier. Vérifiez qu\'il a une ligne de titres avec au moins « nom » et « prix ».';
            $('iGo').disabled = !rows.length;
          };
          r.readAsText(f, 'utf-8');
        };
        $('iGo').onclick = function () {
          var btn = this; btn.disabled = true;
          var cat0 = $('iCat').value, site = $('iSite').value, vis = $('iVis').checked, done = 0;
          var chunks = []; for (var i = 0; i < rows.length; i += 150) chunks.push(rows.slice(i, i + 150));
          var step = function () {
            if (!chunks.length) { a.log('stock', a.myName() + ' a importé ' + done + ' produits (' + site + ')'); close(); a.toast(done + ' produits importés'); return; }
            var b = a.db.batch();
            chunks.shift().forEach(function (x) {
              var ref = a.db.collection('products').doc(), stock = {}; stock[site] = Math.max(0, x.qty || 0);
              var cat = matchCat(x.cat) || cat0;
              b.set(ref, { name: x.name, cat: cat, ref: x.ref || '', barcode: x.barcode || '', unit: 'piece', price: x.price || 0, promo: 0, alertAt: x.alert >= 0 ? x.alert : (window.SU_DEFAULT_ALERT || 0), desc: '', visible: vis && x.price > 0, photo: '', photos: [], stock: stock, qty: stock[site], inStock: stock[site] > 0, createdAt: Date.now(), createdBy: a.S.tag, updatedAt: Date.now(), updatedBy: a.S.tag });
              if (x.cost > 0) b.set(a.db.collection('productsPrivate').doc(ref.id), { cost: x.cost, updatedAt: Date.now(), updatedBy: a.S.email });
              if (stock[site] > 0) b.set(a.db.collection('stockMoves').doc(), { productId: ref.id, name: x.name.slice(0, 120), site: site, type: 'import', delta: stock[site], after: stock[site], reason: 'Import de la liste', by: a.S.email, byName: a.myName(), at: a.TS() });
              done++;
            });
            btn.textContent = 'Import en cours… ' + done + ' / ' + rows.length;
            b.commit().then(step).catch(function (e) { btn.disabled = false; $('iErr').hidden = false; $('iErr').textContent = 'Import arrêté après ' + (done) + ' produits (' + (e.code || 'erreur') + ').'; });
          };
          step();
        };
      });
  }
  function matchCat(v) {
    var n = norm(v); if (!n) return '';
    if (/tilapia|poisson|thiof|capitaine|sardin|yaboy|crevette|dorade|carpe|mulet/.test(n)) return 'tilapia';
    if (/cereale|\bmais\b|\bmil\b|sorgho|\briz\b|fonio|\bble\b/.test(n)) return 'cereales';
    if (/legume|oignon|tomate|carotte|chou|pomme de terre|patate|manioc|piment|aubergine|gombo|navet|salade|poivron|courge|haricot/.test(n)) return 'legumes';
    if (/fruit|agro|mangue|orange|banane|pasteque|papaye|citron|ananas|mandarine|goyave|pomme|raisin|melon|bissap|madd|corossol/.test(n)) return 'agro';
    if (/transport|service|livraison/.test(n)) return 'transport';
    if (/auto|bmw|piece|moteur|frein|filtre|pneu|batterie|huile|carrosserie|optique|amortisseur/.test(n)) return 'bmw';
    return '';
  }
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    var first = text.split(/\r?\n/)[0] || '', sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.indexOf('\t') >= 0 ? '\t' : ',');
    var lines = [], cur = [], f = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === sep) { cur.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; cur.push(f); lines.push(cur); cur = []; f = ''; }
      else f += c;
    }
    if (f || cur.length) { cur.push(f); lines.push(cur); }
    if (lines.length < 2) return [];
    var h = lines[0].map(norm), col = function (re) { for (var k = 0; k < h.length; k++) if (re.test(h[k])) return k; return -1; };
    var cName = col(/^(nom|name|designation|libelle|produit|article)/), cRef = col(/^(ref|reference|sku|code article|code)$/), cBar = col(/(barre|barcode|ean|gtin)/),
      cCost = col(/(achat|cost|revient)/), cPrice = col(/^(prix|price|prix de vente|prix vente|pv|prix ttc|prix unitaire)/), cQty = col(/^(stock|quantite|qte|qty|quantity)/),
      cAlert = col(/(seuil|alerte|minimum)/), cCat = col(/^(categorie|category|famille|rayon)/);
    if (cPrice === cCost) cPrice = col(/^(prix de vente|prix vente|price|prix ttc|prix)$/);
    if (cName < 0) return [];
    var num = function (v) { return parseFloat(String(v || '').replace(/\s| | |f?cfa|f$/gi, '').replace(',', '.')) || 0; };
    return lines.slice(1).map(function (l) {
      return { name: String(l[cName] || '').trim().slice(0, 120), ref: cRef >= 0 ? String(l[cRef] || '').trim().slice(0, 60) : '', barcode: cBar >= 0 ? String(l[cBar] || '').trim().slice(0, 40) : '',
        price: cPrice >= 0 ? Math.round(num(l[cPrice])) : 0, cost: cCost >= 0 ? Math.round(num(l[cCost])) : 0, qty: cQty >= 0 ? num(l[cQty]) : 0, alert: cAlert >= 0 && String(l[cAlert]).trim() !== '' ? num(l[cAlert]) : -1, cat: cCat >= 0 ? l[cCat] : '' };
    }).filter(function (x) { return x.name.length >= 2; });
  }
})();
