/* Gestion SU — module Payer un achat par échange (Mandiaye, 31/12/2026, captures WhatsApp transmises par Cheikh : « paiement par échange » sur « Nouveau véhicule à revendre » et « Ajouter un bien », v1063).
   L'entreprise achète un véhicule ou un terrain et donne autre chose à la place : un de ses véhicules à revendre, un de ses biens, ou autre chose. Un seul geste, tout ou rien :
   - ce qu'elle donne sort de sa liste, vendu au vendeur à la valeur de l'échange (son bénéfice se calcule comme pour toute vente) ;
   - ce qu'elle reçoit entre avec son prix d'achat, relié par `troc` (js/troc.js) : il ne passe pas par « Biens reçus en échange », et annuler la vente de ce qu'elle a donné dit que l'autre est à rendre ;
   - aucun argent ne bouge, sauf la différence : elle ajoute de l'argent (il sort du compte choisi), ou le vendeur lui doit encore quelque chose (« Encaisser » sur la fiche de ce qu'elle a donné).
   Données : sur l'achat, un paiement { mode: 'echange', detail, give: { t, id, no } } ; sur la vente de ce qui est donné, un paiement { mode: 'echange', detail, pour: { t, id, no } }.
   Pièces du stock ou dette du client : ces échanges se font déjà à la caisse et sur la fiche du client, puis « Où va ce bien ? » ; ici on l'explique, pour ne jamais compter deux fois. */
(function () {
  'use strict';
  function A() { return window.SU; }
  function R(n) { return Math.round(+n || 0); }
  function F(n) { return A().fmt(R(n)) + ' F'; }
  function num(v) { return Math.max(0, Math.round(parseFloat(String(v).replace(/\s/g, '').replace(',', '.')) || 0)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  var MD = [['especes', 'Espèces'], ['wave', 'Wave'], ['om', 'Orange Money'], ['virement', 'Banque'], ['cheque', 'Chèque']];

  /* Ce que l'entreprise peut donner : les véhicules à revendre pas encore vendus, puis les biens gardés, les plus récents d'abord. */
  function load() {
    var V = window.SU_RESALE, C = window.SU_CORP;
    return Promise.all([V ? V.load() : [], C ? C.load() : { assets: [] }]).then(function (r) {
      var c = [], b = [];
      (r[0] || []).forEach(function (x) { if (x.c.status === 'vendu' || x.c.status === 'annule') return; var s = V.sums(x.c, x.p); c.push({ v: 'c:' + x.id, t: 'revente', id: x.id, no: x.c.no || '', n: V.title(x.c) + (x.c.plate ? ' · ' + x.c.plate : ''), cost: s.total, miss: s.missing, at: +x.c.createdAt || 0, k: 'Véhicule' }); });
      ((r[1] || {}).assets || []).forEach(function (x) { if (x.status !== 'garde') return; b.push({ v: 'a:' + x.id, t: 'garde', id: x.id, no: x.no || '', n: (x.name || '') + (x.qty > 1 ? ' × ' + A().qty(x.qty) : ''), cost: C.sum(x).cost, miss: 0, at: +x.createdAt || 0, k: C.KIND[x.kind] || 'Bien' }); });
      var f = function (x) { return x.at; }; return window.SU_NEUF(c, f).concat(window.SU_NEUF(b, f));
    });
  }
  /* La fiche du vendeur, s'il est déjà client (par son numéro) : la vente de ce qu'on lui donne est alors reliée à lui. */
  function keyOf(tel) {
    var C = window.SU_CLIENTS, k = C && C.keyOf && String(tel || '').trim() ? C.keyOf(tel) : ''; if (k.length < 11) return Promise.resolve('');
    return A().db.collection('clients').doc(k).get().then(function (d) { var x = d.exists ? d.data() : null; return x ? x.mergedInto || k : ''; }).catch(function () { return ''; });
  }

  function box() { return '<div id="gvB" hidden></div>'; }
  /* o = { price: f() le prix de l'achat, credit: « à crédit » permis pour la différence, seller: f() { name, phone }, day: f(), act: f(), what: f() } */
  function mount(el, o) {
    var a = A(), esc = a.esc, $ = function (i) { return el.querySelector('#' + i); }, on = false, L = null, hand = false, FE = null, ac = el.querySelector('[data-acct]');
    $('gvB').innerHTML = '<label class="field"><span>Vous donnez *</span><select class="input" id="gvW"><option value="">Recherche…</option></select></label>' +
      '<label class="field" id="gvNl" hidden><span>Ce que c\'est *</span><input class="input" id="gvN" maxlength="80" placeholder="ex. groupe électrogène, travaux faits"></label>' +
      '<label class="field" id="gvVl" hidden><span>Sa valeur dans l\'échange (F) *</span><input class="input" id="gvV" type="number" inputmode="numeric" min="0"></label>' +
      '<label class="field" id="gvRl" hidden><span>Vous ajoutez (F)</span><span class="u-in"><input class="input" id="gvR" readonly tabindex="-1" aria-label="Argent à ajouter" data-nogarde="1" style="padding:0 4px 0 10px;font-size:15px"><select id="gvM" style="max-width:50%" aria-label="Comment vous payez la différence"><option value="">Choisir</option>' + MD.concat(o.credit ? [['credit', 'À crédit']] : []).map(function (m) { return '<option value="' + m[0] + '">' + m[1] + '</option>'; }).join('') + '</select></span></label>' +
      '<div class="note" id="gvI" style="margin:6px 0 10px"></div>';
    var w = function () { return $('gvW').value; }, cur = function () { var v = w(); return (L || []).filter(function (x) { return x.v === v; })[0] || null; }, go = function () { return w() === 'x' || !!cur(); }, P = function () { return R(o.price()); }, val = function () { return num($('gvV').value); }, rest = function () { return go() ? P() - val() : 0; };
    var label = function () { var g = cur(); return g ? g.k + ' : ' + g.n + (g.no ? ' (' + g.no + ')' : '') : $('gvN').value.trim(); };
    var say = function () {
      var g = cur(), v = val(), r = rest(), m0 = $('gvM').value, s = (o.seller().name || '').trim(), t = '';
      if (w() === 'stock') return 'Des pièces ou une marchandise du stock : faites la vente à la caisse au nom du vendeur, payée par « Échange ». Juste après, le logiciel demande « Où va ce bien ? » et crée sa fiche tout seul. N\'enregistrez rien ici, pour ne pas le compter deux fois. <a href="#/caisse"><b>Ouvrir la caisse ›</b></a>';
      if (w() === 'dette') return 'Il vous doit de l\'argent et il paie avec ce bien : ouvrez sa fiche client, touchez « Le client a payé », puis « Échange ». Juste après, le logiciel demande « Où va ce bien ? » et crée sa fiche tout seul. N\'enregistrez rien ici, pour ne pas le compter deux fois. <a href="#/clients"><b>Ouvrir les clients ›</b></a>';
      if (!go()) return 'Choisissez ce que vous donnez : il sortira tout seul de sa liste, comme vendu.';
      if (g) { t = '<b>' + esc(g.n) + '</b> sort de ' + (g.t === 'revente' ? 'Véhicules à revendre' : 'Patrimoine') + ', vendu ' + F(v) + (s ? ' à ' + esc(s) : '') + '.' + (g.cost > 0 && v ? ' Il vous a coûté ' + F(g.cost) + (v - g.cost === 0 ? '.' : ' : ' + (v > g.cost ? 'bénéfice ' : 'perte ') + F(Math.abs(v - g.cost)) + '.') : ''); }
      else t = 'C\'est écrit sur cet achat ; rien d\'autre ne change dans le logiciel.';
      if (!P()) return t + ' Écrivez aussi le prix d\'achat.';
      return t + (r > 0 ? (m0 && m0 !== 'credit' ? ' Vous ajoutez ' + F(r) + ' : ils sortent du compte choisi.' : m0 ? ' Il reste ' + F(r) + ' à payer au vendeur plus tard.' : ' Il manque ' + F(r) + ' : dites comment vous les payez.') : r < 0 ? ' Le vendeur vous doit encore <b>' + F(-r) + '</b> : quand il paie, touchez « Encaisser » sur la fiche ' + esc((g || {}).no || '') + '.' : ' Aucun argent ne bouge.');
    };
    var paint = function () {
      if (!on) return; if (!hand) $('gvV').value = P() || '';
      var r = rest(), m = $('gvM').value; $('gvNl').hidden = w() !== 'x'; $('gvVl').hidden = !go(); $('gvRl').hidden = !(r > 0); $('gvR').value = a.fmt(r);
      if (ac) ac.hidden = !(r > 0 && m && m !== 'credit'); $('gvI').innerHTML = '<div>' + say() + '</div>';
    };
    var fill = function () {
      var v = w(); $('gvW').innerHTML = '<option value="">Choisir</option>' + L.map(function (x) { return '<option value="' + esc(x.v) + '">' + esc(x.n + ' (' + (x.t === 'revente' ? 'véhicule à revendre' : x.k.toLowerCase() + ' de l\'entreprise') + (x.no ? ', ' + x.no : '') + ')') + '</option>'; }).join('') +
        '<option value="stock">Des pièces ou une marchandise du stock</option><option value="dette">L\'argent qu\'il me doit (sa dette)</option><option value="x">Autre chose (pas dans le logiciel)</option>'; $('gvW').value = v; paint();
    };
    $('gvV').addEventListener('input', function () { hand = !!$('gvV').value; paint(); });
    ['gvW', 'gvM'].forEach(function (i) { $(i).addEventListener('change', paint); });
    /* Le prix, la TVA ou le nom du vendeur changent ailleurs dans la fenêtre. */
    ['input', 'change', 'click'].forEach(function (ev) { el.addEventListener(ev, function (e) { if (on && !(e.target && e.target.id === 'gvV')) setTimeout(paint, 0); }); });
    if (window.SU_FRAIS) FE = window.SU_FRAIS(el, { sel: '#gvM', amt: function () { return Math.max(0, rest()); }, off: function () { return !on || !(rest() > 0); }, act: o.act, acct: function () { return window.SU_ACCT.read(el); }, day: o.day, what: o.what });
    return {
      show: function (y) { if (on === y) return; on = y; $('gvB').hidden = !y; if (!y) { if (ac) ac.hidden = false; return; } paint(); if (!L) load().then(function (l) { L = l; fill(); }, function () { L = []; fill(); }); },
      on: function () { return on; }, paint: paint,
      /* L'argent ajouté, pour « Vérifiez avant d'enregistrer ». */
      cash: function () { var r = rest(), m = $('gvM').value; return r > 0 && m && m !== 'credit' ? [{ m: m, a: r }] : []; },
      bad: function () {
        var g = cur(), r = rest(); if (!w()) return 'Choisissez ce que vous donnez en échange'; if (w() === 'stock') return 'Faites cet échange à la caisse, comme expliqué'; if (w() === 'dette') return 'Faites cet échange sur la fiche du client, comme expliqué';
        if (w() === 'x' && $('gvN').value.trim().length < 2) return 'Écrivez ce que vous donnez'; if (!val()) return 'Écrivez la valeur de ce que vous donnez'; if (g && g.miss) return g.no + ' a ' + g.miss + ' pièce(s) sans prix d\'achat : remplissez-les d\'abord';
        if (r < 0 && !g) return 'La valeur ne peut pas dépasser le prix d\'achat'; if (r < 0 && !(o.seller().name || '').trim()) return 'Il vous doit encore ' + F(-r) + ' : écrivez le nom du vendeur'; if (r > 0 && !$('gvM').value) return 'Dites comment vous payez les ' + F(r) + ' de différence';
        return '';
      },
      /* N = ce qui entre : { t: 'revente' | 'garde', id, no, n, total, date }. Rend les paiements de l'achat, sa marque `troc`, et put(lot) qui sort ce qui est donné, dans le même lot. */
      prep: function (N) {
        var g = cur(), v = val(), T = R(N.total), give = Math.min(v, T), r = T - v, m = $('gvM').value, now = Date.now(), by = a.S.email, nm = a.myName(), sid = uid(), S = o.seller(), db = a.db;
        var P1 = { id: uid(), amount: give, mode: 'echange', detail: label().slice(0, 120), acct: '', at: now, date: N.date, by: by }, X = { pays: [P1], troc: '', put: function () {}, done: function () { if (FE && r > 0) FE.save(); } };
        if (r > 0 && m !== 'credit') X.pays.push({ id: uid(), amount: r, mode: m, acct: window.SU_ACCT.read(el), at: now, date: N.date, by: by });
        if (!g) return Promise.resolve(X);
        P1.give = { t: g.t, id: g.id, no: g.no }; X.troc = (g.t === 'revente' ? 'v:' : 'b:') + sid;
        var sale = { price: v, buyer: String(S.name || '').trim().slice(0, 80), phone: String(S.phone || '').trim().slice(0, 20), date: N.date, key: '', byName: nm }, pay = { id: sid, amount: give, mode: 'echange', detail: (N.n + ' (' + N.no + ')').slice(0, 120), acct: '', pour: { t: N.t, id: N.id, no: N.no }, at: now, date: N.date, by: by, byName: nm }, gone = { message: (g.no || 'ce bien') + ' est déjà vendu ou retiré' };
        var ref = db.collection(g.t === 'revente' ? 'resaleCars' : 'assets').doc(g.id), prv = g.t === 'revente' ? db.collection('resaleCarsPrivate').doc(g.id) : null;
        X.done = function () { if (FE && r > 0) FE.save(); a.log('vente', nm + ' a donné ' + g.no + ' (' + g.n + ') en échange de ' + N.no + ' (' + N.n + '), pour ' + F(v)); };
        /* Relu juste avant : une autre personne l'a peut-être déjà vendu. */
        return Promise.all([ref.get(), prv ? prv.get() : null, keyOf(S.phone)]).then(function (q) {
          sale.key = q[2] || '';
          var d = q[0].exists ? q[0].data() : null, p = q[1] && q[1].exists ? q[1].data() : {}; if (!d || (g.t === 'revente' ? d.status === 'vendu' || d.status === 'annule' : d.status !== 'garde')) throw gone;
          X.put = function (b) {
            if (prv) { b.set(prv, { sale: sale, payments: (p.payments || []).concat([pay]), updatedAt: now }, { merge: true }); b.update(ref, { status: 'vendu', soldAt: now, updatedAt: now, updatedBy: by }); }
            else b.update(ref, { status: 'vendu', soldAt: now, sale: sale, salePays: [pay], updatedAt: now, updatedBy: by });
          };
          return X;
        });
      }
    };
  }
  /* « Donné en échange » sur la fiche d'un achat : ce qui a été donné, avec le lien vers sa fiche. */
  function txt(p) { var esc = A().esc, g = p.give || {}; return 'Donné en échange · ' + (g.id ? '<a href="#/' + (g.t === 'revente' ? 'revente' : 'patrimoine') + '/' + encodeURIComponent(g.id) + '">' + esc(p.detail || g.no) + '</a>' : esc(p.detail || 'autre chose')); }
  /* Retirer un achat payé en échange ne rend pas ce qu'on a donné : on dit quoi faire. */
  function offTxt(L) { var g = ((L || []).filter(function (p) { return p.mode === 'echange' && (p.give || {}).id; })[0] || {}).give; return g ? 'Ce que vous aviez donné (' + A().esc(g.no) + ') reste vendu. Pour annuler tout l\'échange, ouvrez plutôt <a href="#/' + (g.t === 'revente' ? 'revente' : 'patrimoine') + '/' + encodeURIComponent(g.id) + '"><b>sa fiche</b></a> et touchez « Annuler la vente ».' : ''; }
  window.SU_DONNE = { box: box, mount: mount, txt: txt, off: offTxt };
})();
