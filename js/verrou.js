/* Gestion SU — module Verrouillage de l'écran.
   Sur téléphone : c'est le verrouillage du téléphone lui-même qui protège (empreinte, visage ou code du téléphone).
   Quand on rallume et déverrouille le téléphone, on retrouve le logiciel tel quel, sans autre écran.
   Sur ordinateur : après 30 minutes sans toucher le logiciel, l'écran se verrouille. On le débloque (demande du propriétaire, 05/12/2026) :
   – avec le verrouillage de l'appareil (empreinte, visage ou code de l'appareil), pour tout le monde ;
   – avec un code secret d'au moins 8 caractères, lettres et chiffres mélangés, pour les personnes qui se connectent avec leur numéro de téléphone.
     Le code est gardé dans Firebase (collection « locks ») : seulement son empreinte, jamais le code lui-même, pour que personne ne puisse le lire.
     Il suit la personne sur tous ses appareils ;
   – avec leur compte Google, pour les personnes qui se connectent avec Gmail (elles n'ont pas de code secret).
   Code oublié : la personne se reconnecte avec son numéro (code SMS), puis elle en choisit un nouveau.
   L'ancien code à 4 chiffres débloque encore une fois, puis il faut choisir le nouveau.
   Sans moyen choisi sur cet appareil : déconnexion, et il faut se reconnecter.
   La page reste derrière, à la même hauteur : après le déverrouillage, on est exactement où on était. */
(function () {
  'use strict';
  /* Téléphone ou tablette : son propre verrouillage suffit. */
  var PHONE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  var IDLE = 30 * 60e3, K_ACT = 'su_act', IT = 150000, on = false, locked = false, lastW = 0, el = null, tick = null, guard = null, tries = 0;
  function A() { return window.SU || {}; }
  function me() { var a = A(); return (a.S && a.S.email) || ''; }
  function key(n) { return 'su_lock_' + n + '_' + me(); }
  function get(n) { try { return localStorage.getItem(key(n)); } catch (e) { return null; } }
  function put(n, v) { try { if (v == null) localStorage.removeItem(key(n)); else localStorage.setItem(key(n), v); } catch (e) {} }
  /* Compte Gmail : pas de code secret, c'est le compte Google qui débloque. Sinon : la personne entre avec son numéro de téléphone. */
  function isGoogle() { return me().indexOf('@') > 0; }
  /* Le code secret gardé sur cet appareil : son empreinte (h), son grain de sel (s), jamais le code lui-même. */
  function pw() { try { var x = JSON.parse(get('pw') || 'null'); return x && x.h && x.s ? x : null; } catch (e) { return null; } }
  function hasWay() { return !!(get('cred') || get('pin') || pw() || isGoogle()); }
  function lastAct() { try { return +localStorage.getItem(K_ACT) || 0; } catch (e) { return 0; } }
  function mark(force) {
    if (!on || locked) return;
    var t = Date.now(); if (!force && t - lastW < 15000) return; lastW = t;
    try { localStorage.setItem(K_ACT, String(t)); } catch (e) {}
  }
  function check() { if (!on || locked || PHONE) return; var l = lastAct(); if (l && Date.now() - l > IDLE) lock(); }
  function esc(s) { var a = A(); return a.esc ? a.esc(s) : String(s == null ? '' : s); }
  function b64e(buf) { var u = new Uint8Array(buf), s = ''; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }
  function b64d(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function rnd(n) { var u = new Uint8Array(n); crypto.getRandomValues(u); return u; }
  /* Ancien code à 4 chiffres (gardé pour le dernier déverrouillage avant de choisir le nouveau). */
  function hash(pin) {
    var d = new TextEncoder().encode('su-verrou|' + me() + '|' + pin);
    return crypto.subtle.digest('SHA-256', d).then(function (h) { return b64e(h); });
  }
  /* Nouveau code : au moins 8 caractères, avec des lettres et des chiffres. On ne garde que son empreinte, longue à calculer exprès. */
  function goodPw(v) { v = String(v || ''); return v.length >= 8 && /[A-Za-zÀ-ÿ]/.test(v) && /\d/.test(v); }
  function derive(pass, salt, it) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode('su-verrou|' + me() + '|' + pass), 'PBKDF2', false, ['deriveBits']).then(function (k) {
      return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: it || IT, hash: 'SHA-256' }, k, 256);
    }).then(function (b) { return b64e(b); });
  }
  /* Le code dans Firebase : il suit la personne sur tous ses appareils. Si la base refuse (règle pas encore publiée), il reste sur cet appareil et repartira plus tard. */
  function ref() { var a = A(); return a.db && me() ? a.db.collection('locks').doc(me()) : null; }
  function push() {
    var p = pw(), r = ref(); if (!p || !r) return;
    r.set({ s: p.s, h: p.h, it: p.it || IT, at: p.at || Date.now() }).then(function () { var q = pw(); if (q && q.h === p.h) { q.sync = 1; put('pw', JSON.stringify(q)); } }).catch(function () {});
  }
  function pull() {
    if (isGoogle() || get('reset')) return; var r = ref(); if (!r) return;
    r.get().then(function (d) {
      var c = d.exists ? d.data() : null, p = pw();
      if (c && c.h && c.s && (!p || (c.at || 0) > (p.at || 0))) put('pw', JSON.stringify({ s: c.s, h: c.h, it: c.it || IT, at: c.at || 0, sync: 1 }));
      else if (p && (!c || (p.at || 0) > (c.at || 0) || !p.sync)) push();
    }).catch(function () {});
  }
  /* L'appareil sait-il vérifier la personne (empreinte, visage ou code de l'appareil) ? */
  function canBio() {
    try {
      if (!window.isSecureContext || !window.PublicKeyCredential || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return Promise.resolve(false);
      return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function expire(msg) { stop(); var a = A(); if (a.signOut) a.signOut(msg || 'Déconnecté après 30 minutes sans activité. Reconnectez-vous.'); }

  // ---------- L'écran verrouillé ----------
  function lock() {
    if (locked || PHONE) return;
    if (!hasWay()) return expire();
    locked = true; tries = 0;
    try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
    draw();
    guard = setInterval(function () { if (locked && el && !document.body.contains(el)) document.body.appendChild(el); }, 1000);
  }
  function draw() {
    var a = A(), name = a.myName ? a.myName() : me(), bio = !!get('cred'), p = pw(), old = !p && !!get('pin'), g = isGoogle();
    if (!el) { el = document.createElement('div'); el.id = 'suLock'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Logiciel verrouillé'); }
    el.innerHTML = '<div class="lk-box"><img src="img/logo-su.png" alt="Logo Saloum Univers Services Groupe"><h2>Logiciel verrouillé</h2>' +
      '<p class="muted">Pas d\'activité depuis 30 minutes.</p><p class="lk-who">' + esc(name) + '</p>' +
      (bio ? '<button type="button" class="btn full" id="lkBio">Déverrouiller avec cet appareil</button><div class="small muted" style="margin:6px 0 14px">Empreinte, visage ou code de l\'appareil</div>' : '') +
      (g ? '<button type="button" class="btn' + (bio ? ' ghost' : '') + ' full" id="lkG">Déverrouiller avec mon compte Google</button>' : '') +
      (p ? '<label class="field"><span>' + (bio ? 'Ou votre code secret' : 'Votre code secret') + '</span><input class="input" id="lkW" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Code secret"></label><button type="button" class="btn full" id="lkGo">Déverrouiller</button>' : '') +
      (old ? '<label class="field"><span>' + (bio ? 'Ou votre ancien code à 4 chiffres' : 'Votre ancien code à 4 chiffres') + '</span><input class="input lk-code" id="lkP" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Ancien code secret à 4 chiffres"></label>' : '') +
      '<div id="lkErr" class="small" style="color:var(--orange);min-height:18px"></div>' +
      ((p || old) && !g ? '<button type="button" class="btn ghost full" id="lkF">Code oublié ?</button>' : '') +
      '<button type="button" class="btn ghost full" id="lkOut">Se déconnecter</button></div>';
    if (!document.body.contains(el)) document.body.appendChild(el);
    var b = el.querySelector('#lkBio'); if (b) b.onclick = bioUnlock;
    var gg = el.querySelector('#lkG'); if (gg) gg.onclick = googleUnlock;
    var w = el.querySelector('#lkW');
    if (w) { var go = function () { if (w.value) pwUnlock(w.value); }; el.querySelector('#lkGo').onclick = go; w.onkeydown = function (e) { if (e.key === 'Enter') go(); }; if (!bio) setTimeout(function () { try { w.focus(); } catch (e) {} }, 200); }
    var o = el.querySelector('#lkP');
    if (o) { o.oninput = function () { this.value = this.value.replace(/\D/g, '').slice(0, 4); if (this.value.length === 4) pinUnlock(this.value); }; if (!bio) setTimeout(function () { try { o.focus(); } catch (e) {} }, 200); }
    var f = el.querySelector('#lkF'); if (f) f.onclick = forgot;
    el.querySelector('#lkOut').onclick = function () { expire(); };
  }
  function err(m) { var e = el && el.querySelector('#lkErr'); if (e) e.textContent = m; }
  function unlock() {
    locked = false; tries = 0; clearInterval(guard); guard = null;
    if (el && el.parentNode) el.parentNode.removeChild(el);
    mark(true);
  }
  function wrong(sel) {
    tries++;
    var i = el && el.querySelector(sel); if (i) i.value = '';
    if (tries >= 5) return expire();
    err('Code faux. Encore ' + (5 - tries) + ' essai' + (5 - tries > 1 ? 's' : '') + ', puis il faudra se reconnecter.');
  }
  function bioUnlock() {
    var id = get('cred'); if (!id) return;
    err('');
    var want = b64d(id);
    navigator.credentials.get({ publicKey: { challenge: rnd(32), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: want }], userVerification: 'required', timeout: 60000 } }).then(function (c) {
      var ad = new Uint8Array(c.response.authenticatorData);
      if (b64e(c.rawId) !== id || !(ad[32] & 4)) throw new Error('non vérifié');
      unlock();
    }).catch(function () { err('Pas reconnu. Réessayez' + (pw() || get('pin') ? ', ou tapez votre code secret.' : isGoogle() ? ', ou utilisez votre compte Google.' : '.')); });
  }
  /* Compte Gmail : Google confirme que c'est bien la même personne. */
  function googleUnlock() {
    err('');
    var u = window.firebase && firebase.auth && firebase.auth().currentUser; if (!u || !u.reauthenticateWithPopup) return expire();
    var p = new firebase.auth.GoogleAuthProvider(); try { p.setCustomParameters({ login_hint: me() }); } catch (e) {}
    u.reauthenticateWithPopup(p).then(function () { unlock(); }).catch(function (e) {
      var c = (e && e.code) || '';
      err(c === 'auth/user-mismatch' ? 'Ce n\'est pas le même compte Google.' : c === 'auth/popup-blocked' ? 'La fenêtre Google a été bloquée. Autorisez-la, ou déconnectez-vous puis reconnectez-vous.' : 'Pas confirmé. Réessayez.');
    });
  }
  function pwUnlock(v) {
    var p = pw(); if (!p) return;
    derive(v, b64d(p.s), p.it).then(function (h) { if (h === p.h) return unlock(); wrong('#lkW'); }).catch(function () { err('Vérification impossible sur cet appareil. Déconnectez-vous puis reconnectez-vous.'); });
  }
  function pinUnlock(v) {
    hash(v).then(function (h) {
      if (h !== get('pin')) return wrong('#lkP');
      unlock();
      /* L'ancien code à 4 chiffres a servi une dernière fois : on choisit maintenant le nouveau. */
      if (!isGoogle()) setTimeout(function () { pwSheet(true); }, 600);
    });
  }
  /* Code oublié : on se reconnecte avec son numéro (code SMS), puis on en choisit un nouveau. Personne ne peut lire l'ancien. */
  function forgot() {
    var box = el && el.querySelector('.lk-box'); if (!box) return;
    box.innerHTML = '<img src="img/logo-su.png" alt=""><h2>Code oublié</h2><p class="muted">Pour choisir un nouveau code, reconnectez-vous avec votre numéro : vous recevrez un code par SMS. Ensuite, le logiciel vous demandera votre nouveau code secret.</p>' +
      '<button type="button" class="btn full" id="lkR">Me reconnecter</button><button type="button" class="btn ghost full" id="lkB">Revenir</button>';
    box.querySelector('#lkR').onclick = function () { put('reset', '1'); expire('Reconnectez-vous avec votre numéro pour choisir un nouveau code secret.'); };
    box.querySelector('#lkB').onclick = draw;
  }

  // ---------- Choisir comment débloquer ----------
  function setup() {
    var a = A(); if (!a.sheet) return;
    canBio().then(function (bioOk) {
      var g = isGoogle(), p = pw(), has = !!(get('cred') || get('pin') || p);
      var now = get('cred') ? 'Aujourd\'hui : avec cet appareil' + (p || get('pin') ? ' et un code secret' : g ? ' et votre compte Google' : '') + '.' : p || get('pin') ? 'Aujourd\'hui : avec un code secret.' : g ? 'Aujourd\'hui : avec votre compte Google.' : '';
      a.sheet('<h2>Verrouillage de l\'écran</h2><p class="muted" style="margin-top:0">Après 30 minutes sans toucher le logiciel, l\'écran se verrouille. Choisissez comment le débloquer.' + (now ? ' <b>' + now + '</b>' : '') + '</p>' +
        (bioOk ? '<button class="btn full" id="vBio">Avec cet appareil</button><div class="small muted" style="text-align:center;margin:-4px 0 10px">Empreinte, visage ou code de l\'appareil</div>' : (g ? '' : '<div class="note small" style="display:block">Cet appareil n\'a pas de verrouillage (empreinte, visage ou code) que le logiciel peut utiliser : choisissez un code secret.</div>')) +
        (g ? '<div class="note small" style="display:block">Vous vous connectez avec Gmail : pas de code secret à retenir. L\'écran se débloque avec votre compte Google.</div>'
          : '<button class="btn ' + (bioOk ? 'ghost ' : '') + 'full" id="vPin">' + (p ? 'Changer mon code secret' : 'Avec un code secret') + '</button><div class="small muted" style="text-align:center;margin:-4px 0 10px">Au moins 8 caractères, avec des lettres et des chiffres</div>') +
        (g ? '' : has ? '<button class="btn ghost full" id="vOff">Ne plus verrouiller : se reconnecter à la place</button>' : '<button class="btn ghost full" id="vNo">Plus tard</button><div class="small muted">Sans choix, le logiciel vous déconnecte après 30 minutes sans activité.</div>'),
        function (sh, close) {
          var b = sh.querySelector('#vBio');
          if (b) b.onclick = function () {
            var btn = this; btn.disabled = true;
            var nm = (a.myName ? a.myName() : '') || me();
            navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: 'Gestion SU', id: location.hostname }, user: { id: rnd(16), name: me(), displayName: nm }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000, attestation: 'none' } }).then(function (c) {
              put('cred', b64e(c.rawId)); close(); if (a.toast) a.toast('C\'est prêt : cet appareil débloquera le logiciel');
            }).catch(function () { btn.disabled = false; if (a.toast) a.toast(g ? 'Pas activé. Réessayez.' : 'Pas activé. Réessayez, ou choisissez un code secret.'); });
          };
          var pn = sh.querySelector('#vPin'); if (pn) pn.onclick = function () { close(); pwSheet(false); };
          var n = sh.querySelector('#vNo'); if (n) n.onclick = close;
          var o = sh.querySelector('#vOff'); if (o) o.onclick = function () {
            put('cred', null); put('pin', null); put('pw', null); var r = ref(); if (r) r.delete().catch(function () {});
            close(); if (a.toast) a.toast('Le logiciel vous déconnectera après 30 minutes sans activité');
          };
        });
    });
  }
  /* Choisir (ou changer) le code secret : au moins 8 caractères, lettres et chiffres mélangés. must : après un oubli ou à la place de l'ancien code à 4 chiffres. */
  function pwSheet(must) {
    var a = A(); if (!a.sheet || isGoogle()) return;
    a.sheet('<h2>Code secret</h2><p class="muted" style="margin-top:0">' + (must ? '<b>Choisissez votre nouveau code secret.</b> ' : '') + 'Au moins 8 caractères, avec des lettres et des chiffres mélangés. Il débloque le logiciel après 30 minutes sans activité, sur tous vos appareils.</p>' +
      '<label class="field"><span>Code secret</span><input class="input" id="vP1" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label>' +
      '<label class="field"><span>Encore une fois</span><input class="input" id="vP2" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label>' +
      '<label class="row" style="gap:8px;align-items:center;margin:2px 0 10px"><input type="checkbox" id="vSee"><span class="small">Montrer ce que j\'écris</span></label>' +
      '<div id="vErr" class="small" style="color:var(--orange);margin-bottom:8px" hidden></div><button class="btn full" id="vGo">Enregistrer le code</button>' +
      '<div class="small muted" style="margin-top:10px">Si un jour vous l\'oubliez : vous vous reconnecterez avec votre numéro (code SMS) et vous en choisirez un nouveau. Personne ne peut lire votre code.</div>',
      function (sh, close) {
        var p1 = sh.querySelector('#vP1'), p2 = sh.querySelector('#vP2'), e = sh.querySelector('#vErr'), go = sh.querySelector('#vGo');
        var bad = function (m) { e.textContent = m; e.hidden = false; };
        sh.querySelector('#vSee').onchange = function () { p1.type = p2.type = this.checked ? 'text' : 'password'; };
        go.onclick = function () {
          var v = p1.value;
          if (!goodPw(v)) return bad(v.length < 8 ? 'Il faut au moins 8 caractères.' : 'Il faut des lettres et des chiffres mélangés.');
          if (v !== p2.value) return bad('Les deux codes ne sont pas pareils.');
          go.disabled = true; var salt = rnd(16);
          derive(v, salt, IT).then(function (h) {
            put('pw', JSON.stringify({ s: b64e(salt), h: h, it: IT, at: Date.now() })); put('pin', null); put('reset', null); push();
            close(); if (a.toast) a.toast('Code secret enregistré');
          }).catch(function () { go.disabled = false; bad('Enregistrement impossible sur cet appareil.'); });
        };
        setTimeout(function () { try { p1.focus(); } catch (x) {} }, 200);
      });
  }
  /* Après la connexion, on propose une fois de choisir (si rien n'est choisi sur cet appareil). */
  function offer(n) {
    if (!on || hasWay()) return;
    try { if (sessionStorage.getItem('su_lock_asked')) return; } catch (e) {}
    if (document.querySelector('.sheet-bg')) { if ((n || 0) < 6) setTimeout(function () { offer((n || 0) + 1); }, 5000); return; }
    try { sessionStorage.setItem('su_lock_asked', '1'); } catch (e) {}
    setup();
  }

  // ---------- Marche / arrêt ----------
  function onAct() { mark(false); }
  function onShow() { if (document.visibilityState !== 'visible') return; if (PHONE) mark(true); else check(); }
  function onKey(e) { if (locked && el && !el.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } }
  /* Verrouillage du logiciel retiré partout (décision du propriétaire, 09/12/2026 : « supprimer les verrouillages et utiliser ceux des appareils connectés ») :
     c'est le verrouillage de l'ordinateur ou du téléphone (session Windows, empreinte, code) qui protège. Le code reste ici, éteint : OFF = false le rallume. */
  var OFF = true;
  function start() {
    if (OFF) { if (el && el.parentNode) el.parentNode.removeChild(el); locked = false; return; }
    if (on) return; on = true;
    var a = A(), u = a.S && a.S.user, l = lastAct();
    var fresh = !!(u && u.metadata && u.metadata.lastSignInTime && Date.now() - Date.parse(u.metadata.lastSignInTime) < 5 * 60e3);
    ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function (t) { document.addEventListener(t, onAct, { passive: true, capture: true }); });
    window.addEventListener('scroll', onAct, { passive: true });
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    tick = setInterval(check, 30000);
    /* Compte Gmail : plus de code secret (le compte Google débloque). */
    if (isGoogle()) { put('pin', null); put('pw', null); put('reset', null); }
    /* Code oublié : la personne vient de se reconnecter avec son numéro, elle choisit un nouveau code (l'ancien est effacé de cet appareil, le nouveau le remplacera dans Firebase). */
    if (get('reset') && fresh && !PHONE) { put('pw', null); put('pin', null); mark(true); setTimeout(function () { pwSheet(true); }, 2500); return; }
    pull();
    if (!PHONE && !fresh && l && Date.now() - l > IDLE) { if (!hasWay()) return expire(); lock(); return; }
    mark(true);
    if (!PHONE) setTimeout(offer, 6000);
  }
  function stop() {
    on = false; locked = false; clearInterval(tick); clearInterval(guard); tick = guard = null;
    if (el && el.parentNode) el.parentNode.removeChild(el);
    ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function (t) { document.removeEventListener(t, onAct, { passive: true, capture: true }); });
    window.removeEventListener('scroll', onAct, { passive: true });
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('focus', check);
    window.removeEventListener('pageshow', check);
  }
  window.SU_LOCK = { start: start, stop: stop, setup: setup, lock: lock, phone: PHONE || OFF };
})();
