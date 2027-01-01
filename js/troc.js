/* Gestion SU — module Biens reçus en échange (Cheikh, 30/12/2026, v1037 : « où est-ce qu'il doit aller ? », tableau montré, « oui »).
   Un client paie avec un véhicule, un terrain, une marchandise… : ce n'est pas de l'argent. Juste après l'enregistrement, « Où va ce bien ? » : Véhicules à revendre, Patrimoine, Stock, ou plus tard.
   La valeur de l'échange devient son prix d'achat ; rien ne sort de la caisse. Tant qu'il n'est pas rangé, il attend dans Comptes de caisse › « Biens reçus en échange », avec « Ranger ».
   Rien n'est écrit sur le paiement : c'est la fiche créée qui porte la marque `troc` (la clé du bien), et un mouvement de stock porte `doc` = `troc:<clé>`. Tout est donc relu à chaque fois (load()) :
   fiche annulée = le bien attend de nouveau ; vente annulée = le bien est à rendre au client. Clés : p:<paiement>, s:<vente>, b:<paiement d'un bien>, v:<paiement d'un véhicule>. */
(function () {
  'use strict';
  function A() { return window.SU; }
  function R(n) { return Math.round(+n || 0); }
  function F(n) { return A().fmt(R(n)) + ' F'; }
  function ms(t) { var d = t ? A().toDate(t) : null; return d ? +d : 0; }
  function day(t) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(t ? new Date(t) : new Date()); }
  function dD(t) { return t ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit' }).format(new Date(t)) : ''; }
  function arr(q) { var l = []; q.forEach(function (d) { l.push(Object.assign({ id: d.id }, d.data())); }); return l; }
  function get(q) { return q.get().then(arr).catch(function () { return []; }); }
  /* Ranger : le gérant et le compte de l'entreprise ; un compte en lecture voit seulement. */
  function can() { var a = A(); return !a.S.ro && !!a.S.owner; }
  /* Voir la liste juste : il faut lire le patrimoine et les véhicules (sinon un bien déjà rangé aurait l'air d'attendre). */
  function sees() { var a = A(); return !!a.S.owner || a.can(['patron']); }
  function err(e) { return e && e.message === 'NEG' ? 'le stock ne suffit plus : il est peut-être déjà vendu' : (e && (e.code || e.message)) || 'erreur'; }
  var KIND = [[/^v[ée]hicule/i, 'v'], [/^(terrain|b[âa]timent|maison)/i, 't'], [/^marchandise/i, 'm'], [/^autre/i, 'a']];
  /* « Véhicule : Toyota Hilux 2010 » → son genre et son nom. */
  function read(d) { var s = String(d || '').trim(), k = ''; KIND.some(function (x) { if (x[0].test(s)) { k = x[1]; return true; } }); return { k: k, name: s.replace(/^(v[ée]hicule|terrain|marchandise|autre)\s*[:·–-]\s*/i, '').trim() }; }

  /* ---------- Tous les biens reçus, et où ils sont ---------- */
  function load() {
    var a = A(), db = a.db;
    return Promise.all([get(db.collection('payments').where('mode', '==', 'echange')), get(db.collection('sales').where('pay', '==', 'echange')), window.SU_CORP ? window.SU_CORP.load() : { assets: [] }, window.SU_RESALE ? window.SU_RESALE.load() : [], get(db.collection('stockMoves').where('doc', '>=', 'troc:').where('doc', '<', 'troc;'))]).then(function (r) {
      var ids = {}; r[0].forEach(function (p) { if (p.saleId) ids[p.saleId] = 0; });
      return Promise.all(Object.keys(ids).map(function (id) { return db.collection('sales').doc(id).get().then(function (d) { ids[id] = d.exists && d.data().status === 'annulee' ? 1 : 0; }, function () {}); })).then(function () { return build(r, ids); });
    });
  }
  var FREE = []; /* biens et véhicules sans marque : pour « Il est déjà dans le logiciel » */
  function build(r, off) {
    var G = [], TO = {}; FREE = [];
    /* Un seul échange qui a payé plusieurs factures est écrit en plusieurs paiements au même instant : c'est le même bien. */
    r[0].slice().sort(function (x, y) { return ms(x.at) - ms(y.at); }).forEach(function (p) {
      var t = ms(p.at), k = [p.clientKey || p.clientName || '', p.detail || '', p.by || ''].join('|'), g = G.filter(function (x) { return x._k === k && Math.abs(x.t - t) <= 3000; })[0], no = !!(p.saleId && off[p.saleId]);
      if (!g) { g = { _k: k, ids: [], sales: [], nos: [], amt: 0, all: 0, on: 0, d: p.detail || '', t: t, client: p.clientName || '', ck: p.clientKey || '' }; G.push(g); }
      g.ids.push(p.id); g.all += R(p.amount); if (!no) { g.amt += R(p.amount); g.on++; } if (p.saleId) g.sales.push(p.saleId); if (p.saleNo && g.nos.indexOf(p.saleNo) < 0) g.nos.push(p.saleNo);
    });
    G.forEach(function (g) { g.key = 'p:' + g.ids.slice().sort()[0]; g.gone = !g.on; g.from = g.nos.join(', '); });
    r[1].forEach(function (s) { G.push({ key: 's:' + s.id, ids: [s.id], sales: [s.id], amt: R(s.total), all: R(s.total), d: '', t: ms(s.at), client: (s.client || {}).name || '', ck: s.clientKey || '', from: s.no || '', gone: s.status === 'annulee' }); });
    var own = function (L, k, x, sale, gone, href) { (L || []).forEach(function (p) { if (p.mode === 'echange') G.push({ key: k + p.id, ids: [p.id], sales: [], amt: R(p.amount), all: R(p.amount), d: p.detail || '', t: +p.at || 0, client: (sale || {}).buyer || '', ck: (sale || {}).key || '', from: x, gone: gone, href: href }); }); };
    var As = (r[2] && r[2].assets) || [], Cs = r[3] || [], cid = function (x) { return x.id || ''; };
    As.forEach(function (x) { own(x.salePays, 'b:', 'bien ' + (x.no || ''), x.sale, false); (x.cancelledSales || []).forEach(function (c) { own(c.pays, 'b:', 'bien ' + (x.no || ''), c.sale, true); }); });
    Cs.forEach(function (x) { own(x.p.payments, 'v:', 'véhicule ' + (x.c.no || ''), x.p.sale, false); (x.p.cancelledSales || []).forEach(function (c) { own(c.payments, 'v:', 'véhicule ' + (x.c.no || ''), c.sale, true); }); });
    /* Où il est rangé. */
    As.forEach(function (x) { if (!x.troc) FREE.push({ v: 'a:' + x.id, n: (x.no || '') + ' · ' + (x.name || '') + ' (Patrimoine)', at: +x.createdAt || 0 }); });
    Cs.forEach(function (x) { if (!x.p.troc) FREE.push({ v: 'c:' + cid(x), n: (x.c.no || '') + ' · ' + [x.c.brand, x.c.model].filter(Boolean).join(' ') + ' (Véhicules à revendre)', at: +x.c.createdAt || 0 }); }); FREE = window.SU_NEUF(FREE, function (x) { return x.at; });
    As.forEach(function (x) { if (x.troc) TO[x.troc] = { t: 'garde', id: x.id, no: x.no || '', name: x.name || '', sold: x.status === 'vendu', href: '#/patrimoine/' + x.id, where: 'Patrimoine' }; });
    Cs.forEach(function (x) { if (x.p.troc) TO[x.p.troc] = { t: 'revente', id: cid(x), no: x.c.no || '', name: [x.c.brand, x.c.model].filter(Boolean).join(' '), sold: x.c.status === 'vendu', work: !!((x.c.parts || []).length || (x.p.fees || []).length), href: '#/revente/' + cid(x), where: 'Véhicules à revendre' }; });
    var M = {}; r[4].forEach(function (m) { var k = String(m.doc || '').slice(5), z = M[k] = M[k] || { q: 0, t: 0 }; z.q += +m.delta || 0; if (+m.delta > 0) { z.pid = m.productId; z.name = m.name; z.site = m.site; z.t = ms(m.at); } });
    Object.keys(M).forEach(function (k) { var z = M[k]; if (z.pid && z.q > 0.0005) TO[k] = { t: 'stock', id: z.pid, pid: z.pid, q: Math.round(z.q * 1000) / 1000, site: z.site, name: z.name || '', at: z.t, href: '#/stock/' + z.pid, where: 'Stock' }; });
    G.forEach(function (g) { g.to = TO[g.key] || null; });
    return G;
  }
  function waiting(G) { return window.SU_NEUF(G.filter(function (g) { return !g.gone && !g.to; }), function (g) { return g.t; }); }
  function back(G) { return window.SU_NEUF(G.filter(function (g) { return g.gone && g.to; }), function (g) { return g.t; }); }
  function sub(g) { return ['reçu le ' + dD(g.t), g.client ? 'de ' + g.client : '', g.from].filter(Boolean).join(' · '); }

  /* ---------- « Où va ce bien ? » ---------- */
  function ask(g, done) {
    var a = A(), esc = a.esc, z = read(g.d), nm = z.name, w = nm.split(/\s+/), yr = (nm.match(/\b(19[89]\d|20[0-4]\d)\b/) || [])[0] || '', S = window.SU_STOCK, prods = [], pick = null, tq = 0;
    var def = z.k === 'v' ? 'revente' : z.k === 't' ? 'garde' : z.k === 'm' ? 'stock' : z.k === 'a' ? 'garde' : '', O = [['revente', 'Véhicules à revendre'], ['garde', 'Patrimoine : l\'entreprise le garde'], ['stock', 'Stock : pièces ou marchandise à vendre'], ['tard', 'Je ne sais pas encore']];
    if (FREE.length && day(g.t) !== day()) O.splice(3, 0, ['deja', 'Il est déjà dans le logiciel']); /* rangé à la main avant : on relie sa fiche, rien n'est créé */
    var inp = function (id, l, v, x) { return '<label class="field"><span>' + l + '</span><input class="input" id="' + id + '" value="' + esc(v || '') + '" ' + (x || 'maxlength="60"') + '></label>'; }, SI = (S && S.SITES && S.SITES.length ? S.SITES : ['Cité Keur Gorgui']);
    var site = function (id) { return SI.length > 1 ? '<label class="field"><span>Lieu</span><select class="input" id="' + id + '">' + SI.map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select></label>' : ''; };
    var md = yr ? w.slice(1).filter(function (x) { return x !== yr; }).join(' ') : w.slice(1).join(' ');
    a.sheet('<h2>Où va ce bien ?</h2><div class="card list"><div class="item"><span class="grow"><b>' + esc(g.d || 'Bien reçu en échange') + '</b><div class="small muted">' + esc(sub(g)) + '</div></span><b>' + F(g.amt) + '</b></div></div>' +
      '<div class="field" style="margin-top:8px"><span>Le mettre dans</span><div class="roles" data-lab="Choisir">' + O.map(function (o) { return '<label class="choice"><input type="radio" name="tw" value="' + o[0] + '"' + (o[0] === def ? ' checked' : '') + '><b>' + o[1] + '</b></label>'; }).join('') + '</div></div>' +
      '<div data-tw="revente" hidden><div class="grid2f">' + inp('twB', 'Marque *', z.k === 'v' ? w[0] : '') + inp('twM', 'Modèle *', z.k === 'v' ? md : '', 'maxlength="40"') + '</div><div class="grid2f">' + inp('twY', 'Année', yr, 'type="number" inputmode="decimal" min="1980" max="2100"') + inp('twP', 'Matricule', '', 'maxlength="15" placeholder="AA 123 BC"') + '</div>' + site('twS1') + '</div>' +
      '<div data-tw="garde" hidden><div class="field"><span>Ce que c\'est</span><div class="roles">' + [['terrain', 'Terrain'], ['batiment', 'Bâtiment'], ['vehicule', 'Véhicule'], ['materiel', 'Matériel']].map(function (k) { return '<label class="choice"><input type="radio" name="twk" value="' + k[0] + '"' + (k[0] === (z.k === 't' ? 'terrain' : z.k === 'v' ? 'vehicule' : 'materiel') ? ' checked' : '') + '><b>' + k[1] + '</b></label>'; }).join('') + '</div></div>' + inp('twN', 'Nom du bien *', nm, 'maxlength="80"') + inp('twL', 'Où il se trouve', '', 'maxlength="80" placeholder="Ville, quartier"') + '</div>' +
      '<div data-tw="stock" hidden><div id="twC"></div><div id="twF"><label class="search">' + a.I.search + '<input id="twQ" type="search" autocomplete="off" placeholder="Chercher le produit : nom ou référence"></label><div class="list card" id="twR" hidden></div></div><label class="field"><span>Quantité reçue *</span><input class="input" id="twA" type="number" inputmode="decimal" min="0" step="any"></label>' + site('twS2') + '<div class="small muted" id="twU" style="margin-top:8px"></div></div>' +
      '<div data-tw="deja" hidden><label class="field"><span>Sa fiche *</span><select class="input" id="twE"><option value="">Choisir</option>' + FREE.map(function (x) { return '<option value="' + esc(x.v) + '">' + esc(x.n) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="note" id="twI" style="margin-top:6px"></div><button class="btn full" id="twGo" style="margin-top:8px">Enregistrer</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, to = function () { var c = el.querySelector('input[name=tw]:checked'); return c ? c.value : ''; }, qty = function () { return Math.max(0, parseFloat(String($('twA').value).replace(',', '.')) || 0); };
      var unit = function () { var q = qty(); $('twU').textContent = q > 0 ? 'Prix d\'achat : ' + F(g.amt / q) + ' l\'un (' + F(g.amt) + ' ÷ ' + a.qty(q) + ').' : ''; };
      var look = function () {
        var t = to(); [].forEach.call(el.querySelectorAll('[data-tw]'), function (d) { d.hidden = d.getAttribute('data-tw') !== t; });
        $('twI').textContent = t === 'tard' ? 'Il attend dans Comptes de caisse, « Biens reçus en échange ». Vous touchez « Ranger » quand vous savez.' : t === 'deja' ? 'Sa fiche est seulement reliée à cet échange : ni son prix ni l\'argent ne changent.' : t ? 'Son prix d\'achat est ' + F(g.amt) + ', la valeur de l\'échange. Rien ne sort de la caisse.' : 'Choisissez où il va.';
      };
      el.addEventListener('change', function (e) { if (e.target && e.target.name === 'tw') look(); }); look(); $('twA').addEventListener('input', unit);
      var sel = function (p) { pick = p; $('twF').hidden = !!p; $('twC').innerHTML = p ? '<div class="card list" style="margin-bottom:10px"><div class="item"><span class="grow"><b>' + esc(p.name) + '</b>' + (p.ref ? '<div class="small muted">Réf. ' + esc(p.ref) + '</div>' : '') + '</span><button type="button" class="btn ghost sm" id="twX">Changer</button></div></div>' : ''; if (p) $('twX').onclick = function () { sel(null); }; };
      if (S && S.watchProducts) S.watchProducts(function (l) { if (document.body.contains(el)) prods = l || []; });
      var res = function () { var q = $('twQ').value.trim(), r = $('twR'); if (q.length < 2) { r.hidden = true; return; } var m = window.SU_CHERCHE(prods.filter(function (p) { return p.unit !== 'service' && !p.hasVariants && !p.mergedInto; }), q.toLowerCase()), pt = window.SU_CHERCHE.part(r, q, m, 20, res); r.hidden = false; r.innerHTML = m.length ? pt.l.map(function (p) { return S.pickRow(p, 'data-add="' + esc(p.id) + '"', { btn: 'Choisir', noPrice: true }); }).join('') + pt.h : '<div class="empty">Aucun produit pour « ' + esc(q) + ' ». Touchez « + Nouveau produit ».</div>'; };
      $('twQ').oninput = function () { clearTimeout(tq); tq = setTimeout(res, 170); };
      $('twR').onclick = function (e) { var b = e.target.closest('[data-add]'); if (b) sel(prods.filter(function (p) { return p.id === b.dataset.add; })[0]); };
      /* Nouveau produit : sans stock de départ, la quantité s'écrit ici (sinon elle compterait deux fois). */
      if (S && S.addBtn) S.addBtn($('twQ'), function (p) { prods.push(p); sel(p); }, function () { return { noQty: true, cost: R(g.amt / (qty() || 1)) }; });
      $('twGo').onclick = function () {
        var btn = this, t = to(), v = function (i) { return ($(i) ? $(i).value : '').trim(); }; if (!t) return a.toast('Choisissez où il va');
        if (t === 'tard') { close(); a.toast('Il attend dans « Biens reçus en échange »'); if (done) done(); return; }
        if (t === 'revente' && (!v('twB') || !v('twM'))) return a.toast('Écrivez la marque et le modèle'); if (t === 'garde' && v('twN').length < 2) return a.toast('Écrivez le nom du bien');
        if (t === 'stock') { if (!pick) return a.toast('Choisissez le produit, ou « + Nouveau produit »'); if (!(qty() > 0)) return a.toast('Écrivez la quantité reçue'); }
        if (t === 'deja' && !v('twE')) return a.toast('Choisissez sa fiche');
        btn.disabled = true;
        /* Relu juste avant : une autre personne l'a peut-être déjà rangé, ou la vente vient d'être annulée. */
        load().then(function (G) {
          var n = G.filter(function (x) { return x.key === g.key; })[0]; if (!n || n.gone) throw { message: 'cette vente est annulée' }; if (n.to) throw { message: 'il est déjà rangé dans ' + n.to.where }; g = n;
          if (t === 'deja') return link(v('twE'));
          return t === 'revente' ? toCar({ brand: v('twB').slice(0, 60), model: v('twM').slice(0, 40), year: R(v('twY')) || '', plate: v('twP').toUpperCase().slice(0, 15), site: v('twS1') || SI[0] }) : t === 'garde' ? toAsset({ kind: el.querySelector('input[name=twk]:checked').value, name: v('twN').slice(0, 80), place: v('twL') }) : toStock(pick, qty(), v('twS2') || SI[0]);
        }).then(function (m) { close(); a.toast(m); if (done) done(); }).catch(function (e) { btn.disabled = false; a.toast('Pas enregistré : ' + err(e)); });
      };
    });
    function note() { return ('Reçu en échange' + (g.client ? ' de ' + g.client : '') + (g.from ? ', ' + g.from : '')).slice(0, 200); }
    function link(x) { return a.db.collection(x[0] === 'a' ? 'assets' : 'resaleCarsPrivate').doc(x.slice(2)).update({ troc: g.key, updatedAt: Date.now(), updatedBy: a.S.email }).then(function () { a.log('achat', a.myName() + ' a relié le bien reçu en échange (' + F(g.amt) + ', ' + note() + ') à sa fiche'); return 'Relié à sa fiche'; }); }
    function toCar(d) {
      return window.SU_NEXTNO('VR-', 'vr-' + new Date().getFullYear()).then(function (no) {
        var N = Date.now(), ref = a.db.collection('resaleCars').doc(), b = a.db.batch();
        b.set(ref, Object.assign(d, { no: no, vin: '', km: 0, color: '', note: note(), status: 'achete', parts: [], labor: [], photos: [], createdAt: N, by: a.S.email, byName: a.myName(), updatedAt: N, updatedBy: a.S.email }));
        /* buyMode « echange » : aucun argent ne sort (js/revente.js), et la comptabilité prend le compte 4718. */
        b.set(a.db.collection('resaleCarsPrivate').doc(ref.id), { troc: g.key, seller: g.client || '', sellerKey: g.ck || '', sellerPhone: '', buyDate: day(g.t), buyPrice: g.amt, buyMode: 'echange', buyAt: N, buyAcct: '', fees: [], costs: {}, payments: [], askPrice: 0, updatedAt: N, updatedBy: a.S.email });
        return b.commit().then(function () { a.log('atelier', a.myName() + ' a rangé dans Véhicules à revendre ' + no + ' (' + d.brand + ' ' + d.model + '), reçu en échange pour ' + F(g.amt)); return 'Rangé dans Véhicules à revendre : ' + no; });
      });
    }
    function toAsset(d) {
      return window.SU_NEXTNO('PA-', 'pa-' + new Date().getFullYear()).then(function (no) {
        var N = Date.now();
        return a.db.collection('assets').doc().set(Object.assign(d, { no: no, troc: g.key, origin: 'echange', srcNo: g.from ? '· ' + g.from : '', area: '', qty: 1, site: SI[0], seller: g.client || '', sellerKey: g.ck || '', sellerPhone: '', buyDate: day(g.t), buyPrice: g.amt, note: note(), fees: [], pays: [], salePays: [], photos: [], status: 'garde', by: a.S.email, byName: a.myName(), createdAt: N, updatedAt: N, updatedBy: a.S.email })).then(function () { a.log('achat', a.myName() + ' a rangé au patrimoine ' + no + ' (' + d.name + '), reçu en échange pour ' + F(g.amt)); return 'Rangé dans Patrimoine : ' + no; });
      });
    }
    function toStock(p, q, st) {
      return S.applyMove(p.id, st, 'entree', q, note(), 'troc:' + g.key).then(function () {
        return a.db.collection('productsPrivate').doc(p.id).set({ cost: R(g.amt / q), updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true }).catch(function () {});
      }).then(function () { return 'Entré dans le stock : ' + a.qty(q) + ' × ' + p.name; });
    }
  }

  /* ---------- Vente annulée : le bien est à rendre ---------- */
  function undo(g) {
    var a = A(), T = g.to, N = Date.now(), why = ('Vente annulée' + (g.from ? ' (' + g.from + ')' : '') + ' : rendu à ' + (g.client || 'son propriétaire')).slice(0, 160); if (T.sold) return Promise.reject({ message: 'il est déjà revendu' });
    if (T.t === 'stock') return S0().applyMove(T.pid, T.site, 'sortie', T.q, why, 'troc:' + g.key);
    if (T.t === 'garde') return a.db.collection('assets').doc(T.id).update({ status: 'annule', cancelReason: why, cancelBy: a.S.email, updatedAt: N, updatedBy: a.S.email }).then(function () { a.log('annulation', a.myName() + ' a retiré du patrimoine ' + T.no + ' : ' + why); });
    if (T.work) return Promise.reject({ message: 'des pièces ou des frais sont déjà notés sur ce véhicule : ouvrez sa fiche' });
    return a.db.collection('resaleCars').doc(T.id).update({ status: 'annule', cancelReason: why, updatedAt: N, updatedBy: a.S.email }).then(function () { a.log('annulation', a.myName() + ' a retiré le véhicule à revendre ' + T.no + ' : ' + why); });
  }
  function S0() { return window.SU_STOCK; }
  function backSheet(g, done) {
    var a = A(), esc = a.esc, T = g.to;
    a.sheet('<h2>À rendre au client</h2><div class="card list"><div class="item"><span class="grow"><b>' + esc(g.d || T.name || 'Bien reçu en échange') + '</b><div class="small muted">' + esc(sub(g)) + '</div></span><b>' + F(g.all) + '</b></div></div>' +
      '<div class="note' + (T.sold ? ' warn' : '') + '" style="margin-top:8px">La vente est annulée : ce bien est à rendre' + (g.client ? ' à ' + esc(g.client) : '') + '. ' + (T.sold ? 'Mais il est déjà revendu (' + esc(T.no) + ') : rien n\'est retiré. Voyez avec le client.' : 'Il est encore dans ' + esc(T.where) + (T.no ? ' (' + esc(T.no) + ')' : '') + '.') + '</div>' +
      (T.sold || !can() ? '' : '<button class="btn danger full" id="tbGo" style="margin-top:8px">Il est rendu : le retirer</button>') + '<a class="btn ghost full" id="tbS" href="' + T.href + '" style="margin-top:8px">Voir sa fiche</a>', function (el, close) {
      el.querySelector('#tbS').onclick = function (e) { e.preventDefault(); close(); location.hash = T.href; };
      var b = el.querySelector('#tbGo'); if (b) b.onclick = function () { b.disabled = true; undo(g).then(function () { close(); a.toast('Retiré de ' + T.where); if (done) done(); }, function (e) { b.disabled = false; a.toast('Pas retiré : ' + err(e)); }); };
    });
  }

  /* ---------- Appelé par les pages ---------- */
  /* Un paiement en échange vient d'être écrit (ids : les paiements, ou la vente) : on demande tout de suite où va le bien. */
  function after(ids) {
    if (!can() || !(ids || []).length) return; setTimeout(function () {
      load().then(function (G) { var L = G.filter(function (g) { return !g.gone && !g.to && g.ids.some(function (i) { return ids.indexOf(i) >= 0; }); }), next = function () { var g = L.shift(); if (g) ask(g, function () { setTimeout(next, 300); }); }; next(); }).catch(function () {});
    }, 700);
  }
  /* Une vente vient d'être annulée : ses biens reçus en échange, déjà rangés, sont à rendre. f(bien) : ceux de cette vente. */
  function cancelled(f) {
    setTimeout(function () { load().then(function (G) { var L = G.filter(function (g) { return g.gone && g.to && f(g); }), next = function () { var g = L.shift(); if (g) backSheet(g, function () { setTimeout(next, 300); }); }; next(); }).catch(function () {}); }, 700);
  }
  function saleOff(id) { cancelled(function (g) { return g.sales.indexOf(id) >= 0; }); }
  function paysOff(L) { var I = (L || []).filter(function (p) { return p.mode === 'echange'; }).map(function (p) { return p.id; }); if (I.length) cancelled(function (g) { return I.indexOf(g.ids[0]) >= 0; }); }
  /* Comptes de caisse › « Où est l'argent » : ce qui attend d'être rangé, et ce qui est à rendre. */
  function card(el) {
    if (!el) return; load().then(function (G) {
      if (!el.isConnected) return; var a = A(), esc = a.esc, W = waiting(G), B = back(G), it = function (g, k, i, t, st) { return '<div class="item"><span class="grow">' + esc(g.d || 'Bien reçu en échange') + '<div class="small muted">' + esc(sub(g)) + '</div>' + (st ? '<div class="small" style="color:var(--rouge)">' + st + '</div>' : '') + '</span><b>' + F(k === 'b' ? g.all : g.amt) + '</b>' + (t ? '<button type="button" class="btn sm" data-' + k + '="' + i + '">' + t + '</button>' : '') + '</div>'; };
      el.innerHTML = (W.length ? '<div class="card list"><div class="card-h"><span>Biens reçus en échange <span class="small muted">' + F(W.reduce(function (t, g) { return t + g.amt; }, 0)) + ' · pas dans la caisse, à ranger</span></span></div>' + W.map(function (g, i) { return it(g, 'w', i, can() ? 'Ranger' : ''); }).join('') + '</div>' : '') +
        (B.length ? '<div class="card list" style="margin-top:8px"><div class="card-h"><span>Vente annulée : à rendre au client</span></div>' + B.map(function (g, i) { return it(g, 'b', i, 'Voir', g.to.sold ? 'déjà revendu' : 'encore dans ' + esc(g.to.where)); }).join('') + '</div>' : '');
      [].forEach.call(el.querySelectorAll('[data-w]'), function (b) { b.onclick = function () { ask(W[+b.dataset.w], function () { card(el); }); }; });
      [].forEach.call(el.querySelectorAll('[data-b]'), function (b) { b.onclick = function () { backSheet(B[+b.dataset.b], function () { card(el); }); }; });
    }).catch(function () {});
  }
  /* En haut de la fiche du bien ou du véhicule, quand la vente qui l'a amené est annulée. */
  function banner(el, key) { if (!el || !key) return; load().then(function (G) { var g = G.filter(function (x) { return x.key === key; })[0]; if (!g || !g.gone || !g.to || !el.isConnected) return; el.innerHTML = '<button type="button" class="note warn" style="width:100%;text-align:left">La vente qui a amené ce bien est annulée : il est à rendre' + (g.client ? ' à ' + A().esc(g.client) : '') + '. Toucher pour voir.</button>'; el.firstChild.onclick = function () { backSheet(g); }; }).catch(function () {}); }
  /* Comptabilité : la marchandise entrée dans le stock (601) contre le bien reçu en paiement (4718). Le véhicule et le patrimoine écrivent la leur. */
  function entries(G, inDay, E) { (G || []).forEach(function (g) { if (g.gone || !g.to || g.to.t !== 'stock') return; var d = day(g.to.at || g.t); if (inDay(d)) E(d, 'OD', 'ÉCHANGE', 'Marchandise reçue en échange · ' + g.to.name, [{ acc: '601', d: g.amt, c: 0 }, { acc: '4718', d: 0, c: g.amt }]); }); }
  window.SU_TROC = { load: load, ask: ask, after: after, saleOff: saleOff, paysOff: paysOff, card: card, banner: banner, entries: entries, can: can, sees: sees };
})();
