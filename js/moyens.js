/* Gestion SU — module Moyens de paiement : le montant et son moyen dans la même case, et « + Un autre moyen » ajoute une ligne
   (Cheikh, 01/01/2027, photo d'Encaisser : « plusieurs moyens de paiement doit être dans une case et se comporter comme « A vendu » dans Chargements », v1075).
   Avant : il fallait choisir « Plusieurs moyens » tout en bas de la liste, puis remplir d'autres cases.
   Maintenant, partout où un paiement peut se faire en plusieurs moyens (Encaisser du comptoir, paiement d'un client, fournisseur, atelier, parking, services, bien ou véhicule vendu) :
   1) une seule case au départ : la somme (déjà écrite) à gauche, la liste « Espèces, Wave… » à droite, dedans ; rien n'est choisi d'avance (js/verifie.js, v987) ;
   2) « + Un autre moyen » : une 2e case. Ce qu'on écrit dans l'une change l'autre toute seule, tant qu'on n'a pas écrit dedans, pour que le total reste juste ;
   3) « Retirer » seulement à partir de deux cases, comme « A vendu ».
   Le vrai choix de la page (boutons ronds ou touches, avec « plus » = plusieurs moyens) et sa case de somme restent là, invisibles : les cases les commandent, donc aucun calcul,
   aucun reçu, aucun frais et aucun contrôle des pages ne change (même principe que js/listes.js).
   mount(fenêtre, { g: le groupe de choix, amt: la case de la somme de la page (ou rien), total: f() la somme à payer, full: on paie d'habitude tout (la nouvelle case propose le reste),
   t: le titre, ph: le mot de la case vide, rest: « à crédit », one: dire aussi ce qui reste quand il n'y a qu'une case, cash: f(v) quand il donne plus que le total en espèces, on: f() à chaque changement })
   → { get() : [{ m, a, d }] sans ce qui est à crédit, sum(), multi(), setTotal(t), sync(), pick(moyen), reset() }. */
(function () {
  'use strict';
  function A() { return window.SU; }
  var NM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque', credit: 'À crédit', echange: 'Échange' };
  var GOODS = ['Véhicule', 'Terrain', 'Marchandise', 'Autre'];
  function num(v) { return Math.max(0, Math.round(+v || 0)); }
  function mount(root, o) {
    var a = A(), esc = a.esc, g = o.g, f = g.closest('.field') || g.parentNode, amt = o.amt || null, T = num(o.total()), base = 0, busy = false;
    var R0 = [].slice.call(g.querySelectorAll('input[type=radio]')), rad = R0.length > 0, B0 = rad ? R0 : [].slice.call(g.querySelectorAll('[data-m]')), id = rad ? R0[0].name : g.id;
    var KEY = function (b) { return rad ? b.value : b.dataset.m; }, keys = B0.map(KEY).filter(function (k) { return k !== 'plus'; });
    var model = function () { var b = rad ? g.querySelector('input:checked') : g.querySelector('.on'); return b ? KEY(b) : ''; };
    var setModel = function (k) { var b = B0.filter(function (x) { return KEY(x) === k; })[0], L = window.SU_LISTES; if (!b) return; if (L) L.hand = true; try { b.click(); } finally { if (L) L.hand = false; } };
    var start = g.closest('[data-modeok]') || model() !== keys[0] ? model() : '', T0 = f.querySelector('span'), box = document.createElement('div');

    /* Le choix d'avant reste là, invisible ; la case de la somme aussi. */
    g._vf = 1; g.setAttribute('data-nolist', '1'); if (g._li) { g._li.remove(); g._li = null; } g.classList.add('su-li-h'); if (amt) amt.closest('.field').hidden = true;
    if (T0 && !g.contains(T0)) { if (o.t) { T0.textContent = o.t; T0.classList.add('mp-tt'); } } else T0 = null;
    box.className = 'mp'; box.innerHTML = '<div class="mp-rows"></div><button type="button" class="btn ghost mp-add">+ Un autre moyen</button><div class="note mp-sum" hidden></div>';
    g.parentNode.insertBefore(box, g.nextSibling); var rows = box.firstChild, sumEl = box.querySelector('.mp-sum');

    var R = function () { return [].slice.call(rows.children); }, val = function (r) { return num(r.querySelector('.mp-a').value); }, md = function (r) { return r.querySelector('.mp-m').value; };
    var put = function (r, v) { r.querySelector('.mp-a').value = v > 0 ? String(v) : ''; };
    var all = function () { return R().reduce(function (t, r) { return t + val(r); }, 0); }, sum = function () { return R().reduce(function (t, r) { return t + (md(r) === 'credit' ? 0 : val(r)); }, 0); };
    var line = function (m, v) {
      var d = document.createElement('div'); d.className = 'mp-row';
      d.innerHTML = '<span class="u-in"><input class="input mp-a" type="number" inputmode="numeric" min="0" placeholder="' + esc(o.ph || 'Montant') + '" aria-label="Montant"><select class="mp-m" aria-label="Moyen de paiement"><option value="" hidden>Choisir</option>' + keys.map(function (k) { return '<option value="' + esc(k) + '">' + esc(NM[k] || k) + '</option>'; }).join('') + '</select></span>' +
        '<button type="button" class="btn ghost btn-retirer mp-x" aria-label="Retirer ce moyen">Retirer</button><span class="u-in mp-d" hidden><input class="input mp-n" maxlength="120" placeholder="Lequel ? (marque et plaque, lieu…)" aria-label="Ce qu\'il donne"><select class="mp-g" aria-label="Il donne quoi ?">' + GOODS.map(function (x) { return '<option>' + x + '</option>'; }).join('') + '</select></span>';
      rows.appendChild(d); d.querySelector('.mp-m').value = m || ''; put(d, v); return d;
    };
    /* Une seule case, mais pas toute la somme, et la page n'a pas de case de somme à elle : c'est « plusieurs moyens », le reste est à payer. Plus que le total en espèces : on rend la monnaie. */
    var over = function (r) { return !!o.cash && md(r) === 'especes' && val(r) > T && T > 0; };
    var part = function () { var l = R(); return l.length === 1 && !amt && val(l[0]) !== T && !over(l[0]); };
    var multi = function () { var l = R(), m = md(l[0]); return l.length > 1 || (part() && m !== 'credit'); };
    var miss = function () { var l = R(); return l.filter(function (r) { return !md(r) && (l.length === 1 || val(r) > 0); }); };
    var mark = function () { var n = miss().length > 0; g.classList.toggle('su-nomode', n); if (!n) g.classList.remove('su-nmx'); if (T0) T0.classList.toggle('su-nml', n); };
    var view = function () {
      var l = R(), one = l.length === 1, s = sum(), cr = all() - s, D = T - s - cr;
      l.forEach(function (r, i) {
        var x = r.querySelector('.mp-x'), m = r.querySelector('.mp-m'), q = r.querySelector('.mp-a'), e = md(r) === 'echange'; if (one) x.style.setProperty('display', 'none', 'important'); else x.style.removeProperty('display');
        q.id = id + '-a' + (i + 1); m.id = id + '-m' + (i + 1); r.querySelector('.mp-n').id = id + '-n' + (i + 1); r.querySelector('.mp-g').id = id + '-g' + (i + 1); /* la garde de 7 jours les retrouve (js/garde.js) */
        m.parentNode.classList.toggle('mp-0', !md(r)); r.querySelector('.mp-d').hidden = !e;
      });
      var say = !one || (o.one && T > 0 && md(l[0]) !== 'credit' && val(l[0]) !== T && !over(l[0])); sumEl.hidden = !say; box.querySelector('.mp-add').hidden = l.length > 5;
      if (say) sumEl.innerHTML = '<div>Payé : <b>' + a.fmt(s) + ' F</b>' + (cr ? ' · <b>' + a.fmt(cr) + ' F</b> à crédit' : '') + (!T ? '' : D > 0 ? ' · reste <b>' + a.fmt(D) + ' F</b>' + (o.rest ? ' ' + o.rest : '') : D < 0 ? ' · <b style="color:var(--rouge)">' + a.fmt(-D) + ' F de trop</b>' : cr ? '' : ' · tout est payé') + '</div>';
      f.hidden = !amt && T <= 0; mark();
    };
    /* Les cases commandent la page. */
    var push = function () {
      if (busy) return; busy = true;
      try {
        var l = R(), m = l.length > 1 ? 'plus' : md(l[0]); if (l.length === 1 && m && m !== 'credit' && m !== 'echange' && part()) m = 'plus';
        if (!m && model() === 'plus') m = keys[0]; /* la case qui reste n'a pas encore de moyen */
        var was = g.classList.contains('su-nomode'); mark(); if (m && (model() !== m || was)) setModel(m);
        if (amt && num(amt.value) !== sum()) { amt.value = sum(); amt.dispatchEvent(new Event('input')); }
        if (l.length === 1 && over(l[0])) o.cash(val(l[0]));
        view();
      } finally { busy = false; }
      if (o.on) o.on();
    };
    /* La case pas encore écrite à la main prend ce qui manque (x : celle qu'on écrit). */
    var even = function (x) {
      var l = R(), G = o.full ? T : base, c = l.filter(function (r) { return r !== x && !r._h; }).pop(); if (l.length < 2 || !(G > 0) || !c) return;
      put(c, Math.max(0, G - l.reduce(function (t, r) { return r === c ? t : t + val(r); }, 0)));
    };
    /* La page a changé la somme (remise, société, avance…) ou le choix (fiche rouverte). */
    var sync = function () {
      if (busy) return; var l = R(), r = l[0];
      if (l.length > 1 && !(T > 0) && !(amt && num(amt.value))) { l.slice(1).forEach(function (x) { x.remove(); }); l = [r]; r._h = false; r.querySelector('.mp-m').value = ''; put(r, 0); return push(); } /* plus rien à payer (vente vidée) : une seule case */
      if (l.length > 1) { even(null); return push(); }
      if (amt) { if (val(r) !== num(amt.value)) { put(r, num(amt.value)); r._h = false; } return view(); }
      if (!r._h || val(r) > T) { put(r, T); r._h = false; } push();
    };
    var add = function () {
      var l = R(); if (l.length === 1 && T > 0 && val(l[0]) === T) l[0]._h = false; /* toute la somme était déjà là : la 2e case prend sur elle (v1076) */
      if (l.length === 1 && !o.full) base = l[0]._h ? 0 : val(l[0]);
      line('', o.full ? Math.max(0, T - all()) : 0); push();
    };
    line(start, amt ? num(amt.value) : T);

    rows.addEventListener('input', function (e) { var q = e.target.closest('.mp-a'), r = q && q.closest('.mp-row'); if (!r) return; r._h = q.value !== ''; even(r); push(); });
    rows.addEventListener('change', function (e) {
      var r = e.target.closest('.mp-row'), l = R(); if (!r) return; if (e.target.closest('.mp-n,.mp-g')) { if (o.on) o.on(); return; }
      var ov = l.length === 1 && over(r); if (ov) o.cash(val(r)); /* il donne 20 000 pour 10 000 : « Montant reçu » 20 000, la case revient à 10 000 */
      if (ov || (l.length === 1 && md(r) === 'credit')) { put(r, T); r._h = false; } push();
    });
    box.addEventListener('click', function (e) {
      if (e.target.closest('.mp-add')) return add(); var x = e.target.closest('.mp-x'), r = x && x.closest('.mp-row'); if (!r || R().length < 2) return;
      r.remove(); var l = R(), G = o.full ? T : base; if (l.length === 1 && G > 0 && (o.full || !l[0]._h)) { put(l[0], G); l[0]._h = false; } else even(null); push();
    });
    /* Le choix changé ailleurs (fiche gardée 7 jours, touche de la page) : les cases suivent. */
    var back = function () { if (busy) return; var m = model(), l = R(); if (m === 'plus') { if (l.length === 1 && !part()) add(); return; } if (l.length === 1 && m && md(l[0]) !== m) { l[0].querySelector('.mp-m').value = m; view(); } };
    g.addEventListener('change', back); if (!rad) g.addEventListener('click', back);
    g._pr = function () { var x = miss()[0]; return x ? x.querySelector('.u-in') : box; }; /* js/verifie.js montre la case à remplir */
    view();
    return {
      /* Un échange garde son détail (d : « Véhicule : Toyota DK-1234-AB ») ; chaque bien reste sur sa ligne. m vide : le moyen n'est pas encore choisi (SU.mpBad le dit). */
      get: function () {
        var by = {}, out = []; R().forEach(function (r) { var v = val(r), m = md(r); if (!(v > 0) || m === 'credit') return; if (m === 'echange') { var n = r.querySelector('.mp-n').value.trim(); out.push({ m: m, a: v, d: (r.querySelector('.mp-g').value + (n ? ' : ' + n : '')).slice(0, 140), ok: !!n }); return; } if (!by[m]) { by[m] = { m: m, a: 0 }; out.push(by[m]); } by[m].a += v; }); return out;
      },
      sum: sum, multi: multi, sync: sync, setTotal: function (t) { T = num(t); sync(); },
      pick: function (m) { var l = R(); if (l.length === 1 && !md(l[0])) { l[0].querySelector('.mp-m').value = m; push(); } },
      reset: function () { var l = R(); l.slice(1).forEach(function (r) { r.remove(); }); l[0].querySelector('.mp-m').value = ''; l[0].querySelector('.mp-n').value = ''; l[0]._h = false; base = 0; put(l[0], amt ? num(amt.value) : T); push(); }
    };
  }
  window.SU_MOYENS = { mount: mount };
})();
