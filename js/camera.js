/* Gestion SU — module Appareil photo : la galerie est dans l'appareil photo (le propriétaire, 29/12/2026 : « toutes les places où prendre une photo, une fois la caméra ouverte, on doit pouvoir aller à la galerie
   sans retourner », v1029). Avant, une touche photo ouvrait l'appareil du téléphone : pour une photo déjà prise, il fallait revenir en arrière et chercher une autre touche.
   Les pages n'ont rien à faire : le module attrape tout seul chaque case de photo touchée sur un téléphone ou une tablette et ouvre l'appareil photo du logiciel, avec « Galerie » à côté de la touche ronde :
     <input type="file" accept="image/*" capture>  (dans la page ou créée par le code, inp.click()) ;
     une case sans « capture » qui a sa touche écrite (« Lire un reçu », « Ajouter des photos »…), sauf si la touche dit « Choisir… » : celle-là va droit à la galerie, comme avant.
   accept avec application/pdf : une touche « PDF » en plus. multiple : plusieurs photos à la suite, ou plusieurs choisies dans la galerie. data-cam="…" : le titre écrit en haut. data-nocam : garder l'appareil du téléphone.
   Les photos sont rendues à la case comme si la personne les avait choisies (files, puis « input » et « change ») : aucun envoi, aucun calcul ne change.
   Appareil photo refusé, pris par une autre application ou absent : on le dit, et on propose l'appareil du téléphone ou la galerie. Sur ordinateur, rien ne change. */
(function () {
  'use strict';
  var NAT = HTMLInputElement.prototype.click, ON = null;
  var G = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.7"/><path d="M4 18l5.5-5.5 3.5 3.5 3-3 4.5 4.5"/></svg>',
    D = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/></svg>',
    R = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 0 1 14-4l2 2M20 4v5h-5M20 13a8 8 0 0 1-14 4l-2-2M4 20v-5h5"/></svg>',
    F = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L5 14h6l-1 8 9-13h-6z"/></svg>';
  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function able() { try { return matchMedia('(pointer:coarse)').matches && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && !!new DataTransfer().items; } catch (e) { return false; } }
  function word(i) { var l = i.closest && i.closest('label'); return l ? l.textContent.replace(/\s+/g, ' ').trim() : ''; }
  /* Cette case doit-elle ouvrir l'appareil photo du logiciel ? */
  function want(i) {
    if (!i || i.type !== 'file' || i._nat || i.disabled || !/image\//.test(i.accept || '') || i.hasAttribute('data-nocam') || !able()) return false;
    if (i.hasAttribute('capture')) return true;
    var w = word(i); return !!w && !/^(choisir|importer|galerie)/i.test(w);
  }
  HTMLInputElement.prototype.click = function () { if (!this.isConnected && want(this)) return open(this); return NAT.call(this); };
  /* Case dans la page : on passe après ses propres contrôles (compte en lecture, par exemple) ; s'ils ont arrêté le geste, on n'ouvre rien. */
  window.addEventListener('click', function (e) {
    var i = e.target; if (!i || i.tagName !== 'INPUT' || !want(i)) return;
    i.addEventListener('click', function (x) { if (x.defaultPrevented) return; x.preventDefault(); open(i); }, { once: true });
  }, true);

  function open(inp) {
    if (ON) return;
    var multi = inp.multiple, pdf = /pdf/.test(inp.accept || ''), L = [], cur = null, url = '', st = null, tr = null, face = 'environment', n = 0, busy = false, closed = false, ov = null, torch = false, zoom = null, wait = 0;
    var bg = document.createElement('div'); bg.className = 'sheet-bg su-cam';
    bg.innerHTML = '<div class="su-cam-w" role="dialog" aria-modal="true" aria-label="Appareil photo">' +
      '<div class="su-cam-h"><button type="button" data-noic class="su-cam-t" data-c="x" aria-label="Retour">‹ Retour</button><b class="su-cam-n">' + esc(inp.getAttribute('data-cam') || 'Photo') + '</b><button type="button" data-noic class="su-cam-t" data-c="f" style="visibility:hidden" aria-pressed="false">' + F + 'Flash</button></div>' +
      '<div class="su-cam-v"><video playsinline muted autoplay></video><img alt="La photo prise" hidden><div class="su-cam-m" role="status"></div></div>' +
      '<div class="su-cam-b" data-b="1"><div class="su-cam-l"><button type="button" data-noic class="su-cam-g" data-c="g">' + G + '<span>Galerie</span></button>' + (pdf ? '<button type="button" data-noic class="su-cam-g" data-c="p">' + D + '<span>PDF</span></button>' : '') + '</div>' +
        '<button type="button" data-noic class="su-cam-o" data-c="o" aria-label="Prendre la photo" disabled></button>' +
        '<div class="su-cam-l su-cam-r"><button type="button" data-noic class="su-cam-g" data-c="r">' + R + '<span>Tourner</span></button></div></div>' +
      '<div class="su-cam-b su-cam-k" data-b="2" hidden><button type="button" data-noic data-c="a">Reprendre</button>' + (multi ? '<button type="button" data-noic data-c="e">Encore une</button>' : '') + '<button type="button" data-noic class="on" data-c="k">Garder</button></div></div>';
    var q = function (s) { return bg.querySelector(s); }, b = function (k) { return q('[data-c="' + k + '"]'); }, vid = q('video'), img = q('img'), msg = q('.su-cam-m');
    var say = function (h) { msg.innerHTML = h || ''; msg.hidden = !h; };
    var stop = function () { n++; clearTimeout(wait); if (st) st.getTracks().forEach(function (t) { t.stop(); }); st = tr = null; torch = false; vid.srcObject = null; b('o').disabled = true; b('f').style.visibility = 'hidden'; b('f').classList.remove('on'); };
    var bar = function (k) { [].forEach.call(bg.querySelectorAll('[data-b]'), function (x) { x.hidden = x.dataset.b !== k; }); vid.style.visibility = k === '2' ? 'hidden' : ''; img.hidden = k !== '2'; };
    var fail = function (e) {
      var x = e && e.name; if (closed) return; clearTimeout(wait); b('o').disabled = true;
      say('<p>' + (x === 'NotAllowedError' || x === 'SecurityError' ? 'L\'appareil photo n\'est pas autorisé pour le logiciel. Vous pouvez l\'autoriser dans les réglages du site, sur ce téléphone.' : x === 'NotReadableError' || x === 'AbortError' ? 'L\'appareil photo est déjà utilisé par une autre application.' : 'L\'appareil photo ne s\'ouvre pas ici.') + '</p><button type="button" data-noic data-c="n">Ouvrir l\'appareil du téléphone</button>');
    };
    var start = function () {
      stop(); var me = n; bar('1'); say('<p>L\'appareil photo s\'ouvre…</p>');
      wait = setTimeout(function () { if (me === n) say('<p>Si le téléphone pose la question, touchez « Autoriser ».</p><button type="button" data-noic data-c="n">Ouvrir l\'appareil du téléphone</button>'); }, 3500);
      var full = !window.ImageCapture; /* sans ImageCapture (iPhone), la photo est l'image de la vidéo : on la demande la plus grande possible */
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: face }, width: { ideal: full ? 4032 : 1920 }, height: { ideal: full ? 3024 : 1440 } } }).then(function (s) {
        if (closed || me !== n) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        st = s; tr = s.getVideoTracks()[0]; vid.classList.toggle('su-cam-mir', face === 'user'); vid.srcObject = s;
        vid.onloadeddata = function () { if (me !== n) return; clearTimeout(wait); say(''); b('o').disabled = false; }; var p = vid.play(); if (p && p.catch) p.catch(function () {});
        var c = {}; try { c = tr.getCapabilities ? tr.getCapabilities() : {}; } catch (e) {} b('f').style.visibility = c.torch ? '' : 'hidden'; zoom = c.zoom && c.zoom.max > c.zoom.min ? { a: c.zoom.min, z: c.zoom.max, v: Math.max(1, c.zoom.min) } : null;
      }).catch(function (e) { if (me === n) fail(e); });
    };
    var close = function () {
      if (closed) return; closed = true; stop(); if (url) URL.revokeObjectURL(url); bg.remove(); ON = null;
      window.removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', vis); if (window.SU_OVER) window.SU_OVER.done(ov);
    };
    var key = function (e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
    /* Le téléphone passe à autre chose (galerie, appel) : l'appareil s'éteint, et se rallume au retour. */
    var vis = function () { if (document.hidden) stop(); else if (!closed && !cur) start(); };
    var give = function (A) {
      if (closed || !A.length) return; var dt = new DataTransfer(); A.forEach(function (f) { dt.items.add(f); }); close();
      setTimeout(function () { inp.files = dt.files; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }, 120);
    };
    var pick = function (acc, cam) {
      var i = document.createElement('input'); i.type = 'file'; i._nat = 1; i.accept = acc; i.hidden = true; i.multiple = multi && !cam; if (cam) i.setAttribute('capture', 'environment');
      i.onchange = function () { give(L.concat([].slice.call(i.files || []))); }; bg.appendChild(i); NAT.call(i);
    };
    /* La vraie photo de l'appareil quand il sait la donner (la plus grande, 4 096 au plus), sinon l'image de la vidéo. */
    var frame = function () { return new Promise(function (ok, ko) { var c = document.createElement('canvas'); c.width = vid.videoWidth; c.height = vid.videoHeight; if (!c.width) return ko(new Error('image')); c.getContext('2d').drawImage(vid, 0, 0); c.toBlob(function (x) { if (x) ok(x); else ko(new Error('image')); }, 'image/jpeg', 0.92); }); };
    var take = function () {
      if (!window.ImageCapture || !tr || tr.readyState !== 'live') return frame();
      return new Promise(function (ok, ko) {
        var t = setTimeout(function () { ko(new Error('lent')); }, 5000), ic = new window.ImageCapture(tr);
        ic.getPhotoCapabilities().then(function (c) { var w = c.imageWidth && c.imageWidth.max, h = c.imageHeight && c.imageHeight.max, k = Math.min(1, 4096 / Math.max(w || 1, h || 1)); return w && h ? { imageWidth: Math.round(w * k), imageHeight: Math.round(h * k) } : {}; }).catch(function () { return {}; })
          .then(function (o) { return ic.takePhoto(o).catch(function () { return ic.takePhoto(); }); }).then(function (x) { clearTimeout(t); if (x && x.size > 2000) ok(x); else ko(new Error('vide')); }).catch(function (e) { clearTimeout(t); ko(e); });
      }).catch(frame);
    };
    var act = {
      x: close, g: function () { pick('image/*'); }, p: function () { pick('application/pdf'); }, n: function () { stop(); pick('image/*', 1); }, r: function () { face = face === 'user' ? 'environment' : 'user'; start(); },
      f: function () { if (!tr) return; torch = !torch; b('f').classList.toggle('on', torch); b('f').setAttribute('aria-pressed', torch); tr.applyConstraints({ advanced: [{ torch: torch }] }).catch(function () { torch = false; b('f').classList.remove('on'); }); },
      o: function () {
        if (busy || !tr) return; busy = true; b('o').disabled = true; vid.pause(); say('<p>Un instant…</p>');
        take().then(function (x) { busy = false; if (closed) return; cur = new File([x], 'photo-' + Date.now() + '.jpg', { type: x.type || 'image/jpeg' }); if (url) URL.revokeObjectURL(url); img.src = url = URL.createObjectURL(cur); say(''); stop(); bar('2'); count(); },
          function () { busy = false; if (closed) return; say('<p>La photo n\'a pas été prise. Réessayez.</p>'); setTimeout(function () { if (!closed && !cur) start(); }, 900); });
      },
      a: function () { cur = null; start(); }, e: function () { L.push(cur); cur = null; count(); start(); }, k: function () { give(L.concat(cur || [])); }
    };
    var count = function () { var t = L.length + (cur ? 1 : 0); b('k').textContent = t > 1 ? 'Garder (' + t + ')' : 'Garder'; };
    bg.addEventListener('click', function (e) { var x = e.target.closest('[data-c]'); if (x && !x.disabled) act[x.dataset.c](); });
    /* Deux doigts : agrandir. Les gestes ne traversent pas vers la page du dessous. */
    var d0 = 0, z0 = 0, dist = function (e) { return Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); };
    bg.addEventListener('touchstart', function (e) { e.stopPropagation(); if (e.touches.length === 2 && zoom) { d0 = dist(e); z0 = zoom.v; } }, { passive: true });
    bg.addEventListener('touchmove', function (e) { e.stopPropagation(); if (e.touches.length === 2 && zoom && d0 && tr) { var v = Math.min(zoom.z, Math.max(zoom.a, z0 * dist(e) / d0)); if (Math.abs(v - zoom.v) > 0.05) { zoom.v = v; tr.applyConstraints({ advanced: [{ zoom: v }] }).catch(function () {}); } } }, { passive: true });
    bg.addEventListener('touchend', function (e) { e.stopPropagation(); if (e.touches.length < 2) d0 = 0; }, { passive: true });
    ON = bg; document.body.appendChild(bg); if (window.SU_OVER) ov = window.SU_OVER.open(close);
    window.addEventListener('keydown', key, true); document.addEventListener('visibilitychange', vis); start();
  }
  window.SU_CAMERA = { open: open, want: want };
})();
