/* Gestion SU — module Vérifier avant d'enregistrer (Cheikh, 25/12/2026 : « il faut faire en sorte que Mandiaye ne fasse plus d'erreurs », v987).
   Les vraies erreurs trouvées en décembre 2026 : 1) « Espèces » était coché d'avance partout : deux gros paiements de fournisseurs étaient notés en espèces sans qu'on le choisisse, et la caisse
   ne tombait plus juste ; 2) la facture d'un fournisseur notée deux fois comme une dépense ; 3) l'argent d'un versement transféré à la main en plus du versement, ou vers la mauvaise société.
   A) Le moyen de paiement n'est plus choisi d'avance : dans chaque fenêtre, tant qu'on n'a pas touché Espèces, Wave…, « Enregistrer » le demande. Les pages n'ont rien à faire : on repère
      tout seul le choix (bouton rond ou touche) où « Espèces » était coché en premier. `data-modeok` sur un groupe = le moyen est déjà connu, on ne le redemande pas.
   B) SU_VERIF.gate(touche, info) au début d'un onclick, comme SU.dupGate : « Vérifiez avant d'enregistrer » s'ouvre par-dessus (règle du Retour) seulement s'il y a quelque chose à vérifier :
      pas assez d'argent à cet endroit, grosse somme (écrite aussi en lettres), dépense bien plus grosse que d'habitude, dépense qui est en fait un paiement de fournisseur.
      « Corriger » revient à la fenêtre avec tout ce qui est écrit ; « C'est juste, enregistrer » continue. Jamais bloquant : sans réseau, on enregistre comme avant. */
(function () {
  'use strict';
  function A() { return window.SU; }
  function txt(e) { return (e && e.textContent || '').replace(/\s+/g, ' ').trim(); }
  var BIG = 1000000, NM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', banque: 'Banque BOA', cbao: 'Banque CBAO', cheque: 'Chèques', virement: 'la banque' };

  /* ---------- La somme en lettres : « 5 000 000 » et « 500 000 » se ressemblent, « cinq millions » et « cinq cent mille » non ---------- */
  var U = 'zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize'.split(' '), D = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
  function c2(n) {
    if (n < 17) return U[n]; if (n < 20) return 'dix-' + U[n - 10];
    var d = Math.floor(n / 10), u = n % 10; if (d === 7 || d === 9) return D[d] + (d === 7 && u === 1 ? ' et ' : '-') + c2(10 + u);
    return u ? D[d] + (u === 1 && d < 8 ? ' et un' : '-' + U[u]) : D[d] + (d === 8 ? 's' : '');
  }
  function c3(n) { var c = Math.floor(n / 100), r = n % 100; return [c ? (c > 1 ? U[c] + ' cent' + (r ? '' : 's') : 'cent') : '', r || !c ? c2(r) : ''].filter(Boolean).join(' '); }
  function lettres(n) {
    n = Math.round(Math.abs(+n || 0)); if (!n) return 'zéro'; var p = [];
    [['milliard', 1e9], ['million', 1e6]].forEach(function (x) { var q = Math.floor(n / x[1]); if (q) { p.push(c3(q) + ' ' + x[0] + (q > 1 ? 's' : '')); n -= q * x[1]; } });
    var k = Math.floor(n / 1000); if (k) { p.push((k > 1 ? c3(k).replace(/(cent|vingt)s$/, '$1') + ' ' : '') + 'mille'); n -= k * 1000; }
    if (n) p.push(c3(n)); return p.join(' ');
  }

  /* ---------- A) Le moyen de paiement se choisit, il n'est plus coché d'avance ---------- */
  /* Un moyen seulement prévu (retour d'articles) ou qui ne sert que s'il y a des frais (nouveau chargement) n'est pas demandé. */
  var SKIP = { rm: 1, cm: 1, lPm: 1 }, ZERO = { iM: 'iP', sm: 'sN', rvm: 'rvA' }; /* ZERO : rien payé maintenant = pas de moyen à choisir */
  var SAVE = /^(enregistrer|encaisser|valider|payer|confirmer|facturer|noter|envoyer|tout encaisser)/i;
  function groupOf(e) { return e.type === 'radio' ? e.closest('.roles') : e.parentNode; }
  function scan() {
    [].forEach.call(document.querySelectorAll('input[type=radio][value=especes],.seg>[data-m=especes]'), function (e) {
      if (e._vf) return; e._vf = 1; var g = groupOf(e), rad = e.type === 'radio'; if (!g || g._vf) return; g._vf = 1;
      if (SKIP[e.name] || e.hasAttribute('data-gu') || e.closest('.wfn,#waRoot,[data-modeok]') || /^#\/prive/.test(location.hash)) return;
      if (!g.querySelector('[value=wave],[value=om],[data-m=wave],[data-m=om]')) return;
      var first = g.querySelector(rad ? 'input[type=radio]' : '[data-m]'); if (!first || !(rad ? first.checked : first.classList.contains('on'))) return; /* un autre moyen déjà choisi : il est voulu */
      g.classList.add('su-nomode'); var l = g.previousElementSibling; if (l && l.tagName === 'SPAN') l.classList.add('su-nml');
    });
  }
  function chosen(e) { var g = e && e.closest && e.closest('.su-nomode'); if (!g) return; g.classList.remove('su-nomode', 'su-nmx'); var l = g.previousElementSibling; if (l) l.classList.remove('su-nml'); }
  /* Le groupe est montré comme une liste dans sa case (js/listes.js) : on regarde et on montre la case. */
  function vis(g) { return g._pr ? g._pr() /* somme et moyen dans la même case (js/moyens.js, v1075) */ : window.SU_LISTES ? window.SU_LISTES.of(g) : g; }
  function need(g) {
    if (!vis(g).offsetParent || g.hasAttribute('data-rien')) return false; var i = g.querySelector('input'), z = ZERO[i ? i.name : g.id], b = g.closest('.sheet') || document, m = z && b.querySelector('#' + z);
    return !(m && !(Math.round(+m.value || 0) > 0));
  }
  window.addEventListener('click', function (ev) {
    var t = ev.target; if (!t || !t.closest) return;
    if (t.closest('.su-nomode')) { if (t.closest('label,input,[data-m]')) chosen(t); return; }
    if (t.closest('#pBills')) { var pc = document.querySelector('.su-nomode input[name=pm][value=especes]:checked'); if (pc) chosen(pc); return; } /* caisse : un billet touché = espèces */
    var b = t.closest('button,.btn'); if (!b || b.disabled || !SAVE.test(txt(b))) return;
    var box = b.closest('.sheet') || b.closest('main'); if (!box) return;
    var w = [].filter.call(box.querySelectorAll('.su-nomode'), need)[0]; if (!w) return;
    ev.preventDefault(); ev.stopImmediatePropagation(); w.classList.remove('su-nmx'); void vis(w).offsetWidth; w.classList.add('su-nmx');
    try { vis(w).scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    if (A() && A().toast) A().toast('Choisissez d\'abord comment c\'est payé : espèces, Wave, Orange Money, banque…');
  }, true);
  document.addEventListener('change', function (ev) { if (ev.target && ev.target.type === 'radio') chosen(ev.target); }, true);
  document.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'pRec' && ev.target.value) { var pc = document.querySelector('.su-nomode input[name=pm][value=especes]:checked'); if (pc) chosen(pc); } }, true); /* caisse : « Montant reçu » écrit = espèces */
  var tm = 0; if (window.MutationObserver) new MutationObserver(function () { if (!tm) tm = setTimeout(function () { tm = 0; scan(); }, 0); }).observe(document.documentElement, { childList: true, subtree: true });

  /* ---------- B) Vérifiez avant d'enregistrer ---------- */
  /* L'argent à chaque endroit (le même calcul que « Où est l'argent »), pour le gérant, dès que les vrais soldes ont été comptés. Gardé 90 secondes. */
  var PL = null;
  function places() { var c = window.SU_ACCT; if (!A().S.manager || !c || !c.places) return Promise.resolve(null); if (!PL || Date.now() - PL.t > 90000) PL = { t: Date.now(), p: c.places().catch(function () { return null; }) }; return PL.p; }
  function quick(p, ms) { return Promise.race([p.catch(function () { return null; }), new Promise(function (ok) { setTimeout(function () { ok(null); }, ms); })]); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  /* Un fournisseur nommé dans le détail d'une dépense : au moins deux mots de son nom (ou son seul mot). */
  function supIn(note, sups) {
    var w = norm(note).split(' '), hit = null; if (!note) return null;
    (sups || []).forEach(function (s) { var k = norm(s.name).split(' ').filter(function (x) { return x.length >= 4 && !/^(auto|pieces?|piece|parts?|dakar|senegal|garage|ets|sarl|service|services|saloum|automobile|univers|groupe)$/.test(x); }), n = k.filter(function (x) { return w.indexOf(x) >= 0; }).length; if (n && n >= Math.min(2, k.length) && (k.length > 1 || k[0].length >= 5) && !hit) hit = s; });
    return hit;
  }
  function check(o) {
    var a = A(), F = function (v) { return a.fmt(Math.round(v)) + ' F'; }, L = (o.lines || []).filter(function (l) { return l.a > 0; }), tot = L.reduce(function (t, l) { return t + l.a; }, 0), W = (o.warn || []).slice();
    var by = {}; L.forEach(function (l) { var k = !o.raw && (l.m === 'virement' || l.m === 'cheque') ? (window.SU_ACCT && window.SU_ACCT.bank ? window.SU_ACCT.bank(o.acct, o.act) : 'banque') : l.m; by[k] = (by[k] || 0) + l.a; });
    return Promise.all([o.noPlace ? null : quick(places(), 5000),
      o.exp ? quick(a.db.collection('expenses').where('cat', '==', o.exp.cat).get().then(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); if (x.status !== 'annulee' && +x.amount > 0) l.push(+x.amount); }); return l; }), 4000) : null,
      o.exp && o.exp.note && a.S.owner ? quick(a.db.collection('suppliers').get().then(function (q) { var l = []; q.forEach(function (d) { l.push(Object.assign({ id: d.id }, { name: d.data().name })); }); return l; }), 4000) : null
    ]).then(function (r) {
      var P = r[0], E = r[1], S = supIn(o.exp && o.exp.note, r[2]);
      if (P) Object.keys(by).forEach(function (k) {
        if (!(k in P) || by[k] <= P[k]) return; var ok = Object.keys(P).filter(function (x) { return x !== k && x !== 'cheque' && P[x] >= by[k]; });
        W.push('<b>Pas assez d\'argent en ' + NM[k] + '.</b> Le logiciel y compte ' + (P[k] < 0 ? '− ' : '') + F(Math.abs(P[k])) + ' et vous notez ' + F(by[k]) + '. Avez-vous payé autrement ?' + (ok.length ? ' Il y a assez en ' + ok.map(function (x) { return NM[x]; }).join(', ') + '.' : ''));
      });
      if (S) W.push('<b>« ' + a.esc(S.name) + ' » est un fournisseur.</b> Pour payer des pièces ou une facture d\'achat : Achats › le fournisseur › « Payer le fournisseur ». Notée ici, la somme resterait à lui payer.');
      if (E && E.length > 2 && tot >= 50000) { var mx = Math.max.apply(null, E); if (tot > 5 * mx) W.push('<b>Bien plus que d\'habitude.</b> Dans « ' + a.esc(o.exp.label || o.exp.cat) + ' », la plus grosse dépense était de ' + F(mx) + '. Vérifiez les zéros.'); }
      return { w: W, tot: tot, big: tot >= BIG, L: L };
    });
  }
  function gate(btn, o) {
    var a = A(), sig = JSON.stringify([o.lines, o.acct, o.exp, o.to, o.warn]); if (!btn || btn._vfOk === sig) return false; if (btn._vfBusy) return true;
    var was = btn.disabled, go = function () { btn._vfOk = sig; PL = null; if (btn.onclick) btn.onclick.call(btn); };
    btn._vfBusy = true; btn.disabled = true;
    check(o).catch(function () { return { w: [] }; }).then(function (R) {
      btn._vfBusy = false; btn.disabled = was; if (!document.contains(btn)) return; if (!R.w.length && !R.big) return go();
      a.sheet('<h2>Vérifiez avant d\'enregistrer</h2><div class="card kpi" style="text-align:center"><div class="t">' + a.esc(o.what || 'Somme') + '</div><div class="v">' + a.fmt(R.tot) + ' F</div><div style="font-weight:600;margin-top:2px">' + lettres(R.tot).replace(/(millions?|milliards?)$/, '$1 de') + ' francs</div>' +
        (o.pay === false ? '' : '<div class="small muted" style="margin-top:4px">' + R.L.map(function (l) { return a.esc((l.n || NM[l.m] || l.m).replace(/^la banque$/, 'Banque')) + (R.L.length > 1 ? ' ' + a.fmt(l.a) + ' F' : ''); }).join(' + ') + (o.to ? ' · ' + a.esc(o.to) : '') + '</div>') + '</div>' +
        R.w.map(function (t) { return '<div class="note warn" style="margin-top:8px"><div>' + t + '</div></div>'; }).join('') +
        '<button class="btn full" id="vfNo">Corriger</button><button class="btn ghost full" id="vfOk" style="margin-top:8px">C\'est juste, enregistrer</button>', function (sh, close) {
          var done = false; sh.querySelector('#vfNo').onclick = close;
          sh.querySelector('#vfOk').onclick = function () { if (done) return; done = true; close(); setTimeout(go, 320); };
        });
    });
    return true;
  }
  window.SU_VERIF = { gate: gate, chosen: chosen, warm: function () { try { places(); } catch (e) {} }, fresh: function () { PL = null; }, lettres: lettres, scan: scan };
})();
