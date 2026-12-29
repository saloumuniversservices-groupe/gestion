/* Gestion SU — module garde : chaque page reste comme on l'a laissée, pendant 7 jours (demande du propriétaire, 05/12/2026, sans exception).
   Ce qu'on a écrit dans les cases, les onglets choisis et la fenêtre ouverte (Nouvel achat, Modifier la facture…) sont gardés sur l'appareil
   (localStorage « su_garde_<compte> »), même si on change de page, ferme le logiciel ou éteint le téléphone.
   Tout s'efface quand on termine (Enregistrer, Encaisser, Valider…) ou quand on ferme la fenêtre (« Fermer », « Retour »), ou par « Recommencer ».
   En revenant sur la page, un petit rappel dit ce qu'on faisait. Le tableau de bord montre en haut tout le travail laissé en cours.
   Nouvelle vente (5 comptoirs) et la fiche de réception ont déjà leur propre garde : ils sont repris tels quels et listés au tableau de bord.
   UNE RECHERCHE N'EST JAMAIS GARDÉE (demande du propriétaire, 15/12/2026 : « une fois qu'on fait la recherche et fermer, tout doit revenir à 0 », v810) :
   ni 7 jours, ni d'une page à l'autre. Logiciel fermé puis rouvert, ou page rouverte par le menu : la case de recherche est vide et la liste entière.
   Seul le Retour (flèche) rend la page comme on l'a laissée, avec sa recherche, pour continuer dans les résultats. */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  var KEEP = 6048e5, data = null, dataK = '', leaving = false, saveT = 0, opener = null, openerT = 0, cur = '';
  var FIN = /^(enregistrer|encaisser|valider|envoyer|terminer|confirmer|créer|facturer|payer|recevoir|livrer|clôturer|supprimer|annuler|oui|c'est fait|faire partir|transformer|appliquer)/i;
  var NOOPEN = /(pdf|imprimer|partager|whatsapp|télécharger|appeler|envoyer|supprimer|annuler|encaisser|valider|enregistrer|créer|payer|déconnexion|recharger|réessayer|recommencer|continuer)/i;
  var SKIP = /^#\/(caisse\/?|atelier\/fiche|wamsg.*)$/; /* pages qui ont déjà leur propre garde */
  function email() { var a = A(); return (a && a.S && a.S.email) || ''; }
  function load() {
    var k = 'su_garde_' + email(); if (data && dataK === k) return data;
    dataK = k; try { data = JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (e) { data = {}; }
    var now = Date.now(); Object.keys(data).forEach(function (p) { if (!data[p] || now - (data[p].t || 0) > KEEP) delete data[p]; });
    /* Les recherches gardées avant la v810 sont retirées : une page qui n'avait que ça n'est plus « en cours ». */
    var cut = 0; Object.keys(data).forEach(function (p) { var x = data[p]; cut += noQ(x.f) + noQ(x.sh && x.sh.f); if (empty(x)) { delete data[p]; cut++; } });
    if (cut) later();
    return data;
  }
  /* Une recherche gardée se reconnaît à son nom (« Recherche », « Chercher… ») ou, une fois la page ouverte, à sa case (type « search », barre du haut). */
  function noQ(f) { var n = 0; Object.keys(f || {}).forEach(function (k) { var o = f[k] || {}; if (o.l === 'Recherche' || /^(re)?cherch|^search$/i.test(o.s || '')) { delete f[k]; n++; } }); return n; }
  function dropQ(f) { var n = 0; Object.keys(f || {}).forEach(function (k) { if (k.indexOf('i:')) return; var e = document.getElementById(k.slice(2)); if (e && (e.type === 'search' || e.closest('.topbar'))) { delete f[k]; n++; } }); return n; }
  function keep() { clearTimeout(saveT); saveT = 0; if (!data) return; try { localStorage.setItem(dataK, JSON.stringify(data)); } catch (e) {} }
  function later() { if (!saveT) saveT = setTimeout(keep, 400); }
  function page() { return (location.hash || '#/accueil').split('?')[0]; }
  function main() { return document.getElementById('main'); }
  function area() { return document.getElementById('lay') || main(); } /* la page, avec sa case de recherche posée dans la barre du haut */
  function txt(e) { return String((e && e.textContent) || '').replace(/\s+/g, ' ').trim(); }
  function empty(x) { return !x || (!Object.keys(x.f || {}).length && !Object.keys(x.tabs || {}).length && !x.sh); }
  /* ---- Les cases ---- */
  function ctrls(root, inSheet) {
    return [].filter.call(root.querySelectorAll('input,select,textarea'), function (e) {
      if (e.closest('[data-nogarde],#suSnap,#waDockBox,.su-garde,.pos-slots,#side')) return false;
      if (e.closest('.topbar') || e.type === 'search') return false; /* une recherche (et ses petits filtres) n'est jamais gardée (v810) */
      if (!inSheet && e.closest('.sheet-bg')) return false;
      if (/^(hidden|file|password|button|submit|reset|image)$/i.test(e.type || '')) return false;
      return !(e.id === 'bigSearch' || e.id === 'qs' || e.autocomplete === 'one-time-code' || e.dataset.sort);
    });
  }
  function label(e) {
    if (e.closest('.topbar')) return 'Recherche'; /* la case de recherche de la page, posée dans la barre du haut */
    var l = e.closest('label'), t = '';
    if (l) { var c = l.cloneNode(true); [].forEach.call(c.querySelectorAll('input,select,textarea,option'), function (x) { x.remove(); }); t = txt(c); }
    if (!t && e.id) { var f = document.querySelector('label[for="' + e.id + '"]'); if (f) t = txt(f); }
    return (t || e.getAttribute('placeholder') || e.getAttribute('aria-label') || '').slice(0, 40);
  }
  function fkey(e, i) { return e.id ? 'i:' + e.id : e.name ? 'n:' + e.name : 'x:' + i; }
  function read(e) {
    var lb = label(e), o = { s: (lb || e.type || e.tagName).toLowerCase(), l: lb };
    if (e.type === 'checkbox' || e.type === 'radio') { o.c = e.checked; if (e.type === 'radio') o.r = e.value; }
    else { o.v = e.value; if (e.tagName === 'SELECT' && e.selectedIndex >= 0) o.d = txt(e.options[e.selectedIndex]); }
    return o;
  }
  /* Seules les cases que la personne a touchées sont gardées (pas les valeurs que la page met toute seule). */
  function grab(root, inSheet, into) {
    var f = into || {};
    ctrls(root, inSheet).forEach(function (e, i) {
      if (!e.hasAttribute('data-gu') || (e.type === 'radio' && !e.checked)) return; var k = fkey(e, i), o = read(e); /* boutons ronds : seulement celui qui est choisi */
      if (o.c === undefined && !String(o.v || '').trim() && e.tagName !== 'SELECT') delete f[k]; else f[k] = o;
    });
    return f;
  }
  function find(root, inSheet, k, o) {
    var list = ctrls(root, inSheet);
    if (k.indexOf('i:') === 0) { var e = root.querySelector('#' + (window.CSS && CSS.escape ? CSS.escape(k.slice(2)) : k.slice(2))); return e && list.indexOf(e) >= 0 ? e : null; }
    if (k.indexOf('n:') === 0) { for (var j = 0; j < list.length; j++) if (list[j].name === k.slice(2) && (list[j].type !== 'radio' || (o.c && (o.r !== undefined ? list[j].value === o.r : label(list[j]) === o.l)))) return list[j]; return null; } /* le bouton rond choisi, pas le premier de la rangée (v1025 : « Wave » revenait en « Espèces ») */
    var x = list[+k.slice(2)]; return x && read(x).s === o.s ? x : null;
  }
  function put(root, inSheet, f) {
    var n = 0;
    Object.keys(f || {}).forEach(function (k) {
      var o = f[k], e = find(root, inSheet, k, o); if (!e || e.hasAttribute('data-gu')) return; /* déjà remise, ou touchée par la personne : on n'y touche plus */
      if (o.c !== undefined) { if (e.checked === o.c) { e.setAttribute('data-gu', '1'); if (o.c && window.SU_VERIF) window.SU_VERIF.chosen(e); return; } e.checked = o.c; }
      else { if (e.value === o.v) { e.setAttribute('data-gu', '1'); return; } if (e.tagName === 'SELECT' && ![].some.call(e.options, function (p) { return p.value === o.v; })) return; e.value = o.v; }
      e.setAttribute('data-gu', '1'); n++;
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return n;
  }
  /* ---- Ce qu'on faisait, en une phrase ---- */
  function said(f, max) {
    return Object.keys(f || {}).map(function (k) { var o = f[k]; if (o.c !== undefined) return ''; var v = String(o.d || o.v || '').trim(); if (!v) return ''; v = v.length > 28 ? v.slice(0, 27) + '…' : v; return (o.l && o.l.length < 26 ? o.l.replace(/\s*[:*]\s*$/, '') + ' : ' : '') + v; })
      .filter(Boolean).slice(0, max || 3).join(' · ');
  }
  function what(x) {
    if (!x) return '';
    var s = x.sh ? (x.sh.title || 'Fenêtre ouverte') + (said(x.sh.f) ? ' — ' + said(x.sh.f) : '') : '';
    var p = said(x.f), tb = Object.keys(x.tabs || {}).map(function (k) { return x.tabs[k]; }).join(', ');
    return [s, p, !s && !p && tb ? 'onglet ' + tb : ''].filter(Boolean).join(' · ');
  }
  function ago(t) {
    var m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : m < 1440 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' jour' + (Math.round(m / 1440) > 1 ? 's' : '');
  }
  function title() { var h = document.querySelector('#main .head h1, #main h1'); return txt(h) || (A() && A().S.route) || ''; }
  /* ---- Garder ---- */
  function entry(p, make) { var d = load(); if (!d[p] && make) d[p] = { t: Date.now(), f: {}, tabs: {} }; return d[p]; }
  function savePage(full) {
    var p = cur || page(), m = area(); if (!m || SKIP.test(p) || !email()) return;
    var x = entry(p, true); x.f = grab(m, false, full ? {} : x.f); x.title = title() || x.title; x.at = p;
    sheetOf(function (sh) { if (sh._g && !sh._fin) { sh._g.f = grab(sh, true, sh._g.f); sh._g.title = txt(sh.querySelector('.sheet-head h2, h2')) || sh._g.title; x.sh = sh._g; } });
    if (empty(x)) delete load()[p]; else x.t = Date.now();
    later();
  }
  function sheetOf(fn) { [].forEach.call(document.querySelectorAll('.sheet-bg>.sheet'), fn); }
  function opDesc(e) {
    var d = { tag: e.tagName, t: txt(e).slice(0, 60), a: {} };
    if (e.id) d.id = e.id;
    [].forEach.call(e.attributes, function (at) { if (/^data-/.test(at.name) && !/^data-(gu|io|tidy|noic)$/.test(at.name)) d.a[at.name] = at.value; });
    return d;
  }
  function opFind(d) {
    var m = main(); if (!m || !d) return null;
    if (d.id) { var x = document.getElementById(d.id); if (x && m.contains(x)) return x; }
    var ks = Object.keys(d.a || {}), list = m.querySelectorAll(d.tag);
    for (var i = 0; i < list.length; i++) {
      var e = list[i]; if (e.closest('#suSnap')) continue;
      if (ks.length ? ks.every(function (k) { return e.getAttribute(k) === d.a[k]; }) : txt(e).slice(0, 60) === d.t) return e;
    }
    return null;
  }
  /* Fait par la personne : un vrai geste, ou un choix fait dans la liste d'une case (js/listes.js touche alors la vraie touche à sa place). */
  function hand(ev) { return ev.isTrusted || !!(window.SU_LISTES && window.SU_LISTES.hand); }
  document.addEventListener('input', function (ev) { var t = ev.target; if (!t || !t.closest || (!hand(ev) && t !== document.activeElement)) return; /* la personne écrit dans cette case */ t.setAttribute('data-gu', '1'); if (t.closest('#main,.sheet-bg,.topbar')) { hideBanner(); clearTimeout(savePage.t); savePage.t = setTimeout(function () { savePage(); }, 350); } }, true);
  document.addEventListener('change', function (ev) { var t = ev.target; if (!t || !t.closest || (!hand(ev) && t !== document.activeElement)) return; /* la personne écrit dans cette case */ t.setAttribute('data-gu', '1'); if (t.closest('#main,.sheet-bg,.topbar')) { clearTimeout(savePage.t); savePage.t = setTimeout(function () { savePage(); }, 350); } }, true);
  document.addEventListener('click', function (ev) {
    if (!hand(ev) || !ev.target.closest) return;
    var b = ev.target.closest('button,a,[role=button],[data-id],.item,.tile,tr'), m = main(); if (!b) return;
    var sh = b.closest('.sheet-bg>.sheet');
    if (sh) { if (FIN.test(txt(b))) { sh._fin = true; setTimeout(function () { if (document.contains(sh)) sh._fin = false; }, 4000); } return; }
    if (!m || !m.contains(b) || b.closest('.su-garde,[data-nogarde]')) { opener = null; return; }
    /* Un onglet de la page : on le retient. */
    var tb = b.closest('.chips>*,.seg>*');
    if (tb && !(b.tagName === 'A' && /^#/.test(b.getAttribute('href') || '')) && !SKIP.test(page())) {
      var all = [].slice.call(m.querySelectorAll('.chips,.seg')).filter(function (c) { return !c.closest('.sheet-bg,#suSnap'); }), i = all.indexOf(tb.parentNode);
      if (i >= 0) { var x = entry(page(), true); x.tabs[i] = txt(tb).slice(0, 40); x.title = title(); x.t = Date.now(); later(); }
      return;
    }
    if (FIN.test(txt(b))) { var p = page(); setTimeout(function () { if (page() === p) savePage(true); else { delete load()[p]; keep(); } }, 1500); return; }
    opener = NOOPEN.test(txt(b)) ? null : opDesc(b); openerT = Date.now();
  }, true);
  /* Appelé par sheet() dans app.js. */
  function opened(sh) {
    if (!sh || sh.classList.contains('wz') || SKIP.test(page())) return;
    if (opener && Date.now() - openerT < 1500 && ![].some.call(document.querySelectorAll('.sheet-bg>.sheet'), function (o) { return o !== sh && o._g; })) sh._g = { op: opener, f: {}, title: '' };
    opener = null;
    if (sh._g && pending) { var f = pending; pending = null; var n = 0, t = setInterval(function () { dropQ(f); put(sh, true, f); sh._g.f = f; if (++n > 6) clearInterval(t); }, 250); }
  }
  function closed(sh) {
    if (!sh || !sh._g) return;
    var x = entry(cur || page());
    if (leaving && !sh._fin) { if (x) { sh._g.f = grab(sh, true, sh._g.f); x.sh = sh._g; x.t = Date.now(); keep(); } return; }
    if (x) { delete x.sh; if (empty(x)) delete load()[cur || page()]; keep(); }
  }
  /* Appelé par route() dans app.js, avant de changer de page. */
  function leave() {
    if (!cur) return; leaving = true; savePage();
    var x = load()[cur]; if (x) x.y = Math.max(window.scrollY || 0, (document.querySelector('.content') || {}).scrollTop || 0);
    keep();
  }
  /* ---- Revenir sur la page ---- */
  var pending = null;
  function hideBanner() { var b = document.querySelector('#main .su-garde'); if (b) b.remove(); }
  /* « Recommencer » repart vraiment de zéro (v808, le propriétaire, 15/12/2026 : « la liste des produits n'affiche pas » : une recherche gardée
     restait dans la case et la liste ne montrait qu'un produit, même après « Recommencer ») : chaque case gardée de la page est vidée (une liste
     revient à son choix de départ) et la page est prévenue (input, change), pour que sa recherche ou son filtre reparte de zéro. */
  function wipe(f) {
    var root = area() || main(); if (!root) return;
    Object.keys(f || {}).forEach(function (k) {
      var o = f[k], e = find(root, false, k, o), d = 0, j; if (!e) return;
      if (o.c !== undefined) e.checked = e.defaultChecked;
      else if (e.tagName === 'SELECT') { for (j = 0; j < e.options.length; j++) if (e.options[j].defaultSelected) { d = j; break; } if (e.options[d] && e.options[d].value === o.v) d = 0; e.selectedIndex = d; }
      else e.value = '';
      e.removeAttribute('data-gu');
      /* suLate : tout de suite, sans l'attente de 170 ms des recherches (app.js), car la page est redessinée juste après. */
      clearTimeout(e.__suT); var ev = new Event('input', { bubbles: true }); ev.suLate = true; e.dispatchEvent(ev); e.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  function banner(x, p) {
    var m = main(), w = what(x); if (!m || !w || document.querySelector('#main .su-garde')) return;
    var d = document.createElement('div'); d.className = 'su-garde';
    d.innerHTML = '<div class="sg-t"><b>Vous étiez en train de faire :</b> ' + A().esc(w) + ' <span class="sg-a">· ' + ago(x.t) + '</span></div>' +
      '<div class="sg-b"><button type="button" class="btn sm" data-sg="ok">Continuer</button><button type="button" class="btn sm ghost" data-sg="new">Recommencer</button></div>';
    var hd = m.querySelector('.head'); if (hd && hd.parentNode) hd.parentNode.insertBefore(d, hd.nextSibling); else m.insertBefore(d, m.firstChild);
    d.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-sg]'); if (!b) return;
      if (b.dataset.sg === 'ok') { d.remove(); return; }
      var f0 = (load()[p] || {}).f; delete load()[p]; keep(); wipe(f0);
      sheetOf(function (sh) { if (sh._g) { sh._g = null; var c = sh.querySelector('.sheet-x'); if (c) c.click(); } });
      if (window.onhashchange) window.onhashchange();
    });
  }
  /* Une page ouverte par le menu (ou un lien) repart de zéro (v810) : la recherche restée dans la mémoire de la page est vidée et la page
     prévenue (input), pour que sa liste revienne entière. Pas au Retour (S.back, posé par route() de app.js) : là, la page revient comme on
     l'a laissée. Une recherche écrite dans l'adresse (#/frey/<recherche>) reste, et ce que la personne écrit en arrivant (data-gu) aussi. */
  function zero() {
    var S = A().S || {}; if (S.back) return;
    var nav = S.nav, n = 0, arg = '', low = function (s) { return String(s || '').trim().toLowerCase(); };
    try { arg = low(decodeURIComponent(page().replace(/^#\/?/, '').split('/').slice(1).join('/'))); } catch (e) {}
    var go = function () {
      if ((A().S || {}).nav !== nav) return false;
      [].forEach.call(document.querySelectorAll('.topbar .gs.pg input[type=search],#main input[type=search]'), function (e) {
        if (e.__z || e.closest('.sheet-bg,#suSnap,#waRoot,[data-nogarde]')) return; e.__z = 1; /* vue une fois : ce qui s'écrit après n'est plus touché */
        var v = low(e.value); if (!v || e.hasAttribute('data-gu') || (arg && (arg === v || arg.split('/').pop() === v))) return;
        e.value = ''; clearTimeout(e.__suT); var ev = new Event('input', { bubbles: true }); ev.suLate = true; e.dispatchEvent(ev);
      });
      return true;
    };
    go(); var t = setInterval(function () { if (!go() || ++n > 7) clearInterval(t); }, 300);
  }
  function arrive() {
    leaving = false; cur = page(); pending = null;
    var p = cur, x = load()[p], go = null; try { go = sessionStorage.getItem('su_garde_go'); sessionStorage.removeItem('su_garde_go'); } catch (e) {}
    zero();
    if (p === '#/accueil') setTimeout(home, 300);
    if (!x || SKIP.test(p)) return;
    var nav = (A().S || {}).nav, n = 0, tabsDone = {}, opened1 = false;
    var t = setInterval(function () {
      if ((A().S || {}).nav !== nav || page() !== p) { clearInterval(t); return; }
      var m = main(); if (!m) return;
      var all = [].slice.call(m.querySelectorAll('.chips,.seg')).filter(function (c) { return !c.closest('.sheet-bg,#suSnap'); });
      Object.keys(x.tabs || {}).forEach(function (i) { if (tabsDone[i]) return; var c = all[+i]; if (!c) return; var b = [].filter.call(c.children, function (k) { return txt(k).slice(0, 40) === x.tabs[i]; })[0]; tabsDone[i] = 1; if (b && !b.classList.contains('on')) b.click(); });
      if (dropQ(x.f)) { if (empty(x)) { delete load()[p]; keep(); clearInterval(t); return; } later(); } /* une recherche gardée avant la v810 */
      put(area() || m, false, x.f);
      if (n === 3 && x.sh && !opened1) {
        opened1 = true; var op = opFind(x.sh.op);
        if (op && !document.querySelector('.sheet-bg')) { opener = x.sh.op; openerT = Date.now(); pending = x.sh.f; op.click(); }
      }
      if (n === 4) { if (Date.now() - x.t > 30000 || go === p) banner(x, p); /* le rappel, quand on revient après être parti */ if (go === p && x.y > 0) { window.scrollTo(0, x.y); var c = document.querySelector('.content'); if (c) c.scrollTop = x.y; } }
      if (++n > 9) clearInterval(t);
    }, 300);
  }
  /* ---- Tableau de bord : « Travail en cours » ----
     Gérant : la boîte verte des alertes est partagée en deux, Alertes à gauche, Travail en cours à droite (demande du propriétaire, 05/12/2026).
     Les autres (sans boîte d'alertes) : une carte en haut du tableau de bord. */
  function rows() {
    var a = A(), out = [], d = load(), now = Date.now();
    Object.keys(d).forEach(function (p) { var x = d[p]; if (p === '#/accueil' || !(x.sh || said(x.f))) return; out.push({ t: x.t, h: p, n: x.title || p.slice(2), w: what(x), del: 1 }); });
    try {
      var o = JSON.parse(localStorage.getItem('su_pos_' + email()) || 'null');
      ((o && o.s) || []).forEach(function (s, i) {
        var full = s && ((s.cart && s.cart.length) || (s.client && (s.client.name || s.client.phone))); if (!full) return;
        var tot = (s.cart || []).reduce(function (z, it) { return z + Math.round(it.qty * it.price); }, 0);
        out.push({ t: s.since || now, h: '#/caisse', slot: i, del: 1, n: 'Nouvelle vente · comptoir ' + (i + 1), w: [(s.client && s.client.name) || '', (s.cart || []).length ? (s.cart.length + ' article' + (s.cart.length > 1 ? 's' : '')) : '', tot ? a.fmt(tot) + ' F' : ''].filter(Boolean).join(' · ') });
      });
    } catch (e) {}
    try {
      var fi = JSON.parse(localStorage.getItem('su_fiche_' + email()) || 'null');
      if (fi && fi.f && now - fi.at <= KEEP) { var fv = fi.f; out.push({ t: fi.at, h: '#/atelier/fiche', fiche: 1, del: 1, n: 'Fiche de réception', w: [fv.nC, fv.nT || fv.nP].filter(Boolean).join(' · ') || 'commencée' }); }
    } catch (e) {}
    return out.sort(function (x, y) { return y.t - x.t; });
  }
  function rowsHTML(list) {
    var esc = A().esc;
    return list.map(function (r, i) {
      return '<div class="sg-r"><a href="' + esc(r.h) + '" data-sgo="' + i + '" data-noic><b>' + esc(r.n) + '</b><small>' + esc(r.w) + ' · ' + ago(r.t) + '</small></a>' + (r.del ? '<button type="button" class="sg-x" data-sgx="' + i + '" data-noic>Effacer</button>' : '') + '</div>';
    }).join('');
  }
  /* Effacer une ligne : la page gardée, le comptoir de Nouvelle vente ou la fiche de réception. */
  function drop(r) {
    if (!r) return;
    if (r.slot != null) { if (window.SU_CAISSE && window.SU_CAISSE.slotClear) window.SU_CAISSE.slotClear(r.slot); else try { var o = JSON.parse(localStorage.getItem('su_pos_' + email()) || 'null'); if (o && o.s) { o.s[r.slot] = {}; localStorage.setItem('su_pos_' + email(), JSON.stringify(o)); } } catch (e) {} return; }
    if (r.fiche) { if (window.SU_FICHE_DROP) window.SU_FICHE_DROP(); else try { localStorage.removeItem('su_fiche_' + email()); } catch (e) {} return; }
    delete load()[r.h]; keep();
  }
  function rowsClick(box, list, done) {
    box.addEventListener('click', function (ev) {
      var x = ev.target.closest('[data-sgx]');
      if (x) { ev.preventDefault(); drop(list[+x.dataset.sgx]); x.parentNode.remove(); if (done) done(); return; }
      var g = ev.target.closest('[data-sgo]'); if (!g) return; var r = list[+g.dataset.sgo];
      try { sessionStorage.setItem('su_garde_go', r.h); if (r.slot != null) sessionStorage.setItem('su_slot_go', String(r.slot)); } catch (e) {}
      if (done) { ev.preventDefault(); done(true); location.hash = r.h; }
    });
  }
  /* La moitié droite de la boîte des alertes (appelée par js/tableau.js). */
  function tcBtn() {
    var I = A().I, l = rows(), n = l.length;
    return '<button type="button" class="db-alb su-tcb' + (n ? '' : ' calm') + '" id="suTcB" data-nogarde data-noic><span class="db-alb-i">' + (I.clock || I.list || '') + '</span><span class="db-alb-t"><b>' + n + '</b><span>En cours</span><small>' + (n ? A().esc(l[0].n) : 'Rien en attente') + '</small></span></button>';
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('#suTcB'); if (!b) return;
    var list = rows(), a = A();
    a.sheet('<h2>Travail en cours</h2>' + (list.length ? '<div class="su-encours sg-in">' + rowsHTML(list) + '</div><button type="button" class="btn ghost danger full" id="sgAll">Tout remettre à zéro</button>' : '<div class="empty">Rien en attente : tout est terminé.</div>'), function (el, close) {
      /* Sur ordinateur, la fenêtre commence au bord gauche de la boîte des alertes (même alignement). */
      el.classList.add('sg-sheet');
      var w = document.querySelector('.db-alw'); if (w && window.innerWidth >= 900) { var L = w.getBoundingClientRect().left; if (L > 0) { el.style.setProperty('max-width', (document.documentElement.clientWidth - L) + 'px', 'important'); el.style.width = (document.documentElement.clientWidth - L) + 'px'; } }
      var refresh = function () { var c = document.getElementById('suTcB'); if (c) c.outerHTML = tcBtn(); };
      var box = el.querySelector('.sg-in'); if (!box) return;
      rowsClick(box, list, function (go) { if (go) { close(); return; } refresh(); if (!box.querySelector('.sg-r')) close(); });
      el.querySelector('#sgAll').onclick = function () {
        a.ask('Tout remettre à zéro ? Les pages gardées, les ventes en attente et la fiche commencée seront effacées.', 'Oui, tout effacer', true).then(function (ok) {
          if (!ok) return; rows().forEach(drop); data = {}; keep(); refresh(); close(); a.toast('Travail en cours remis à zéro');
        });
      };
    });
  });
  function home() {
    var m = main(), hm = m && m.querySelector('.home'); if (!hm || page() !== '#/accueil' || document.getElementById('suEnCours')) return;
    if (document.getElementById('suTcB') || document.getElementById('tbd')) return; /* gérant : c'est dans la boîte des alertes */
    var list = rows(); if (!list.length) return;
    var box = document.createElement('div'); box.id = 'suEnCours'; box.className = 'card su-encours';
    box.innerHTML = '<div class="sg-h"><b>Travail en cours</b><span class="pill">' + list.length + '</span></div>' + rowsHTML(list);
    hm.insertBefore(box, hm.firstChild);
    rowsClick(box, list, null);
  }
  window.addEventListener('pagehide', function () { savePage(); keep(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { savePage(); keep(); } });
  window.SU_GARDE = { leave: leave, arrive: arrive, opened: opened, closed: closed, tcBtn: tcBtn };
})();
