/* Gestion SU — les messages vocaux, comme dans WhatsApp (Cheikh, 31/12/2026, photo de « Messages des clients » : « ça doit marcher exactement comme celui de WhatsApp », v1050).
   Un seul module pour Messages (js/wamsg.js) et pour les messages de l'eau (js/eaumsg.js) : window.SU_VOX. Avant : le lecteur gris du navigateur, « Écouter le vocal » à toucher
   d'abord, et un enregistrement perdu si l'envoi ne passait pas.
   1) Écouter : la bulle montre tout de suite les ondes de la voix et la durée (le son se charge tout seul en arrivant à l'écran, une seule fois par appareil) ; on glisse le doigt sur les
      ondes pour avancer ; 1×, 1,5×, 2× à la place de la photo pendant l'écoute ; le vocal qui suit s'enchaîne ; le petit micro est vert (pas encore écouté) puis bleu ; on quitte la
      discussion, le son continue, avec une petite barre en haut (.wv-bar).
   2) Parler : une seule touche ronde, micro quand la case est vide, « Envoyer » quand on écrit. On la garde appuyée pour parler, on lâche pour envoyer ; le doigt vers la gauche annule ;
      vers le haut, elle se verrouille (mains libres : corbeille, pause, écouter avant d'envoyer, reprendre). À la souris, un clic commence en mains libres, comme WhatsApp Web.
   3) Envoyer : la bulle est là tout de suite, avec une petite horloge. Sans réseau, le vocal attend dans l'appareil (IndexedDB « su-vocaux », même logiciel fermé) et part tout seul ;
      jamais deux fois : le relais reconnaît son numéro (`cid`). Refusé par WhatsApp : « Réessayer » ou « Supprimer ».
   Une page donne : SU_VOX.app(nom, { get(id), send(client, son, cid), ok(x) }), .chg pendant qu'elle est ouverte ; elle dessine html(l, o), foot(l), list(l), puis paint(boîte) ;
   mix(nom, discussions) y met ce qui attend ; composer(boîte, o) branche la case d'écriture. Ce que l'appareil retient d'un vocal (durée, ondes, écouté) : localStorage « su_voc ». */
(function () {
  'use strict';
  var A = function () { return window.SU; }, NB = 46, MAX = 10 * 60e3, HEURE = 3600e3;
  var ico = function (d, w) { return '<svg viewBox="0 0 24 24" width="' + (w || 24) + '" height="' + (w || 24) + '" fill="currentColor" aria-hidden="true">' + d + '</svg>'; };
  var trait = function (d, w) { return '<svg viewBox="0 0 24 24" width="' + (w || 24) + '" height="' + (w || 24) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  var MICD = '<path d="M12 14.5a3.2 3.2 0 0 0 3.2-3.2V5.7a3.2 3.2 0 0 0-6.4 0v5.6a3.2 3.2 0 0 0 3.2 3.2z"/><path d="M18.2 11.3a.9.9 0 0 0-1.8 0 4.4 4.4 0 0 1-8.8 0 .9.9 0 0 0-1.8 0 6.2 6.2 0 0 0 5.3 6.1V20a.9.9 0 0 0 1.8 0v-2.6a6.2 6.2 0 0 0 5.3-6.1z"/>';
  var PLAY = ico('<path d="M7 4.2v15.6c0 .8.9 1.3 1.6.8l11.6-7.8a1 1 0 0 0 0-1.6L8.6 3.4C7.9 2.9 7 3.4 7 4.2z"/>', 28), PAUSE = ico('<rect x="6" y="4" width="4.2" height="16" rx="1.2"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.2"/>', 28);
  var SEND = ico('<path d="M3 20v-6l10-2-10-2V4l19 8z"/>', 22), POUB = trait('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'), HORL = trait('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 13);
  var REFUS = 'Le micro est refusé. Autorisez le micro pour ce site dans les réglages du téléphone, puis réessayez.', TENIR = 'Maintenez le micro appuyé pour parler, relâchez pour envoyer.';
  var mmss = function (s) { s = Math.max(0, Math.round(+s || 0)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); };

  /* ---------- Ce que l'appareil sait de chaque vocal ---------- */
  var ST = {}, LOC = {}, SON = {}, POS = {}, PERDU = {}, ERR = {}, PREP = {}, SRC = {}, svT = 0;
  try { ST = JSON.parse(localStorage.getItem('su_voc') || '{}') || {}; } catch (e) { ST = {}; }
  function info(id) { return LOC[id] || ST[id] || {}; }
  function note(id, o) {
    if (LOC[id]) { Object.assign(LOC[id], o); return; }
    ST[id] = Object.assign(ST[id] || {}, o, { t: Date.now() }); clearTimeout(svT);
    svT = setTimeout(function () { var k = Object.keys(ST); if (k.length > 500) k.sort(function (x, y) { return (ST[x].t || 0) - (ST[y].t || 0); }).slice(0, k.length - 400).forEach(function (x) { delete ST[x]; }); try { localStorage.setItem('su_voc', JSON.stringify(ST)); } catch (e) {} }, 300);
  }
  /* Les ondes : NB hauteurs, une lettre chacune (0 à z), d'après la force du son. */
  function ondes(x) {
    var n = x.length, v = [], m = 0, i, j; if (!n) return '';
    for (i = 0; i < NB; i++) { var a = Math.floor(i * n / NB), b = Math.max(a + 1, Math.floor((i + 1) * n / NB)), pas = Math.max(1, Math.floor((b - a) / 400)), s = 0, c = 0; for (j = a; j < b && j < n; j += pas) { s += x[j] * x[j]; c++; } s = Math.sqrt(s / (c || 1)); v.push(s); if (s > m) m = s; }
    return v.map(function (s) { return Math.min(35, Math.round(Math.pow(m ? s / m : 0, 0.7) * 35)).toString(36); }).join('');
  }
  function lire(blob) {
    return blob.arrayBuffer().then(function (buf) { return new Promise(function (ok, ko) { var C = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!C) return ko(); var p = new C(1, 1, 24000).decodeAudioData(buf, ok, ko); if (p && p.catch) p.catch(ko); }); })
      .then(function (b) { return { d: Math.round(b.duration * 10) / 10, p: ondes(b.getChannelData(0)) }; });
  }
  /* Le son d'un vocal, une seule demande à la fois pour le même. */
  function charge(id, app) {
    if (SON[id]) return Promise.resolve(SON[id]); if (PREP[id]) return PREP[id]; if (!SRC[app]) return Promise.reject({ status: 0 });
    var fin = function () { delete PREP[id]; paintId(id); };
    PREP[id] = SRC[app].get(id).then(function (r) { if (!r.ok) throw { status: r.status }; return r.blob(); }).then(function (b) {
      SON[id] = { url: URL.createObjectURL(b) }; return info(id).p ? SON[id] : lire(b).then(function (x) { note(id, x); return SON[id]; }, function () { return SON[id]; });
    }).then(function (s) { fin(); return s; }, function (e) { if (e && e.status === 404) PERDU[id] = 1; else ERR[id] = Date.now(); fin(); throw e; });
    return PREP[id];
  }
  /* Les vocaux arrivés à l'écran se préparent tout seuls, deux à la fois. */
  var FILE = [], run = 0, IO = null;
  function suite() { while (run < 2 && FILE.length) { run++; var x = FILE.shift(), f = function () { run--; suite(); }; charge(x[0], x[1]).then(f, f); } }
  function voirBientot(el) {
    var id = el.dataset.v, go = function () { if (info(id).p || PERDU[id] || PREP[id] || Date.now() - (ERR[id] || 0) < 30e3 || FILE.some(function (f) { return f[0] === id; })) return; FILE.unshift([id, el.dataset.app]); suite(); };
    if (!window.IntersectionObserver) return go();
    if (!IO) IO = new IntersectionObserver(function (l) { l.forEach(function (e) { if (e.isIntersecting) { IO.unobserve(e.target); if (e.target._go) e.target._go(); } }); }, { rootMargin: '200px' });
    el._go = go; IO.observe(el);
  }

  /* ---------- La bulle ---------- */
  function wave(p) {
    var s = '', i, h; for (i = 0; i < NB; i++) { h = p ? 0.4 + parseInt(p.charAt(i) || '0', 36) / 35 * 11.6 : 0.4; s += 'M' + (i * 4 + 2) + ' ' + (14 - h).toFixed(1) + 'V' + (14 + h).toFixed(1); }
    s = '<svg viewBox="0 0 ' + NB * 4 + ' 28" preserveAspectRatio="none" aria-hidden="true"><path d="' + s + '"/></svg>'; return s + s;
  }
  function corps(id, app, o) {
    return '<div class="wv ' + (o.me ? 'out' : 'in') + (o.lu ? ' lu' : '') + (o.nu ? ' nu' : '') + '" data-v="' + A().esc(id) + '" data-app="' + app + '" data-n="' + A().esc(o.name || '') + '"' + (o.me ? ' data-me="1"' : '') + '>' +
      (o.nu ? '' : '<span class="wv-a">' + (o.me ? '<img src="img/wa-profil-96.png" alt="">' : o.av || '') + '<i>' + ico(MICD, 20) + '</i><b class="wv-sp" role="button" tabindex="0" aria-label="Vitesse de lecture">1×</b></span>') +
      '<span class="wv-b" role="button" tabindex="0" aria-label="Écouter le message vocal">' + PLAY + PAUSE + '<i></i></span><span class="wv-w" role="slider" tabindex="0" aria-label="Avancer ou reculer dans le vocal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span>' + wave('') + '</span><i></i></span><span class="wv-d"></span></div>';
  }
  function html(l, o) { return corps(l.media || l.loc, o.app, { me: l.me, lu: l.lu, name: o.name, av: o.av }); }
  function foot(l) { return l.loc && l.fail ? '<div class="wa-e">Non parti : ' + A().esc(l.fail) + '</div><div class="wv-f"><span role="button" tabindex="0" data-vre="' + l.loc + '">Réessayer</span><span role="button" tabindex="0" data-vno="' + l.loc + '">Supprimer</span></div>' : ''; }
  function tick() { return '<span class="wa-tk wt" title="En attente d\'envoi">' + HORL + '</span>'; }
  function list(l) { var id = l.media || l.loc, x = info(id); return '<span class="wv-li' + (l.me ? (l.lu ? ' lu' : '') : x.l ? ' lu' : ' nv') + '">' + ico(MICD, 17) + '</span>' + (x.d ? mmss(x.d) : 'Message vocal'); }
  function chaque(id, f) { [].forEach.call(document.querySelectorAll('.wv[data-v="' + String(id).replace(/[^\w-]/g, '') + '"]'), f); }
  function peint(el) {
    var id = el.dataset.v, x = info(id), me = !!el.dataset.me, on = CUR.id === id && !AU.paused, pos = CUR.id === id || POS[id] ? POS[id] || 0 : 0, pc = x.d ? Math.min(100, pos / x.d * 100) : 0, w = el.querySelector('.wv-w'), b = el.querySelector('.wv-b');
    if (x.p && el._p !== x.p) { el._p = x.p; w.firstChild.innerHTML = wave(x.p); }
    w.style.setProperty('--p', pc.toFixed(2)); w.setAttribute('aria-valuenow', Math.round(pc));
    el.classList.toggle('on', on); el.classList.toggle('mid', CUR.id === id && (on || pos > 0)); el.classList.toggle('ld', !!(CUR.id === id && CUR.wait)); el.classList.toggle('no', !!PERDU[id]); if (!me) el.classList.toggle('lu', !!x.l);
    b.setAttribute('aria-label', on ? 'Mettre en pause' : 'Écouter le message vocal');
    var d = PERDU[id] ? 'Plus disponible' : on || pos > 0 ? mmss(Math.floor(pos)) : x.d ? mmss(x.d) : '', n = el.querySelector('.wv-d'); if (n.textContent !== d) n.textContent = d;
    var s = el.querySelector('.wv-sp'); if (s) { var v = String(RATE).replace('.', ',') + '×'; if (s.textContent !== v) s.textContent = v; }
  }
  function paintId(id) { chaque(id, peint); }
  function paint(box) { [].forEach.call((box || document).querySelectorAll('.wv'), function (el) { peint(el); if (!info(el.dataset.v).p && !PERDU[el.dataset.v]) voirBientot(el); }); bar(); }

  /* ---------- Écouter ---------- */
  var AU = new Audio(), CUR = {}, RATE = 1, DRAG = null; AU.preload = 'auto';
  function stop() { if (!CUR.id) return; var id = CUR.id; if (!AU.paused) AU.pause(); CUR = {}; paintId(id); bar(); }
  function lance(id, app, me, name) {
    if (R && id !== R.id) return; if (CUR.id === id && !AU.paused) { AU.pause(); return; } if (PERDU[id]) return A().toast('Ce vocal n\'est plus disponible.');
    var av = CUR.id; if (!AU.paused) AU.pause(); if (av !== id || !CUR.app) { CUR = { id: id, app: app, me: me, n: name }; if (av && av !== id) paintId(av); }
    var go = function () {
      if (CUR.id !== id) return; CUR.wait = false; if (AU._id !== id) { AU._id = id; AU.src = SON[id].url; }
      if (Math.abs(AU.currentTime - (POS[id] || 0)) > 0.05) try { AU.currentTime = POS[id] || 0; } catch (e) {}
      AU.playbackRate = RATE; var p = AU.play(); if (p && p.catch) p.catch(function (e) { if (e && e.name === 'AbortError') return; stop(); A().toast(e && e.name === 'NotAllowedError' ? 'Touchez encore pour écouter.' : 'Ce vocal ne peut pas être lu sur cet appareil.'); });
      if (!me && !info(id).l && !LOC[id]) note(id, { l: 1 });
    };
    if (SON[id]) return go(); CUR.wait = true; paintId(id);
    charge(id, app).then(go, function () { if (CUR.id === id) { CUR.wait = false; stop(); } A().toast(PERDU[id] ? 'Ce vocal n\'est plus disponible.' : 'Impossible de charger ce vocal. Vérifiez la connexion.'); });
  }
  function vitesse() { RATE = RATE === 1 ? 1.5 : RATE === 1.5 ? 2 : 1; AU.playbackRate = RATE; if (CUR.id) paintId(CUR.id); bar(); }
  function va(id, pc) { var d = info(id).d || AU.duration || 0; if (!d || !isFinite(d)) return; POS[id] = Math.max(0, Math.min(d - 0.05, d * pc)); if (CUR.id === id && AU._id === id) try { AU.currentTime = POS[id]; } catch (e) {} if (CUR.id !== id && AU.paused) { var av = CUR.id; CUR = { id: id }; if (av) paintId(av); } paintId(id); }
  function boucle() {
    if (!CUR.id || AU.paused) return; if (!DRAG) POS[CUR.id] = AU.currentTime; paintId(CUR.id); bar();
    if (!document.querySelector('.wv[data-v="' + CUR.id + '"],.wv-bar')) return stop(); /* la messagerie est fermée : le son aussi */
    requestAnimationFrame(boucle);
  }
  AU.addEventListener('play', boucle); AU.addEventListener('pause', function () { if (CUR.id) paintId(CUR.id); bar(); });
  AU.addEventListener('loadedmetadata', function () { var id = AU._id; if (id && !info(id).d && isFinite(AU.duration)) { note(id, { d: Math.round(AU.duration * 10) / 10 }); paintId(id); } });
  AU.addEventListener('ended', function () {
    var id = CUR.id, el = id && document.querySelector('.wa-b .wv[data-v="' + id + '"]'), b = el && el.closest('.wa-b').nextElementSibling, n = b && b.classList.contains('wa-b') ? b.querySelector('.wv') : null; if (!id) return; POS[id] = 0; stop();
    if (n && !!n.dataset.me === !!el.dataset.me && !PERDU[n.dataset.v]) { POS[n.dataset.v] = 0; lance(n.dataset.v, n.dataset.app, !!n.dataset.me, n.dataset.n); } /* le vocal qui suit s'enchaîne */
  });
  /* La petite barre, quand on a quitté la discussion pendant l'écoute. */
  function bar() {
    [].forEach.call(document.querySelectorAll('.wv-bar'), function (h) {
      var ok = CUR.id && CUR.app && CUR.app === h.dataset.app && (!AU.paused || POS[CUR.id] > 0) && !document.querySelector('.wv[data-v="' + CUR.id + '"]'); if (h.hidden !== !ok) h.hidden = !ok; if (!ok) return;
      if (h._id !== CUR.id) { h._id = CUR.id; h.innerHTML = '<span class="wv-b" data-vb="1" role="button" tabindex="0" aria-label="Écouter ou mettre en pause">' + PLAY + PAUSE + '</span><b class="grow ellipsis">' + A().esc(CUR.me ? 'Votre vocal' : CUR.n || 'Message vocal') + '</b><span class="wv-bt"></span><span class="wv-sp" role="button" tabindex="0" aria-label="Vitesse de lecture"></span><span class="wv-x" role="button" tabindex="0" aria-label="Arrêter">' + trait('<path d="M6 6l12 12M18 6L6 18"/>', 18) + '</span><i></i>'; }
      h.classList.toggle('on', !AU.paused); h.querySelector('.wv-bt').textContent = mmss(Math.floor(POS[CUR.id] || 0)); h.querySelector('.wv-sp').textContent = String(RATE).replace('.', ',') + '×'; h.querySelector('i').style.width = Math.min(100, (POS[CUR.id] || 0) / (info(CUR.id).d || 1) * 100) + '%';
    });
  }
  function touche(t) {
    var el = t.closest('.wv'), re = t.closest('[data-vre]'), no = t.closest('[data-vno]'); if (re) return encore(re.dataset.vre), true; if (no) return retire(no.dataset.vno), true;
    if (t.closest('.wv-sp')) return vitesse(), true; if (t.closest('.wv-x')) { POS[CUR.id] = 0; stop(); return true; }
    if (t.closest('[data-vb]')) return lance(CUR.id, CUR.app, CUR.me, CUR.n), true; if (el && t.closest('.wv-b')) return lance(el.dataset.v, el.dataset.app, !!el.dataset.me, el.dataset.n), true;
  }
  document.addEventListener('click', function (e) { if (e.target.closest) touche(e.target); });
  window.addEventListener('keydown', function (e) {
    var t = e.target; if (R && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); return annule(); } if (!t.closest) return; var w = t.closest('.wv-w');
    if (w && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); var id = w.parentNode.dataset.v, d = info(id).d || 1; va(id, ((POS[id] || 0) + (e.key === 'ArrowLeft' ? -2 : 2)) / d); } else if ((e.key === 'Enter' || e.key === ' ') && t.getAttribute('role') === 'button' && touche(t)) e.preventDefault();
  }, true);
  document.addEventListener('pointerdown', function (e) {
    var w = e.target.closest && e.target.closest('.wv-w'); if (!w || e.button) return; var r = w.getBoundingClientRect(), id = w.parentNode.dataset.v, f = function (ev) { va(id, (ev.clientX - r.left) / r.width); };
    var fin = function () { DRAG = null; document.removeEventListener('pointermove', f); document.removeEventListener('pointerup', fin); document.removeEventListener('pointercancel', fin); }; DRAG = id; f(e); document.addEventListener('pointermove', f); document.addEventListener('pointerup', fin); document.addEventListener('pointercancel', fin);
  });

  /* ---------- Ce qui part : tout de suite dans la discussion, gardé dans l'appareil jusqu'à l'envoi ---------- */
  var ENV = [], DBP = null, bootT = 0;
  function base() { if (!DBP) DBP = new Promise(function (ok, ko) { var r = indexedDB.open('su-vocaux', 1); r.onupgradeneeded = function () { r.result.createObjectStore('v', { keyPath: 'id' }); }; r.onsuccess = function () { ok(r.result); }; r.onerror = ko; }); return DBP; }
  function garde(x) { base().then(function (d) { d.transaction('v', 'readwrite').objectStore('v').put({ id: x.id, app: x.app, k: x.k, n: x.n, blob: x.blob, d: x.d, p: x.p, t: x.t, st: x.st, why: x.why || '', by: x.by }); }).catch(function () {}); }
  function oublie(id) { base().then(function (d) { d.transaction('v', 'readwrite').objectStore('v').delete(id); }).catch(function () {}); }
  function dit(x) { var s = SRC[x.app]; if (s && s.chg) s.chg(x); }
  function ajoute(o, blob, d, p) {
    var x = { id: 'loc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10), app: o.app, k: o.k, n: o.name || '', blob: blob, d: d, p: p, t: Date.now(), st: 'wait', by: A().S.email, tour: 0 };
    LOC[x.id] = { d: d, p: p, l: 1 }; SON[x.id] = { url: URL.createObjectURL(blob) }; ENV.push(x); garde(x); dit(x); part(x);
  }
  function part(x) {
    if (x.run || x.st !== 'wait' || ENV.indexOf(x) < 0) return; clearTimeout(x.h); x.run = true; x.tour++; var fini = false, trop = new Promise(function (ok, ko) { setTimeout(function () { ko({ status: 0 }); }, 90e3); });
    var fin = function (f) { if (fini) return; fini = true; x.run = false; if (ENV.indexOf(x) < 0) return; f(); dit(x); };
    Promise.race([SRC[x.app].send(x.k, x.blob, x.id).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (r.ok && j.media) return j; j.status = r.status; throw j; }); }), trop]).then(function (j) {
      fin(function () { x.st = 'sent'; x.media = j.media; ST[j.media] = { d: x.d, p: x.p, t: Date.now() }; note(j.media, {}); SON[j.media] = SON[x.id]; POS[j.media] = POS[x.id] || 0; if (CUR.id === x.id) { CUR.id = j.media; if (AU._id === x.id) AU._id = j.media; } oublie(x.id); if (SRC[x.app].ok) SRC[x.app].ok(x); });
    }, function (e) {
      e = e || {}; fin(function () {
        var reseau = !e.status || e.status === 401 || e.status === 409 || (e.status >= 500 && !e.error); /* pas de réseau, ou le relais n'a pas fini : on attend ; un vrai refus : on le dit */
        if (reseau && Date.now() - x.t < 23 * HEURE) { x.h = setTimeout(function () { part(x); }, [3, 8, 20, 45][x.tour - 1] * 1000 || 60e3); return; }
        x.st = 'fail'; x.why = e.status === 403 ? 'vous n\'avez pas le droit de lui répondre' : +e.code === 131047 || reseau ? 'plus de 24 heures, WhatsApp refuse ce message' : e.error || 'refusé'; garde(x); A().toast('Vocal non envoyé : ' + x.why);
      });
    });
  }
  function encore(id) { var x = ENV.filter(function (y) { return y.id === id; })[0]; if (!x || x.run) return; x.st = 'wait'; x.why = ''; x.tour = 0; garde(x); dit(x); part(x); }
  function retire(id) { var x = ENV.filter(function (y) { return y.id === id; })[0]; if (!x) return; clearTimeout(x.h); ENV.splice(ENV.indexOf(x), 1); oublie(id); if (CUR.id === id) stop(); dit(x); }
  /* Les vocaux qui attendaient, même logiciel fermé : repris après la connexion, au retour du réseau et du logiciel à l'écran. */
  function reprend() {
    var a = A(); if (!a || !a.S || !a.S.email || !window.indexedDB) { if (bootT++ < 60) setTimeout(reprend, 5000); return; }
    base().then(function (d) { var q = d.transaction('v').objectStore('v').getAll(); q.onsuccess = function () { (q.result || []).forEach(function (x) { if (x.by !== a.S.email || !SRC[x.app] || ENV.some(function (y) { return y.id === x.id; })) return; x.tour = 0; LOC[x.id] = { d: x.d, p: x.p, l: 1 }; SON[x.id] = { url: URL.createObjectURL(x.blob) }; ENV.push(x); dit(x); part(x); }); }; }).catch(function () {});
  }
  var relance = function () { ENV.forEach(function (x) { if (x.st === 'wait' && !x.run) part(x); }); };
  window.addEventListener('online', function () { ERR = {}; relance(); paint(); }); setTimeout(reprend, 4000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) relance(); else if (R && R.st === 'on') { if (!R.lock) verrou(); pause(); } }); /* un appel arrive, l'écran s'éteint : ce qui est dit reste, en pause */
  /* Met dans les discussions les vocaux qui partent (et les enlève dès que le relais les rend). */
  function mix(app, chats) {
    chats = (chats || []).filter(function (t) { t.lines = t.lines.filter(function (l) { return !l.loc; }); return t.lines.length; });
    ENV = ENV.filter(function (x) { return !(x.app === app && x.st === 'sent' && (Date.now() - x.t > HEURE || chats.some(function (t) { return t.key === x.k && t.lines.some(function (l) { return l.media === x.media; }); }))); });
    ENV.forEach(function (x) {
      if (x.app !== app || x.by !== A().S.email) return; var t = chats.filter(function (c) { return c.key === x.k; })[0]; if (!t) { t = { key: x.k, name: '', lines: [], lastIn: 0, last: 0, fail: false }; chats.push(t); }
      t.lines.push({ me: true, text: '', type: 'audio', loc: x.id, media: x.media || '', by: x.by, t: x.t, wait: x.st === 'wait', status: x.st === 'fail' ? 'failed' : x.st, fail: x.st === 'fail' ? x.why : '', err: x.st === 'fail' ? [{ code: 0, title: x.why }] : null });
      t.lines.sort(function (a, b) { return a.t - b.t; });
    });
    chats.forEach(function (t) { var l = t.lines[t.lines.length - 1]; t.last = l.t; t.fail = !!(l.me && (l.fail || l.status === 'failed')); });
    return chats.sort(function (a, b) { return b.last - a.last; });
  }

  /* ---------- Parler ---------- */
  var R = null, PERM = '', PT = '', LIB = null;
  function lib() { if (window.Recorder) return Promise.resolve(); if (!LIB) LIB = new Promise(function (ok, ko) { var s = document.createElement('script'); s.src = 'js/vendor/opus-recorder.min.js'; s.onload = ok; s.onerror = function () { LIB = null; ko(); }; document.head.appendChild(s); }); return LIB; }
  function droit() { try { navigator.permissions.query({ name: 'microphone' }).then(function (s) { PERM = s.state; s.onchange = function () { PERM = s.state; }; }, function () {}); } catch (e) {} }
  function dure() { return R ? R.ms + (R.st === 'on' ? Date.now() - R.t0 : 0) : 0; }
  function ferme(me, ok) { if (R !== me) return; clearInterval(me.iv); R = null; if (me.bar) me.bar.remove(); me.box.classList.remove('rec', 'lock', 'cl'); ['--dx', '--dy'].forEach(function (k) { me.box.style.removeProperty(k); }); if (CUR.id === me.id) stop(); delete LOC[me.id]; if (SON[me.id]) { URL.revokeObjectURL(SON[me.id].url); delete SON[me.id]; } if (me.sync) me.sync(); me.o.end(!!ok); }
  function coupe(me) { try { if (me.tap) { me.tap.onaudioprocess = null; me.tap.disconnect(); } } catch (e) {} try { me.rec.ondataavailable = function () {}; me.rec.close(); } catch (e) {} }
  function annule() { var me = R; if (!me || me.fin) return; me.fin = 2; if (me.st !== 'init') coupe(me); ferme(me, false); }
  function envoie() {
    var me = R, d = dure(); if (!me || me.fin) return; if (me.st === 'init' || d < 900) { annule(); return A().toast('Message trop court. ' + TENIR); }
    me.fin = 1; me.ms = d; me.st = 'fin'; if (CUR.id === me.id) stop(); me.rec.ondataavailable = function (buf) { var p = ondes(me.un()); coupe(me); ferme(me, true); ajoute(me.o, new Blob([buf], { type: 'audio/ogg' }), Math.round(d / 100) / 10, p); };
    try { me.rec.stop(); } catch (e) { coupe(me); ferme(me, false); A().toast('Le vocal n\'a pas pu être préparé, réessayez.'); }
  }
  /* Le même son, gardé à côté en petit (16 000 points par seconde) : les ondes en direct, et l'écoute avant d'envoyer. */
  function prise(me) {
    var c = me.rec.audioContext, s = c.createScriptProcessor(4096, 1, 1), q = Math.max(1, Math.round(c.sampleRate / 16000)), pcm = [], n = 0; me.hz = c.sampleRate / q; me.lev = [];
    s.onaudioprocess = function (e) { if (me.st !== 'on') return; var x = e.inputBuffer.getChannelData(0), o = new Int16Array(Math.floor(x.length / q)), i, j, v, f = 0; for (i = 0; i < o.length; i++) { v = 0; for (j = 0; j < q; j++) v += x[i * q + j]; v /= q; f += v * v; o[i] = Math.max(-1, Math.min(1, v)) * 32767; } pcm.push(o); n += o.length; me.lev.push(Math.min(1, Math.sqrt(f / o.length) * 5)); onde(me); };
    me.un = function () { var t = new Int16Array(n), p = 0; pcm.forEach(function (o) { t.set(o, p); p += o.length; }); return t; }; me.rec.sourceNode.connect(s); s.connect(c.destination); me.tap = s;
  }
  function wav(x, hz) { var b = new ArrayBuffer(44), d = new DataView(b), w = function (o, s) { for (var i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); }, n = x.length * 2; w(0, 'RIFF'); d.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, Math.round(hz), true); d.setUint32(28, Math.round(hz) * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); w(36, 'data'); d.setUint32(40, n, true); return new Blob([b, x], { type: 'audio/wav' }); }
  function onde(me) { var h = me.bar && me.bar.querySelector('.wv-live'); if (!h) return; var i = document.createElement('i'); i.style.height = Math.max(3, Math.round(Math.sqrt(me.lev[me.lev.length - 1]) * 26)) + 'px'; h.appendChild(i); while (h.childNodes.length > 90) h.removeChild(h.firstChild); }
  function barre(me) {
    var b = me.bar; if (!b) { b = me.bar = document.createElement('div'); me.box.insertBefore(b, me.go); } b.className = 'wv-r'; b._t = null;
    if (!me.lock) b.innerHTML = '<span class="wv-rm">' + ico(MICD, 24) + '</span><b class="wv-rt">0:00</b><span class="wv-rs"><span>‹</span> Glissez pour annuler</span><span class="wv-lk" aria-hidden="true">' + trait('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 20) + trait('<path d="M6 15l6-6 6 6"/>', 20) + '</span>';
    else {
      var p = me.st === 'pause'; b.innerHTML = '<div class="wv-r1">' + (p ? corps(me.id, '', { me: 1, nu: 1 }) : '<b class="wv-rt">0:00</b><span class="wv-live"></span>') + '</div><button type="button" class="wv-rb" data-noic aria-label="Supprimer le vocal" title="Supprimer">' + POUB + '</button><button type="button" class="wv-rb rg" data-noic aria-label="' + (p ? 'Continuer à parler' : 'Mettre en pause') + '" title="' + (p ? 'Continuer' : 'Pause') + '">' + (p ? ico(MICD, 28) : trait('<path d="M8.5 5v14M15.5 5v14"/>', 28)) + '</button>';
      var t = b.querySelectorAll('.wv-rb'); t[0].onclick = function () { annule(); }; t[1].onclick = function () { if (me.st === 'on') pause(); else if (me.st === 'pause') continuer(); }; if (p) paint(b); else (me.lev || []).slice(-90).forEach(function (v) { var i = document.createElement('i'); i.style.height = Math.max(3, Math.round(Math.sqrt(v) * 26)) + 'px'; b.querySelector('.wv-live').appendChild(i); });
    }
    horloge(me);
  }
  function horloge(me) { if (R !== me) return; if (!me.box.isConnected) { annule(); return A().toast('Vocal annulé.'); } var t = me.bar && me.bar.querySelector('.wv-rt'), d = dure(); if (t) t.textContent = mmss(Math.floor(d / 1000)); if (d >= MAX && me.st === 'on') { if (!me.lock) verrou(); pause(); A().toast('Vocal de 10 minutes : envoyez-le, puis faites-en un autre.'); } }
  function verrou() { var me = R; if (!me || me.lock) return; me.lock = true; me.lt = Date.now(); me.box.classList.add('lock'); me.box.classList.remove('cl'); ['--dx', '--dy'].forEach(function (k) { me.box.style.removeProperty(k); }); me.go.classList.remove('mic'); me.go.setAttribute('aria-label', 'Envoyer le message vocal'); barre(me); }
  function pause() { var me = R; if (!me || me.st !== 'on') return; me.ms = dure(); me.st = 'pause'; me.rec.pause(); var x = me.un(); LOC[me.id] = { d: Math.round(me.ms / 100) / 10, p: ondes(x), l: 1 }; if (SON[me.id]) URL.revokeObjectURL(SON[me.id].url); SON[me.id] = { url: URL.createObjectURL(wav(x, me.hz)) }; POS[me.id] = 0; AU._id = ''; barre(me); }
  function continuer() { var me = R; if (CUR.id === me.id) stop(); me.rec.resume(); me.st = 'on'; me.t0 = Date.now(); barre(me); }
  function debut(box, go, o, lock, sync) {
    var a = A(); if (R) return; if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) || !window.WebAssembly) return a.toast('Ce navigateur ne permet pas d\'enregistrer la voix');
    if (PERM === 'denied') return a.toast(REFUS);
    /* La toute première fois, le téléphone demande l'autorisation : le doigt doit quitter le micro pour y répondre. */
    if (PERM === 'prompt' && !lock) return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) { s.getTracks().forEach(function (t) { t.stop(); }); droit(); a.toast('Micro autorisé. ' + TENIR); }, function () { droit(); a.toast(REFUS); });
    if (CUR.id) stop(); var me = R = { id: 'rec-' + Date.now(), box: box, go: go, o: o, sync: sync, st: 'init', ms: 0, t0: 0, lev: [] }; box.classList.add('rec'); if (lock) verrou(); else barre(me); if (o.start) o.start(); me.iv = setInterval(function () { horloge(me); }, 200);
    lib().then(function () {
      if (R !== me) return; if (!window.Recorder.isRecordingSupported()) throw { name: 'non' };
      me.rec = new window.Recorder({ encoderPath: 'js/vendor/encoderWorker.min.js', numberOfChannels: 1, encoderSampleRate: 24000, encoderBitRate: 24000, encoderApplication: 2048, streamPages: false });
      return me.rec.start().then(function () { if (R !== me) return coupe(me); prise(me); me.st = 'on'; me.t0 = Date.now(); try { navigator.vibrate && navigator.vibrate(25); } catch (e) {} });
    }).catch(function (e) { if (R !== me) return; if (me.rec) coupe(me); me.fin = 2; ferme(me, false); droit(); a.toast(e && /NotAllowed|Security/.test(e.name || '') ? REFUS : e && e.name === 'NotFoundError' ? 'Aucun micro sur cet appareil.' : 'Impossible de préparer le micro. Vérifiez la connexion, puis réessayez.'); });
  }
  /* La case d'écriture : o = { app, k (client), name, text(touche) = envoyer ce qui est écrit, start(), end(parti) }. */
  function composer(box, o) {
    var tx = box.querySelector('textarea'), go = box.querySelector('.wa-send'); if (!tx || !go) return;
    var sync = function () { var m = !tx.value.trim(); go.classList.toggle('mic', m); go.setAttribute('aria-label', m ? 'Message vocal : gardez appuyé pour parler' : 'Envoyer'); go.title = m ? 'Message vocal' : 'Envoyer'; };
    go.innerHTML = ico(MICD, 26) + SEND; go.setAttribute('data-noic', ''); tx.addEventListener('input', sync); sync(); droit(); setTimeout(function () { if (box.isConnected) lib().catch(function () {}); }, 1500);
    go.oncontextmenu = function (e) { e.preventDefault(); };
    go.addEventListener('pointerdown', function (e) {
      PT = e.pointerType || ''; if (PT === 'mouse' || R || !go.classList.contains('mic') || e.isPrimary === false) return; e.preventDefault(); try { go.setPointerCapture(e.pointerId); } catch (x) {}
      debut(box, go, o, false, sync); if (R && R.go === go) { R.x = e.clientX; R.y = e.clientY; R.dn = Date.now(); }
    });
    go.addEventListener('pointermove', function (e) {
      if (!R || R.go !== go || R.lock || !R.dn) return; var dx = Math.min(0, e.clientX - R.x), dy = Math.min(0, e.clientY - R.y), cote = -dx > -dy;
      box.style.setProperty('--dx', (cote ? dx : 0) + 'px'); box.style.setProperty('--dy', (cote ? 0 : Math.max(-90, dy)) + 'px'); box.classList.toggle('cl', cote && dx < -24);
      if (cote && dx < -Math.min(150, box.clientWidth * 0.4)) { try { navigator.vibrate && navigator.vibrate(20); } catch (x) {} annule(); } else if (!cote && dy < -75) { try { navigator.vibrate && navigator.vibrate(20); } catch (x) {} verrou(); }
    });
    go.addEventListener('pointerup', function () { if (!R || R.go !== go || R.lock || !R.dn) return; if (Date.now() - R.dn < 450) { annule(); return A().toast(TENIR); } envoie(); });
    go.addEventListener('pointercancel', function () { if (!R || R.go !== go || R.lock) return; if (R.st === 'on') verrou(); else annule(); });
    go.addEventListener('click', function (e) {
      if (R) { if (R.go === go && R.lock && Date.now() - R.lt > 400) envoie(); return; }
      if (!go.classList.contains('mic')) return o.text(go); if (PT === 'mouse' || !e.detail || !PT) debut(box, go, o, true, sync);
    });
  }
  window.SU_VOX = { app: function (n, o) { SRC[n] = o; }, src: SRC, html: html, foot: foot, list: list, tick: tick, paint: paint, mix: mix, composer: composer, rec: function (app, k) { return !!(R && R.o.app === app && R.o.k === k); }, busy: function () { return !!R || ENV.some(function (x) { return x.run; }); }, bar: function (app) { return '<div class="wv-bar" data-app="' + app + '" hidden></div>'; } };
})();
