/* Copie des grandes listes gardée sur l'appareil (produits, prix d'achat, stock repris de l'ancien logiciel).
   Au lieu de tout relire à chaque écran, on relit seulement ce qui a changé depuis la dernière fois.
   - 1re ouverture (ou 1 fois par semaine) : lecture complète.
   - Ensuite : comptage (3 lectures) + écoute en direct des fiches modifiées.
   - La copie est rangée par compte ; elle est effacée à la déconnexion ou si l'accès est retiré.
   Interrupteur : actif pour tous ; pour l'arrêter sur un appareil, localStorage su_lite = '0'. */
/* Listes datées : la plus récente toujours en haut, dans tout le logiciel (le propriétaire, 25/12/2026, v1003).
   SU_NEUF(liste, f) rend une copie rangée de la plus récente à la plus ancienne ; f(ligne) = sa date (texte AAAA-MM-JJ, nombre ou date de la base), sinon date, d, day ou at.
   Même date : la dernière notée en haut ; sans date : en bas. La liste d'origine ne change jamais (les calculs gardent leur ordre). */
window.SU_NEUF = function (l, f) {
  var k = function (x) { var v = f ? f(x) : x.date || x.d || x.day || x.at; if (v && v.toDate) v = v.toDate(); if (typeof v === 'number') v = new Date(v); return v instanceof Date ? (isNaN(v) ? '' : v.toISOString()) : String(v || ''); };
  return (l || []).map(function (x, i) { return [k(x), i, x]; }).sort(function (p, q) { return p[0] < q[0] ? 1 : p[0] > q[0] ? -1 : q[1] - p[1]; }).map(function (z) { return z[2]; });
};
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
