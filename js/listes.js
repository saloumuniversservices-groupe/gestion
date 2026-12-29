/* Gestion SU — module Listes : chaque choix est une liste qui s'ouvre dans sa case (le propriétaire, 29/12/2026, à propos des choix à toucher, l'un sous l'autre :
   « dans le logiciel, tout ce qu'on doit choisir doit être une liste dans une case dépliable, comme dans vente, caisse, devis, facture, tout, sans exceptions », v1025).
   Les pages n'ont rien à faire : le module repère tout seul les groupes de choix et montre une case à leur place :
     .roles  (boutons ronds, un seul choix : « Payé par », « Pour quelle activité »…) ;  .seg  (touches côte à côte : société, main d'œuvre ou diagnostic…) ;
     [data-liste="1"]  (petites touches ou lignes où l'on choisit une seule chose) ; data-liste="opt" : on peut aussi ne rien choisir ; data-liste="act" : choisir fait tout de suite une action, puis la case se vide ;
     data-lab="…" : le mot montré quand rien n'est choisi (sinon « Choisir »).
   Le groupe d'avant reste dans la page, invisible (.su-li-h) : choisir dans la case, c'est toucher la vraie touche ; donc aucune page, aucun calcul et aucun contrôle ne change
   (« Payé par · à choisir » de js/verifie.js compris). Une case reste d'accord avec son groupe quand la page le change elle-même (fiche rouverte, choix ajouté ou caché).
   Fermée, la case montre le nom du choix ; sa petite explication (« sans TVA »…) est écrite juste dessous (.su-li-n) et se lit aussi dans la liste ouverte.
   Plusieurs choix à la fois (.at-chk, #xMe, data-liste="multi", .roles de cases à cocher) : la même case, fermée, dit ce qui est choisi ; touchée, elle s'ouvre et montre les choix dessous.
   Les onglets aussi (.chips, .db-per et .db-tog dont une touche est choisie ; le propriétaire, 29/12/2026 : « on peut les faire comme les autres, par exemple catégories », v1027) : une case avec son nom
   à gauche (LAB : « Catégorie », « Période »…, ou data-lab sur la rangée ; sinon « Afficher »), à la place des onglets dans la page ; le doigt glisse toujours d'un choix à l'autre.
   Pas transformés : les montants rapides, les 5 ventes, les jours de l'agenda, WhatsApp, Tickets Wi-Fi, et [data-nolist]. */
(function () {
  'use strict';
  var SEL = '.roles,.seg,div.chips#eK,[data-liste]:not([data-liste="multi"])', NO = '.wfn,#waRoot,[data-nolist]';
  /* Les onglets : leur nom, d'après leur numéro dans la page (id), sinon d'après leur classe. */
  var TAB = '.chips:not([data-liste]):not(.at-chk):not(#xMe):not(#eK),.db-per,.db-tog', LAB = {
    pChips: 'Catégorie', lbC: 'Catégorie', bF: 'Catégorie', pF: 'Catégorie', eA: 'Activité', prP: 'Période', agP: 'Période', cmP: 'Période', svP: 'Période', fP: 'Dates', dvF: 'Devis', aF: 'Achats', oSt: 'Commandes',
    svF: 'Services', lvF: 'Livraisons', chF: 'Chargements', cuF: 'Cultures', vF: 'Véhicules', mF: 'Intervenants', hF: 'Rendez-vous', pT: 'Rubrique', kT: 'Rubrique', pyT: 'Rubrique', agT: 'Rubrique', pxT: 'À compléter', cF: 'Clients', rlF: 'Clients' };
  function isTab(g) { if (g.closest(NO + ',.at-chk')) return false; var K = [].slice.call(g.children); return K.length > 1 && K.every(function (x) { return x.tagName === 'BUTTON' || x.tagName === 'A'; }) && K.filter(function (x) { return x.classList.contains('on'); }).length === 1; }
  function tabLab(g) { return g.getAttribute('data-lab') || (g.classList.contains('db-per') ? 'Période' : g.classList.contains('db-tog') ? 'Classement' : g.classList.contains('ach-tabs') ? 'Commandes' : g.classList.contains('at-nav') ? 'Rubrique' : g.id && LAB[g.id]) || 'Afficher'; }
  function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  /* Le nom d'un choix (m) et sa petite explication (s). */
  function label(e) {
    var c = e.cloneNode(true), co = e.dataset.co; if (co) [].forEach.call(c.querySelectorAll('b'), function (b) { if (clean(b.textContent) === co) b.remove(); }); /* « SA Saloum Automobile » : le nom suffit */
    [].forEach.call(c.querySelectorAll('svg,img,input,.vh-ok'), function (x) { x.remove(); });
    var sm = [].filter.call(c.querySelectorAll('small,.small'), function (x) { return !x.parentNode.closest('small,.small'); }), s = sm.map(function (x) { var t = clean(x.textContent); x.replaceWith(' '); return t; }).filter(Boolean).join(' · ');
    [].forEach.call(c.querySelectorAll('*'), function (x) { x.parentNode.insertBefore(document.createTextNode(' '), x); });
    var m = clean(c.textContent).replace(/^✓\s*/, ''); s = s.replace(/^[·:\s]+/, ''); if (co && !s && m.indexOf(' · ') > 0) { s = m.split(' · ').slice(1).join(' · '); m = m.split(' · ')[0]; } if (co && m === m.toUpperCase()) m = { SA: 'Saloum Automobile', SUNUS: 'Saloum Univers Services Groupe' }[co] || m; return m ? { m: m, s: s } : { m: s, s: '' };
  }
  function full(l) { return l.s ? l.m + ' · ' + l.s : l.m; }
  /* Les choix d'un groupe : { e (ce qu'on voit), t (ce qu'on touche), on } ; null = ce n'est pas un choix unique. */
  function items(g) {
    var R = [].slice.call(g.querySelectorAll('input[type=radio]')), nm = g.classList.contains('su-nomode');
    if (R.length) { if (g.querySelector('input[type=checkbox]') || R.some(function (r) { return r.name !== R[0].name; })) return null; return R.map(function (r) { return { e: r.closest('label') || r, t: r, on: r.checked && !nm }; }); }
    if (g.classList.contains('roles')) return null;
    return [].filter.call(g.querySelectorAll(g._tab ? 'button,a' : 'button'), function (b) { return !b.parentNode.closest('button'); }).map(function (b) { return { e: b, t: b, on: b.classList.contains('on') && !nm }; });
  }
  function off(e) { return e.hidden || getComputedStyle(e).display === 'none'; }
  function title(g) { if (g._tab) return tabLab(g); var f = g.closest('.field'), s = f && f.querySelector('span,b') && !g.contains(f.querySelector('span,b')) ? f.querySelector('span,b') : g.previousElementSibling; while (s && s.matches('.su-lm,.su-li,.su-li-n,.su-ong')) s = s.previousElementSibling; return clean(g.getAttribute('data-lab') || g.getAttribute('aria-label') || (s && !s.matches('select,input,button,div.stack') ? s.textContent : '')).slice(0, 80) || 'Choisir'; }
  /* Une case trop petite pour le plus long des noms (téléphone : le titre à gauche, la case à droite) passe sous son titre. */
  var CV = null; function wide(S, L) { var f = S.closest('.field'); if (!f || !S.offsetParent) return; if (!CV) CV = document.createElement('canvas').getContext('2d'); CV.font = getComputedStyle(S).font; var w = Math.max.apply(null, L.map(function (x) { return CV.measureText(x.m).width; })), room = (f.clientWidth || 300) * .66 - 10 - 44; f.classList.toggle('su-li-w', w > room); }
  /* Un onglet : le nom à gauche dans la case, ou au-dessus du choix quand les deux ne tiennent pas sur la ligne. */
  function lay(S, t) { var W = S._w, b = W.firstChild, w; W.classList.remove('su-ong-2'); S.style.paddingLeft = ''; if (!S.offsetParent) return; if (!CV) CV = document.createElement('canvas').getContext('2d'); CV.font = getComputedStyle(S).font; w = b.offsetWidth; if (w + CV.measureText(t).width + 62 > W.clientWidth) W.classList.add('su-ong-2'); else S.style.paddingLeft = (w + 24) + 'px'; }
  function note(g) { var S = g._li, n = S.nextSibling; return S._w ? null : n && n.classList && n.classList.contains('su-li-n') ? n : null; }
  function sync(g) {
    var S = g._li, L = items(g), N; if (!S) return; N = note(g); if (!L || L.length < 2) { (S._w || S).style.display = 'none'; if (N) N.hidden = true; g.classList.remove('su-li-h'); S._sig = ''; return; }
    var act = g.getAttribute('data-liste') === 'act', opt = g.getAttribute('data-liste') === 'opt', V = L.filter(function (x) { return !off(x.e); }), cur = act ? null : L.filter(function (x) { return x.on; })[0], hid = off(g) || !V.length;
    if (cur && V.indexOf(cur) < 0) cur = null;
    var T = V.map(function (x) { return label(x.e); }), cl = cur ? T[V.indexOf(cur)] : null, k = cur ? String(L.indexOf(cur)) : '', lab = g.getAttribute('data-lab') || 'Choisir', sig = [hid, opt, k, lab, S.offsetParent ? S.clientWidth : 0].concat(V.map(function (x, i) { return L.indexOf(x) + (x.t.disabled ? '!' : '') + full(T[i]); })).join('|');
    if (S._sig === sig) { if (S.value !== k) S.value = k; return; } S._sig = sig;
    S.innerHTML = ''; var add = function (v, t, d) { var o = document.createElement('option'); o.value = v; o.textContent = t; if (d) o.disabled = true; S.appendChild(o); };
    if (!cur || opt) add('', cur ? '—' : lab);
    V.forEach(function (x, i) { add(String(L.indexOf(x)), x === cur && !g._tab ? T[i].m : full(T[i]), x.t.disabled); });
    S.value = k; (S._w || S).style.display = hid ? 'none' : ''; S.classList.toggle('su-li-0', !cur && !opt && !act); S.setAttribute('aria-label', title(g)); g.classList.add('su-li-h'); if (cur && cur.e.dataset.co) S.dataset.co = cur.e.dataset.co; else delete S.dataset.co; if (g.classList.contains('at-t3')) S.dataset.lv = cur ? cur.e.dataset.v : '';
    if (S._w) { S._w.firstChild.textContent = title(g); lay(S, cl ? full(cl) : lab); return; }
    if (!N && cl && cl.s) { N = document.createElement('div'); N.className = 'su-li-n small muted'; S.parentNode.insertBefore(N, S.nextSibling); } if (N) { N.hidden = hid || !cl || !cl.s; if (cl && N.textContent !== cl.s) N.textContent = cl.s; }
    wide(S, T);
  }
  function pick(g, S) {
    var L = items(g) || [], v = S.value, x = v === '' ? L.filter(function (y) { return y.on; })[0] : L[+v]; if (!x) return sync(g);
    if (v !== '' && x.on && x.t.type !== 'radio') return sync(g);
    S._sig = ''; window.SU_LISTES.hand = true; try { x.t.click(); } finally { window.SU_LISTES.hand = false; } setTimeout(function () { if (g.isConnected) sync(g); }, 0); setTimeout(all, 80);
  }
  function watch(g, f) { if (window.MutationObserver) new MutationObserver(function () { if (!g._t) g._t = setTimeout(function () { g._t = 0; if (g.isConnected) f(g); }, 0); }).observe(g, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'style', 'disabled'] }); }
  /* La case des onglets va là où ils étaient dans la page (sur téléphone, le logiciel les emmène tout en haut : g._at garde leur place d'avant), sinon juste après eux. */
  function put(g, W) {
    var a = g._at, p = a && a.p; if (p && p.isConnected && p !== g.parentNode) { if (a.n && a.n.parentNode === p) return p.insertBefore(W, a.n); if (a.v && a.v.parentNode === p) return p.insertBefore(W, a.v.nextSibling); }
    g.parentNode.insertBefore(W, g.nextSibling);
  }
  function make(g, tab) {
    if (g._li || g.closest(NO) || g._lm) return; if (tab) g._tab = true; var L = items(g), W; if (!L || L.length < 2) return;
    var S = document.createElement('select'); S.className = 'input su-li'; S.setAttribute('data-nogarde', '1'); S._g = g; g._li = S;
    /* La case est juste après son groupe : le titre reste le voisin d'avant (js/verifie.js). Ses événements ne sortent pas : la page reçoit ceux de la vraie touche. */
    if (tab) { W = document.createElement('div'); W.className = 'su-ong' + (g.classList.contains('db-per') ? ' su-ong-db' : ''); W.appendChild(document.createElement('span')); W.appendChild(S); S._w = W; put(g, W); } else g.parentNode.insertBefore(S, g.nextSibling);
    S.addEventListener('input', function (e) { e.stopPropagation(); }); S.addEventListener('change', function (e) { e.stopPropagation(); pick(g, S); });
    watch(g, sync); sync(g);
  }
  /* Plusieurs choix à la fois : une case qui s'ouvre sur place. */
  var MUL = '.at-chk:not([data-liste="opt"]):not([data-liste="1"]),#xMe,[data-liste="multi"],.roles';
  function many(g) {
    var C = [].slice.call(g.querySelectorAll('input[type=checkbox]')); if (C.length) return C.map(function (c) { return { e: c.closest('label') || c, on: c.checked }; });
    return g.classList.contains('roles') ? [] : [].map.call(g.querySelectorAll('button'), function (b) { return { e: b, on: b.classList.contains('on') }; });
  }
  function msync(g) {
    var B = g._lm; if (!B) return; var L = many(g).filter(function (x) { return !off(x.e); }), on = L.filter(function (x) { return x.on; }).map(function (x) { return label(x.e).m; }), hid = off(g) || !L.length, t = on.length ? on.join(', ') : g.getAttribute('data-lab') || 'Choisir', sig = hid + '|' + t + '|' + !!g._op;
    if (B._sig === sig) return; B._sig = sig; B.firstChild.textContent = t; B.style.display = hid ? 'none' : ''; B.classList.toggle('su-li-0', !on.length); B.classList.toggle('su-lm-o', !!g._op); B.setAttribute('aria-expanded', g._op ? 'true' : 'false'); B.setAttribute('aria-label', title(g) + ' : ' + t); g.classList.toggle('su-li-h', !g._op); g.classList.toggle('su-lm-g', !!g._op);
  }
  function mmake(g) {
    if (g._lm || g._li || g.closest(NO)) return; var L = many(g); if (L.length < 2 || (g.classList.contains('roles') && g.querySelector('input[type=radio]'))) return;
    var B = document.createElement('button'); B.type = 'button'; B.className = 'input su-lm'; B.setAttribute('data-noic', '1'); B.appendChild(document.createElement('span')); B._g = g; g._lm = B; g.parentNode.insertBefore(B, g);
    B.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); g._op = !g._op; msync(g); });
    watch(g, msync); msync(g);
  }
  function each(s, f) { [].forEach.call(document.querySelectorAll(s), f); }
  function scan() {
    each('button.su-lm', function (B) { if (!B._g || !B._g.isConnected || B._g.parentNode !== B.parentNode) B.remove(); });
    each(MUL, function (g) { if (g._lm && !g._lm.isConnected) { g._lm = null; g.classList.remove('su-li-h'); } if (!g._lm) mmake(g); });
    each('select.su-li', function (S) { if (S._w) { if (!S._g.isConnected) S._w.remove(); return; } if (!S._g || !S._g.isConnected || S._g.parentNode !== S.parentNode) { var n = S.nextSibling; if (n && n.classList && n.classList.contains('su-li-n')) n.remove(); S.remove(); } });
    each(SEL, function (g) { if (g._li && !g._li.isConnected) { g._li = null; g.classList.remove('su-li-h'); } if (!g._li) make(g); });
    each(TAB, function (g) { if (g._li && !g._li.isConnected) { g._li = null; g.classList.remove('su-li-h'); } if (!g._li && isTab(g)) make(g, true); });
  }
  function moved(M) { M.forEach(function (m) { [].forEach.call(m.removedNodes, function (x) { if (x.nodeType === 1 && x.matches(TAB) && m.target.id !== 'main') x._at = { p: m.target, v: m.previousSibling, n: m.nextSibling }; }); }); later(); }
  function all() { each('select.su-li', function (S) { if (S._g && S._g.isConnected) sync(S._g); }); each('button.su-lm', function (B) { if (B._g && B._g.isConnected) msync(B._g); }); }
  var tm = 0, later = function () { if (!tm) tm = setTimeout(function () { tm = 0; scan(); }, 0); }, ta = 0, soon = function () { if (!ta) ta = setTimeout(function () { ta = 0; all(); }, 30); };
  if (window.MutationObserver) new MutationObserver(moved).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('change', soon, true); document.addEventListener('click', soon, true); window.addEventListener('resize', soon); setInterval(all, 1000); later();
  window.SU_LISTES = { hand: false, scan: scan, sync: all, of: function (g) { return g && g._li && g.classList.contains('su-li-h') ? g._li : g; } };
})();
