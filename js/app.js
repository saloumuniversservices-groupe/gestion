/* Gestion SU — étape 1 : connexion, équipe (invitations, rôles, retrait), journal, tableau de bord. */
(function () {
  'use strict';

  // ---------- Outils ----------
  var $app = document.getElementById('app');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmt = function (n) { return Math.round(n || 0).toLocaleString('fr-FR').replace(/ | /g, ' '); };
  var D_LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' });
  var D_DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Dakar' });
  var D_TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });
  var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  var initials = function (s) { return (s || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || '?'; };
  var validEmail = function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); };
  var toDate = function (t) { return t && t.toDate ? t.toDate() : (t instanceof Date ? t : null); };
  var toastT;
  function toast(msg) { var t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 3200); }

  var I = {
    menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    bell: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
    home: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    team: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 4a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.6"/></svg>',
    log: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    user: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    plus: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    lock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    shield: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
    search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    google: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.6a4.8 4.8 0 0 1-2.1 3.1v2.6h3.4c2-1.8 3.1-4.5 3.1-7.5z"/><path fill="#34A853" d="M12 22c2.8 0 5.2-.9 6.9-2.5l-3.4-2.6c-.9.6-2.1 1-3.5 1-2.7 0-5-1.8-5.8-4.3H2.7v2.7A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.2 13.6a6 6 0 0 1 0-3.2V7.7H2.7a10 10 0 0 0 0 8.6z"/><path fill="#EA4335" d="M12 6c1.5 0 2.9.5 4 1.5l3-3A10 10 0 0 0 2.7 7.7l3.5 2.7C7 7.8 9.3 6 12 6z"/></svg>'
  };

  // ---------- Firebase ----------
  if (!window.firebase || !window.SU_FIREBASE) { $app.innerHTML = '<div class="empty">Connexion au serveur impossible. Vérifiez internet puis rechargez la page.</div>'; return; }
  firebase.initializeApp(window.SU_FIREBASE);
  var auth = firebase.auth();
  var db = firebase.firestore();
  // Hors ligne : les données restent disponibles et les changements partent au retour du réseau.
  db.enablePersistence({ synchronizeTabs: true }).catch(function () {});
  var TS = firebase.firestore.FieldValue.serverTimestamp;

  var OWNERS = window.SU_OWNERS || {};
  var ROLES = window.SU_ROLES || {};
  var S = { user: null, email: '', owner: false, staff: null, unsub: [], route: '', journalFilter: 'tout', teamQuery: '' };

  function log(type, text, extra) {
    var d = { type: type, text: String(text).slice(0, 300), by: S.email, byName: myName(), at: TS() };
    if (extra) d.extra = extra;
    return db.collection('journal').add(d).catch(function (e) { console.warn('journal', e); });
  }
  function myName() {
    if (S.owner && OWNERS[S.email]) return OWNERS[S.email].name;
    return (S.staff && S.staff.name) || (S.user && S.user.displayName) || S.email;
  }
  function roleLabel() { return S.owner ? OWNERS[S.email].title : (ROLES[S.staff && S.staff.role] || {}).label || ''; }
  function clearSubs() { S.unsub.forEach(function (u) { try { u(); } catch (e) {} }); S.unsub = []; }

  // ---------- Connexion ----------
  function renderLogin(msg) {
    clearSubs();
    $app.innerHTML =
      '<div class="login"><div class="login-top"><div class="logo"><img src="img/logo-su.png" alt="Logo SU"></div>' +
      '<p>Saloum Univers Services Groupe · ' + esc(SU_COMPANY.motto) + '</p>' +
      '<h1>Ventes, stock, atelier et comptabilité au même endroit.</h1></div>' +
      '<div class="login-card"><h2>Connexion</h2>' +
      '<p>Utilisez le compte Google de votre e-mail invité. Aucun mot de passe à retenir.</p>' +
      (msg ? '<div class="note" style="background:var(--orange-clair);color:var(--orange)">' + I.lock + '<span>' + msg + '</span></div>' : '') +
      '<button class="btn-google" id="gBtn">' + I.google + 'Continuer avec Google</button>' +
      '<div class="note">' + I.lock + '<span>Seules les personnes invitées par le gérant peuvent entrer. Chacun voit uniquement ce qui concerne sa tâche.</span></div></div>' +
      '<div class="login-foot">Accès refusé ? Demandez une invitation à ' + esc(SU_COMPANY.manager) + ', gérant.</div></div>';
    document.getElementById('gBtn').onclick = signIn;
  }
  function signIn() {
    var p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    auth.signInWithPopup(p).catch(function (e) {
      if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) return auth.signInWithRedirect(p);
      if (e && e.code === 'auth/popup-closed-by-user') return;
      renderLogin('Connexion impossible (' + esc(e && e.code || 'erreur') + '). Réessayez.');
    });
  }
  function signOut(msg) { clearSubs(); auth.signOut().then(function () { renderLogin(msg); }); }

  auth.getRedirectResult().catch(function () {});
  auth.onAuthStateChanged(function (u) {
    clearSubs();
    if (!u) { S.user = null; return renderLogin(); }
    S.user = u; S.email = (u.email || '').toLowerCase(); S.owner = !!OWNERS[S.email]; S.staff = null;
    if (!u.emailVerified) return signOut('Ce compte Google n\'est pas vérifié.');
    if (S.owner) { firstLogin(); return startApp(); }
    // Personnel : la fiche doit exister et être active. On l'écoute : un retrait coupe l'accès tout de suite.
    var first = true;
    var un = db.collection('staff').doc(S.email).onSnapshot(function (snap) {
      var d = snap.exists ? snap.data() : null;
      if (!d || d.active !== true) {
        return signOut(first ? 'L\'adresse ' + esc(S.email) + ' n\'a pas été invitée, ou son accès a été retiré.' : 'Votre accès a été retiré par le gérant.');
      }
      var wasNull = !S.staff; S.staff = d;
      if (first) { first = false; firstLogin(); startApp(); }
      else if (!wasNull) route();
    }, function () { signOut('Accès refusé. Demandez une invitation au gérant.'); });
    S.unsub.push(un);
  });
  function firstLogin() {
    var key = 'su_log_' + S.email;
    if (!sessionStorage.getItem(key)) { sessionStorage.setItem(key, '1'); log('connexion', myName() + ' s\'est connecté'); }
    if (!S.owner && S.staff) {
      var up = { lastSeen: TS() };
      if (S.staff.status !== 'actif') up.status = 'actif';
      if (!S.staff.name && S.user.displayName) up.name = String(S.user.displayName).slice(0, 80);
      db.collection('staff').doc(S.email).update(up).catch(function () {});
    }
  }

  // ---------- Coque ----------
  function menus() {
    var m = [{ id: 'accueil', label: 'Accueil', ico: I.home }];
    if (S.owner) { m.push({ id: 'equipe', label: 'Équipe', ico: I.team }); m.push({ id: 'journal', label: 'Journal', ico: I.log }); }
    m.push({ id: 'compte', label: 'Mon compte', ico: I.user });
    return m;
  }
  var TITLES = { accueil: 'Tableau de bord', equipe: 'Équipe', journal: 'Journal d\'activité', compte: 'Mon compte' };
  function startApp() {
    if (!location.hash) location.hash = '#/accueil';
    window.onhashchange = route;
    window.addEventListener('online', banner); window.addEventListener('offline', banner);
    route();
  }
  function banner() { var b = document.getElementById('offline'); if (b) b.hidden = navigator.onLine; }
  function shell(id, body) {
    var ms = menus();
    var links = function (cls) { return ms.map(function (m) { return '<a href="#/' + m.id + '" class="' + (m.id === id ? 'on' : '') + '">' + m.ico + '<span>' + m.label + '</span></a>'; }).join(''); };
    $app.innerHTML =
      '<div id="offline" class="offline" hidden>Hors ligne : vous pouvez continuer, tout sera envoyé au retour du réseau.</div>' +
      '<header class="top">' +
      (id === 'accueil' ? '<span class="logo"><img src="img/logo-su.png" alt="Logo SU"></span>' : '<a class="icon-btn" href="#/accueil" aria-label="Retour"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></a>') +
      '<h1>' + esc(TITLES[id] || '') + '</h1>' +
      '<a class="icon-btn" href="#/accueil" aria-label="Alertes">' + I.bell + '<span class="dot" id="bellDot" hidden></span></a></header>' +
      '<div class="shell"><nav class="side" aria-label="Menu">' + links() +
      '<div class="who"><b>' + esc(myName()) + '</b><br>' + esc(roleLabel()) + '</div></nav>' +
      '<main id="main">' + body + '</main></div>' +
      '<nav class="nav" style="--n:' + ms.length + '" aria-label="Menu">' + links() + '</nav>';
    banner();
  }
  function route() {
    clearViewSubs();
    var id = (location.hash.replace(/^#\/?/, '') || 'accueil').split('?')[0];
    var allowed = menus().map(function (m) { return m.id; });
    if (allowed.indexOf(id) < 0) id = 'accueil';
    S.route = id;
    ({ accueil: viewHome, equipe: viewTeam, journal: viewJournal, compte: viewAccount })[id]();
    window.scrollTo(0, 0);
  }
  var viewSubs = [];
  function clearViewSubs() { viewSubs.forEach(function (u) { try { u(); } catch (e) {} }); viewSubs = []; }

  // ---------- Tableau de bord ----------
  function viewHome() {
    var today = cap(D_LONG.format(new Date()));
    var first = (S.owner && OWNERS[S.email].hello) || myName().split(' ')[0];
    var body = '<div class="stack">' +
      '<div><div class="muted small">' + esc(today) + '</div><h2 style="font-size:26px;margin-top:2px">Bonjour, ' + esc(first) + '</h2>' +
      (S.owner ? '' : '<div class="muted small">' + esc(roleLabel()) + (S.staff.site ? ' · ' + esc(S.staff.site) : '') + '</div>') + '</div>';
    if (S.owner) {
      body +=
        '<div class="hero"><div class="small" style="opacity:.85">En caisse maintenant</div><div class="big">— <small>FCFA</small></div>' +
        '<div class="small" style="opacity:.85">La caisse, les ventes et les dépenses s\'affichent ici dès l\'étape « Ventes et caisse ».</div></div>' +
        '<div class="grid2 k4">' +
        kpi('Commandes boutiques', '<span id="kOrders">…</span>', 'ok', '<span id="kOrdersSub">Nouvelles à traiter</span>') +
        kpi('Produits en ligne', '<span id="kProd">…</span>', '', '<span id="kProdSub">Boutiques</span>') +
        kpi('Clients me doivent', '—', '', 'Étape « Créances »') +
        kpi('Je dois aux fournisseurs', '—', '', 'Étape « Achats »') +
        '</div>' +
        '<div class="label">À traiter</div><div class="card list" id="todo"><div class="empty">Chargement…</div></div>' +
        '<div class="label">Équipe</div><div class="card list" id="teamMini"><div class="empty">Chargement…</div></div>';
    } else {
      body += '<div class="note">' + I.shield + '<span>Votre espace « ' + esc(roleLabel()) + ' » : ' + esc((ROLES[S.staff.role] || {}).desc || '') +
        '. Ces écrans arrivent dans les prochaines étapes du logiciel.</span></div>';
    }
    body += '</div>';
    shell('accueil', body);
    if (!S.owner) return;

    var u1 = db.collection('orders').where('status', '==', 'nouvelle').onSnapshot(function (q) {
      var auto = 0, agro = 0, other = 0, rows = [];
      q.forEach(function (d) {
        var o = d.data(); if (o.cat === 'bmw') auto++; else if (o.cat === 'agro' || o.cat === 'tilapia') agro++; else other++;
        rows.push(o);
      });
      setTxt('kOrders', q.size ? q.size + (q.size > 1 ? ' nouvelles' : ' nouvelle') : 'Aucune');
      setTxt('kOrdersSub', 'Auto ' + auto + ' · Agro ' + agro + (other ? ' · Autres ' + other : ''));
      var dot = document.getElementById('bellDot'); if (dot) { dot.hidden = !q.size; dot.textContent = q.size; }
      rows.sort(function (a, b) { return (toDate(b.createdAt) || 0) - (toDate(a.createdAt) || 0); });
      var el = document.getElementById('todo'); if (!el) return;
      el.innerHTML = rows.length ? rows.slice(0, 6).map(function (o) {
        var shop = o.cat === 'bmw' ? 'Boutique Auto' : (o.cat === 'agro' || o.cat === 'tilapia') ? 'Boutique Agro' : 'Transport';
        return '<div class="item"><div class="grow"><div class="ellipsis"><b>' + esc(o.no) + '</b> · ' + esc(o.name) + '</div><div class="small muted">' + shop + ' · ' + fmt(o.total) + ' FCFA</div></div><span class="badge">Nouvelle</span></div>';
      }).join('') : '<div class="empty">Rien à traiter pour le moment.</div>';
    }, function () { setTxt('kOrders', '—'); var el = document.getElementById('todo'); if (el) el.innerHTML = '<div class="empty">Lecture des commandes refusée. Publiez les nouvelles règles Firestore.</div>'; });
    var u2 = db.collection('products').onSnapshot(function (q) {
      var out = 0; q.forEach(function (d) { if (d.data().inStock === false) out++; });
      setTxt('kProd', String(q.size)); setTxt('kProdSub', out ? out + ' en rupture' : 'Aucune rupture');
    }, function () { setTxt('kProd', '—'); });
    var u3 = db.collection('staff').onSnapshot(function (q) {
      var el = document.getElementById('teamMini'); if (!el) return;
      var act = 0, wait = 0; q.forEach(function (d) { if (d.data().status === 'actif') act++; else wait++; });
      el.innerHTML = '<a class="item" href="#/equipe" style="text-decoration:none;color:inherit"><div class="grow"><b>' + act + '</b> gestionnaire' + (act > 1 ? 's' : '') + ' actif' + (act > 1 ? 's' : '') +
        (wait ? ' · <span style="color:var(--orange)">' + wait + ' invitation' + (wait > 1 ? 's' : '') + ' en attente</span>' : '') + '</div><span class="btn sm ghost">Gérer</span></a>';
    });
    viewSubs.push(u1, u2, u3);
  }
  function kpi(t, v, cls, sub) { return '<div class="card kpi"><div class="small muted">' + t + '</div><div class="v ' + cls + '">' + v + '</div><div class="small muted">' + sub + '</div></div>'; }
  function setTxt(id, t) { var e = document.getElementById(id); if (e) e.textContent = t; }

  // ---------- Équipe ----------
  function viewTeam() {
    var own = Object.keys(OWNERS).map(function (e) {
      return '<div class="item"><div class="avatar own">' + esc(initials(OWNERS[e].name)) + '</div><div class="grow"><div class="ellipsis"><b>' + esc(OWNERS[e].name) + '</b></div><div class="small muted ellipsis">' + esc(e) + '</div></div><span class="badge">' + esc(OWNERS[e].title) + '</span></div>';
    }).join('');
    shell('equipe',
      '<div class="stack"><button class="btn full" id="invBtn">' + I.plus + 'Inviter une personne</button>' +
      '<div class="label">Propriétaires · voient tout</div><div class="card list">' + own + '</div>' +
      '<div class="label">Gestionnaires</div>' +
      '<div class="search"><span>' + I.search + '</span><input class="input" id="tq" type="search" placeholder="Chercher un nom, un e-mail, une tâche" aria-label="Chercher dans l\'équipe" value="' + esc(S.teamQuery) + '"></div>' +
      '<div class="card list" id="staffList"><div class="empty">Chargement…</div></div>' +
      '<div class="note">' + I.shield + '<span>« Retirer » coupe l\'accès immédiatement, sur tous les appareils. Seuls les propriétaires peuvent inviter ou retirer.</span></div></div>');
    document.getElementById('invBtn').onclick = function () { inviteSheet(); };
    var staff = [];
    var draw = function () {
      var el = document.getElementById('staffList'); if (!el) return;
      var q = S.teamQuery.trim().toLowerCase();
      var list = staff.filter(function (s) { return !q || [s.name, s.email, (ROLES[s.role] || {}).label, s.site].join(' ').toLowerCase().indexOf(q) >= 0; });
      el.innerHTML = list.length ? list.map(function (s, i) {
        var wait = s.status !== 'actif';
        var r = (ROLES[s.role] || {}).label || s.role;
        return '<div class="item"><div class="avatar' + (wait ? ' wait' : '') + '">' + esc(initials(s.name || s.email)) + '</div>' +
          '<div class="grow"><div class="ellipsis"><b>' + esc(s.name || s.email) + '</b></div><div class="small ellipsis" style="color:' + (wait ? 'var(--orange)' : 'var(--gris)') + '">' +
          esc(r) + (s.site ? ' · ' + esc(s.site) : '') + ' · ' + (wait ? 'Invitation en attente' : 'Actif') + '</div></div>' +
          '<button class="btn sm ghost" data-i="' + i + '">Gérer</button></div>';
      }).join('') : '<div class="empty">' + (staff.length ? 'Aucun résultat.' : 'Personne pour le moment. Invitez votre premier gestionnaire.') + '</div>';
      el.querySelectorAll('button[data-i]').forEach(function (b) { b.onclick = function () { manageSheet(list[+b.dataset.i]); }; });
    };
    document.getElementById('tq').oninput = function (e) { S.teamQuery = e.target.value; draw(); };
    var un = db.collection('staff').onSnapshot(function (q) {
      staff = []; q.forEach(function (d) { staff.push(d.data()); });
      staff.sort(function (a, b) { return (a.status === 'actif' ? 0 : 1) - (b.status === 'actif' ? 0 : 1) || String(a.name || a.email).localeCompare(String(b.name || b.email), 'fr'); });
      draw();
    }, function () { var el = document.getElementById('staffList'); if (el) el.innerHTML = '<div class="empty">Lecture refusée. Publiez les nouvelles règles Firestore.</div>'; });
    viewSubs.push(un);
  }

  function sheet(html, onReady) {
    var bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = '<div class="sheet" role="dialog" aria-modal="true">' + html + '</div>';
    var close = function () { bg.remove(); document.removeEventListener('keydown', onKey); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
    var first = bg.querySelector('input,select,button'); if (first) first.focus();
    onReady(bg.querySelector('.sheet'), close);
  }
  function roleChoices(cur) {
    return Object.keys(ROLES).map(function (k) {
      return '<label class="choice"><input type="radio" name="role" value="' + k + '"' + (k === cur ? ' checked' : '') + '><span><b style="font-size:14px">' + esc(ROLES[k].label) + '</b><br><span class="small muted">' + esc(ROLES[k].desc) + '</span></span></label>';
    }).join('');
  }
  function siteOptions(cur) { return (window.SU_SITES || []).map(function (s) { return '<option' + (s === cur ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join(''); }

  function inviteSheet() {
    sheet('<h2>Inviter une personne</h2>' +
      '<label class="field"><span>E-mail Google de la personne</span><input class="input" id="iMail" type="email" inputmode="email" autocomplete="off" placeholder="prenom@gmail.com"></label>' +
      '<label class="field"><span>Nom (facultatif)</span><input class="input" id="iName" type="text" maxlength="80" placeholder="Prénom Nom"></label>' +
      '<div class="field"><span>Sa tâche</span>' + roleChoices('vendeur') + '</div>' +
      '<label class="field"><span>Lieu de travail</span><select class="input" id="iSite">' + siteOptions() + '</select></label>' +
      '<div id="iErr" class="small" style="color:var(--orange)" hidden></div>' +
      '<button class="btn full" id="iGo">Enregistrer l\'invitation</button><button class="btn ghost full" id="iNo">Annuler</button>',
      function (el, close) {
        el.querySelector('#iNo').onclick = close;
        el.querySelector('#iGo').onclick = function () {
          var mail = el.querySelector('#iMail').value.trim().toLowerCase();
          var name = el.querySelector('#iName').value.trim().slice(0, 80);
          var role = (el.querySelector('input[name=role]:checked') || {}).value;
          var site = el.querySelector('#iSite').value;
          var err = el.querySelector('#iErr');
          var fail = function (m) { err.textContent = m; err.hidden = false; };
          if (!validEmail(mail)) return fail('Écrivez une adresse e-mail valide.');
          if (OWNERS[mail]) return fail('Cette adresse est déjà propriétaire.');
          if (!ROLES[role]) return fail('Choisissez une tâche.');
          var btn = this; btn.disabled = true;
          var ref = db.collection('staff').doc(mail);
          ref.get().then(function (s) {
            if (s.exists) { btn.disabled = false; return fail('Cette personne est déjà dans l\'équipe. Utilisez « Gérer ».'); }
            var d = { email: mail, role: role, site: site, active: true, status: 'invité', invitedBy: S.email, invitedAt: TS() };
            if (name) d.name = name;
            return ref.set(d).then(function () {
              log('equipe', myName() + ' a invité ' + (name || mail) + ' · ' + ROLES[role].label, { email: mail, role: role });
              close(); shareSheet(mail, name, role);
            });
          }).catch(function (e) { btn.disabled = false; fail('Enregistrement refusé (' + esc(e.code || 'erreur') + ').'); });
        };
      });
  }
  function inviteText(name, role) {
    return 'Bonjour' + (name ? ' ' + name : '') + ', vous êtes invité(e) dans le logiciel de gestion de ' + SU_COMPANY.name + ' comme « ' + ROLES[role].label + ' ».\n' +
      'Ouvrez ce lien et appuyez sur « Continuer avec Google » avec cette adresse e-mail :\n' + SU_COMPANY.app + '\n\n' + SU_COMPANY.manager + ', gérant · ' + SU_COMPANY.name;
  }
  function shareSheet(mail, name, role) {
    var txt = inviteText(name, role);
    sheet('<h2>Invitation enregistrée</h2><p class="muted" style="margin:0">' + esc(name || mail) + ' peut maintenant entrer. Envoyez-lui le lien :</p>' +
      '<a class="btn full" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(txt) + '">Envoyer par WhatsApp</a>' +
      '<a class="btn ghost full" href="mailto:' + encodeURIComponent(mail) + '?subject=' + encodeURIComponent('Invitation · Gestion ' + SU_COMPANY.name) + '&body=' + encodeURIComponent(txt) + '">Envoyer par e-mail</a>' +
      '<button class="btn ghost full" id="sCopy">Copier le message</button><button class="btn ghost full" id="sOk">Terminé</button>',
      function (el, close) {
        el.querySelector('#sOk').onclick = close;
        el.querySelector('#sCopy').onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { toast('Message copié'); }, function () { toast('Copie impossible sur cet appareil'); }); };
      });
  }
  function manageSheet(s) {
    if (!s) return;
    sheet('<h2>' + esc(s.name || s.email) + '</h2><div class="small muted">' + esc(s.email) + ' · ' + (s.status === 'actif' ? 'Actif' : 'Invitation en attente') +
      (toDate(s.lastSeen) ? ' · vu le ' + esc(D_DAY.format(toDate(s.lastSeen))) : '') + '</div>' +
      '<div class="field"><span>Sa tâche</span>' + roleChoices(s.role) + '</div>' +
      '<label class="field"><span>Lieu de travail</span><select class="input" id="mSite">' + siteOptions(s.site) + '</select></label>' +
      '<button class="btn full" id="mSave">Enregistrer</button>' +
      (s.status !== 'actif' ? '<button class="btn ghost full" id="mShare">Renvoyer le lien d\'invitation</button>' : '') +
      '<button class="btn danger full" id="mDel">' + (s.status === 'actif' ? 'Retirer l\'accès' : 'Annuler l\'invitation') + '</button>' +
      '<button class="btn ghost full" id="mNo">Fermer</button>',
      function (el, close) {
        el.querySelector('#mNo').onclick = close;
        if (el.querySelector('#mShare')) el.querySelector('#mShare').onclick = function () { close(); shareSheet(s.email, s.name, s.role); };
        el.querySelector('#mSave').onclick = function () {
          var role = (el.querySelector('input[name=role]:checked') || {}).value, site = el.querySelector('#mSite').value;
          if (role === s.role && site === s.site) return close();
          db.collection('staff').doc(s.email).update({ role: role, site: site, email: s.email }).then(function () {
            if (role !== s.role) log('equipe', myName() + ' a changé la tâche de ' + (s.name || s.email) + ' : ' + ((ROLES[s.role] || {}).label || s.role) + ' → ' + ROLES[role].label, { email: s.email });
            if (site !== s.site) log('equipe', myName() + ' a changé le lieu de ' + (s.name || s.email) + ' : ' + site, { email: s.email });
            close(); toast('Modifications enregistrées');
          }).catch(function (e) { toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
        el.querySelector('#mDel').onclick = function () {
          var b = this;
          if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Confirmer : couper l\'accès de ' + (s.name || s.email); return; }
          b.disabled = true;
          db.collection('staff').doc(s.email).delete().then(function () {
            log('equipe', myName() + (s.status === 'actif' ? ' a retiré l\'accès de ' : ' a annulé l\'invitation de ') + (s.name || s.email), { email: s.email });
            close(); toast('Accès retiré');
          }).catch(function (e) { b.disabled = false; toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  // ---------- Journal ----------
  var FILTERS = [['tout', 'Tout'], ['argent', 'Comptabilité'], ['stock', 'Stock'], ['vente', 'Ventes'], ['equipe', 'Équipe'], ['connexion', 'Connexions'], ['annulation', 'Annulations']];
  function viewJournal() {
    shell('journal', '<div class="stack"><div class="chips" id="chips">' + FILTERS.map(function (f) {
      return '<button class="chip' + (S.journalFilter === f[0] ? ' on' : '') + '" data-f="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>' +
      '<div class="search"><span>' + I.search + '</span><input class="input" id="jq" type="search" placeholder="Chercher une personne, un numéro, un produit" aria-label="Chercher dans le journal"></div>' +
      '<div id="jList"><div class="card"><div class="empty">Chargement…</div></div></div>' +
      '<div class="note">' + I.log + '<span>Rien ne s\'efface : chaque action garde qui, quand et quoi. Seuls les propriétaires voient ce journal.</span></div></div>');
    var rows = [], query = '';
    var draw = function () {
      var el = document.getElementById('jList'); if (!el) return;
      var f = S.journalFilter, q = query.trim().toLowerCase();
      var list = rows.filter(function (r) { return (f === 'tout' || r.type === f) && (!q || (r.text + ' ' + r.by).toLowerCase().indexOf(q) >= 0); });
      if (!list.length) { el.innerHTML = '<div class="card"><div class="empty">Aucune action' + (rows.length ? ' pour ce filtre.' : ' enregistrée pour le moment.') + '</div></div>'; return; }
      var html = '', day = '';
      list.forEach(function (r) {
        var d = toDate(r.at) || new Date();
        var k = D_DAY.format(d);
        if (k !== day) {
          if (day) html += '</div>';
          day = k;
          var isToday = k === D_DAY.format(new Date());
          html += '<div class="label" style="margin:10px 0 8px">' + (isToday ? 'Aujourd\'hui' : esc(cap(D_DAY.format(d)))) + '</div><div class="card list">';
        }
        html += '<div class="item' + (r.type === 'annulation' ? ' alert' : '') + '" style="align-items:flex-start"><span class="time">' + D_TIME.format(d) + '</span><div class="grow"><div>' + esc(r.text) + '</div><div class="small muted ellipsis">' + esc(r.by) + '</div></div></div>';
      });
      el.innerHTML = html + '</div>';
    };
    document.getElementById('chips').onclick = function (e) {
      var b = e.target.closest('button[data-f]'); if (!b) return;
      S.journalFilter = b.dataset.f;
      this.querySelectorAll('.chip').forEach(function (c) { c.classList.toggle('on', c === b); });
      draw();
    };
    document.getElementById('jq').oninput = function (e) { query = e.target.value; draw(); };
    var un = db.collection('journal').orderBy('at', 'desc').limit(300).onSnapshot(function (q) {
      rows = []; q.forEach(function (d) { rows.push(d.data()); }); draw();
    }, function () { var el = document.getElementById('jList'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture refusée. Publiez les nouvelles règles Firestore.</div></div>'; });
    viewSubs.push(un);
  }

  // ---------- Mon compte ----------
  function viewAccount() {
    shell('compte', '<div class="stack"><div class="card list"><div class="item"><div class="avatar' + (S.owner ? ' own' : '') + '">' + esc(initials(myName())) + '</div><div class="grow"><b>' + esc(myName()) + '</b><div class="small muted">' + esc(S.email) + '</div></div><span class="badge">' + esc(roleLabel()) + '</span></div></div>' +
      (S.owner ? '' : '<div class="note">' + I.shield + '<span>Votre accès a été donné par le gérant. Lui seul peut le modifier ou le retirer.</span></div>') +
      '<button class="btn ghost full" id="outBtn">Se déconnecter</button>' +
      '<p class="small muted" style="text-align:center">' + esc(SU_COMPANY.name) + ' · ' + esc(SU_COMPANY.motto) + '</p></div>');
    document.getElementById('outBtn').onclick = function () { signOut(); };
  }
})();
