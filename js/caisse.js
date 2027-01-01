/* Gestion SU — module Caisse et ventes (comptoir).
   Une vente = un ticket numéroté (V2026-00001), le stock baisse dans la même opération.
   Sans réseau : la vente est gardée et part au retour du réseau (numéro provisoire). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var PAY = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque', credit: 'À crédit', echange: 'Échange' };
  var cart = [], st = { q: '', shop: 'tout' }, products = [], fromQuote = null;
  /* Remise sur toute la vente, en francs (demande du propriétaire, 12/12/2026 : « les remises ne viennent pas des fois, dans tous les endroits ») :
     écrite sur la vente (discount), montrée sur le panier, la facture PDF et le ticket ; celle d'un devis passe à la caisse avec lui. */
  var disc = 0;
  var ALL = 'Tous les lieux';
  /* Petit chariot de la touche « Ajouter au panier » des lignes de Nouvelle vente (demande du propriétaire, 08/12/2026 : discrète, minuscule, décorée). */
  var CARTI = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3.5h3l2.6 11.2h10.6l2.2-8H7"/><path d="M13 8.5v4M11 10.5h4"/></svg>';
  var curSite = '', mainPK = null, payPK = null, coChosen = false, resetSale = null; /* payPK : le client montré dans Encaisser */ /* coChosen : l'entreprise a été choisie à l'étape 2 */ /* boutique choisie à l'étape 2, et le choix du client de l'étape 1 */

  function A() { return window.SU; }
  function S() { return window.SU_STOCK; }
  /* ---------- 5 ventes ouvertes en même temps (4 au début, 5 à sa demande) (demande du propriétaire, 05/12/2026) ----------
     Comme 4 comptoirs : chaque onglet garde son client, son panier, sa société, sa boutique. Un client réfléchit ? On sert le suivant,
     sa vente reste intacte. Gardé sur l'appareil (localStorage), même si le logiciel se ferme. Le stock ne bouge qu'à l'encaissement. */
  var NSLOT = 5, SLOTS = null, CUR = 0, slotInit = null, slotMute = false; /* slotMute : on vide l'écran sans toucher à la vente gardée */
  function slotKey() { var a = A(); return 'su_pos_' + ((a && a.S && a.S.email) || 'x'); }
  function slotsLoad() { if (SLOTS) return; try { var o = JSON.parse(localStorage.getItem(slotKey()) || 'null'); if (o && o.s && o.s.length) { SLOTS = o.s.slice(0, NSLOT); while (SLOTS.length < NSLOT) SLOTS.push({}); CUR = Math.min(NSLOT - 1, Math.max(0, +o.c || 0)); } } catch (e) {} if (!SLOTS) { SLOTS = []; for (var i = 0; i < NSLOT; i++) SLOTS.push({}); } }
  function slotsKeep() { try { localStorage.setItem(slotKey(), JSON.stringify({ s: SLOTS, c: CUR })); } catch (e) {} }
  function slotFull(x) { return !!(x && ((x.cart && x.cart.length) || (x.client && (x.client.name || x.client.phone)))); }
  /* L'onglet ouvert reprend ce qui est à l'écran (appelé à chaque changement). */
  function slotSave() {
    if (!SLOTS || !mainPK || slotMute) return; var c = null; try { c = mainPK.carry(); } catch (e) {} /* tout ce qui est écrit : client, véhicule, chauffeur (v1009) */
    var x = { cart: cart.slice(), client: c, co: coChosen ? (agroOn ? 'AGRO' : payCo) : '', site: curSite || '', quote: fromQuote && fromQuote.id ? fromQuote.id : '', disc: disc || 0 };
    var old = SLOTS[CUR] || {}; x.since = slotFull(x) ? (old.since || Date.now()) : 0;
    SLOTS[CUR] = x; slotsKeep(); drawSlots();
  }
  function slotApply(i) {
    var x = SLOTS[i] || {}; cart = (x.cart || []).slice(); coChosen = !!x.co; agroOn = x.co === 'AGRO'; payCo = x.co === 'AGRO' ? 'SUNUS' : (x.co || 'SA'); curSite = x.site || '';
    fromQuote = x.quote ? { id: x.quote, client: x.client || {} } : null; slotInit = x.client || null; disc = Math.max(0, Math.round(+x.disc || 0));
  }
  function drawSlots() {
    var el = document.getElementById('cSlots'); if (!el || !SLOTS) return; var a = A(), esc = a.esc, now = Date.now();
    el.innerHTML = SLOTS.map(function (x, i) {
      var full = slotFull(x), t = Math.max(0, (x.cart || []).reduce(function (s2, it) { return s2 + Math.round(it.qty * it.price); }, 0) - (+x.disc || 0)), long = full && i !== CUR && x.since && now - x.since > 15 * 60000;
      return '<button type="button" class="pos-slot' + (i === CUR ? ' on' : '') + (full ? ' full' : '') + '" data-slot="' + i + '" data-noic title="' + (full ? 'Vente en attente' : 'Vente libre') + '">' + (long ? '<i class="pos-dot" title="Attend depuis plus de 15 minutes"></i>' : '') +
        '<b>' + (full && x.client && x.client.name ? esc(String(x.client.name).slice(0, 18)) : 'Vente ' + (i + 1)) + '</b><small>' + (full ? (t ? a.fmt(t) + ' F' : 'client choisi') : 'libre') + '</small></button>';
    }).join('');
  }
  function slotGo(i) {
    if (i === CUR) return; slotSave(); CUR = i; slotsKeep();
    window.SU_VIEWS.caisse();
  }
  function site() { var s = curSite || (A().S.staff && A().S.staff.site); var list = S().SITES; return s && s !== ALL && list.indexOf(s) >= 0 ? s : (list[0] || 'Principal'); }
  function priceOf(p) { return p.promo > 0 && p.promo < p.price ? p.promo : (p.price || 0); }
  function total() { return cart.reduce(function (t, it) { return t + Math.round(it.qty * it.price); }, 0); }
  /* La remise ne dépasse jamais le total des articles ; net() = ce que le client paie avant la TVA. */
  function discNow() { return Math.min(total(), Math.max(0, Math.round(+disc || 0))); }
  function net() { return total() - discNow(); }
  function canDisc() { var a = A(); return !!(a.S.owner || a.S.manager); }
  function discSheet() {
    var a = A(), t = total();
    a.sheet('<h2>Remise sur la vente</h2><div class="small muted">Total des articles : <b>' + a.fmt(t) + ' F</b>. La remise est écrite sur la facture et sur le ticket.</div>' +
      '<label class="field"><span>Remise (F)</span><input class="input" id="rdA" type="number" inputmode="numeric" min="0" value="' + (discNow() || '') + '" placeholder="0"></label>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap">' + [5, 10, 15, 20].map(function (p) { return '<button type="button" class="btn sm ghost" data-pc="' + p + '">' + p + ' %</button>'; }).join('') + '</div>' +
      '<div class="card list" id="rdT" style="margin-top:8px"></div><button class="btn full" id="rdOk" style="margin-top:8px">Valider la remise</button>' + (discNow() ? '<button class="btn ghost full" id="rdNo" style="margin-top:8px">Enlever la remise</button>' : ''), function (el, close) {
      var A$ = el.querySelector('#rdA'), show = function () { var v = Math.min(t, Math.max(0, Math.round(+A$.value || 0))); el.querySelector('#rdT').innerHTML = '<div class="item"><span class="grow muted">Remise</span><span>− ' + a.fmt(v) + ' F</span></div><div class="item"><b class="grow">Total après remise</b><b>' + a.fmt(t - v) + ' F</b></div>'; };
      A$.oninput = show; show();
      el.querySelectorAll('[data-pc]').forEach(function (b) { b.onclick = function () { A$.value = Math.round(t * (+b.dataset.pc) / 100); show(); }; });
      el.querySelector('#rdOk').onclick = function () { var v = Math.max(0, Math.round(+A$.value || 0)); if (v > t) return a.toast('La remise est plus grande que le total'); disc = v; close(); drawCart(); };
      var no = el.querySelector('#rdNo'); if (no) no.onclick = function () { disc = 0; close(); drawCart(); };
    });
  }
  function count() { return cart.reduce(function (t, it) { return t + (it.unit === 'kg' ? 1 : it.qty); }, 0); }
  /* Vendeurs de l'agro seulement (Cheikh, Elhadji…) : ils ne vendent pas de pièces auto, donc pas de véhicule dans « Le client » (demande du propriétaire, 13/12/2026 :
     « les vendeurs côté agro n'ont pas besoin des informations des véhicules »). */
  function agroSeller() { var a = A(); return !!(a.S.ro || (!a.can(['vendeur']) && a.can(['agro']))); }
  function canSell(p) { var a = A(); if (a.S.ro) return SU_IS_AGRO(p.cat); /* responsables en lecture (Cheikh, Ablaye) : seulement l'agro à la caisse (demande du propriétaire, 12/12/2026) */ if (a.can(['vendeur'])) return true; return a.can(['agro']) && SU_IS_AGRO(p.cat); }
  function phoneWa(p) { var d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d; }

  // ---------- Écran de vente ----------
  /* La page se redessine pendant qu'une fenêtre est ouverte par-dessus Nouvelle vente (le poids d'un produit, Encaisser…) : on ne touche ni à la vente ni à cette fenêtre
     (v1026, vu sur l'ordinateur du propriétaire : la vente était refaite et la fenêtre « papaya » restait cachée dessous). Seule la page derrière est refaite. */
  var posLive = null;
  function posKeep() {
    if (!posSh || !document.body.contains(posSh.bg)) return false; var L = document.querySelectorAll('.sheet-bg'), top = L[L.length - 1]; if (!top || top === posSh.bg || !(posSh.bg.compareDocumentPosition(top) & 4)) return false;
    try { if (sessionStorage.getItem('su_cart') || sessionStorage.getItem('su_slot_go') != null) return false; } catch (e) {}
    return true;
  }
  window.SU_VIEWS.caisse = function (arg) {
    if (arg !== 'jour' && posKeep()) { viewDay(); if (posLive) posLive(); return; }
    closePos();
    if (arg === 'jour') return viewDay();
    var a = A(), esc = a.esc;
    if (!a.can(['vendeur', 'agro']) || a.S.ro && !a.S.agroRw) return viewDay(); /* lecture seule sans case agro (Ablaye) : il voit les ventes, il ne vend pas */
    slotsLoad();
    /* Touché depuis « Travail en cours » du tableau de bord : on ouvre ce comptoir-là. */
    var sg = null; try { sg = sessionStorage.getItem('su_slot_go'); sessionStorage.removeItem('su_slot_go'); } catch (e) {} if (sg != null && +sg >= 0 && +sg < NSLOT) { CUR = +sg; slotsKeep(); }
    slotApply(CUR);
    if (sessionStorage.getItem('su_cart') && slotFull(SLOTS[CUR])) { for (var fi = 0; fi < NSLOT; fi++) if (!slotFull(SLOTS[fi])) { CUR = fi; slotApply(CUR); break; } }
    try { var pc = sessionStorage.getItem('su_cart'); if (pc) { cart = JSON.parse(pc); disc = Math.max(0, Math.round(+sessionStorage.getItem('su_cartDisc') || 0)); fromQuote = { id: sessionStorage.getItem('su_cartQuote') || '', client: JSON.parse(sessionStorage.getItem('su_cartClient') || '{}') }; if (sessionStorage.getItem('su_cartCo')) { payCo = sessionStorage.getItem('su_cartCo'); coChosen = true; } if (S().SITES.indexOf(sessionStorage.getItem('su_cartSite')) >= 0) curSite = sessionStorage.getItem('su_cartSite'); /* commande d'un client : le lieu où sa pièce attend (v1030) */ ['su_cart', 'su_cartQuote', 'su_cartClient', 'su_cartCo', 'su_cartDisc', 'su_cartSite'].forEach(function (k) { sessionStorage.removeItem(k); }); } } catch (e) {}
    /* Nouvelle vente : une fenêtre à droite, comme Nouveau devis (la moitié de l'écran sur ordinateur, tout l'écran sur téléphone).
       Derrière, la page des ventes du jour. Fermer la fenêtre ramène aux ventes du jour ; le panier reste gardé. */
    var FX = S().fixKit ? S().fixKit(function () { drawTiles(); }) : null;
    /* Les véhicules à revendre se trouvent aussi ici (Mandiaye, 31/12/2026, v1063) : « Vendre » ouvre la vente du véhicule par-dessus, le Retour ramène ici. */
    var RV = window.SU_RESALE && window.SU_RESALE.ok && window.SU_RESALE.ok() && !agroSeller() ? window.SU_RESALE : null, cars = [];
    viewDay();
    a.sheet('<h2>Nouvelle vente</h2><div class="pos"><div class="pos-main stack">' +
      (window.SU_ASKFOR ? '<div class="note"><b>Facture demandée par ' + esc(window.SU_ASKFOR.byName || 'Abdoulaye') + '</b> pour ' + esc((window.SU_ASKFOR.client || {}).name || '') + ' : ' + esc(window.SU_ASKFOR.text || '') + (window.SU_ASKFOR.amount ? ' · prix convenu ' + a.fmt(window.SU_ASKFOR.amount) + ' F' : '') + ' <button class="btn sm ghost" id="afX" type="button">Annuler</button></div>' : '') +
      '<div class="head"><div class="muted small" id="cWhere">' + esc(site()) + ' · ' + esc(a.myName()) + '</div><a class="btn ghost sm" href="#/caisse/jour">Ventes du jour</a></div>' +
      '<div class="pos-slots" id="cSlots" role="tablist" aria-label="Ventes en cours"></div>' +
      /* Même ordre que l'atelier et le devis : 1. le client (ou nouveau client, avec son téléphone), 2. la boutique (son stock), 3. les produits. */
      '<div class="card pad stack" style="gap:8px"><b>1. Le client *</b><div id="cPick"></div><div id="cCc"></div></div>' + /* cCc : ses commandes en cours (v1030, js/pourclient.js) */
      '<div class="card pad stack" id="cStepCo" style="gap:8px" hidden><b>2. L\'entreprise qui vend</b><div class="seg co-seg" id="cCo">' + (a.S.ro ? [] : [['SA', 'Saloum Automobile', 'sans TVA'], ['SUNUS', 'Saloum Univers Services Groupe', 'TVA 18 %']]).map(function (c) { return '<button type="button" data-co="' + c[0] + '" class="' + (coChosen && !agroOn && payCo === c[0] ? 'on' : '') + '">' + c[1] + '<br><small>' + c[2] + '</small></button>'; }).join('') +
        /* Agro (demande du propriétaire, 06/12/2026) : fruits, légumes, poissons de notre production. Facture Saloum Univers Services Groupe, sans TVA,
           argent dans le compte Saloum Agro, pas de véhicule, seulement les produits agro. */
        '<button type="button" data-co="AGRO" class="co-pick co-AGRO' + (coChosen && agroOn ? ' on' : '') + '" data-noic><img class="co-lg" src="img/logo-su.png" alt=""><span class="co-tx">Saloum Agro<small>fruits, légumes, plants · sans TVA</small></span></button>' + '</div></div>' +
      '<div class="card pad stack" id="cStep2" style="gap:8px" hidden><b>3. La boutique</b><div class="chips" data-liste="1" id="cSite">' + S().SITES.map(function (x) { return '<button type="button" class="chip' + (x === curSite ? ' on' : '') + '" data-site="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div></div>' +
      '<div class="stack" id="cStep3" hidden><b>4. Les produits' + (curSite ? ' · stock de ' + esc(curSite) : '') + '</b>' +
      '<label class="search">' + a.I.search + '<input id="cq" type="search" autocomplete="off" placeholder="Chercher ou scanner un produit" aria-label="Chercher un produit" value="' + esc(st.q) + '">' +
      ('BarcodeDetector' in window ? '<button class="icon-btn" id="cScan" type="button" aria-label="Scanner un code-barres"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7V5h3M17 5h3v2M20 17v2h-3M7 19H4v-2M8 9v6M11 9v6M14 9v6M17 9v6"/></svg></button>' : '') + '</label>' +
      (agroSeller() ? '' : '<button type="button" class="btn ghost sm pos-mo" id="cMo">Ajouter main d\'œuvre ou diagnostic</button>') +
      '<div class="chips" data-liste="1" id="cSh">' + [['tout', 'Toutes les catégories'], ['auto', 'Auto'], ['agro', 'Fruits'], ['legumes', 'Légumes'], ['cereales', 'Céréales'], ['tilapia', 'Poissons'], ['pep', 'Pépinière']].concat(RV ? [['vehic', 'Véhicules à revendre']] : []).map(function (s) { return '<button class="chip' + (st.shop === s[0] ? ' on' : '') + '" data-h="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div>' +
      '<div class="row" style="gap:6px;align-items:center;flex-wrap:wrap">' + (a.sortBar ? a.sortBar('pieces') : '') + '<span class="grow"></span><div class="chips pos-vue" data-liste="1" id="cVue" role="group" aria-label="Affichage des produits"><button type="button" class="chip" data-v="l">Affichage : liste</button><button type="button" class="chip" data-v="c">Affichage : cases</button></div>' + (FX ? FX.bar() : '') + '</div>' +
      '<div class="tiles" id="cTiles"><div class="empty">Chargement…</div></div></div></div>' +
      '<aside class="pos-cart card" id="cCart"></aside></div>' +
      '<div class="pos-bar" id="cBar"></div>', function (el, close) { posOpen(el, close); });
    var cpf = null;
    /* La liste des boutiques arrive parfois après l'écran (Paramètres) : on la redessine. */
    var drawSites = function () { var el = document.getElementById('cSite'); if (!el) return; var L = S().SITES, h = L.map(function (x) { return '<button type="button" class="chip' + (x === curSite ? ' on' : '') + '" data-site="' + esc(x) + '">' + esc(x) + '</button>'; }).join(''); if (el._h !== h) { el.innerHTML = h; el._h = h; } };
    var steps = function () {
      if (curSite && S().SITES.length && S().SITES.indexOf(curSite) < 0) curSite = ''; /* boutique fermée ou retirée */
      drawSites(); var g = mainPK ? mainPK.get() : {}, s2 = document.getElementById('cStep2'), s3 = document.getElementById('cStep3'); if (!s2) return;
      var sc = document.getElementById('cStepCo'); if (sc) sc.hidden = !g.picked;
      s2.hidden = !(g.picked && coChosen); s3.hidden = !(g.picked && coChosen && curSite);
      var wh = document.getElementById('cWhere'); if (wh) wh.textContent = site() + ' · ' + a.myName();
      var t3 = s3.querySelector('b'); if (t3) t3.textContent = '4. Les produits' + (curSite ? ' · stock de ' + curSite : '');
    };
    var CC = window.SU_CCLI, ccOk = !!CC && CC.canMake() && !agroSeller(), ccShow = function () { var bx = document.getElementById('cCc'), c = mainPK && mainPK.get().client; if (!CC || !bx) return; var k = c ? (/^\d{11,15}(-[ep])?$/.test(c.key || '') ? c.key : window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(c.phone) : '') : ''; CC.forCaisse(bx, String(k || '').length >= 11 ? k : '', fromQuote && fromQuote.id); };
    var ccAsk = function (p) { if (!CC) return; CC.form({ client: mainPK ? mainPK.carry() : null, co: coChosen && !agroOn ? payCo : '', items: [{ pid: p.id, name: p.name, ref: p.ref || '', unit: p.unit || 'piece', qty: 1, price: priceOf(p), cat: p.cat || 'bmw', kind: 'piece', warranty: p.warranty || '' }] }); }; ccNeed = ccOk ? ccAsk : null;
    var init0 = slotInit && (slotInit.name || slotInit.phone) ? slotInit : fromQuote && fromQuote.client && (fromQuote.client.name || fromQuote.client.phone) ? fromQuote.client : (window.SU_ASKFOR && window.SU_ASKFOR.client) || (mainPK && mainPK.carry());
    /* À la caisse : le client, et son véhicule si on veut (facultatif, jamais obligatoire). */
    mainPK = window.SU_PICK.mount(document.getElementById('cPick'), { vehicle: agroSeller() ? 'none' : 'optional', init: init0 && (init0.name || init0.phone) ? init0 : null, onType: slotSave, onChange: function () { steps(); slotSave(); ccShow(); cart.forEach(function (it) { remApply(it, products.filter(function (x) { return x.id === it.pid; })[0]); }); } });
    slotInit = null; drawSlots();
    if (window.SU_CCLI) window.SU_CCLI.watch(document.getElementById('cCc'), ccShow);
    document.getElementById('cSlots').onclick = function (e) { var b = e.target.closest('[data-slot]'); if (b) slotGo(+b.dataset.slot); };
    document.getElementById('cCo').onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; if (b.dataset.co === 'AGRO' && cart.some(isMo)) return a.toast('Une vente Saloum Agro n\'a pas de main d\'œuvre : retirez-la d\'abord du panier'); agroOn = b.dataset.co === 'AGRO'; payCo = agroOn ? 'SUNUS' : b.dataset.co; coChosen = true; agroLook(); drawTiles(); keepCo(); slotSave(); this.querySelectorAll('[data-co]').forEach(function (x) { x.classList.toggle('on', x === b); }); steps(); };
    /* Vente terminée : tout revient à zéro (client, véhicule, entreprise, boutique, recherche, panier). Le vendeur choisit tout lui-même. */
    resetSale = function () {
      zero(); var q = document.getElementById('cq'); if (q) q.value = '';
      [].forEach.call(document.querySelectorAll('#cCo [data-co]'), function (x) { x.classList.remove('on'); });
      try { if (mainPK) mainPK.reset(); } catch (e) {}
      steps(); drawTiles(); drawCart(); var sh = document.querySelector('.sheet.pos-sheet'); if (sh) sh.scrollTop = 0; else window.scrollTo(0, 0);
    };
    document.getElementById('cSite').onclick = function (e) { var b = e.target.closest('[data-site]'); if (!b) return; curSite = b.dataset.site; steps(); drawTiles(); drawCart(); slotSave(); };
    /* Affichage en liste (demande du propriétaire, 08/12/2026 : « afficher horizontalement, avec les détails, pour voir beaucoup de pièces à la fois ») :
       une ligne par produit (photo, nom, référence, place dans la voiture, stock, prix, +). « Cases » garde l'affichage d'avant. Le choix reste sur l'appareil. */
    /* Toutes les informations utiles à la vente, en entier (demande du propriétaire, 08/12/2026), jamais le prix d'achat ni le prix en gros (privés). */
    var plInfo = function (p, pl) {
      var c = window.SU_COND || {};
      return [p.ref ? '<span>' + (S().refHTML ? S().refHTML(p) : 'Réf. <b>' + esc(p.ref) + '</b>') + '</span>' : (p.refFrey ? '<span>Réf. FREY <b>' + esc(p.refFrey) + '</b></span>' : '') + (a.S.owner && !a.S.ro && S().refSheet ? '<button type="button" class="pl-gen" data-genref="' + esc(p.id) + '">+ Donner une réf.</button>' : '<span class="muted">Sans référence</span>'), pl ? '<span>📍 ' + esc(pl) + '</span>' : '',
        p.barcode && p.barcode !== p.ref ? '<span>Code-barres ' + esc(p.barcode) + '</span>' : '', p.cond && c[p.cond] ? '<span>' + esc(c[p.cond]) + '</span>' : '',
        p.partBrand ? '<span>Marque ' + esc(p.partBrand) + '</span>' : '', (p.models || []).length ? '<span>Pour : ' + esc(p.models.join(', ')) + '</span>' : '',
        p.warranty ? '<span>🛡 Garantie ' + esc(p.warranty) + '</span>' : ''].filter(Boolean).join('');
    };
    var vue = 'l'; try { vue = localStorage.getItem('su_caisse_vue') || 'l'; } catch (e) {}
    var tileOf = function (p) { if (SU_IS_AGRO(p.cat)) return agroTile(p); var lst = vue !== 'c'; var _r = (function (p) {
        var qty = S().qtyAt(p, site()), out = !p.own && qty !== null && qty <= 0; /* notre production : jamais « épuisé », on cueille selon la vente */
        if (lst) { var pl = S().placeTxt ? S().placeTxt(p) : ''; return '<div class="tile card pl' + (out ? ' out' : '') + '" role="button" tabindex="0" data-id="' + esc(p.id) + '" aria-label="Voir ' + esc(p.name) + '">' + S().thumb(p, 38) +
          '<div class="pl-m"><div class="pl-n">' + esc(p.name) + '</div><div class="pl-d">' + plInfo(p, pl) + '</div></div>' +
          '<div class="pl-p">' + (p.promo > 0 && p.promo < p.price ? '<s class="small muted">' + a.fmt(p.price) + ' F</s>' : '') + '<b>' + a.fmt(priceOf(p)) + ' F</b><span class="small' + (out ? ' pl-out' : ' muted') + '">' + (qty === null ? '' : out ? 'rupture' : 'stock ' + a.fmt(qty)) + '</span></div>' +
          (FX ? FX.shot(p) : '') + (out ? (ccOk && S().qtyAt(p, 'Tous les lieux') <= 0 ? '<button type="button" class="pl-cart" data-cc="' + esc(p.id) + '" aria-label="Commander ' + esc(p.name) + ' pour un client" data-noic><span>Commander</span></button>' : '<span class="pl-add-ph"></span>') : '<button type="button" class="pl-cart" data-add="' + esc(p.id) + '" aria-label="Ajouter ' + esc(p.name) + ' au panier">' + CARTI + '<span>Ajouter au panier</span></button>') + '</div>'; }
        return '<div class="tile card' + (out ? ' out' : '') + '" role="button" tabindex="0" data-id="' + esc(p.id) + '" aria-label="Voir ' + esc(p.name) + '">' + S().thumb(p, 40) + (out ? '' : '<button type="button" class="tile-add" data-add="' + esc(p.id) + '" aria-label="Ajouter ' + esc(p.name) + ' au panier" title="Ajouter au panier">+</button>') + '<span class="tn">' + esc(p.name) + '</span><span class="tp"><b>' + a.fmt(priceOf(p)) + ' F</b><span class="muted small">' + (qty === null ? '' : out ? 'rupture' : a.fmt(qty)) + '</span></span></div>';
      })(p); return _r; };
    var drawTiles = function () {
      var el = document.getElementById('cTiles'); if (!el) return;
      if (RV && !agroOn && st.shop === 'vehic') { var cv = RV.rows(cars, st.q.trim(), 1); el.classList.add('as-list'); el.innerHTML = cv.n ? '<div class="card list">' + cv.h + '</div>' : '<div class="empty">' + (cars.length ? 'Aucun véhicule pour « ' + esc(st.q.trim()) + ' ».' : 'Aucun véhicule à revendre pour le moment.') + '</div>'; return; }
      var lst = vue !== 'c' || agroOn; el.classList.toggle('as-list', lst); /* vente agro : toujours en liste */
      [].forEach.call(document.querySelectorAll('#cVue [data-v]'), function (b) { b.classList.toggle('on', b.dataset.v === (lst ? 'l' : 'c')); });
      var q = st.q.trim().toLowerCase();
      var l = products.filter(function (p) {
        var sh = S().catOf(p.cat).shop;
        if (!canSell(p)) return false;
        if (agroOn && !SU_IS_AGRO(p.cat)) return false; /* vente agro : seulement fruits, légumes, poissons */
        if (st.shop === 'auto' ? sh !== 'auto' : st.shop === 'pep' ? !p.pep : (st.shop !== 'tout' && st.shop !== 'vehic' && (p.pep || p.cat !== st.shop))) return false; /* les plants ont leur onglet (v975) */
        return true;
      });
      /* Le plus conforme à ce qui est écrit d'abord, ruptures comprises (SU_CHERCHE de data.js, v1004) ; sans recherche, l'ordre de « Trier ». */
      if (q) l = window.SU_CHERCHE(l, q, { f: cpf ? cpf.k() : 'tout' }); else if (a.sortList) l = a.sortList('pieces', l, function (p) { return p.name; }, function (p) { return p.createdAt || p.updatedAt; }, function (p) { return p.id; });
      /* Fiches à compléter : outil partagé SU_STOCK.fixKit (mêmes touches partout où les produits s'affichent). */
      var fx = agroOn ? null : FX; /* vente agro : pas de « Sans réf. », « Sans prix »… (12/12/2026) */
      if (fx) l = fx.apply(l);
      var pt = window.SU_CHERCHE.part(el, [q, st.shop, agroOn, fx ? fx.on : ''].join('|'), l, fx && fx.on === 'dbl' ? 600 : 120, function () { drawTiles(); });
      var vq = RV && !agroOn && q && st.shop === 'tout' && !(fx && fx.on) ? RV.rows(cars, st.q.trim(), 1) : { n: 0, h: '' };
      el.innerHTML = (vq.n ? '<div class="card list">' + vq.h + '</div>' : '') + (fx ? fx.banner() : '') + (!l.length && vq.n ? '' : l.length ? pt.l.map(function (p) { return (fx ? fx.head(p) : '') + tileOf(p); }).join('') + pt.h : '<div class="empty">' + (fx && fx.on ? 'Rien à compléter ici.' : products.length ? (q ? 'Aucun produit pour « ' + esc(st.q.trim()) + ' ».' : 'Aucun produit.') : 'Aucun produit dans le stock. Ajoutez-les d\'abord dans Produits.') + '</div>');
    };
    /* Le « + » ajoute tout de suite ; toucher le reste de la case ouvre la fiche de l'article. */
    if (FX) FX.wire(document.getElementById('cTiles'));
    document.getElementById('cVue').onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; vue = b.dataset.v; try { localStorage.setItem('su_caisse_vue', vue); } catch (x) {} drawTiles(); };
    document.getElementById('cTiles').onclick = function (e) { var rv = e.target.closest('[data-rvs]'); if (rv) { e.preventDefault(); if (RV && e.target.closest('.btn')) RV.sell(rv.dataset.rvs); else location.hash = rv.getAttribute('href'); return; } var cz = e.target.closest('[data-cc]'); if (cz) { var cp = products.filter(function (x) { return x.id === cz.dataset.cc; })[0]; if (cp) ccAsk(cp); return; } var g = e.target.closest('[data-genref]'); if (g) { var gp = products.filter(function (x) { return x.id === g.dataset.genref; })[0]; if (gp) S().refSheet(gp, function () { drawTiles(); }); return; } var p = e.target.closest('[data-add]'), b = e.target.closest('[data-id]'), ag = (p || b) && products.filter(function (x) { return x.id === (p || b).dataset[p ? 'add' : 'id'] && SU_IS_AGRO(x.cat); })[0];
      if (ag) { var ix = -1; cart.forEach(function (x, j) { if (x.pid === ag.id) ix = j; }); agroSell(ag, ix); return; } /* fruits, légumes, poissons : poids ou montant (12/12/2026) */
      if (p) { add(p.dataset.add); a.toast('Ajouté au panier'); return; } if (b) detailSheet(b.dataset.id); };
    document.getElementById('cTiles').onkeydown = function (e) { if (e.key !== 'Enter' && e.key !== ' ') return; var b = e.target.closest('.tile'); if (b && e.target === b) { e.preventDefault(); detailSheet(b.dataset.id); } };
    /* Petit filtre avant d'écrire : nom, référence ou code-barres. */
    cpf = window.SU_FIND ? window.SU_FIND.pageFilter('cq', 'caisse', [['tout', 'Tout'], ['nom', 'Nom', 'Nom du produit'], ['ref', 'Référence', 'Référence du produit'], ['code', 'Code-barres', 'Code-barres (ou scanner)']], function () { drawTiles(); }) : null;
    if (window.SU_STOCK && window.SU_STOCK.addBtn) window.SU_STOCK.addBtn(document.getElementById('cq'), null, function () {
      /* Pendant une vente Saloum Agro (ou pour Cheikh et Elhadji) : la fenêtre s'ouvre côté agro, sur l'onglet choisi ; le produit créé se montre tout de suite, prêt à vendre (v975). */
      return { agro: agroOn || agroSeller(), pep: st.shop === 'pep', cat: SU_IS_AGRO(st.shop) ? st.shop : '', after: function () { st.shop = 'tout'; [].forEach.call(document.querySelectorAll('#cSh .chip'), function (x) { x.classList.toggle('on', x.dataset.h === 'tout'); }); } };
    });
    document.getElementById('cq').oninput = function (e) {
      st.q = e.target.value; drawTiles();
      var exact = products.filter(function (p) { return p.barcode && p.barcode === st.q.trim(); })[0];
      if (exact) { add(exact.id); e.target.value = ''; st.q = ''; drawTiles(); }
    };
    var afx = document.getElementById('afX'); if (afx) afx.onclick = function () { window.SU_ASKFOR = null; paySheet.afSet = 0; location.hash = '#/echanges'; };
    document.getElementById('cSh').onclick = function (e) { var b = e.target.closest('[data-h]'); if (!b) return; st.shop = b.dataset.h; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); drawTiles(); };
    var mob = document.getElementById('cMo'); if (mob) mob.onclick = function () { moSheet(-1); };
    var sc = document.getElementById('cScan');
    if (sc) sc.onclick = function () { scanOnce(function (code) { var pid = window.SU_CODE_TO_ID ? SU_CODE_TO_ID(code) : ''; var p = products.filter(function (x) { return x.barcode === code || (pid && x.id === pid); })[0]; if (p) add(p.id); else a.toast('Code ' + code + ' inconnu'); }); };
    posLive = function () { S().watchProducts(function (l) { products = l || []; drawSites(); drawTiles(); drawCart(); }); if (RV) RV.watch(function (l) { cars = l; if (st.shop === 'vehic' || st.q.trim()) drawTiles(); }); }; posLive();
    document.getElementById('cTiles').parentNode.addEventListener('su-sort', function () { drawTiles(); });
    steps(); setTimeout(drawSites, 2500);
    drawCart();
  };
  var ccNeed = null; /* « Commander pour un client » (js/pourclient.js, v1030) : seulement pour un compte qui peut noter une commande */
  /* La fenêtre de vente : une seule à la fois. Si on la ferme (Fermer, Échap, touche Retour), on reste sur les ventes du jour. */
  var posSh = null;
  function posOpen(el, close) {
    el.classList.add('pos-sheet'); el.parentNode.classList.add('pos-bg'); el.classList.toggle('pos-agro', !!agroOn);
    var bg = el.parentNode, mo = new MutationObserver(function () { if (document.body.contains(bg)) return; mo.disconnect(); if (posSh && posSh.bg === bg) posSh = null; zero(); mainPK = null; if (/^#\/caisse\/?$/.test(location.hash)) location.replace('#/caisse/jour'); });
    mo.observe(document.body, { childList: true }); posSh = { bg: bg, close: close, mo: mo };
    /* Retour depuis Encaisser sans valider : ce qui y a été changé (client, véhicule, chauffeur) revient à l'étape 1. */
    if (A().onTop) A().onTop(el, function () {
      var p = payPK, c = null, m = null; if (!p || !mainPK) return; payPK = null; try { c = p.carry(); m = mainPK.carry(); } catch (e) {}
      if (!c) return; if (!c.driver && m) { c.veh = m.veh; c.plate = m.plate; c.driver = m.driver; } if (JSON.stringify(c) !== JSON.stringify(m)) mainPK.fill(c);
    });
  }
  function closePos() { if (!posSh) return; var p = posSh; posSh = null; p.mo.disconnect(); try { p.close(); } catch (e) {} zero(); mainPK = null; }
  function scanOnce(cb) { if (window.SU_SCAN) window.SU_SCAN(cb); }
  /* Remise habituelle d'un garagiste (fiche du client, demande du propriétaire, 09/12/2026) : posée toute seule sur chaque pièce ajoutée,
     jamais sous le prix minimum (prix en gros, sinon plus que le prix d'achat). Seulement pour ceux qui voient les prix minimum ; sinon un rappel. */
  function remApply(it, p) {
    var C = window.SU_CLIENTS; if (!C || !C.remiseOf) return;
    /* La liste des clients peut arriver juste après l'ouverture : on l'attend, puis on lit la fiche choisie (sa clé, même « …-p »), jamais un numéro tapé à moitié. */
    (C.ready ? C.ready() : Promise.resolve()).then(function () {
      if (cart.indexOf(it) < 0) return; var St = S(), g = {}; try { g = mainPK ? mainPK.get() || {} : {}; } catch (e) {}
      var ck = g.client ? (g.client.key || g.client.phone || '') : '', r = ck ? C.remiseOf(ck) : 0;
      if (!(r > 0) && it.rem && p) { it.rem = 0; it.price = priceOf(p); drawCart(); return; } /* autre client : le prix normal revient */ if (!(r > 0) || !p || p.own || p.unit === 'service' || it.rem) return;
      if (!St.canCost || !St.canCost()) { A().toast('Client garagiste : remise habituelle ' + r + ' %, à voir avec Mandiaye'); return; }
      var base = it.price, want = Math.round(base * (1 - r / 100)); it.rem = r;
      St.minOf(it.pid).then(function (m) { var np = m.min > 0 && want < m.min ? m.min : want; if (np >= base) return; it.price = np; drawCart(); A().toast('Remise garagiste ' + r + ' % : ' + A().fmt(np) + ' F au lieu de ' + A().fmt(base) + ' F' + (np > want ? ' (prix minimum)' : '')); }).catch(function () { it.rem = 0; });
    });
  }
  function add(id, n) {
    if (A().used) A().used('pieces', id);
    n = n > 0 ? n : 1;
    var p = products.filter(function (x) { return x.id === id; })[0]; if (!p) return false;
    var it = cart.filter(function (x) { return x.pid === id; })[0];
    var max = p.own ? null : S().qtyAt(p, site()); /* notre production : la vente décide de la récolte */
    if (max !== null && (it ? it.qty : 0) + n > max) { A().toast('Stock insuffisant : ' + A().fmt(max) + ' disponible'); return false; }
    if (it) it.qty = Math.round((it.qty + n) * 1000) / 1000;
    else { it = { pid: id, name: p.name, ref: p.ref || '', unit: p.unit || 'piece', qty: n, price: priceOf(p), cat: p.cat || '', warranty: p.warranty || '' }; cart.push(it); remApply(it, p); }
    drawCart(); return true;
  }
  /* Fiche d'un article à la caisse : détails, quantité, « Ajouter au panier » et « Fermer ». Jamais le prix d'achat. */
  /* Toucher une pièce de la liste : tous ses détails et ce qu'il faut corriger (demande du propriétaire, 08/12/2026).
     Plus de quantité ni de gros prix ici : le « + » de la ligne ajoute au panier, la quantité se change dans le panier. */
  function detailSheet(id) {
    var a = A(), esc = a.esc, p = products.filter(function (x) { return x.id === id; })[0]; if (!p) return;
    var qty = S().qtyAt(p, site()), out = !p.own && qty !== null && qty <= 0, U = (window.SU_UNITS || {})[p.unit] || p.unit || 'pièce', inCart = (cart.filter(function (x) { return x.pid === id; })[0] || {}).qty || 0;
    var places = Object.keys(p.stock || {}).filter(function (k) { return typeof p.stock[k] === 'number'; }), C = window.SU_COND || {}, po = S().placeOf ? S().placeOf(p) : { t: '' };
    var row = function (k, v, cls) { return v ? '<div class="cd2-t' + (cls ? ' ' + cls : '') + '"><span>' + k + '</span><b>' + v + '</b></div>' : ''; };
    var fixer = a.S.owner && !a.S.ro, nm = String(p.name || '').trim(), fx = [], seek = fixer && S().placeVague && S().placeVague(p) && !SU_IS_AGRO(p.cat) && S().needFill && S().needFill(p);
    if (fixer) {
      if (!p.ref) fx.push(['ref', 'Pas de référence', 'Donner une réf.']);
      if (!(p.price > 0) && p.unit !== 'service') fx.push(['ed', 'Pas de prix de vente', 'Mettre le prix']);
      if (nm.length < 3 || /^[\d\s.\-]+$/.test(nm)) fx.push(['ed', 'Pas de vrai nom', 'Corriger le nom']);

      var dg = S().dupGroups ? S().dupGroups(products).filter(function (g) { return g.items.some(function (x) { return x.id === id; }); })[0] : null;
      if (dg) fx.push(['mg', 'En double (' + dg.why + ') avec : ' + dg.items.filter(function (x) { return x.id !== id; }).map(function (x) { return x.name; }).join(', '), 'Fusionner…']);
    }
    var badges = [p.ref ? '<span class="cd2-b">Réf. ' + (p.refFrey ? 'BMW ' : '') + esc(S().refShow ? S().refShow(p.ref) : p.ref) + '</span>' : '<span class="cd2-b no">Sans référence</span>', p.refFrey ? '<span class="cd2-b">FREY ' + esc(p.refFrey) + '</span>' : '', p.cond && C[p.cond] ? '<span class="cd2-b alt">' + esc(C[p.cond]) + '</span>' : '', p.warranty ? '<span class="cd2-b alt">🛡 ' + esc(p.warranty) + '</span>' : ''].join('');
    a.sheet('<div class="cd2-head"><div class="cd2-ph">' + S().thumb(p, 104) + '</div><div class="grow" style="min-width:0"><h2 class="cd2-n">' + esc(p.name || '(sans nom)') + '</h2><div class="cd2-bs">' + badges + '</div></div></div>' +
      (seek ? '<div class="cd2-place" id="cdSeek"><span class="cd2-pin">📍</span><div><small>Dans la voiture</small><b>' + (po.t ? esc(po.t) : '…') + '</b><em>L\'assistant cherche la place exacte chez BMW…</em></div></div>' : '') +
      (po.t && !seek ? '<div class="cd2-place"><span class="cd2-pin">📍</span><div><small>Dans la voiture</small><b>' + esc(po.t) + '</b>' + (po.src && po.src !== 'fiche' ? '<em>' + (po.src === 'assistant' ? (+p.placeV >= 3 ? 'endroit exact vérifié chez BMW' + (p.placeWhy ? ' · ' + esc(p.placeWhy) : '') : +p.placeV >= 2 ? 'vérifiée chez BMW' + (p.placeWhy ? ' · ' + esc(p.placeWhy) : '') : 'trouvée par l\'assistant') : 'd\'après ' + esc(po.src === 'nom' ? 'le nom' : 'la référence, ' + po.src)) + '</em>' : '') + '</div></div>' : '') +
      '<div class="cd2-grid">' +
        row(p.refFrey ? 'Référence BMW' : 'Référence', p.ref ? esc(S().refShow ? S().refShow(p.ref) : p.ref) : '<span class="muted">aucune</span>', 'big') + (p.refFrey ? row('Référence FREY', esc(p.refFrey), 'big') : '') + row('Code-barres', p.barcode && p.barcode !== p.ref ? esc(p.barcode) : '') +
        row('État', p.cond && C[p.cond] ? esc(C[p.cond]) : '') + row('Marque', esc(p.partBrand || '')) + row('Pour', esc((p.models || []).join(', '))) + row('Garantie', esc(p.warranty || '')) +
        row('Prix de vente', p.price > 0 ? a.fmt(priceOf(p)) + ' F <small>/ ' + esc(U) + '</small>' + (p.promo > 0 && p.promo < p.price ? ' <s class="muted small">' + a.fmt(p.price) + ' F</s>' : '') : '<span class="muted">pas de prix</span>', p.price > 0 ? '' : 'bad') +
        (qty === null ? row('Stock', 'Service (pas de stock)') : row('Disponible ici', out ? 'Rupture' : a.fmt(qty) + ' ' + esc(U), out ? 'bad' : 'ok') +
          (places.length > 1 || (places.length === 1 && places[0] !== site()) ? row('Stock par lieu', places.map(function (k) { return esc(k) + ' : ' + a.fmt(p.stock[k]); }).join('<br>'), 'wide') : '')) +
        (inCart ? row('Déjà dans le panier', a.fmt(inCart)) : '') + '<span id="cdAka" style="display:contents">' + (function () { var k = S().akaOf ? S().akaOf(p) : (p.aka || []); return k.length ? row('Aussi appelée', esc(k.join(', ')), 'wide') : ''; })() + '</span></div>' +
      (p.desc ? '<div class="small" style="margin:0 0 10px">' + esc(p.desc) + '</div>' : '') +
      (fx.length ? '<div class="cd2-fix"><b>⚠ À corriger</b>' + fx.map(function (f, i) { return '<div class="cd2-fx"><span class="grow">' + esc(f[1]) + '</span><button type="button" class="btn sm" data-fx="' + i + '">' + f[2] + '</button></div>'; }).join('') + '</div>' : '') +
      '<div class="cd-bt cd2-bt">' + (fixer ? '<button class="btn ghost full" id="cdEd">Modifier la fiche</button>' + (p.ref ? '<button class="btn ghost full" id="cdLab">Imprimer l\'étiquette</button>' : '') : '') +
        (out ? (ccNeed && !SU_IS_AGRO(p.cat) ? '<button class="btn full" id="cdCc">Commander pour un client</button>' : '') : '<button class="btn full" id="cdAdd">+ Ajouter au panier</button>') + '<button class="btn ghost full" id="cdClose">Fermer</button></div>',
      function (el, close) {
        var $ = function (q) { return el.querySelector(q); };
        $('#cdClose').onclick = function () { close(); };
        /* La pièce ouverte par le gérant : l'assistant cherche seulement sa place exacte, et corrige l'orthographe du nom s'il est mal écrit (17/12/2026). */
        /* Le nom BMW en français trouvé par l'assistant (v1018) : la ligne « Aussi appelée » se refait sur place. */
        var akaPut = function () { var bx = $('#cdAka'); if (!bx) return; var k = S().akaOf ? S().akaOf(p) : (p.aka || []); bx.innerHTML = k.length ? row('Aussi appelée', esc(k.join(', ')), 'wide') : ''; };
        if (fixer && S().needFr && S().needFr(p) && S().needFill && S().needFill(p) && !(S().wasFilled && S().wasFilled(p.id))) a.toast('L\'assistant cherche le nom BMW de cette pièce…');
        var fillP = fixer && S().fillOne && S().needFill && S().needFill(p) ? S().fillOne(p) : null;
        if (fillP) fillP.then(function (j) { if (j && j.ok && j.origine) { a.toast('Nom d\'origine trouvé : ' + j.origine + '. Votre nom reste dans « Aussi appelée ».'); var h2 = $('.cd2-n'); if (h2) h2.textContent = p.name; akaPut(); } else if (j && j.ok && j.nom) a.toast('Orthographe du nom corrigée : ' + j.nom); else if (j && j.ok && j.fr) { a.toast((j.f && j.f.place ? 'Emplacement trouvé. ' : '') + (j.frLu ? 'Nom BMW trouvé : ' : 'Nom en français (traduit) : ') + j.fr); akaPut(); } else if (j && j.ok && j.f && j.f.place) a.toast('Emplacement trouvé par l\'assistant'); });
        if (seek) (fillP || Promise.resolve()).then(function () { var bx = $('#cdSeek'); if (!bx) return; var o = S().placeOf(p); bx.querySelector('b').textContent = o.t || 'Pas trouvée : touchez « Modifier la fiche » pour l\'écrire'; bx.querySelector('em').textContent = o.src === 'assistant' ? (+p.placeV >= 3 ? 'Endroit exact vérifié chez BMW, enregistré sur la fiche' + (p.placeWhy ? ' · ' + p.placeWhy : '') : +p.placeV >= 2 ? 'Vérifiée chez BMW, enregistrée sur la fiche' + (p.placeWhy ? ' · ' + p.placeWhy : '') : 'Trouvée par l\'assistant, enregistrée sur la fiche') : 'Recherche sans réponse'; });
        if ($('#cdCc')) $('#cdCc').onclick = function () { ccNeed(p); };
        if ($('#cdAdd')) $('#cdAdd').onclick = function () { if (add(id, 1)) { close(); a.toast('Ajouté au panier'); } };
        /* Règle du Retour (v955) : « Modifier la fiche » s'ouvre par-dessus ; le Retour ramène à cette fiche, qui se refait si le produit a changé. */
        var j0 = '', w0 = 0;
        if ($('#cdEd')) $('#cdEd').onclick = function () { j0 = JSON.stringify(p); S().editSheet(p);
          if (!w0++ && a.onTop) a.onTop(el, function () { var p2 = products.filter(function (x) { return x.id === id; })[0]; if (p2 && j0 && JSON.stringify(p2) !== j0) { close(); detailSheet(id); } }); };
        if ($('#cdLab')) $('#cdLab').onclick = function () { S().labelPrint(p, 1); };
        [].forEach.call(el.querySelectorAll('[data-fx]'), function (b) { b.onclick = function () {
          var f = fx[+b.dataset.fx]; close();
          if (f[0] === 'ref') S().refSheet(p); else if (f[0] === 'mg') S().mergeSheet(dg); else S().editSheet(p); /* la liste se redessine toute seule quand la fiche change */
        }; });
      });
  }
  function drawCart() {
    var a = A(), esc = a.esc, el = document.getElementById('cCart'), bar = document.getElementById('cBar'); if (!el) return;
    if (!cart.length) fromQuote = null; /* panier vidé : la vente suivante n'est plus celle du devis (22/12/2026, v958) */
    if (mainPK) setTimeout(slotSave, 0);
    var t = total();
    el.innerHTML = '<div class="card-h">Panier <span class="muted small">' + a.fmt(count()) + ' article' + (count() > 1 ? 's' : '') + '</span></div>' +
      '<div class="list">' + (cart.length ? cart.map(function (it, i) {
        if (SU_IS_AGRO(it.cat)) { var uu = (window.SU_UNITS || {})[it.unit] || it.unit; return '<div class="item cart-it cart-ag"><div class="grow"><div class="ellipsis"><b>' + esc(it.name) + '</b></div><div class="small muted">' + a.fmt(it.price) + ' F / ' + esc(uu) + '</div></div>' +
          '<button type="button" class="btn sm ghost ag-q" data-ag="' + i + '" aria-label="Changer le poids ou le montant">' + (it.kgs ? a.qty(it.kgs) + ' kg' : a.qty(it.qty) + ' ' + esc(uu) + ((it.unit === 'plant' || it.unit === 'ligne') && it.qty > 1 ? 's' : '')) + ' ✎</button><b class="lt">' + a.fmt(Math.round(it.qty * it.price)) + '</b><button type="button" class="x-btn btn-retirer" data-x="' + i + '" aria-label="Retirer ' + esc(it.name) + ' du panier" title="Retirer du panier">Retirer</button></div>'; }
        /* Main d'œuvre ou diagnostic (v1000) : une touche « 1 × 15 000 F ✎ » change le travail, la quantité et le prix. */
        if (isMo(it)) return '<div class="item cart-it cart-ag"><div class="grow"><div class="ellipsis"><b>' + esc(it.name) + '</b></div><div class="small muted">' + (it.kind === 'diag' ? 'Diagnostic' : 'Main d\'œuvre') + '</div>' + a.warBtn(it.warranty, 'data-w="' + i + '"') + '</div>' +
          '<button type="button" class="btn sm ghost ag-q" data-mo="' + i + '" aria-label="Changer le travail, la quantité ou le prix">' + a.qty(it.qty) + ' × ' + a.fmt(it.price) + ' F ✎</button><b class="lt">' + a.fmt(Math.round(it.qty * it.price)) + '</b><button type="button" class="x-btn btn-retirer" data-x="' + i + '" aria-label="Retirer ' + esc(it.name) + ' du panier" title="Retirer du panier">Retirer</button></div>';
        return '<div class="item cart-it"><div class="grow"><div class="ellipsis"><b>' + esc(it.name) + '</b></div><div class="small muted">' + a.fmt(it.price) + ' F' + (it.unit !== 'piece' ? ' / ' + esc((window.SU_UNITS || {})[it.unit] || it.unit) : '') + '</div>' + a.warBtn(it.warranty, 'data-w="' + i + '"') + '</div>' +
          '<div class="qty"><button class="icon-btn" data-m="' + i + '" aria-label="Moins">−</button><button class="qv" data-e="' + i + '" aria-label="Changer la quantité">' + a.qty(it.qty) + '</button><button class="icon-btn" data-p="' + i + '" aria-label="Plus"' + (function () { var p = products.filter(function (x) { return x.id === it.pid; })[0], mx = p && !p.own ? S().qtyAt(p, site()) : null; return mx !== null && it.qty + 1 > mx ? ' disabled title="Tout le stock est dans le panier"' : ''; })() + '>+</button></div>' +
          '<b class="lt">' + a.fmt(Math.round(it.qty * it.price)) + '</b><button type="button" class="x-btn btn-retirer" data-x="' + i + '" aria-label="Retirer ' + esc(it.name) + ' du panier" title="Retirer du panier">Retirer</button></div>';
      }).join('') : '<div class="empty">Touchez un produit pour l\'ajouter.</div>') + '</div>' +
      (coChosen && !agroOn && !agroSeller() ? '<div class="cart-mo"><button type="button" class="btn sm ghost" id="cMo2">Ajouter main d\'œuvre ou diagnostic</button></div>' : '') +
      (cart.length && (discNow() || canDisc()) ? '<div class="item" style="display:flex;align-items:center;gap:10px"><span class="grow" style="flex:1">' + (discNow() ? 'Remise <span class="small muted">(articles ' + a.fmt(t) + ' F)</span>' : '<span class="muted">Pas de remise</span>') + '</span>' + (discNow() ? '<b style="color:var(--rouge)">− ' + a.fmt(discNow()) + ' F</b>' : '') + (canDisc() ? '<button type="button" class="btn sm ghost" id="cDisc">' + (discNow() ? 'Changer' : 'Faire une remise') + '</button>' : '') + '</div>' : '') +
      (cart.length ? '<div class="item" style="display:flex;align-items:center;gap:10px"><b class="grow" style="flex:1">Total</b><b style="font-size:20px">' + a.fmt(net()) + ' F</b></div><div style="padding:0 14px 14px;display:flex;flex-direction:column;gap:8px"><button class="btn full" id="cPay">Encaisser</button><div class="row" style="gap:8px;justify-content:center"><button class="btn ghost sm" id="cSee" title="Voir la vente en PDF (A4), sans rien enregistrer">Voir en PDF</button><button class="btn ghost sm" id="cClear">Vider le panier</button></div></div>' : '');
    if (bar) bar.innerHTML = cart.length ? '<div class="grow"><div class="small muted">' + a.fmt(count()) + ' article' + (count() > 1 ? 's' : '') + '</div><b style="font-size:20px">' + a.fmt(net()) + ' F</b></div><button class="btn ghost" id="cShow">Panier</button><button class="btn" id="cPay2">Encaisser</button>' : '';
    if (bar) bar.hidden = !cart.length;
    var on = function (sel, f) { el.querySelectorAll(sel).forEach(function (b) { b.onclick = f; }); };
    on('[data-m]', function () { var it = cart[+this.dataset.m]; it.qty -= 1; if (it.qty <= 0) cart.splice(+this.dataset.m, 1); drawCart(); });
    on('[data-p]', function () { var it = cart[+this.dataset.p]; var p = products.filter(function (x) { return x.id === it.pid; })[0], max = p && !p.own ? S().qtyAt(p, site()) : null; if (max !== null && it.qty + 1 > max) return a.toast('Stock insuffisant'); it.qty += 1; drawCart(); });
    on('[data-e]', function () { qtySheet(+this.dataset.e); });
    on('[data-ag]', function () { var i = +this.dataset.ag, it = cart[i], p = products.filter(function (x) { return x.id === it.pid; })[0]; if (p) agroSell(p, i); else qtySheet(i); });
    on('[data-mo]', function () { moSheet(+this.dataset.mo); }); on('#cMo2', function () { moSheet(-1); });
    on('[data-w]', function () { var it = cart[+this.dataset.w]; a.warSheet(it.warranty || '', function (v) { it.warranty = v; drawCart(); }); });
    on('[data-x]', function () { cart.splice(+this.dataset.x, 1); drawCart(); });
    var pay = function () { harvGate(paySheet); };
    if (el.querySelector('#cPay')) el.querySelector('#cPay').onclick = pay;
    if (el.querySelector('#cClear')) el.querySelector('#cClear').onclick = function () { cart = []; disc = 0; drawCart(); };
    if (el.querySelector('#cDisc')) el.querySelector('#cDisc').onclick = discSheet;
    /* Voir la vente en PDF A4 (comme la facture), sans rien enregistrer. On ferme l'aperçu et la vente est restée telle qu'on l'a laissée. */
    if (el.querySelector('#cSee')) el.querySelector('#cSee').onclick = function () { previewPdf(); };
    if (bar && bar.querySelector('#cPay2')) bar.querySelector('#cPay2').onclick = pay;
    if (bar && bar.querySelector('#cShow')) bar.querySelector('#cShow').onclick = function () { document.getElementById('cCart').scrollIntoView({ behavior: 'smooth' }); };
  }
  function previewPdf() {
    var a = A(), D = window.SU_DOCS; if (!D || !window.SU_FIND || !cart.length) return;
    var act = SU_ACT_OF(cart.map(function (x) { return { cat: x.cat || '', qty: x.qty, price: x.price, kind: x.unit === 'service' ? 'mo' : '' }; }));
    var K = coInfo(act === 'agro' ? 'SUNUS' : payCo, act), g = mainPK ? mainPK.get() : {}, c = g.client || {}, groups = {};
    cart.forEach(function (it) { var k = it.unit === 'service' ? (it.kind === 'diag' ? 'Diagnostic' : "Main d'œuvre") : (window.SU_IS_AGRO && window.SU_IS_AGRO(it.cat)) ? 'Produits' : 'Pièces'; (groups[k] = groups[k] || []).push([it.name, a.qty(it.qty) + ' × ' + a.fmt(it.price), Math.round(it.qty * it.price), a.warSub(it)]); });
    var V = g.vehicle ? { plate: g.vehicle.plate, brand: g.vehicle.brand || '', model: g.vehicle.model || '', vin: g.vehicle.vin || '', fuel: g.vehicle.fuel || '' } : undefined;
    window.SU_FIND.viewPdf(function () {
      return D.invoice({ title: 'APERÇU DE LA VENTE', badge: ['PAS ENCORE PAYÉE', [110, 112, 118]], company: (function (c) { return c && act === 'agro' && window.SU_AGRO_CO ? window.SU_AGRO_CO(c) : c; })(window.SU_COS ? window.SU_COS()[K.co] : null) || undefined, tva: K.rate ? { rate: K.rate, amount: K.tva, ht: K.ht } : null, no: null, date: new Date(),
        client: { name: c.name || '', phone: c.phone || '', address: c.address || '', email: c.email || '' }, vehicle: V,
        sections: ['Pièces', 'Produits', "Main d'œuvre", 'Diagnostic'].filter(function (k) { return groups[k]; }).map(function (k) { return { title: k, rows: groups[k] }; }), fee: 0, disc: discNow(), total: K.ttc, paid: 0, left: K.ttc });
    }, 'Apercu-vente.pdf', '', '');
  }
  /* Vente de fruits, légumes et poissons, simplifiée (demande du propriétaire, 12/12/2026 : « simplifier la vente de fruits et légumes à la caisse
     sans toucher côté automobile ») : une ligne simple « Vendre », puis une seule fenêtre : le poids (ou la quantité) OU le montant en francs,
     avec des touches rapides et le total tout de suite. Pas de garantie, pas de « + / − ». Les pièces auto gardent leur fonctionnement. */
  function agroTile(p) {
    var a = A(), esc = a.esc, qty = S().qtyAt(p, site()), out = !p.own && qty !== null && qty <= 0, U = (window.SU_UNITS || {})[p.unit] || p.unit || 'pièce';
    return '<div class="tile card pl ag-tile' + (out ? ' out' : '') + '" role="button" tabindex="0" data-id="' + esc(p.id) + '" aria-label="Vendre ' + esc(p.name) + '">' + S().thumb(p, 38) +
      '<div class="pl-m"><div class="pl-n">' + esc(p.name) + '</div><div class="pl-d"><span><b>' + a.fmt(priceOf(p)) + ' F</b> / ' + esc(S().unitOf(p)) + '</span>' + (!p.own && qty !== null ? '<span class="' + (out ? 'pl-out' : 'muted') + '">' + (out ? 'rupture' : 'stock ' + a.qty(qty)) + '</span>' : '') + '</div></div>' +
      (out ? '<span class="pl-add-ph"></span>' : '<button type="button" class="btn sm ag-go" data-add="' + esc(p.id) + '">Vendre</button>') + '</div>';
  }
  function agroSell(p, idx) {
    /* Vente par montant : la ligne fait toujours la somme exacte que le client donne (le propriétaire, 18/12/2026, photo de MANIOC à 15 000 F le sac :
       100 000 F donnait « 6,667 sac = 100 005 F » ; « il doit appliquer la somme exacte », v861). La quantité garde assez de chiffres pour tomber juste
       (comme faire_vente du relais), et la ligne garde le montant choisi (it.amt) : rouverte, elle repart du montant, jamais d'une quantité arrondie. */
    /* Vente au kilo d'un produit qui se vend par sac (v927 : « Kilos ») : sacs = kilos ÷ poids du sac de la fiche (sacKg), la ligne fait juste kilos × prix du kilo ;
       la ligne garde les kilos choisis (it.kgs, jamais écrit dans la vente), comme le montant. Même calcul que faire_vente du relais (kilos). */
    var a = A(), esc = a.esc, it = idx >= 0 ? cart[idx] : null, U = (window.SU_UNITS || {})[p.unit] || p.unit || 'pièce', kg = p.unit === 'kg', sk = S().sacKg ? S().sacKg(p) : 0, mode = it && it.amt ? 'f' : it && it.kgs && sk ? 'k' : 'q';
    var price = it ? it.price : priceOf(p), max = p.own ? null : S().qtyAt(p, site());
    var QK = kg ? [1, 2, 5, 10, 25, 50] : p.unit === 'plant' ? [1, 5, 10, 25, 50, 100] : [1, 2, 3, 5, 10, 20], QF = [500, 1000, 2000, 5000, 10000, 25000], QG = [5, 10, 25, 50, 100];
    var PH = { q: kg ? 'ex. 2,5' : 'ex. 3', f: 'ex. 2000', k: 'ex. 30' };
    /* Pépinière (v1022) : un plant se vend par plant ou par ligne (un rang de la pépinière), comme la papaya au kilo et le manioc au sac : le nombre, ou le montant. */
    var QN = p.unit === 'ligne' ? 'Lignes' : p.unit === 'plant' ? 'Plants' : 'Quantité', QW = p.unit === 'ligne' ? 'le nombre de lignes' : p.unit === 'plant' ? 'le nombre de plants' : 'la quantité', UQ = function (n) { return S().unitN ? S().unitN(p, n) : U; };
    a.sheet('<h2>' + esc(p.name) + '</h2><div class="muted">' + a.fmt(price) + ' F / ' + esc(S().unitOf(p)) + (sk ? ' · soit ' + a.fmt(Math.round(price / sk)) + ' F le kg' : '') + '</div>' +
      '<div class="seg" id="agM"><button type="button"' + (mode === 'q' ? ' class="on"' : '') + ' data-m="q">' + (kg ? 'Poids (kg)' : sk ? 'Sacs' : QN) + '</button>' + (sk ? '<button type="button"' + (mode === 'k' ? ' class="on"' : '') + ' data-m="k">Kilos</button>' : '') + '<button type="button"' + (mode === 'f' ? ' class="on"' : '') + ' data-m="f">Montant (F)</button></div>' +
      '<input class="input ag-big" id="agN" type="number" inputmode="decimal" step="any" min="0" data-nogarde value="' + (it ? (mode === 'f' ? it.amt : mode === 'k' ? it.kgs : it.qty) : '') + '" placeholder="' + PH[mode] + '" aria-label="Poids ou montant">' +
      '<div class="chips" id="agC"></div><div class="ag-tot" id="agT"></div>' +
      (a.S.owner ? '<label class="field"><span>Prix du ' + esc(U) + ' (F)</span><input class="input" id="agP" type="number" inputmode="numeric" data-nogarde value="' + price + '"></label>' : '') +
      '<button class="btn full" id="agOk">' + (it ? 'Valider' : 'Ajouter au panier') + '</button>' + (it ? '<button class="btn danger full" id="agDel">Retirer du panier</button>' : ''),
      function (el, close) {
        var $ = function (q) { return el.querySelector(q); };
        var pr = function () { var x = $('#agP'); return x ? Math.max(0, +x.value || 0) : price; };
        var num = function () { return parseFloat(String($('#agN').value).replace(',', '.')) || 0; };
        var amt = function () { return mode === 'f' ? Math.round(num()) : 0; };
        var qty = function () { var n = num(), P = pr(); if (mode === 'q') return Math.round(n * 1000) / 1000; if (!(P > 0) || !(n > 0)) return 0;
          if (mode === 'k') { var qk = Math.round(n / sk * 1000) / 1000, mk = Math.round(n * P / sk); if (Math.round(qk * P) !== mk) qk = +(n / sk).toFixed(6); return qk; }
          var m = Math.round(n), q = Math.round(m / P * 1000) / 1000; if (Math.round(q * P) !== m) q = +(m / P).toFixed(6); return q; };
        var show = function () { var q = qty(), P = pr(); $('#agT').innerHTML = q > 0 ? (mode === 'k' ? '<b>' + a.qty(num()) + ' kg</b> = ' + a.qty(q) + ' ' + esc(U) + ' × ' + a.fmt(P) + ' F = <b class="ag-sum">' + a.fmt(Math.round(q * P)) + ' F</b><span class="muted"> (' + a.fmt(Math.round(P / sk)) + ' F le kg)</span>' : '<b>' + a.qty(q) + ' ' + esc(UQ(q)) + '</b> × ' + a.fmt(P) + ' F = <b class="ag-sum">' + a.fmt(Math.round(q * P)) + ' F</b><span class="muted">' + S().kgTxt(p, q) + '</span>') : '<span class="muted">Écrivez ' + (mode === 'q' ? (kg ? 'le poids' : QW) : mode === 'k' ? 'le poids en kilos' : 'le montant que le client donne') + '</span>'; };
        var chips = function () { $('#agC').innerHTML = (mode === 'q' ? QK.map(function (n) { return '<button type="button" class="chip" data-v="' + n + '">' + n + (kg ? ' kg' : '') + '</button>'; }) : mode === 'k' ? QG.map(function (n) { return '<button type="button" class="chip" data-v="' + n + '">' + n + ' kg</button>'; }) : QF.map(function (n) { return '<button type="button" class="chip" data-v="' + n + '">' + a.fmt(n) + ' F</button>'; })).join(''); };
        $('#agM').onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b || b.dataset.m === mode) return; var q = qty(); mode = b.dataset.m; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); $('#agN').value = q > 0 ? (mode === 'q' ? q : mode === 'k' ? Math.round(q * sk * 100) / 100 : Math.round(q * pr())) : ''; $('#agN').placeholder = PH[mode]; chips(); show(); try { $('#agN').focus(); } catch (x) {} };
        $('#agC').onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; $('#agN').value = b.dataset.v; show(); };
        $('#agN').oninput = show; if ($('#agP')) $('#agP').oninput = show;
        chips(); show(); setTimeout(function () { try { $('#agN').focus(); } catch (x) {} }, 250);
        $('#agOk').onclick = function () {
          var q = qty(), P = pr(); if (!(q > 0)) return a.toast(mode === 'q' ? (kg ? 'Écrivez le poids' : 'Écrivez ' + QW) : mode === 'k' ? 'Écrivez le poids en kilos' : 'Écrivez le montant');
          if (max !== null && q > max) return a.toast('Stock insuffisant : ' + a.qty(max) + ' disponible');
          if (P < price && S().pxGate && S().pxGate(this, [{ pid: p.id, name: p.name, price: P, unit: p.unit }])) return;
          var m = amt(), kgs = mode === 'k' ? num() : 0;
          if (it) { it.qty = q; it.price = P; if (m) it.amt = m; else delete it.amt; if (kgs) it.kgs = kgs; else delete it.kgs; }
          else { if (a.used) a.used('pieces', p.id); var nl = { pid: p.id, name: p.name, ref: p.ref || '', unit: p.unit || 'piece', qty: q, price: P, cat: p.cat || '', warranty: '' }; if (m) nl.amt = m; if (kgs) nl.kgs = kgs; cart.push(nl); }
          close(); drawCart(); a.toast(p.name + ' : ' + a.qty(q) + ' ' + U + ' = ' + a.fmt(Math.round(q * P)) + ' F');
        };
        if ($('#agDel')) $('#agDel').onclick = function () { cart.splice(idx, 1); close(); drawCart(); };
      });
  }
  /* Main d'œuvre ou diagnostic à la caisse, comme dans un devis (Cheikh, 25/12/2026, v1000 : « dans la caisse, pouvoir ajouter la main d'œuvre comme dans le devis ») :
     le travail, la quantité et le prix ; même ligne que celle d'un devis (sans produit ni stock, `kind` mo / diag) : la facture la range à part et l'argent va tout seul
     dans le sous-compte « Main d'œuvre » ou « Diagnostic » de la société qui facture. Les prestations du catalogue de l'atelier se proposent pendant qu'on écrit. */
  var LABS = null;
  function isMo(x) { return !!x && !x.pid && x.unit === 'service'; }
  function moSheet(i) {
    var a = A(), esc = a.esc, it = i >= 0 ? cart[i] : null, kd = it ? it.kind || 'mo' : 'mo', hand = !!it;
    if (!it && agroOn) return a.toast('Une vente Saloum Agro n\'a pas de main d\'œuvre');
    a.sheet('<h2>' + (it ? 'Modifier la ligne' : 'Main d\'œuvre ou diagnostic') + '</h2><div class="stack" style="gap:10px"><label class="field"><span>Quel travail ? *</span><input class="input" id="moN" maxlength="120" autocomplete="off" placeholder="ex. remplacement plaquettes" value="' + esc(it ? it.name : '') + '"></label><div class="card list" id="moR" hidden></div>' +
      '<div class="field"><span>C\'est</span><div class="seg" id="moK"><button type="button" data-k="mo">Main d\'œuvre</button><button type="button" data-k="diag">Diagnostic</button></div></div>' +
      '<label class="field"><span>Quantité</span><input class="input" id="moQ" type="number" inputmode="decimal" step="any" min="0" value="' + (it ? it.qty : 1) + '"></label>' +
      '<label class="field"><span>Prix (F) *</span><input class="input" id="moP" type="number" inputmode="numeric" min="0" value="' + (it ? it.price : '') + '"></label>' +
      '<div class="note" id="moT"></div><button class="btn full" id="moOk">' + (it ? 'Enregistrer' : 'Ajouter au panier') + '</button>' + (it ? '<button class="btn danger full" id="moX">Retirer du panier</button>' : '') + '</div>',
      function (el, close) {
        var $ = function (x) { return el.querySelector('#' + x); }, q = function () { return Math.round((parseFloat(String($('moQ').value).replace(',', '.')) || 0) * 1000) / 1000; }, p = function () { return Math.max(0, Math.round(+$('moP').value || 0)); };
        var kSet = function (k) { kd = k; [].forEach.call($('moK').children, function (b) { b.classList.toggle('on', b.dataset.k === k); }); show(); };
        var show = function () { $('moT').innerHTML = 'Total : <b>' + a.fmt(Math.round(q() * p())) + ' F</b>, dans « ' + (kd === 'diag' ? 'Diagnostic' : 'Main d\'œuvre') + ' » sur la facture.'; };
        $('moK').onclick = function (e) { var b = e.target.closest('[data-k]'); if (b) { hand = true; kSet(b.dataset.k); } };
        var sug = function () {
          var t = $('moN').value.trim().toLowerCase(), box = $('moR'), nz = function (x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
          if (!LABS || t.length < 2) { box.hidden = true; return; }
          var l = LABS.filter(function (x) { return nz(x.name).indexOf(nz(t)) >= 0 && nz(x.name) !== nz(t); }).slice(0, 6); box.hidden = !l.length;
          box.innerHTML = l.map(function (x, k) { return '<button type="button" class="item" data-l="' + k + '" data-noic><span class="grow">' + esc(x.name) + '</span><b>' + (x.price > 0 ? a.fmt(x.price) + ' F' : '') + '</b></button>'; }).join('');
          [].forEach.call(box.querySelectorAll('[data-l]'), function (b) { b.onclick = function () { var x = l[+b.dataset.l]; $('moN').value = String(x.name).slice(0, 120); if (x.price > 0) { $('moP').value = x.price; } if (!hand) kSet(/diag|programm|codage/i.test(x.name + ' ' + (x.cat || '')) ? 'diag' : 'mo'); box.hidden = true; show(); }; });
        };
        $('moN').oninput = function () { if (!hand) kSet(/diag|programm|codage/i.test(this.value) ? 'diag' : 'mo'); sug(); };
        $('moQ').oninput = $('moP').oninput = show; kSet(kd);
        if (!LABS) a.fastGet(a.db.collection('labor')).then(function (s) { var l = []; s.forEach(function (d) { var x = d.data(); if (x.active !== false && x.name) l.push(x); }); LABS = l; if (document.body.contains(el)) sug(); }, function () {});
        $('moOk').onclick = function () {
          var n = $('moN').value.trim().slice(0, 120); if (n.length < 2) return a.toast('Écrivez quel travail'); if (!(q() > 0)) return a.toast('Écrivez la quantité'); if (!(p() > 0)) return a.toast('Écrivez le prix de : ' + n);
          if (it) { it.name = n; it.qty = q(); it.price = p(); it.kind = kd; } else cart.push({ pid: '', name: n, ref: '', unit: 'service', qty: q(), price: p(), cat: 'bmw', kind: kd, warranty: '' });
          close(); drawCart(); if (!it) a.toast('Ajouté au panier');
        };
        if ($('moX')) $('moX').onclick = function () { cart.splice(i, 1); close(); drawCart(); };
      });
  }
  function qtySheet(i) {
    var a = A(), it = cart[i];
    a.sheet('<h2>' + a.esc(it.name) + '</h2><label class="field"><span>Quantité' + (it.unit === 'kg' ? ' (kg, ex. 2,5)' : '') + '</span><input class="input" id="qN" type="number" inputmode="decimal" step="any" min="0" value="' + it.qty + '"></label>' +
      (a.S.owner ? '<label class="field"><span>Prix unitaire (F)</span><input class="input" id="qP" type="number" inputmode="numeric" value="' + it.price + '"></label>' : '') +
      '<button class="btn full" id="qOk">Valider</button><button class="btn danger full" id="qDel">Retirer du panier</button>',
      function (el, close) {
        el.querySelector('#qOk').onclick = function () {
          var n = parseFloat(String(el.querySelector('#qN').value).replace(',', '.')) || 0;
          var p = products.filter(function (x) { return x.id === it.pid; })[0], max = p && !p.own ? S().qtyAt(p, site()) : null;
          if (max !== null && n > max) return a.toast('Stock insuffisant : ' + a.fmt(max) + ' disponible');
          /* Prix minimum : le prix en gros, sinon plus que le prix d'achat ; seul Mandiaye descend plus bas (SU_STOCK.pxGate). */
          var np = el.querySelector('#qP') ? Math.max(0, +el.querySelector('#qP').value || 0) : it.price;
          if (n > 0 && np < it.price && S().pxGate && S().pxGate(this, [{ pid: it.pid, name: it.name, price: np, unit: it.unit, kind: it.kind }])) return;
          if (n <= 0) cart.splice(i, 1); else { it.qty = Math.round(n * 1000) / 1000; if (el.querySelector('#qP')) it.price = Math.max(0, +el.querySelector('#qP').value || 0); }
          close(); drawCart();
        };
        el.querySelector('#qDel').onclick = function () { cart.splice(i, 1); close(); drawCart(); };
      });
  }

  // ---------- Encaisser ----------
  /* Société qui facture, choisie au comptoir : Saloum Auto (sans TVA) ou Saloum Univers Services Groupe (TVA 18 % ajoutée au prix).
     Fruits, légumes, poisson (MAP) : Saloum Univers Services Groupe, sans TVA. */
  var payCo = 'SA', agroOn = false;
  function canSplit() { var a = A(); return !!(a.S.owner || a.can(['comptable'])); } /* les paiements d'une facture : gérant et comptable */
  /* Vente agro : la fenêtre se met aux couleurs de l'agro (pas de véhicule, pas d'onglet « Auto »). */
  function agroLook() { var sh = document.querySelector('.sheet.pos-sheet'); if (sh) sh.classList.toggle('pos-agro', !!agroOn); }
  /* Chaque vente commence à zéro : l'entreprise et la boutique ne sont jamais choisies d'avance (demande du propriétaire, 04/12/2026). */
  try { localStorage.removeItem('su_caisse_co'); localStorage.removeItem('su_caisse_site'); } catch (e) {}
  function keepCo() {}
  /* Remise à zéro complète de la vente (fermée ou terminée). */
  function zero() { slotMute = true; payPK = null; cart = []; disc = 0; st.q = ''; fromQuote = null; coChosen = false; agroOn = false; agroLook(); curSite = ''; payCo = 'SA'; try { if (mainPK) mainPK.reset(); } catch (e) {} slotMute = false; }
  function coInfo(co, act) {
    var C = (window.SU_COS ? window.SU_COS() : {})[co] || {}, rate = act === 'agro' ? 0 : (co === 'SUNUS' ? (C.tva != null ? +C.tva : 18) : 0), ht = net(), tva = Math.round(ht * rate / 100);
    return { co: co, rate: rate, ht: ht, tva: tva, ttc: ht + tva, name: co === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Auto' };
  }
  /* La récolte entre, la vente sort (le propriétaire, 19/12/2026 : « la récolte doit les faire entrer, et ce sont les ventes qui doivent les faire sortir », « oui c'est plus juste ») :
     un produit de notre production qui n'a pas assez en stock dans cette boutique : ce qui manque est noté comme récolte dans la même écriture que la vente (saveSale0).
     Sans rien demander (le propriétaire, même jour : « il doit savoir : si c'est papaye, c'est Ngayen Daour, et le poids égale à la somme » ; « il regarde seulement le logiciel et la culture
     pour savoir de quel champ il s'agit ») : la récolte = le poids vendu qui manque, au champ connu (champOf : la culture en cours du Suivi des cultures reliée au produit,
     sinon le champ de sa dernière récolte notée, sinon le lieu de la vente). Avant (v899), une fenêtre « Notez d'abord la récolte » posait la question. */
  var HCH = {}, HV_SKIP = /^(extra|cat[ée]gorie|cat\b|d.apr[eè]s|r[ée]colt[ée] au chargement|sorti du stockage|en stockage|au stockage|stock de d[ée]part|\d)/i;
  function champOf(p, where) {
    var a = A(), db = a.db, ms = function (t) { var d = a.toDate(t); return d ? d.getTime() : 0; };
    return db.collection('cultures').where('pid', '==', p.id).get().then(function (q) {
      var n = []; q.forEach(function (d) { var x = d.data(), c = String(x.champName || '').trim(); if (x.kind === 'culture' && x.status !== 'fin' && c && n.indexOf(c) < 0) n.push(c); });
      if (n.length === 1) return n[0];
      return db.collection('stockMoves').where('productId', '==', p.id).get().then(function (q2) {
        var l = []; q2.forEach(function (d) { var m = d.data(); if (+m.delta > 0 && String(m.reason || '').indexOf('Production (récolte, pêche)') === 0) l.push(m); });
        l.sort(function (x, y) { return ms(y.at) - ms(x.at); });
        for (var i = 0; i < l.length; i++) { var ch = String(l[i].reason).split(' · ').slice(1).map(function (s) { return s.trim(); }).filter(function (s) { return s && !HV_SKIP.test(s); })[0]; if (ch) return ch; }
        return where;
      });
    }).catch(function () { return where; });
  }
  function harvGate(next) {
    var a = A(), where = site(), need = {};
    if (!navigator.onLine) return next();
    cart.forEach(function (it) { if (it.pid) need[it.pid] = (need[it.pid] || 0) + (+it.qty || 0); });
    var short = Object.keys(need).map(function (id) {
      var p = products.filter(function (x) { return x.id === id; })[0]; if (!p || !p.own) return null;
      var have = Math.max(0, +S().qtyAt(p, where) || 0), miss = Math.round((need[id] - have) * 1000) / 1000;
      return miss > 0 ? { p: p, have: have, miss: miss } : null;
    }).filter(Boolean);
    if (!short.length) return next();
    var done = false, fin = function () {
      if (done) return; done = true; clearTimeout(tm);
      short.forEach(function (s) { if (!HCH[s.p.id]) HCH[s.p.id] = where; });
      next(); // rien n'est affiché (19/12/2026 : « si ce système est normal, le rappel n'a pas sa place ici »)
    }, tm = setTimeout(fin, 3500);
    short.forEach(function (s) { delete HCH[s.p.id]; });
    Promise.all(short.map(function (s) { return champOf(s.p, where).then(function (c) { HCH[s.p.id] = String(c || where).slice(0, 60); }); })).then(fin, fin);
  }

  /* Vendeuses de la maison (le propriétaire, 19/12/2026 : 10 % de leurs ventes de papaya, « seulement sur leurs ventes », elles gardent les 10 % sur l'argent) :
     « Vendu par » dans Encaisser quand le panier agro a de la papaya ; après la vente, le relais note la commission dans Dépenses (/wa/vendeuse). */
  function venBase(v) { var n = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }; return cart.reduce(function (t, x) { return t + (n(x.name).indexOf(v.only) >= 0 && x.unit !== 'plant' && !/plant/.test(n(x.name)) ? /* un plant de papayer n'est pas de la papaya (v975) */ Math.round((+x.qty || 0) * (+x.price || 0)) : 0); }, 0); }
  function paySheet() {
    var a = A(), esc = a.esc, cartAct0 = SU_ACT_OF(cart.map(function (x) { return { cat: x.cat || '', qty: x.qty, price: x.price, kind: x.unit === 'service' ? 'mo' : '' }; }));
    var VEN = cartAct0 === 'agro' ? (window.SU_VENDEUSES || []).filter(function (v) { return venBase(v) > 0; }) : [], venSel = '';
    var venH = VEN.length ? '<div class="field"><span>Vendu par</span><div class="seg" id="pVen"><button type="button" data-v="" class="on">Moi<br><small>pas de commission</small></button>' + VEN.map(function (v) { return '<button type="button" data-v="' + esc(v.id) + '">' + esc(v.name) + '<br><small>' + v.rate + ' % de la papaya</small></button>'; }).join('') + '</div><div class="small muted" id="pVenT">Si c\'est Awa ou Fatima qui a vendu, touchez « Awa et Fatima » : leur commission commune sera notée dans Dépenses.</div></div>' : '';
    var useCo = function () { return cartAct0 === 'agro' ? 'SUNUS' : payCo; };
    if (window.SU_ASKFOR && window.SU_ASKFOR.co && !paySheet.afSet) { payCo = window.SU_ASKFOR.co; paySheet.afSet = 1; }
    var K = coInfo(useCo(), cartAct0), t = K.ttc;
    a.sheet('<h2>Encaisser</h2><div class="card kpi" style="text-align:center"><div class="t">Total à payer</div><div class="v" style="font-size:32px">' + a.fmt(t) + ' F</div>' + (discNow() ? '<div class="small">Remise comprise : − ' + a.fmt(discNow()) + ' F</div>' : '') + '<button type="button" class="btn sm ghost say" id="pSay">' + a.I.sound + 'Écouter</button><div class="small muted ellipsis">' + esc(cart.map(function (x) { return x.name + ' ×' + a.qty(x.qty); }).join(' · ')) + '</div></div><div id="pRep"></div>' +
      (cartAct0 === 'agro' ? '<div class="note">Fruits, légumes, plants, poisson : facture Saloum Univers Services Groupe, sans TVA, l\'argent va toujours dans le compte Saloum Agro.</div>'
        : '<div class="field"><span>Société qui facture</span><div class="seg" id="pCo"><button type="button" data-co="SA" class="' + (payCo === 'SA' ? 'on' : '') + '">Saloum Auto<br><small>sans TVA</small></button><button type="button" data-co="SUNUS" class="' + (payCo === 'SUNUS' ? 'on' : '') + '">Saloum Univers Services Groupe<br><small>TVA 18 %</small></button></div></div><div class="card list" id="pTva"></div>') +
      '<div class="field"><span>Mode de paiement</span><div class="roles">' + Object.keys(PAY).map(function (k, i) { return '<label class="choice"><input type="radio" name="pm" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + (k === 'echange' ? 'Échange (véhicule, terrain, marchandise…)' : PAY[k]) + '</b></label>'; }).join('') +
        /* Plusieurs moyens, pour tous ceux qui vendent (demande du propriétaire, 13/12/2026 : « pour toutes les ventes, n'importe quelle place ou façon de vente ») :
           une partie en espèces, une partie par Wave… et, s'il reste, à crédit. L'échange reste au gérant et au comptable (canSplit). */
        '<label class="choice"><input type="radio" name="pm" value="plus"><b>Plusieurs moyens</b></label></div></div><div id="pMulti" hidden></div><div id="pRecu" hidden></div>' + /* reçu Wave, Orange Money, virement, chèque (v1000) */
      '<div id="pCash"><label class="field"><span>Montant reçu (F)</span><input class="input" id="pRec" type="number" inputmode="numeric" placeholder="' + t + '"></label>' +
      '<div class="bills" id="pBills">' + [1000, 2000, 5000, 10000].map(function (v) { return '<button type="button" class="chip" data-b="' + v + '">+ ' + a.fmt(v) + '</button>'; }).join('') + '<button type="button" class="chip" data-b="exact">Montant exact</button><button type="button" class="chip" data-b="0">Effacer</button></div>' +
      '<div class="note" id="pChg">Monnaie à rendre : 0 F</div></div>' +
      '<div class="field"><span>Client *</span><div id="pPick"></div></div><div id="pAv" hidden></div>' + venH +
      '<div data-acct></div>' +
      '<div id="pErr" class="small" style="color:var(--orange)" hidden></div>' +
      '<button class="btn full" id="pGo" style="height:52px">Valider la vente</button>' +
      '<div class="small muted" style="text-align:center">Le stock baisse et la vente est enregistrée au nom de ' + esc(a.myName()) + '.</div>',
      function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); };
        var mode = function () { return el.querySelector('input[name=pm]:checked').value; };
        /* Personne ne choisit le compte, sauf le gérant. Fruits, légumes, poissons : toujours le compte MAP. */
        var cartAct = cartAct0;
        /* Avoir du client (v934) : un retour confirmé « Avoir » sur une facture déjà payée lui laisse un avoir ; coché ici, il paie une partie ou toute cette vente
           (le reste par le moyen choisi). La vente est enregistrée, puis le relais y met le paiement « avoir » (/wa/avoir). */
        var AV = null, avKey = '', avT = 0;
        var avAmt = function () { var c = $('pAvOn'); if (!AV || !c || !c.checked) return 0; return Math.max(0, Math.min(Math.round(+$('pAvM').value || 0), AV.dispo, Math.round(t))); };
        var due = function () { return Math.max(0, t - avAmt()); };
        /* Le compte suit la société : plus de choix à part (on ne peut plus mélanger). */
        var tv = function () {
          K = coInfo(useCo(), cartAct); t = K.ttc;
          var box = $('pTva'); if (box) box.innerHTML = K.rate ? '<div class="item"><span class="grow">Prix hors TVA</span><span>' + a.fmt(K.ht) + ' F</span></div><div class="item"><span class="grow">TVA ' + K.rate + ' %</span><span>' + a.fmt(K.tva) + ' F</span></div><div class="item"><b class="grow">Total TVA comprise</b><b>' + a.fmt(K.ttc) + ' F</b></div>' : '<div class="item"><span class="grow muted">Sans TVA</span><b>' + a.fmt(K.ttc) + ' F</b></div>';
          var v = el.querySelector('.kpi .v'); if (v) v.textContent = a.fmt(t) + ' F'; if (MP) MP.setTotal(due());
          $('pRec').placeholder = due(); upd();
        };
        var cb = $('pCo'); if (cb) cb.onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; payCo = b.dataset.co; coChosen = true; keepCo(); [].forEach.call(document.querySelectorAll('#cCo [data-co]'), function (x) { x.classList.toggle('on', x.dataset.co === payCo); }); cb.querySelectorAll('[data-co]').forEach(function (x) { x.classList.toggle('on', x === b); }); tv(); };
        var MP = null;
        /* Le reçu du paiement (v1000) : une partie par moyen choisi, gardée comme preuve sur la vente ou sur le paiement (js/preuves.js). */
        var RB = window.SU_PREUVE ? window.SU_PREUVE.box($('pRecu'), { key: function () { return ckOf(PK.get().client); }, amt: function (k) { var m = mode(), mp = m === 'plus' || m === 'echange', l = mp && MP ? MP.get().filter(function (x) { return x.m === k; })[0] : null; return l ? l.a : mp ? 0 : due(); } }) : null;
        var recSet = function () { if (!RB) return; var m = mode(); RB.set((m === 'plus' || m === 'echange') && MP ? MP.get().map(function (l) { return l.m; }) : [m]); };
        ['input', 'change', 'click'].forEach(function (ev) { $('pMulti').addEventListener(ev, function () { setTimeout(recSet, 0); }); });
        var upd = function () {
          var m = mode(), pg = el.querySelector('input[name=pm]').closest('.roles'); if (pg) pg.toggleAttribute('data-rien', avAmt() > 0 && due() <= 0); /* tout est payé avec son avance ou son avoir : pas de moyen à choisir (js/verifie.js) */ $('pCash').hidden = m !== 'especes';
          /* « Échange » (gérant, comptable) : la même liste, avec ce que le client donne (véhicule, terrain…) et sa valeur. */
          var xg = m === 'echange' && canSplit(); if (xg && MP && MP.start !== 'echange') MP = null; if (m === 'plus' && MP && MP.start) MP = null;
          $('pMulti').hidden = m !== 'plus' && !xg; if ((m === 'plus' || xg) && !MP) { MP = a.multiPay($('pMulti'), due(), null, xg ? 'echange' : ''); MP.start = xg ? 'echange' : ''; }
          var r = +$('pRec').value || 0, D = due(); $('pChg').textContent = r >= D ? 'Monnaie à rendre : ' + a.fmt(r - D) + ' F' : (r ? 'Il manque ' + a.fmt(D - r) + ' F' : 'Monnaie à rendre : 0 F');
          recSet(); var avt = $('pAvT'); if (avt) avt.textContent = avAmt() ? 'Payé avec ' + AV.nm + ' : ' + a.fmt(avAmt()) + ' F · reste à payer : ' + a.fmt(D) + ' F' + (D ? ' (mode de paiement ci-dessus)' : '') : '';
        };
        el.querySelectorAll('input[name=pm]').forEach(function (r) { r.onchange = upd; }); $('pRec').oninput = upd; upd(); tv();
        /* Le client vient de l'étape 1 de la caisse (on peut encore le changer ici). */
        /* Tout ce qui est écrit à l'étape 1 (client, nouveau véhicule, chauffeur…) arrive ici, montré en une ligne : rien n'est redemandé (v1009). */
        var g1 = mainPK ? mainPK.carry() : null, init = g1 && (g1.name || g1.phone) ? g1 : fromQuote && fromQuote.client ? fromQuote.client : (window.SU_ASKFOR && window.SU_ASKFOR.client) || null;
        var PK = payPK = window.SU_PICK.mount($('pPick'), { vehicle: cartAct0 === 'agro' ? 'none' : 'optional', brief: true, init: init && (init.name || init.phone) ? init : null });
        var ckOf = function (c) { var k = c && (/^\d{11,15}(-[ep])?$/.test(c.key || '') ? c.key : (window.SU_CLIENTS ? SU_CLIENTS.keyOf(c.phone) : '')); k = String(k || ''); return k.length >= 11 ? k : ''; };
        var avDraw = function () {
          var box = $('pAv'); if (!box) return;
          if (!AV) { box.hidden = true; box.innerHTML = ''; tv(); return; }
          box.hidden = false;
          box.innerHTML = '<div class="card" style="padding:10px 14px;border:1.5px solid var(--vert)"><label class="choice"><input type="checkbox" id="pAvOn"><b>Utiliser ' + AV.nm + ' : ' + a.fmt(AV.dispo) + ' F disponible</b></label>' +
            '<div class="small muted">' + esc(AV.avs.map(function (x) { return 'Avance de ' + a.fmt(x.left) + ' F reçue le ' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit' }).format(new Date(x.t)) + (x.note ? ' (« ' + x.note + ' »)' : ''); }).concat(AV.src.map(function (x) { return 'Retour ' + ((x.rets || []).join(', ') || '') + ' sur la facture ' + x.no; })).join(' · ')) + '</div>' +
            '<label class="field" id="pAvF" hidden><span>Somme à prendre dessus (F)</span><input class="input" id="pAvM" type="number" inputmode="numeric"></label><div class="small" id="pAvT" style="color:var(--vert);font-weight:700"></div></div>';
          $('pAvOn').onchange = function () { $('pAvF').hidden = !this.checked; if (this.checked) $('pAvM').value = Math.min(AV.dispo, Math.round(t)); tv(); };
          $('pAvM').oninput = tv;
          /* Remise d'une commande de client (v1030) : son acompte est déjà coché. */
          var cdp = window.SU_CCLI && fromQuote && fromQuote.id ? window.SU_CCLI.dep(fromQuote.id) : 0; if (cdp > 0) { $('pAvOn').checked = true; $('pAvF').hidden = false; $('pAvM').value = Math.min(cdp, AV.dispo, Math.round(t)); }
          tv(); if (cdp > 0) upd();
        };
        var avLoad = function () {
          var k = ckOf(PK.get().client); if (k === avKey) return; avKey = k; AV = null; avDraw();
          if (!k || !navigator.onLine || !window.SU_CLIENTS || !SU_CLIENTS.waCall) return;
          SU_CLIENTS.waCall('/wa/avoir', { action: 'info', key: k }).then(function (j) { if (avKey !== k) return; var dv = Math.round(+(j && j.dispo) || 0), dc = Math.round(+(j && j.avc) || 0); /* avc : ses avances (v1007), prises avant l'avoir */ AV = dv + dc > 0 ? { key: k, dispo: dv + dc, avc: dc, nm: dc && dv ? 'son avance et son avoir' : dc ? 'son avance' : 'son avoir', src: dv ? j.src || [] : [], avs: j.avances || [] } : null; avDraw(); }, function () {});
        };
        var avChk = function () { clearTimeout(avT); avT = setTimeout(avLoad, 600); };
        ['click', 'input', 'change'].forEach(function (ev) { $('pPick').addEventListener(ev, avChk); }); avChk();
        /* Une seule facture à la sortie de l'atelier (le propriétaire, 29/12/2026, v1029) : le véhicule choisi est à l'atelier → ses pièces peuvent aller sur sa réparation,
           sans vente ni sortie de stock maintenant : tout sera sur la facture de sortie. Pas pour l'agro, un devis passé à la caisse ou une facture demandée (ils ferment leur propre pièce). */
        var repP = null, repT = 0, repLoad = function () {
          var AT = window.SU_ATELIER, g = PK.get(), v = g.vehicle || {}, p = String(v.plate || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), k = ckOf(g.client), id = p + '|' + k, box = $('pRep'); if (!box || id === repP) return; repP = id; box.innerHTML = '';
          if (!(p || k) || !AT || !AT.openRep || cartAct0 === 'agro' || (fromQuote && fromQuote.id) || window.SU_ASKFOR || !navigator.onLine) return;
          AT.openRep(p, k).then(function (r) {
            if (!r || repP !== id || !$('pRep')) return;
            box.innerHTML = '<div class="card pad" style="border:1.5px solid var(--vert);margin-top:10px"><b>' + esc(r.plate || '') + ' est à l\'atelier</b> <span class="small muted">' + esc([r.no, r.clientName].filter(Boolean).join(' · ')) + '</span><div class="small muted" style="margin:4px 0 8px">Mettre ces articles sur sa réparation ? Ils seront sur la facture de sortie, avec le reste. Rien à payer maintenant.</div><button type="button" class="btn full" id="pRepB">Mettre sur sa réparation</button><div class="small muted" style="margin-top:6px">Le client paie tout de suite ? Continuez en dessous, comme d\'habitude.</div></div>';
            $('pRepB').onclick = function () {
              var b = this; b.disabled = true; b.textContent = 'Enregistrement…';
              AT.addCart(r.id, cart.map(function (x) { return Object.assign({}, x, { kind: x.kind || (x.unit === 'service' ? 'mo' : '') }); }), discNow()).then(function (j) {
                payPK = null; close(); cart = []; disc = 0; drawCart();
                a.toast('Mis sur la réparation ' + j.no + ' : ' + a.fmt(j.total) + ' F en tout' + (j.over ? '. Le client avait accepté ' + a.fmt(j.ok) + ' F : faites accepter l\'avenant avant la sortie' : ''));
              }, function (e) { b.disabled = false; b.textContent = 'Mettre sur sa réparation'; a.toast(e && e.message === 'CLOS' ? 'Cette réparation vient d\'être facturée ou fermée : faites la vente ici' : 'Refusé (' + ((e && (e.code || e.message)) || 'erreur') + ')'); });
            };
          });
        };
        ['click', 'input', 'change'].forEach(function (ev) { $('pPick').addEventListener(ev, function () { clearTimeout(repT); repT = setTimeout(repLoad, 500); }); }); setTimeout(repLoad, 300); setTimeout(repLoad, 2000); /* le client de l'étape 1 arrive un instant après l'ouverture */
        var vb = $('pVen'); if (vb) vb.onclick = function (e) {
          var b = e.target.closest('[data-v]'); if (!b) return; venSel = b.dataset.v; vb.querySelectorAll('[data-v]').forEach(function (x) { x.classList.toggle('on', x === b); });
          var v = VEN.filter(function (x) { return x.id === venSel; })[0], bs = v ? venBase(v) : 0, c = Math.round(bs * (v ? v.rate : 0) / 100);
          $('pVenT').textContent = v ? 'Leur commission : ' + a.fmt(c) + ' F (' + v.rate + ' % de ' + a.fmt(bs) + ' F de papaya). Elles la gardent sur l\'argent : elles remettent ' + a.fmt(t - c) + ' F. Notée dans Dépenses.' : 'Pas de commission : c\'est vous qui avez vendu.';
        };
        $('pBills').onclick = function (e) { var b = e.target.closest('[data-b]'); if (!b) return; var v = b.dataset.b, cur = +$('pRec').value || 0; $('pRec').value = v === 'exact' ? due() : v === '0' ? '' : cur + +v; upd(); };
        $('pSay').onclick = function () { var r = +$('pRec').value || 0, m = mode(); a.say('Total à payer : ' + a.fmt(t) + ' F' + (m === 'especes' && r >= t && r ? '. Reçu ' + a.fmt(r) + ' F. Monnaie à rendre : ' + a.fmt(r - t) + ' F' : '')); };
        $('pGo').onclick = function () {
          /* Une pièce gardée pour un autre client : on prévient une fois (v1030). */
          if (window.SU_CCLI) { var gk = ckOf(PK.get().client); if (window.SU_CCLI.gate(this, window.SU_CCLI.clash(cart, { id: fromQuote && fromQuote.id, key: gk }, function (id) { var p = products.filter(function (x) { return x.id === id; })[0]; return p ? S().qtyAt(p, 'Tous les lieux') : null; }))) return; }
          var av = avAmt(), D = t - av, m = mode(), rec = +$('pRec').value || D, err = $('pErr');
          var fail = function (x) { err.textContent = x; err.hidden = false; };
          if (RB && RB.busy()) return fail('Le reçu est en train de partir : attendez un instant, puis touchez encore.');
          /* Plusieurs moyens : chaque moyen devient un paiement de la facture ; ce qui reste est à crédit. */
          var split = null;
          if (m === 'plus' || (m === 'echange' && canSplit())) {
            split = MP ? MP.get() : []; var sp = split.reduce(function (s0, l) { return s0 + l.a; }, 0), bad = a.mpBad(split);
            if (!split.length) return fail('Écrivez le montant de chaque moyen de paiement.'); if (bad) return fail(bad + '.');
            if (sp > D) return fail('Les montants dépassent ' + (av ? 'ce qui reste à payer' : 'le total') + ' de ' + a.fmt(sp - D) + ' F.');
            if (!navigator.onLine) return fail('Plusieurs moyens : il faut le réseau. Réessayez dans un instant.');
            if (!av && split.length === 1 && sp === t && !split[0].d) { m = split[0].m; split = null; } else m = 'credit';
          }
          if (m === 'especes' && rec < D) return fail(av ? 'Le montant reçu est inférieur à ce qui reste à payer après ' + AV.nm + '.' : 'Le montant reçu est inférieur au total.');
          var m0 = m;
          if (av) {
            if (!navigator.onLine) return fail('Pour utiliser ' + AV.nm + ', il faut le réseau. Réessayez dans un instant.');
            if (ckOf(PK.get().client) !== AV.key) return fail('C\'est l\'argent d\'un autre client : rechoisissez le client ou décochez « Utiliser ».');
            if (!split && m !== 'credit') { if (D > 0) split = [{ m: m, a: D }]; m = 'credit'; } /* la vente passe « à crédit », chaque partie payée devient un paiement, puis l'avoir paie le reste */
          }
          if (venSel && !navigator.onLine) return fail('Vendu par une vendeuse : il faut le réseau pour noter sa commission. Réessayez dans un instant.');
          var rest = Math.max(0, (split ? t - split.reduce(function (s0, l) { return s0 + l.a; }, 0) : (m === 'credit' ? t : 0)) - av), ck = PK.check({ client: true, phone: rest > 0 }); if (ck) return fail(ck === 'Écrivez le téléphone du client.' ? 'Vente à crédit : écrivez le téléphone du client (pour le rappel).' : ck);
          var g = PK.get(), cl = g.client;
          /* Jamais de doublon : la même vente (même total, mêmes articles) a-t-elle déjà été encaissée dans les 30 dernières minutes ? */
          var sig = cart.map(function (x) { return (x.pid || x.name) + ':' + x.qty; }).sort().join('|');
          if (a.dupGate(this, function () { var d0 = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); return a.db.collection('sales').where('day', '==', d0).get().then(function (q) { var l = []; q.forEach(function (d) { var x = d.data(), at = a.toDate(x.at); if (x.status === 'annulee' || Math.round(+x.total || 0) !== Math.round(t) || !at || Date.now() - at.getTime() > 30 * 6e4) return; if ((x.items || []).map(function (i) { return (i.pid || i.name) + ':' + i.qty; }).sort().join('|') === sig) l.push('Vente ' + (x.no || '') + ' · ' + a.fmt(x.total) + ' F à ' + at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }) + ((x.client || {}).name ? ' · ' + x.client.name : '')); }); return l; }); }, 'Cette vente')) return;
          var btn = this, RC = RB ? RB.get() : {}; /* RC : les reçus ; rec reste le montant reçu en espèces */ btn.disabled = true; btn.textContent = 'Enregistrement…';
          PK.save().then(function () { return saveSale({ co: K, pay: m, split: split, received: m === 'especes' ? rec : (m0 === 'especes' ? rec : (m === 'credit' ? 0 : t)), change: m === 'especes' ? rec - t : (m0 === 'especes' ? rec - D : 0), vehicle: g.vehicle, driver: g.driver, ckey: cl && cl.key, client: cl && (cl.name || cl.phone) ? { name: cl.name.slice(0, 80), phone: cl.phone.slice(0, 25), lastName: cl.lastName, firstName: cl.firstName, email: cl.email, address: cl.address } : null }); })
            .then(function (sale) {
              if (!av || !sale || !sale.id || sale.offline) return sale;
              return SU_CLIENTS.waCall('/wa/avoir', { action: 'use', key: AV.key, sale: sale.id, amount: av, avc: AV.avc > 0, name: A().myName() }).then(function (j) { A().toast(j && j.msg || 'C\'est fait'); sale.split = (sale.split || []).concat(j && j.split || [{ m: 'avoir', a: (j && j.use) || av }]); return sale; },
                function (e) { A().toast('Pas utilisé (' + ((e && e.error) || 'réseau') + ') : la facture reste à crédit de ' + A().fmt(av) + ' F. Ouvrez la facture et touchez « Utiliser ' + AV.nm + ' ».'); return sale; });
            })
            .then(function (sale) {
              /* Le reçu joint part sur le paiement de son moyen, sinon sur la vente (v1000). */
              if (sale && sale.id && Object.keys(RC).length && window.SU_PREUVE) window.SU_PREUVE.send({ sale: sale.id, pays: sale._pays, rec: RC });
              /* La commission de la vendeuse : notée par le relais sur la vente qui vient d'être enregistrée (jamais deux, elle suit l'annulation de la facture). */
              if (venSel && sale && sale.id && window.SU_CLIENTS && SU_CLIENTS.waCall) { var vs = venSel; setTimeout(function () { SU_CLIENTS.waCall('/wa/vendeuse', { id: sale.id, v: vs, name: A().myName() }).then(function (j) { A().toast(j && j.msg || 'Commission notée'); }, function (e) { A().toast('Commission d\'Awa et Fatima pas notée (' + ((e && e.error) || 'réseau') + ') : dites-le à l\'assistant ou notez-la dans Dépenses.'); }); }, 1500); }
              var FQ = fromQuote; payPK = null; close(); cart = []; disc = 0; drawCart(); if (FQ && FQ.id) quoteSold(FQ.id, sale); if (window.SU_CCLI) window.SU_CCLI.sold(sale); fromQuote = null; var AF = window.SU_ASKFOR; if (AF && window.SU_ECH) { window.SU_ECH.invoiceDone(AF, sale); window.SU_ASKFOR = null; paySheet.afSet = 0; } doneSheet(sale);
              if (window.SU_TROC && sale && sale.id && !sale.offline) window.SU_TROC.after(sale.pay === 'echange' ? [sale.id] : (sale._pays || []).filter(function (x) { return x.m === 'echange'; }).map(function (x) { return x.id; })); /* payé en échange : où va le bien reçu ? (v1037) */ })
            .catch(function (e) { btn.disabled = false; btn.textContent = 'Valider la vente'; fail(e && e.message === 'NEG' ? 'Stock insuffisant pour ' + (e.item || 'un article') + '. Corrigez le panier.' : 'Vente refusée (' + (e.code || e.message || 'erreur') + ').'); });
        };
      });
  }
  /* La vente enregistrée ferme son devis, seulement si c'est bien la sienne (22/12/2026, v958) : « Vider le panier » laissait le devis relié à la caisse,
     et la vente d'un autre client le marquait « Transformé en vente ». Une vente avec d'autres articles laisse le devis en attente. */
  function quoteSold(id, sale) {
    var a = A(), ref = a.db.collection('quotes').doc(id), F = window.SU_QUOTES && window.SU_QUOTES.fits;
    ref.get().then(function (x) {
      var q = x.exists ? x.data() : null; if (!q) return;
      if (F && !F(q, sale)) return a.toast((q.kind === 'cmd' ? 'La commande ' : 'Le devis ') + (q.no || '') + ' reste en attente : cette vente a d\'autres articles');
      if (q.status === 'vendu' && q.saleId && q.saleId !== sale.id) return; /* déjà vendu avec une autre facture : on garde la première */
      return ref.update({ status: 'vendu', saleNo: sale.no || '', saleId: sale.id || '', updatedAt: Date.now(), updatedBy: a.S.email });
    }).catch(function () {});
  }
  /* Fiche client : créée si elle n'existe pas ; seuls les propriétaires et le comptable modifient une fiche existante. */
  function saveClient(db, k, o, nm, read) {
    var a = A(), ref = db.collection('clients').doc(k), C = window.SU_CLIENTS || {}, c = C.rec ? C.rec(k) : undefined; o.updatedAt = Date.now(); o.updatedBy = a.S.email;
    if (c === undefined && !read) return ref.get().then(function (d) { return saveClient(db, k, o, nm, d.exists ? d.data() : null); }, function () { return saveClient(db, k, o, nm, null); });
    if (c === undefined) c = read === true ? null : read;
    /* Le nom d'un client déjà enregistré ne change que si la personne a changé son nom elle-même (nm) : une vente, un devis, une réparation ou une facture
       ne réécrit plus le nom de sa fiche (Mandiaye, 25/12/2026 : « certains noms changent par rapport à ce qu'il avait écrit », v1005). */
    if (c && (c.name || c.lastName || c.company)) {
      if (!nm) { delete o.name; delete o.lastName; delete o.firstName; }
      else if (o.name) {
        if (!('lastName' in o) && !('firstName' in o)) { var s = C.pnOf ? C.pnOf({ name: o.name }) : { first: '', last: o.name }; o.firstName = s.first; o.lastName = s.last; }
        o.firstName = o.firstName || ''; o.lastName = o.lastName || ''; if (c.company) o.company = o.name; if (c.person) o.person = o.name; if (!c.oldName && c.name && c.name !== o.name && C.hasCar && C.hasCar(c.name)) o.oldName = c.name; /* la voiture écrite dans l'ancien nom reste */
      }
    }
    if (a.S.owner || a.can(['comptable'])) return ref.set(o, { merge: true }).catch(function () {});
    return ref.set(o).catch(function () {});
  }
  window.SU_SAVECLIENT = saveClient;
  /* Si la base refusait le chauffeur (règle), la vente passe quand même sans lui : on ne bloque jamais le comptoir. */
  function saveSale(pay) {
    return saveSale0(pay).catch(function (e) {
      if (!pay || !/permission/i.test(String(e && (e.code || e.message)))) throw e; var p2 = Object.assign({}, pay);
      if (pay.driver) { delete p2.driver; return saveSale(p2); }
      /* « Virement » choisi tout seul (v1000) : si la base refusait ce mot sur la vente, elle s'enregistre comme « Plusieurs moyens », avec un vrai paiement par virement. */
      if (pay.pay === 'virement' && !pay.split) { p2.pay = 'credit'; p2.split = [{ m: 'virement', a: ((pay.co || {}).ttc) || 0 }]; return saveSale0(p2); }
      throw e;
    });
  }
  function saveSale0(pay) {
    var a = A(), db = a.db, where = site(), items = cart.map(function (x) { return { pid: x.pid, name: x.name, ref: x.ref, unit: x.unit, qty: x.qty, price: x.price, cat: x.cat || '', kind: x.kind || (x.unit === 'service' ? 'mo' : x.cat === 'bmw' ? 'piece' : 'produit'), warranty: x.warranty || '' }; });
    var K = pay.co || coInfo('SA', ''), base = { items: items, total: K.ttc, company: K.co, pay: pay.pay, received: pay.received, change: pay.change, site: where, by: a.S.email, byName: a.myName(), status: 'validee', day: dayKey(new Date()) }; base.act = SU_ACT_OF(items); if (discNow()) base.discount = discNow(); if (K.rate) base.sub = { ht: K.ht, tva: K.tva, rate: K.rate }; /* Chaque vente porte son compte : celui de la société qui facture (MAP pour l'agro). */ base.acct = window.SU_ACCT && window.SU_ACCT.co ? window.SU_ACCT.co(K.co, base.act) : (window.SU_ACCT ? window.SU_ACCT.auto(base.act) : (base.act === 'agro' ? 'acc-map' : 'acc-sauto'));
    if (pay.vehicle && base.act !== 'agro') base.vehicle = { plate: pay.vehicle.plate, brand: pay.vehicle.brand || '', model: pay.vehicle.model || '', vin: pay.vehicle.vin || '', fuel: pay.vehicle.fuel || '' };
    if (pay.client) { base.client = pay.client; var ck = /^\d{11,15}-[ep]$/.test(pay.ckey || '') ? pay.ckey : window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(pay.client.phone) : ''; if (ck.length >= 11) base.clientKey = ck; }
    /* Chauffeur (comme avant décembre 2026 : champ « driver » des ventes), écrit sur la facture. */
    if (pay.driver && (pay.driver.name || pay.driver.phone)) base.driver = [pay.driver.name, pay.driver.phone].filter(Boolean).join(' · ').slice(0, 90);
    if (pay.pay === 'credit') { base.due = base.total; base.paid = 0; }
    if (pay.split && pay.split.length) base.split = pay.split; /* plusieurs moyens : écrits sur la vente pour la facture et le ticket */
    /* Numéros : Saloum Univers Services Groupe a sa propre suite (FAC…), commune avec l'atelier ; Saloum Auto garde V… */
    var suns = K.co === 'SUNUS', pre = suns ? (((window.SU_COS ? window.SU_COS() : {}).SUNUS || {}).prefix || 'FAC') : 'V';
    var saleRef = db.collection('sales').doc(), counter = db.collection('counters').doc(suns ? 'fac-SUNUS-' + new Date().getFullYear() : 'ventes-' + new Date().getFullYear());
    if (!navigator.onLine) return offlineSale(saleRef, base);
    var payRefs = (base.split || []).map(function () { return db.collection('payments').doc(); });
    return db.runTransaction(function (tx) {
      var stockItems = items.filter(function (it) { return it.pid; }), refs = stockItems.map(function (it) { return db.collection('products').doc(it.pid); });
      return Promise.all([tx.get(counter)].concat(refs.map(function (r) { return tx.get(r); }))).then(function (docs) {
        var c = docs[0], n = (c.exists ? c.data().n : 0) + 1;
        docs.slice(1).forEach(function (d, i) {
          var it = stockItems[i]; if (!d.exists) return;
          var p = d.data(), stock = Object.assign({}, p.stock || {}), before = typeof stock[where] === 'number' ? stock[where] : null;
          if (before === null && typeof p.qty !== 'number' && !p.own) return; // stock jamais compté : on ne bloque pas la vente
          before = before || 0;
          var after = Math.round((before - it.qty) * 1000) / 1000;
          /* Notre production (champs en récolte continue, demande du propriétaire, 06/12/2026) : c'est la vente qui dit combien on a récolté.
             Ce qui manque en stock est noté comme la récolte du jour, au champ connu (HCH, posé par harvGate ; sinon « d'après la vente »), puis la vente le fait sortir. On ne compte jamais deux fois :
             une récolte déjà pesée et entrée en stock est prise d'abord. */
          if (after < 0 && p.own) {
            var got = Math.round(-after * 1000) / 1000; before = Math.round((before + got) * 1000) / 1000; after = 0;
            tx.set(db.collection('stockMoves').doc(), { productId: it.pid, name: it.name.slice(0, 120), site: where, type: 'entree', delta: got, after: before, reason: 'Production (récolte, pêche) · ' + (HCH[it.pid] || 'd\'après la vente'), doc: 'recolte:' + dayKey(new Date()), by: a.S.email, byName: a.myName(), at: a.TS() });
          }
          if (after < 0) { var e = new Error('NEG'); e.item = it.name; throw e; }
          stock[where] = after;
          var tot = Object.keys(stock).reduce(function (s, k) { return s + (+stock[k] || 0); }, 0);
          tx.update(refs[i], { stock: stock, qty: tot, inStock: tot > 0, updatedAt: Date.now(), updatedBy: a.S.tag });
          tx.set(db.collection('stockMoves').doc(), { productId: it.pid, name: it.name.slice(0, 120), site: where, type: 'vente', delta: -it.qty, after: after, reason: 'Vente au comptoir', doc: pre + new Date().getFullYear() + '-' + pad(n), by: a.S.email, byName: a.myName(), at: a.TS() });
        });
        tx.set(counter, { n: n });
        base.no = pre + new Date().getFullYear() + '-' + pad(n);
        base.at = a.TS();
        tx.set(saleRef, base);
        /* Plusieurs moyens : un paiement par moyen, dans la même transaction (la vente et ses paiements arrivent ensemble ou pas du tout). */
        (base.split || []).forEach(function (l, li) { var pd = { saleId: saleRef.id, saleNo: base.no, clientName: (base.client && base.client.name) || '', amount: l.a, mode: l.m, act: base.act, by: a.S.email, byName: a.myName(), at: a.TS() }; if (l.d) pd.detail = l.d; if (base.acct) pd.acct = base.acct; if (base.clientKey) pd.clientKey = base.clientKey; tx.set(payRefs[li], pd); });
      });
    }).then(function () {
      if (base.clientKey && base.client.name) saveClient(db, base.clientKey, { name: base.client.name, phone: base.client.phone });
      a.log(base.pay === 'credit' ? 'vente' : 'argent', a.myName() + ' : vente ' + base.no + ' · ' + a.fmt(base.total) + ' F (' + PAY[base.pay] + ')' + (base.client && base.client.name ? ' · ' + base.client.name : ''));
      return Object.assign({ id: saleRef.id, _pays: payRefs.map(function (r, li) { return { id: r.id, m: base.split[li].m }; }) }, base);
    });
  }
  function offlineSale(saleRef, base) {
    // Sans réseau : écriture groupée avec des compteurs relatifs ; envoyée au retour du réseau.
    var a = A(), db = a.db, b = db.batch(), inc = firebase.firestore.FieldValue.increment;
    base.no = 'HL-' + Date.now().toString(36).toUpperCase(); base.offline = true; base.at = a.TS();
    base.items.forEach(function (it) {
      if (!it.pid) return;
      var path = new firebase.firestore.FieldPath('stock', base.site);
      b.update(db.collection('products').doc(it.pid), path, inc(-it.qty), 'qty', inc(-it.qty), 'updatedAt', Date.now(), 'updatedBy', a.S.tag);
      b.set(db.collection('stockMoves').doc(), { productId: it.pid, name: it.name.slice(0, 120), site: base.site, type: 'vente', delta: -it.qty, after: -1, reason: 'Vente au comptoir (hors ligne)', doc: base.no, by: a.S.email, byName: a.myName(), at: a.TS() });
    });
    b.set(saleRef, base);
    b.commit().catch(function () {});
    a.log('argent', a.myName() + ' : vente hors ligne ' + base.no + ' · ' + a.fmt(base.total) + ' F (' + PAY[base.pay] + ')');
    return Promise.resolve(Object.assign({ id: saleRef.id }, base));
  }
  function pad(n) { return ('0000' + n).slice(-5); }
  function dayKey(d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d); }
  function ticketText(s) {
    var a = A(), C = window.SU_COMPANY || {};
    return C.name + '\nTicket ' + s.no + ' · ' + a.cap(a.D_DAY.format(new Date())) + '\n\n' +
      s.items.map(function (it) { return it.name + ' × ' + a.qty(it.qty) + ' : ' + a.fmt(Math.round(it.qty * it.price)) + ' F' + (it.warranty ? '\n  Garantie : ' + it.warranty : ''); }).join('\n') +
      (+s.discount ? '\n\nRemise : − ' + a.fmt(+s.discount) + ' F' : '') + '\n\nTotal : ' + a.fmt(s.total) + ' F\nPaiement : ' + (a.payTxt(s) || PAY[s.pay]) + (s.pay === 'especes' && s.change ? ' · rendu ' + a.fmt(s.change) + ' F' : '') + (s.pay === 'credit' ? (function () { var r = s.total - (s.split || []).reduce(function (x, l) { return x + l.a; }, 0); return r > 0 ? '\nReste à payer : ' + a.fmt(r) + ' F' : ''; })() : '') + '\n\nMerci de votre confiance. ' + (C.motto || '');
  }
  function doneSheet(s) {
    var a = A(), wa = s.client && s.client.phone ? phoneWa(s.client.phone) : '';
    a.sheet('<h2>Vente enregistrée</h2><div class="card kpi" style="text-align:center"><div class="t">Ticket ' + a.esc(s.no) + '</div><div class="v">' + a.fmt(s.total) + ' F</div>' +
      (s.pay === 'especes' ? '<div class="small">Monnaie à rendre : <b>' + a.fmt(s.change) + ' F</b> <button type="button" class="btn sm ghost say" id="dSay">' + a.I.sound + 'Écouter</button></div>' : '<div class="small muted">' + a.esc(a.payTxt(s) || PAY[s.pay] || '') + '</div>') + '</div>' +
      (s.offline ? '<div class="note warn">Pas de réseau : la vente est gardée sur cet appareil et partira dès le retour du réseau.</div>' : '') +
      /* Deux boutons discrets : Imprimer la facture, et l'envoyer en PDF (par le logiciel, numéro de l'entreprise). */
      /* Les 4 touches des documents + Annuler (demande du propriétaire, 13/12/2026) ; sans numéro, WhatsApp laisse choisir à qui l'envoyer. */
      (window.SU_FIND ? '<div class="small muted" style="margin-top:6px">Facture</div>' + window.SU_FIND.docBar(null, { cancel: !!(window.SU_FIND.canCancel && window.SU_FIND.canCancel(s)), tk: !!window.SU_FIND.ticketBtn }) : '<button class="btn full wa" id="dInv">Envoyer la facture en PDF</button>') +
      '<button class="btn full" id="dNew">Nouvelle vente</button>',
      function (el, close) {
        el.querySelector('#dNew').onclick = close;
        /* Quand cette fenêtre se ferme (Nouvelle vente, Fermer ou à côté), la caisse repart de zéro. */
        var bg = el.parentNode, mo = new MutationObserver(function () { if (!bg.isConnected) { mo.disconnect(); if (resetSale && document.getElementById('cPick')) resetSale(); } }); mo.observe(document.body, { childList: true }); /* nouvelle vente : on recommence par le client */
        var ds = el.querySelector('#dSay'); if (ds) ds.onclick = function () { a.say('Monnaie à rendre : ' + a.fmt(s.change) + ' F'); };
        var di = el.querySelector('#dInv'); if (di) di.onclick = function () { sendInvoice(this, s); };
        if (window.SU_FIND && window.SU_DOCS) { var nm = (s.client && s.client.name) || '', C = window.SU_COMPANY || {}; window.SU_FIND.bindDocBar(el, function () { return window.SU_DOCS.saleInvoice(s); }, 'Facture-' + s.no + '.pdf', 'Bonjour' + (nm ? ' ' + nm : '') + ', voici votre facture ' + s.no + ' (' + a.fmt(s.total) + ' F). Merci de votre confiance.\n' + (C.name || 'Saloum Univers Services Groupe'), s.client && s.client.phone, function () { window.SU_FIND.cancelInv(s, function () { close(); }); }); /* par-dessus : le Retour ramène à « Vente enregistrée » ; elle se ferme une fois la vente annulée */ var tk = el.querySelector('[data-doctk]'); if (tk) tk.onclick = function () { window.SU_FIND.ticketBtn(tk, s); }; }
      });
  }
  function sendInvoice(b, s) {
    var a = A(), D = window.SU_DOCS; if (!D) return a.toast('Mettez le logiciel à jour');
    var nm = (s.client && s.client.name) || '', C = window.SU_COMPANY || {};
    var msg = 'Bonjour' + (nm ? ' ' + nm : '') + ', voici votre facture ' + s.no + ' (' + a.fmt(s.total) + ' F). Merci de votre confiance.\n' + (C.name || 'Saloum Univers Services Groupe');
    D.busy(b, function () { return D.saleInvoice(s).then(function (blob) { return D.share(blob, 'Facture-' + s.no + '.pdf', msg, s.client && s.client.phone); }); });
  }
  function printTicket(s) {
    var w = window.open('', '_blank', 'width=380,height=600'); if (!w) return A().toast('Autorisez les fenêtres pour imprimer');
    w.document.write('<pre style="font:13px monospace;white-space:pre-wrap;margin:16px">' + A().esc(ticketText(s)) + '</pre>');
    w.document.close(); w.focus(); w.print();
  }

  // ---------- Ventes du jour ----------
  function viewDay() {
    var a = A(), esc = a.esc, today = dayKey(new Date());
    a.shell('caisse', '<div class="stack"><div class="head"><div><h1>Ventes du jour</h1><div class="muted">' + esc(a.cap(a.D_DAY.format(new Date()))) + '</div></div>' +
      (a.can(['vendeur', 'agro', 'comptable']) ? '<a class="btn" href="#/caisse">Retour à la caisse</a>' : '') + '</div>' +
      '<div class="grid4" id="dK"></div><div class="card list" id="dList"><div class="empty">Chargement…</div></div></div>');
    var q = a.db.collection('sales').where('day', '==', today);
    if (!a.S.owner && !a.can(['comptable'])) q = q.where('by', '==', a.S.email); /* chacun ne voit que ses ventes du jour */
    a.sub(q.onSnapshot(function (r) {
      var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; if (a.S.owner || a.can(['comptable']) || x.by === a.S.email) l.push(x); });
      l.sort(function (x, y) { return (a.toDate(y.at) || new Date()) - (a.toDate(x.at) || new Date()); });
      var ok = l.filter(function (x) { return x.status !== 'annulee'; }), sum = function (m) { return ok.filter(function (x) { return !m || x.pay === m; }).reduce(function (t, x) { return t + x.total; }, 0); };
      if (!document.getElementById('dK')) return; /* page quittée entre-temps */
      document.getElementById('dK').innerHTML = [['Total', ''], ['Espèces', 'especes'], ['Wave + Orange Money', 'mm'], ['À crédit', 'credit']].map(function (k) {
        var v = k[1] === 'mm' ? sum('wave') + sum('om') : sum(k[1]);
        return '<div class="card kpi"><div class="t">' + k[0] + '</div><div class="v">' + a.fmt(v) + ' F</div><div class="small muted">' + (k[1] === '' ? ok.length + ' vente' + (ok.length > 1 ? 's' : '') : '') + '</div></div>';
      }).join('');
      document.getElementById('dList').innerHTML = l.length ? l.map(function (x) {
        var t = a.toDate(x.at) || new Date();
        return '<div class="item sale-row' + (x.status === 'annulee' ? ' alert' : '') + '" style="align-items:flex-start"><span class="time">' + a.D_TIME.format(t) + '</span><div class="grow"><b>' + esc(x.no) + '</b> · ' + a.fmt(x.total) + ' F · ' + (a.payTxt(x) || (x.pay === 'credit' && x.status !== 'annulee' && window.SU_CRED ? window.SU_CRED.html(x) : PAY[x.pay])) +
          '<div class="small muted ellipsis">' + esc(x.items.map(function (i) { return i.name + ' ×' + a.qty(i.qty); }).join(', ')) + (x.client && x.client.name ? ' · ' + esc(x.client.name) : '') + ' · ' + esc(x.byName || x.by) + '</div>' +
          (x.status === 'annulee' ? '<div class="small" style="color:var(--orange)">' + (/^Réunie dans/.test(x.cancelReason || '') ? '' : 'Annulée : ') + esc(x.cancelReason || '') + '</div>' : '') + '</div>' +
          '<div class="row sale-acts" style="gap:6px">' + (x.status !== 'annulee' ? '<button class="btn sm ghost" data-inv="' + esc(x.id) + '">Facture</button>' : '') + (x.status !== 'annulee' && a.can(['vendeur', 'magasinier', 'agro']) && window.SU_CLIENTS ? '<button class="btn sm ghost" data-r="' + esc(x.id) + '" title="Le client rapporte des articles : ils rentrent en stock et on le rembourse ou on lui fait un avoir">Retour d\'articles</button>' : '') + (a.S.owner && x.status !== 'annulee' ? '<button class="btn sm danger" data-x="' + esc(x.id) + '">Annuler</button>' : '') + '</div></div>';
      }).join('') : '<div class="empty">Aucune vente aujourd\'hui.</div>';
      if (window.SU_CRED) window.SU_CRED.mark(document.getElementById('dList'));
      document.querySelectorAll('#dList [data-r]').forEach(function (b) { b.onclick = function () { window.SU_CLIENTS.returnSheet(l.filter(function (x) { return x.id === b.dataset.r; })[0], null); }; });
      document.querySelectorAll('#dList [data-inv]').forEach(function (b) { b.onclick = function () { var s = l.filter(function (x) { return x.id === b.dataset.inv; })[0]; if (window.SU_FIND) window.SU_FIND.saleSheet(s); else sendInvoice(b, s); }; });
      document.querySelectorAll('#dList [data-x]').forEach(function (b) { b.onclick = function () { cancelSale(l.filter(function (x) { return x.id === b.dataset.x; })[0]); }; });
    }, function () { document.getElementById('dList').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  }
  function cancelSale(s, relay, done) { /* done(motif) : appelé quand la vente est annulée (la fenêtre d'en dessous se met à jour ou se ferme) */
    var a = A();
    a.sheet('<h2>Annuler la vente ' + a.esc(s.no) + '</h2><p class="muted" style="margin:0">' + a.fmt(s.total) + ' F · les articles reviennent dans le stock' + (s.pay === 'credit' ? ' ; ce qui est déjà payé ne compte plus' : '') + (s.repairId ? ' ; la réparation pourra être refacturée' : '') + '.</p>' +
      '<label class="field"><span>Motif (obligatoire)</span><input class="input" id="xW" maxlength="120" placeholder="Erreur de caisse, client a rendu l\'article…"></label><button class="btn danger full" id="xGo">Annuler la vente</button>',
      function (el, close) {
        el.querySelector('#xGo').onclick = function () {
          var why = el.querySelector('#xW').value.trim(); if (why.length < 3) { el.querySelector('#xW').focus(); return a.toast('Écrivez le motif : sans motif, la vente n\'est pas annulée'); }
          var btn = this; btn.disabled = true;
          /* Cheikh et les propriétaires : par le relais (le compte de Cheikh ne peut pas écrire une vente qui n'est pas agro) ; il rend le stock,
             remet le devis « en attente » et la réparation « à facturer » (demande du propriétaire, 13/12/2026). */
          if (relay && window.SU_CLIENTS && window.SU_CLIENTS.waCall) return window.SU_CLIENTS.waCall('/wa/vente/annuler', { id: s.id, why: why, name: a.myName() }).then(function (r) {
            if (!r || !r.ok) throw r || {}; close(); a.toast((r.msg || 'Vente annulée').replace(/^Fait : /, '')); if (window.SU_TROC) window.SU_TROC.saleOff(s.id); if (done) done(why);
          }).catch(function (r) { btn.disabled = false; a.toast((r && (r.msg || r.error)) || 'Refusé : réessayez'); });
          Promise.all((s.nostock ? [] : s.items).map(function (it) { return S().applyMove(it.pid, s.site, 'retour', it.qty, 'Annulation vente ' + s.no, s.no).catch(function () {}); })) /* vente d'un chargement déjà sorti du stock (nostock) : le stock ne bouge pas */
            .then(function () { return a.db.collection('sales').doc(s.id).update({ status: 'annulee', cancelReason: why, cancelBy: a.S.email, cancelAt: Date.now() }); })
            .then(function () {
              /* Vendue par une vendeuse de la maison : sa commission (dépense) est annulée avec la facture. */
              a.db.collection('expenses').where('act', '==', 'agro').where('sale', '==', s.id).get().then(function (q) { q.forEach(function (d) { var e = d.data(); if (e.feeOf && e.status !== 'annulee') d.ref.update({ status: 'annulee', cancelReason: ('Facture ' + (s.no || '') + ' annulée : ' + why).slice(0, 160), cancelBy: a.S.email, cancelByName: a.myName(), cancelAt: Date.now() }).catch(function () {}); }); }).catch(function () {}); /* ses frais de paiement aussi (v1002) */
              if (s.vendeuse && s.vendeuse.exp) a.db.collection('expenses').doc(s.vendeuse.exp).update({ status: 'annulee', cancelReason: ('Facture ' + (s.no || '') + ' annulée : ' + why).slice(0, 160), cancelBy: a.S.email, cancelByName: a.myName(), cancelAt: Date.now() }).catch(function () {});
              /* Vente faite depuis un devis : le devis revient « en attente » (la vente n'a pas eu lieu). */
              a.db.collection('quotes').where('saleId', '==', s.id).get().then(function (q) { q.forEach(function (d) { d.ref.update({ status: 'attente', saleNo: firebase.firestore.FieldValue.delete(), saleId: firebase.firestore.FieldValue.delete(), backAt: Date.now(), backWhy: 'Vente ' + s.no + ' annulée : ' + why, updatedAt: Date.now(), updatedBy: a.S.email }).catch(function () {}); }); }).catch(function () {});
              a.log('annulation', a.myName() + ' a annulé la vente ' + s.no + ' (' + a.fmt(s.total) + ' F) : ' + why); close(); a.toast('Vente annulée'); if (window.SU_TROC) window.SU_TROC.saleOff(s.id); if (done) done(why); })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* « Travail en cours » du tableau de bord : vider un comptoir (i) ou tous (sans i). Le stock n'a pas bougé : rien d'autre à défaire. */
  function slotClear(i) { slotsLoad(); for (var k = 0; k < NSLOT; k++) if (i == null || k === +i) SLOTS[k] = {}; if (i == null || +i === CUR) { cart = []; disc = 0; fromQuote = null; slotInit = null; } slotsKeep(); }
  window.SU_CAISSE = { PAY: PAY, dayKey: dayKey, slotClear: slotClear, cancelSale: cancelSale };
})();
