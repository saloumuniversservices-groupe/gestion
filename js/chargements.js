/* Gestion SU — module Chargements de Saloum Agro (demande du propriétaire, 18/12/2026 : « le système de commerce et de récolte de Saloum Agro »,
   « faites-le avec intelligence »).
   Un chargement = une partie (ou toute) une récolte qui part quelque part (Kaolack, Dakar, Bamako, Paris…) chez un ou plusieurs vendeurs
   (revendeur, coxeur, bana-bana). Collection `cultures`, kind 'lot' (mêmes droits que le Suivi des cultures : pas de nouvelle règle).
   4 gestes : « Nouveau chargement » (produit, quantité, destination, frais par sac ou en tout), « A vendu » (plusieurs prix possibles),
   « A remis l'argent », « Perdus ou revenus ». Tout est relié :
   - chaque vente est une vraie facture Saloum Agro à crédit au nom du vendeur (relais /wa/lot « vente » = faire_vente : numéro, stock, récolte d'après la vente,
     sans TVA) ; s'il garde sa commission sur l'argent, elle est retirée de la facture (remise) : il doit seulement ce qu'il remet ;
   - les frais (récolte, transport, déchargement, commission payée à part, autre) sont de vraies dépenses Saloum Agro (relais /wa/lot « frais »), reliées à la culture ;
   - « A remis l'argent » est le paiement ordinaire de ses factures (SU_CLIENTS.paySheet : le compte de l'argent suit les règles du logiciel).
   Les chiffres se lisent en direct : ventes et paiements agro (une facture annulée ne compte plus), dépenses agro (une dépense annulée ne compte plus). */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  window.SU_VIEWS = window.SU_VIEWS || {};
  /* Les frais d'un chargement ; le 3e élément = « en tout » par défaut (le transport des ouvriers se paie souvent en une fois, 18/12/2026).
     « Transport des ouvriers » (le propriétaire, 19/12/2026 : « ce n'est pas du transport de marchandises mais des personnes », nom choisi à la place de « récolteurs ») :
     clé `recolteurs` gardée ; il se compte par personne ou en tout, jamais par sac. */
  var FR = [['recolte', 'Récolte'], ['recolteurs', 'Transport des ouvriers', 't'], ['transport', 'Transport'], ['dechargement', 'Déchargement'], ['mairie', 'Taxe de la mairie (juuti)']];
  var PAYM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque' };
  var STK = null, HV = null, HVL = 0, LOTS = null, SOK = false, SALES = {}, PAYS = {}, EXPS = {}, EXPOK = false, PRODS = [], CULTS = [], ERR = '', subs = 0, draw = function () {}, CLIS = null;
  function day(d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d || new Date()); }
  function frD(k) { return String(k || '').split('-').reverse().join('/'); }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : 0; }
  function r3(n) { return Math.round((+n || 0) * 1000) / 1000; }
  /* Le nom des frais d'un paiement (v1002) : avec l'heure, deux paiements du même jour ne sont pas pris pour un doublon. */
  function feLab(m) { return 'Frais ' + ({ wave: 'Wave', om: 'Orange Money' }[m] || 'de banque') + ' du ' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(/[, ]+/g, ' à '); }
  function fnd(l, f) { l = l || []; for (var i = 0; i < l.length; i++) if (f(l[i])) return l[i]; return null; }
  function uid() { return 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function canW() { var a = A(), S = a.S || {}; return !!(S.owner || S.manager || S.agroRw || a.can(['agro', 'comptable'])); }
  /* « du sac », « du kg », « de la caisse », « de la pièce » ; « par sac », « par caisse ». */
  function deU(w) { w = String(w || ''); return /^(pièce|tonne|caisse)/.test(w) ? 'de la ' + w : 'du ' + w; }
  function parU(w) { return 'par ' + String(w || ''); }
  function persU(n) { return Math.abs(+n || 0) >= 2 ? 'personnes' : 'personne'; }
  /* L'ancien mot « récolteurs », déjà écrit sur des frais, s'affiche avec le nouveau nom. */
  function rnW(t) { return String(t).replace(/r[ée]colteurs/gi, 'ouvriers').replace(/r[ée]colteur/gi, 'ouvrier'); }
  function un(L, n) { var S = window.SU_STOCK; return S && S.unitN ? S.unitN({ unit: L.unit, sacKg: L.sacKg }, n) : (L.unit || 'unités'); }
  function qn(L, n) { return A().qty(r3(n)) + ' ' + un(L, n); }
  /* Toutes les unités du logiciel dans les cases (le propriétaire, 19/12/2026 : « les cases doivent avoir tous les systèmes de mesure qui sont dans le logiciel : par sac, par kg… », v910).
     Un chargement se compte toujours dans l'unité de son produit (sacs…) : une vente en kg ou en tonnes s'y change avec le poids d'un sac (sacKg, ou uKg pour une autre unité),
     demandé une fois s'il manque. Dans les frais, l'unité n'est qu'un mot du calcul (« 2 tonnes × 5 000 F ») : toutes les unités, et « personne ». */
  function UN() { return window.SU_UNITS || { piece: 'pièce', kg: 'kg', tonne: 'tonne', sac: 'sac', carton: 'carton', caisse: 'caisse', lot: 'lot', litre: 'litre' }; }
  function bU(L) { return String((L && L.unit) || 'piece'); }
  function uLab(k, n) { return k === 'p' ? persU(n) : un({ unit: k }, n); }
  function kgPer(L, k) { if (k === 'kg') return 1; if (k === 'tonne') return 1000; if (k !== bU(L)) return 0; var p = L.pid ? fnd(PRODS, function (x) { return x.id === L.pid; }) : null; return +L.uKg || +L.sacKg || (p && p.unit === L.unit && +p.sacKg) || 0; }
  /* Combien d'unités du chargement dans 1 « k » (0 = ne se change pas). */
  function uF(L, k) { if (!k || k === bU(L)) return 1; var x = kgPer(L, k), y = kgPer(L, bU(L)); return x && y ? x / y : 0; }
  /* Unités pour une vente : celle du produit, puis kg et tonne (le poids d'un sac est demandé s'il manque ; pas pour les litres). */
  function uSell(L) { var b = bU(L); return [b].concat(['kg', 'tonne'].filter(function (k) { return k !== b && b !== 'litre'; })); }
  /* Unités pour les frais : celle du produit, kg, tonne, puis toutes les autres du logiciel, et « personne » (p). */
  function uFr(L) { var b = bU(L), o = [b, 'kg', 'tonne']; Object.keys(UN()).forEach(function (k) { if (o.indexOf(k) < 0) o.push(k); }); return o.filter(function (k, i) { return o.indexOf(k) === i; }).concat(['p']); }
  /* « sacs », « kg », « tonnes », « personnes »… écrit dans un frais → la clé de l'unité. */
  function uOf(w) { w = String(w || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (/^personnes?$/.test(w)) return 'p'; var M = UN(); for (var k in M) if (w === M[k] || w === M[k] + 's' || w === k || w === k + 's') return k; return ''; }
  /* Une ligne de vente : « 100 kg × 300 F » si elle a été notée en kg, sinon « 2 × 15 000 F » comme avant. */
  function pxT(p) { var a = A(); return p && p.u && +p.uq > 0 ? a.qty(p.uq) + ' ' + uLab(p.u, p.uq) + ' × ' + a.fmt(p.upx) + ' F' : a.qty((p || {}).q) + ' × ' + a.fmt((p || {}).px) + ' F'; }
  /* L'exemple gris de la case du montant d'un frais suit l'unité choisie (le propriétaire, 19/12/2026 : « si on choisit une unité, les exemples des cases doivent suivre l'unité choisie », v912) :
     « Prix par sac », « Prix par kg », « Prix par personne », « Montant en tout ». u : 'u' = unité du chargement, 't' = en tout, 'p' = personne, sinon une clé d'unité. */
  function mPh(u, L) { return u === 't' ? 'Montant en tout' : parU(u === 'u' ? un(L || {}, 1) : uLab(u, 1)).replace(/^p/, 'Prix p'); }
  /* Choix à toucher (comme « Quoi » et « Payé en »). */
  function chU(name, list, cur, lab) { var a = A(); return '<div class="roles">' + list.map(function (k) { return '<label class="choice"><input type="radio" name="' + name + '" value="' + a.esc(k) + '"' + (k === cur ? ' checked' : '') + '><b>' + a.esc(lab(k)) + '</b></label>'; }).join('') + '</div>'; }
  /* Le choix « sac, kg, tonne… » est DANS la case où l'on écrit le nombre ou le montant (le propriétaire, 29/12/2026 : « le choix de sac ou kg, etc., ça doit être à l'intérieur de la case », v1024).
     uCase() : la case et sa petite liste, à droite dedans. uIn() : pour une fenêtre qui a déjà sa rangée de choix (chU) : la rangée est cachée et la liste dans la case la commande ;
     sel = les cases, lab(clé) = le mot écrit, force() = l'unité imposée (transport des ouvriers : personnes). Rend une fonction à rappeler quand une case est ajoutée ou que les choix changent. */
  function uCase(inp, sel) { return '<span class="u-in">' + inp + sel + '</span>'; }
  /* Une case où l'on écrit, avec ce qui a déjà servi (destinations, champs) dans sa petite liste, à droite dedans. */
  function pickIn(id, list) { var e = A().esc; return list.length ? '<select class="u-pick" id="' + id + '" aria-label="Choisir" data-nogarde="1"><option value="">Choisir</option>' + list.slice(0, 30).map(function (d) { return '<option value="' + e(d) + '">' + e(d) + '</option>'; }).join('') + '</select>' : ''; }
  function uIn(el, name, sel, lab, force) {
    var R = [].slice.call(el.querySelectorAll('input[name=' + name + ']')); if (!R.length) return function () {}; seen(R[0].closest('.field'), false);
    var put = function () {
      var f = force ? force() : '', ks = f ? [f] : R.filter(function (r) { return r.closest('label').style.display !== 'none'; }).map(function (r) { return r.value; }), cur = f || (fnd(R, function (r) { return r.checked; }) || {}).value;
      [].forEach.call(el.querySelectorAll(sel), function (i) {
        var b = i.parentNode, S; if (!b.classList.contains('u-in')) { b = document.createElement('span'); b.className = 'u-in'; b.style.flex = i.style.flex; i.style.flex = ''; i.parentNode.insertBefore(b, i); b.appendChild(i); S = document.createElement('select'); S.setAttribute('aria-label', 'Unité'); S.setAttribute('data-nogarde', '1'); b.appendChild(S);
          S.onchange = function () { var r = fnd(R, function (x) { return x.value === S.value; }); if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } put(); }; }
        S = b.querySelector('select'); var h = ks.map(function (k) { return '<option value="' + A().esc(k) + '">' + A().esc(lab(k)) + '</option>'; }).join(''); if (S.dataset.h !== h) { S.innerHTML = h; S.dataset.h = h; } S.value = cur; S.disabled = ks.length < 2;
      });
    };
    put(); return put;
  }
  /* Le stock relié aux chargements (le propriétaire, 19/12/2026 : « relier le stock et les chargements » ; « au moment de la récolte, on sait combien de sacs on a, pas le contraire ») :
     un nouveau chargement sort ses sacs du stock du lieu choisi ; s'il en manque, la récolte se note dans la même fenêtre, avec son champ ; ses ventes ne les sortent pas une 2e fois
     (relais : `nostock`) ; les sacs revenus rentrent ; abandonné, tout rentre. Seulement si le relais le sait (`caps`), sinon les sacs sortiraient deux fois. */
  /* Plus de « clignotement » (le propriétaire, 19/12/2026 : « le logiciel arrête de rafraîchir », v914) : chaque vente, paiement, dépense ou produit changé n'importe où redessinait toute la page.
     Maintenant plusieurs changements rapprochés ne font qu'un dessin (150 ms) et une case n'est réécrite que si ce qu'elle montre a changé (put). */
  var dT = 0; function soon() { clearTimeout(dT); dT = setTimeout(function () { draw(); }, 150); }
  function put(el, h) { if (el && el.__h !== h) { el.__h = h; el.innerHTML = h; } }
  function capsGet() { var CL = window.SU_CLIENTS; if (STK === true || !CL || !CL.waCall) return; CL.waCall('/wa/lot', { action: 'caps' }).then(function (j) { STK = !!(j && j.stk); soon(); }).catch(function () { STK = false; }); }
  function stkTxt(L) { var k = L.stk || {}; return k.on ? '📦 Les sacs de ce chargement sont sortis du stock de ' + k.site + ' (' + qn(L, +k.q || 0) + ' encore comptés dehors)' + ((L.rec || []).length ? ' · récoltés au chargement : ' + L.rec.map(function (x) { return qn(L, x.q) + (x.champ ? ' (' + x.champ + ')' : ''); }).join(', ') : '') + '. Ses ventes ne les sortent pas une 2e fois ; les sacs revenus rentrent dans ce stock.' : L.old ? '' : 'Ce chargement ne touche pas au stock au départ : ses sacs sortent du stock à chaque vente (noté avant le lien avec le stock).'; }
  function agroP(p) { return p && !p.mergedInto && (p.own || (window.SU_IS_AGRO && window.SU_IS_AGRO(p.cat))); }
  function errOf(e) { return (e && (e.error || e.message || e.code)) || 'erreur'; }

  /* Lectures en direct, une seule fois pour toutes les pages de ce module. */
  function listen() {
    var a = A(); if (subs) return; subs = 1;
    var on = function (q, f) { a.sub(q.onSnapshot(f, function (e) { ERR = 'Lecture refusée (' + (e.code || 'erreur') + ').'; soon(); })); };
    a.sub(function () { subs = 0; HV = null; HVL = 0; draw = function () {}; }); /* en quittant la page, les lectures s'arrêtent ; elles reprennent en revenant */
    capsGet();
    on(a.db.collection('cultures').where('kind', '==', 'lot'), function (q) { LOTS = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; (x.frais || []).forEach(function (f) { if (f.label) f.label = rnW(f.label); if (f.txt) f.txt = rnW(f.txt); }); LOTS.push(x); }); LOTS.sort(function (x, y) { return String(y.day || '').localeCompare(String(x.day || '')) || (+y.at || 0) - (+x.at || 0); }); soon(); });
    on(a.db.collection('sales').where('act', '==', 'agro'), function (q) { SOK = true; SALES = {}; q.forEach(function (d) { var x = d.data(); x.id = d.id; SALES[d.id] = x; }); soon(); });
    on(a.db.collection('payments').where('act', '==', 'agro'), function (q) { PAYS = {}; q.forEach(function (d) { var x = d.data(); if (!x.saleId) return; (PAYS[x.saleId] = PAYS[x.saleId] || []).push(x); }); soon(); });
    on(a.db.collection('expenses').where('act', '==', 'agro'), function (q) { EXPS = {}; q.forEach(function (d) { EXPS[d.id] = d.data(); }); EXPOK = true; soon(); });
    a.db.collection('cultures').where('kind', '==', 'culture').get().then(function (q) { CULTS = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; if (x.status !== 'fin') CULTS.push(x); }); }).catch(function () {});
    if (window.SU_STOCK) window.SU_STOCK.watchProducts(function (l) { if (l) { PRODS = l.filter(agroP); soon(); } });
  }

  /* Le calcul d'un chargement : chaque vendeur (remis, vendu, perdu, revenu, il lui reste), l'argent (facturé, payé, il doit), les frais et le bénéfice. */
  /* Ventes d'un chargement dont la facture n'est pas annulée (une facture annulée reste dans la liste mais ne compte plus). */
  function liveV(L) { return (L.ventes || []).filter(function (x) { var s = SALES[x.id]; return !(s && s.status === 'annulee'); }); }
  function calc(L) {
    var r = { q: +L.q || 0, given: 0, sold: 0, gross: 0, com: 0, lost: 0, back: 0, left: 0, frais: 0, owes: 0, comDue: 0, V: [], F: [] };
    var live = function (f) { var e = EXPS[f.exp]; return !e || e.status !== 'annulee'; };
    (L.vend || []).forEach(function (V) {
      var v = { V: V, given: +V.q || 0, sold: 0, gross: 0, com: 0, lost: 0, back: 0, billed: 0, paid: 0, rows: [], comPaid: 0, fpend: 0, fset: 0, fpl: [], av: 0, avTot: 0 };
      (L.ventes || []).forEach(function (x) {
        if (x.v !== V.id) return; var s = SALES[x.id]; if (s && s.status === 'annulee') return;
        var tot = s ? +s.total || 0 : +x.total || 0, pd = s && s.pay && s.pay !== 'credit' ? tot : (PAYS[x.id] || []).reduce(function (t, p) { return t + (+p.amount || 0); }, 0);
        v.sold += +x.q || 0; v.gross += +x.gross || 0; v.com += V.garde === false ? 0 : +x.com || 0; v.billed += tot; v.paid += Math.min(tot, pd); v.rows.push({ x: x, s: s, left: Math.max(0, tot - pd) });
      });
      (L.pertes || []).forEach(function (x) { if (x.v !== V.id) return; if (x.k === 'retour') v.back += +x.q || 0; else v.lost += +x.q || 0; });
      (L.frais || []).forEach(function (f) { if (f.k === 'commission' && f.v === V.id && live(f)) v.comPaid += +f.m || 0; if (f.pv === V.id) { if (f.pend) { v.fpend += +f.m || 0; v.fpl.push(f); } else if (live(f)) v.fset += +f.m || 0; } });
      v.comCost = V.garde === false ? Math.round(v.sold * (+V.com || 0)) : v.com;
      v.comDue = V.garde === false ? Math.max(0, v.comCost - v.comPaid) : 0;
      /* Avance : argent remis avant de dire ses ventes (paiement sans facture) ; elle paie ses prochaines ventes. */
      (L.avances || []).forEach(function (x) { if (x.v !== V.id) return; v.avTot += +x.m || 0; v.av += Math.max(0, (+x.m || 0) - (+x.used || 0)); });
      /* Frais payés par le vendeur avec l'argent des ventes (« à sa charge ») : retirés de ce qu'il doit ; plus qu'il ne doit = on lui doit (frais payés de sa poche). */
      /* Tout l'argent qu'il a remis, sans ses frais (Cheikh, 24/12/2026 : « le total des remis doit être affiché », v972). */
      v.remis = Math.max(0, Math.round(v.paid + v.av - v.fset)); v.net = Math.round(v.billed - v.fset - v.fpend);
      var net = v.billed - v.paid - v.fpend; v.left = r3(v.given - v.sold - v.lost - v.back);
      /* Tout est vendu (v970) : une avance qui reste ne paiera plus de vente de ce chargement, c'est de l'argent en sa faveur (même calcul que la facture du chargement). */
      if (v.sold > 0 && v.left <= 1e-6 && v.av) { net -= v.av; v.av = 0; } v.owes = Math.max(0, Math.round(net)); v.adv = Math.max(0, Math.round(-net)); v.due = Math.max(0, Math.round(v.billed - v.paid));
      r.given += v.given; r.sold += v.sold; r.gross += v.gross; r.com += v.comCost; r.lost += v.lost; r.back += v.back; r.left += v.left; r.owes += v.owes; r.comDue += v.comDue; r.adv = (r.adv || 0) + v.adv; r.av = (r.av || 0) + v.av; r.V.push(v);
    });
    (L.frais || []).forEach(function (f) { if (f.k === 'commission') return; var ok = live(f), e = EXPS[f.exp], m = e && e.amount != null ? +e.amount || 0 : +f.m || 0; r.F.push({ f: f, ok: ok, m: m }); if (ok) r.frais += m; });
    r.V.forEach(function (v) { v.rows = window.SU_NEUF(v.rows, function (o) { return o.x.d; }); }); r.F = window.SU_NEUF(r.F, function (o) { return o.f.d; }); /* la plus récente en haut (v1003) */
    r.given = r3(r.given); r.sold = r3(r.sold); r.left = r3(r.left); r.notGiven = r3(r.q - r.given);
    r.benef = Math.round(r.gross - r.com - r.frais);
    return r;
  }

  /* ===== La liste des chargements ===== */
  window.SU_VIEWS.chargements = function (arg) {
    var a = A(); listen();
    if (arg) return detail(arg);
    var f = 'cours', ed = canW(), esc = a.esc, fmt = a.fmt;
    a.shell('chargements', '<div class="stack"><div class="head"><div><h1>Chargements</h1><div class="muted">La récolte envoyée chez les vendeurs, au Sénégal ou ailleurs : ce qui est vendu, ce qui reste chez chacun, l\'argent à recevoir, les frais et le bénéfice. Chaque vente est une facture Saloum Agro, chaque frais une dépense : tout est compté avec le reste de Saloum Agro.</div></div>' +
      (ed ? '<button class="btn" id="chN">+ Nouveau chargement</button>' : '') + '</div>' +
      '<div class="grid4" id="chK"></div>' +
      '<div class="chips" id="chF"><button type="button" class="chip on" data-f="cours">En cours</button><button type="button" class="chip" data-f="fini">Terminés</button><button type="button" class="chip" data-f="tous">Tous</button></div>' +
      '<div class="card"><div class="card-h"><span>Chargements</span></div><div class="list" id="chL"><div class="empty">Chargement…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Chez chaque vendeur</span></div><div class="list" id="chV"></div></div>' +
      '<div class="card"><div class="card-h"><span>Par destination et par produit</span></div><div class="list" id="chD"></div></div></div>');
    var $ = function (id) { return document.getElementById(id); };
    if ($('chN')) $('chN').onclick = function () { newSheet(); };
    $('chF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; [].forEach.call($('chF').children, function (c) { c.classList.toggle('on', c === b); }); draw(); };
    var OUT = {}; ['chK', 'chL', 'chV', 'chD'].forEach(function (k) { Object.defineProperty(OUT, k, { set: function (h) { put($(k), h); } }); });
    draw = function () {
      if (!$('chL')) return;
      if (ERR) { OUT.chL = '<div class="empty">' + esc(ERR) + '</div>'; return; }
      if (!LOTS) return;
      var all = LOTS.map(function (L) { return { L: L, c: calc(L) }; }), cur = all.filter(function (x) { return x.L.status !== 'fini'; });
      var sum = function (l, k) { return l.reduce(function (t, x) { return t + (x.c[k] || 0); }, 0); };
      OUT.chK = '<div class="card kpi"><div class="t">Chargements en cours</div><div class="v">' + cur.length + '</div></div>' +
        '<div class="card kpi"><div class="t">Argent chez les vendeurs</div><div class="v' + (sum(cur, 'owes') ? ' warn' : '') + '">' + fmt(sum(cur, 'owes')) + ' F</div></div>' +
        '<div class="card kpi"><div class="t">Ventes (en cours)</div><div class="v">' + fmt(sum(cur, 'gross')) + ' F</div></div>' +
        '<div class="card kpi"><div class="t">Bénéfice (en cours)</div><div class="v">' + fmt(sum(cur, 'benef')) + ' F</div></div>';
      /* Chaque case du haut a son propre détail (le propriétaire, 19/12/2026, vidéo : « Chargements en cours » ne montrait qu'une ligne « 102 sacs »). */
      var kk = $('chK').querySelectorAll('.kpi');
      kk[0].onclick = function () { kLots(cur); }; kk[1].onclick = function () { kOwes(cur); }; kk[2].onclick = function () { kSales(cur); }; kk[3].onclick = function () { kBenef(cur); };
      var l = all.filter(function (x) { return f === 'tous' || (f === 'fini' ? x.L.status === 'fini' : x.L.status !== 'fini'); });
      OUT.chL = l.length ? l.map(function (x) {
        var L = x.L, c = x.c;
        return '<a class="item" href="#/chargements/' + esc(L.id) + '"><div class="grow"><b>' + esc(L.pname || 'Produit') + ' → ' + esc(L.dest || '—') + '</b><div class="small muted">' + frD(L.day) + ' · envoyés ' + qn(L, c.q) + ' · vendus ' + a.qty(c.sold) + (c.left > 0 ? ' · chez les vendeurs ' + a.qty(c.left) : '') + (c.notGiven > 0 ? ' · pas encore donnés ' + a.qty(c.notGiven) : '') + (L.aband ? ' · <b style="color:var(--rouge)">abandonné</b>' : '') + '</div>' +
          '<div class="small muted">' + (L.vend || []).map(function (V) { return esc(V.name); }).join(', ') + '</div></div>' +
          '<div style="text-align:right"><b>' + fmt(c.benef) + ' F</b><div class="small muted">bénéfice</div>' + (c.owes ? '<div class="small" style="color:var(--rouge)">doivent ' + fmt(c.owes) + ' F</div>' : '') + '</div></a>';
      }).join('') : '<div class="empty">' + (f === 'cours' ? 'Aucun chargement en cours.' + (ed ? ' Touchez « + Nouveau chargement ».' : '') : 'Aucun chargement.') + '</div>';
      /* Chez chaque vendeur : tous ses chargements en cours, ce qu'il a encore et ce qu'il doit. */
      var byV = {};
      cur.forEach(function (x) { x.c.V.forEach(function (v) { var k = v.V.key || v.V.name; var o = byV[k] = byV[k] || { name: v.V.name, tel: v.V.tel, owes: 0, comDue: 0, left: {}, sold: 0, av: 0 }; o.owes += v.owes; o.comDue += v.comDue; o.av += v.av; if (v.left > 0) o.left[un(x.L, 2)] = r3((o.left[un(x.L, 2)] || 0) + v.left); }); });
      var vl = Object.keys(byV).map(function (k) { return byV[k]; }).filter(function (o) { return o.owes || o.comDue || o.av || Object.keys(o.left).length; }).sort(function (x, y) { return y.owes - x.owes; });
      OUT.chV = vl.length ? vl.map(function (o) {
        return '<div class="item"><div class="grow"><b>' + esc(o.name) + '</b><div class="small muted">' + (Object.keys(o.left).length ? 'Il a encore ' + Object.keys(o.left).map(function (u) { return a.qty(o.left[u]) + ' ' + esc(u); }).join(', ') : 'Tout est vendu') + (o.comDue ? ' · on lui doit sa commission ' + fmt(o.comDue) + ' F' : '') + (o.av ? ' · avance ' + fmt(o.av) + ' F (ventes pas encore dites)' : '') + '</div></div>' +
          '<div style="text-align:right">' + (o.owes ? '<b style="color:var(--rouge)">doit ' + fmt(o.owes) + ' F</b>' : '<span class="small muted">a tout remis</span>') + '</div></div>';
      }).join('') : '<div class="empty">Personne n\'a de sacs ni d\'argent en ce moment.</div>';
      /* Par destination et par produit (tous les chargements) : vendus, prix moyen, bénéfice. */
      var by = function (key) { var m = {}; all.forEach(function (x) { if (x.L.aband) return; var k = key(x.L), o = m[k] = m[k] || { k: k, sold: 0, gross: 0, benef: 0, n: 0, u: un(x.L, 2) }; o.sold += x.c.sold; o.gross += x.c.gross; o.benef += x.c.benef; o.n++; }); return Object.keys(m).map(function (k) { return m[k]; }).sort(function (x, y) { return y.gross - x.gross; }); };
      var row = function (o, pre) { return '<div class="item"><div class="grow"><b>' + pre + esc(o.k) + '</b><div class="small muted">' + o.n + ' chargement' + (o.n > 1 ? 's' : '') + ' · vendus ' + a.qty(r3(o.sold)) + ' ' + esc(o.u) + (o.sold ? ' · prix moyen ' + fmt(o.gross / o.sold) + ' F' : '') + '</div></div><div style="text-align:right"><b>' + fmt(o.benef) + ' F</b><div class="small muted">bénéfice</div></div></div>'; };
      /* Le détail « Récoltes et stock, par culture » est seulement dans Notre production (le propriétaire, 19/12/2026, v913) ; « Remettre le stock juste » y ouvre cette page (SU_LOTSYNC). */
      /* Ouvert depuis Notre production ou la page du produit (« Remettre le stock juste ») : la fenêtre s'ouvre dès que tout est lu. */
      var fl = ''; try { fl = sessionStorage.getItem('su_lotsync') || ''; } catch (e) {}
      if (fl && LOTS && SOK && PRODS.length && STK !== null) { try { sessionStorage.removeItem('su_lotsync'); } catch (e) {} if (STK === true) syncSheet(fl); else a.toast('Le relais n\'est pas encore prêt : réessayez dans un instant.'); }
      OUT.chD = all.length ? by(function (L) { return L.dest || '—'; }).map(function (o) { return row(o, '📍 '); }).join('') + by(function (L) { return L.pname || 'Produit'; }).map(function (o) { return row(o, '🌱 '); }).join('') : '<div class="empty">Rien pour le moment.</div>';
    };
    draw();
  };

  /* ===== Détail des 4 cases du haut de la liste (19/12/2026) ===== */
  function kSheet(title, val, body) {
    var a = A();
    a.sheet('<h2>' + a.esc(title) + '</h2><div class="card kpi"><div class="t">' + a.esc(title) + '</div><div class="v">' + val + '</div></div>' + body, function (el, close) {
      el.onclick = function (e) {
        var t = e.target.closest('[data-lot],[data-sale]'); if (!t) return; e.preventDefault();
        if (t.dataset.sale) { var s = SALES[t.dataset.sale]; if (s && window.SU_FIND && window.SU_FIND.saleSheet) window.SU_FIND.saleSheet(s); return; }
        close(); location.hash = '#/chargements/' + t.dataset.lot;
      };
    });
  }
  function kHead(L) { return '<a class="item" href="#" data-lot="' + A().esc(L.id) + '" style="background:var(--fond)"><div class="grow"><b>' + A().esc(L.pname || 'Produit') + ' → ' + A().esc(L.dest || '—') + '</b><div class="small muted">Chargement du ' + frD(L.day) + ' · ouvrir ›</div></div></a>'; }
  function kLots(cur) {
    var a = A(), esc = a.esc, fmt = a.fmt, P = {};
    cur.forEach(function (x) { var o = P[x.L.pid] = P[x.L.pid] || { L: x.L, left: 0, ng: 0 }; o.left = r3(o.left + Math.max(0, x.c.left)); o.ng = r3(o.ng + Math.max(0, x.c.notGiven)); });
    var out = Object.keys(P).map(function (k) { var o = P[k]; return o.left + o.ng > 0 ? '<div class="small">• <b>' + esc(o.L.pname || 'Produit') + '</b> : ' + qn(o.L, r3(o.left + o.ng)) + ' pas encore vendus (chez les vendeurs ' + a.qty(o.left) + (o.ng ? ' · pas encore donnés à un vendeur ' + a.qty(o.ng) : '') + ')</div>' : ''; }).join('');
    kSheet('Chargements en cours', cur.length, (out ? '<div class="note" style="margin-top:10px">' + out + '</div>' : '') + (cur.length ? '<div class="card list" style="margin-top:10px">' + cur.map(function (x) {
      var L = x.L, c = x.c;
      return '<a class="item" href="#" data-lot="' + esc(L.id) + '"><div class="grow"><b>' + esc(L.pname || 'Produit') + ' → ' + esc(L.dest || '—') + '</b><div class="small muted">' + frD(L.day) + ' · envoyés ' + qn(L, c.q) + ' · vendus ' + a.qty(c.sold) + (c.left > 0 ? ' · chez les vendeurs ' + a.qty(c.left) : '') + (c.notGiven > 0 ? ' · <b>pas encore donnés ' + a.qty(c.notGiven) + '</b>' : '') + '</div>' +
        '<div class="small muted">' + c.V.map(function (v) { return esc(v.V.name) + ' : reçu ' + a.qty(v.given) + ', il lui reste ' + a.qty(v.left); }).join(' · ') + '</div></div><div style="text-align:right"><b>' + fmt(c.benef) + ' F</b><div class="small muted">bénéfice</div></div></a>';
    }).join('') + '</div><div class="small muted">Touchez un chargement pour l\'ouvrir.</div>' : '<div class="empty">Aucun chargement en cours.</div>'));
  }
  function kOwes(cur, title, one) {
    /* « Avances reçues » compte les avances, pas ce qui est dû (19/12/2026, photo : le détail disait 0 F avec une avance de 264 600 F). */
    var a = A(), esc = a.esc, fmt = a.fmt, tot = 0, h = '', isAv = String(title || '').indexOf('Avances') === 0;
    cur.forEach(function (x) {
      var L = x.L, rows = x.c.V.filter(function (v) { return v.owes || v.adv || v.av; }); if (!rows.length) return;
      h += (one ? '' : kHead(L)) + rows.map(function (v) {
        tot += isAv ? v.av : v.owes;
        return '<div class="item" style="display:block"><div class="row" style="justify-content:space-between;gap:8px"><b>' + esc(v.V.name) + '</b>' + (v.owes ? '<b style="color:var(--rouge);white-space:nowrap">doit ' + fmt(v.owes) + ' F</b>' : '<span class="small muted">ne doit rien</span>') + '</div>' +
          v.rows.filter(function (r) { return r.left > 0; }).map(function (r) { return '<div class="small">• ' + frD(r.x.d) + ' · <a href="#" data-sale="' + esc(r.x.id) + '">' + esc(r.x.no || 'facture') + '</a> : reste ' + fmt(r.left) + ' F</div>'; }).join('') +
          (v.fpend ? '<div class="small muted">− frais à sa charge ' + fmt(v.fpend) + ' F (déjà retirés)</div>' : '') + (v.av ? '<div class="small" style="color:var(--vert)">Avance remise : ' + fmt(v.av) + ' F (ventes pas encore dites)</div>' : '') + (v.adv ? '<div class="small" style="color:var(--rouge)">On lui doit ' + fmt(v.adv) + ' F (argent remis et frais payés, plus que ce qu\'il devait)</div>' : '') + '</div>';
      }).join('');
    });
    kSheet(title || 'Argent chez les vendeurs', fmt(tot) + ' F', (isAv && tot ? '<div class="note small" style="margin-top:10px">Argent déjà remis par le vendeur avant de dire combien il a vendu et à quel prix. Il est déjà dans la caisse ; à sa prochaine « A vendu », cette avance paie la facture toute seule.</div>' : '') + (h ? '<div class="card list" style="margin-top:10px">' + h + '</div>' : '<div class="note" style="margin-top:10px">Personne ne doit d\'argent : toutes les ventes notées sur les chargements en cours sont payées. Ce chiffre monte à chaque « A vendu » et baisse quand le vendeur remet l\'argent.</div>'));
  }
  function kSales(cur, title, one) {
    var a = A(), esc = a.esc, fmt = a.fmt, tot = 0, h = '';
    cur.forEach(function (x) {
      var L = x.L, rows = []; x.c.V.forEach(function (v) { v.rows.forEach(function (r) { rows.push({ v: v, r: r }); }); }); if (!rows.length) return;
      rows.sort(function (p, q) { return String(q.r.x.d || '').localeCompare(String(p.r.x.d || '')); });
      h += (one ? '' : kHead(L)) + rows.map(function (o) { var X = o.r.x; tot += +X.gross || 0; return '<div class="item"><div class="grow">' + frD(X.d) + ' · ' + esc(o.v.V.name) + '<div class="small muted">' + (X.px || []).map(pxT).join(' + ') + ' · <a href="#" data-sale="' + esc(X.id) + '">' + esc(X.no || 'facture') + '</a>' + (o.r.left ? ' · reste ' + fmt(o.r.left) + ' F' : ' · payée') + '</div></div><b style="white-space:nowrap">' + fmt(X.gross) + ' F</b></div>'; }).join('');
    });
    kSheet(title || 'Ventes (en cours)', fmt(tot) + ' F', h ? '<div class="card list" style="margin-top:10px">' + h + '</div>' : '<div class="note" style="margin-top:10px">Aucune vente notée sur les chargements en cours. Une vente se note avec « A vendu » sur la page du chargement ; une vente déjà facturée se relie avec « Relier les factures déjà faites ».</div>');
  }
  /* D'où vient chaque frais, et deux frais qui se ressemblent (même montant, ou même sorte dont un relié depuis Dépenses) : à vérifier, pour ne rien compter deux fois. */
  function fSrc(F, L) { var PV = F.pv ? fnd(L.vend || [], function (y) { return y.id === F.pv; }) : null; return F.link ? 'relié depuis Dépenses' : PV ? (F.pend ? 'à la charge de ' + (PV.name || 'son vendeur') + ', compté quand il remet l\'argent' : 'payé par ' + (PV.name || 'son vendeur') + ' avec l\'argent des ventes') : 'noté avec le chargement'; }
  function dupF(c, L, onPage) {
    var a = A(), esc = a.esc, fmt = a.fmt, ok = c.F.filter(function (o) { return o.ok; }), out = [];
    for (var i = 0; i < ok.length; i++) for (var j = i + 1; j < ok.length; j++) {
      var p = ok[i], q = ok[j];
      if ((p.m > 0 && p.m === q.m) || (p.f.k && p.f.k !== 'autre' && p.f.k === q.f.k && (p.f.link || q.f.link))) out.push('« ' + esc(p.f.label || 'Frais') + ' » ' + fmt(p.m) + ' F (' + esc(fSrc(p.f, L)) + ') et « ' + esc(q.f.label || 'Frais') + ' » ' + fmt(q.m) + ' F (' + esc(fSrc(q.f, L)) + ')');
    }
    return out.length ? '<div class="note small" style="border-left:4px solid var(--rouge);margin-top:10px"><b>À vérifier :</b> ' + out.slice(0, 4).join(' ; ') + '. Si c\'est la même dépense, elle est comptée deux fois : ' + (onPage ? 'touchez « Retirer du chargement » sous celle qui est en trop' : 'sur la page du chargement, touchez « Retirer du chargement » sous celle qui est en trop') + ' (la dépense reste dans Dépenses).</div>' : '';
  }
  function kBenef(cur, title, one, fr) {
    var a = A(), esc = a.esc, fmt = a.fmt, tot = 0, h = '', dw = '';
    cur.forEach(function (x) {
      var L = x.L, c = x.c; tot += fr ? c.frais : c.benef; dw += dupF(c, L, false);
      h += (one ? '' : kHead(L)) + '<div class="item"><div class="grow">Ventes (' + qn(L, c.sold) + ')<div class="small muted">' + c.V.filter(function (v) { return v.sold; }).map(function (v) { return esc(v.V.name) + ' : ' + a.qty(r3(v.sold)) + ' vendus, ' + fmt(v.gross) + ' F'; }).join(' · ') + '</div></div><b>' + fmt(c.gross) + ' F</b></div>' +
        '<div class="item"><div class="grow">Commissions des vendeurs<div class="small muted">' + (c.com ? 'retirées des ventes' : '0 F sur ces ventes (une commission déjà notée dans Dépenses se compte dans les frais)') + '</div></div><span>− ' + fmt(c.com) + ' F</span></div>' +
        c.F.filter(function (o) { return o.ok; }).map(function (o) { return '<div class="item"><div class="grow">' + esc(o.f.label || 'Frais') + '<div class="small muted">' + esc(o.f.txt || '') + (o.f.d ? ' · ' + frD(o.f.d) : '') + ' · ' + esc(fSrc(o.f, L)) + '</div></div><span style="white-space:nowrap">− ' + fmt(o.m) + ' F</span></div>'; }).join('') +
        (c.frais ? '<div class="item"><div class="grow small muted">Total des frais</div><span class="small" style="white-space:nowrap">− ' + fmt(c.frais) + ' F</span></div>' : '<div class="item"><div class="grow small muted">Aucun frais compté dans ce chargement.</div></div>') +
        '<div class="item"><div class="grow"><b>Bénéfice ' + (one ? 'à ce jour' : 'de ce chargement') + '</b><div class="small muted">' + fmt(c.gross) + ' − ' + fmt(c.com) + ' − ' + fmt(c.frais) + '</div></div><b' + (c.benef < 0 ? ' style="color:var(--rouge)"' : '') + '>' + fmt(c.benef) + ' F</b></div>' +
        (c.left + c.notGiven > 0 ? '<div class="item"><div class="grow small muted">Pas encore vendus : ' + qn(L, r3(c.left + Math.max(0, c.notGiven))) + ' ; leur vente s\'ajoutera au bénéfice.</div></div>' : '');
    });
    kSheet(title || 'Bénéfice (en cours)', fmt(tot) + ' F', dw + (!fr && tot < 0 ? '<div class="note" style="margin-top:10px">En moins pour l\'instant : les frais sont déjà payés, mais les ventes ne sont pas encore notées. Le bénéfice remonte à chaque vente (« A vendu » ou « Relier les factures déjà faites »).</div>' : '') + (h ? '<div class="card list" style="margin-top:10px">' + h + '</div>' : '<div class="empty">Aucun chargement en cours.</div>'));
  }
  /* Les cases de quantités d'un chargement : chaque vendeur, ce qu'il a reçu, vendu (avec ses factures), perdu, rendu et ce qui lui reste. */
  function kQty(L, c, title, val) {
    var a = A(), esc = a.esc, fmt = a.fmt;
    kSheet(title, esc(val), (stkTxt(L) ? '<div class="note small" style="margin-top:10px">' + esc(stkTxt(L)) + '</div>' : '') + '<div class="card list" style="margin-top:10px">' +
      '<div class="item"><div class="grow">Envoyés sur ce chargement</div><b>' + qn(L, c.q) + '</b></div>' +
      c.V.map(function (v) { return '<div class="item" style="display:block"><div class="row" style="justify-content:space-between;gap:8px"><b>' + esc(v.V.name) + '</b><b style="white-space:nowrap">il lui reste ' + qn(L, v.left) + '</b></div><div class="small muted">Reçu ' + qn(L, v.given) + ' · vendu ' + a.qty(r3(v.sold)) + (v.lost ? ' · perdu ' + a.qty(v.lost) : '') + (v.back ? ' · revenu chez nous ' + a.qty(v.back) : '') + '</div>' +
        v.rows.map(function (r) { var x = r.x; return '<div class="small">• ' + frD(x.d) + ' : ' + a.qty(x.q) + ' vendus · ' + fmt(x.gross) + ' F · <a href="#" data-sale="' + esc(x.id) + '">' + esc(x.no || 'facture') + '</a></div>'; }).join('') + '</div>'; }).join('') +
      (c.notGiven > 0 ? '<div class="item"><div class="grow">Pas encore donnés à un vendeur</div><b>' + qn(L, c.notGiven) + '</b></div>' : '') +
      '<div class="item"><div class="grow small muted">Vendus en tout ' + a.qty(c.sold) + (c.lost ? ' · perdus ' + a.qty(c.lost) : '') + (c.back ? ' · revenus ' + a.qty(c.back) : '') + ' · encore chez les vendeurs ' + a.qty(c.left) + '</div></div></div>');
  }

  /* ===== La page d'un chargement ===== */
  function detail(id) {
    var a = A(), esc = a.esc, fmt = a.fmt, ed = canW();
    a.shell('chargements', '<div class="stack" id="ldR"><div class="empty">Chargement…</div></div>');
    draw = function () {
      var root = document.getElementById('ldR'); if (!root) return;
      if (ERR) { put(root, '<div class="empty">' + esc(ERR) + '</div>'); return; }
      if (!LOTS) return;
      var L = fnd(LOTS, function (x) { return x.id === id; }); if (!L) { put(root, '<div class="empty">Ce chargement n\'existe pas.</div>'); return; }
      var c = calc(L), done = L.status === 'fini', bare = !done && !(L.ventes || []).some(function (x) { var s = SALES[x.id]; return !(s && s.status === 'annulee'); }) && !(L.avances || []).length && !(L.frais || []).some(function (f) { return f.pend; });
      var k = function (t, v, cls) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + v + '</div></div>'; };
      var HT = '<div class="head"><div><h1>' + esc(L.pname || 'Produit') + ' → ' + esc(L.dest || '—') + '</h1><div class="muted">Chargement du ' + frD(L.day) + (L.cultureName ? ' · culture ' + esc(L.cultureName) : '') + (L.byName ? ' · noté par ' + esc(L.byName) : '') + (L.aband ? ' · abandonné' : done ? ' · terminé' : '') + '</div></div>' +
        (ed ? '<div class="row" style="gap:8px;flex-wrap:wrap">' + (!done && c.notGiven > 0 ? '<button class="btn" id="ldAV">+ Donner à un vendeur</button>' : '') + '<button class="btn ghost" id="ldEd">Modifier le chargement</button>' + (bare ? '<button class="btn ghost btn-retirer" id="ldAb">Abandonner ce chargement</button>' : '') + '<button class="btn ghost" id="ldEnd">' + (done ? 'Rouvrir le chargement' : 'Terminer le chargement') + '</button></div>' : '') + '</div>' +
        (L.aband ? '<div class="card" style="border-left:4px solid var(--rouge)"><b>Chargement abandonné</b><div class="small muted">Le ' + frD(day(new Date(+L.abAt || Date.now()))) + (L.abByName ? ' par ' + esc(L.abByName) : '') + (L.abWhy ? ' : « ' + esc(L.abWhy) + ' »' : '') + '. Il ne compte plus nulle part ; les factures et les dépenses restent comme elles sont. « Rouvrir le chargement » le reprend.</div></div>' : '') +
        (stkTxt(L) ? '<div class="note small">' + esc(stkTxt(L)) + '</div>' : '') +
        '<div class="grid4">' + k('Envoyés', qn(L, c.q)) + k('Vendus', qn(L, c.sold)) + k('Chez les vendeurs', qn(L, c.left)) + (c.notGiven > 0 ? k('Pas encore donnés', qn(L, c.notGiven)) : '') + (c.lost + c.back > 0 ? k('Perdus ou revenus', qn(L, c.lost + c.back)) : '') +
        (c.frais ? k('Frais du chargement', fmt(c.frais) + ' F') : '') + k('Bénéfice à ce jour', fmt(c.benef) + ' F', c.benef < 0 ? 'warn' : '') + k('Argent chez les vendeurs', fmt(c.owes) + ' F', c.owes ? 'warn' : '') + (c.av ? k('Avances reçues (ventes pas encore dites)', fmt(c.av) + ' F') : '') + '</div>' +
        /* « Relier » : seulement pour un chargement coché « déjà vendu », tant que ses factures ou ses dépenses ne sont pas reliées ; plus sur les autres chargements
           (le propriétaire, 24/12/2026 : « une fois réglé, on n'en a plus besoin, même les touches Relier on peut les supprimer », v970). */
        (ed && L.old && (!liveV(L).length || !(L.frais || []).some(function (f) { return f.link; })) ? '<div class="card" style="border-left:4px solid var(--vert)"><b>Chargement déjà vendu</b><div class="small muted">Reliez ses factures et ses dépenses déjà notées dans le logiciel : rien n\'est refait, rien n\'est compté deux fois.</div><div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">' + (!liveV(L).length ? '<button class="btn" id="ldLS2">Relier les factures déjà faites</button>' : '') + '<button class="btn' + (!liveV(L).length ? ' ghost' : '') + '" id="ldLE2">Relier les dépenses déjà notées</button></div></div>' : '') +
        '<div class="card"><div class="card-h"><span>Vendeurs</span>' + (ed ? '<span class="row" style="gap:6px;flex-wrap:wrap">' + (!done && c.notGiven > 0 ? '<button class="btn ghost" id="ldAV2">+ Ajouter un vendeur</button>' : '') + '</span>' : '') + '</div><div class="list">' +
        (c.V.length ? c.V.map(function (v, i) {
          var V = v.V;
          return '<div class="item" style="display:block"><div class="row" style="justify-content:space-between;gap:8px"><div><b>' + esc(V.name) + '</b> <span class="small muted">' + esc(V.tel || '') + ' · commission ' + fmt(V.com || 0) + ' F par ' + esc(un(L, 1)) + (V.garde === false ? ' (payée à part)' : ' (il la garde)') + '</span></div>' +
            (v.owes ? '<b style="color:var(--rouge);white-space:nowrap">doit ' + fmt(v.owes) + ' F</b>' : v.sold ? '<span class="small muted">a tout remis</span>' : '') + '</div>' +
            '<div class="small muted">Reçu ' + qn(L, v.given) + ' · vendu ' + a.qty(r3(v.sold)) + (v.lost ? ' · perdu ' + a.qty(v.lost) : '') + (v.back ? ' · revenu ' + a.qty(v.back) : '') + ' · <b>il lui reste ' + qn(L, v.left) + '</b></div>' +
            v.rows.map(function (r) { var x = r.x; return '<div class="small">• ' + frD(x.d) + ' : ' + (x.px || []).map(pxT).join(' + ') + ' = ' + fmt(x.gross) + ' F' + (x.com ? ' − commission ' + fmt(x.com) + ' F' : '') + ' · <a href="#" data-sale="' + esc(x.id) + '">' + esc(x.no || 'facture') + '</a>' + (r.left ? '' : ' · payée') + '</div>'; }).join('') +
            (v.fpend ? '<div class="small">Frais à sa charge : <b>' + fmt(v.fpend) + ' F</b> (' + esc(v.fpl.map(function (f) { return f.label || ''; }).join(', ')) + ') : il les paie avec l\'argent des ventes, déjà retirés de ce qu\'il doit ; notés dans Dépenses quand il remet l\'argent.</div>' : '') +
            (v.fset ? '<div class="small muted">Frais déjà payés par lui avec l\'argent des ventes : ' + fmt(v.fset) + ' F</div>' : '') +
            (v.av ? '<div class="small" style="color:var(--vert)">Avance : <b>' + fmt(v.av) + ' F</b> remis avant de dire ce qu\'il a vendu ; elle paiera ses prochaines ventes (« A vendu »).</div>' : '') +
            (v.remis ? '<div class="small">Total remis : <b>' + fmt(v.remis) + ' F</b>' + (v.sold && v.net > 0 ? ' sur ' + fmt(v.net) + ' F à remettre' : '') + '</div>' : '') +
            (v.adv ? '<div class="small" style="color:var(--rouge)">On lui doit ' + fmt(v.adv) + ' F : ' + (v.net > 0 && v.remis > v.net ? 'il devait remettre ' + fmt(v.net) + ' F, il a remis ' + fmt(v.remis) + ' F.' : 'l\'argent remis et les frais qu\'il a payés dépassent ce qu\'il devait remettre.') + '</div>' : '') +
            (v.comDue ? '<div class="small" style="color:var(--rouge)">On lui doit sa commission : ' + fmt(v.comDue) + ' F</div>' : '') +
            (ed ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">' + (!done && v.left > 0 ? '<button class="btn" data-sell="' + i + '">A vendu</button>' : '') + (v.owes || (v.fpend && v.due) || !done ? '<button class="btn ghost" data-pay="' + i + '">A remis l\'argent</button>' : '') +
              (!done && v.left > 0 ? '<button class="btn ghost" data-loss="' + i + '">Perdus ou revenus</button>' : '') + (!done && c.notGiven > 0 ? '<button class="btn ghost" data-more="' + i + '">+ ' + esc(un(L, 2)) + '</button>' : '') + (v.comDue ? '<button class="btn ghost" data-com="' + i + '">Payer sa commission</button>' : '') + '<button class="btn ghost" data-rest="' + i + '">Il lui reste…</button><button class="btn ghost" data-ved="' + i + '">Modifier</button>' + (v.sold || v.avTot ? '<button class="btn ghost" data-bill="' + i + '">Facture du chargement</button>' : '') + (done && (v.sold || v.avTot) ? '<button class="btn ghost" data-bils="' + i + '">Renvoyer la facture</button>' : '') + '</div>' : '') +
            (function () { var x = fnd(L.fac, function (y) { return y.v === V.id; }); return x ? '<div class="small muted" style="margin-top:4px">Facture du chargement envoyée sur WhatsApp le ' + frD(day(new Date(+x.at))) + '</div>' : ''; })() + '</div>';
        }).join('') : '<div class="empty">Aucun vendeur pour le moment.' + (ed ? ' Touchez « + Donner à un vendeur ».' : '') + '</div>') + '</div></div>' +
        '<div class="card"><div class="card-h"><span>Ventes, frais et bénéfice</span>' + (ed ? '<span class="row" style="gap:6px;flex-wrap:wrap"><button class="btn ghost" id="ldFr">+ Autre frais</button></span>' : '') + '</div>' + dupF(c, L, ed) + '<div class="list">' +
        '<div class="item"><div class="grow">Ventes (' + qn(L, c.sold) + ')</div><b>' + fmt(c.gross) + ' F</b></div>' +
        c.F.map(function (x) { var F = x.f, PV = F.pv ? fnd(L.vend, function (y) { return y.id === F.pv; }) : null; return '<div class="item"' + (x.ok ? '' : ' style="text-decoration:line-through;opacity:.6"') + '><div class="grow">' + esc(F.label) + '<div class="small muted">' + esc(F.txt || '') + (F.d ? ' · ' + frD(F.d) : '') + (PV ? ' · payé par ' + esc(PV.name) + ' avec l\'argent des ventes' + (F.pend ? ' (compté quand il remet l\'argent)' : '') : '') + (x.ok ? '' : ' · dépense annulée') + expLink(F) + '</div>' + (ed && x.ok && F.id ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px"><button class="btn ghost" data-fed="' + esc(F.id) + '">Modifier</button>' + (F.pend ? '<button class="btn ghost" data-setl="' + esc(F.id) + '">Payé par nous finalement</button>' : '') +
          (canPv(F) && !joinTo(L, F) && (L.vend || []).length ? '<button class="btn ghost" data-fpv="' + esc(F.id) + '">Payé par ' + esc(L.vend.length === 1 ? L.vend[0].name : 'un vendeur') + ' finalement</button>' : '') +
          (function () { var T = joinTo(L, F); return T ? '<button class="btn ghost" data-fjo="' + esc(F.id) + '">Réunir avec ' + esc(T.label || 'Frais') + ' ' + fmt(T.m) + ' F</button>' : ''; })() + '</div>' : '') + (ed && F.link && F.exp ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px"><span class="small muted">relié depuis Dépenses</span><button class="btn ghost btn-retirer" data-funl="' + esc(F.exp) + '">Retirer du chargement</button></div>' : '') + '</div><span style="white-space:nowrap">− ' + fmt(x.m) + ' F</span></div>'; }).join('') +
        (c.frais ? (function () { var ok = c.F.filter(function (o) { return o.ok; }), pv = ok.reduce(function (t, o) { return t + (o.f.pv ? o.m : 0); }, 0); return '<div class="item" style="background:var(--fond)"><div class="grow"><b>Total des frais</b><div class="small muted">' + ok.length + ' frais' + (pv ? ' · dont ' + fmt(pv) + ' F payés par le vendeur avec l\'argent des ventes' : '') + '</div></div><b style="white-space:nowrap">− ' + fmt(c.frais) + ' F</b></div>'; })() : '') +
        (c.com ? '<div class="item"><div class="grow">Commissions des vendeurs</div><span>− ' + fmt(c.com) + ' F</span></div>' : '') +
        '<div class="item"><div class="grow"><b>Bénéfice à ce jour</b><div class="small muted">' + fmt(c.gross) + ' − ' + fmt(c.frais) + (c.com ? ' − ' + fmt(c.com) : '') + '</div></div><b>' + fmt(c.benef) + ' F</b></div>' +
        (c.adv ? '<div class="item"><div class="grow">À rendre aux vendeurs<div class="small muted">argent remis et frais payés, plus que ce qu\'ils devaient remettre</div></div><b style="color:var(--rouge)">' + fmt(c.adv) + ' F</b></div>' : '') +
        (c.owes ? '<div class="item"><div class="grow">Argent encore chez les vendeurs</div><b style="color:var(--rouge)">' + fmt(c.owes) + ' F</b></div>' : '') +
        (c.av ? '<div class="item"><div class="grow">Avances déjà remises<div class="small muted">argent reçu avant de savoir ce qui est vendu : il paiera les prochaines ventes</div></div><b style="color:var(--vert)">' + fmt(c.av) + ' F</b></div>' : '') + '</div></div>' +
        ((L.pertes || []).length ? '<div class="card"><div class="card-h"><span>Perdus ou revenus</span></div><div class="list">' + window.SU_NEUF(L.pertes).map(function (x) { var V = fnd(L.vend, function (y) { return y.id === x.v; }) || {}; return '<div class="item"><div class="grow">' + qn(L, x.q) + ' ' + (x.k === 'retour' ? 'revenus chez nous' : 'perdus ou abîmés') + ' · ' + esc(V.name || '') + '<div class="small muted">' + frD(x.d) + (x.why ? ' · ' + esc(x.why) : '') + '</div></div></div>'; }).join('') + '</div></div>' : '');
      put(root, HT);
      /* Chaque case du haut du chargement a son propre détail (le propriétaire, 19/12/2026, photo : « Bénéfice à ce jour » montrait la carte du vendeur et le texte de ses touches). */
      root.querySelectorAll('.grid4 .kpi').forEach(function (kp) {
        var t = (kp.querySelector('.t') || {}).textContent || '', v = (kp.querySelector('.v') || {}).textContent || '', one = [{ L: L, c: c }];
        kp.onclick = t === 'Bénéfice à ce jour' ? function () { kBenef(one, t, true); } : t === 'Frais du chargement' ? function () { kBenef(one, t, true, true); } : (t === 'Argent chez les vendeurs' || t.indexOf('Avances') === 0) ? function () { kOwes(one, t, true); } : function () { kQty(L, c, t, v); };
      });
      var on = function (sel, f) { var el = root.querySelector(sel); if (el) el.onclick = f; };
      on('#ldAV', function () { vendSheet(L); }); on('#ldAV2', function () { vendSheet(L); });
      on('#ldFr', function () { fraisSheet(L); });
      on('#ldLS', function () { linkSale(L); }); on('#ldLS2', function () { linkSale(L); }); on('#ldLE', function () { linkExp(L); }); on('#ldLE2', function () { linkExp(L); });
      on('#ldEnd', function () { endLot(L, c); }); on('#ldEd', function () { editLot(L, c); }); on('#ldAb', function () { abLot(L); });
      root.onclick = function (e) {
        var t = e.target.closest('[data-sell],[data-pay],[data-loss],[data-more],[data-com],[data-rest],[data-ved],[data-sale],[data-setl],[data-fpv],[data-fjo],[data-fed],[data-exp],[data-funl],[data-bill],[data-bils]'); if (!t) return;
        if (t.dataset.bill) return billView(L, c.V[+t.dataset.bill].V);
        if (t.dataset.bils) { var bv = c.V[+t.dataset.bils].V; return a.ask('Envoyer de nouveau la facture du chargement à ' + bv.name + ' sur WhatsApp ?', 'Envoyer').then(function (ok) { if (ok) billSend(L, bv.id); }); }
        if (t.dataset.funl) return unlinkF(L, t.dataset.funl);
        if (t.dataset.exp) { e.preventDefault(); return expShow(t.dataset.exp); }
        if (t.dataset.setl) return setlSheet(L, t.dataset.setl);
        if (t.dataset.fpv) return pvSheet(L, t.dataset.fpv);
        if (t.dataset.fjo) return joinSheet(L, t.dataset.fjo);
        if (t.dataset.fed) return fEdit(L, t.dataset.fed);
        if (t.dataset.sale) { e.preventDefault(); var s = SALES[t.dataset.sale]; if (s && window.SU_FIND && window.SU_FIND.saleSheet) window.SU_FIND.saleSheet(s); return; }
        var v = c.V[+(t.dataset.sell || t.dataset.pay || t.dataset.loss || t.dataset.more || t.dataset.com || t.dataset.rest || t.dataset.ved)]; if (!v) return;
        if (t.dataset.rest) return restSheet(L, v, c); if (t.dataset.ved) return vEdit(L, v, c);
        if (t.dataset.sell) sellSheet(L, v); else if (t.dataset.pay) paySheet(L, v); else if (t.dataset.loss) lossSheet(L, v); else if (t.dataset.more) moreSheet(L, v, c); else if (t.dataset.com) comSheet(L, v);
      };
    };
    draw();
  }

  /* Retirer du chargement une dépense reliée par erreur ou comptée deux fois (19/12/2026) : seule la ligne du chargement part ; la dépense reste dans Dépenses, l'argent et le stock ne bougent pas. */
  function unlinkF(L, exp) {
    var a = A(), esc = a.esc, fmt = a.fmt, F = fnd(L.frais || [], function (f) { return f.link && f.exp === exp; }); if (!F) return;
    var E = EXPS[exp], m = E && E.amount != null ? +E.amount || 0 : +F.m || 0;
    a.sheet('<h2>Retirer du chargement</h2><div class="card"><b>' + esc(F.label || 'Frais') + ' · ' + fmt(m) + ' F</b><div class="small muted">' + esc(F.txt || '') + (F.d ? ' · ' + frD(F.d) : '') + '</div></div>' +
      '<div class="note small">Cette dépense ne comptera plus dans ce chargement : son bénéfice monte de ' + fmt(m) + ' F. Elle reste dans Dépenses, comme avant ; l\'argent et le stock ne bougent pas. Vous pourrez la relier de nouveau.</div><button class="btn full btn-retirer" id="uGo">Retirer du chargement</button>', function (el, close) {
      el.querySelector('#uGo').onclick = function () {
        var b = this; b.disabled = true;
        lotTx(L.id, function (X) { return { frais: (X.frais || []).filter(function (f) { return !(f.link && f.exp === exp); }) }; })
          .then(function () { close(); a.log('stock', a.myName() + ' a retiré la dépense ' + (F.label || '') + ' (' + m + ' F) du chargement ' + (L.pname || '') + ' → ' + (L.dest || '')); a.toast('Dépense retirée du chargement (elle reste dans Dépenses).'); })
          .catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ').'); });
      };
    });
  }

  /* Chaque frais payé montre sa dépense (le propriétaire, 19/12/2026 : « j'ai ajouté les 500 F à part mais ça n'affiche pas dans les dépenses », v893) :
     « dans Dépenses, au jj/mm/aaaa › » se touche et ouvre la dépense elle-même ; Dépenses range les dépenses par jour, donc un frais du 17/12 est sous celles du 18/12. */
  function expLink(F) {
    if (F.pend || !F.exp) return ''; var E = EXPS[F.exp];
    if (E) return ' · <a href="#" data-exp="' + A().esc(F.exp) + '">' + (E.status === 'annulee' ? 'dépense annulée' : 'dans Dépenses, au ' + frD(E.date)) + ' ›</a>';
    return EXPOK ? ' · <span style="color:var(--rouge)">pas trouvée dans Dépenses</span>' : '';
  }
  function expShow(id) { var E = EXPS[id]; if (!E || !window.SU_PURCH || !window.SU_PURCH.expShow) return; window.SU_PURCH.expShow('Dépense du chargement', [Object.assign({ id: id }, E)], String(E.date || '').slice(0, 7)); }

  /* ===== Chargements déjà vendus (le propriétaire, 18/12/2026 : « je veux enregistrer les chargements qu'on a déjà vendus ») =====
     Leurs factures et leurs dépenses sont déjà dans le logiciel : on les RELIE au chargement, sans rien refaire (ni facture, ni stock, ni dépense). */
  function sDay(s) { return s.day || (s.at && s.at.toDate ? day(s.at.toDate()) : ''); }
  function nm5(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '').slice(0, 5); }
  function lineOf(L, s) { var q = 0, g = 0, px = []; (s.items || []).forEach(function (i) { if (i.pid ? i.pid === L.pid : nm5(i.name) === nm5(L.pname)) { var n = +i.qty || 0; q += n; g += Math.round(n * (+i.price || 0)); px.push({ q: r3(n), px: +i.price || 0 }); } }); return { q: r3(q), g: g, px: px }; }
  function cName(s) { return (s.client && s.client.name) || s.clientName || 'Client'; }
  function linkSale(L, after) {
    var a = A(), esc = a.esc, fmt = a.fmt, used = {}, sel = {};
    (LOTS || []).forEach(function (X) { (X.ventes || []).forEach(function (x) { used[x.id] = X.id === L.id ? 'ici' : frD(X.day) + ' → ' + (X.dest || ''); }); });
    var all = Object.keys(SALES).map(function (k) { return SALES[k]; }).filter(function (s) { return s.status !== 'annulee' && lineOf(L, s).q > 0; }).sort(function (x, y) { return String(sDay(y)).localeCompare(String(sDay(x))) || String(y.no || '').localeCompare(String(x.no || '')); });
    a.sheet('<h2>Relier des factures déjà faites</h2><div class="small muted">Les factures de ' + esc(L.pname || 'ce produit') + ' déjà enregistrées. Rien n\'est refait : ni facture, ni stock. Choisissez celles de ce chargement.</div>' +
      '<input class="input" type="search" id="kQ" placeholder="Chercher un client, un numéro, un jour…" style="margin:8px 0"><div class="list" id="kL"></div>' +
      '<label class="field"><span>Vendeur</span><select class="input" id="kV"><option value="">Le client de chaque facture</option>' + (L.vend || []).map(function (V) { return '<option value="' + esc(V.id) + '">' + esc(V.name) + '</option>'; }).join('') + '</select></label>' +
      /* Vrai nombre de sacs (le propriétaire, 18/12/2026 : des factures faites avec le montant remis, 100 000 F → 6,67 sacs à 15 000 F, alors qu'il a vendu à des prix différents) :
         le nombre écrit ici remplace celui des factures dans le chargement (les factures ne changent pas). */
      '<label class="field"><span>' + esc(un(L, 2)) + ' vraiment vendus</span><input class="input" id="kR" type="number" inputmode="decimal" placeholder="facultatif"></label><div class="small muted">Si ces factures ont été faites avec le montant remis (et pas le vrai nombre de ' + esc(un(L, 2)) + '), écrivez combien il en a vraiment vendu : le chargement comptera ce nombre.</div>' +
      '<label class="field"><span>Sa commission (F par ' + esc(un(L, 1)) + ')</span><input class="input" id="kC" type="number" inputmode="numeric" value="0"></label>' +
      '<label class="row small" style="gap:8px;align-items:center;margin:4px 0"><input type="checkbox" id="kD" checked> Déjà retirée du montant des factures (il a remis l\'argent sans sa commission)</label><div class="small muted">Laissez 0 si sa commission est déjà notée dans les dépenses.</div>' +
      '<div class="small" id="kS" style="margin-top:8px"></div><button class="btn full" id="kGo">Relier</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); };
      var paint = function () {
        var q = ($('kQ').value || '').toLowerCase().trim(), l = all.filter(function (s) { return !q || [s.no, cName(s), frD(sDay(s)), s.total].join(' ').toLowerCase().indexOf(q) >= 0; });
        $('kL').innerHTML = l.length ? l.slice(0, 80).map(function (s) { var o = lineOf(L, s), u = used[s.id]; return '<label class="item" style="gap:8px' + (u ? ';opacity:.55' : '') + '"><input type="checkbox" data-s="' + esc(s.id) + '"' + (sel[s.id] ? ' checked' : '') + (u ? ' disabled' : '') + '><div class="grow"><b>' + esc(s.no || '') + '</b> · ' + frD(sDay(s)) + ' · ' + esc(cName(s)) + '<div class="small muted">' + o.px.map(function (p) { return a.qty(p.q) + ' × ' + fmt(p.px) + ' F'; }).join(' + ') + ' · ' + (s.pay === 'credit' ? 'à crédit' : 'payée') + (u ? ' · déjà reliée (' + esc(u === 'ici' ? 'ce chargement' : u) + ')' : '') + '</div></div><b style="white-space:nowrap">' + fmt(s.total) + ' F</b></label>'; }).join('') : '<div class="empty">Aucune facture de ' + esc(L.pname || 'ce produit') + '.</div>';
        var n = 0, qq = 0, tt = 0; Object.keys(sel).forEach(function (k) { var s = SALES[k]; if (!s) return; n++; qq += lineOf(L, s).q; tt += +s.total || 0; });
        var rq = r3(num($('kR').value)), cq = rq > 0 ? rq : r3(qq), cm = Math.max(0, Math.round(num($('kC').value))), off = $('kD').checked;
        $('kS').innerHTML = n ? '<b>' + n + ' facture' + (n > 1 ? 's' : '') + '</b> · ' + fmt(tt) + ' F · ' + (rq > 0 ? '<b>' + qn(L, rq) + ' vraiment vendus</b> (les factures disent ' + a.qty(r3(qq)) + ')' : qn(L, r3(qq))) +
          (cm ? '<br>Ventes ' + fmt(off ? tt + Math.round(cq * cm) : tt) + ' F − sa commission ' + fmt(Math.round(cq * cm)) + ' F = <b>' + fmt(off ? tt : tt - Math.round(cq * cm)) + ' F</b> pour l\'entreprise' + (cq ? ' · prix moyen ' + fmt((off ? tt + Math.round(cq * cm) : tt) / cq) + ' F' : '') : (cq ? ' · prix moyen ' + fmt(tt / cq) + ' F' : '')) : 'Touchez les factures de ce chargement.';
      };
      $('kQ').oninput = paint; $('kL').onchange = function (e) { var c = e.target.closest('[data-s]'); if (c) { if (c.checked) sel[c.dataset.s] = 1; else delete sel[c.dataset.s]; paint(); } };
      $('kR').oninput = paint; $('kC').oninput = paint; $('kD').onchange = paint;
      paint();
      $('kGo').onclick = function () {
        var ids = Object.keys(sel); if (!ids.length) return a.toast('Choisissez au moins une facture.');
        var vid = $('kV').value, com = Math.max(0, Math.round(num($('kC').value))), off = $('kD').checked, rq = r3(num($('kR').value)), b = this; b.disabled = true; var up = 0;
        var tot = ids.reduce(function (t, id) { return t + (SALES[id] ? +SALES[id].total || 0 : 0); }, 0), qs = {}, qa = 0;
        if (rq > 0) ids.forEach(function (id, i) { var q = i === ids.length - 1 ? r3(rq - qa) : (tot ? rq * (+SALES[id].total || 0) / tot : rq / ids.length); q = i === ids.length - 1 ? q : (rq === Math.round(rq) ? Math.round(q) : r3(q)); qs[id] = q; qa = r3(qa + q); });
        lotTx(L.id, function (X) {
          var vend = (X.vend || []).map(function (V) { return Object.assign({}, V); }), ventes = (X.ventes || []).slice(), now = Date.now();
          /* Chargement dont le stock a été remis juste (19/12/2026) : « il lui reste » compté ce jour-là ne contenait pas ces ventes d'avant ;
             elles s'ajoutent donc à ce que le vendeur a reçu (ce qui lui reste ne change pas). */
          var syn = !!(X.stk && X.stk.link && X.stk.on);
          ids.forEach(function (id) {
            var s = SALES[id]; if (!s || ventes.some(function (x) { return x.id === id; })) return; var o = lineOf(L, s), V = vid ? fnd(vend, function (v) { return v.id === vid; }) : null;
            if (!V) V = fnd(vend, function (v) { return (s.clientKey && v.key === s.clientKey) || nm5(v.name) + String(v.name || '').length === nm5(cName(s)) + cName(s).length; });
            if (!V) { V = { id: 'v' + now.toString(36) + Math.random().toString(36).slice(2, 6), name: cName(s), tel: (s.client && s.client.phone) || '', key: s.clientKey || '', q: 0, com: com, garde: true, at: now, link: true }; vend.push(V); }
            var q = qs[id] != null ? qs[id] : o.q, c = Math.round(q * com), g = off ? o.g + c : o.g, px = qs[id] != null ? [{ q: q, px: q ? Math.round(g / q) : 0 }] : o.px;
            if (syn) V.q = r3((+V.q || 0) + q);
            ventes.push(Object.assign({ v: V.id, id: id, no: s.no || '', q: q, px: px, gross: g, com: Math.min(g, c), total: +s.total || 0, d: sDay(s), at: now, by: a.S.email || '', link: true }, qs[id] != null ? { qFac: o.q } : {}));
          });
          vend.forEach(function (V) { var q = ventes.filter(function (x) { var s0 = SALES[x.id]; return x.v === V.id && !(s0 && s0.status === 'annulee'); }).reduce(function (t, x) { return t + (+x.q || 0); }, 0) + (X.pertes || []).filter(function (x) { return x.v === V.id; }).reduce(function (t, x) { return t + (+x.q || 0); }, 0); if (q > (+V.q || 0)) V.q = r3(q); });
          var g = r3(vend.reduce(function (t, V) { return t + (+V.q || 0); }, 0)), res = { vend: vend, ventes: ventes }; if (g > (+X.q || 0)) { res.q = g; up = g; }
          return res;
        }).then(function () { close(); if (after) setTimeout(after, 900); a.log('stock', a.myName() + ' a relié ' + ids.length + ' facture(s) au chargement ' + (L.pname || '') + ' → ' + (L.dest || '')); a.toast(ids.length + ' facture' + (ids.length > 1 ? 's reliées' : ' reliée') + (up ? ' · quantité du chargement portée à ' + qn(L, up) : '')); })
          .catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ').'); });
      };
    });
  }
  function expK(e) { var c = String(e.cat || '').toLowerCase(), t = c + ' ' + String(e.note || '').toLowerCase(); if (/mairie|juuti|diouti|march[eé]|taxe|droit de place/.test(t) || c === 'taxes') return 'mairie'; if (/r[eé]colteur|ouvrier/.test(t) && /transport/.test(t)) return 'recolteurs'; if (/d[eé]charg/.test(t)) return 'dechargement'; if (/transport|camion|carburant|voiture|taxi/.test(t) || c === 'carburant') return 'transport'; if (/r[eé]colte|journalier|coxeur|arrach/.test(t)) return 'recolte'; return 'autre'; }
  function linkExp(L, after) {
    var a = A(), esc = a.esc, fmt = a.fmt, used = {}, sel = {}, K = FR.concat([['autre', 'Autre frais']]);
    (LOTS || []).forEach(function (X) { (X.frais || []).forEach(function (f) { if (f.exp) used[f.exp] = X.id === L.id ? 'ce chargement' : frD(X.day) + ' → ' + (X.dest || ''); }); });
    var all = Object.keys(EXPS).map(function (k) { var e = Object.assign({ id: k }, EXPS[k]); return e; }).filter(function (e) { return e.status !== 'annulee'; }).sort(function (x, y) { return String(y.date || '').localeCompare(String(x.date || '')); });
    var cat = function (e) { var EX = window.SU_PURCH && window.SU_PURCH.EXP; return (EX && EX[e.cat]) || e.cat || ''; };
    a.sheet('<h2>Relier des dépenses déjà notées</h2><div class="small muted">Les dépenses de Saloum Agro déjà enregistrées (récolte, transport, coxeur, mairie…). Rien n\'est refait : elles comptent seulement dans ce chargement, une seule fois.</div>' +
      '<input class="input" type="search" id="xQ" placeholder="Chercher : manioc, transport, un montant, un jour…" style="margin:8px 0"><div class="list" id="xL"></div>' +
      '<div class="small" id="xS" style="margin-top:8px"></div><button class="btn full" id="xGo">Relier</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); };
      var paint = function () {
        var q = ($('xQ').value || '').toLowerCase().trim(), l = all.filter(function (e) { return !q || [e.note, cat(e), e.amount, frD(e.date), e.supplier].join(' ').toLowerCase().indexOf(q) >= 0; });
        $('xL').innerHTML = l.length ? l.slice(0, 80).map(function (e) { var u = used[e.id], k = sel[e.id] || expK(e); return '<div class="item" style="display:block' + (u ? ';opacity:.55' : '') + '"><label class="row" style="gap:8px;align-items:flex-start"><input type="checkbox" data-e="' + esc(e.id) + '"' + (sel[e.id] ? ' checked' : '') + (u ? ' disabled' : '') + '><div class="grow">' + frD(e.date) + ' · ' + esc(cat(e)) + '<div class="small muted">' + esc(e.note || '') + (u ? ' · déjà reliée (' + esc(u) + ')' : '') + '</div></div><b style="white-space:nowrap">' + fmt(e.amount) + ' F</b></label>' +
          (sel[e.id] ? '<select class="input" data-k="' + esc(e.id) + '" style="margin-top:6px">' + K.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === k ? ' selected' : '') + '>Compter comme : ' + x[1] + '</option>'; }).join('') + '</select>' : '') + '</div>'; }).join('') : '<div class="empty">Aucune dépense de Saloum Agro.</div>';
        var n = 0, tt = 0; Object.keys(sel).forEach(function (k) { if (EXPS[k]) { n++; tt += +EXPS[k].amount || 0; } });
        $('xS').innerHTML = n ? '<b>' + n + ' dépense' + (n > 1 ? 's' : '') + '</b> · ' + fmt(tt) + ' F' : 'Touchez les dépenses de ce chargement.';
      };
      $('xQ').oninput = paint;
      $('xL').onchange = function (e) { var c = e.target.closest('[data-e]'), k = e.target.closest('[data-k]'); if (c) { if (c.checked) sel[c.dataset.e] = expK(Object.assign({}, EXPS[c.dataset.e])); else delete sel[c.dataset.e]; paint(); } else if (k) sel[k.dataset.k] = k.value; };
      paint();
      $('xGo').onclick = function () {
        var ids = Object.keys(sel); if (!ids.length) return a.toast('Choisissez au moins une dépense.'); var b = this; b.disabled = true;
        lotTx(L.id, function (X) {
          var frais = (X.frais || []).slice(), now = Date.now();
          ids.forEach(function (id) { var e = EXPS[id]; if (!e || frais.some(function (f) { return f.exp === id; })) return; var k = sel[id], nmK = fnd(K, function (x) { return x[0] === k; }); frais.push({ k: k, label: k === 'autre' ? String(cat(e) || 'Autre frais').slice(0, 40) : nmK[1], m: +e.amount || 0, txt: String(e.note || '').slice(0, 80), v: '', exp: id, d: e.date || '', at: now, by: a.S.email || '', link: true }); });
          return { frais: frais };
        }).then(function () { close(); if (after) setTimeout(after, 900); a.log('stock', a.myName() + ' a relié ' + ids.length + ' dépense(s) au chargement ' + (L.pname || '') + ' → ' + (L.dest || '')); a.toast(ids.length + ' dépense' + (ids.length > 1 ? 's reliées' : ' reliée')); })
          .catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ').'); });
      };
    });
  }

  /* Écrire dans le chargement (sans rien perdre si deux personnes écrivent en même temps). */
  function lotTx(id, change) {
    var a = A(), ref = a.db.collection('cultures').doc(id);
    return a.db.runTransaction(function (tx) { return tx.get(ref).then(function (d) { if (!d.exists) throw { message: 'chargement introuvable' }; var L = d.data(), up = change(L); if (up) tx.update(ref, up); }); });
  }
  function radios(name, cur) { return '<div class="roles">' + Object.keys(PAYM).map(function (k) { return '<label class="choice"><input type="radio" name="' + name + '" value="' + k + '"' + (k === cur ? ' checked' : '') + '><b>' + PAYM[k] + '</b></label>'; }).join('') + '</div>'; }
  function known() { var m = {}; (LOTS || []).forEach(function (L) { (L.vend || []).forEach(function (V) { var k = V.key || V.name; if (!m[k]) m[k] = { name: V.name, tel: V.tel, key: V.key, com: V.com, garde: V.garde }; }); }); return Object.keys(m).map(function (k) { return m[k]; }); }
  function lastLot(pid) { return (LOTS || []).filter(function (L) { return !pid || L.pid === pid; }).sort(function (x, y) { return (+y.at || 0) - (+x.at || 0); })[0] || null; }
  /* s = façon courte (v1024, « Nouveau chargement » et « Donner à un vendeur ») : un vendeur déjà connu tient en deux lignes (son nom, ses sacs et sa commission) ; « Changer » ouvre le reste (vLook). */
  function vRow(V, s) {
    V = V || {}; var esc = A().esc;
    return '<div data-vr' + (V.key ? ' data-key="' + esc(V.key) + '"' : '') + (s ? ' data-s="1"' : '') + ' style="border:0.5px solid var(--border,#ddd);border-radius:10px;padding:8px;margin:6px 0">' +
      (s ? '<b data-vn style="display:block;margin:2px 0 2px"></b>' : '') +
      '<label class="field"><span>Nom du vendeur</span><input class="input" data-n autocomplete="off" value="' + esc(V.name || '') + '" placeholder="Chercher un client : nom ou téléphone"></label>' +
      '<div data-sg></div><div class="small" data-ok style="color:var(--vert);margin:-2px 0 4px"' + (V.key ? '' : ' hidden') + '>✔ Client du logiciel</div>' +
      '<label class="field"><span>Son téléphone</span><input class="input" type="tel" data-t value="' + esc(V.tel || '') + '" placeholder="77 123 45 67"></label>' +
      '<label class="field"><span>Quantité donnée</span>' + uCase('<input class="input" type="number" inputmode="decimal" data-q value="' + (V.q || '') + '">', '<i data-qu></i>') + '</label>' +
      (s ? '<div class="small" data-vi style="margin:2px 0 6px"></div>' : '') +
      '<label class="field"><span>Sa commission par unité (F)</span><input class="input" type="number" inputmode="numeric" data-c value="' + (V.com != null ? V.com : 1000) + '"></label>' +
      '<label class="row small" data-gl style="gap:8px;align-items:center;margin:4px 0"><input type="checkbox" data-g' + (V.garde === false ? '' : ' checked') + '> Il garde sa commission sur l\'argent qu\'il remet</label>' +
      '<div class="small" data-cm style="margin:2px 0 6px;color:var(--vert)"></div><div class="small" data-fv style="margin:-2px 0 6px" hidden></div>' +
      (s ? '<div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn ghost" data-op>Changer</button>' : '') + '<button type="button" class="btn ghost btn-retirer" data-x>Retirer ce vendeur</button>' + (s ? '</div>' : '') + '</div>';
  }
  function seen(e, on) { if (!e) return; if (on) e.style.removeProperty('display'); else e.style.setProperty('display', 'none', 'important'); }
  /* Ce qu'on voit d'un vendeur (façon courte) : connu = son nom en gras, sinon son nom et son téléphone à écrire ; sa quantité seulement quand ils sont plusieurs (many) ; le reste avec « Changer ». */
  function vLook(r, many) {
    if (!r.dataset.s) return; var $ = function (k) { return r.querySelector('[data-' + k + ']'); }, F = function (k) { return $(k).closest('.field'); }, op = !!r.dataset.op, ok = !!r.dataset.key && !op, b = $('op');
    $('vn').textContent = $('n').value; seen($('vn'), ok); seen(F('n'), !ok); seen($('sg'), !ok); seen($('ok'), !ok); seen(F('t'), !ok);
    seen(F('q'), op || many); seen($('vi'), !op); seen(F('c'), op); seen($('gl'), op); seen($('cm'), op);
    if (b && !b.dataset.w) { b.dataset.w = 1; b.onclick = function () { if (r.dataset.op) delete r.dataset.op; else r.dataset.op = 1; b.textContent = r.dataset.op ? 'C\'est bon' : 'Changer'; r.dispatchEvent(new Event('change', { bubbles: true })); }; }
  }
  /* Commission prévue sous chaque vendeur (le propriétaire, 18/12/2026 : « il ne calcule pas sa commission ») : quantité × commission par unité,
     écrite tout de suite ; la vraie commission se compte à chaque vente (sur ce qu'il vend vraiment). Rend le total prévu. */
  function comUp(box, L, old) {
    var a = A(), esc = a.esc, t = 0;
    [].forEach.call(box.querySelectorAll('[data-vr]'), function (r) {
      var q = num(r.querySelector('[data-q]').value), c = num(r.querySelector('[data-c]').value), g = r.querySelector('[data-g]').checked, d = r.querySelector('[data-cm]'); if (!d) return;
      var qu = r.querySelector('[data-qu]'); if (qu) qu.textContent = un(L, q || 2); var vi = r.querySelector('[data-vi]'); if (vi) vi.innerHTML = [q ? '<b>' + esc(qn(L, q)) + '</b>' : '', c ? (g ? 'il garde ' : 'sa commission, payée à part : ') + a.fmt(c) + ' F par ' + esc(un(L, 1)) + (q ? ' (' + a.fmt(Math.round(q * c)) + ' F)' : '') : 'pas de commission'].filter(Boolean).join(' · ');
      if (!c) { d.innerHTML = 'Pas de commission pour ce vendeur.'; return; }
      var m = Math.round(q * c); t += m;
      d.innerHTML = 'Sa commission : <b>' + a.fmt(c) + ' F</b> par ' + esc(un(L, 1)) + ' vendu' + (q ? ', soit <b>' + a.fmt(m) + ' F</b> s\'il vend les ' + a.qty(q) + ' ' + esc(un(L, q)) : '') + '. ' +
        (old ? 'Pour ses ventes déjà faites, elle se choisit en reliant ses factures.' : g ? 'Il la garde : il vous remettra le prix de vente moins ' + a.fmt(c) + ' F par ' + esc(un(L, 1)) + '.' : 'Il remet tout l\'argent ; vous la payez à part (« Payer sa commission »).');
    });
    return t;
  }
  /* Chercher le vendeur parmi les clients du logiciel (le propriétaire, 18/12/2026 : « on doit pouvoir chercher le client dans le logiciel au lieu d'en créer un autre s'il existe déjà ») :
     on écrit son nom ou son numéro dans « Nom du vendeur », les clients qui correspondent s'affichent juste dessous ; le toucher remplit le nom et le téléphone. */
  function nrm(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
  /* Sur le téléphone, la liste des clients met plus de temps à arriver (le propriétaire, 18/12/2026 : « sur le téléphone les détails ne viennent pas ») :
     la copie gardée dans l'appareil sert tout de suite (fastGet), « Recherche dans les clients… » s'affiche en attendant, et le nom déjà écrit est recherché dès que la liste arrive. */
  var CLBUSY = false, CLBOX = [];
  function cliTake(q) {
    if (!q || (q.metadata && q.metadata.fromCache && q.empty)) return;
    var l = []; q.forEach(function (d) { var x = d.data(); if (x.mergedInto || x.team) return; x.id = d.id; l.push(x); }); CLIS = l; CLBUSY = false;
    CLBOX = CLBOX.filter(function (b) { return b.isConnected; });
    CLBOX.forEach(function (b) { [].forEach.call(b.querySelectorAll('[data-n]'), function (i) { var r = i.closest('[data-vr]'); if (i.value.trim() && r && !r.dataset.key) { i.dispatchEvent(new Event('input', { bubbles: true })); } }); });
  }
  function cliLoad() {
    if (CLIS || CLBUSY) return; var a = A(), sn = a.liveSnap && a.liveSnap('clients'); if (sn) return cliTake(sn);
    CLBUSY = true; var q = a.db.collection('clients');
    (a.fastGet ? a.fastGet(q, cliTake) : q.get()).then(cliTake).catch(function () { CLBUSY = false; CLIS = null; CLBOX.forEach(function (b) { [].forEach.call(b.querySelectorAll('[data-sg]'), function (g) { if (g.textContent) g.innerHTML = '<div class="small" style="color:var(--rouge);margin:-2px 0 6px">La liste des clients ne s\'est pas chargée : écrivez son nom et son numéro.</div>'; }); }); });
  }
  function cliName(c) { var CL = window.SU_CLIENTS; return (CL && CL.personOf ? CL.personOf(c) : '') || c.company || c.name || [c.firstName, c.lastName].filter(Boolean).join(' ') || ''; }
  function cliTel(c) { var CL = window.SU_CLIENTS; return c.phone || (CL && CL.waOf ? CL.waOf(c) : '') || (/^\d{11,}$/.test(c.id) ? '+' + c.id : ''); }
  function vWire(box) {
    if (CLBOX.indexOf(box) < 0) CLBOX.push(box); cliLoad(); var a = A(), esc = a.esc;
    box.addEventListener('input', function (e) {
      var inp = e.target.closest('[data-n]'); if (!inp) return; var r = inp.closest('[data-vr]'), sg = r.querySelector('[data-sg]');
      delete r.dataset.key; r.querySelector('[data-ok]').hidden = true;
      var q = nrm(inp.value), dq = q.replace(/\D/g, ''); if (q.length < 2 && dq.length < 3) { sg.innerHTML = ''; return; }
      var hit = window.SU_CHERCHE(CLIS || [], inp.value, { doc: function (c) { return { n: cliName(c), r: dq.length >= 3 ? [String(cliTel(c) || '').replace(/\D/g, '').replace(/^221(?=\d{9}$)/, '')] : [], a: dq.length >= 3 ? [c.id] : [], b: [c.oldName] }; } });
      var pt = window.SU_CHERCHE.part(sg, q, hit, 6, function () { inp.dispatchEvent(new Event('input', { bubbles: true })); }); hit = pt.l; /* le plus conforme d'abord (v1004) */
      sg.innerHTML = hit.length ? '<div class="list" style="border:0.5px solid var(--border,#ddd);border-radius:8px;margin:-4px 0 6px">' + hit.map(function (c) { return '<button type="button" class="item" data-pick="' + esc(c.id) + '" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><div class="grow"><b>' + esc(cliName(c)) + '</b><div class="small muted">' + esc(cliTel(c) || 'sans numéro') + '</div></div><span class="small" style="color:var(--vert)">Choisir</span></button>'; }).join('') + pt.h + '</div>'
        : CLBUSY ? '<div class="small muted" style="margin:-2px 0 6px">Recherche dans les clients du logiciel…</div>' : (!CLIS ? '' : '<div class="small muted" style="margin:-2px 0 6px">Aucun client trouvé : un nouveau vendeur sera noté avec ce nom.</div>');
    });
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pick]'); if (!b) return; e.preventDefault(); var c = fnd(CLIS || [], function (x) { return x.id === b.dataset.pick; }); if (!c) return;
      var r = b.closest('[data-vr]'); r.querySelector('[data-n]').value = cliName(c); r.querySelector('[data-t]').value = cliTel(c); r.dataset.key = c.id; r.querySelector('[data-ok]').hidden = false; r.querySelector('[data-sg]').innerHTML = '';
      var q = r.querySelector('[data-q]'); if (q && !q.value) q.focus();
    });
  }
  function readV(box, err) {
    var CL = window.SU_CLIENTS, out = [], bad = '';
    [].forEach.call(box.querySelectorAll('[data-vr]'), function (r) {
      var n = r.querySelector('[data-n]').value.replace(/\s+/g, ' ').trim(), t = r.querySelector('[data-t]').value.trim(), q = r3(num(r.querySelector('[data-q]').value)), c = Math.round(num(r.querySelector('[data-c]').value));
      if (!n && !t && !q) return;
      if (!n) bad = bad || 'Écrivez le nom de chaque vendeur.';
      else if (!r.dataset.key && String(t).replace(/\D/g, '').length < 9) bad = bad || 'Le téléphone de ' + n + ' manque : il sert à suivre ce qu\'il doit (touchez 📇 pour le prendre dans vos contacts).';
      else if (!(q > 0)) bad = bad || 'Écrivez la quantité donnée à ' + n + '.';
      out.push({ id: r.dataset.tk || uid(), name: n, tel: t, key: r.dataset.key || (CL && CL.keyOf ? CL.keyOf(t) : t.replace(/\D/g, '')), q: q, com: c > 0 ? c : 0, garde: r.querySelector('[data-g]').checked, at: Date.now() });
    });
    if (bad) { err(bad); return null; }
    return out;
  }

  /* « Nouveau chargement », refait plus simple (le propriétaire, 29/12/2026, photos de la fiche : « il faut faire en sorte que le remplissage soit simple », « on a tout vendu, je ne sais pas ce qu'il dit, « c'est manqué » »,
     puis « ne change pas les données qu'on doit mettre, il doit juste être simple », v1024). Les mêmes données qu'avant, toutes gardées :
     1) en haut, ce qui change à chaque fois : produit, quantité, destination (celle d'avant est déjà écrite), vendeur (on touche son nom : il reçoit tout) ; 2) les frais du dernier chargement de ce produit, montrés
     ligne par ligne, avec une seule question : qui les paie ; 3) les sacs qui ne sont pas en stock viennent du champ : leur récolte se note toute seule (même règle que la caisse et l'assistant, v920-921) ;
     4) le reste (jour, récolte plus grande, champ, lieu du stock, culture, chargement déjà vendu) est dans « Plus de détails », déjà rempli. Ne pas remettre ces cases en haut, ni « il en manque ». */
  function newSheet() {
    var a = A(), esc = a.esc, CL = window.SU_CLIENTS;
    if (!PRODS.length) return a.toast('Les produits de Saloum Agro ne sont pas encore chargés. Réessayez dans un instant.');
    var L0 = lastLot(), pid0 = L0 && PRODS.some(function (p) { return p.id === L0.pid; }) ? L0.pid : PRODS[0].id;
    var dests = []; (LOTS || []).forEach(function (L) { if (L.dest && dests.indexOf(L.dest) < 0) dests.push(L.dest); });
    var CH = []; CULTS.forEach(function (x) { if (x.champName && CH.indexOf(x.champName) < 0) CH.push(x.champName); }); (LOTS || []).forEach(function (L) { (L.rec || []).forEach(function (x) { if (x.champ && CH.indexOf(x.champ) < 0) CH.push(x.champ); }); });
    a.sheet('<h2>Nouveau chargement</h2>' +
      '<label class="field"><span>Produit</span><select class="input" id="lP">' + PRODS.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === pid0 ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Quantité</span>' + uCase('<input class="input" id="lQ" type="number" inputmode="decimal" placeholder="Combien ?">', '<select id="lQu" aria-label="Unité"></select>') + '</label>' +
      '<div class="small" id="lSt" style="margin:-2px 0 8px;color:var(--vert)" hidden></div>' +
      '<label class="field"><span>Destination</span>' + uCase('<input class="input" id="lT" placeholder="Kaolack, Dakar, Bamako…">', pickIn('lTs', dests)) + '</label>' +
      '<div class="card-h" style="margin-top:10px"><span>Vendeur</span></div><div class="small muted" id="lVh"></div><div class="chips" id="lVk"></div><div id="lV"></div>' +
      '<button type="button" class="btn ghost" id="lVa">+ Un autre vendeur</button>' +
      '<div id="lOW"><div class="card-h" style="margin-top:10px"><span>Frais</span></div><div id="lFl"></div>' +
      '<div id="lFx" hidden><div class="small muted">Laissez vide ce qui n\'est pas encore payé : vous pourrez l\'ajouter plus tard.</div>' +
      FR.map(function (f) { return '<div class="field"><span>' + f[1] + '</span>' + uCase('<input class="input" type="number" inputmode="numeric" id="lF' + f[0] + '" placeholder="Montant">', '<select id="lM' + f[0] + '" aria-label="Unité"></select>') + '' + uCase('<input class="input" type="number" inputmode="decimal" id="lN' + f[0] + '" placeholder="Nombre">', '<i></i>').replace('class="u-in"', 'class="u-in" style="margin-top:4px;display:none"') + '<select class="input" id="lW' + f[0] + '" data-pw hidden style="margin-top:4px"></select></div>'; }).join('') + '</div><button type="button" class="btn ghost" id="lFb">Changer les frais</button>' +
      '<div class="field" id="lQw" style="margin-top:12px" hidden><span>Qui paie ces frais ?</span><div class="roles" id="lQui"></div></div>' +
      '<div class="field lot-pay" id="lPw" hidden><span>Vous les payez en</span>' + radios('lPm', '') + '</div></div>' +
      '<details id="lPl" class="lot-plus"><summary><b>Plus de détails</b> <span class="small muted" id="lPs"></span></summary>' +
      '<label class="field"><span>Jour du départ</span><input class="input" id="lD" type="date" value="' + day() + '"></label>' +
      '<div id="lSk" hidden><label class="field"><span>Récoltés ce jour</span>' + uCase('<input class="input" id="lRq" type="number" inputmode="decimal" placeholder="tout seul">', '<i id="lRqu"></i>') + '</label>' +
      '<label class="field"><span>Champ de la récolte</span>' + uCase('<input class="input" id="lRc" placeholder="Champ de Ngayen Daour 1…">', pickIn('lRcs', CH)) + '</label>' +
      '<label class="field"><span>Sort du stock de</span><select class="input" id="lSi"></select></label></div>' +
      (CULTS.length ? '<label class="field"><span>Culture (Suivi des cultures)</span><select class="input" id="lC"><option value="">Aucune</option>' + CULTS.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc([x.cropL, x.variety].filter(Boolean).join(' · ') + (x.champName ? ' (' + x.champName + ')' : '')) + '</option>'; }).join('') + '</select></label>' : '') +
      '<label class="choice" style="margin:8px 0"><input type="checkbox" id="lOld"><div><b>Chargement déjà vendu</b><div class="small muted">Ses ventes et ses dépenses sont déjà dans le logiciel : rien n\'est refait, vous les reliez ensuite.</div></div></label></details>' +
      '<div class="note small" id="lS" style="margin-top:10px" hidden></div><div class="small" id="lE" style="color:var(--rouge);margin:6px 0" hidden></div><button class="btn full" id="lGo">Enregistrer le chargement</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, P = function () { return fnd(PRODS, function (p) { return p.id === $('lP').value; }) || PRODS[0]; };
      var qv = function () { var p = P(); return r3(num($('lQ').value) * (uF({ unit: p.unit, sacKg: p.sacKg }, $('lQu').value) || 1)); };
      var err = function (t) { $('lE').textContent = t; $('lE').hidden = !t; }, old = function () { return $('lOld').checked; }, qui = '', K = known();
      var rows = function () { return [].slice.call(el.querySelectorAll('[data-vr]')); }, nOf = function (r, i) { return r.querySelector('[data-n]').value.replace(/\s+/g, ' ').trim() || ('Vendeur ' + ((i || 0) + 1)); };
      var hand = {}; /* ce que la personne a choisi elle-même : plus jamais changé tout seul */
      var fill = function () {
        var p = P(), L = lastLot(p.id) || {}, fr = L.fr || {}, U = { unit: p.unit, sacKg: p.sacKg };
        /* sacs, ou kg et tonnes quand le poids d'un sac est connu : toujours enregistré dans l'unité du produit. */
        var qs = uSell(U).filter(function (k) { return uF(U, k) > 0; }); $('lQu').innerHTML = qs.map(function (k) { return '<option value="' + esc(k) + '">' + esc(uLab(k, 2)) + '</option>'; }).join(''); $('lQu').disabled = qs.length < 2;
        var SS = window.SU_STOCK, sl = ((SS && SS.SITES) || []).slice(); Object.keys(p.stock || {}).concat([(L.stk || {}).site, ((L.rec || [])[0] || {}).site]).forEach(function (k) { if (k && sl.indexOf(k) < 0) sl.push(k); }); sl.sort(function (x, y) { return (+((p.stock || {})[y]) || 0) - (+((p.stock || {})[x]) || 0); });
        $('lSi').innerHTML = sl.map(function (k) { var v = +((p.stock || {})[k]) || 0; return '<option value="' + esc(k) + '">' + esc(k) + (v ? ' (' + esc(qn(U, v)) + ')' : '') + '</option>'; }).join(''); hand.site = 0;
        $('lRqu').textContent = un(U, 2);
        if (!hand.dest) $('lT').value = L.dest || '';
        if (!hand.champ) $('lRc').value = ((L.rec || [])[0] || {}).champ || (fnd(CULTS, function (x) { return x.pid === p.id && x.champName; }) || {}).champName || CH[0] || '';
        /* Toutes les unités du logiciel (v910) : par sac (tout le chargement), par kg, par tonne, par caisse, litre…, par personne, ou en tout. Repris du dernier chargement de ce produit seulement. */
        var OU = uFr(U).filter(function (k) { return k !== bU(U); });
        FR.forEach(function (f) {
          var o = fr[f[0]] || {}, sel = $('lM' + f[0]), N = $('lN' + f[0]), ks = f[0] === 'recolteurs' ? ['p', 't'] : ['u'].concat(OU, ['t']);
          sel.innerHTML = ks.map(function (k) { return '<option value="' + esc(k) + '">' + esc(k === 'u' ? 'par ' + un(U, 1) : k === 't' ? 'en tout' : 'par ' + uLab(k, 1)) + '</option>'; }).join('');
          $('lF' + f[0]).value = o.m || ''; var u0 = o.u || f[2] || 'u';
          if (f[0] === 'recolteurs' && u0 !== 'p' && u0 !== 't') { u0 = 't'; $('lF' + f[0]).value = ''; }
          if (u0 === bU(U)) u0 = 'u'; if (ks.indexOf(u0) < 0) u0 = ks[0];
          sel.value = u0; N.dataset.u = u0; N.value = o.n || '';
        });
        sumUp();
      };
      /* D'où partent les sacs : le lieu du dernier chargement, sauf si un autre lieu a assez de stock ; ce qui manque vient du champ. */
      var stk = function () {
        var p = P(), q = qv(), st = p.stock || {}, L = lastLot(p.id) || {}, has = function (k) { return k && [].some.call($('lSi').options, function (o) { return o.value === k; }); };
        if (!hand.site) { var top = ($('lSi').options[0] || {}).value || '', s0 = [(L.stk || {}).site, ((L.rec || [])[0] || {}).site, (+st[top] || 0) > 0 ? top : '', 'Ngayen Daour', top].filter(has)[0] || top; if ((+st[s0] || 0) < q && (+st[top] || 0) >= q) s0 = top; if (s0) $('lSi').value = s0; }
        var site = $('lSi').value, have = r3(+st[site] || 0), miss = Math.max(0, r3(q - have)), w = r3(num($('lRq').value));
        return { on: STK === true && !old(), p: p, U: { unit: p.unit, sacKg: p.sacKg }, q: q, site: site, have: have, miss: miss, typed: w, hq: w > 0 ? w : p.own ? miss : 0, champ: $('lRc').value.replace(/\s+/g, ' ').trim() || site };
      };
      var stkUp = function () {
        var o = stk(), t = ''; $('lSk').hidden = !o.on;
        if (o.on && o.q > 0) t = !(o.hq > 0) ? (o.miss > 0 ? '' : 'Ils sortent du stock de ' + o.site + ' : il y restera ' + qn(o.U, r3(o.have - o.q)) + '.') : (o.have > 0 && !o.typed ? qn(o.U, o.have) + ' du stock, ' + qn(o.U, o.hq) + ' du champ : noté tout seul' : 'Récolte de ' + qn(o.U, o.hq) + ' notée toute seule') + ' (' + o.champ + ').' + (r3(o.have + o.hq - o.q) > 0 ? ' Il restera ' + qn(o.U, r3(o.have + o.hq - o.q)) + ' à ' + o.site + '.' : '');
        var uq = $('lQu').value, n0 = num($('lQ').value); t = (n0 > 0 && uq && uq !== bU(o.U) ? a.qty(n0) + ' ' + uLab(uq, n0) + ' = ' + qn(o.U, o.q) + '. ' : '') + (t ? '✔ ' + t : '');
        $('lSt').textContent = t; $('lSt').hidden = !t;
        $('lPs').textContent = '(' + ($('lD').value === day() ? 'aujourd\'hui' : frD($('lD').value)) + (old() ? ', déjà vendu' : o.on ? ', ' + o.champ : '') + ')';
      };
      /* Un seul vendeur reçoit tout ; à plusieurs, on écrit la part de chacun et le dernier reçoit le reste. */
      var qUp = function () {
        var R = rows(), q = qv(), au = R.filter(function (r) { return !r.dataset.hq; }), fx = R.reduce(function (t, r) { return t + (r.dataset.hq ? num(r.querySelector('[data-q]').value) : 0); }, 0);
        au.forEach(function (r) { r.querySelector('[data-q]').value = au.length === 1 && q - fx > 0 ? r3(q - fx) : ''; });
        R.forEach(function (r) { vLook(r, R.length > 1 || !!r.dataset.hq); });
        $('lVh').textContent = R.length ? '' : old() ? 'Chaque vendeur et combien il a reçu. Ce qu\'il a déjà vendu se relie ensuite.' : K.length ? 'Touchez son nom : il reçoit tout le chargement.' : 'Vous pouvez aussi l\'ajouter plus tard.'; seen($('lVh'), !R.length);
      };
      var who1 = function () { return rows().length ? qui : 'nous'; }; /* sans vendeur, c'est nous : pas de question */
      /* Qui paie : une seule question pour tous les frais ; « Changer les frais » permet de choisir frais par frais. */
      var pwUp = function () {
        var vs = rows().map(function (r, i) { return { tk: r.dataset.tk, n: nOf(r, i) }; }), sig = vs.map(function (x) { return x.tk + ':' + x.n; }).join('|');
        if ($('lQui').dataset.sig !== sig) {
          if (qui && qui !== 'nous' && !vs.some(function (x) { return x.tk === qui; })) qui = '';
          $('lQui').dataset.sig = sig;
          $('lQui').innerHTML = vs.map(function (x) { return [x.tk, x.n + ', avec l\'argent des ventes']; }).concat([['nous', 'Nous (l\'argent sort de notre caisse)']]).map(function (o) { return '<label class="choice"><input type="radio" name="lQui" value="' + esc(o[0]) + '"' + (qui === o[0] ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>'; }).join('');
        }
        FR.forEach(function (f) {
          var w = $('lW' + f[0]); w.hidden = old() || !vs.length || !(num($('lF' + f[0]).value) > 0); if (w.dataset.sig === sig) return;
          var cur = w.value; w.innerHTML = '<option value="">Payé par nous</option>' + vs.map(function (x) { return '<option value="' + esc(x.tk) + '">Payé par ' + esc(x.n) + ' (avec l\'argent des ventes)</option>'; }).join('');
          w.value = vs.some(function (x) { return x.tk === cur; }) ? cur : ''; w.dataset.sig = sig;
        });
      };
      /* Les frais écrits, un par un : { f, m, u, by, n, x (montant), pv (le vendeur qui paie) } */
      var frs = function () {
        var q = qv(); return old() ? [] : FR.map(function (f) {
          var m = Math.round(num($('lF' + f[0]).value)), u = $('lM' + f[0]).value, by = u !== 'u' && u !== 't', n = by ? (u === 'p' ? Math.round(num($('lN' + f[0]).value)) : r3(num($('lN' + f[0]).value))) : 0, w = $('lW' + f[0]);
          return { f: f, m: m, u: u, by: by, n: n, x: Math.round(u === 'u' ? m * q : by ? m * n : m), pv: !w.hidden && w.value ? w.value : '' };
        }).filter(function (o) { return o.m > 0; });
      };
      var sumUp = function () {
        qUp(); pwUp(); stkUp();
        var p = P(), U = { unit: p.unit, sacKg: p.sacKg }, q = qv(), R = rows(), wq = who1(), QP = wq === 'nous' ? '' : wq;
        FR.forEach(function (f) { var sel = $('lM' + f[0]).value, nP = $('lN' + f[0]); if (nP.dataset.u !== sel) { nP.dataset.u = sel; nP.value = ''; } nP.parentNode.style.display = sel !== 'u' && sel !== 't' ? '' : 'none'; nP.nextSibling.textContent = uLab(sel, 2); nP.setAttribute('aria-label', 'Nombre de ' + uLab(sel, 2)); $('lF' + f[0]).placeholder = mPh(sel, p); });
        var l = frs(), t = l.reduce(function (s, o) { return s + o.x; }, 0), who = function (k) { var i = -1, r = fnd(R, function (x) { i++; return x.dataset.tk === k; }); return r ? nOf(r, i) : ''; }, tv = {};
        $('lFl').innerHTML = l.length ? l.map(function (o) {
          var how = o.u === 'u' ? (q ? a.qty(q) + ' × ' : '') + a.fmt(o.m) + ' F' + (q ? '' : ' par ' + un(U, 1)) : o.by ? (o.n ? a.qty(o.n) + ' ' + uLab(o.u, o.n) + ' × ' : '') + a.fmt(o.m) + ' F' : 'en tout';
          return '<div class="row small" style="justify-content:space-between;gap:10px;padding:5px 0;border-bottom:0.5px solid var(--border,#ddd)"><span>' + esc(o.f[1]) + ' <span class="muted">' + esc(how) + (wq && o.pv !== QP ? ' · payé par ' + esc(o.pv ? who(o.pv) : 'nous') : '') + '</span></span><b style="white-space:nowrap">' + (o.x ? a.fmt(o.x) + ' F' : '…') + '</b></div>';
        }).join('') + (q ? '<div class="row" style="justify-content:space-between;padding:6px 0 8px"><b>Total des frais</b><b>' + a.fmt(t) + ' F</b></div>' : '<div style="height:8px"></div>') : '<div class="small muted" style="margin-bottom:8px">Aucun frais pour l\'instant.</div>';
        if ($('lFx').hidden) $('lFb').textContent = l.length ? 'Changer les frais' : '+ Ajouter les frais';
        $('lQw').hidden = !l.length || !R.length; $('lPw').hidden = !(l.length && wq && l.some(function (o) { return !o.pv; }));
        l.forEach(function (o) { if (o.pv && o.x) tv[o.pv] = (tv[o.pv] || 0) + o.x; }); comUp(el, U, old());
        R.forEach(function (r) { var d = r.querySelector('[data-fv]'), x = tv[r.dataset.tk] || 0; d.hidden = !x; d.innerHTML = x ? 'Frais à sa charge : <b>' + a.fmt(x) + ' F</b>, retirés de l\'argent qu\'il vous remettra.' : ''; });
        var vq = r3(R.reduce(function (s, r) { return s + num(r.querySelector('[data-q]').value); }, 0)), de = $('lT').value.trim();
        $('lS').hidden = !(q > 0); $('lS').innerHTML = '<div><b>' + esc(qn(U, q)) + ' de ' + esc(p.name) + '</b>' + (de ? ' pour <b>' + esc(de) + '</b>' : '') + (R.length ? ', chez ' + esc(R.map(nOf).join(' et ')) : '') + '.' + (l.length ? ' Frais : <b>' + a.fmt(t) + ' F</b>' + '.' : '') + (vq > q + 1e-6 ? ' <b style="color:var(--rouge)">Trop donné : ' + esc(a.qty(vq)) + ' sur ' + esc(a.qty(q)) + '.</b>' : R.length && vq < q - 1e-6 && R.every(function (r) { return r.dataset.hq; }) ? ' Pas encore donnés : ' + esc(qn(U, r3(q - vq))) + '.' : '') + '</div>';
      };
      var kUp = function () { var on = rows().map(function (r) { return r.dataset.key || nOf(r); }); $('lVk').innerHTML = K.slice(0, 10).map(function (V, i) { return on.indexOf(V.key || V.name) >= 0 ? '' : '<button type="button" class="chip" data-k="' + i + '">+ ' + esc(V.name) + '</button>'; }).join(''); seen($('lVk'), !!$('lVk').innerHTML); };
      var addV = function (V) { var d = document.createElement('div'); d.innerHTML = vRow(V, 1); d.firstChild.dataset.tk = uid(); $('lV').appendChild(d.firstChild); kUp(); sumUp(); };
      vWire($('lV')); kUp();
      [['lTs', 'lT', 'dest'], ['lRcs', 'lRc', 'champ']].forEach(function (x) { var S = $(x[0]); if (S) S.onchange = function (e) { e.stopPropagation(); if (!S.value) return; $(x[1]).value = S.value; S.value = ''; hand[x[2]] = 1; err(''); sumUp(); }; });
      $('lVk').onclick = function (e) { var b = e.target.closest('[data-k]'); if (b) addV(K[+b.dataset.k]); };
      $('lVa').onclick = function () { addV({ com: K[0] ? K[0].com : 1000 }); };
      $('lV').onclick = function (e) { var x = e.target.closest('[data-x]'); if (x) { x.closest('[data-vr]').remove(); kUp(); sumUp(); } else if (e.target.closest('[data-pick]')) setTimeout(function () { kUp(); sumUp(); }, 0); };
      $('lFb').onclick = function () { $('lFx').hidden = !$('lFx').hidden; $('lFb').textContent = 'C\'est bon'; sumUp(); };
      el.addEventListener('input', function (e) {
        var t = e.target, r = t.closest('[data-vr]'); if (r && t.hasAttribute('data-q')) { if (t.value) r.dataset.hq = 1; else delete r.dataset.hq; }
        if (t.id === 'lT') hand.dest = 1; if (t.id === 'lRc') hand.champ = 1; err(''); sumUp();
      });
      el.addEventListener('change', function (e) {
        var t = e.target; err(''); if (t.id === 'lSi') hand.site = 1; if (t.id === 'lP') return fill();
        if (t.id === 'lC' && !hand.champ) { var cu = fnd(CULTS, function (x) { return x.id === t.value; }); if (cu && cu.champName) $('lRc').value = cu.champName; }
        if (t.name === 'lQui') { qui = t.value; FR.forEach(function (f) { $('lW' + f[0]).value = qui === 'nous' ? '' : qui; }); }
        if (t.id === 'lOld') { $('lOW').hidden = old(); $('lD').closest('.field').querySelector('span').textContent = old() ? 'Jour du départ (même ancien)' : 'Jour du départ'; }
        sumUp();
      });
      fill();
      $('lGo').onclick = function () {
        var p = P(), q = qv(), dest = $('lT').value.replace(/\s+/g, ' ').trim(), dk = $('lD').value || day(); err('');
        if (!(q > 0)) return err('Écrivez la quantité.');
        if (!dest) return err('Écrivez la destination.');
        var vend = readV(el, err); if (!vend) return;
        var vq = vend.reduce(function (t, v) { return t + v.q; }, 0); if (vq > q + 1e-6) return err('Les vendeurs reçoivent ' + a.qty(r3(vq)) + ', plus que les ' + a.qty(q) + ' du chargement.');
        var cu = $('lC') && $('lC').value ? fnd(CULTS, function (x) { return x.id === $('lC').value; }) : null, l = frs(), fr = {}, frais = [], mode = (el.querySelector('input[name=lPm]:checked') || {}).value || '';
        var bn = fnd(l, function (o) { return o.by && !(o.n > 0); }); if (bn) { $('lFx').hidden = false; $('lFb').textContent = 'C\'est bon'; return err('Écrivez le nombre de ' + uLab(bn.u, 2) + ' pour « ' + bn.f[1] + ' ».'); }
        if (l.length && !who1()) return err('Touchez qui paie les frais.');
        if (!$('lPw').hidden && !mode) return err('Touchez comment vous payez les frais : Espèces, Wave…');
        var bp = fnd(l, function (o) { return o.pv && !vend.some(function (V) { return V.id === o.pv; }); }); if (bp) return err('Le vendeur qui paie « ' + bp.f[1] + ' » n\'est pas rempli.');
        l.forEach(function (o) {
          fr[o.f[0]] = o.by ? { m: o.m, u: o.u, n: o.n } : { m: o.m, u: o.u };
          frais.push({ k: o.f[0], m: o.x, txt: o.u === 'u' ? a.qty(q) + ' ' + un(p, q) + ' × ' + a.fmt(o.m) + ' F' : o.by ? a.qty(o.n) + ' ' + uLab(o.u, o.n) + ' × ' + a.fmt(o.m) + ' F' : 'en tout', d: dk, pv: o.pv });
        });
        var o = stk(), stkOn = o.on, sSite = o.site, hq = stkOn ? o.hq : 0, hc = o.champ;
        if (stkOn && !sSite) { $('lPl').open = true; return err('Choisissez le lieu d\'où partent les sacs.'); }
        if (stkOn && hq < o.miss - 1e-6) { $('lPl').open = true; return err(o.typed ? 'Vous avez écrit ' + qn(p, o.typed) + ' récoltés, mais le chargement en prend ' + a.qty(q) + ' : corrigez ou effacez la case « Récoltés ce jour ».' : 'Il n\'y a que ' + qn(p, o.have) + ' en stock à ' + sSite + '. Si le reste vient de votre champ, écrivez-le dans « Récoltés ce jour ».'); }
        /* Jamais de doublon : le même produit, la même destination, le même jour et la même quantité. */
        if (a.dupGate(this, function () { return Promise.resolve((LOTS || []).filter(function (L) { return L.pid === p.id && L.day === dk && +L.q === q && String(L.dest || '').toLowerCase() === dest.toLowerCase(); }).map(function (L) { return 'Chargement du ' + frD(L.day) + ' : ' + qn(L, L.q) + ' de ' + (L.pname || '') + ' pour ' + L.dest; })); }, 'chargement')) return;
        var b = this; b.disabled = true;
        var doc = { kind: 'lot', status: 'cours', pid: p.id, pname: String(p.name || '').slice(0, 120), unit: p.unit || '', q: q, day: dk, dest: dest.slice(0, 60), fr: fr, vend: vend, ventes: [], pertes: [], frais: [], by: a.S.email || '', byName: a.myName(), at: Date.now() };
        if (old()) doc.old = true; if (p.sacKg) doc.sacKg = +p.sacKg; if (cu) { doc.culture = cu.id; doc.cultureName = [cu.cropL, cu.variety].filter(Boolean).join(' · ') + (cu.champName ? ' (' + cu.champName + ')' : ''); }
        /* La récolte d'abord (avec son champ), puis le chargement, puis la sortie du stock (refusée s'il n'y a pas assez : le chargement reste, sans toucher au stock). */
        var S2 = window.SU_STOCK, stkMsg = '';
        if (hq > 0) doc.rec = [{ q: hq, champ: hc, qual: '', site: sSite, d: dk, at: Date.now() }];
        (hq > 0 ? S2.applyMove(p.id, sSite, 'entree', hq, 'Production (récolte, pêche) · ' + hc + ' · récolté au chargement', 'recolte:' + dk) : Promise.resolve())
        .then(function () { return a.db.collection('cultures').add(doc); }).then(function (ref) {
          if (!stkOn) return ref;
          return S2.applyMove(p.id, sSite, 'sortie', q, 'Chargement → ' + dest, 'lot:' + ref.id).then(function () { stkMsg = hq > 0 ? ' · récolte de ' + qn(p, hq) + ' notée' : ' · ' + qn(p, q) + ' sortis du stock de ' + sSite; return ref.update({ stk: { site: sSite, q: q, on: true } }).then(function () { return ref; }); },
            function (e) { stkMsg = ' · le stock n\'a pas bougé (' + (e && e.message === 'NEG' ? 'pas assez en stock' : errOf(e)) + ')'; return ref; });
        }).then(function (ref) {
          a.log('stock', a.myName() + ' a noté un chargement : ' + a.qty(q) + ' ' + un(p, q) + ' de ' + p.name + ' pour ' + dest);
          close(); location.hash = '#/chargements/' + ref.id;
          if (doc.old) return a.toast('Chargement enregistré : reliez maintenant ses factures et ses dépenses déjà notées');
          if (!frais.length) return a.toast('Chargement enregistré' + stkMsg);
          CL.waCall('/wa/lot', { action: 'frais', lot: ref.id, frais: frais, moyen: mode || 'especes', name: a.myName() }).then(function (j) { a.toast('Chargement enregistré' + stkMsg + (j.total ? ' · frais notés dans Dépenses : ' + a.fmt(j.total) + ' F' : '') + (j.pend ? ' · à la charge du vendeur : ' + a.fmt(j.pend) + ' F' : '')); })
            .catch(function (e) { a.toast('Chargement enregistré, mais les frais ne sont pas notés (' + errOf(e) + ') : touchez « + Autre frais » sur sa page.'); });
        }).catch(function (e) { b.disabled = false; err('Refusé (' + errOf(e) + ').'); });
      };
    });
  }

  /* « + Donner à un vendeur » : un nouveau vendeur reçoit une partie de ce qui n'est pas encore donné. */
  function vendSheet(L) {
    var a = A(), c = calc(L), esc = a.esc;
    a.sheet('<h2>Donner à un vendeur</h2><div class="muted small">Pas encore donnés : ' + qn(L, c.notGiven) + '.</div><div id="vV">' + vRow({ q: c.notGiven, com: (known()[0] || {}).com }, 1) + '</div><div class="chips" id="vK"></div><div class="small" id="vE" style="color:var(--rouge)" hidden></div><button class="btn full" id="vGo">Enregistrer</button>', function (el, close) {
      var K = known(), err = function (t) { el.querySelector('#vE').textContent = t; el.querySelector('#vE').hidden = !t; }; vWire(el.querySelector('#vV'));
      el.querySelector('#vK').innerHTML = K.slice(0, 10).map(function (V, i) { return '<button type="button" class="chip" data-k="' + i + '">' + esc(V.name) + '</button>'; }).join('');
      el.querySelector('#vK').onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; var V = K[+b.dataset.k], r = el.querySelector('[data-vr]'); r.querySelector('[data-n]').value = V.name; r.querySelector('[data-t]').value = V.tel || ''; if (V.key) { r.dataset.key = V.key; r.querySelector('[data-ok]').hidden = false; } r.querySelector('[data-c]').value = V.com != null ? V.com : 1000; r.querySelector('[data-g]').checked = V.garde !== false; };
      seen(el.querySelector('[data-x]'), false);
      var cmu = function () { comUp(el, L, L.old); vLook(el.querySelector('[data-vr]'), true); }; el.querySelector('#vV').addEventListener('click', function (e) { if (e.target.closest('[data-pick]')) setTimeout(cmu, 0); }); el.addEventListener('input', cmu); el.addEventListener('change', cmu); el.querySelector('#vK').addEventListener('click', function () { setTimeout(cmu, 0); }); cmu();
      el.querySelector('#vGo').onclick = function () {
        var l = readV(el, err); if (!l) return; if (!l.length) return err('Écrivez le vendeur.');
        var V = l[0], b = this; b.disabled = true;
        lotTx(L.id, function (D) { var g = (D.vend || []).reduce(function (t, x) { return t + (+x.q || 0); }, 0); if (V.q > r3((+D.q || 0) - g) + 1e-6) throw { message: 'il ne reste que ' + a.qty(r3((+D.q || 0) - g)) + ' à donner' }; return { vend: (D.vend || []).concat([V]) }; })
          .then(function () { close(); a.toast(V.name + ' reçoit ' + qn(L, V.q)); }).catch(function (e) { b.disabled = false; err('Refusé (' + errOf(e) + ').'); });
      };
    });
  }
  /* « Il lui reste… » (le propriétaire, 18/12/2026 : « ce qui est déjà vendu, on doit pouvoir dire le client et combien en reste toujours, s'il en reste ») :
     on dit combien il a encore chez lui aujourd'hui ; ce qu'il a reçu devient vendu + perdu + revenu + ce qui reste. Un chargement déjà vendu monte sa quantité si besoin. */
  function restSheet(L, v, c) {
    var a = A(), used = r3(v.sold + v.lost + v.back);
    a.sheet('<h2>Il reste chez ' + a.esc(v.V.name) + '</h2><div class="muted small">Vendu ' + qn(L, v.sold) + (v.lost ? ', perdu ' + a.qty(v.lost) : '') + (v.back ? ', revenu ' + a.qty(v.back) : '') + '. Aujourd\'hui, le logiciel compte ' + qn(L, v.left) + ' chez lui.</div>' +
      '<label class="field"><span>Combien lui reste-t-il ?</span><input class="input" id="rQ" type="number" inputmode="decimal" value="' + v.left + '"></label><div class="small" id="rS"></div><button class="btn full" id="rGo">Enregistrer</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); };
      var show = function () { var n = r3(num($('rQ').value)), g = r3(used + n); $('rS').innerHTML = 'Il aura reçu en tout <b>' + qn(L, g) + '</b>' + (g - v.given > 1e-6 && g - v.given > c.notGiven + 1e-6 ? (L.old ? ' · la quantité du chargement passera à ' + qn(L, r3(c.q + g - v.given - c.notGiven)) : ' · <b style="color:var(--rouge)">plus que ce qui reste à donner (' + qn(L, c.notGiven) + ')</b>') : '') + '.'; };
      $('rQ').oninput = show; show();
      $('rGo').onclick = function () {
        var n = r3(num($('rQ').value)), b = this; if (n < 0) return a.toast('Écrivez un nombre'); b.disabled = true;
        lotTx(L.id, function (D) {
          var vend = (D.vend || []).map(function (x) { return Object.assign({}, x); }), V = fnd(vend, function (x) { return x.id === v.V.id; }); if (!V) throw { message: 'vendeur introuvable' };
          var u = r3((D.ventes || []).filter(function (x) { var sx = SALES[x.id]; return x.v === V.id && !(sx && sx.status === 'annulee'); }).reduce(function (t, x) { return t + (+x.q || 0); }, 0) + (D.pertes || []).filter(function (x) { return x.v === V.id; }).reduce(function (t, x) { return t + (+x.q || 0); }, 0));
          var g = r3(u + n), tot = r3(vend.reduce(function (t, x) { return t + (x.id === V.id ? g : +x.q || 0); }, 0)), res = { vend: vend };
          if (tot > (+D.q || 0) + 1e-6) { if (!D.old) throw { message: 'il ne reste que ' + a.qty(c.notGiven) + ' à donner dans ce chargement' }; res.q = tot; }
          V.q = g; return res;
        }).then(function () { close(); a.toast('Il reste ' + qn(L, n) + ' chez ' + v.V.name); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ').'); });
      };
    });
  }

  /* « Modifier le chargement » (le propriétaire, 18/12/2026 : « normalement on doit pouvoir modifier un chargement », v878) :
     produit (seulement tant qu'aucune vente n'est notée), quantité (jamais moins que ce qui est donné aux vendeurs), jour, destination, culture, « déjà vendu ».
     Les factures, les dépenses et le stock ne bougent pas ; chaque changement est gardé dans « edits ». */
  function editLot(L, c) {
    var a = A(), esc = a.esc, sold = (L.ventes || []).some(function (x) { var s = SALES[x.id]; return !(s && s.status === 'annulee'); });
    var dests = []; (LOTS || []).forEach(function (x) { if (x.dest && dests.indexOf(x.dest) < 0) dests.push(x.dest); });
    var cul = CULTS.slice(); if (L.culture && !fnd(cul, function (x) { return x.id === L.culture; })) cul.unshift({ id: L.culture, cropL: L.cultureName || 'Culture', variety: '' });
    var pr = PRODS.slice(); if (L.pid && !fnd(pr, function (p) { return p.id === L.pid; })) pr.unshift({ id: L.pid, name: L.pname || 'Produit', unit: L.unit, sacKg: L.sacKg });
    var SK = L.stk && L.stk.on;
    a.sheet('<h2>Modifier le chargement</h2><div class="muted small">Les factures et les dépenses déjà notées ne changent pas.' + (SK ? ' Une quantité changée sort ou remet la différence dans le stock de ' + esc(L.stk.site) + '.' : ' Le stock ne change pas.') + '</div>' +
      '<label class="choice" style="margin:8px 0"><input type="checkbox" id="eOld"' + (L.old ? ' checked' : '') + '><b>Chargement déjà vendu</b><span class="small muted"> : ses ventes et ses dépenses étaient déjà dans le logiciel.</span></label>' +
      '<label class="field"><span>Produit</span><select class="input" id="eP"' + (sold ? ' disabled' : '') + '>' + pr.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === L.pid ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label>' +
      (sold ? '<div class="small muted" style="margin:-4px 0 6px">Le produit ne change plus : des ventes sont déjà notées. Pour changer de produit, annulez d\'abord ses factures.</div>' : '') +
      '<label class="field"><span>Quantité (' + esc(un(L, 2)) + ')</span><input class="input" id="eQ" type="number" inputmode="decimal" value="' + (+L.q || '') + '"></label>' +
      (c.given > 0 ? '<div class="small muted" style="margin:-4px 0 6px">Au moins ' + qn(L, c.given) + ' : c\'est ce qui est déjà donné aux vendeurs.</div>' : '') +
      '<label class="field"><span>Jour du départ</span><input class="input" id="eD" type="date" value="' + esc(L.day || day()) + '"></label>' +
      '<label class="field"><span>Destination</span><input class="input" id="eT" value="' + esc(L.dest || '') + '" placeholder="Kaolack, Dakar, Bamako…"></label>' +
      (dests.length ? '<div class="chips" id="eTc">' + dests.slice(0, 8).map(function (d) { return '<button type="button" class="chip" data-d="' + esc(d) + '">' + esc(d) + '</button>'; }).join('') + '</div>' : '') +
      (cul.length ? '<label class="field"><span>Culture (Suivi des cultures)</span><select class="input" id="eC"><option value="">Aucune</option>' + cul.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === L.culture ? ' selected' : '') + '>' + esc([x.cropL, x.variety].filter(Boolean).join(' · ') + (x.champName ? ' (' + x.champName + ')' : '')) + '</option>'; }).join('') + '</select></label>' : '') +
      '<div class="small" id="eE" style="color:var(--rouge)" hidden></div><button class="btn full" id="eGo">Enregistrer les modifications</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, err = function (t) { $('eE').textContent = t; $('eE').hidden = !t; };
      if ($('eTc')) $('eTc').onclick = function (e) { var b = e.target.closest('[data-d]'); if (b) $('eT').value = b.dataset.d; };
      $('eGo').onclick = function () {
        var q = r3(num($('eQ').value)), d = $('eD').value, t = $('eT').value.replace(/\s+/g, ' ').trim(), p = fnd(pr, function (x) { return x.id === $('eP').value; }) || {}, cu = $('eC') && $('eC').value ? fnd(cul, function (x) { return x.id === $('eC').value; }) : null, b = this;
        if (!(q > 0)) return err('Écrivez la quantité.'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return err('Choisissez le jour du départ.'); if (!t) return err('Écrivez la destination.');
        err(''); b.disabled = true;
        var S2 = window.SU_STOCK, dq = SK ? r3(q - (+L.q || 0)) : 0, took = false;
        (dq > 0 ? S2.applyMove(L.pid, L.stk.site, 'sortie', dq, 'Chargement modifié → ' + t, 'lot:' + L.id).then(function () { took = true; }, function (e) { throw { message: e && e.message === 'NEG' ? 'il n\'y a pas assez en stock à ' + L.stk.site + ' pour ' + a.qty(dq) + ' de plus : notez d\'abord la récolte (Notre production › Nouvelle récolte)' : errOf(e) }; }) : Promise.resolve())
        .then(function () { return lotTx(L.id, function (D) {
          var g = r3((D.vend || []).reduce(function (s, x) { return s + (+x.q || 0); }, 0)); if (q < g - 1e-6) throw { message: 'les vendeurs ont déjà reçu ' + a.qty(g) + ' : la quantité ne peut pas être plus petite' };
          if (p.id && p.id !== D.pid && D.stk && D.stk.on) throw { message: 'les sacs sont déjà sortis du stock de ce produit : abandonnez ce chargement et faites-en un nouveau' };
          if (D.stk && D.stk.on && q !== +D.q) var stk2 = Object.assign({}, D.stk, { q: Math.max(0, r3((+D.stk.q || 0) + q - (+D.q || 0))) });
          var live = (D.ventes || []).some(function (x) { var s = SALES[x.id]; return !(s && s.status === 'annulee'); }), up = {}, ch = [], U = { unit: D.unit, sacKg: D.sacKg };
          if (p.id && p.id !== D.pid) { if (live) throw { message: 'des ventes sont déjà notées : le produit ne change plus' }; up.pid = p.id; up.pname = p.name || ''; up.unit = p.unit || ''; up.sacKg = +p.sacKg || 0; ch.push('produit ' + (D.pname || '') + ' → ' + (p.name || '')); }
          if (q !== +D.q) { up.q = q; ch.push('quantité ' + a.qty(+D.q || 0) + ' → ' + a.qty(q) + ' ' + un(U, q)); }
          if (d !== D.day) { up.day = d; ch.push('jour ' + frD(D.day) + ' → ' + frD(d)); }
          if (t !== (D.dest || '')) { up.dest = t; ch.push('destination ' + (D.dest || '—') + ' → ' + t); }
          var cid = cu ? cu.id : ''; if (cid !== (D.culture || '')) { up.culture = cid; up.cultureName = cu ? [cu.cropL, cu.variety].filter(Boolean).join(' · ') + (cu.champName ? ' (' + cu.champName + ')' : '') : ''; ch.push('culture ' + (D.cultureName || 'aucune') + ' → ' + (up.cultureName || 'aucune')); }
          var o = $('eOld').checked; if (o !== !!D.old) { up.old = o; ch.push(o ? 'marqué « déjà vendu »' : 'plus « déjà vendu »'); }
          if (!ch.length) return null;
          if (stk2) up.stk = stk2;
          up.edits = (D.edits || []).concat([{ at: Date.now(), by: (a.S && a.S.email) || '', byName: a.myName ? a.myName() : '', ch: ch.join(' ; ') }]).slice(-30); up.editAt = Date.now();
          return up;
        }); })
        .then(function () { return dq < 0 ? S2.applyMove(L.pid, L.stk.site, 'entree', -dq, 'Chargement modifié → ' + t, 'lot:' + L.id) : null; })
        .then(function () { close(); a.toast('Chargement modifié' + (dq > 0 ? ' · ' + qn(L, dq) + ' de plus sortis du stock' : dq < 0 ? ' · ' + qn(L, -dq) + ' remis dans le stock' : '')); }, function (e) {
          if (took) S2.applyMove(L.pid, L.stk.site, 'entree', dq, 'Chargement pas modifié : remis', 'lot:' + L.id).catch(function () {});
          b.disabled = false; err('Refusé (' + errOf(e) + ').'); });
      };
    });
  }
  /* « Abandonner ce chargement » (le propriétaire, 18/12/2026 : « je veux laisser ce chargement et faire un bon départ avec celui d'hier », v878) :
     seulement s'il n'a ni vente (factures annulées à part), ni avance, ni frais à la charge d'un vendeur. Motif obligatoire. Rien n'est effacé :
     il passe « terminé » avec aband (le relais et l'assistant ne le prennent plus), il ne compte plus nulle part, « Rouvrir le chargement » le reprend. */
  function abLot(L) {
    var a = A();
    var SK = L.stk && L.stk.on && +L.stk.q > 0;
    a.sheet('<h2>Abandonner ce chargement</h2><div class="muted small">' + a.esc(L.pname || '') + ' → ' + a.esc(L.dest || '') + ' du ' + frD(L.day) + '. Il ne comptera plus nulle part. Les factures et les dépenses ne bougent pas.' + (SK ? ' Les ' + a.esc(qn(L, L.stk.q)) + ' reviennent dans le stock de ' + a.esc(L.stk.site) + '.' : ' Le stock ne bouge pas.') + '</div>' +
      '<label class="field"><span>Motif (obligatoire)</span><input class="input" id="abW" placeholder="Ex. : mal noté, refait avec le chargement du 17/12"></label><button class="btn full btn-retirer" id="abGo">Abandonner le chargement</button>', function (el, close) {
      el.querySelector('#abGo').onclick = function () {
        var w = el.querySelector('#abW').value.replace(/\s+/g, ' ').trim(), b = this, back = 0; if (w.length < 3) return a.toast('Écrivez le motif');
        b.disabled = true;
        lotTx(L.id, function (D) { if ((D.ventes || []).some(function (x) { var s = SALES[x.id]; return !(s && s.status === 'annulee'); }) || (D.avances || []).length) throw { message: 'il a des ventes ou une avance : annulez d\'abord ses factures' }; var up = { status: 'fini', aband: true, abAt: Date.now(), abBy: (a.S && a.S.email) || '', abByName: a.myName ? a.myName() : '', abWhy: w, finAt: Date.now() }; if (D.stk && D.stk.on && +D.stk.q > 0) { back = +D.stk.q; up.stk = Object.assign({}, D.stk, { q: 0, ab: back }); } return up; })
          .then(function () { return back > 0 ? window.SU_STOCK.applyMove(L.pid, L.stk.site, 'entree', back, 'Chargement abandonné : ' + w.slice(0, 60), 'lot:' + L.id).catch(function () { a.toast('Les sacs ne sont pas revenus dans le stock : faites une « Entrée de stock » sur la page du produit'); }) : null; })
          .then(function () { close(); a.toast('Chargement abandonné' + (back > 0 ? ' · ' + qn(L, back) + ' remis dans le stock de ' + L.stk.site : '')); location.hash = '#/chargements'; }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
      };
    });
  }
  /* « Modifier » un vendeur du chargement : nom (cherché parmi les clients), téléphone (la facture d'« A vendu » part à ce numéro), quantité reçue (jamais moins que vendu + perdu + revenu),
     commission (pour ses prochaines ventes ; celles déjà faites gardent la leur) et « il la garde ». « Retirer ce vendeur » seulement s'il n'a encore rien : ni vente, ni perte, ni avance, ni frais. */
  function vEdit(L, v, c) {
    var a = A(), V = v.V, used = r3(v.sold + v.lost + v.back);
    var empty = !(L.ventes || []).some(function (x) { var s = SALES[x.id]; return x.v === V.id && !(s && s.status === 'annulee'); }) && !(L.pertes || []).some(function (x) { return x.v === V.id; }) && !(L.avances || []).some(function (x) { return x.v === V.id; }) && !(L.frais || []).some(function (f) { return f.pv === V.id || f.v === V.id; });
    a.sheet('<h2>Modifier le vendeur</h2><div class="muted small">' + a.esc(L.pname || '') + ' → ' + a.esc(L.dest || '') + (used ? ' · déjà vendu, perdu ou revenu : ' + qn(L, used) : '') + '.</div><div id="wV">' + vRow(V) + '</div>' +
      '<div class="small muted">La commission changée compte pour ses prochaines ventes ; les factures déjà faites ne changent pas. Ses factures partent sur son WhatsApp, à ce numéro.</div>' +
      '<label class="choice" id="wN" style="margin:8px 0" hidden><input type="checkbox" id="wNc" checked><div><b>C\'est son nouveau numéro</b><div class="small muted">Ses anciennes factures, sa fiche client et ses autres chargements le prennent aussi. Sinon, il change seulement dans ce chargement.</div></div></label>' +
      '<div class="small" id="wE" style="color:var(--rouge)" hidden></div><button class="btn full" id="wGo">Enregistrer les modifications</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, err = function (t) { $('wE').textContent = t; $('wE').hidden = !t; }, box = $('wV');
      vWire(box); var r = box.querySelector('[data-vr]'); r.dataset.tk = V.id;
      var x = box.querySelector('[data-x]'); if (empty) x.onclick = function () {
        a.ask('Retirer ' + V.name + ' de ce chargement ? Ses ' + qn(L, v.given) + ' redeviennent « pas encore donnés ».', 'Retirer').then(function (ok) { if (!ok) return;
          lotTx(L.id, function (D) { var has = (D.ventes || []).some(function (y) { var s = SALES[y.id]; return y.v === V.id && !(s && s.status === 'annulee'); }) || (D.pertes || []).some(function (y) { return y.v === V.id; }) || (D.avances || []).some(function (y) { return y.v === V.id; }); if (has) throw { message: 'il a déjà des ventes, des pertes ou une avance' }; return { vend: (D.vend || []).filter(function (y) { return y.id !== V.id; }), edits: (D.edits || []).concat([{ at: Date.now(), byName: a.myName ? a.myName() : '', ch: 'vendeur ' + V.name + ' retiré' }]).slice(-30) }; })
            .then(function () { close(); a.toast(V.name + ' retiré du chargement'); }).catch(function (e) { err('Refusé (' + errOf(e) + ').'); }); }); };
      else x.hidden = true;
      var cmu = function () { comUp(el, L, L.old); }; el.addEventListener('input', cmu); el.addEventListener('change', cmu); cmu();
      /* Numéro changé à la main (Cheikh, 25/12/2026 : « on doit pouvoir envoyer les anciennes factures avec le nouveau numéro », v974) : par défaut il change partout, par le relais
         (/wa/lot « numero » = numero_vendeur de l'assistant : mêmes droits, mêmes refus) ; un autre client choisi dans la liste, ou un nom changé, reste dans ce chargement. */
      var neuf = function () { var CL = window.SU_CLIENTS, k0 = CL.keyOf(V.tel || (/^\d{11,15}$/.test(V.key || '') ? V.key : '')), k = CL.keyOf(r.querySelector('[data-t]').value); return k0.length >= 11 && k.length >= 11 && k !== k0 && r.dataset.key === (V.key || undefined) && r.querySelector('[data-n]').value.replace(/\s+/g, ' ').trim() === V.name; };
      var nup = function () { $('wN').hidden = !neuf(); }; el.addEventListener('input', nup); el.addEventListener('change', nup); el.addEventListener('click', function () { setTimeout(nup, 0); });
      $('wGo').onclick = function () {
        var l = readV(el, err); if (!l) return; if (!l.length) return err('Écrivez le vendeur.');
        var N = l[0], b = this, CL = window.SU_CLIENTS, rk = el.querySelector('[data-vr]').dataset.key;
        if (N.tel !== (V.tel || '') && (!rk || rk === V.key) && CL && CL.keyOf) N.key = CL.keyOf(N.tel); /* numéro changé à la main : les prochaines factures vont à ce numéro */
        if (N.q < used - 1e-6) return err('Il a déjà vendu, perdu ou rendu ' + qn(L, used) + ' : la quantité reçue ne peut pas être plus petite.');
        b.disabled = true; var said = '';
        (neuf() && $('wNc').checked ? CL.waCall('/wa/lot', { action: 'numero', lot: L.id, v: V.id, tel: N.tel, name: a.myName() }).then(function (j) { N.tel = j.tel || N.tel; N.key = j.key || N.key; V = Object.assign({}, V, { tel: N.tel, key: N.key }); r.dataset.key = N.key; nup(); said = 'Nouveau numéro de ' + N.name + ' : toutes ses factures partent maintenant au ' + N.tel; }) : Promise.resolve()).then(function () { return lotTx(L.id, function (D) {
          var vend = (D.vend || []).map(function (y) { return Object.assign({}, y); }), W = fnd(vend, function (y) { return y.id === V.id; }); if (!W) throw { message: 'vendeur introuvable' };
          var tot = r3(vend.reduce(function (s, y) { return s + (y.id === V.id ? N.q : +y.q || 0); }, 0)), res = { vend: vend }, ch = [];
          if (tot > (+D.q || 0) + 1e-6) { if (!D.old) throw { message: 'il ne reste que ' + a.qty(r3((+D.q || 0) - (tot - N.q))) + ' à donner dans ce chargement' }; res.q = tot; }
          if (N.name !== W.name) ch.push('nom ' + W.name + ' → ' + N.name); if (N.tel !== (W.tel || '')) ch.push('téléphone ' + (W.tel || '—') + ' → ' + N.tel); if (N.q !== +W.q) ch.push('reçu ' + a.qty(+W.q || 0) + ' → ' + a.qty(N.q));
          if (N.com !== (+W.com || 0)) ch.push('commission ' + a.fmt(+W.com || 0) + ' → ' + a.fmt(N.com) + ' F'); if (N.garde !== (W.garde !== false)) ch.push(N.garde ? 'il garde sa commission' : 'commission payée à part');
          if (!ch.length) return null;
          W.name = N.name; W.tel = N.tel; W.key = N.key; W.q = N.q; W.com = N.com; W.garde = N.garde;
          res.edits = (D.edits || []).concat([{ at: Date.now(), byName: a.myName ? a.myName() : '', ch: W.name + ' : ' + ch.join(' ; ') }]).slice(-30); return res;
        }); }).then(function () { close(); a.toast(said || N.name + ' modifié'); }).catch(function (e) { b.disabled = false; err('Refusé (' + errOf(e) + ').'); });
      };
    });
  }

  /* « + sacs » : le même vendeur reçoit encore une partie. */
  function moreSheet(L, v, c) {
    var a = A();
    a.sheet('<h2>Encore pour ' + a.esc(v.V.name) + '</h2><div class="muted small">Pas encore donnés : ' + qn(L, c.notGiven) + '.</div><label class="field"><span>Quantité en plus</span><input class="input" id="mQ" type="number" inputmode="decimal" value="' + c.notGiven + '"></label><button class="btn full" id="mGo">Enregistrer</button>', function (el, close) {
      el.querySelector('#mGo').onclick = function () {
        var q = r3(num(el.querySelector('#mQ').value)), b = this; if (!(q > 0)) return a.toast('Écrivez la quantité'); b.disabled = true;
        lotTx(L.id, function (D) { var g = (D.vend || []).reduce(function (t, x) { return t + (+x.q || 0); }, 0); if (q > r3((+D.q || 0) - g) + 1e-6) throw { message: 'il ne reste que ' + a.qty(r3((+D.q || 0) - g)) }; return { vend: (D.vend || []).map(function (x) { return x.id === v.V.id ? Object.assign({}, x, { q: r3((+x.q || 0) + q) }) : x; }) }; })
          .then(function () { close(); a.toast(v.V.name + ' reçoit ' + qn(L, q) + ' de plus'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
      };
    });
  }

  /* « A vendu » : une ligne par prix (17 000, 15 000…). Une vraie facture Saloum Agro à crédit au nom du vendeur ; sa commission retirée s'il la garde. */
  function sellSheet(L, v) {
    var a = A(), V = v.V, US = uSell(L), U0 = US[0];
    /* Les cases disent ce qu'on y écrit (le propriétaire, 19/12/2026 : « A vendu : par exemple le prix du sac ; dans sacs, par exemple nombre de sacs », v894).
       Toutes les unités (v910) : « Vendu par » sac, kg ou tonne ; la vente est comptée dans l'unité du chargement (le poids d'un sac est demandé une fois s'il manque),
       et la facture fait juste le montant écrit (relais : `m`). */
    var ph = function (u) { return { q: 'Nombre de ' + uLab(u, 2), p: 'Prix ' + deU(uLab(u, 1)) + ' (CFA)' }; };
    var row = function (u) { var P = ph(u); return '<div class="row lot-px" data-sr style="gap:6px;margin:6px 0;align-items:center"><input class="input" type="number" inputmode="decimal" data-q placeholder="' + a.esc(P.q) + '" aria-label="' + a.esc(P.q) + '" style="flex:1 1 0;min-width:0"><span>×</span><input class="input" type="number" inputmode="numeric" data-p placeholder="' + a.esc(P.p) + '" aria-label="' + a.esc(P.p.replace(' (CFA)', ' en CFA')) + '" style="flex:1 1 0;min-width:0"><button type="button" class="btn ghost btn-retirer" data-x aria-label="Retirer">Retirer</button></div>'; };
    var wLab = 'Poids d\'' + (/^(pièce|tonne|caisse)/.test(un(L, 1)) ? 'une ' : 'un ') + un(L, 1) + ' (kg)';
    a.sheet('<h2>Vente de ' + a.esc(V.name) + '</h2><div class="muted small">' + a.esc(L.pname || '') + ' → ' + a.esc(L.dest || '') + ' · il lui reste ' + qn(L, v.left) + '. Tous les prix du même moment dans une seule vente : une ligne par prix (« + Un autre prix »), une seule facture. Elle part toute seule sur son WhatsApp.</div>' +
      (US.length > 1 ? '<div class="field"><span>Vendu par</span>' + chU('sU', US, U0, function (k) { return uLab(k, 1); }) + '</div>' : '') +
      '<label class="field" id="sWw" hidden><span>' + a.esc(wLab) + '</span><input class="input" id="sW" type="number" inputmode="decimal" placeholder="ex. 100"></label>' +
      '<div id="sR">' + row(U0) + '</div><button type="button" class="btn ghost" id="sA">+ Un autre prix</button><div class="note" id="sT"></div><div class="small" id="sE" style="color:var(--rouge)" hidden></div><button class="btn full" id="sGo">Enregistrer la vente</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); };
      var U = function () { return (el.querySelector('input[name=sU]:checked') || {}).value || U0; };
      var LW = function () { var w = num($('sW').value); return w > 0 && !uF(L, U()) ? Object.assign({}, L, { uKg: w }) : L; };
      var F = function () { return uF(LW(), U()); };
      /* Les lignes, changées dans l'unité du chargement ; m = le montant exact de la ligne (la facture le fait juste). */
      var read = function () { var u = U(), f = F(), l = []; [].forEach.call(el.querySelectorAll('[data-sr]'), function (r) { var q = r3(num(r.querySelector('[data-q]').value)), px = Math.round(num(r.querySelector('[data-p]').value)); if (!(q > 0 || px > 0)) return; if (u === U0) return l.push({ q: q, px: px }); l.push({ q: f ? r3(q * f) : 0, px: f ? Math.round(px / f) : 0, m: Math.round(q * px), u: u, uq: q, upx: px, ok: q > 0 && px > 0 }); }); return l; };
      var amt = function (x) { return x.m || Math.round(x.q * x.px); };
      var uUp = function () {
        var u = U(), P = ph(u); $('sWw').hidden = !(u !== U0 && !uF(L, u));
        [].forEach.call(el.querySelectorAll('[data-sr]'), function (r) { var q1 = r.querySelector('[data-q]'), p1 = r.querySelector('[data-p]'); q1.placeholder = 'Nombre'; p1.placeholder = P.p; q1.setAttribute('aria-label', P.q); p1.setAttribute('aria-label', P.p.replace(' (CFA)', ' en CFA')); }); if (uput) uput();
      };
      var uput = US.length > 1 ? uIn(el, 'sU', '[data-sr] [data-q]', function (k) { return uLab(k, 2); }) : null;
      var sum = function () {
        var l = read(), u = U(), uq = r3(l.reduce(function (t, x) { return t + (x.uq || 0); }, 0)), q = r3(l.reduce(function (t, x) { return t + x.q; }, 0)), g = l.reduce(function (t, x) { return t + amt(x); }, 0), com = V.garde === false ? 0 : Math.min(g, Math.round(q * (+V.com || 0))), due = V.garde === false ? g : g - com, use = Math.min(v.av, due);
        if (u !== U0 && uq && !F()) { $('sT').innerHTML = a.qty(uq) + ' ' + a.esc(uLab(u, uq)) + ' · <b>' + a.fmt(g) + ' F</b><br>Écrivez le ' + a.esc(wLab.charAt(0).toLowerCase() + wLab.slice(1).replace(' (kg)', ' en kg')) + ' : le logiciel compte combien de ' + a.esc(un(L, 2)) + ' cela fait.'; return; }
        $('sT').innerHTML = q ? (u !== U0 ? a.qty(uq) + ' ' + a.esc(uLab(u, uq)) + ' = ' : '') + a.qty(q) + ' ' + a.esc(un(L, q)) + ' · <b>' + a.fmt(g) + ' F</b>' + (V.com ? ' · sa commission ' + a.fmt(Math.round(q * (+V.com || 0))) + ' F' : '') + (V.garde === false ? ' (payée à part) · il doit vous remettre ' + a.fmt(g) + ' F' : ' · il doit vous remettre <b>' + a.fmt(g - com) + ' F</b>') + (use ? '<br>Son avance paie <b>' + a.fmt(use) + ' F</b> de cette facture' + (due - use > 0 ? ' : il devra encore ' + a.fmt(due - use) + ' F.' : (v.av - use > 0 ? ' ; il lui restera ' + a.fmt(v.av - use) + ' F d\'avance.' : '.')) : '') + (q > v.left + 1e-6 ? '<br><b style="color:var(--rouge)">Il ne lui reste que ' + qn(L, v.left) + '.</b>' : '') : (v.av ? 'Son avance de ' + a.fmt(v.av) + ' F paiera cette vente.' : '');
      };
      $('sA').onclick = function () { var d = document.createElement('div'); d.innerHTML = row(U()); $('sR').appendChild(d.firstChild); uUp(); };
      $('sR').onclick = function (e) { var x = e.target.closest('[data-x]'); if (x && el.querySelectorAll('[data-sr]').length > 1) { x.closest('[data-sr]').remove(); sum(); } };
      var xs = function () { var R = el.querySelectorAll('[data-sr]'); [].forEach.call(R, function (r) { var x = r.querySelector('[data-x]'); if (R.length < 2) x.style.setProperty('display', 'none', 'important'); else x.style.removeProperty('display'); }); };
      el.addEventListener('input', sum); el.addEventListener('change', function (e) { if (e.target.name === 'sU') uUp(); sum(); }); el.addEventListener('click', function () { setTimeout(xs, 0); }); xs(); uUp(); sum();
      $('sGo').onclick = function () {
        var l = read(), u = U(), q = r3(l.reduce(function (t, x) { return t + x.q; }, 0)), E = $('sE'), b = this, w = num($('sW').value); E.hidden = true;
        var bad = function (t) { E.textContent = t; E.hidden = false; };
        if (!l.length || l.some(function (x) { return x.u ? !x.ok : !(x.q > 0) || !(x.px > 0); })) return bad('Écrivez la quantité et le prix de chaque ligne.');
        if (u !== U0 && !F()) return bad('Écrivez le ' + wLab.charAt(0).toLowerCase() + wLab.slice(1) + '.');
        if (l.some(function (x) { return !(x.q > 0) || !(x.px > 0); })) return bad('Quantité ou prix trop petit pour compter les ' + un(L, 2) + '.');
        if (q > v.left + 1e-6) return bad('Il ne lui reste que ' + qn(L, v.left) + '.');
        b.disabled = true; b.textContent = 'Enregistrement…';
        var lines = l.map(function (x) { return x.u ? { q: x.q, px: x.px, m: x.m, u: x.u, uq: x.uq, upx: x.upx } : { q: x.q, px: x.px }; });
        /* Le poids d'un sac, écrit ici pour la 1re fois, est gardé sur le chargement (les prochaines ventes en kg ne le redemandent pas). */
        (u !== U0 && !uF(L, u) && w > 0 ? lotTx(L.id, function (D) { var up = { uKg: w }; if (bU(D) === 'sac' && !(+D.sacKg > 0)) up.sacKg = w; return up; }).catch(function () {}) : Promise.resolve())
          .then(function () { return window.SU_CLIENTS.waCall('/wa/lot', { action: 'vente', lot: L.id, v: V.id, lignes: lines, name: a.myName() }); }).then(function (j) {
          close(); a.toast('Facture ' + j.no + ' enregistrée au nom de ' + V.name + ' : ' + a.fmt(j.total) + ' F' + (j.av ? ', dont ' + a.fmt(j.av) + ' F payés avec son avance' : ' (à crédit)') + (j.sent === 'ok' ? ' · partie sur son WhatsApp' : j.sent ? ' · la facture n\'est pas partie sur son WhatsApp (' + j.sent + ')' : ''));
        }).catch(function (e) { b.disabled = false; b.textContent = 'Enregistrer la vente'; bad('Pas enregistré : ' + errOf(e)); });
      };
    });
  }

  /* « A remis l'argent » : le paiement ordinaire de ses factures, les plus anciennes d'abord (aussi celles d'autres chargements). */
  function paySheet(L, v) {
    return remitSheet(L, v);
    var a = A(), V = v.V, CL = window.SU_CLIENTS, key = V.key || (CL.keyOf ? CL.keyOf(V.tel) : '');
    var open = Object.keys(SALES).map(function (k) { return SALES[k]; }).filter(function (s) { return s.clientKey === key && s.status !== 'annulee'; }).map(function (s) {
      var pd = (PAYS[s.id] || []).reduce(function (t, p) { return t + (+p.amount || 0); }, 0); return Object.assign({}, s, { left: Math.max(0, Math.round((+s.total || 0) - pd)) });
    }).filter(function (s) { return s.left > 0; });
    if (!open.length) return a.toast(V.name + ' ne doit rien pour le moment.');
    CL.paySheet(key, V.name, open, { note: 'Ce qu\'il remet paie ses factures de chargement, les plus anciennes d\'abord.' });
  }

  /* « A remis l'argent » quand il a des frais à sa charge (le propriétaire, 18/12/2026 : « c'est plus juste ») : il remet m F ; ses frais payés avec l'argent des ventes
     sont notés en même temps (relais /wa/lot « remise ») : ses factures baissent de m + frais, la caisse reçoit seulement m, et les frais deviennent des dépenses. */
  function remitSheet(L, v) {
    var a = A(), esc = a.esc, fmt = a.fmt, V = v.V, O = v.due, P = window.SU_NEUF(v.fpl);
    a.sheet('<h2>' + esc(V.name) + ' remet l\'argent</h2><div class="muted small">' + (O ? 'Il doit ' + fmt(O) + ' F sur ses ventes notées de ce chargement (ventes moins sa commission).' : 'Aucune vente notée pour lui dans ce chargement : ce qu\'il remet sera gardé comme avance.') + (v.av ? ' Il a déjà ' + fmt(v.av) + ' F d\'avance.' : '') + '</div>' +
      (P.length ? '<div class="field"><span>Frais à sa charge, payés avec l\'argent des ventes</span>' : '<div hidden>') + P.map(function (f) { return '<label class="choice"><input type="checkbox" data-fp="' + esc(f.id) + '" data-m="' + (+f.m || 0) + '" checked><b>' + esc(f.label || 'Frais') + ' : ' + fmt(f.m) + ' F</b><span class="small muted"> ' + esc(f.txt || '') + '</span></label>'; }).join('') + '</div>' +
      '<label class="field"><span>Il vous remet (F)</span><input class="input" id="rM" type="number" inputmode="numeric"></label>' +
      '<div class="field"><span>Comment</span>' + radios('rP', 'especes') + '</div><div id="rV" hidden></div><div class="small" id="rS"></div><div class="small" id="rE" style="color:var(--rouge)" hidden></div><button class="btn full" id="rGo">Enregistrer</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, touched = false;
      var fp = function () { var t = 0, ids = []; [].forEach.call(el.querySelectorAll('[data-fp]'), function (c) { if (c.checked) { t += +c.dataset.m || 0; ids.unshift(c.dataset.fp); } }); return { t: t, ids: ids }; };
      var show = function () {
        var F = fp(), due = O - F.t, m = Math.round(num($('rM').value)); if (!touched && due > 0) { $('rM').value = due; m = due; }
        $('rE').hidden = true;
        /* Frais plus grands que ses ventes notées (le propriétaire, 18/12/2026 : « une fois appuyé sur Enregistrer, ça doit partir ») : on enregistre quand même ; le surplus est une avance. */
        if (F.t > O) { $('rS').innerHTML = (O ? 'Ses factures sont payées (' + fmt(O) + ' F). ' : '') + 'Frais : ' + fmt(F.t) + ' F (notés dans Dépenses en même temps) + ' + fmt(m) + ' F remis.<br>Votre caisse reçoit <b>' + fmt(m) + ' F</b>. <b style="color:var(--vert)">Avance : ' + fmt(F.t - O + m) + ' F</b> (frais et argent remis, plus que ses ventes notées) : gardée dans le chargement, elle paiera ses prochaines ventes dès que vous noterez « A vendu ».'; return; }
        $('rS').innerHTML = (O ? 'Ses factures baissent de <b>' + fmt(Math.min(m + F.t, O)) + ' F</b> : ' : 'Il remet : ') + fmt(m) + ' F remis' + (F.t ? ' + ' + fmt(F.t) + ' F de frais (notés dans Dépenses en même temps)' : '') + '.<br>Votre caisse reçoit <b>' + fmt(m) + ' F</b>.' + (m > Math.max(0, due) ? ' <b style="color:var(--vert)">Avance : ' + fmt(m - Math.max(0, due)) + ' F</b> (plus que ses ventes notées) : gardée dans le chargement, elle paiera ses prochaines ventes dès que vous noterez « A vendu ».' : ' Il devra encore <b>' + fmt(Math.max(0, due - m)) + ' F</b>.');
      };
      el.addEventListener('change', show); $('rM').addEventListener('input', function () { touched = true; show(); }); show();
      /* Le reçu Wave, Orange Money… de ce qu'il remet (v1000) : gardé sur le paiement, comme preuve. */
      var md = function () { return (el.querySelector('input[name=rP]:checked') || {}).value || ''; }, RB = window.SU_PREUVE ? window.SU_PREUVE.box($('rV'), { key: function () { return V.key || V.tel || ''; }, amt: function () { return Math.round(num($('rM').value)); } }) : null, recSet = function () { if (RB) RB.set([md()]); }; el.addEventListener('change', recSet); recSet();
      $('rGo').onclick = function () {
        var F = fp(), m = Math.round(num($('rM').value)), b = this, err = function (t) { $('rE').textContent = t; $('rE').hidden = !t; };
        if (m < 0) return err('Écrivez la somme remise.'); if (!m && !F.t) return err('Écrivez la somme remise.');
        /* Jamais de doublon : le même montant déjà payé aujourd'hui sur ses factures de ce chargement. */
        if (m && a.dupGate(this, function () { var td = day(), out = []; v.rows.forEach(function (r) { (PAYS[r.x.id] || []).forEach(function (p) { if (Math.round(+p.amount || 0) === m && p.at && p.at.toDate && day(p.at.toDate()) === td) out.push('Paiement de ' + fmt(m) + ' F déjà noté aujourd\'hui (' + (r.x.no || 'facture') + ')'); }); }); return Promise.resolve(out); }, 'paiement')) return;
        if (RB && RB.busy()) return err('Le reçu est en train de partir : attendez un instant.');
        b.disabled = true;
        window.SU_CLIENTS.waCall('/wa/lot', { action: 'remise', recu: RB ? RB.get()[md()] : null, lot: L.id, v: V.id, m: m, moyen: (el.querySelector('input[name=rP]:checked') || {}).value || 'especes', frais: F.ids, avance: true, name: a.myName() })
          .then(function (j) { close(); a.toast((j.m ? a.fmt(j.m) + ' F remis' : 'Frais comptés') + (j.av ? ' · dont avance ' + a.fmt(j.av) + ' F' : '') + (j.fp ? ' · frais ' + a.fmt(j.fp) + ' F notés dans Dépenses' : '') + (j.fee ? ' · ' + j.fee : '') + (j.av ? '' : ' · il doit encore ' + a.fmt(j.left) + ' F')); })
          .catch(function (e) { b.disabled = false; err('Refusé (' + errOf(e) + ').'); });
      };
    });
  }
  /* « Modifier » un frais (le propriétaire, 18/12/2026 : « il doit aussi nous permettre de modifier les frais, mais il ne doit pas les enregistrer deux fois ») :
     le même frais est changé (montant, quoi, jour, précision), jamais un 2e ; sa dépense dans Dépenses change avec lui (relais /wa/lot « fraisEdit »).
     Refusé s'il devient pareil à un autre frais du chargement. Un frais déjà compté quand le vendeur a remis l'argent ne se modifie plus ici. */
  function fEdit(L, fid) {
    var a = A(), F = fnd(L.frais, function (x) { return x.id === fid; }); if (!F) return;
    /* Frais déjà compté quand le vendeur a remis l'argent (payé avec l'argent des ventes) : il ne change plus lui-même (ses factures sont déjà payées de ce montant),
       mais on peut l'augmenter : la différence est notée à part, comme un frais « Supplément » du même genre, payé par le vendeur (compté quand il remet l'argent)
       ou par nous (sort de notre caisse). */
    var LK = !!(F.set && !F.pvOld && F.exp), PV = LK ? fnd(L.vend, function (y) { return y.id === F.pv; }) : null, old = Math.round(+F.m || 0);
    var K = FR.concat([['autre', 'Autre frais']]), q = +L.q || 0;
    var ch = function (name, list, cur) { return '<div class="roles">' + list.map(function (k) { return '<label class="choice"><input type="radio" name="' + name + '" value="' + a.esc(k[0]) + '"' + (k[0] === cur ? ' checked' : '') + '><b>' + a.esc(k[1]) + '</b></label>'; }).join('') + '</div>'; };
    /* Plusieurs prix pour un même frais (le propriétaire, 19/12/2026 : « quand ils récoltent, il y a un gars qu'on devait payer 500 F de plus par sac ») :
       une ligne « sacs × prix » par prix, comme « A vendu » ; le montant en tout se calcule tout seul. Les lignes sont relues dans la précision déjà écrite
       (« 58 sacs × 1 500 F + 10 sacs × 2 000 F »), sans rien changer au relais. */
    var t0 = String(F.txt || ''), R0 = [];
    if (F.k === 'autre' && F.label && t0.indexOf(F.label + ' · ') === 0) t0 = t0.slice(F.label.length + 3);
    var Up = '', note0 = t0.replace(/(\d[\d\s,]*?)\s+([^\d×+·]*?)\s*×\s*(\d[\d\s]*?)\s*F\b/g, function (all, qq, ww, pp) { if (!Up) Up = uOf(ww); R0.push({ q: num(qq), px: num(pp) }); return ' '; })
      .replace(/(^|\s)[+·](?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    if (/^en tout$/i.test(note0)) note0 = '';
    if (!R0.length) R0.push({ q: '', px: '' });
    /* Transport des ouvriers : des personnes, pas des sacs (le propriétaire, 19/12/2026) : « Nombre de personnes × Prix par personne ».
       Les autres frais se comptent dans n'importe quelle unité du logiciel (« Compter par » : sac, kg, tonne, caisse…, personne ; v910) : l'unité n'est qu'un mot du calcul. */
    var UL = uFr(L), Ue0 = F.k === 'recolteurs' ? 'p' : (Up && UL.indexOf(Up) >= 0 ? Up : bU(L));
    var uw = function (u, n) { return uLab(u, n); }, upar = function (u) { return parU(uLab(u, 1)); };
    var exT = function (u) { return 'Quelqu\'un payé plus cher ? Ex. ' + (u === 'p' ? '10 personnes × 1 000 F, puis « + Un autre prix » : 2 personnes × 1 500 F' : '48 ' + uLab(u, 48) + ' × 1 500 F, puis « + Un autre prix » : 10 ' + uLab(u, 10) + ' × 2 000 F') + '. Le montant se calcule tout seul.'; };
    var row = function (r, k) { return '<div class="row lot-px" data-er style="gap:6px;margin:6px 0;align-items:center"><input class="input" type="number" inputmode="decimal" data-q placeholder="Nombre de ' + a.esc(uw(k, 2)) + '" aria-label="Nombre de ' + a.esc(uw(k, 2)) + '" value="' + (r.q || '') + '" style="flex:1 1 0;min-width:0"><span>×</span><input class="input" type="number" inputmode="numeric" data-p placeholder="Prix ' + a.esc(upar(k)) + '" aria-label="Prix ' + a.esc(upar(k)) + ' en CFA" value="' + (r.px || '') + '" style="flex:1 1 0;min-width:0"><button type="button" class="btn ghost btn-retirer" data-x aria-label="Retirer">Retirer</button></div>'; };
    a.sheet('<h2>Modifier le frais</h2>' + (LK ? '<div class="note">« ' + a.esc(F.label || 'Frais') + ' » (' + a.fmt(old) + ' F) est déjà compté quand ' + a.esc(PV ? PV.name : 'le vendeur') + ' a remis l\'argent. Écrivez le vrai calcul ci-dessous : la différence sera notée à part, « ' + a.esc(F.label || 'Frais') + ' · Supplément », sans toucher à ce qui est déjà compté, et comptée tout de suite partout (ses factures, Dépenses, Comptes de caisse, bénéfice).</div>' : '<div class="muted small">Le même frais est changé, jamais enregistré une 2e fois' + (F.exp ? ' ; sa dépense dans Dépenses change avec lui' : '') + '.</div>') +
      '<div class="field"' + (LK ? ' hidden' : '') + '><span>Quoi</span>' + ch('eK', K, F.k || 'autre') + '</div>' +
      '<div class="field" id="eUw"' + (F.k === 'recolteurs' ? ' hidden' : '') + '><span>Compter par</span>' + chU('eU', UL, Ue0, function (k) { return uLab(k, 1); }) + '</div>' +
      '<label class="field" id="eLw"' + (F.k === 'autre' && !LK ? '' : ' hidden') + '><span>Nom du frais</span><input class="input" id="eL" value="' + a.esc(F.k === 'autre' ? F.label || '' : '') + '"></label>' +
      '<div class="field"><span id="eRh">Calcul par ' + a.esc(uw(Ue0, 1)) + ' (une ligne par prix)</span><div id="eR">' + R0.map(function (r) { return row(r, Ue0); }).join('') + '</div><button type="button" class="btn ghost" id="eA">+ Un autre prix</button>' +
      '<div class="small muted" id="eRx" style="margin-top:4px">' + a.esc(exT(Ue0)) + '</div></div>' +
      '<label class="field"><span>Montant en tout (F)</span><input class="input" type="number" inputmode="numeric" id="eM" value="' + Math.round(+F.m || 0) + '"></label><div class="note" id="eS" hidden></div>' +
      '<label class="field"><span>Précision (facultatif)</span><input class="input" id="eT" value="' + a.esc(LK ? '' : note0) + '" placeholder="ex. 500 F de plus pour un ouvrier"></label>' +
      (LK ? '<div class="field"><span>Qui a payé la différence</span>' + ch('eW', [[F.pv, (PV ? PV.name : 'Le vendeur') + ' (avec l\'argent des ventes)'], ['', 'Nous (sort de notre caisse)']], F.pv) + '</div><div class="field" id="ePw" hidden><span>Payé en</span>' + radios('eP', 'especes') + '</div>' : '') +
      '<label class="field"><span>Jour</span><input class="input" id="eD" type="date" value="' + a.esc(LK ? day() : F.d || day()) + '"></label><div class="small" id="eE" style="color:var(--rouge)" hidden></div><button class="btn full" id="eGo">Enregistrer les modifications</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, val = function (n) { return (el.querySelector('input[name=' + n + ']:checked') || {}).value || ''; };
      var rows = function () { var l = [], bad = false; [].forEach.call(el.querySelectorAll('[data-er]'), function (r) { var qq = r3(num(r.querySelector('[data-q]').value)), pp = Math.round(num(r.querySelector('[data-p]').value)); if (qq > 0 && pp > 0) l.push({ q: qq, px: pp }); else if (qq > 0 || pp > 0) bad = true; }); return { l: l, bad: bad }; };
      var KK = function () { return LK ? F.k || 'autre' : val('eK') || 'autre'; };
      var UU = function () { return KK() === 'recolteurs' ? 'p' : val('eU') || bU(L); };
      var ltxt = function (l) { return l.map(function (r) { return a.qty(r.q) + ' ' + uw(UU(), r.q) + ' × ' + a.fmt(r.px) + ' F'; }).join(' + '); };
      var kUp = function () { var k = UU(); $('eUw').hidden = KK() === 'recolteurs'; $('eRh').textContent = 'Calcul par ' + uw(k, 1) + ' (une ligne par prix)'; $('eRx').textContent = exT(k); [].forEach.call(el.querySelectorAll('[data-er]'), function (r) { var q1 = r.querySelector('[data-q]'), p1 = r.querySelector('[data-p]'); q1.placeholder = 'Nombre'; p1.placeholder = 'Prix ' + upar(k); q1.setAttribute('aria-label', 'Nombre de ' + uw(k, 2)); p1.setAttribute('aria-label', p1.placeholder + ' en CFA'); }); uput(); };
      var uput = uIn(el, 'eU', '[data-er] [data-q]', function (k) { return uLab(k, 2); }, function () { return KK() === 'recolteurs' ? 'p' : ''; });
      var sum = function () {
        var R = rows(), t = R.l.reduce(function (s, r) { return s + Math.round(r.q * r.px); }, 0), M = $('eM'), S = $('eS');
        M.readOnly = !!R.l.length; M.style.opacity = R.l.length ? '.75' : '';
        if (R.l.length) { M.value = t; S.innerHTML = a.esc(ltxt(R.l)) + ' = <b>' + a.fmt(t) + ' F</b>' + (Math.round(+F.m || 0) !== t ? ' (avant : ' + a.fmt(F.m) + ' F)' : ''); S.hidden = false; } else S.hidden = true;
      };
      el.addEventListener('change', function (e) { $('eLw').hidden = LK || val('eK') !== 'autre'; if ($('ePw')) $('ePw').hidden = !!val('eW'); if (e.target.name === 'eK' || e.target.name === 'eU') { kUp(); sum(); } });
      el.addEventListener('input', function (e) { if (e.target.closest('#eR')) sum(); });
      var xs = function () { var R = el.querySelectorAll('[data-er]'); [].forEach.call(R, function (r) { var x = r.querySelector('[data-x]'); if (R.length < 2) x.style.setProperty('display', 'none', 'important'); else x.style.removeProperty('display'); }); };
      $('eA').onclick = function () { var d = document.createElement('div'); d.innerHTML = row({ q: '', px: '' }, UU()); $('eR').appendChild(d.firstChild); xs(); kUp(); };
      $('eR').onclick = function (e) { var x = e.target.closest('[data-x]'); if (!x) return; var r = x.closest('[data-er]'); if (el.querySelectorAll('[data-er]').length > 1) r.remove(); else [].forEach.call(r.querySelectorAll('input'), function (i) { i.value = ''; }); xs(); sum(); };
      xs(); kUp(); sum();
      $('eGo').onclick = function () {
        var R = rows(), k = val('eK') || 'autre', m = Math.round(num($('eM').value)), lab = $('eL').value.trim(), note = $('eT').value.trim(), b = this, err = function (t) { $('eE').textContent = t; $('eE').hidden = !t; };
        if (R.bad) return err('Écrivez les ' + uw(UU(), 2) + ' et le prix de chaque ligne (ou retirez la ligne).');
        if (R.l.length) m = R.l.reduce(function (s, r) { return s + Math.round(r.q * r.px); }, 0);
        if (!(m > 0)) return err('Écrivez le montant.');
        if (LK) {
          var dif = m - old, ex = R.l.slice(0), r0 = R0.filter(function (r) { return r.q > 0 && r.px > 0; });
          if (!(dif > 0)) return err('Ce frais est déjà compté (' + a.fmt(old) + ' F) : écrivez un calcul plus élevé ; seule la différence est notée.');
          if (r0.length && r0.every(function (r, i) { return ex[i] && ex[i].q === r.q && ex[i].px === r.px; })) ex = ex.slice(r0.length);
          var st = 'Supplément · ' + (ex.length ? ltxt(ex) : a.fmt(old) + ' F → ' + a.fmt(m) + ' F') + (note ? ' · ' + note : ''), w = val('eW');
          b.disabled = true;
          return window.SU_CLIENTS.waCall('/wa/lot', { action: 'frais', lot: L.id, moyen: (el.querySelector('input[name=eP]:checked') || {}).value || 'especes', name: a.myName(), frais: [{ k: F.k || 'autre', label: F.label || '', m: dif, txt: st.slice(0, 80), d: $('eD').value || day(), pv: w }] })
            .then(function () {
              if (!w) { close(); return a.toast('Supplément de ' + a.fmt(dif) + ' F noté dans Dépenses'); }
              /* Payé par le vendeur (le propriétaire, 19/12/2026 : « après la modification, la mise à jour doit être appliquée partout où la modification les concerne », v892) :
                 compté tout de suite, comme le frais déjà compté (« A remis l'argent » de 0 F avec seulement ce supplément) : ses factures baissent d'autant (ou une avance
                 payée par ses frais s'il ne doit plus rien), et la dépense entre dans Dépenses, Comptes de caisse, le Suivi des cultures et le bénéfice ; la caisse ne bouge pas. */
              var nm = PV ? PV.name : 'le vendeur';
              return a.db.collection('cultures').doc(L.id).get().then(function (d) {
                var F2 = ((d.data() || {}).frais || []).filter(function (x) { return x.pend && x.pv === w && Math.round(+x.m || 0) === dif && x.txt === st.slice(0, 80); }).sort(function (x, y) { return (+y.at || 0) - (+x.at || 0); })[0];
                if (!F2) throw new Error('frais introuvable');
                return window.SU_CLIENTS.waCall('/wa/lot', { action: 'remise', lot: L.id, v: w, m: 0, moyen: 'especes', frais: [F2.id], avance: true, name: a.myName() });
              }).then(function (j) { close(); a.toast('Supplément de ' + a.fmt(dif) + ' F compté partout : ce que doit ' + nm + ' baisse d\'autant' + (j && j.av ? ' (dont ' + a.fmt(j.av) + ' F en avance : ses factures étaient déjà payées)' : '') + ', dépense notée dans Dépenses'); },
                function () { close(); a.toast('Supplément de ' + a.fmt(dif) + ' F noté, à la charge de ' + nm + ' : il sera compté quand il remettra l\'argent'); });
            }).catch(function (e) { b.disabled = false; err('Refusé (' + errOf(e) + ').'); });
        }
        if (k === 'autre' && !lab) return err('Écrivez le nom du frais.');
        var dup = (L.frais || []).filter(function (x) { return x.id !== F.id && !x.del && x.k === k && Math.round(+x.m || 0) === m && (k !== 'autre' || String(x.label || '').trim().toLowerCase() === lab.toLowerCase()); })[0];
        if (dup) return err('Ce frais existe déjà dans ce chargement : ' + (dup.label || k) + ' ' + a.fmt(dup.m) + ' F' + (dup.d ? ' le ' + frD(dup.d) : '') + '. Il ne sera pas enregistré deux fois.');
        var txt = (R.l.length ? ltxt(R.l) : 'en tout') + (note ? ' · ' + note : '');
        if (k === 'autre' && lab && (lab + ' · ' + txt).length <= 80) txt = lab + ' · ' + txt;
        b.disabled = true;
        window.SU_CLIENTS.waCall('/wa/lot', { action: 'fraisEdit', lot: L.id, fid: F.id, k: k, label: lab, m: m, txt: txt.slice(0, 80), d: $('eD').value || F.d || day(), name: a.myName() })
          .then(function () { close(); a.toast('Frais modifié : ' + a.fmt(m) + ' F' + (F.exp ? ', et sa dépense aussi' : '')); }).catch(function (e) { b.disabled = false; err('Refusé (' + errOf(e) + ').'); });
      };
    });
  }
  /* Un frais « à sa charge » que nous payons finalement (ou que nous lui avons remboursé) : il devient une dépense ordinaire, payée par nous. */
  function setlSheet(L, fid) {
    var a = A(), F = fnd(L.frais, function (x) { return x.id === fid && x.pend; }); if (!F) return;
    a.sheet('<h2>' + a.esc(F.label || 'Frais') + ' payé par nous</h2><div class="muted small">' + a.fmt(F.m) + ' F sortent de notre caisse (dépense Saloum Agro) ; le vendeur ne le retire plus de ce qu\'il remet.</div><div class="field"><span>Payé en</span>' + radios('sP', 'especes') + '</div><button class="btn full" id="sGo">Enregistrer</button>', function (el, close) {
      el.querySelector('#sGo').onclick = function () {
        var b = this; b.disabled = true;
        window.SU_CLIENTS.waCall('/wa/lot', { action: 'frais', lot: L.id, moyen: el.querySelector('input[name=sP]:checked').value, name: a.myName(), frais: [{ settle: F.id }] })
          .then(function () { close(); a.toast('Frais noté dans Dépenses, payé par nous'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
      };
    });
  }

  /* « Payé par … finalement » (le propriétaire, 24/12/2026 : « tous les frais sont payés par Babacar sur l'argent de la vente, y compris les 500 F », v970) : l'inverse.
     Un frais noté « payé par nous » passe à la charge du vendeur, puis il est compté tout de suite (relais : « frais » avec paye, puis « remise » de 0 F) : sa dépense à nous est
     annulée, une dépense payée par lui la remplace, ce qu'il doit baisse d'autant. Pas pour les frais Wave d'un envoi : ils sont déjà dans la somme qu'il a envoyée. */
  function canPv(F) { return !!(F.id && F.exp && !F.pend && !F.pv && !F.link && F.k !== 'commission' && !/^frais (wave|orange|om\b)/i.test(F.label || '')); }
  function pvSheet(L, fid) {
    var a = A(), F = fnd(L.frais, function (x) { return x.id === fid && canPv(x); }), VS = L.vend || []; if (!F || !VS.length) return;
    a.sheet('<h2>' + a.esc(F.label || 'Frais') + ' payé par le vendeur</h2><div class="muted small">' + a.fmt(F.m) + ' F payés avec l\'argent des ventes, pas par nous : ce que le vendeur doit remettre baisse de ' + a.fmt(F.m) + ' F, et cette somme revient dans notre caisse. Le total des frais et le bénéfice ne changent pas.</div>' +
      '<div class="field"' + (VS.length > 1 ? '' : ' hidden') + '><span>Quel vendeur</span><div class="roles">' + VS.map(function (V, i) { return '<label class="choice"><input type="radio" name="pvV" value="' + a.esc(V.id) + '"' + (i ? '' : ' checked') + '><b>' + a.esc(V.name) + '</b></label>'; }).join('') + '</div></div><button class="btn full" id="pvGo">Enregistrer</button>', function (el, close) {
      el.querySelector('#pvGo').onclick = function () {
        var b = this, v = (el.querySelector('input[name=pvV]:checked') || {}).value, W = window.SU_CLIENTS.waCall, nm = (fnd(VS, function (x) { return x.id === v; }) || {}).name || 'le vendeur'; b.disabled = true;
        W('/wa/lot', { action: 'frais', lot: L.id, moyen: 'especes', name: a.myName(), frais: [{ paye: F.id, pv: v }] }).then(function () {
          return W('/wa/lot', { action: 'remise', lot: L.id, v: v, m: 0, moyen: 'especes', frais: [F.id], avance: true, name: a.myName() }).then(function () { close(); a.toast(a.fmt(F.m) + ' F payés par ' + nm + ' : ce qu\'il doit baisse d\'autant, sa facture et Dépenses suivent'); },
            function () { close(); a.toast('Frais à la charge de ' + nm + ' : il sera compté quand il remettra l\'argent'); });
        }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
      };
    });
  }
  /* « Réunir avec … » (même jour : « ajouter les 500 F dans récolte, et l'effacer là où il est maintenant ») : deux frais du même nom deviennent une seule ligne et une seule dépense,
     payés par celui qui paie le plus gros. La touche est sur le plus petit des deux. */
  function joinTo(L, F) {
    var nm = function (x) { return x.k + '|' + String(x.label || '').trim().toLowerCase(); }, m = Math.round(+F.m || 0); if (!F.id || F.k === 'commission' || F.link || F.del) return null;
    return (L.frais || []).filter(function (x) { var e = EXPS[x.exp]; return x !== F && x.id && !x.link && !x.del && nm(x) === nm(F) && !(e && e.status === 'annulee') && (!F.pv || F.pv === x.pv) && (+x.m > m || (+x.m === m && L.frais.indexOf(x) < L.frais.indexOf(F))); }).sort(function (x, y) { return (+y.m || 0) - (+x.m || 0); })[0] || null;
  }
  function joinSheet(L, fid) {
    var a = A(), F = fnd(L.frais, function (x) { return x.id === fid; }), T = F && joinTo(L, F), V = T && T.pv ? fnd(L.vend, function (y) { return y.id === T.pv; }) : null; if (!T) return;
    a.sheet('<h2>Réunir deux frais</h2><div class="card list"><div class="item"><span class="grow">' + a.esc(T.label || 'Frais') + '<div class="small muted">' + a.esc(T.txt || '') + '</div></span><span>' + a.fmt(T.m) + ' F</span></div><div class="item"><span class="grow">' + a.esc(F.label || 'Frais') + '<div class="small muted">' + a.esc(F.txt || '') + '</div></span><span>' + a.fmt(F.m) + ' F</span></div><div class="item"><b class="grow">Une seule ligne : ' + a.esc(T.label || 'Frais') + '</b><b>' + a.fmt((+T.m || 0) + (+F.m || 0)) + ' F</b></div></div>' +
      '<div class="note small" style="margin-top:8px"><span>Payé par <b>' + a.esc(V ? V.name : 'nous') + '</b>' + (V ? ' avec l\'argent des ventes' : '') + '.' + (V && !F.pv ? ' Les ' + a.fmt(F.m) + ' F étaient notés « payés par nous » : ils reviennent dans notre caisse, et ce que ' + a.esc(V.name) + ' doit remettre baisse d\'autant.' : '') + ' La ligne de ' + a.fmt(F.m) + ' F disparaît du chargement ; sa dépense est réunie avec l\'autre, rien n\'est compté deux fois.</span></div><button class="btn full" id="jGo">Réunir</button>', function (el, close) {
      el.querySelector('#jGo').onclick = function () {
        var b = this; b.disabled = true;
        window.SU_CLIENTS.waCall('/wa/lot', { action: 'frais', lot: L.id, moyen: 'especes', name: a.myName(), frais: [{ joint: F.id, to: T.id }] })
          .then(function () { close(); a.toast((T.label || 'Frais') + ' : ' + a.fmt((+T.m || 0) + (+F.m || 0)) + ' F, une seule ligne'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
      };
    });
  }

  /* « Perdus ou revenus » : abîmés, volés, pourris… ou revenus chez nous. Ils ne sont plus chez le vendeur. */
  function lossSheet(L, v) {
    var a = A();
    a.sheet('<h2>Perdus ou revenus</h2><div class="muted small">' + a.esc(v.V.name) + ' a encore ' + qn(L, v.left) + '.</div><label class="field"><span>Quantité</span><input class="input" id="pQ" type="number" inputmode="decimal"></label>' +
      '<div class="field"><span>Quoi</span><div class="roles"><label class="choice"><input type="radio" name="pK" value="perte" checked><b>Perdus ou abîmés</b></label><label class="choice"><input type="radio" name="pK" value="retour"><b>Revenus chez nous</b></label></div></div>' +
      '<label class="field"><span>Précision (facultatif)</span><input class="input" id="pW" placeholder="pourris, volés…"></label><button class="btn full" id="pGo">Enregistrer</button>', function (el, close) {
      el.querySelector('#pGo').onclick = function () {
        var q = r3(num(el.querySelector('#pQ').value)), k = el.querySelector('input[name=pK]:checked').value, b = this;
        if (!(q > 0)) return a.toast('Écrivez la quantité'); if (q > v.left + 1e-6) return a.toast('Il ne lui reste que ' + a.qty(v.left));
        b.disabled = true;
        var row = { v: v.V.id, q: q, k: k, why: el.querySelector('#pW').value.trim().slice(0, 80), d: day(), at: Date.now(), by: a.S.email || '' };
        /* Revenus d'un chargement sorti du stock : ils rentrent dans le stock du lieu d'où ils sont partis (19/12/2026). */
        if (k === 'retour' && L.stk && L.stk.on && L.stk.site) return window.SU_STOCK.applyMove(L.pid, L.stk.site, 'entree', q, 'Revenus du chargement · ' + v.V.name, 'lot:' + L.id)
          .then(function () { row.stk = true; return lotTx(L.id, function (D) { return { pertes: (D.pertes || []).concat([row]), stk: Object.assign({}, D.stk, { q: Math.max(0, r3((+(D.stk || {}).q || 0) - q)) }) }; }); })
          .then(function () { close(); a.toast('Noté : revenus chez nous, remis dans le stock de ' + L.stk.site); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
        a.db.collection('cultures').doc(L.id).update({ pertes: firebase.firestore.FieldValue.arrayUnion(row) })
          .then(function () { close(); a.toast(k === 'retour' ? 'Noté : revenus chez nous' : 'Noté : perdus'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
      };
    });
  }

  /* Commission payée à part (quand le vendeur ne la garde pas) : une dépense « Commission vendeur ». */
  function comSheet(L, v) {
    var a = A();
    a.sheet('<h2>Payer la commission de ' + a.esc(v.V.name) + '</h2><label class="field"><span>Montant (F)</span><input class="input" id="cM" type="number" inputmode="numeric" value="' + v.comDue + '"></label><div class="field"><span>Payé en</span>' + radios('cP', 'especes') + '</div><button class="btn full" id="cGo">Enregistrer</button>', function (el, close) {
      var FE = window.SU_FRAIS(el, { sel: 'cP', amt: function () { return Math.round(num(el.querySelector('#cM').value)); }, what: 'commission de ' + v.V.name, put: function (D) { window.SU_CLIENTS.waCall('/wa/lot', { action: 'frais', lot: L.id, moyen: D.mode, name: a.myName(), frais: [{ k: 'autre', cat: 'banque', label: feLab(D.mode), m: D.m, d: D.day, txt: D.what.slice(0, 80) }] }).then(function () { a.toast('Frais de paiement : ' + a.fmt(D.m) + ' F notés dans Dépenses et dans ce chargement'); }, function (e) { a.toast('Frais de paiement pas notés (' + errOf(e) + ')'); }); } });
      el.querySelector('#cGo').onclick = function () {
        var m = Math.round(num(el.querySelector('#cM').value)), b = this; if (!(m > 0)) return a.toast('Écrivez le montant'); b.disabled = true;
        window.SU_CLIENTS.waCall('/wa/lot', { action: 'frais', lot: L.id, moyen: el.querySelector('input[name=cP]:checked').value, name: a.myName(), frais: [{ k: 'commission', m: m, v: v.V.id, txt: 'Commission de ' + v.V.name + ' (' + a.qty(v.sold) + ' ' + un(L, v.sold) + ' vendus)', d: day() }] })
          .then(function () { close(); a.toast('Commission payée, notée dans Dépenses'); FE.save(); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
      };
    });
  }

  /* « + Autre frais » : récolte, transport, déchargement, taxe de la mairie (juuti) ou autre, par unité ou en tout. */
  /* Toutes les cases visibles dans la fenêtre (le propriétaire, 18/12/2026 : « quand on appuie sur Autre frais, toutes les cases doivent apparaître ») :
     Quoi, en tout / par unité et Qui le paie sont des choix à toucher, comme « Payé en », plus des listes qui s'ouvrent au-dessus de l'écran. */
  function fraisSheet(L) {
    var a = A(), K = FR.concat([['autre', 'Autre frais']]);
    /* Toutes les unités du logiciel (v910) : par sac (tout le chargement), par kg ou par tonne (le nombre s'écrit à la main : rien n'est proposé, 19/12/2026), par caisse, litre…, par personne. */
    var OU = uFr(L).filter(function (k) { return k !== bU(L); });
    var ch = function (name, list, cur) { return '<div class="roles">' + list.map(function (k) { return '<label class="choice"><input type="radio" name="' + name + '" value="' + a.esc(k[0]) + '"' + (k[0] === cur ? ' checked' : '') + '><b>' + a.esc(k[1]) + '</b></label>'; }).join('') + '</div>'; };
    a.sheet('<h2>Ajouter un frais</h2><div class="field"><span>Quoi</span>' + ch('fK', K, 'recolte') + '</div>' +
      '<label class="field" id="fLw" hidden><span>Nom du frais</span><input class="input" id="fL" placeholder="gardiennage, sacs vides…"></label>' +
      '<label class="field"><span id="fMl">Montant en tout (F)</span><input class="input" type="number" inputmode="numeric" id="fM" placeholder="Montant en tout (CFA)"></label>' +
      '<div class="field"><span>Ce montant est</span>' + ch('fU', [['t', 'En tout'], ['u', 'Par ' + un(L, 1) + ' (' + a.qty(+L.q || 0) + ' ' + un(L, +L.q || 0) + ')']].concat(OU.map(function (k) { return [k, 'Par ' + uLab(k, 1)]; })), 't') + '</div>' +
      '<label class="field" id="fNw"><span id="fNl">Nombre de personnes</span><input class="input" type="number" inputmode="decimal" id="fN"></label>' +
      '<label class="field"><span>Jour</span><input class="input" id="fD" type="date" value="' + day() + '"></label>' +
      ((L.vend || []).length ? '<div class="field"><span>Qui le paie</span>' + ch('fW', [['', 'Nous (sort de notre caisse)']].concat(L.vend.map(function (V) { return [V.id, V.name + ' (avec l\'argent des ventes)']; })), '') + '</div>' : '') +
      '<div class="field" id="fPw"><span>Payé en</span>' + radios('fP', 'especes') + '</div><div class="small muted" id="fWh" hidden>Rien ne sort de votre caisse : ce frais est retiré de ce qu\'il doit et noté dans Dépenses quand il remet l\'argent.</div><button class="btn full" id="fGo">Enregistrer</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, val = function (n) { return (el.querySelector('input[name=' + n + ']:checked') || {}).value || ''; };
      /* Transport des ouvriers : par personne ou en tout, jamais par sac (le propriétaire, 19/12/2026). */
      var shw = function (n, on) { if (on) n.style.removeProperty('display'); else n.style.setProperty('display', 'none', 'important'); }, fu = function (v) { return el.querySelector('input[name=fU][value=' + v + ']'); };
      var kUp = function () {
        var pp = val('fK') === 'recolteurs'; ['u'].concat(OU).forEach(function (k) { shw(fu(k).closest('label'), !pp || k === 'p'); }); if (pp && val('fU') !== 'p') fu('t').checked = true;
        var u = val('fU') || 't', N = $('fN'); shw($('fNw'), u !== 't' && u !== 'u'); $('fNl').textContent = N.placeholder = 'Nombre de ' + uLab(u, 2); var mp = mPh(u, L); $('fMl').textContent = mp + ' (F)'; $('fM').placeholder = mp + ' (CFA)'; $('fM').setAttribute('aria-label', mp + ' en CFA');
        if (N.dataset.u !== u) { N.dataset.u = u; N.value = ''; } if (uput) uput();
      }, uput = null;
      uput = uIn(el, 'fU', '#fM', function (k) { return k === 't' ? 'en tout' : 'par ' + (k === 'u' ? un(L, 1) : uLab(k, 1)); });
      el.addEventListener('change', function () { var w = val('fW'); $('fPw').hidden = !!w; $('fWh').hidden = !w; $('fLw').hidden = val('fK') !== 'autre'; kUp(); }); kUp();
      var FE = window.SU_FRAIS(el, { sel: 'fP', off: function () { return !!val('fW'); }, amt: function () { var u = val('fU') || 't', m = num($('fM').value); return Math.round(u === 't' ? m : u === 'u' ? m * (+L.q || 0) : m * num($('fN').value)); }, day: function () { return $('fD').value; }, what: function () { var k = val('fK'); return k === 'autre' ? $('fL').value.trim() : (fnd(K, function (z) { return z[0] === k; }) || ['', 'frais'])[1]; }, put: function (D) { window.SU_CLIENTS.waCall('/wa/lot', { action: 'frais', lot: L.id, moyen: D.mode, name: a.myName(), frais: [{ k: 'autre', cat: 'banque', label: feLab(D.mode), m: D.m, d: D.day, txt: D.what.slice(0, 80) }] }).then(function () { a.toast('Frais de paiement : ' + a.fmt(D.m) + ' F notés dans Dépenses et dans ce chargement'); }, function (e) { a.toast('Frais de paiement pas notés (' + errOf(e) + ')'); }); } });
      $('fGo').onclick = function () {
        var k = val('fK') || 'recolte', m = Math.round(num($('fM').value)), u = val('fU') || 't', q = +L.q || 0, b = this; if (!(m > 0)) return a.toast('Écrivez le montant');
        var byN = u !== 't' && u !== 'u', np = byN ? (u === 'p' ? Math.round(num($('fN').value)) : r3(num($('fN').value))) : 0; if (byN && !(np > 0)) return a.toast('Écrivez le nombre de ' + uLab(u, 2));
        if (k === 'autre' && !$('fL').value.trim()) return a.toast('Écrivez le nom du frais');
        /* Jamais de doublon (le propriétaire, 18/12/2026 : « le doublon des frais, empêcher ») : le même frais, du même montant, déjà noté dans ce chargement
           (ou relié depuis Dépenses) est montré au-dessus de la touche ; il faut toucher une 2e fois pour l'enregistrer quand même. */
        var tot = u === 'u' ? Math.round(m * q) : byN ? Math.round(m * np) : m, lab = $('fL').value.trim().toLowerCase();
        /* « Pour qu'il n'y ait jamais de doublons » : refusé, pas seulement signalé (le relais refuse aussi). */
        var dup = (L.frais || []).filter(function (f) { return !f.del && f.k === k && Math.round(+f.m || 0) === tot && (k !== 'autre' || String(f.label || '').trim().toLowerCase() === lab); })[0];
        if (dup) return a.toast('Déjà noté dans ce chargement : ' + (dup.label || k) + ' ' + a.fmt(dup.m) + ' F' + (dup.d ? ' le ' + frD(dup.d) : '') + '. Si c\'est un autre frais pareil, choisissez « Autre frais » et donnez-lui son propre nom (ex. « Transport 2e voyage »).');
        b.disabled = true;
        window.SU_CLIENTS.waCall('/wa/lot', { action: 'frais', lot: L.id, moyen: el.querySelector('input[name=fP]:checked').value, name: a.myName(), frais: [{ k: k, label: $('fL').value.trim(), m: tot, txt: (k === 'autre' ? $('fL').value.trim() + ' · ' : '') + (u === 'u' ? a.qty(q) + ' ' + un(L, q) + ' × ' + a.fmt(m) + ' F' : byN ? a.qty(np) + ' ' + uLab(u, np) + ' × ' + a.fmt(m) + ' F' : 'en tout'), d: $('fD').value || day(), pv: val('fW') }] })
          .then(function (j) { close(); a.toast(j.pend ? 'Frais à la charge du vendeur : ' + a.fmt(j.pend) + ' F' : 'Frais noté dans Dépenses : ' + a.fmt(j.total) + ' F, au ' + frD($('fD').value || day())); if (!j.pend) FE.save(); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + errOf(e) + ')'); });
      };
    });
  }

  /* « Remettre le stock juste » (le propriétaire, 19/12/2026 : le stock de MANIOC disait 46,667 sacs alors que le magasin de Ngayen Daour est vide
     et que Babacar Yade a 58 sacs du dernier chargement et 4 sacs qui restent du chargement de 44 ; v900) :
     les chargements faits avant la v898 laissaient leurs sacs dans le stock jusqu'à leur vente. Ici on dit, pour chaque vendeur, ce qui lui reste
     vraiment, et combien de sacs sont vraiment au magasin. Chaque chargement est relié au stock (stk.on, link) : ses prochaines ventes ne sortent
     plus rien du stock (relais lotSell → nostock). Puis le stock du magasin est remis juste par de vrais mouvements :
     1) les sacs chez les vendeurs qui n'étaient pas comptés dans le stock = récolte pas comptée (« d'après les chargements », sans champ) ;
     2) les sacs chez les vendeurs sortent du stock (« Chargements : sacs chez les vendeurs ») ; 3) correction au nombre compté au magasin. */
  function oldLots(pid) { return (LOTS || []).filter(function (L) { return L.pid === pid && !(L.stk && L.stk.on) && (L.vend || []).length; }); }
  function syncSheet(pid) {
    var a = A(), esc = a.esc, SS = window.SU_STOCK, p = fnd(PRODS, function (x) { return x.id === pid; }), lots = oldLots(pid);
    if (!p) return a.toast('Produit introuvable');
    if (!lots.length) return a.toast('Tous les chargements de ce produit sont déjà reliés au stock.');
    var SITES = (SS && SS.SITES) || [], stk = p.stock || {}, U = function (n) { return un({ unit: p.unit, sacKg: p.sacKg }, n); };
    var site0 = Object.keys(stk).filter(function (k) { return SITES.indexOf(k) >= 0; }).sort(function (x, y) { return (+stk[y] || 0) - (+stk[x] || 0); })[0] || (SITES.indexOf('Ngayen Daour') >= 0 ? 'Ngayen Daour' : SITES[0] || 'Principal');
    var rows = [];
    var html = lots.map(function (L) {
      var c = calc(L), st = L.aband ? ' · abandonné' : L.status === 'fini' ? ' · terminé' : '';
      /* Sacs déjà vendus et encaissés par des factures pas encore reliées (le propriétaire, 19/12/2026 : « les 40 sacs du chargement de 44 sacs, on les a déjà encaissés ») : on relie d'abord ces factures, puis on dit ce qui reste. */
      return '<div class="item" style="background:var(--fond,#f6f6f6);display:block"><b>Chargement du ' + esc(frD(L.day)) + (L.dest ? ' · ' + esc(L.dest) : '') + ' · ' + qn(L, c.q) + esc(st) + '</b><div class="row" style="justify-content:space-between;gap:8px;align-items:center;margin-top:4px"><span class="small muted">' + (c.sold > 0 ? 'Factures reliées : ' + qn(L, c.sold) + ' vendus' : 'Aucune facture reliée : des ' + esc(U(2)) + ' déjà vendus et encaissés ?') + '</span><button type="button" class="btn sm ghost" data-lk="' + esc(L.id) + '">Relier les factures déjà faites</button></div><div class="row" style="justify-content:space-between;gap:8px;align-items:center;margin-top:4px"><span class="small muted">' + (c.frais > 0 ? 'Frais reliés : ' + a.fmt(c.frais) + ' F' : 'Aucune dépense reliée (récolte, transport…)') + '</span><button type="button" class="btn sm ghost" data-le="' + esc(L.id) + '">Relier les dépenses déjà notées</button></div></div>' +
        c.V.map(function (v) { var i = rows.length; rows.push({ L: L, v: v }); return '<div class="item"><div class="grow"><b>' + esc(v.V.name || 'Vendeur') + '</b><div class="small muted">reçu ' + a.qty(v.given) + ' · vendu ' + a.qty(v.sold) + (v.lost ? ' · perdu ' + a.qty(v.lost) : '') + (v.back ? ' · revenu ' + a.qty(v.back) : '') + '</div></div><label style="display:flex;align-items:center;gap:6px"><span class="small muted">il lui reste</span><input class="input" data-sr="' + i + '" type="text" inputmode="decimal" style="width:84px" value="' + (L.aband && !c.sold ? 0 : Math.max(0, v.left)) + '"></label></div>'; }).join('');
    }).join('');
    a.sheet('<h2>Remettre le stock juste</h2><div class="small muted">' + esc(p.name || '') + ' · Les chargements faits avant le 19/12/2026 laissaient leurs sacs dans le stock jusqu\'à leur vente. Dites ce qui reste vraiment chez chaque vendeur et au magasin : le logiciel remet le stock juste, et les prochaines ventes de ces chargements ne sortiront plus rien du stock (les sacs sont déjà dehors).</div>' +
      '<div class="card list" style="margin-top:8px">' + html + '</div>' +
      (SITES.length > 1 ? '<label class="field"><span>Magasin</span><select class="input" id="syS">' + SITES.map(function (x) { return '<option' + (x === site0 ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') +
      '<label class="field"><span>' + esc(U(2)) + ' vraiment au magasin</span><input class="input" id="syM" type="text" inputmode="decimal" placeholder="ex. 0"></label>' +
      '<label class="field"><span>Récoltés en tout depuis le début (vrai nombre, facultatif)</span><input class="input" id="syH" type="text" inputmode="decimal" placeholder="…"></label><div class="small muted" id="syHc"></div>' +
      '<div class="small" id="syT" style="margin-top:6px"></div><div class="small" id="syE" style="color:var(--rouge);margin-top:6px"></div>' +
      '<button class="btn full" id="syGo" style="margin-top:10px">Remettre le stock juste</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, site = function () { return $('syS') ? $('syS').value : site0; };
      el.querySelectorAll('[data-lk]').forEach(function (b) { b.onclick = function () { var L0 = fnd(LOTS || [], function (x) { return x.id === b.dataset.lk; }); if (!L0) return; linkSale(L0, function () { close(); syncSheet(pid); }); }; }); /* par-dessus (règle du Retour, v956) : le Retour ramène ici, avec ce qu'on a écrit ; reliées, la fenêtre se refait */
      /* Dépenses déjà notées (récolte, transport…) : reliées au chargement pour son bénéfice ; la dépense elle-même ne change pas (le propriétaire, 19/12/2026 : « oui si c'est plus simple »). */
      el.querySelectorAll('[data-le]').forEach(function (b) { b.onclick = function () { var L0 = fnd(LOTS || [], function (x) { return x.id === b.dataset.le; }); if (!L0) return; linkExp(L0, function () { close(); syncSheet(pid); }); }; });
      var vals = function () { var R = 0, by = {}; rows.forEach(function (r, i) { var n = Math.max(0, r3(num(el.querySelector('[data-sr="' + i + '"]').value))); r.n = n; R += n; by[r.L.id] = r3((by[r.L.id] || 0) + n); }); return { R: r3(R), by: by }; };
      /* Le vrai nombre récolté depuis le début (le propriétaire, 19/12/2026 : « le nombre de sacs réellement récoltés : 187 sacs ») : ce qui manque est noté comme récolte sans champ. */
      var cur = null; var curShow = function () { $('syHc').textContent = cur === null ? 'Le logiciel compte la récolte…' : 'Le logiciel compte aujourd\'hui ' + a.qty(cur) + ' ' + U(cur) + ' récoltés depuis le début. Écrivez le vrai nombre : ce qui manque sera noté comme récolte sans champ.'; $('syH').placeholder = cur === null ? '…' : 'ex. ' + a.qty(cur); };
      if (HV && HV[pid]) cur = r3(HV[pid].q || 0); else if (SS && SS.harvLoad) SS.harvLoad([pid], function (R) { cur = r3(((R || {})[pid] || {}).q || 0); curShow(); show(); });
      var plan = function () {
        var V = vals(), S0 = r3(+((p.stock || {})[site()]) || 0), mt = String($('syM').value).trim(), M = mt === '' ? null : Math.max(0, r3(num(mt))), ht = String($('syH').value).trim(), HT = ht === '' ? null : Math.max(0, r3(num(ht)));
        var H = HT !== null && cur !== null ? r3(Math.max(0, HT - cur)) : r3(Math.max(0, V.R - Math.max(0, S0))), aft = r3(Math.max(0, S0) + H - V.R);
        return { R: V.R, by: V.by, S0: S0, M: M, H: H, HT: HT, aft: aft };
      };
      var show = function () {
        var P = plan();
        $('syT').innerHTML = 'Chez les vendeurs : <b>' + a.qty(P.R) + ' ' + esc(U(P.R)) + '</b>, comptés sur leurs chargements.<br>Au magasin de ' + esc(site()) + ' : le logiciel en compte ' + a.qty(P.S0) + (P.M === null ? '. Écrivez combien il y en a vraiment.' : ', il y en aura <b>' + a.qty(P.M) + '</b>.') + (P.H > 0 ? '<br>' + a.qty(P.H) + ' ' + esc(U(P.H)) + (P.HT !== null ? ' de récolte n\'avaient pas été comptés : ils sont notés comme récolte sans champ (en tout ' + a.qty(P.HT) + ').' : ' chez les vendeurs n\'étaient pas comptés dans le stock : ils sont notés comme récolte sans champ.') : '') + (P.HT !== null && cur !== null && P.HT < cur ? '<br><b style="color:var(--rouge)">Plus petit que la récolte déjà notée (' + a.qty(cur) + ') : une récolte notée ne se retire pas.</b>' : '');
      };
      el.querySelectorAll('[data-sr]').forEach(function (i) { i.oninput = show; }); $('syM').oninput = show; $('syH').oninput = show; if ($('syS')) $('syS').onchange = show; curShow(); show();
      $('syGo').onclick = function () {
        var P = plan(), b = this, err = function (t) { $('syE').textContent = t; }, dk = day(), who = a.S.email, wn = a.myName(), sx = site();
        if (P.M === null) return err('Écrivez combien de ' + U(2) + ' sont vraiment au magasin (0 s\'il est vide).');
        if (P.HT !== null && cur === null) return err('Le logiciel compte encore la récolte : attendez une seconde.');
        if (P.HT !== null && P.HT < cur) return err('Le vrai nombre récolté ne peut pas être plus petit que la récolte déjà notée (' + a.qty(cur) + ').');
        b.disabled = true; b.textContent = 'Enregistrement…'; err('');
        var done = 0;
        lots.reduce(function (pr, L0) { return pr.then(function () {
          var mine = rows.filter(function (r) { return r.L.id === L0.id; }), q = P.by[L0.id] || 0;
          if (L0.aband && !q) return;
          return lotTx(L0.id, function (D) {
            if (D.stk && D.stk.on) return null;
            var vend = (D.vend || []).map(function (x) { return Object.assign({}, x); });
            mine.forEach(function (r) { var V = fnd(vend, function (x) { return x.id === r.v.V.id; }); if (!V) return; var u = r3((D.ventes || []).filter(function (x) { var s2 = SALES[x.id]; return x.v === V.id && !(s2 && s2.status === 'annulee'); }).reduce(function (t, x) { return t + (+x.q || 0); }, 0) + (D.pertes || []).filter(function (x) { return x.v === V.id; }).reduce(function (t, x) { return t + (+x.q || 0); }, 0)); V.q = r3(u + r.n); });
            var tot = r3(vend.reduce(function (t, x) { return t + (+x.q || 0); }, 0)), res = { vend: vend, stk: { site: sx, q: q, on: true, link: true, at: Date.now() } };
            /* La quantité du chargement = ce que ses vendeurs ont reçu (recompté) : sinon un chargement de 44 sacs dont 40 vendus sans facture reliée compterait encore 40 sacs « pas encore donnés » et 44 sur la route. Les sacs jamais donnés sont comptés au magasin. */
            var q0 = +D.q || 0; if (Math.abs(tot - q0) > 1e-6) res.q = tot;
            if (q > 0 && (D.status === 'fini' || D.aband)) { res.status = 'cours'; if (D.aband) res.aband = false; }
            res.edits = (D.edits || []).slice(-29).concat([{ at: Date.now(), by: who, byName: wn, ch: 'stock remis juste : ' + q + ' chez les vendeurs, comptés dehors (' + sx + ')' + (res.q !== undefined ? ' ; quantité ' + q0 + ' → ' + tot : '') }]);
            return res;
          }).then(function () { done++; });
        }); }, Promise.resolve())
          .then(function () {
            var m = Promise.resolve();
            if (P.H > 0) m = m.then(function () { return SS.applyMove(pid, sx, 'entree', P.H, 'Production (récolte, pêche) · d\'après les chargements', 'recolte:' + dk); });
            /* Stock trop petit pour sortir les sacs des vendeurs : une seule correction au nombre compté (jamais un stock négatif). */
            if (P.R > 0 && P.aft >= -1e-9) m = m.then(function () { return SS.applyMove(pid, sx, 'sortie', P.R, 'Chargements : sacs chez les vendeurs', 'lotsync:' + dk); });
            if (P.aft < -1e-9 || Math.abs(P.aft - P.M) > 1e-9) m = m.then(function () { return SS.applyMove(pid, sx, 'correction', P.M, 'Comptage du magasin (stock remis juste)' + (P.aft < -1e-9 ? ' · sacs chez les vendeurs sortis' : ''), 'lotsync:' + dk); });
            return m.then(function () { close(); a.toast('Stock remis juste : ' + a.qty(P.M) + ' au magasin, ' + a.qty(P.R) + ' chez les vendeurs'); }, function (e) {
              b.disabled = false; b.textContent = 'Remettre le stock juste';
              err('Les chargements sont reliés au stock, mais le stock du magasin n\'a pas pu être remis juste (' + (e && e.message === 'NEG' ? 'le stock a changé entre-temps' : errOf(e)) + '). Utilisez « Corriger » sur la page du produit : ' + a.qty(P.M) + ' au magasin.');
            });
          })
          .catch(function (e) { b.disabled = false; b.textContent = 'Remettre le stock juste'; err('Refusé (' + errOf(e) + ')' + (done ? ' : ' + done + ' chargement(s) déjà relié(s), réessayez pour les autres.' : '.')); });
      };
    });
  }
  window.SU_LOTSYNC = function (pid) { try { sessionStorage.setItem('su_lotsync', pid); } catch (e) {} location.hash = '#/chargements'; };
  /* La facture du chargement (le propriétaire, 24/12/2026 : « une fois appuyé sur Terminer, le client concerné doit recevoir une facture qui contient tous les détails du chargement », v968) :
     faite et envoyée par le relais (/wa/lot, action « facture »). billSend : à tous les vendeurs, ou à un seul (v). billView : le PDF dans la visionneuse, rien n'est envoyé. */
  function billSend(L, v) {
    var a = A();
    return window.SU_CLIENTS.waCall('/wa/lot', { action: 'facture', lot: L.id, v: v || '', name: a.myName() }).then(function (j) {
      var l = (j && j.l) || [], ok = l.filter(function (x) { return x.sent === 'ok'; }), no = l.filter(function (x) { return x.sent && x.sent !== 'ok'; });
      a.toast((ok.length ? 'Facture du chargement envoyée à ' + ok.map(function (x) { return x.name; }).join(', ') : '') + (no.length ? (ok.length ? ' · ' : '') + 'Pas partie : ' + no.map(function (x) { return x.name + ' (' + x.sent + ')'; }).join(', ') : '') || 'Rien à facturer : aucune vente notée sur ce chargement');
    }).catch(function (e) { a.toast('La facture du chargement n\'est pas partie (' + ((e && (e.error || e.status)) || 'réseau') + '). Touchez « Facture du chargement » pour réessayer.'); });
  }
  function billView(L, V) {
    var a = A(), F = window.SU_FIND; if (!F || !F.viewPdf) return a.toast('Mettez le logiciel à jour');
    var nm = 'Facture-chargement-' + String(L.pname || 'produit').normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + frD(L.day).replace(/\//g, '-') + '.pdf';
    F.viewPdf(function () {
      return window.SU_CLIENTS.waCall('/wa/lot', { action: 'facture', voir: true, lot: L.id, v: V.id, name: a.myName() }).then(function (j) {
        var b = atob((j && j.pdf) || ''), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Blob([u], { type: 'application/pdf' });
      }, function (e) { a.toast('Pas de facture (' + ((e && (e.error || e.status)) || 'réseau') + ')'); throw e; });
    }, nm, 'Bonjour ' + (V.name || '') + ',\nVoici la facture du chargement ' + (L.pname || '') + ' du ' + frD(L.day) + '.', V.tel || '');
  }
  function endLot(L, c) {
    var a = A(), fin = L.status !== 'fini';
    var ab = !fin && L.aband && L.stk && L.stk.on && +L.stk.ab > 0 ? +L.stk.ab : 0;
    var go = function () {
      /* Un chargement abandonné qu'on rouvre : ses sacs ressortent du stock (refusé s'il n'y en a plus assez). */
      (ab ? window.SU_STOCK.applyMove(L.pid, L.stk.site, 'sortie', ab, 'Chargement rouvert → ' + (L.dest || ''), 'lot:' + L.id).catch(function (e) { throw { message: e && e.message === 'NEG' ? 'il n\'y a plus ' + a.qty(ab) + ' en stock à ' + L.stk.site : errOf(e) }; }) : Promise.resolve())
        .then(function () { return a.db.collection('cultures').doc(L.id).update(fin ? { status: 'fini', finAt: Date.now(), finBy: a.S.email || '' } : Object.assign({ status: 'cours', aband: false }, ab ? { stk: Object.assign({}, L.stk, { q: ab, ab: 0 }) } : {})); })
        .then(function () {
          a.toast(fin ? 'Chargement terminé' + ((L.vend || []).length ? ' · envoi de la facture du chargement…' : '') : 'Chargement rouvert' + (ab ? ' · ' + qn(L, ab) + ' ressortis du stock' : ''));
          if (fin && (L.vend || []).length) billSend(L, '');
        }).catch(function (e) { a.toast('Refusé (' + errOf(e) + ')'); });
    };
    /* Terminer envoie la facture du chargement à chaque vendeur (v968) : la question le dit toujours, avec ce qui reste. */
    if (fin) {
      var rest = [c.notGiven > 0 ? qn(L, c.notGiven) + ' pas encore donnés' : '', c.left > 0 ? qn(L, c.left) + ' chez les vendeurs' : '', c.owes > 0 ? a.fmt(c.owes) + ' F chez les vendeurs' : ''].filter(Boolean), V = L.vend || [];
      return a.ask((rest.length ? 'Il reste ' + rest.join(', ') + '. Terminer quand même ?' : 'Terminer ce chargement ?') + (V.length ? ' ' + V.map(function (v) { return v.name + (v.tel || /^\d{11,15}$/.test(v.key || '') ? '' : ' (pas de numéro)'); }).join(', ') + (V.length > 1 ? ' recevront' : ' recevra') + ' sur WhatsApp la facture du chargement, avec tous les détails.' : ''), 'Terminer').then(function (ok) { if (ok) go(); });
    }
    go();
  }
  window.SU_LOTS = { calc: calc };
})();
