/* Copie des grandes listes gardée sur l'appareil (produits, prix d'achat, stock repris de l'ancien logiciel).
   Au lieu de tout relire à chaque écran, on relit seulement ce qui a changé depuis la dernière fois.
   - 1re ouverture (ou 1 fois par semaine) : lecture complète.
   - Ensuite : comptage (3 lectures) + écoute en direct des fiches modifiées.
   - La copie est rangée par compte ; elle est effacée à la déconnexion ou si l'accès est retiré.
   Interrupteur : actif pour tous ; pour l'arrêter sur un appareil, localStorage su_lite = '0'. */
/* Le numéro d'une facture d'avant décembre 2026 d'après sa copie à crédit : « saau-SL_12 », et aussi « saau-SL_12-0312 » (copie refaite le 03/12/2026) → « SL_12 ».
   Sans ça, un paiement noté sur une copie refaite n'était pas compté dans Toutes les ventes ni dans « Achats » du client (Mandiaye, 01/01/2027, v1067). */
window.SU_REF0 = function (id) { return String(id || '').replace(/^saau-/, '').trim().replace(/-\d{4}$/, ''); };
/* Listes datées : la plus récente toujours en haut, dans tout le logiciel (le propriétaire, 25/12/2026, v1003).
   SU_NEUF(liste, f) rend une copie rangée de la plus récente à la plus ancienne ; f(ligne) = sa date (texte AAAA-MM-JJ, nombre ou date de la base), sinon date, d, day ou at.
   Même date : la dernière notée en haut ; sans date : en bas. La liste d'origine ne change jamais (les calculs gardent leur ordre). */
window.SU_NEUF = function (l, f) {
  var k = function (x) { var v = f ? f(x) : x.date || x.d || x.day || x.at; if (v && v.toDate) v = v.toDate(); if (typeof v === 'number') v = new Date(v); return v instanceof Date ? (isNaN(v) ? '' : v.toISOString()) : String(v || ''); };
  return (l || []).map(function (x, i) { return [k(x), i, x]; }).sort(function (p, q) { return p[0] < q[0] ? 1 : p[0] > q[0] ? -1 : q[1] - p[1]; }).map(function (z) { return z[2]; });
};
/* Chercher : la même règle partout, produits, références, clients (Cheikh, 25/12/2026, v1004 : « ce qui s'affiche en premier doit toujours être conforme à ce
   qu'on a écrit », « il doit tout afficher, même les produits en rupture », « pour les références même chose, Mandiaye utilise le plus souvent les 3 ou 4 derniers chiffres »).
   SU_CHERCHE(liste, texte, o) rend tout ce qui correspond, le plus conforme d'abord ; sans texte, la liste telle quelle. Le stock ne compte jamais dans l'ordre.
   Deux références par pièce (v1014) : la référence d'origine BMW (ref) et la référence FREY (refFrey) comptent pareil, on trouve la pièce en écrivant l'une ou l'autre.
   Des chiffres : la référence exacte, puis celles qui FINISSENT par ces chiffres, puis le nombre écrit dans le nom, puis celles qui commencent par, puis celles qui les contiennent (ordre des numéros).
   Des mots : le nom exact, le nom qui commence par ce texte, les mots dans l'ordre où on les a écrits, puis dans un autre ordre, puis les anciens noms et les véhicules (ordre alphabétique).
   o.get(x) : la fiche du produit ; o.doc(x) : autre chose qu'un produit { n: nom, r: [numéros], a: [autres numéros], b: [autres noms], m: [reste] } (o.id : son nom, pour le garder) ;
   o.f : 'tout', 'nom', 'ref', 'code' ou 'mod' (le petit filtre « Tout ▾ ») ; o.extra(p) : textes cherchés en dernier (catégorie). Le relais a la même règle (chercheP) : les deux changent ensemble. */
(function () {
  'use strict';
  var nz = function (x) { return String(x == null ? '' : x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, ' ').trim(); };
  var co = function (x) { return nz(x).replace(/ /g, ''); };
  var arr = function (x) { return [].concat(x == null ? [] : x); };
  var cmp = window.Intl && Intl.Collator ? new Intl.Collator('fr', { numeric: true }).compare : function (x, y) { return x < y ? -1 : x > y ? 1 : 0; };
  var isRef = function (x) { var d = String(x || '').replace(/\D/g, ''); return d.length >= 5 && String(x).replace(/[^a-z]/gi, '').length <= 4; };
  var MEM = window.WeakMap ? new WeakMap() : null;
  function prod(p) { var k = arr(p.aka); return { n: p.name, r: [p.ref, p.refFrey], a: [p.refOld].concat(k.filter(isRef)), code: p.barcode, b: k.concat([p.nameAuto, p.nameOld, p.bmwName, p.offName]), m: arr(p.models).concat([p.family, p.partBrand, p.pep ? 'pepiniere' : '']), mn: 1 }; }
  function pre(d) {
    var c = co(d.code), N = nz(d.n);
    return { N: N, W: N ? N.split(' ') : [], C: N.replace(/ /g, ''), R: arr(d.r).map(co).filter(Boolean), A: arr(d.a).map(co).filter(Boolean), K: c ? [c] : [], B: nz(arr(d.b).join(' ')), M: nz(arr(d.m).join(' ')), mn: d.mn };
  }
  function docOf(x, p, o) {
    var id = o.id || (o.doc ? '' : 'p'), sig = o.doc ? '' : [p.name, p.nameOwn, p.ref, p.refFrey, p.refOld, p.barcode, arr(p.aka).length, arr(p.models).length].join('|'), m = MEM && id && MEM.get(p);
    if (m && m.id === id && m.sig === sig) return m.d;
    var d = pre(o.doc ? o.doc(x) : prod(p));
    /* Deux noms pour une pièce (le propriétaire, 26/12/2026, v1021) : le nom d'origine (name, sur les factures) et le nom du gérant (nameOwn, dans le logiciel seulement) :
       on trouve la pièce en écrivant l'un ou l'autre, à la même place dans les résultats. Même règle dans chLvl() du relais. */
    if (!o.doc && p.nameOwn) { var e = prod(p); e.n = p.nameOwn; d.D2 = pre(e); }
    if (MEM && id) MEM.set(p, { id: id, sig: sig, d: d }); return d;
  }
  function lv2(D, q, f, extra) { var v = lvl(D, q, f, extra); if (D.D2 && v !== 0) { var w = lvl(D.D2, q, f, extra); if (w >= 0 && (v < 0 || w < v)) v = w; } return v; }
  function ask(t) { t = nz(t); var c = t.replace(/ /g, ''); return { t: t, w: t ? t.split(' ') : [], c: c, dg: /^\d+$/.test(c), hd: /\d/.test(c) }; }
  /* Numéros : 0 exact, 1 finit par, 2 commence par, 3 contient, -1 rien. */
  function num(L, c) { var b = -1; L.forEach(function (r) { var i = r.indexOf(c), v = i < 0 ? -1 : r === c ? 0 : r.slice(-c.length) === c ? 1 : i === 0 ? 2 : 3; if (v >= 0 && (b < 0 || v < b)) b = v; }); return b; }
  var inW = function (s, w) { return (' ' + s).indexOf(' ' + w); }, sing = function (w) { return w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : ''; };
  var has = function (s, w) { var g = sing(w); return s.indexOf(w) >= 0 || (!!g && s.indexOf(g) >= 0); }, start = function (s, w) { var i = inW(s, w), g = sing(w); return i < 0 && g ? inW(s, g) : i; };
  /* La place d'une fiche pour ce texte : plus petit = plus conforme, -1 = ne correspond pas. */
  function lvl(D, q, f, extra) {
    if (!q.c) return 0; f = f || 'tout';
    var nom = f === 'tout' || f === 'nom', R = f === 'tout' || f === 'ref' ? D.R : [], A = (f === 'tout' || f === 'ref' ? D.A : []).concat(f === 'tout' || f === 'code' ? D.K : []);
    var N = nom ? D.N : '', B = nom ? D.B : '', M = f === 'tout' || f === 'mod' || (f === 'nom' && D.mn) ? D.M : '', r = num(R, q.c), k = num(A, q.c), S = ' ' + N + ' ';
    if (r === 0) return 0; if (k === 0) return 1;
    if (q.dg && q.c.length > 1) {
      if (r === 1) return 2; if (k === 1) return 3;
      if (S.indexOf(' ' + q.t + ' ') >= 0) return 4; if (inW(N, q.t) >= 0) return 5;
      if (r === 2) return 6; if (k === 2) return 7; if (r === 3) return 8; if (k === 3) return 9;
    }
    if (N) {
      if (N === q.t) return 0; if (S.indexOf(' ' + q.t + ' ') === 0) return 2; if (N.indexOf(q.t) === 0) return 3;
      var refW = function (w) { return w.length >= 3 && /^\d+$/.test(w) ? num(R.concat(A), w) : -1; }, all = true, any = true, ord = true, pos = 0;
      q.w.forEach(function (w) {
        var i = start(N, w), x = i < 0 ? refW(w) : -1; if (i < 0 && (x < 0 || x > 1)) all = false; if (i < 0 && x < 0 && !has(N, w)) any = false;
        if (i >= 0) { var j = start(N.slice(pos), w); if (j < 0) ord = false; else pos += j + 1; } /* les mots dans l'ordre où ils sont écrits */
      });
      if (all && ord && start(N, q.w[0]) === 0) return 4;
      if (S.indexOf(' ' + q.t + ' ') >= 0) return 5; if (inW(N, q.t) >= 0) return 6;
      if (all) return ord ? 7 : 8; if (any) return 9;
    }
    if (q.hd || f === 'ref' || f === 'code' || q.c.length >= 2) { if (r > 0) return 10; if (k > 0) return 11; }
    if (B && inW(B, q.t) >= 0) return 12;
    if (D.C && nom && !q.dg && q.c.length >= 3 && D.C.indexOf(q.c) >= 0) return 13;
    var H = [N, B, M, R.join(' '), A.join(' ')].join(' '), ok = function (h) { return q.w.every(function (w) { return has(h, w); }); };
    if (ok(H)) return q.w.every(function (w) { return start([N, B, M].join(' '), w) >= 0; }) ? 14 : 15;
    if (extra) { var e = nz(arr(extra()).join(' ')); if (e && ok(H + ' ' + e)) return 16; }
    return -1;
  }
  var CH = window.SU_CHERCHE = function (l, text, o) {
    o = o || {}; var q = ask(text); if (!q.c) return l || [];
    var out = []; (l || []).forEach(function (x, i) {
      var p = o.get ? o.get(x) : x; if (!p) return; var D = docOf(x, p, o), v = lv2(D, q, o.f, o.extra ? function () { return o.extra(p); } : null); if (v < 0) return;
      var num1 = q.dg && (v < 4 || (v > 5 && v < 10)); out.push([v, num1 ? D.R[0] || D.A[0] || '' : D.N, D.N, i, x]);
    });
    return out.sort(function (x, y) { return x[0] - y[0] || cmp(x[1], y[1]) || cmp(x[2], y[2]) || x[3] - y[3]; }).map(function (z) { return z[4]; });
  };
  CH.nz = nz;
  CH.lvl = function (doc, text, f) { return lvl(pre(doc), typeof text === 'string' ? ask(text) : text, f); };
  CH.prod = function (p, text) { return lv2(docOf(p, p, {}), ask(text)); };
  /* Tous les résultats sont montrés (Cheikh, même jour : « il doit afficher tous les résultats de la recherche ») : les 300 premiers d'un coup, puis la suite toute seule en
     descendant (« Afficher plus » reste au bout, pour qui veut toucher). clé = le texte cherché (avant « | ») ; draw = redessiner la boîte. Sans recherche : step lignes d'abord. */
  CH.N = 300;
  CH.part = function (box, key, l, step, draw) {
    if (String(key || '').split('|')[0]) step = Math.max(step, CH.N);
    if (box.__ck !== key || box.__cs !== step) { box.__ck = key; box.__cs = step; box.__cn = step; } box.__cr = draw;
    return { l: l.slice(0, box.__cn), h: l.length > box.__cn ? '<button type="button" class="btn ghost full su-chp" data-chp>Afficher plus (' + (l.length - box.__cn) + ' de plus)</button>' : '' };
  };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-chp]'); if (!b) return; e.preventDefault(); e.stopPropagation();
    var x = b.parentNode; while (x && !x.__cr) x = x.parentNode; if (x) { x.__cn += x.__cs; x.__cr(); }
  }, true);
  /* En descendant dans une liste (page, fenêtre ou petite boîte), la suite vient toute seule. */
  var sc = 0; document.addEventListener('scroll', function () {
    if (sc) return; sc = setTimeout(function () { sc = 0; [].forEach.call(document.querySelectorAll('[data-chp],.gs-plus,#bMoreB'), function (b) { var r = b.getBoundingClientRect(); if (r.width && r.top < window.innerHeight + 300 && r.bottom > 0) b.click(); }); }, 120);
  }, true);
})();
(function () {
  'use strict';
  var F = window.firebase, LITE = true;
  try { LITE = localStorage.getItem('su_lite') !== '0'; } catch (e) {}
  var WEEK = 7 * 864e5;
  function db() { return window.SU.db; }
  function denied(e) { return !!e && e.code === 'permission-denied'; }
  function isTs(v) { return !!v && typeof v.toMillis === 'function'; }

  // ---------- Rangement sur l'appareil ----------
  var idbP = null;
  function idb() {
    if (idbP) return idbP;
    idbP = new Promise(function (res) {
      try {
        var r = indexedDB.open('su-cache', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('cols'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = r.onblocked = function () { res(null); };
      } catch (e) { res(null); }
    });
    return idbP;
  }
  function store(mode, fn) {
    return idb().then(function (d) {
      if (!d) return null;
      return new Promise(function (res) {
        try { var q = fn(d.transaction('cols', mode).objectStore('cols')); q.onsuccess = function () { res(q.result == null ? null : q.result); }; q.onerror = function () { res(null); }; }
        catch (e) { res(null); }
      });
    });
  }
  function idbGet(k) { return store('readonly', function (s) { return s.get(k); }); }
  function idbSet(k, v) { return store('readwrite', function (s) { return s.put(v, k); }); }
  function idbDel(k) { return store('readwrite', function (s) { return s.delete(k); }); }
  function idbKeys() { return store('readonly', function (s) { return s.getAllKeys(); }).then(function (k) { return k || []; }); }

  function pack(v) {
    if (v == null || typeof v !== 'object') return v;
    if (isTs(v)) return { __t: [v.seconds, v.nanoseconds] };
    if (Array.isArray(v)) return v.map(pack);
    if (Object.getPrototypeOf(v) !== Object.prototype) return null; // objet spécial (référence…) : pas gardé
    var o = {}; for (var k in v) o[k] = pack(v[k]); return o;
  }
  function unpack(v) {
    if (v == null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(unpack);
    if (v.__t) return new F.firestore.Timestamp(v.__t[0], v.__t[1]);
    var o = {}; for (var k in v) o[k] = unpack(v[k]); return o;
  }
  function clone(v) {
    if (v == null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(clone);
    if (Object.getPrototypeOf(v) !== Object.prototype) return v;
    var o = {}; for (var k in v) o[k] = clone(v[k]); return o;
  }

  var ALL = [];
  /* o : name, fullQ() requête complète, incQ(depuis) requête « modifié depuis », ts champ de date, tsNum (nombre ou horodatage),
         margin (retour en arrière, pour les horloges mal réglées), keep(fiche) filtre. */
  function Col(o) {
    var docs = null, subs = [], live = null, startP = null, uid = '', lastFull = 0, saveT = null, gen = 0;
    ALL.push(this);
    function key() { return uid + ':' + o.name; }
    function tsOf(x) { var v = x[o.ts]; return isTs(v) ? v.toMillis() : (typeof v === 'number' ? v : 0); }
    function maxTs() { var m = 0, now = Date.now() + 6e4; for (var k in docs) { var t = tsOf(docs[k]); if (t > m && t <= now) m = t; } return m; }
    function save() { clearTimeout(saveT); var k = key(); saveT = setTimeout(function () { if (docs) idbSet(k, { full: lastFull, docs: pack(docs) }); }, 1500); }
    function wipe() { clearTimeout(saveT); docs = {}; lastFull = 0; idbDel(key()); }
    function snap() {
      var list = Object.keys(docs || {}).map(function (id) { var v = docs[id]; return { id: id, exists: true, data: function () { return clone(v); } }; });
      return { size: list.length, empty: !list.length, docs: list, forEach: function (f) { list.forEach(f); } };
    }
    function emit() { var s = snap(); subs.slice().forEach(function (x) { try { x.ok(s); } catch (e) { if (window.console) console.error(e); } }); }
    function full() {
      return o.fullQ().get({ source: 'server' }).then(function (q) {
        var d = {}; q.forEach(function (x) { var v = x.data(); if (!o.keep || o.keep(v)) d[x.id] = v; });
        docs = d; lastFull = Date.now(); save();
      });
    }
    /* Le nombre de fiches du serveur doit être le même que celui de la copie ; sinon on relit tout (fiche supprimée ailleurs). */
    function check() {
      var q = o.fullQ(); if (typeof q.count !== 'function') return Promise.resolve();
      return q.count().get().then(function (r) { if (r.data().count !== Object.keys(docs).length) return full(); }, function (e) { if (denied(e)) throw e; });
    }
    function listen(g) {
      return new Promise(function (res) {
        if (g !== gen) return res();
        var T = Math.max(0, maxTs() - o.margin), first = true, to = null;
        var done = function () { if (first) { first = false; clearTimeout(to); res(); } };
        to = setTimeout(done, 5000); // pas de réseau : on sert la copie
        live = o.incQ(o.tsNum ? T : F.firestore.Timestamp.fromMillis(T)).onSnapshot({ includeMetadataChanges: true }, function (q) {
          if (g !== gen) return;
          var ch = false;
          q.docChanges().forEach(function (c) {
            var id = c.doc.id, v = c.doc.data();
            if (c.type !== 'removed' && (!o.keep || o.keep(v))) { docs[id] = v; ch = true; }
            else if (docs[id]) { delete docs[id]; ch = true; }
          });
          if (ch) save();
          if (first) { if (!q.metadata.fromCache) done(); } else if (ch) emit();
        }, function (e) {
          if (g !== gen) return;
          if (denied(e)) { wipe(); emit(); }
          live = null; startP = null; done();
        });
      });
    }
    function start() {
      if (startP) return startP;
      var g = ++gen;
      uid = (F.auth().currentUser || {}).uid || 'x';
      var p = startP = idbGet(key()).then(function (c) {
        if (c && c.docs) { docs = unpack(c.docs); lastFull = c.full || 0; }
        if (!docs || Date.now() - lastFull > WEEK) return full().catch(function (e) { if (denied(e) || !docs) throw e; });
        return check();
      }).then(function () { return listen(g); }).catch(function (e) {
        if (denied(e)) wipe(); else docs = null;
        if (startP === p) startP = null;
        throw e;
      });
      return p;
    }
    this.get = function () { return start().then(snap); };
    this.onSnapshot = function (ok, err) {
      var s = { ok: ok }; subs.push(s);
      start().then(function () { if (subs.indexOf(s) >= 0) ok(snap()); }, function (e) { if (err && subs.indexOf(s) >= 0) err(e); });
      return function () { var i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); };
    };
    this.stop = function () { gen++; clearTimeout(saveT); if (live) { try { live(); } catch (e) {} } live = null; startP = null; docs = null; subs = []; };
  }
  function direct(q) { return { get: function () { return q().get(); }, onSnapshot: function (a, b) { return q().onSnapshot(a, b); } }; }
  function make(o) { return LITE ? new Col(o) : direct(o.fullQ); }

  window.SU_DATA = {
    lite: LITE,
    products: make({ name: 'products', ts: 'updatedAt', tsNum: true, margin: 2 * 36e5,
      fullQ: function () { return db().collection('products'); },
      incQ: function (t) { return db().collection('products').where('updatedAt', '>', t); } }),
    priv: make({ name: 'productsPrivate', ts: 'updatedAt', tsNum: true, margin: 2 * 36e5,
      fullQ: function () { return db().collection('productsPrivate'); },
      incQ: function (t) { return db().collection('productsPrivate').where('updatedAt', '>', t); } }),
    imports: make({ name: 'imports', ts: 'at', tsNum: false, margin: 6e4,
      keep: function (m) { return m.type === 'import'; },
      fullQ: function () { return db().collection('stockMoves').where('type', '==', 'import'); },
      incQ: function (t) { return db().collection('stockMoves').where('at', '>', t); } }),
    /* Pour le support : efface la copie de cet appareil ; tout sera relu à la prochaine ouverture. */
    reset: function () { ALL.forEach(function (c) { c.stop(); }); return idbKeys().then(function (k) { return Promise.all(k.map(idbDel)); }); }
  };

  // Autre compte ou déconnexion : on arrête tout et on efface les copies qui ne sont pas à ce compte.
  var cur = null;
  if (LITE) F.auth().onAuthStateChanged(function (u) {
    var id = u ? u.uid : '';
    if (id === cur) return;
    var was = cur; cur = id;
    if (was !== null) ALL.forEach(function (c) { c.stop(); });
    idbKeys().then(function (k) { k.forEach(function (x) { if (!id || String(x).indexOf(id + ':') !== 0) idbDel(x); }); });
  });
})();
