/* Gestion SU — module Verrouillage de l'écran.
   Sur téléphone : c'est le verrouillage du téléphone lui-même qui protège (empreinte, visage ou code du téléphone).
   Quand on rallume et déverrouille le téléphone, on retrouve le logiciel tel quel, sans autre écran.
   Sur ordinateur : après 30 minutes sans toucher le logiciel, l'écran se verrouille.
   On le débloque avec le verrouillage du téléphone (empreinte, visage ou code du téléphone),
   ou avec un code secret à 4 chiffres choisi sur cet appareil. Pas de SMS.
   Sans moyen choisi sur cet appareil : déconnexion, et il faut se reconnecter.
   La page reste derrière, à la même hauteur : après le déverrouillage, on est exactement où on était. */
(function () {
  'use strict';
  /* Téléphone ou tablette : son propre verrouillage suffit. */
  var PHONE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  var IDLE = 30 * 60e3, K_ACT = 'su_act', on = false, locked = false, lastW = 0, el = null, tick = null, guard = null, tries = 0;
  function A() { return window.SU || {}; }
  function me() { var a = A(); return (a.S && a.S.email) || ''; }
  function key(n) { return 'su_lock_' + n + '_' + me(); }
  function get(n) { try { return localStorage.getItem(key(n)); } catch (e) { return null; } }
  function put(n, v) { try { if (v == null) localStorage.removeItem(key(n)); else localStorage.setItem(key(n), v); } catch (e) {} }
  function hasWay() { return !!(get('cred') || get('pin')); }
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
  function hash(pin) {
    var d = new TextEncoder().encode('su-verrou|' + me() + '|' + pin);
    return crypto.subtle.digest('SHA-256', d).then(function (h) { return b64e(h); });
  }
  /* Le téléphone sait-il vérifier la personne (empreinte, visage ou code du téléphone) ? */
  function canBio() {
    try {
      if (!window.isSecureContext || !window.PublicKeyCredential || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return Promise.resolve(false);
      return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function expire() { stop(); var a = A(); if (a.signOut) a.signOut('Déconnecté après 30 minutes sans activité. Reconnectez-vous.'); }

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
    var a = A(), name = a.myName ? a.myName() : me(), bio = !!get('cred'), pin = !!get('pin');
    if (!el) { el = document.createElement('div'); el.id = 'suLock'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Logiciel verrouillé'); }
    el.innerHTML = '<div class="lk-box"><img src="img/logo-su.png" alt="Logo Saloum Univers Services Groupe"><h2>Logiciel verrouillé</h2>' +
      '<p class="muted">Pas d\'activité depuis 30 minutes.</p><p class="lk-who">' + esc(name) + '</p>' +
      (bio ? '<button type="button" class="btn full" id="lkBio">Déverrouiller avec le téléphone</button><div class="small muted" style="margin:6px 0 14px">Empreinte, visage ou code du téléphone</div>' : '') +
      (pin ? '<label class="field"><span>' + (bio ? 'Ou votre code secret' : 'Votre code secret') + '</span><input class="input lk-code" id="lkP" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Code secret à 4 chiffres"></label>' : '') +
      '<div id="lkErr" class="small" style="color:var(--orange);min-height:18px"></div>' +
      '<button type="button" class="btn ghost full" id="lkOut">Se déconnecter</button></div>';
    if (!document.body.contains(el)) document.body.appendChild(el);
    var b = el.querySelector('#lkBio'); if (b) b.onclick = bioUnlock;
    var p = el.querySelector('#lkP');
    if (p) { p.oninput = function () { this.value = this.value.replace(/\D/g, '').slice(0, 4); if (this.value.length === 4) pinUnlock(this.value); }; if (!bio) setTimeout(function () { try { p.focus(); } catch (e) {} }, 200); }
    el.querySelector('#lkOut').onclick = function () { expire(); };
  }
  function err(m) { var e = el && el.querySelector('#lkErr'); if (e) e.textContent = m; }
  function unlock() {
    locked = false; tries = 0; clearInterval(guard); guard = null;
    if (el && el.parentNode) el.parentNode.removeChild(el);
    mark(true);
  }
  function bioUnlock() {
    var id = get('cred'); if (!id) return;
    err('');
    var want = b64d(id);
    navigator.credentials.get({ publicKey: { challenge: rnd(32), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: want }], userVerification: 'required', timeout: 60000 } }).then(function (c) {
      var ad = new Uint8Array(c.response.authenticatorData);
      if (b64e(c.rawId) !== id || !(ad[32] & 4)) throw new Error('non vérifié');
      unlock();
    }).catch(function () { err('Pas reconnu. Réessayez' + (get('pin') ? ', ou tapez votre code secret.' : '.')); });
  }
  function pinUnlock(v) {
    hash(v).then(function (h) {
      if (h === get('pin')) return unlock();
      tries++;
      var p = el && el.querySelector('#lkP'); if (p) p.value = '';
      if (tries >= 5) return expire();
      err('Code faux. Encore ' + (5 - tries) + ' essai' + (5 - tries > 1 ? 's' : '') + ', puis il faudra se reconnecter.');
    });
  }

  // ---------- Choisir comment débloquer (une fois par appareil) ----------
  function setup() {
    var a = A(); if (!a.sheet) return;
    canBio().then(function (bioOk) {
      var has = hasWay(), now = get('cred') ? 'Aujourd\'hui : avec le téléphone' + (get('pin') ? ' et un code secret' : '') + '.' : get('pin') ? 'Aujourd\'hui : avec un code secret.' : '';
      a.sheet('<h2>Verrouillage de l\'écran</h2><p class="muted" style="margin-top:0">Après 30 minutes sans toucher le logiciel, l\'écran se verrouille. Choisissez comment le débloquer sur cet appareil.' + (now ? ' <b>' + now + '</b>' : '') + '</p>' +
        (bioOk ? '<button class="btn full" id="vBio">Avec mon téléphone</button><div class="small muted" style="text-align:center;margin:-4px 0 10px">Empreinte, visage ou code du téléphone</div>' : '<div class="note small">Cet appareil n\'a pas de verrouillage (empreinte, visage ou code) que le logiciel peut utiliser : choisissez un code secret.</div>') +
        '<button class="btn ' + (bioOk ? 'ghost ' : '') + 'full" id="vPin">Avec un code secret à 4 chiffres</button>' +
        (has ? '<button class="btn ghost full" id="vOff">Ne plus verrouiller : se reconnecter à la place</button>' : '<button class="btn ghost full" id="vNo">Plus tard</button><div class="small muted">Sans choix, le logiciel vous déconnecte après 30 minutes sans activité.</div>'),
        function (sh, close) {
          var b = sh.querySelector('#vBio');
          if (b) b.onclick = function () {
            var btn = this; btn.disabled = true;
            var nm = (a.myName ? a.myName() : '') || me();
            navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: 'Gestion SU', id: location.hostname }, user: { id: rnd(16), name: me(), displayName: nm }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000, attestation: 'none' } }).then(function (c) {
              put('cred', b64e(c.rawId)); close(); if (a.toast) a.toast('C\'est prêt : le téléphone débloquera le logiciel');
            }).catch(function () { btn.disabled = false; if (a.toast) a.toast('Pas activé. Réessayez, ou choisissez un code secret.'); });
          };
          sh.querySelector('#vPin').onclick = function () { close(); pinSheet(); };
          var n = sh.querySelector('#vNo'); if (n) n.onclick = close;
          var o = sh.querySelector('#vOff'); if (o) o.onclick = function () { put('cred', null); put('pin', null); close(); if (a.toast) a.toast('Le logiciel vous déconnectera après 30 minutes sans activité'); };
        });
    });
  }
  function pinSheet() {
    var a = A();
    a.sheet('<h2>Code secret</h2><p class="muted" style="margin-top:0">4 chiffres que vous seul connaissez. Il débloque le logiciel sur cet appareil.</p>' +
      '<label class="field"><span>Code</span><input class="input lk-code" id="vP1" inputmode="numeric" maxlength="4" autocomplete="off"></label>' +
      '<label class="field"><span>Encore une fois</span><input class="input lk-code" id="vP2" inputmode="numeric" maxlength="4" autocomplete="off"></label>' +
      '<div id="vErr" class="small" style="color:var(--orange)" hidden></div><button class="btn full" id="vGo">Enregistrer le code</button>',
      function (sh, close) {
        var p1 = sh.querySelector('#vP1'), p2 = sh.querySelector('#vP2'), e = sh.querySelector('#vErr');
        [p1, p2].forEach(function (p) { p.oninput = function () { this.value = this.value.replace(/\D/g, '').slice(0, 4); }; });
        sh.querySelector('#vGo').onclick = function () {
          if (!/^\d{4}$/.test(p1.value)) { e.textContent = 'Écrivez 4 chiffres.'; e.hidden = false; return; }
          if (p1.value !== p2.value) { e.textContent = 'Les deux codes ne sont pas pareils.'; e.hidden = false; return; }
          hash(p1.value).then(function (h) { put('pin', h); close(); if (a.toast) a.toast('Code secret enregistré'); });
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
  function start() {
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
  window.SU_LOCK = { start: start, stop: stop, setup: setup, lock: lock, phone: PHONE };
})();
