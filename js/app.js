/* Gestion SU — étape 1 : connexion, équipe (invitations, rôles, retrait), journal, tableau de bord. */
/* Heure du logiciel : toujours l'heure exacte de Dakar, même si l'appareil a une mauvaise heure ou un mauvais fuseau.
   1) L'écart avec l'heure du serveur est mesuré (voir checkClock) et gardé : Date.now() et new Date() le corrigent.
   2) Le logiciel compte toujours à l'heure de Dakar (GMT, sans heure d'été) : heures, jours et dates affichés ne dépendent plus du fuseau de l'appareil. */
(function () {
  if (typeof Reflect === 'undefined' || !window.Intl) return;
  var RD = Date, P = RD.prototype, off = 0;
  try { off = +localStorage.getItem('su_skew') || 0; } catch (e) {}
  var LOCAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
  function SD() {
    var a = [].slice.call(arguments);
    if (!new.target) return new SD().toString();
    if (!a.length) return Reflect.construct(RD, [RD.now() + off], new.target);
    if (a.length >= 2) return Reflect.construct(RD, [RD.UTC.apply(null, a)], new.target);
    if (typeof a[0] === 'string' && LOCAL_ISO.test(a[0])) return Reflect.construct(RD, [a[0] + 'Z'], new.target);
    return Reflect.construct(RD, a, new.target);
  }
  SD.prototype = P; SD.UTC = RD.UTC; SD.parse = function (x) { return typeof x === 'string' && LOCAL_ISO.test(x) ? RD.parse(x + 'Z') : RD.parse(x); };
  SD.now = function () { return RD.now() + off; };
  ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds'].forEach(function (k) {
    P['get' + k] = P['getUTC' + k]; if (k !== 'Day') P['set' + k] = P['setUTC' + k];
  });
  P.getTimezoneOffset = function () { return 0; };
  var DZ = 'Africa/Dakar', withZ = function (o) { o = Object.assign({}, o || {}); if (!o.timeZone) o.timeZone = DZ; return o; };
  var tls = P.toLocaleString, tld = P.toLocaleDateString, tlt = P.toLocaleTimeString;
  P.toLocaleString = function (l, o) { return tls.call(this, l, withZ(o)); };
  P.toLocaleDateString = function (l, o) { return tld.call(this, l, withZ(o)); };
  P.toLocaleTimeString = function (l, o) { return tlt.call(this, l, withZ(o)); };
  var DTF = Intl.DateTimeFormat;
  var NDTF = function (l, o) { return new DTF(l, withZ(o)); };
  NDTF.prototype = DTF.prototype; NDTF.supportedLocalesOf = DTF.supportedLocalesOf;
  Intl.DateTimeFormat = NDTF;
  window.Date = SD;
  window.SU_CLOCK = { real: RD, get: function () { return off; }, set: function (ms) { off = ms; try { if (ms) localStorage.setItem('su_skew', String(ms)); else localStorage.removeItem('su_skew'); } catch (e) {} } };
})();
(function () {
  'use strict';

  // ---------- Outils ----------
  var $app = document.getElementById('app');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmt = function (n) { return Math.round(n || 0).toLocaleString('fr-FR').replace(/ | /g, ' '); };
  /* Une quantité : entière comme avant, ou avec ses décimales (203,73 kg vendus « par montant ») au lieu d'être arrondie (« 204 »). */
  var qtyF = function (n) { n = +n || 0; return n === Math.round(n) ? fmt(n) : n.toLocaleString('fr-FR', { maximumFractionDigits: 3 }).replace(/ | /g, ' '); };
  var D_LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' });
  var D_DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Dakar' });
  var D_TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });
  var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  var initials = function (s) { return (s || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || '?'; };
  var validEmail = function (e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); };
  /* Numéro du Sénégal → +221XXXXXXXXX (identifiant de connexion par téléphone). Autre pays : écrire le numéro avec +. */
  var phoneId = function (v) {
    var s = String(v || '').trim(), d = s.replace(/\D/g, '');
    if (/^\+/.test(s)) return d.length >= 8 && d.length <= 15 ? '+' + d : '';
    if (d.length === 9 && /^[37]/.test(d)) return '+221' + d;
    if (d.length === 12 && /^221/.test(d)) return '+' + d;
    if (d.length === 14 && /^00221/.test(d)) return '+' + d.slice(2);
    return '';
  };
  var prettyId = function (id) { var m = /^\+221(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(id || ''); return m ? m[1] + ' ' + m[2] + ' ' + m[3] + ' ' + m[4] : (id || ''); };
  var toDate = function (t) { return t && t.toDate ? t.toDate() : (t instanceof Date ? t : null); };
  var toastT;
  function toast(msg) { var t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 3200); }

  var I = {
    /* Icônes des touches (v510) : une icône par tâche, posée toute seule par iconize(). */
    back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
    check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    edit: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>',
    print: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/></svg>',
    download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>',
    share: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/></svg>',
    send: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3L3 10.5l7 2.5 2.5 7z"/><path d="M10 13l5-5"/></svg>',
    eye: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    undo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6L4 11l5 5"/><path d="M4 11h9a6 6 0 0 1 6 6v2"/></svg>',
    inbox: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 3h6l1-3h5"/></svg>',
    meal: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-3 4-3 7h3v11"/></svg>',
    tag: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg>',
    chart: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    car: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13l2-6h14l2 6v5H3z"/><circle cx="7.5" cy="16" r="1.5"/><circle cx="16.5" cy="16" r="1.5"/></svg>',
    leaf: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19c0-9 5-14 15-14 0 10-5 15-14 15"/><path d="M5 19c3-4 6-7 10-9"/></svg>',
    sprout: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21v-9M12 12c0-4-3-6-8-6 0 4 3 6 8 6zM12 15c0-3 2-5 7-5 0 3-2 5-7 5z"/></svg>',
    drop: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z"/></svg>',
    bank: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/></svg>',
    shop: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/><path d="M10 20v-5h4v5"/></svg>',
    clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    go: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    no: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    phone: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>',
    camera: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    refresh: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/></svg>',
    list: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
    cog: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    cash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>',
    qr: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2"/></svg>',
    cal: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M16 3v4M8 3v4M4 11h16"/></svg>',
    mic: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    sound: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
    cart: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6h15l-2 9H8z"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/></svg>',
    box: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16v13H4z"/><path d="M9 7V4h6v3"/></svg>',
    cube: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 8l-9-5-9 5 9 5z"/><path d="M3 8v8l9 5 9-5V8"/></svg>',
    truck: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 7h13v10H3z"/><path d="M16 10h3l2 3v4h-5"/><circle cx="7" cy="18" r="1.5"/><circle cx="18" cy="18" r="1.5"/></svg>',
    wrench: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 7l3-3 3 3-3 3"/><path d="M4 20l7-7"/><circle cx="12" cy="12" r="3"/></svg>',
    grid: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 4h16v16H4z"/><path d="M4 10h16M10 4v16"/></svg>',
    doc: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 4h11l3 3v13H5z"/><path d="M9 10h6M9 14h6"/></svg>',
    help: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4M12 17h.01"/></svg>',
    close: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    /* Enveloppe ✉️ : le menu « Messages ». */
    chat: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/></svg>',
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

  // ---------- Mise à jour automatique : recharge dès qu'une nouvelle version est publiée ----------
  var APP_V = '1074'; window.SU_V = APP_V;
  /* La nouvelle version se charge à un moment calme : au démarrage, quand le logiciel est en arrière-plan,
     ou après 20 secondes sans toucher l'écran, sans fenêtre ouverte ni case en train d'être remplie.
     Jamais au milieu d'une vente ou d'une saisie. On reste sur la même page (son adresse est gardée). */
  var upTo = null, upT0 = Date.now(), upTouch = Date.now();
  ['touchstart', 'pointerdown', 'keydown', 'wheel'].forEach(function (ev) { window.addEventListener(ev, function () { upTouch = Date.now(); }, { passive: true, capture: true }); });
  function upGo() {
    if (!upTo) return; var u = upTo; upTo = null;
    if (location.search !== '?v=' + u) location.replace(location.pathname + '?v=' + u + location.hash);
    else { var rk = 'su_rl' + u; if (!sessionStorage.getItem(rk)) { sessionStorage.setItem(rk, '1'); location.replace(location.pathname + '?v=' + u + '&r=' + Date.now() + location.hash); } }
  }
  function upCalm() {
    if (!upTo || (window.SU_VOX && window.SU_VOX.busy())) return; /* jamais pendant qu'on enregistre ou qu'on envoie un vocal (v1050) */
    var ae = document.activeElement, busy = document.querySelector('.sheet-bg') || (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) || document.getElementById('suLock');
    if (document.visibilityState === 'hidden' || Date.now() - upT0 < 10000 || (!busy && Date.now() - upTouch > 20000)) upGo();
  }
  /* Mise à jour automatique plus rapide (demande du propriétaire, 12/12/2026 : « les mises à jour doivent être automatiques ») :
     on regarde chaque minute, et aussi dès que le logiciel revient à l'écran ou qu'on change de page ; les fichiers de la nouvelle version
     sont gardés dans l'appareil AVANT de recharger, pour que le rechargement soit instantané. */
  var upLast = 0, upPre = '';
  function upPrefetch(v) {
    if (upPre === v) return Promise.resolve(); upPre = v;
    return fetch('./?pre=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (h) {
      var re = /(?:src|href)="([^"]+\?v=\d+)"/g, m, L = [];
      while ((m = re.exec(h))) if (m[1].indexOf('?v=' + v) > 0) L.push(m[1]);
      return Promise.all(L.map(function (u) { return fetch(u).catch(function () {}); }));
    }).catch(function () {});
  }
  function checkUpdate(soft) {
    if (soft && Date.now() - upLast < 20000) return; upLast = Date.now();
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.v && j.v !== APP_V && upTo !== j.v) { var v = j.v; upPrefetch(v).then(function () { upTo = v; upCalm(); }); }
    }).catch(function () {});
  }
  checkUpdate();
  setInterval(checkUpdate, 60 * 1000);
  setInterval(upCalm, 5000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkUpdate(true); upCalm(); });
  window.addEventListener('focus', function () { checkUpdate(true); });
  window.addEventListener('online', function () { checkUpdate(true); });
  /* Horloge de l'appareil : si elle est fausse de plus de 5 minutes, les heures notées (atelier, ventes) seraient fausses.
     On compare avec l'heure du serveur et on prévient en haut de l'écran. */
  function checkClock() {
    var C = window.SU_CLOCK, RD = C ? C.real : Date, t0 = RD.now();
    fetch('version.json?c=' + t0, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
      var h = r.headers.get('date'); if (!h) return; var srv = RD.parse(h); if (!srv) return;
      var skew = Math.round(srv + 500 - (t0 + (RD.now() - t0) / 2));
      if (C) C.set(Math.abs(skew) >= 60000 ? skew : 0);
      var m = Math.round(Math.abs(skew) / 60000), b = document.getElementById('suClock');
      if (m < 5) { if (b) b.remove(); return; }
      /* Message discret : une fois par session, il disparaît seul après 10 secondes (ne cache jamais les boutons). */
      try { if (sessionStorage.getItem('su_clk')) return; sessionStorage.setItem('su_clk', '1'); } catch (e) {}
      setTimeout(function () { var x = document.getElementById('suClock'); if (x) x.remove(); }, 10000);
      if (!b) { b = document.createElement('div'); b.id = 'suClock'; b.setAttribute('role', 'status'); b.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:10px;z-index:9999;max-width:min(560px,94vw);background:#f9dcdb;color:#5f1210;border:1px solid #efaaa8;border-radius:10px;font-size:13px;line-height:1.35;padding:7px 12px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.12);cursor:pointer'; b.title = 'Toucher pour fermer'; b.onclick = function () { b.remove(); }; document.body.appendChild(b); }
      var txt = m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min';
      b.textContent = 'L\'horloge de cet appareil est fausse (' + txt + (skew > 0 ? ' de retard' : ' d\'avance') + ') : le logiciel utilise l\'heure exacte de Dakar. Vous pouvez quand même régler l\'appareil sur « heure automatique ».';
    }).catch(function () {});
  }
  checkClock();
  /* Pièces vendues ces 6 derniers mois (nouveau logiciel + copie de l'ancien) : seules elles déclenchent les alertes « à commander ».
     Les vieilles pièces jamais redemandées restent dans le stock mais n'encombrent plus les alertes. Calcul une fois par jour, gardé sur l'appareil. */
  (function () {
    var KEEP = 183 * 864e5, R = null, busy = null;
    try { var c = JSON.parse(localStorage.getItem('su_recent') || 'null'); if (c && c.codes) R = c; } catch (e) {}
    var codeOf = function (id) { return String(id || '').replace(/^sa-/, '').split(' ')[0].trim().toUpperCase(); };
    window.SU_IS_RECENT = function (p) {
      if (p && !(+p.price > 0) && !(+p.promo > 0) && !p.own) return false; /* sans prix, pas d'alerte (demande du propriétaire, 10/12/2026) */
      if (!R || !p) return true; /* pas encore calculé : on ne cache rien */
      if (!p.src && p.createdAt && p.createdAt > Date.now() - KEEP) return true; /* pièce créée dans le nouveau logiciel récemment (pas une pièce reprise de l'ancien) */
      var set = R.set || (R.set = {}); if (!R.ready) { R.codes.forEach(function (c) { set[c] = 1; }); R.ready = 1; }
      return !!(set[codeOf(p.id)] || (p.ref && set[String(p.ref).trim().toUpperCase()]));
    };
    window.SU_RECENT = function () {
      var day = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
      if (R && R.day === day) return Promise.resolve(R);
      if (busy) return busy;
      var db = window.firebase && firebase.firestore && firebase.firestore(); if (!db) return Promise.resolve(R);
      var since = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(Date.now() - KEEP)), codes = {}, months = [];
      for (var m = new Date(Date.now() - KEEP); m <= new Date(); m.setUTCMonth(m.getUTCMonth() + 1, 1)) months.push(m.toISOString().slice(0, 7));
      var add = function (c) { c = String(c || '').trim().toUpperCase(); if (c) codes[c] = 1; };
      var news = db.collection('sales').where('day', '>=', since).get().then(function (q) { q.forEach(function (d) { var x = d.data(); if (x.status === 'annulee') return; (x.items || []).forEach(function (i) { if (i.pid) add(codeOf(i.pid)); if (i.ref) add(i.ref); }); }); });
      var olds = Promise.all(months.map(function (ym) { return db.collection('ownerData').doc('old-sales-' + ym).get().then(function (d) { (d.exists ? d.data().list || [] : []).forEach(function (x) { if (String(x.date || '').slice(0, 10) < since) return; (x.L || []).forEach(function (l) { add(l.code); }); }); }).catch(function () {}); }));
      busy = Promise.all([news, olds]).then(function () {
        R = { day: day, codes: Object.keys(codes) }; busy = null;
        try { localStorage.setItem('su_recent', JSON.stringify(R)); } catch (e) {}
        return R;
      }).catch(function () { busy = null; return R; });
      return busy;
    };
    setTimeout(function () { if (window.SU && window.SU.S && window.SU.S.email) window.SU_RECENT(); }, 4000);
  })();
  setInterval(checkClock, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkUpdate(); });

  // ---------- Firebase ----------
  if (!window.firebase || !window.SU_FIREBASE) { $app.innerHTML = '<div class="empty">Connexion au serveur impossible. Vérifiez internet puis rechargez la page.</div>'; return; }
  firebase.initializeApp(window.SU_FIREBASE);
  var auth = firebase.auth();
  var db = firebase.firestore();
  /* Lecture seule (case « Lecture seule » du chef d'entreprise) : tout voir, ne rien changer.
     Seuls les échanges avec le gérant et le journal de connexion s'écrivent. La base refuse aussi le reste. */
  (function () {
    var F = firebase.firestore, OK = { echanges: 1, journal: 1, agroView: 1 }; /* agroView : comptes agro rangés tout seuls par le tableau de bord (la base le permet) ; avant, « Lecture seule » s'affichait sans rien toucher (v813) */
    /* « Lecture + Agro » (demande du propriétaire, 06/12/2026, pour son compte mbow72816@gmail.com) : tout voir, et tout faire côté agro.
       Seules les écritures de l'agro passent (ventes, récoltes, pertes, stock, clients, commandes agro) ; la base refuse le reste. */
    var AGRO_W = { cultures: 1, stockMoves: 1, products: 1, sales: 1, clients: 1, counters: 1, orders: 1, expenses: 1, payments: 1 }; /* paiements : seulement ceux de l'agro (la base le vérifie) */ /* dépenses : seulement Saloum Agro (la base le vérifie) */
    /* « Lecture + Atelier » (demande du propriétaire, 07/12/2026, pour Ablaye) : tout voir, et tout faire côté atelier : fiche de réception, rendez-vous,
       devis, facture et son paiement, bon de sortie, intervenants. L'argent qu'il encaisse va dans son compte de versement (js/caisses.js). */
    var ATEL_W = { repairs: 1, appointments: 1, quotes: 1, jobs: 1, vehicles: 1, sales: 1, payments: 1, stockMoves: 1, products: 1, clients: 1, counters: 1, labor: 1, notifications: 1 };
    var ro = function (ref) { var S2 = window.SU && window.SU.S; if (!S2 || !S2.ro) return false; return !((S2.agroRw && (!ref || AGRO_W[top(ref)])) || (S2.atRw && (!ref || ATEL_W[top(ref)]))); };
    var no = function () { try { window.SU.toast('Lecture seule : demandez à Mandiaye de le faire'); } catch (e) {} var e = new Error('lecture seule'); e.code = 'lecture-seule'; return Promise.reject(e); };
    var top = function (ref) { var p = String(ref.path || ''); return p.split('/')[0]; };
    var self = function (ref) { return top(ref) === 'staff' && window.SU && ref.id === window.SU.S.email; };
    /* Mon espace privé : son propriétaire y écrit, même avec un compte en lecture (la base n'ouvre `prive` qu'à son compte). Avant, « Le client a payé », « Enregistrer » d'un robinet,
       « + Ajouter », « Prix de l'eau » et « Retirer » étaient refusés ici (« Lecture seule ») ; seul « Faire le relevé » passait (v954). */
    var mine = function (ref) { return top(ref) === 'prive' && !!(window.SU_PRIVE && window.SU_PRIVE.ok && window.SU_PRIVE.ok()); };
    ['set', 'update', 'delete'].forEach(function (m) { var f = F.DocumentReference.prototype[m]; F.DocumentReference.prototype[m] = function () { if (ro(this) && !OK[top(this)] && !self(this) && !mine(this)) return no(); return f.apply(this, arguments); }; });
    var add = F.CollectionReference.prototype.add; F.CollectionReference.prototype.add = function () { if (ro(this) && !OK[top(this)] && !mine(this)) return no(); return add.apply(this, arguments); };
    var cm = F.WriteBatch.prototype.commit; F.WriteBatch.prototype.commit = function () { if (ro()) return no(); return cm.apply(this, arguments); };
    var rt = F.Firestore.prototype.runTransaction; F.Firestore.prototype.runTransaction = function () { if (ro()) return no(); return rt.apply(this, arguments); };
  })();
  // Hors ligne : les données restent disponibles et les changements partent au retour du réseau.
  db.enablePersistence({ synchronizeTabs: true }).catch(function () {});
  var TS = firebase.firestore.FieldValue.serverTimestamp;

  /* ===== RÉSISTANCE ET FLUIDITÉ (règle permanente : ne pas enlever) ===== */
  /* 1. Les grandes listes (clients, véhicules, paiements…) sont chargées UNE fois pour tout le logiciel et gardées à jour.
        Une page qui en a besoin les reçoit tout de suite : passer d'une page à l'autre est immédiat. */
  var LIVE = {};
  function live(key, mk) {
    return { onSnapshot: function (cb, err) {
      var L = LIVE[key];
      if (!L) {
        L = LIVE[key] = { cbs: [], snap: null };
        L.un = (mk ? mk() : db.collection(key)).onSnapshot(function (q) { L.snap = q; L.cbs.slice().forEach(function (o) { try { o.cb(q); } catch (e) { reportErr(e); } }); },
          function (e) { L.cbs.slice().forEach(function (o) { if (o.err) try { o.err(e); } catch (x) {} }); try { L.un(); } catch (x) {} if (LIVE[key] === L) delete LIVE[key]; });
        S.unsub.push(function () { try { L.un(); } catch (x) {} if (LIVE[key] === L) delete LIVE[key]; });
      }
      var o = { cb: cb, err: err }; L.cbs.push(o);
      if (L.snap) setTimeout(function () { if (L.cbs.indexOf(o) >= 0) try { cb(L.snap); } catch (e) { reportErr(e); } }, 0);
      return function () { var i = L.cbs.indexOf(o); if (i >= 0) L.cbs.splice(i, 1); };
    } };
  }
  /* 1 bis. Lecture rapide (demande du propriétaire, 12/12/2026 : « le logiciel est trop lent ») : on montre tout de suite la copie gardée
     dans l'appareil, puis on demande au serveur ; s'il a du nouveau, onFresh(snap) redessine la page avec les bons chiffres. */
  function fastGet(q, onFresh) {
    if (!q || !q.firestore || typeof q.onSnapshot !== 'function') return q.get(); /* seulement une vraie requête Firestore (pas SU_DATA ni live()) */
    var isDoc = typeof q.where !== 'function';
    return new Promise(function (ok, ko) {
      var first = null, un = null, done = false, changed = false;
      var stop = function () { if (un) { try { un(); } catch (e) {} un = null; } };
      var sig = function (s) { return s && s.exists ? JSON.stringify(s.data()) : ''; };
      try {
        un = q.onSnapshot({ includeMetadataChanges: true }, function (s) {
          if (!done) { done = true; first = s; ok(s); if (!s.metadata.fromCache) setTimeout(stop, 0); return; }
          if (!isDoc && s.docChanges().length) changed = true;
          if (s.metadata.fromCache) return;
          setTimeout(stop, 0);
          if (isDoc ? sig(s) !== sig(first) : changed) { if (onFresh) try { onFresh(s); } catch (e) { reportErr(e); } }
        }, function () { stop(); if (!done) { done = true; q.get().then(ok, ko); } });
      } catch (e) { done = true; q.get().then(ok, ko); }
      setTimeout(stop, 60000);
    });
  }
  /* 1 ter. Tout à jour tout de suite, sur tous les appareils (demande du propriétaire, 19/12/2026 : « quand Elhadji fait une modification ou une annulation
     d'une vente, la mise à jour doit être rapide, automatique, instantanée », puis « quoi qu'il fasse, la mise à jour doit être immédiate », v887) :
     une seule écoute pour tout le logiciel des ventes, des paiements, des dépenses et des chargements / cultures (responsable agro : seulement ce qu'il a le droit
     de lire). Dès qu'une de ces pièces est ajoutée, modifiée ou annulée, sur cet appareil ou ailleurs (logiciel, WhatsApp, relais), la copie de l'appareil est
     déjà à jour et l'événement « su-facture » prévient les pages ouvertes, qui se redessinent sans « Chargement… » (Toutes les ventes, tableau de bord,
     Saloum Agro, Comptes de caisse, Dépenses, Chargements…). Une écoute refusée par la base est laissée de côté jusqu'à la prochaine connexion. */
  var SW = null, SWT = 0;
  function liveTell(coll) { clearTimeout(SWT); SWT = setTimeout(function () { try { window.dispatchEvent(new CustomEvent('su-facture', { detail: { live: true, coll: coll } })); } catch (e) {} }, 400); }
  function salesWatch() {
    if (SW || !S.email || !S.staff && !S.owner) return;
    var ag = agroOnly(), C = db.collection.bind(db);
    var Q = ag ? [['sales', C('sales').where('act', '==', 'agro')], ['payments', C('payments').where('act', '==', 'agro')], ['expenses', C('expenses').where('act', 'in', ['agro', 'suns'])], ['cultures', C('cultures')]]
      : [['sales', C('sales').where('day', '>=', '2020-01-01')], ['payments', C('payments')], ['expenses', C('expenses')], ['returns', C('returns')], ['cultures', C('cultures')]];
    SW = [];
    Q.forEach(function (x) {
      var first = true, un = null;
      try {
        un = x[1].onSnapshot(function (s) { if (first) { first = false; return; } if (s.docChanges().length) liveTell(x[0]); }, function () { try { if (un) un(); } catch (e) {} });
        SW.push(un);
      } catch (e) {}
    });
    S.unsub.push(function () { (SW || []).forEach(function (u) { try { u(); } catch (e) {} }); SW = null; });
  }
  /* Les pages qui calculent tout en une fois (Comptes de caisse, Rapports, Comptabilité) se refont toutes seules, à la même hauteur ;
     jamais pendant qu'une fenêtre est ouverte ou qu'on écrit : on attend, puis on les refait. */
  var LRD = { caisses: 1, rapports: 1, compta: 1 }, LRT = 0;
  window.addEventListener('su-facture', function () {
    var go = function () {
      var id = S.route; if (!LRD[id] || !window.SU_VIEWS || typeof window.SU_VIEWS[id] !== 'function') return;
      var ae = document.activeElement;
      if (document.querySelector('.sheet-bg') || ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) { clearTimeout(LRT); LRT = setTimeout(go, 2000); return; }
      var nav0 = S.nav, y = window.scrollY, arg = decodeURIComponent((location.hash.replace(/^#\/?/, '') || '').split('?')[0].split('/').slice(1).join('/'));
      try { clearViewSubs(); S.back = true; window.SU_VIEWS[id](arg); } catch (e) { reportErr(e); }
      [60, 400].forEach(function (t) { setTimeout(function () { if (S.nav === nav0 && Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y); }, t); });
    };
    clearTimeout(LRT); LRT = setTimeout(go, 600);
  });
  /* 2. Une erreur ne casse jamais le logiciel : on la note (dans ce téléphone), on prévient gentiment, et on continue. */
  var errT = 0;
  function reportErr(e) {
    try {
      var m = String((e && (e.message || e.reason && e.reason.message || e.reason)) || e || 'erreur').slice(0, 300);
      /* Compte en lecture : le message « Lecture seule : demandez à Mandiaye de le faire » vient d'être montré ; ce n'est pas une erreur du logiciel
         (vérification du 20/12/2026, v946 : sur une touche sans suite prévue, ex. Rendez-vous › « Liste d'attente », « Petit souci… » le remplaçait aussitôt). */
      if ((e && e.code === 'lecture-seule') || m === 'lecture seule') return;
      if (/ResizeObserver|Script error|cancelled|aborted|NotAllowedError|network|offline|Failed to fetch|Load failed/i.test(m)) return;
      var L = []; try { L = JSON.parse(localStorage.getItem('su_err') || '[]'); } catch (x) {}
      L.push({ t: Date.now(), m: m, p: location.hash, v: window.SU_V || '' }); while (L.length > 40) L.shift();
      localStorage.setItem('su_err', JSON.stringify(L));
      if (window.console) console.error(e);
      /* Une page quittée qui finit de se dessiner (élément disparu) : sans gravité, on n'embête personne. */
      if (/of null \(|of undefined \(/.test(m) && Date.now() - (route.at || 0) < 6000) return;
      if (Date.now() - errT > 8000) { errT = Date.now(); if (document.getElementById('toast')) toast('Petit souci, le logiciel continue. Si ça bloque, réessayez.'); }
    } catch (x) {}
  }
  window.addEventListener('error', function (ev) { reportErr(ev.error || ev.message); });
  window.addEventListener('unhandledrejection', function (ev) { reportErr(ev.reason); });
  /* 3. Double appui : deux appuis rapides sur le même bouton ne font qu'UNE action (pas de vente ni de paiement en double). */
  var lastBtn = null, lastBtnT = 0;
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('button, .btn, [role="button"]'); if (!b) return;
    /* Une touche-étiquette (« Prendre ou choisir », « Ajouter un PDF ou une photo ») renvoie elle-même l'appui à sa case cachée : ce 2e appui n'est pas un double appui, sinon la photo ne s'ouvre jamais. */
    if (b.tagName === 'LABEL' && e.target !== b && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (b.disabled) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    var now = Date.now();
    if (b === lastBtn && now - lastBtnT < 900 && !b.classList.contains('chip') && !b.closest('.seg') && !b.matches('[data-m],[data-p],[data-add],[data-inc],[data-dec],.tile-add,.tile,.pk-row,.tv-row') && !/plus|moins|[+−-]$/i.test(b.textContent.trim())) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    lastBtn = b; lastBtnT = now;
  }, true);
  /* 4. Recherche fluide : on attend une fraction de seconde après la dernière lettre au lieu de tout recalculer à chaque touche. */
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t || t.tagName !== 'INPUT' || e.suLate) return;
    if (!(t.type === 'search' || /cherch|nom ou|plaque|r[ée]f[ée]rence|nom,|code-barres/i.test(t.placeholder || ''))) return;
    e.stopImmediatePropagation();
    clearTimeout(t.__suT); t.__suT = setTimeout(function () { var ev = new Event('input', { bubbles: true }); ev.suLate = true; t.dispatchEvent(ev); }, 170);
  }, true);

  var OWNERS = window.SU_OWNERS || {};
  var ROLES = window.SU_ROLES || {};
  var S = { user: null, email: '', tag: '', owner: false, staff: null, unsub: [], route: '', journalFilter: 'tout', teamQuery: '' };

  /* Les règles Firestore n'acceptent que ces rubriques : les autres noms sont rangés dans la bonne (sinon la ligne du journal est refusée et perdue). */
  var LOG_T = { ventes: 'vente', devis: 'vente', client: 'vente', relance: 'argent', compta: 'argent', parametres: 'reglage' };
  function log(type, text, extra) {
    type = LOG_T[type] || type;
    var d = { type: type, text: String(text).slice(0, 300), by: S.email, byName: myName(), at: TS() };
    if (extra) d.extra = extra;
    return db.collection('journal').add(d).catch(function (e) { console.warn('journal', e); });
  }
  function myName() {
    if (S.owner && OWNERS[S.email]) return OWNERS[S.email].name;
    return (S.staff && S.staff.name) || (S.user && S.user.displayName) || S.email;
  }
  /* Le rôle de la personne, ou ce que le gérant a coché pour un chef d'entreprise. */
  function roleIn(list) {
    if (S.owner) return true; if (!S.staff) return false;
    if (list.indexOf(S.staff.role) >= 0) return true;
    return S.staff.role === 'direction' && (S.staff.perms || []).some(function (p) { return list.indexOf(p) >= 0; });
  }
  /* Responsable agro (rôle « agro ») : il voit tout l'agro et rien d'autre (demande du propriétaire, 08/12/2026). */
  function agroOnly() { return !S.owner && !!S.staff && S.staff.role === 'agro'; }
  function hasPerm(p) { return S.owner || (S.staff && S.staff.role === 'direction' && (S.staff.perms || []).indexOf(p) >= 0); }
  function roleLabel() { if (S.staff && S.staff.title && !OWNERS[S.email]) return S.staff.title; return S.owner ? (OWNERS[S.email] ? OWNERS[S.email].title : 'Chef d\'entreprise') : (ROLES[S.staff && S.staff.role] || {}).label || ''; }
  function clearSubs() { S.unsub.forEach(function (u) { try { u(); } catch (e) {} }); S.unsub = []; }

  // ---------- Connexion ----------
  function renderLogin(msg) {
    clearSubs();
    $app.innerHTML =
      '<div class="login"><img class="logo" src="img/logo-su.png" alt="Logo SU">' +
      '<div class="login-card"><h1>Connexion à Gestion SU</h1>' +
      '<p>Ventes, stock, atelier et comptabilité au même endroit. Entrez avec le numéro de téléphone (ou le compte Google) que le gérant a invité.</p>' +
      (msg ? '<div class="note" style="background:var(--orange-clair);color:var(--orange)">' + I.lock + '<span>' + msg + '</span></div>' : '') +
      '<div class="ph-login"><label class="field"><span>Avec mon numéro de téléphone</span><input class="input" id="phN" type="tel" inputmode="tel" autocomplete="tel" placeholder="77 123 45 67"></label>' +
      '<button class="btn full" id="phGo">Recevoir le code par SMS</button>' +
      '<div id="phC" hidden><label class="field"><span>Code reçu par SMS</span><input class="input" id="phK" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 chiffres"></label><button class="btn full" id="phOk">Entrer</button><button class="btn ghost full" id="phBack" type="button">Changer de numéro</button></div>' +
      '<div id="phE" class="small" style="color:var(--orange)" hidden></div><div id="phCap"></div></div>' +
      '<div class="login-or"><span>ou</span></div>' +
      '<button class="btn-google" id="gBtn">' + I.google + 'Continuer avec Google</button>' +
      '<div class="note">' + I.lock + '<span>Seules les personnes invitées par le gérant peuvent entrer. Chacun voit uniquement ce qui concerne sa tâche.</span></div></div>' +
      '<div class="login-foot">' + esc(SU_COMPANY.name) + ' · ' + esc(SU_COMPANY.motto) + '<br>Accès refusé ? Demandez une invitation à ' + esc(SU_COMPANY.manager) + ', gérant.</div></div>';
    document.getElementById('gBtn').onclick = signIn;
    phoneLogin();
  }
  /* Connexion par téléphone : un code par SMS (Firebase). Le code n'est demandé qu'à la première connexion sur l'appareil. */
  var phConf = null, phCap = null;
  function phoneLogin() {
    var $ = function (i) { return document.getElementById(i); }, err = function (m) { $('phE').innerHTML = m || ''; $('phE').hidden = !m; };
    auth.languageCode = 'fr';
    $('phGo').onclick = function () {
      var id = phoneId($('phN').value); if (!id) return err('Écrivez votre numéro, par exemple 77 123 45 67.');
      var b = this; b.disabled = true; b.textContent = 'Envoi du code…'; err('');
      try { if (phCap) phCap.clear(); } catch (e) {}
      $('phCap').innerHTML = '<div id="phCapIn"></div>';
      phCap = new firebase.auth.RecaptchaVerifier('phCapIn', { size: 'invisible' });
      try { localStorage.setItem('su_login', '1'); } catch (e) {}
      auth.signInWithPhoneNumber(id, phCap).then(function (c) {
        phConf = c; $('phC').hidden = false; $('phGo').hidden = true; $('phN').disabled = true; $('phK').focus();
      }).catch(function (e) {
        b.disabled = false; b.textContent = 'Recevoir le code par SMS';
        var c = e && e.code || '';
        err(c === 'auth/invalid-phone-number' ? 'Ce numéro n\'est pas valable.' : c === 'auth/too-many-requests' ? 'Trop d\'essais. Réessayez plus tard.' : c === 'auth/quota-exceeded' ? 'Plus de SMS disponibles aujourd\'hui. Réessayez demain ou entrez avec Google.' : 'Envoi impossible (' + esc(c || 'erreur') + ').');
      });
    };
    $('phOk').onclick = function () {
      var k = $('phK').value.replace(/\D/g, ''); if (k.length !== 6 || !phConf) return err('Écrivez les 6 chiffres reçus par SMS.');
      var b = this; b.disabled = true; err('');
      phConf.confirm(k).catch(function (e) { b.disabled = false; err(e && e.code === 'auth/invalid-verification-code' ? 'Code faux. Vérifiez le SMS.' : e && e.code === 'auth/code-expired' ? 'Code expiré. Changez de numéro puis redemandez un code.' : 'Connexion impossible (' + esc(e && e.code || 'erreur') + ').'); });
    };
    $('phBack').onclick = function () { phConf = null; $('phC').hidden = true; $('phGo').hidden = false; $('phGo').disabled = false; $('phGo').textContent = 'Recevoir le code par SMS'; $('phN').disabled = false; $('phK').value = ''; err(''); };
    $('phN').onkeydown = function (e) { if (e.key === 'Enter') $('phGo').click(); };
    $('phK').onkeydown = function (e) { if (e.key === 'Enter') $('phOk').click(); };
  }
  function signIn() {
    var p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    try { localStorage.setItem('su_login', '1'); } catch (e) {}
    auth.signInWithPopup(p).catch(function (e) {
      if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) return auth.signInWithRedirect(p);
      if (e && e.code === 'auth/popup-closed-by-user') return;
      renderLogin('Connexion impossible (' + esc(e && e.code || 'erreur') + '). Réessayez.');
    });
  }
  function signOut(msg) { if (window.SU_LOCK) window.SU_LOCK.stop(); clearSubs(); auth.signOut().then(function () { renderLogin(msg); }); }

  auth.getRedirectResult().catch(function () {});
  auth.onAuthStateChanged(function (u) {
    clearSubs();
    if (!u) { S.user = null; return renderLogin(); }
    S.user = u; S.email = (u.email || u.phoneNumber || '').toLowerCase(); S.tag = 'u-' + String(u.uid || '').slice(0, 28); /* code anonyme de la personne : écrit dans les fiches publiques (produits, boutique) à la place de son e-mail */ S.owner = !!OWNERS[S.email]; S.manager = S.owner; S.staff = null;
    /* Changement de compte sans recharger la page (13/12/2026 : après le compte de Cheikh, le compte de l'entreprise restait « lecture + agro » : Nouvelle vente sans véhicule et seulement Saloum Agro) :
       les droits du compte d'avant sont toujours effacés. */
    S.ro = false; S.agroRw = false; S.atRw = false; S.staffJ = ''; S.wifiTry = 0; S.wifiBusy = 0; clearTimeout(S.wifiT); S.wifiT = 0; document.body.classList.remove('su-ro', 'su-sell');
    /* Un autre compte dans la même page : on recharge, pour que rien du compte d'avant (listes, droits, pages gardées) ne reste. */
    if (S.lastUid && S.lastUid !== u.uid) { location.reload(); return; } S.lastUid = u.uid;
    if (u.email && !u.emailVerified) return signOut('Ce compte Google n\'est pas vérifié.');
    if (!S.email) return signOut('Connexion impossible.');
    keepLogin();
    if (S.owner) { firstLogin(); applyContact(); return startApp(); }
    // Personnel : la fiche doit exister et être active. On l'écoute : un retrait coupe l'accès tout de suite.
    var first = true;
    var un = db.collection('staff').doc(S.email).onSnapshot({ includeMetadataChanges: true }, function (snap) {
      var d = snap.exists ? snap.data() : null;
      /* Fiche absente ou retirée dans la copie gardée sur l'appareil : on attend la réponse du serveur avant de fermer (le 09/12/2026, Elhadji restait refusé après la remise de son accès). */
      if ((!d || d.active !== true) && snap.metadata && snap.metadata.fromCache) {
        /* Vendeur Wi-Fi (connexion par numéro) sans réseau au démarrage : déjà accepté sur cet appareil, il entre au bout de 8 secondes au lieu d'attendre sans fin (v836). */
        if (first && !S.wifiTry && !S.wifiT && /^\+/.test(S.email) && wfKnown()) S.wifiT = setTimeout(function () { S.wifiT = 0; if (first && !S.staff && !S.wifiTry) { S.wifiTry = 1; wifiOnly('L\'adresse ' + esc(S.email) + ' n\'a pas été invitée, ou son accès a été retiré.'); } }, 8000);
        return;
      }
      var dj = JSON.stringify(d || null); if (!first && dj === S.staffJ) return; S.staffJ = dj; /* seul l'état « serveur / appareil » a changé : rien à refaire */
      /* Vendeur Wi-Fi en cours de vérification (wifiOnly) : on attend sa réponse ; avant, une 2e réponse de la base pendant ce temps le déconnectait (v836). */
      if (S.wifiOnly || (S.wifiBusy && (!d || d.active !== true))) return;
      if (!d || d.active !== true) {
        /* Vendeur de tickets Wi-Fi sans fiche du personnel (connexion avec son numéro, demande du propriétaire, 10/12/2026) : seulement la page Tickets Wi-Fi. */
        if (first && !S.wifiTry) { S.wifiTry = 1; return wifiOnly('L\'adresse ' + esc(S.email) + ' n\'a pas été invitée, ou son accès a été retiré.'); }
        return signOut(first ? 'L\'adresse ' + esc(S.email) + ' n\'a pas été invitée, ou son accès a été retiré.' : 'Votre accès a été retiré par le gérant.');
      }
      var wasNull = !S.staff; S.staff = d; applyContact();
      /* Chef d'entreprise (ex. le grand frère) : mêmes droits que le gérant, sauf l'équipe et les paramètres. */
      S.ro = d.role === 'direction' && (d.perms || []).indexOf('lecture') >= 0;
      S.owner = (d.role === 'direction' && (d.perms || []).indexOf('patron') >= 0) || S.ro; /* lecture seule : voit tout comme le gérant */
      S.agroRw = S.ro && (d.perms || []).indexOf('agro') >= 0; /* lecture + agro : tout voir, tout faire côté agro */
      S.atRw = S.ro && (d.perms || []).indexOf('atelier') >= 0; /* lecture + atelier : tout voir, tout faire côté atelier */
      document.body.classList.toggle('su-ro', S.ro);
      /* La Caisse pour tous les responsables (demande du propriétaire, 12/12/2026 : « la caisse doit s'afficher pour tout le monde, pour qu'on puisse vendre les produits agro ») :
         en lecture + agro, la touche Caisse reste ; on n'y vend que l'agro (canSell() de caisse.js). Pas pour Ablaye (lecture + atelier) : il voit l'agro en lecture seulement
         (demande du propriétaire, 12/12/2026 : « les ventes ne le concernent pas »). */
      document.body.classList.toggle('su-sell', !!S.agroRw);
      if (first) { first = false; firstLogin(); startApp(); }
      else if (!wasNull) route();
    }, function () { if (S.wifiOnly || S.wifiBusy) return; if (!S.wifiTry) { S.wifiTry = 1; return wifiOnly('Accès refusé. Demandez une invitation au gérant.'); } signOut('Accès refusé. Demandez une invitation au gérant.'); });
    S.unsub.push(un);
  });
  /* Vendeur de tickets Wi-Fi seulement : le relais dit s'il est dans la liste des vendeurs (/wf/info). Oui : il n'a que la page Tickets Wi-Fi.
     Retiré de la liste par le responsable : il est déconnecté à sa prochaine ouverture (et la page le vérifie toutes les 30 secondes, js/wifi.js). */
  /* La connexion tient (le propriétaire, 16/12/2026, photo du téléphone de Fatima revenu à « Connexion à Gestion SU » : « la connexion doit être solide », v836) :
     avant, la moindre coupure d'Internet ou un relais lent au démarrage la déconnectait, et il fallait un nouveau code SMS. Maintenant seul un « non » clair
     du relais (ok: false), redemandé une 2e fois 4 secondes après, déconnecte. Pas de réseau, relais lent ou en panne : un vendeur déjà accepté sur cet appareil
     (su_wf_ok_<compte>) entre quand même ; sinon trois essais, puis « Réessayer », toujours connecté (pas de nouveau code). */
  function wfKnown() { try { var o = JSON.parse(localStorage.getItem('su_wf_ok_' + S.email) || 'null'); return !!(o && o.ok); } catch (e) { return false; } }
  function wifiOnly(msg) {
    if (S.wifiBusy) return; S.wifiBusy = 1;
    var uid = S.user && S.user.uid, key = 'su_wf_ok_' + S.email, n = 0, w = 0, no1 = 0;
    var stale = function () { return !S.user || S.user.uid !== uid || S.wifiOnly || !!(S.staff && S.staff.role !== 'wifi'); };
    var go = function () {
      S.wifiBusy = 0; S.wifiOnly = true; S.staff = { role: 'wifi', active: true, name: S.user.displayName || '' }; S.manager = false; S.owner = false;
      document.body.classList.add('su-wifi-only'); location.hash = '#/wifi'; startApp();
    };
    var wait = function () {
      $app.innerHTML = '<div class="login"><img class="logo" src="img/logo-su.png" alt="Logo SU"><div class="login-card"><h1>Pas de connexion au serveur</h1>' +
        '<p>Vérifiez Internet, puis touchez « Réessayer ». Vous restez connecté : pas besoin d\'un nouveau code SMS.</p>' +
        '<button class="btn full" id="wfRe">Réessayer</button><button class="btn ghost full" id="wfOut" type="button">Entrer avec un autre compte</button></div></div>';
      document.getElementById('wfRe').onclick = function () { this.disabled = true; this.textContent = 'Connexion…'; n = 0; ask(); };
      document.getElementById('wfOut').onclick = function () { S.wifiBusy = 0; signOut(); };
    };
    var ask = function () {
      if (stale()) { S.wifiBusy = 0; return; }
      if (!window.SU_CLIENTS || !SU_CLIENTS.waCall) { if (++w < 60) return setTimeout(ask, 200); return wfKnown() ? go() : wait(); }
      SU_CLIENTS.waCall('/wf/info').then(function (j) {
        if (stale()) return;
        if (j && j.ok) { try { localStorage.setItem(key, JSON.stringify({ ok: true, at: Date.now() })); } catch (e) {} return go(); }
        if (!no1++) return setTimeout(ask, 4000);
        S.wifiBusy = 0; try { localStorage.setItem(key, JSON.stringify({ ok: false, at: Date.now() })); } catch (e) {} signOut(msg);
      }).catch(function () { if (stale()) return; if (wfKnown()) return go(); if (++n < 3) return setTimeout(ask, 2000 * n); wait(); });
    };
    ask();
  }
  /* Un « non » du relais pendant le travail (js/wifi.js, toutes les 30 secondes) : redemandé une fois, 4 secondes après, avant de déconnecter (v836).
     Une coupure d'Internet ne déconnecte jamais. Avec un message : tout de suite. */
  window.SU_WIFI_OUT = function (m) {
    if (m) return signOut(m);
    if (S.wifiOut) return; S.wifiOut = 1;
    setTimeout(function () {
      if (!window.SU_CLIENTS || !SU_CLIENTS.waCall) { S.wifiOut = 0; return; }
      SU_CLIENTS.waCall('/wf/info').then(function (j) { S.wifiOut = 0; if (j && j.ok) return; try { localStorage.setItem('su_wf_ok_' + S.email, JSON.stringify({ ok: false, at: Date.now() })); } catch (e) {} signOut('Votre accès à la vente des tickets Wi-Fi a été retiré.'); }, function () { S.wifiOut = 0; });
    }, 4000);
  };
  /* Connexion gardée sur le téléphone : on demande au navigateur de ne pas effacer les données du logiciel quand la mémoire du téléphone est pleine
     (sinon la connexion part avec elles et il faut un nouveau code SMS). Le navigateur décide seul, sans rien demander (pas sur Firefox, qui poserait une question). */
  function keepLogin() { try { if (S.keepAsk || /Firefox/i.test(navigator.userAgent) || !navigator.storage || !navigator.storage.persist) return; S.keepAsk = 1; navigator.storage.persisted().then(function (p) { if (!p) return navigator.storage.persist(); }).catch(function () {}); } catch (e) {} }
  function firstLogin() {
    var pending = false; try { pending = localStorage.getItem('su_login') === '1'; localStorage.removeItem('su_login'); } catch (e) {}
    if (pending) log('connexion', myName() + ' s\'est connecté');
    /* Verrouillage de l'écran après 30 minutes sans activité (js/verrou.js). */
    if (window.SU_LOCK) window.SU_LOCK.start();
    if (window.SU_PUSH) setTimeout(function () { window.SU_PUSH.ensure(); }, 3000);
    if (!S.manager && S.staff && S.staff.status !== 'actif' && window.SU_PUSH) setTimeout(function () { window.SU_PUSH.welcome(); }, 1500);
    if (!S.manager && S.staff) {
      var up = { lastSeen: TS() };
      if (S.staff.status !== 'actif') up.status = 'actif';
      if (!S.staff.name && S.user.displayName) up.name = String(S.user.displayName).slice(0, 80);
      db.collection('staff').doc(S.email).update(up).catch(function () {});
    }
  }

  // ---------- Coque (style tableau de bord) ----------
  var SOON = { caisse: 'Caisse et ventes', clients: 'Clients', stock: 'Produits', achats: 'Achats et fournisseurs', atelier: 'Atelier', compta: 'Comptabilité' };
  var MENU_ROLES = {
    /* Chacun ne voit que son travail (voir aussi les règles de la base, qui bloquent la même chose). */
    caisse: ['vendeur', 'agro', 'comptable'], commandes: ['agro', 'comptable'], livraisons: ['livreur'], clients: ['comptable'],
    stock: ['magasinier', 'agro', 'comptable'], entrepots: ['magasinier', 'comptable', 'vendeur'], rayons: ['magasinier', 'comptable', 'vendeur'], agro: ['agro', 'comptable'], achats: ['comptable'], depenses: ['comptable'],
    services: ['comptable'], parking: ['comptable'], atelier: ['atelier', 'ouvrier', 'comptable'], revente: ['atelier', 'comptable'], patrimoine: ['patron'], achatsent: ['comptable'], compta: ['comptable'], ancien: ['chiffres'], ventes: ['chiffres'], ajustements: ['chiffres'], devis: ['comptable'], caisses: ['comptable'], tva: ['comptable'], rapports: ['comptable'],
    alertes: ['magasinier', 'atelier', 'comptable', 'agro'], production: ['agro', 'comptable'], chargements: ['agro', 'comptable'], cultures: ['agro', 'comptable'], prix: ['comptable'], vin: ['atelier', 'magasinier', 'vendeur', 'comptable'], documents: ['comptable', 'atelier']
  };
  /* Pages ordinaires ouvertes au responsable agro : la même page que le gérant, avec seulement les chiffres de Saloum Agro (12/12/2026). */
  var AGRO_PAGES = { ventes: 1, caisses: 1, depenses: 1, rapports: 1 };
  /* Menu en accordéon, comme l'ancien logiciel : une rubrique s'ouvre en dessous, une seule à la fois. */
  function menus() {
    var ok = function (id) { return roleIn(MENU_ROLES[id] || []); }, m = [{ id: 'accueil', label: 'Tableau de bord', ico: I.home, href: 'accueil' }];
    var grp = function (id, label, ico, list) { list = list.filter(function (x) { return x.show !== false; }); if (!list.length) return; if (list.length === 1 && !list[0].keep) { m.push(Object.assign({}, list[0], { label: list[0].solo || list[0].label, ico: ico })); return; } m.push({ grp: id, label: label, ico: ico, items: list }); };
    if (S.wifiOnly) return [{ label: 'Tickets Wi-Fi', href: 'wifi', ico: I.wifi || I.home }];
    var ouv = S.staff && S.staff.role === 'ouvrier' && !S.manager;
    /* Rangement général : chaque chose à une seule place, dans l'ordre du travail de la journée. */
    /* Mon espace privé : seulement pour le compte de Cheikh (demande du propriétaire, 09/12/2026 : « personne d'autre ne doit les voir », js/prive.js). */
    if (window.SU_PRIVE && SU_PRIVE.ok()) m.push({ label: 'Mon espace privé', href: 'prive', ico: I.lock || I.home });
    /* Robinets d'eau en lecture seule pour Elhadji (demande du propriétaire, 12/12/2026 : « il peut voir aussi côté robinet », choix « voir seulement »). */
    else if (window.SU_PRIVE && SU_PRIVE.eau && SU_PRIVE.eau()) m.push({ label: 'Robinets d\'eau', href: 'prive/eau', ico: I.lock || I.home });
    /* Tickets Wi-Fi (10/12/2026) : le responsable et les vendeurs qu'il choisit (js/wifi.js). */
    if (window.SU_WIFI && (SU_WIFI.can() || (window.SU_PRIVE && SU_PRIVE.ok()))) m.push({ label: 'Tickets Wi-Fi', href: 'wifi', ico: I.wifi || I.home });
    grp('ventes', 'Ventes', I.cart, [
      { label: 'Nouvelle vente', href: 'caisse', show: ok('caisse') },
      { label: 'Ventes du jour', href: 'caisse/jour', show: ok('caisse') },
      { label: 'Toutes les ventes', href: 'ventes', show: ok('ventes') },
      /* Responsable agro : la même page que tout le monde, seulement avec les ventes de Saloum Agro (demande du propriétaire, 12/12/2026 : « pas de distinction entre les responsables »). */
      { label: 'Toutes les ventes', href: 'ventes', show: agroOnly() },
      { label: 'Facture proforma', href: 'devis/proforma', show: ok('devis') }, /* demande du propriétaire, 15/12/2026 (js/devis.js) */
      { label: 'Commandes boutiques', href: 'commandes', count: 'mOrders', show: ok('commandes') },
      { label: 'Suivi des vendeurs', href: 'suivi/ventes', show: !!S.manager }]);
    /* Services : les travaux confiés à un ouvrier extérieur, le client, l'ouvrier et notre bénéfice (Cheikh avec Mandiaye, 25/12/2026, js/services.js).
       Juste après Ventes (Cheikh, même jour : « on peut placer la rubrique après Ventes », v990 ; avant : après Atelier). */
    if (ok('services')) m.push({ label: 'Services', href: 'services', ico: HANDS });
    /* Livraisons : le gérant confie des missions (livrer ou récupérer) et suit ses livreurs ; le livreur voit les siennes. */
    grp('livraisons', 'Livraisons', I.truck, [
      { label: 'Mes livraisons', solo: 'Mes livraisons', href: 'livraisons', show: !S.manager && ok('livraisons') },
      { label: 'Missions en cours', href: 'livraisons', show: !!S.manager },
      { label: 'Nouvelle mission', href: 'livraisons', go: 'lvNew', show: !!S.manager },
      { label: 'Livreurs', href: 'livraisons/livreurs', show: !!S.manager },
      { label: 'Suivi des livreurs', href: 'suivi/livraisons', show: !!S.manager }]);
    grp('devis', 'Devis', I.doc, [
      { label: 'Nouveau devis', href: 'devis/nouveau', show: ok('devis') },
      { label: 'Devis réparation', href: 'devis/reparation', show: ok('devis') },
      { label: 'Tous les devis', href: 'devis', show: ok('devis') }]);
    grp('clients', 'Clients', I.user, [
      { label: 'Liste des clients', solo: 'Clients', href: 'clients', show: ok('clients') },
      { label: 'Ajouter client', href: 'clients', go: 'cAdd', show: ok('clients') },
      { label: 'Relances', href: 'clients/relance', show: ok('clients') }]);
    /* Documents : toutes les pièces rangées au même endroit, chacune s'ouvre dans le logiciel (visionneuse). */
    var dcp = roleIn(['comptable']);
    grp('documents', 'Documents', FOLDER, [
      { label: 'Tous les documents', href: 'documents', show: ok('documents'), keep: true },
      { label: 'Factures', href: 'documents/factures', show: dcp },
      { label: 'Devis', href: 'documents/devis', show: dcp },
      { label: 'Relevés de compte', href: 'documents/releves', show: dcp },
      { label: 'Fiches atelier', href: 'documents/fiches', show: roleIn(['atelier', 'comptable']) },
      { label: 'Dépenses (reçus)', href: 'documents/depenses', show: dcp },
      { label: 'Rapports', href: 'documents/rapports', show: dcp },
      { label: 'Bilans', href: 'documents/bilans', show: dcp }]);
    if (ouv) m.push({ label: 'Mes véhicules', href: 'atelier', ico: I.wrench });
    else grp('atelier', 'Atelier', I.wrench, [
      { label: 'Réparations', href: 'atelier', show: ok('atelier') },
      { label: 'Fiche de réception', href: 'atelier/fiche', show: ok('atelier') },
      { label: 'Rendez-vous', href: 'atelier/rdv', show: ok('atelier') },
      { label: 'Véhicules des clients', href: 'atelier/vehicules', show: ok('atelier') },
      { label: 'Main d\'œuvre', href: 'atelier/main-oeuvre', show: ok('atelier') },
      { label: 'Mécaniciens', href: 'atelier/intervenants', show: ok('atelier') },
      { label: 'Suivi des ouvriers', href: 'suivi/atelier', show: !!S.manager },
      { label: 'Vente de services', href: 'atelier/vente', show: roleIn(['comptable']) },
      { label: 'Factures de services', href: 'atelier/factures', show: roleIn(['comptable']) }]);
    /* Parking : les véhicules gardés chez nous, comptés par jour (Mandiaye, 29/12/2026, js/parking.js). */
    if (!ouv && ok('parking')) m.push({ label: 'Parking', href: 'parking', ico: PARK });
    /* Saloum Agro juste au-dessus de Produits (demande du propriétaire, 12/12/2026) : comptes, ventes, dépenses et versements de l'agro sur une page. */
    /* Plus de rubrique « Saloum Agro » dans le menu, pour personne (demande du propriétaire, 12/12/2026 : « retirer la rubrique Saloum Agro, en respectant les rubriques,
       mais chaque rubrique il voit ce qui le concerne ») : le gérant retrouve l'agro dans ses rubriques habituelles (Ventes, Comptes de caisse, Dépenses…) ;
       le responsable agro a les pages de js/agro.js rangées dans Ventes et Argent. La page #/agro reste (rien n'est effacé). */
    grp('stock', 'Produits', I.cube, [
      { label: 'Liste des produits', solo: 'Produits', href: 'stock', show: ok('stock') },
      { label: 'Ajouter produit', href: 'stock', go: 'addBtn', show: ok('stock') && S.owner },
      { label: 'Notre production', href: 'production', show: ok('production') }, /* fruits, légumes, poissons que nous produisons (js/production.js) */
      { label: 'Chargements', href: 'chargements', show: ok('chargements') }, /* récolte envoyée chez les vendeurs : ventes, frais, argent à recevoir (js/chargements.js, 18/12/2026) */
      { label: 'Suivi des cultures', href: 'cultures', show: ok('cultures') }, /* champs, semis, travaux, rappels, bénéfice (js/cultures.js) */
      { label: 'Ajustements', href: 'ajustements', show: ok('ajustements') },
      { label: 'Prix et références', href: 'prix', show: ok('prix') && S.owner }, /* prix d'achat, en gros, de vente, références (js/stock.js) */
      { label: 'Pièce par le VIN', href: 'vin', show: ok('vin') }, /* VIN, catalogue BMW, capture lue, pièces déjà utilisées (js/stock.js) */
      { label: 'Catalogue FREY', href: 'frey', show: ok('vin') }, /* pièces BMW et MINI du fournisseur FREY (js/frey.js, data/frey.json) */
      { label: 'Suivi des magasiniers', href: 'suivi/stock', show: !!S.manager }]);
    /* Entrepôts : les lieux de stock (Cité Keur Gorgui, Ngayen Daour…), un par ligne. */
    grp('entrepots', 'Entrepôts', I.box, [{ label: 'Tous les entrepôts', href: 'entrepots', show: ok('entrepots'), keep: true }].concat((window.SU_SITES || []).filter(function (n) { return n && n !== 'Tous les lieux'; }).map(function (n) { return { label: n, href: 'entrepots/' + encodeURIComponent(n), show: ok('entrepots') }; })).concat([{ label: 'Ajouter ou retirer', href: 'entrepots', go: 'epSites', show: ok('entrepots') && !!OWNERS[S.email] }]));
    /* Rayons : une ligne par rayon, comme les entrepôts. */
    grp('rayons', 'Rayons', I.cube, [{ label: 'Tous les rayons', href: 'rayons', show: ok('rayons'), keep: true }].concat((window.SU_FAMS || []).map(function (n) { return { label: n, href: 'rayons/' + encodeURIComponent(n), show: ok('rayons') }; })));
    grp('achats', 'Achats', I.truck, [
      { label: 'Liste des achats', solo: 'Achats', href: 'achats', show: ok('achats') },
      { label: 'Ajouter achat', href: 'achats', go: 'aNew', show: ok('achats') },
      { label: 'Commandes', href: 'achats/commandes', show: ok('achats') },
      { label: 'À commander', href: 'achats/commander', show: ok('achats') && (window.SU_OPTS || {}).reorder !== false },
      { label: 'Fournisseurs', href: 'achats/fournisseurs', show: ok('achats') }]);
    grp('argent', 'Argent', I.cash, [
      { label: 'Comptabilité', href: 'compta', show: ok('compta') },
      { label: 'Comptes de caisse', href: 'caisses', show: ok('caisses') },
      { label: 'Dépenses', href: 'depenses', show: ok('depenses') },
      { label: 'Suivi du comptable', href: 'suivi/argent', show: !!S.manager },
      { label: 'Emprunts (banque)', href: 'prets/emprunts', show: !!S.owner },
      { label: 'Prêts et avances', href: 'prets/prets', show: !!S.owner },
      { label: 'Salaires', href: 'paie', show: roleIn(['patron']) || (roleIn(['comptable']) && (window.SU_OPTS || {}).payComptable === true) },
      { label: 'TVA à verser', href: 'tva', show: ok('tva') },
      { label: 'Rapports', href: 'rapports', show: ok('rapports') },
      /* Responsable agro (demande du propriétaire, 12/12/2026 : « il doit les voir comme nous, sans distinction, seulement chacun ce qui le concerne ») :
         les mêmes pages et le même décor que le gérant ; chaque page ne lit et ne montre que Saloum Agro (AGRO_PAGES). */
      { label: 'Comptes de caisse', href: 'caisses', show: agroOnly() },
      { label: 'Dépenses', href: 'depenses', show: agroOnly() },
      { label: 'Versements à Mandiaye', href: 'agro/versements', show: agroOnly() }, /* gardé pour lui (demande du propriétaire, 12/12/2026 : « oui, il peut le garder ») */
      { label: 'Rapports', href: 'rapports', show: agroOnly() }]);
    grp('biens', 'Biens de l\'entreprise', LAND, [
      { label: 'Liste des biens', href: 'patrimoine', show: ok('patrimoine') },
      { label: 'Ajouter un bien', href: 'patrimoine', go: 'pN', show: ok('patrimoine') },
      { label: 'Notes de l\'entreprise', href: 'notes', show: !!S.owner || !!S.manager || !!S.ro },
      { label: 'Véhicules à revendre', href: 'revente', show: !ouv && ok('revente') },
      { label: 'Achats pour l\'entreprise', href: 'achatsent', show: ok('achatsent') }]);
    grp('messages', 'Messages', I.chat, [
      { label: 'Messages WhatsApp', href: 'wamsg', show: !!S.manager || !!(S.staff && S.staff.waReply) }, /* le gérant, et seulement ceux qu'il a autorisés un par un */
      { label: 'Échanges gérant · chef d\'entreprise', href: 'echanges', count: 'mEch', show: !!OWNERS[S.email] || !!S.ro || !!((window.SU_HOLDERS || {})[S.email] || {}).agro }]);
    grp('controle', 'Contrôle', I.shield, [
      { label: 'Journal', href: 'journal', show: hasPerm('chiffres') },
      { label: 'Doublons à vérifier', href: 'clients/doublons', show: ok('clients') && S.owner },
      { label: 'Toutes les listes', href: 'ancien', show: ok('ancien') },
      { label: 'Équipe', href: 'equipe', show: !!S.manager },
      { label: 'Paramètres', href: 'parametres', show: !!S.manager }]);
    /* Alertes en bas du menu, juste avant Mon compte (demande du propriétaire, 12/12/2026). */
    if (ok('alertes')) m.push({ label: 'Alertes', href: 'alertes', ico: I.bell });
    m.push({ label: 'Mon compte', href: 'compte', ico: I.user });
    return m;
  }
  var FOLDER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M8 13h8M8 16h5"/></svg>';
  var LAND = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18"/><path d="M5 21V8l7-4 7 4v13"/><path d="M9 21v-6h6v6"/><path d="M9 11h.01M15 11h.01"/></svg>';
  var CAR = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 16H3v-4l2-5h11l3 5h2v4h-2"/><path d="M9 16h6"/><circle cx="7" cy="16" r="2"/><circle cx="17" cy="16" r="2"/><path d="M4 12h16"/></svg>';
  var HANDS = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="7" r="3"/><path d="M2.5 20v-1a5.5 5.5 0 0 1 8-4.9"/><path d="M20.5 12.2a2.6 2.6 0 0 0-3.4 3.4L13 19.7 14.8 21.500l4.100-4.100a2.600 2.600 0 0 0 3.400-3.400l-1.700 1.700-1.800-.3-.3-1.800z"/></svg>';
  var PARK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M9.500 17V7.500h3.700a2.900 2.900 0 0 1 0 5.800H9.500"/></svg>';
  var CHEV = '<svg class="chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  /* Redessine le menu (entrepôts et rayons arrivent après l'écran). */
  function refreshMenu() { var mn = document.getElementById('menu'); if (!mn) return; var h = menuHTML(); if (mn._h === h) return; mn._h = h; mn.innerHTML = h; mn.querySelectorAll('.mg').forEach(function (g) { g.querySelector('.mg-b').style.maxHeight = g.classList.contains('open') ? 'none' : '0'; }); }
  /* Les rayons (familles des pièces), un par ligne dans le menu « Rayons ». */
  function setFams(list) { var m = {}; (list || []).forEach(function (p) { if (p.family && !p.hasVariants) m[p.family] = 1; }); var f = Object.keys(m).sort(function (x, y) { return x.localeCompare(y, 'fr'); }); if (JSON.stringify(f) === JSON.stringify(window.SU_FAMS || [])) return; window.SU_FAMS = f; refreshMenu(); }
  var menuPick = null;
  window.SU_MENU_REFRESH = function () { refreshMenu(); };
  /* Le clavier du téléphone ne cache plus la case où l'on écrit (demande du propriétaire, 12/12/2026) :
     les fenêtres s'arrêtent au-dessus du clavier (--su-kb) et la case touchée remonte au milieu de l'écran. */
  (function () {
    var vv = window.visualViewport; if (!vv) return;
    var kb = function () { var h = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)); document.documentElement.style.setProperty('--su-kb', (h > 80 ? h : 0) + 'px'); };
    vv.addEventListener('resize', kb); vv.addEventListener('scroll', kb);
    document.addEventListener('focusin', function (e) {
      var t = e.target; if (!t || !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (t.closest && t.closest('#waRoot'))) return;
      var go = function () { try { var r = t.getBoundingClientRect(); if (r.bottom > vv.height + vv.offsetTop - 10 || r.top < vv.offsetTop) t.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (x) {} };
      setTimeout(function () { kb(); go(); }, 320); setTimeout(go, 700);
    });
  })();
  function menuHTML() {
    var path = (location.hash.replace(/^#\/?/, '') || 'accueil').split('?')[0], all = [], best = null;
    var M = menus(); M.forEach(function (x) { (x.items || [x]).forEach(function (y) { if (!y.go) all.push(y); }); });
    all.forEach(function (y) { if ((path === y.href || path.indexOf(y.href + '/') === 0) && (!best || y.href.length > best.href.length)) best = y; });
    /* Le menu suit toujours la page (demande du propriétaire, 05/12/2026) : seule la rubrique de la page ouverte est dépliée, les autres sont fermées.
       Une rubrique dépliée à la main reste ouverte tant qu'on est sur la même page (menuPick) ; dès qu'on ouvre une page, tout revient à zéro. */
    var pk = menuPick && menuPick.p === path ? menuPick : null;
    var link = function (y, sub) {
      return '<a href="#/' + y.href + '"' + (y.go ? ' data-go="' + y.go + '"' : '') + ' data-label="' + esc(y.label.toLowerCase()) + '" class="' + (sub ? 'mi-sub' : '') + (y === best ? ' on' : '') + '">' + (sub ? '' : y.ico) + '<span>' + y.label + '</span>' +
        (y.count ? '<span class="count" id="' + y.count + '" hidden></span>' : '') + '</a>';
    };
    var html = M.map(function (x) {
      if (!x.items) return link(x);
      var open = pk ? pk.g === x.grp : x.items.indexOf(best) >= 0;
      return '<div class="mg' + (open ? ' open' : '') + '" data-g="' + x.grp + '"><button type="button" class="mg-h' + (x.items.indexOf(best) >= 0 ? ' has' : '') + '" aria-expanded="' + open + '">' + x.ico + '<span>' + x.label + '</span>' + CHEV + '</button>' +
        '<div class="mg-b">' + x.items.map(function (y) { return link(y, true); }).join('') + '</div></div>';
    }).join('') + '<div class="mi-ver">Version ' + APP_V + '</div>'; /* numéro de version en bas du menu (demande du propriétaire, 08/12/2026) */
    return html;
  }
  function bindMenu() {
    var menu = document.getElementById('menu'); if (!menu) return;
    var setH = function (g, on) { var b = g.querySelector('.mg-b'); g.classList.toggle('open', on); g.querySelector('.mg-h').setAttribute('aria-expanded', on); b.style.maxHeight = on ? b.scrollHeight + 'px' : '0'; };
    menu.querySelectorAll('.mg').forEach(function (g) { var b = g.querySelector('.mg-b'); b.style.maxHeight = g.classList.contains('open') ? 'none' : '0'; });
    menu.addEventListener('click', function (e) {
      var h = e.target.closest('.mg-h');
      if (h) {
        var g = h.parentNode, on = !g.classList.contains('open');
        menu.querySelectorAll('.mg.open').forEach(function (o) { if (o !== g) { var b = o.querySelector('.mg-b'); b.style.maxHeight = b.scrollHeight + 'px'; b.offsetHeight; setH(o, false); } });
        setH(g, on); menuPick = { p: (location.hash.replace(/^#\/?/, '') || 'accueil').split('?')[0], g: on ? g.dataset.g : '' };
        /* Une rubrique longue (Rayons, Entrepôts…) : le menu descend tout seul pour la montrer ; on peut ensuite le faire défiler. */
        if (on) setTimeout(function () { var sd = document.getElementById('side'); if (!sd) return; var r = g.getBoundingClientRect(), rs = sd.getBoundingClientRect(); if (r.bottom > rs.bottom) sd.scrollBy({ top: Math.min(r.bottom - rs.bottom + 12, r.top - rs.top - 8), behavior: 'smooth' }); }, 260);
        return;
      }
      var a = e.target.closest('a'); if (!a) return;
      menuPick = null;
      if (a.dataset.go) try { sessionStorage.setItem('su_do', a.dataset.go); } catch (er) {}
      openMenu(false);
      if (a.getAttribute('href') === location.hash) { e.preventDefault(); route(); }
    });
  }

  var TITLES = { wifi: 'Tickets Wi-Fi', prive: 'Mon espace privé',agro: 'Saloum Agro', vin: 'Pièce par le VIN', frey: 'Catalogue FREY', partage: 'Photo reçue', prix: 'Prix et références', production: 'Notre production', chargements: 'Chargements', cultures: 'Suivi des cultures', suivi: 'Suivi des employés', prets: 'Emprunts et prêts', documents: 'Documents', livraisons: 'Livraisons', notes: 'Notes', accueil: 'Accueil', stock: 'Produits', entrepots: 'Entrepôts', rayons: 'Rayons', commandes: 'Commandes boutiques', caisse: 'Comptoir et ventes', clients: 'Clients et créances', achats: 'Achats et fournisseurs', atelier: 'Atelier', services: 'Services', parking: 'Parking', ancien: 'Toutes les listes', ventes: 'Toutes les ventes', ajustements: 'Ajustements de stock', revente: 'Véhicules à revendre', patrimoine: 'Patrimoine de l\'entreprise', achatsent: 'Achats pour l\'entreprise', depenses: 'Dépenses', paie: 'Salaires', wamsg: 'Messages WhatsApp', compta: 'Comptabilité', devis: 'Devis', caisses: 'Comptes de caisse', tva: 'TVA à verser', echanges: 'Échanges', rapports: 'Rapports', alertes: 'Alertes', equipe: 'Équipe', journal: 'Journal', parametres: 'Paramètres', compte: 'Mon compte' };
  /* Réglages de Mandiaye (Paramètres) : entreprise, paiements, boutique. Lus au démarrage et tenus à jour. */
  window.SU_SHOP = window.SU_SHOP || {}; window.SU_OPTS = window.SU_OPTS || {};
  function watchSettings() {
    db.collection('settings').doc('company').onSnapshot(function (d) { if (d.exists) { var x = d.data(); if (x.contacts) x.contacts = x.contacts.map(function (c) { return Array.isArray(c) ? c : [c.n, c.p]; }); Object.keys(x).forEach(function (k) { if (x[k] !== '' && x[k] != null) window.SU_COMPANY[k] = x[k]; }); } }, function () {});
    db.collection('settings').doc('shop').onSnapshot(function (d) { window.SU_SHOP = d.exists ? d.data() : {}; }, function () {});
    /* Lieux du stock : créés et fermés par le gérant (settings/sites). Les listes gardent la même référence. */
    /* Les rayons pour le menu : la liste des pièces est gardée sur l'appareil, donc c'est rapide. */
    if (window.SU_DATA && SU_DATA.products) SU_DATA.products.get().then(function (q) { var l = []; q.forEach(function (d) { l.push(d.data()); }); setFams(l); }).catch(function () {});
    window.SU_SETFAMS = setFams;
    db.collection('settings').doc('sites').onSnapshot(function (d) {
      if (!d.exists || !Array.isArray(d.data().list)) return;
      var L = d.data().list; window.SU_SITES_ALL = L;
      var open = L.filter(function (x) { return x && x.name && !x.closed; }).map(function (x) { return x.name; });
      if (!open.length) return;
      var put = function (arr, extra) { if (!arr) return; arr.length = 0; open.forEach(function (n) { arr.push(n); }); if (extra) arr.push(extra); };
      put(window.SU_SITES, 'Tous les lieux'); if (window.SU_STOCK) put(window.SU_STOCK.SITES);
      /* Les listes « Lieu de travail » déjà ouvertes se mettent à jour toutes seules. */
      document.querySelectorAll('select.su-sites').forEach(function (sel) { var v = sel.value; sel.innerHTML = siteOptions(v); if (v) sel.value = v; });
      /* Le menu « Entrepôts » montre un entrepôt par ligne : on le redessine avec la vraie liste. */
      refreshMenu();
    }, function () {});
    var waT = 0;
    db.collection('settings').doc('options').onSnapshot(function (d) {
      window.SU_OPTS = d.exists ? d.data() : {}; document.body.classList.toggle('novoice', window.SU_OPTS.voice === false);
      /* Rappels WhatsApp automatiques : vérifiés au démarrage puis tous les quarts d'heure, tant que le logiciel est ouvert. */
      if (!waT && S.manager) { var run = function () { if (window.SU_CLIENTS && window.SU_CLIENTS.waAutoRun) window.SU_CLIENTS.waAutoRun(); }; waT = setInterval(run, 15 * 60e3); setTimeout(run, 8000); }
    }, function () {});
  }
  /* Message de paiement à distance (Wave, Orange Money), prêt à envoyer sur WhatsApp. */
  function payMessage(amount, ref, name, waveUrl, co) {
    var P = (window.SU_SHOP && window.SU_SHOP.pay) || {}, C = window.SU_COMPANY || {}, lines = [];
    var w = P.wave || { on: true, number: window.SU_SHOP.wave || '+221 77 948 36 90' }, o = P.om || {};
    if (waveUrl) lines.push('• Wave (montant déjà rempli, confirmez avec votre code) : ' + waveUrl);
    else if (w.on !== false && (w.number || window.SU_SHOP.wave)) lines.push('• Wave : transfert au ' + (w.number || window.SU_SHOP.wave));
    if (o.on !== false && o.number) lines.push('• Orange Money : transfert au ' + o.number);
    return 'Bonjour' + (name ? ' ' + name : '') + ',\nMontant à payer : ' + fmt(amount) + ' F' + (ref ? ' (' + ref + ')' : '') + '.\n' +
      (lines.length ? 'Vous pouvez payer à distance :\n' + lines.join('\n') + '\nAprès l\'envoi, répondez avec « ' + (ref || 'votre nom') + ' » et la capture du transfert.\n' : '') +
      'Merci de votre confiance.\nPour nous écrire sur WhatsApp : ' + WA_NUM + '\n' + (co === 'SA' ? 'Saloum Automobile' : co === 'SUNUS' ? 'Saloum Univers Services Groupe' : (C.name || 'Saloum Univers Services Groupe'));
  }
  /* Bouton « Envoyer le lien de paiement » : en mode automatique, Wave prépare un lien avec le montant déjà rempli. */
  var RELAY = 'https://saloum-envoi.mbow72816.workers.dev';
  function sendPayLink(x) {
    if (!canContact()) { toast('Le contact avec les clients passe par le numéro de l\'entreprise.'); return; }
    var w = ((window.SU_SHOP && window.SU_SHOP.pay) || {}).wave || {}, d = String(x.phone || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d;
    var win = window.open('', '_blank');
    var go = function (msg) { var u = 'https://wa.me/' + d + '?text=' + encodeURIComponent(msg); if (win) win.location.href = u; else location.href = u; };
    if (w.on === false || w.mode !== 'auto') return go(payMessage(x.amount, x.ref, x.name, null, x.co));
    var p = x.order ? fetch(RELAY + '/pay/wave/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ no: x.order }) })
      : firebase.auth().currentUser.getIdToken().then(function (tok) { return fetch(RELAY + '/pay/wave/link', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ ref: x.ref, amount: x.amount, sale: x.sale || '' }) }); });
    p.then(function (r) { return r.json().then(function (j) { if (!r.ok) throw j; return j; }); })
      .then(function (j) { if (j.paid) { if (win) win.close(); toast('Wave indique que c\'est déjà payé'); return; } go(payMessage(x.amount, x.ref, x.name, j.url, x.co)); })
      .catch(function () { toast('Paiement automatique indisponible : message simple envoyé'); go(payMessage(x.amount, x.ref, x.name, null, x.co)); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-paylink]'); if (!b) return;
    e.preventDefault(); sendPayLink({ amount: +b.dataset.amount, ref: b.dataset.ref, name: b.dataset.name, phone: b.dataset.phone, order: b.dataset.order, sale: b.dataset.sale, co: b.dataset.co });
  });
  /* Les 4 responsables entrent aussi avec leur numéro (demande du propriétaire, 09/12/2026) : connecté avec Google, le responsable relie une seule fois
     son numéro à son compte (code SMS, linkWithPhoneNumber). Ensuite « Avec mon numéro de téléphone » ouvre le même compte, avec les mêmes droits. */
  function chiefLink() {
    var C = (window.SU_CHIEFS || {})[S.email], u = auth.currentUser; if (!C || !u || u.phoneNumber) return;
    try { if (+localStorage.getItem('su_link_later') > Date.now()) return; } catch (e) {}
    var pid = phoneId(C.phone);
    sheet('<h2>Entrer aussi avec votre numéro</h2><div class="muted">Reliez votre numéro ' + esc(C.phone.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4')) + ' à votre compte : ensuite vous pourrez entrer avec Google ou avec ce numéro, au choix.</div>' +
      '<button class="btn full" id="lkGo">Recevoir le code par SMS</button><div id="lkC" hidden><label class="field"><span>Code reçu par SMS</span><input class="input" id="lkK" inputmode="numeric" maxlength="6" placeholder="6 chiffres"></label><button class="btn full" id="lkOk">Relier mon numéro</button></div>' +
      '<div class="small" id="lkE" style="color:var(--rouge)" hidden></div><div id="lkCap"></div><button class="btn ghost full" id="lkNo">Plus tard</button>', function (el, close) {
        var cf = null, cap = null, err = function (m) { var e = el.querySelector('#lkE'); e.textContent = m || ''; e.hidden = !m; };
        el.querySelector('#lkNo').onclick = function () { try { localStorage.setItem('su_link_later', Date.now() + 3 * 864e5); } catch (e) {} close(); };
        el.querySelector('#lkGo').onclick = function () {
          var b = this; b.disabled = true; err(''); el.querySelector('#lkCap').innerHTML = '<div id="lkCapIn"></div>';
          try { cap = new firebase.auth.RecaptchaVerifier('lkCapIn', { size: 'invisible' }); } catch (e) {}
          u.linkWithPhoneNumber(pid, cap).then(function (c) { cf = c; b.hidden = true; el.querySelector('#lkC').hidden = false; el.querySelector('#lkK').focus(); }).catch(function (e) {
            b.disabled = false; var c = e && e.code || '';
            err(c === 'auth/credential-already-in-use' || c === 'auth/account-exists-with-different-credential' || c === 'auth/provider-already-linked' ? 'Ce numéro est déjà relié à un autre compte : prévenez Cheikh pour qu\'il le règle.' : c === 'auth/too-many-requests' ? 'Trop d\'essais. Réessayez plus tard.' : 'Envoi impossible (' + c + ').');
          });
        };
        el.querySelector('#lkOk').onclick = function () {
          var k = el.querySelector('#lkK').value.replace(/\D/g, ''); if (k.length !== 6 || !cf) return err('Écrivez les 6 chiffres reçus par SMS.');
          var b = this; b.disabled = true;
          cf.confirm(k).then(function () { log('connexion', myName() + ' a relié son numéro ' + C.phone + ' : il peut entrer avec Google ou avec son numéro'); close(); toast('Numéro relié : vous pouvez entrer avec lui'); })
            .catch(function (e) { b.disabled = false; var c = e && e.code || ''; err(c === 'auth/invalid-verification-code' ? 'Code faux. Vérifiez le SMS.' : c === 'auth/credential-already-in-use' ? 'Ce numéro est déjà relié à un autre compte : prévenez Cheikh.' : 'Impossible (' + c + ').'); });
        };
      });
  }
  function startApp() {
    /* Démarrage instantané : le téléphone garde les fichiers du logiciel (voir sw.js). */
    try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(function () {}); } catch (e) {}
    watchSettings();
    if (OWNERS[S.email] || S.ro || ((window.SU_HOLDERS || {})[S.email] || {}).agro) setTimeout(function () { if (window.SU_ECH) window.SU_ECH.watch(); }, 2500);
    /* On rouvre le logiciel après l'avoir fermé : il repart du tableau de bord, tout en haut, menu refermé (demande du propriétaire, 05/12/2026),
       avec en haut « Travail en cours » : tout ce qui a été laissé en route, gardé 7 jours (js/garde.js). Une mise à jour ou un rechargement garde la page (son adresse reste). Le Retour garde toujours la hauteur (restorePos). */
    if (!location.hash) location.hash = '#/accueil';
    setTimeout(chiefLink, 4000);
    try { localStorage.removeItem('su_last'); localStorage.removeItem('su_grp'); } catch (e) {}
    window.onhashchange = route;
    window.addEventListener('online', banner); window.addEventListener('offline', banner); document.addEventListener('visibilitychange', function () { if (!document.hidden) banner(); }); setTimeout(banner, 1500);
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); var q = document.getElementById('bigSearch') || document.getElementById('qs'); if (window.innerWidth < 900 && !document.getElementById('bigSearch')) openMenu(true); if (q) q.focus(); }
    });
    route();
    /* Avant de quitter, sur téléphone, le logiciel demande : le pas du bas se prépare au premier geste (quitArm). Rouvert sur ce pas (Retour depuis une page d'avant un rechargement) : la question tout de suite. */
    quitOn = true; if (history.state && history.state.suQuit) { quitT = Date.now(); quitAsk(); }
  }
  /* Bandeau « Hors ligne » : le téléphone dit parfois « hors ligne » alors que le réseau est revenu (application restée en arrière-plan, passage Wi-Fi / 4G).
     On vérifie donc pour de vrai (version.json, jamais gardé par sw.js) avant de l'afficher, puis toutes les 15 s tant qu'il est là, et au retour dans l'application. */
  var offT = 0;
  function banner() {
    var b = document.getElementById('offline'); if (!b) return; clearTimeout(offT);
    if (navigator.onLine) { b.hidden = true; return; }
    fetch('version.json?ping=' + Date.now(), { cache: 'no-store' }).then(function (res) { b.hidden = !!(res && res.ok); }, function () { b.hidden = false; })
      .then(function () { if (!b.hidden) offT = setTimeout(banner, 15000); });
  }
  /* Le menu du téléphone : la touche Retour le ferme (au lieu de quitter la page). */
  var menuOv = null;
  function menuShut() { menuOv = null; openMenu(false, true); }
  function openMenu(on, fromBack) {
    var s = document.getElementById('side'), v = document.getElementById('veil'); if (!s) return;
    var was = s.classList.contains('open');
    s.classList.toggle('open', on); v.hidden = !on;
    /* Le pas d'historique du menu est marqué (suMenu) : le Retour y revient (menuRevive). Menu refermé puis rouvert sur la même page : le même pas sert encore. */
    if (on && !was && !menuOv && window.SU_OVER) menuOv = (history.state && history.state.suMenu && history.state.suOv && ovPhone()) ? window.SU_OVER.keep(menuShut) : window.SU_OVER.open(menuShut, 'suMenu');
    if (!on && menuOv) { var o = menuOv; menuOv = null; if (!fromBack && window.SU_OVER) window.SU_OVER.done(o); }
  }
  /* Retour jusqu'au menu (demande du propriétaire, 15/12/2026 : « en faisant Retour jusqu'au menu, il doit tenir au lieu de nous ramener au
     tableau de bord, jusqu'à ce qu'on le ferme », v811) : sur téléphone, une page ouverte par le menu rend le menu au Retour. Il reste ouvert
     jusqu'à ce qu'on le ferme (Fermer, à côté, ou Retour) ; fermé, on retrouve la page d'où il avait été ouvert (le tableau de bord, le plus souvent).
     Le pas d'historique existe déjà : on y rattache le menu sans en ajouter un. Appelée par route() après le dessin de la page. */
  function menuRevive() {
    var s = document.getElementById('side'), v = document.getElementById('veil');
    if (!s || !v || menuOv || !window.SU_OVER || !ovPhone() || !(history.state && history.state.suMenu)) return;
    s.classList.add('open'); v.hidden = false; menuOv = window.SU_OVER.keep(menuShut);
  }
  /* Rangement de chaque page : sous le titre, d'abord les grandes cartes de chiffres, ensuite les petits boutons et filtres, puis la liste.
     On ne déplace les cartes que si, entre le titre et elles, il n'y a que des petits éléments (boutons, filtres, recherche). */
  function tidyTop() {
    var main = document.getElementById('main'), root = main && main.querySelector(':scope>.stack'); if (!root) return;
    var kids = [].slice.call(root.children), hi = -1;
    kids.some(function (k, i) { if (k.classList.contains('head')) { hi = i; return true; } return false; }); if (hi < 0) return;
    /* Les boutons seuls sous le titre montent à droite du titre (on gagne une ligne). */
    var nb = kids[hi + 1], hd = kids[hi], onlyBtn = function (r) { return r && /\brow\b/.test(r.className) && r.children.length && [].every.call(r.children, function (c) { return /\bbtn\b/.test(c.className) && !/\bgrow\b/.test(c.className); }); };
    if (hd.children.length === 1) { var inner = hd.firstElementChild.querySelector(':scope>.row'); if (onlyBtn(inner) && inner !== hd.firstElementChild.firstElementChild) { inner.classList.add('head-act'); hd.appendChild(inner); } }
    if (onlyBtn(nb)) {
      var tgt = hd.children.length > 1 ? hd.lastElementChild : null;
      if (tgt && /\brow\b/.test(tgt.className)) { while (nb.firstChild) tgt.appendChild(nb.firstChild); nb.remove(); }
      else if (!tgt || hd.children.length === 1) { nb.classList.add('head-act'); hd.appendChild(nb); }
      kids = [].slice.call(root.children);
    }
    var ki = -1; kids.some(function (k, i) { if (i <= hi) return false; if (/\bgrid[234]\b/.test(k.className) && (k.querySelector(':scope>.kpi') || /K$/.test(k.id || ''))) { ki = i; return true; } return k.classList.contains('card') || k.classList.contains('list') || k.classList.contains('tiles') || !!k.querySelector('.card,.list,.tiles,table'); });
    if (ki > hi + 1) root.insertBefore(kids[ki], kids[hi + 1]);
    if (ki > hi) kids[ki].classList.add('top-kpis');
  }
  /* L'heure dans la barre du haut : grande heure, petite date, à l'heure de Dakar. Une seule minuterie pour tout le logiciel. */
  var CLK_H = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }), CLK_D = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'Africa/Dakar' });
  function clockTxt() { var n = new Date(), h = CLK_H.format(n).replace(':', '<i class="tb-ck-s">:</i>'); return '<b>' + h + '</b><small>' + CLK_D.format(n).replace(/\./g, '') + '</small>'; }
  function clockHTML() { return '<div class="tb-clock" id="tbClock" title="Heure de Dakar"><span class="tb-ck-i">' + (I.clock || '') + '</span><span class="tb-ck-t">' + clockTxt() + '</span></div>'; }
  setInterval(function () { var c = document.querySelector('#tbClock .tb-ck-t'); if (c) { var h = clockTxt(); if (c.innerHTML !== h) c.innerHTML = h; } }, 10000);
  function shell(id, body) {
    var items = menuHTML();
    var crumb = 'Saloum Univers Services Groupe <span style="margin:0 6px">/</span> <b>' + esc(TITLES[id] || '') + '</b>';
    /* Le menu reste là où on l'a laissé : on retient sa position avant de redessiner la page. */
    var oldSide = document.getElementById('side'), sideTop = oldSide ? oldSide.scrollTop : (+sessionStorage.getItem('su_side') || 0), oldHead = oldSide && oldSide.querySelector('.side-head'), headH = oldHead ? oldHead.offsetHeight : 0;
    $app.innerHTML =
      '<div id="offline" class="offline" hidden>Hors ligne : vous pouvez continuer, tout sera envoyé au retour du réseau.</div>' +
      '<div class="layout' + (folded() ? ' fold' : '') + '" id="lay"><aside class="side" id="side" aria-label="Menu">' +
      '<div class="side-head"><span class="sh-lg"><img src="img/logo-su.png" alt="Logo SU"></span><span class="acct"><span class="acct-s">Saloum Univers Services Groupe</span><span class="acct-l">Saloum Univers Services Groupe</span><small class="slog">L\'avenir nous inspire</small></span>' +
      '<button class="icon-btn mob btn-fermer" id="mClose" aria-label="Fermer le menu">Fermer</button></div>' +
      '<label class="qs">' + I.search + '<input id="qs" type="search" placeholder="Rechercher…" aria-label="Recherche rapide dans le menu"><span class="kbd">Ctrl K</span></label>' +
      '<nav class="menu" id="menu">' + items + '</nav>' +
      '<div class="side-foot"><span class="me">' + esc(initials(myName())) + '</span><div class="grow"><b class="ellipsis" style="display:block">' + esc(myName()) + '</b><span class="muted">' + esc(roleLabel()) + '</span></div></div></aside>' +
      '<div class="veil" id="veil" hidden></div>' +
      '<div class="content"><header class="topbar">' +
      '<button class="icon-btn mob" id="mOpen" aria-label="Ouvrir le menu">' + I.menu + '</button>' +
      '<button type="button" class="icon-btn tb-fold" id="tbFold" title="Plier ou déplier le menu" aria-label="Plier ou déplier le menu">' + TB.fold + '</button>' +
      '<span class="m-brand"><img src="img/logo-su-blanc.png" alt="Logo SU"><b>Saloum Univers Services Groupe</b></span>' +
      ((location.hash.replace(/^#\/?/, '') || 'accueil') !== 'accueil' ? '<button type="button" class="go-back" id="goBack" aria-label="Retour à la page d\'avant"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg><span>Retour</span></button>' : '') +
      '<div class="crumb">' + crumb + '</div>' +
      (window.SU_FIND ? window.SU_FIND.html() : '') + /* recherche de tout le logiciel, avec son filtre (js/recherche.js) */
      '<div class="top-right">' +
      (window.SU_PUSH ? window.SU_PUSH.tbHtml() : '') +
      (roleIn(MENU_ROLES.caisse) ? '<a class="tb-pos" href="#/caisse" title="Ouvrir le comptoir pour vendre">' + TB.calc + '<span>Comptoir</span></a>' : '') +
      '<button type="button" class="icon-btn tb-x" id="tbInst" title="Installer l\'application" aria-label="Installer l\'application">' + TB.down + '</button>' +
      (roleIn(['comptable']) ? '<button type="button" class="icon-btn tb-x" id="tbSum" title="Résumé du jour" aria-label="Résumé du jour">' + TB.pie + '</button>' : '') +
      '<button type="button" class="icon-btn tb-x" id="tbTheme" title="Mode sombre" aria-label="Mode sombre">' + TB.bulb + '</button>' +
      '<button type="button" class="icon-btn tb-x" id="tbFull" title="Plein écran" aria-label="Plein écran">' + TB.full + '</button>' +
      clockHTML() + /* l'heure et la date, décorées (demande du propriétaire, 05/12/2026) */
      '<div class="tb-user"><button type="button" class="tb-ub" id="tbUser" aria-haspopup="true" aria-expanded="false"><span class="me">' + esc(initials(myName())) + '</span><b class="tb-un">' + esc(myName()) + '</b>' + TB.chev + '</button>' +
      '<div class="tb-menu" id="tbMenu" hidden><div class="tb-mh"><span class="me">' + esc(initials(myName())) + '</span><div><b>' + esc(myName()) + '</b><small>' + esc(roleLabel()) + '</small></div></div>' +
      '<a href="#/compte">' + I.user + 'Mon compte</a>' +
      (S.manager ? '<a href="#/parametres">' + TB.gear + 'Paramètres</a>' : '') +
      (roleIn(['comptable']) ? '<button type="button" class="tb-m" data-do="tbSum">' + TB.pie + 'Résumé du jour</button>' : '') +
      '<button type="button" class="tb-m" data-do="tbInst">' + TB.down + 'Installer l\'application</button>' +
      '<button type="button" class="tb-m" data-do="tbTheme">' + TB.bulb + '<span id="tbThemeL">Mode sombre</span></button>' +
      '<button type="button" class="tb-m" data-do="tbFull">' + TB.full + 'Plein écran</button>' +
      '<button type="button" class="tb-out" id="tbOut">' + TB.out + 'Se déconnecter</button></div></div>' +
      '</div></header>' +
      '<main id="main"><div class="page-crumb">' + crumb + '</div>' + body + '</main></div></div>';
    document.getElementById('mOpen').onclick = function () { openMenu(true); };
    var gb = document.getElementById('goBack'); if (gb) gb.onclick = function () { if (S.nav > 1 && !quitNext()) history.back(); else location.hash = '#/accueil'; };
    if (menuOv) { var sd0 = document.getElementById('side'), vl0 = document.getElementById('veil'); if (sd0 && vl0) { sd0.classList.add('open'); vl0.hidden = false; } } /* une page qui se redessine ne referme pas le menu ouvert */
    document.getElementById('mClose').onclick = function () { openMenu(false); };
    document.getElementById('veil').onclick = function () { openMenu(false); };
    document.getElementById('qs').oninput = function (e) {
      var q = e.target.value.trim().toLowerCase();
      document.querySelectorAll('#menu a').forEach(function (a) { a.hidden = !!q && a.dataset.label.indexOf(q) < 0; });
      document.querySelectorAll('#menu .mg').forEach(function (g) {
        var hit = !!q && [].some.call(g.querySelectorAll('a'), function (a) { return !a.hidden; }) || (!!q && g.querySelector('.mg-h span').textContent.toLowerCase().indexOf(q) >= 0);
        if (hit) g.querySelectorAll('a').forEach(function (a) { if (g.querySelector('.mg-h span').textContent.toLowerCase().indexOf(q) >= 0) a.hidden = false; });
        g.hidden = !!q && !hit; var b = g.querySelector('.mg-b');
        if (q) { g.classList.toggle('open', hit); b.style.maxHeight = hit ? 'none' : '0'; }
      });
    };
    bindMenu();
    var sd = document.getElementById('side');
    if (sd) {
      var nh = sd.querySelector('.side-head'), diff = headH && nh ? nh.offsetHeight - headH : 0;
      sd.scrollTop = Math.max(0, sideTop + (sideTop > 0 ? diff : 0));
      if (!oldSide) { var act = sd.querySelector('.menu a.on'); if (act) { var r = act.getBoundingClientRect(), b = sd.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) act.scrollIntoView({ block: 'nearest' }); } }
      /* Le menu suit la page : si la page ouverte n'est pas visible dans le menu, il se déplace juste assez pour la montrer (sans toucher à la hauteur de la page). */
      else { var ac2 = sd.querySelector('.menu a.on') || sd.querySelector('.menu .mg-h.has'); if (ac2) { var r2 = ac2.getBoundingClientRect(), b2 = sd.getBoundingClientRect(), tp = b2.top + (nh && getComputedStyle(nh).position === 'sticky' ? nh.offsetHeight : 0); if (r2.height && r2.top < tp) sd.scrollTop -= tp - r2.top + 8; else if (r2.height && r2.bottom > b2.bottom) sd.scrollTop += r2.bottom - b2.bottom + 8; } }
      /* Le haut du menu grandit sur le tableau de bord : on décale d'autant pour que les rubriques ne bougent pas sous le doigt. */
      if (nh && window.ResizeObserver) { var lastH = nh.offsetHeight; new ResizeObserver(function () { var h = nh.offsetHeight; if (h !== lastH) { if (sd.scrollTop > 0) sd.scrollTop += h - lastH; lastH = h; } }).observe(nh); }
      sd.addEventListener('scroll', function () { try { sessionStorage.setItem('su_side', sd.scrollTop); } catch (e) {} }, { passive: true });
    }
    bindTop();
    if (window.SU_FIND) { window.SU_FIND.bind(); window.SU_FIND.toTop(); } /* la recherche de la page monte dans la barre du haut */
    tidyTop(); /* les grandes cartes de chiffres en haut, puis les petits boutons */
    banner();
    watchOrderCount(); if (window.SU_ECH) window.SU_ECH.paintCount(); if (window.SU_PUSH) window.SU_PUSH.paintTb();
    chipRows();
    setTimeout(function () { addMics(); }, 0);
  }
  /* Onglets façon WhatsApp sur téléphone et tablette : la première rangée d'onglets de chaque page
     est posée tout en haut, sous la barre, et reste visible. Glisser la page du doigt à gauche ou
     à droite la fait suivre le doigt puis passe à l'onglet voisin. */
  var TABLET = window.matchMedia('(max-width:1099px)');
  /* Parler au lieu d'écrire : un micro dans chaque champ de recherche (si le téléphone le permet). */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function addMics(root) {
    if (!SR || (window.SU_OPTS || {}).voice === false) return;
    (root || document.getElementById('main') || document).querySelectorAll('input[type=search]').forEach(function (inp) {
      if (inp.dataset.mic || inp.id === 'qs') return; inp.dataset.mic = 1;
      var b = document.createElement('button'); b.type = 'button'; b.className = 'icon-btn mic'; b.setAttribute('aria-label', 'Dicter la recherche'); b.innerHTML = I.mic;
      inp.insertAdjacentElement('afterend', b);
      b.onclick = function (e) {
        e.preventDefault();
        var r = new SR(); r.lang = 'fr-FR'; r.interimResults = false; r.maxAlternatives = 1;
        b.classList.add('on');
        r.onresult = function (ev) { var t = ev.results[0][0].transcript.trim().replace(/[.?!]$/, ''); inp.value = t; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); };
        r.onend = function () { b.classList.remove('on'); };
        r.onerror = function (ev) { b.classList.remove('on'); if (ev.error === 'not-allowed') toast('Autorisez le micro pour dicter'); };
        try { r.start(); } catch (er) { b.classList.remove('on'); }
      };
    });
  }
  /* Lire à voix haute (montants, totaux). */
  function say(text) {
    if (!('speechSynthesis' in window)) return toast('Lecture à voix haute non disponible sur cet appareil');
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(String(text).replace(/(\d)[\s\u202f\u00a0](?=\d{3})/g, '$1').replace(/\bF\b/g, 'francs'));
    u.lang = 'fr-FR'; u.rate = 0.95;
    var v = speechSynthesis.getVoices().filter(function (x) { return /^fr/i.test(x.lang); })[0]; if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  /* Le glissement du doigt, de gauche à droite, marche partout sur téléphone (demande du propriétaire, 05/12/2026) :
     – la page a des onglets en haut : on glisse d'un onglet à l'autre ;
     – pas d'onglets, ou on est au premier ou au dernier onglet : on glisse vers la page d'à côté dans la même rubrique du menu.
     Les zones qui ont déjà leur propre geste (WhatsApp, fenêtres, tableaux qui défilent de côté, cases à écrire) gardent le leur. */
  var slideIn = null;
  function chipRows() {
    var m = document.getElementById('main'); if (!m) return;
    if (slideIn && Date.now() - slideIn.t < 2500) { (function (dir) {
      var q = [].slice.call(m.children).filter(function (x) { return !x.classList.contains('chips') && !x.classList.contains('page-crumb'); })[0]; if (!q) return;
      q.style.transition = 'none'; q.style.transform = 'translateX(' + (-dir * m.clientWidth * 0.35) + 'px)';
      requestAnimationFrame(function () { requestAnimationFrame(function () { q.style.transition = 'transform .2s ease-out'; q.style.transform = ''; setTimeout(function () { q.style.transition = ''; }, 260); }); });
    })(slideIn.dir); }
    slideIn = null;
    var first = m.querySelector('.chips');
    if (first && TABLET.matches && !first.classList.contains('toptabs')) {
      first.classList.add('toptabs');
      m.insertBefore(first, m.firstChild);
    }
    var fix = function () {
      m.querySelectorAll('.chips').forEach(function (row) {
        var on = row.querySelector('.chip.on');
        if (on && !row.dataset.done) {
          row.dataset.done = 1; row.style.scrollBehavior = 'auto';
          if (on.offsetLeft + on.offsetWidth > row.clientWidth - 24) row.scrollLeft = on.offsetLeft - 16; else row.scrollLeft = 0;
          row.style.scrollBehavior = '';
        }
        var end = function () { row.classList.toggle('at-end', row.scrollLeft + row.clientWidth >= row.scrollWidth - 4); };
        if (!row.dataset.ev) { row.dataset.ev = 1; row.addEventListener('scroll', end, { passive: true }); row.addEventListener('click', function (e) { var c = e.target.closest('.chip'); if (c) setTimeout(function () { var x = c.offsetLeft - (row.clientWidth - c.offsetWidth) / 2; row.scrollTo({ left: Math.max(0, x), behavior: 'smooth' }); }, 0); }); }
        end();
      });
    };
    fix(); setTimeout(fix, 300);
    if (m.dataset.sw) return; m.dataset.sw = 1;
    var x0 = 0, y0 = 0, t0 = 0, ok = false, horiz = null, pane = null, dx = 0;
    var tabs = function () { var row = m.querySelector('.chips'); if (!row) return null; var c = [].slice.call(row.querySelectorAll('.chip')); return { c: c, i: c.indexOf(row.querySelector('.chip.on')) }; };
    /* Les pages de la rubrique du menu où l'on est, dans l'ordre du menu (sans les raccourcis comme « Ajouter… »). Seulement sur une vraie page du menu, pas sur une fiche. */
    var dec = function (h) { try { return decodeURIComponent(h); } catch (e) { return h; } };
    var pages = function () {
      var on = document.querySelector('#menu .mg a.on'); if (!on || dec(on.getAttribute('href')) !== dec(location.hash.split('?')[0])) return null;
      var seen = {}, c = [].filter.call(on.closest('.mg').querySelectorAll('a[href]'), function (x) { var h = x.getAttribute('href'); if (x.dataset.go || seen[h]) return false; seen[h] = 1; return true; });
      return c.length > 1 && c.indexOf(on) >= 0 ? { c: c, i: c.indexOf(on) } : null;
    };
    /* Où mène le geste : l'onglet d'à côté s'il y en a un, sinon la page d'à côté. dir < 0 : le doigt va vers la gauche (suivant). */
    var target = function (dir) {
      var step = dir < 0 ? 1 : -1, tb = tabs(); if (tb && tb.c.length > 1 && tb.c[tb.i + step]) return tb.c[tb.i + step];
      var pg = pages(); return pg ? pg.c[pg.i + step] || null : null;
    };
    var nextEl = null, prevEl = null;
    /* Une zone qui défile de côté garde le geste pour elle : la page ne bouge pas. */
    var sideScroll = function (n) { for (; n && n !== m; n = n.parentElement) { if (n.scrollWidth > n.clientWidth + 2) { var ox = getComputedStyle(n).overflowX; if (ox === 'auto' || ox === 'scroll') return true; } } return false; };
    var paneOf = function () { return [].slice.call(m.children).filter(function (x) { return !x.classList.contains('chips') && !x.classList.contains('page-crumb'); })[0]; };
    m.addEventListener('touchstart', function (e) {
      var t = e.target; ok = TABLET.matches && !t.closest('.chips,input,textarea,select,.tw,.sheet,.pos-cart,.db-per,.wa,#suLock') && !sideScroll(t) && e.touches.length === 1;
      if (ok) { nextEl = target(-1); prevEl = target(1); ok = !!(nextEl || prevEl); }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); horiz = null; dx = 0; pane = null;
    }, { passive: true });
    m.addEventListener('touchmove', function (e) {
      if (!ok) return; var t = e.touches[0]; dx = t.clientX - x0; var dy = t.clientY - y0;
      if (horiz === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) horiz = Math.abs(dx) > Math.abs(dy) * 1.3;
      if (!horiz) return;
      if (!pane) { pane = paneOf(); if (!pane) { ok = false; return; } pane.style.transition = 'none'; }
      var edge = !(dx < 0 ? nextEl : prevEl);
      pane.style.transform = 'translateX(' + (edge ? dx * 0.25 : dx) + 'px)';
    }, { passive: true });
    var done = function () {
      if (!ok || !horiz || !pane) return; var p = pane; pane = null;
      var fast = Math.abs(dx) > 40 && Date.now() - t0 < 300;
      var n = (Math.abs(dx) > m.clientWidth * 0.28 || fast) ? (dx < 0 ? nextEl : prevEl) : null;
      p.style.transition = 'transform .18s ease-out';
      if (!n) { p.style.transform = ''; return; }
      var w = m.clientWidth, dir = dx < 0 ? -1 : 1;
      p.style.transform = 'translateX(' + (dir * w) + 'px)';
      setTimeout(function () {
        /* Un lien (page du menu, ou onglet qui ouvre une autre page) : la nouvelle page entrera du bon côté quand elle sera dessinée. */
        if (n.tagName === 'A' && n.getAttribute('href') && n.getAttribute('href') !== location.hash) { slideIn = { dir: dir, t: Date.now() }; n.click(); return; }
        n.click();
        var q = paneOf() || p; q.style.transition = 'none'; q.style.transform = 'translateX(' + (-dir * w * 0.35) + 'px)';
        if (q !== p) { p.style.transition = ''; p.style.transform = ''; }
        requestAnimationFrame(function () { requestAnimationFrame(function () { q.style.transition = 'transform .2s ease-out'; q.style.transform = ''; }); });
        window.scrollTo({ top: 0 }); var cEl = document.querySelector('.content'); if (cEl) cEl.scrollTop = 0;
      }, 170);
    };
    m.addEventListener('touchend', done, { passive: true });
    m.addEventListener('touchcancel', function () { if (pane) { pane.style.transition = 'transform .18s'; pane.style.transform = ''; pane = null; } }, { passive: true });
  }
  /* Glisser d'un onglet à l'autre dans une fenêtre (le propriétaire, 19/12/2026, vidéo de l'Historique des rendez-vous : « ça doit glisser de gauche à droite », v929) :
     le doigt glisse sur la fenêtre (pas sur les onglets, une case à écrire ou un tableau qui défile de côté), la liste suit le doigt, puis l'onglet d'à côté s'ouvre.
     zone = la fenêtre, row = la rangée d'onglets (.chips, l'onglet ouvert a .on), pane = ce qui bouge avec le doigt (la liste). */
  function swipeTabs(zone, row, pane) {
    if (!zone || !row || !pane || zone.dataset.swt) return; zone.dataset.swt = 1;
    var x0 = 0, y0 = 0, t0 = 0, ok = false, horiz = null, dx = 0, nx = null, pv = null, ox0 = '';
    var side = function (n) { for (; n && n !== zone; n = n.parentElement) { if (n.scrollWidth > n.clientWidth + 2) { var ox = getComputedStyle(n).overflowX; if (ox === 'auto' || ox === 'scroll') return true; } } return false; };
    var near = function (step) { var c = [].slice.call(row.querySelectorAll('.chip')), i = c.indexOf(row.querySelector('.chip.on')); return i < 0 ? null : c[i + step] || null; };
    var show = function () { var c = row.querySelector('.chip.on'); if (c) row.scrollTo({ left: Math.max(0, c.offsetLeft - (row.clientWidth - c.offsetWidth) / 2), behavior: 'smooth' }); };
    var back = function () { setTimeout(function () { pane.style.transition = ''; pane.style.transform = ''; zone.style.overflowX = ox0; }, 230); };
    zone.addEventListener('touchstart', function (e) {
      var t = e.target; ok = e.touches.length === 1 && !t.closest('.chips,input,textarea,select,.tw,.sheet-head') && !side(t);
      if (ok) { nx = near(1); pv = near(-1); ok = !!(nx || pv); }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); horiz = null; dx = 0;
    }, { passive: true });
    zone.addEventListener('touchmove', function (e) {
      if (!ok) return; var t = e.touches[0]; dx = t.clientX - x0; var dy = t.clientY - y0;
      if (horiz === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) { horiz = Math.abs(dx) > Math.abs(dy) * 1.3; if (horiz) { ox0 = zone.style.overflowX; zone.style.overflowX = 'hidden'; } }
      if (!horiz) return;
      pane.style.transition = 'none'; pane.style.transform = 'translateX(' + (!(dx < 0 ? nx : pv) ? dx * 0.25 : dx) + 'px)';
    }, { passive: true });
    zone.addEventListener('touchend', function () {
      if (!ok || !horiz) return; ok = false;
      var w = zone.clientWidth, dir = dx < 0 ? -1 : 1, n = (Math.abs(dx) > w * 0.25 || (Math.abs(dx) > 40 && Date.now() - t0 < 300)) ? (dx < 0 ? nx : pv) : null;
      pane.style.transition = 'transform .16s ease-out';
      if (!n) { pane.style.transform = ''; back(); return; }
      pane.style.transform = 'translateX(' + (dir * w) + 'px)';
      setTimeout(function () {
        n.click(); show();
        pane.style.transition = 'none'; pane.style.transform = 'translateX(' + (-dir * w * 0.35) + 'px)';
        requestAnimationFrame(function () { requestAnimationFrame(function () { pane.style.transition = 'transform .2s ease-out'; pane.style.transform = ''; back(); }); });
      }, 160);
    }, { passive: true });
    zone.addEventListener('touchcancel', function () { if (!ok) return; ok = false; pane.style.transition = 'transform .16s'; pane.style.transform = ''; back(); }, { passive: true });
  }
  var orderUnsub = null, orderCount = 0;
  function watchOrderCount() {
    var paint = function () {
      var c = document.getElementById('mOrders'), d = document.getElementById('bellDot');
      if (c) { c.hidden = !orderCount; c.textContent = orderCount; }
      if (d) { d.hidden = !orderCount; d.textContent = orderCount; }
    };
    paint();
    if (orderUnsub || !(S.owner || ['vendeur', 'magasinier', 'agro'].indexOf(S.staff && S.staff.role) >= 0)) return;
    orderUnsub = db.collection('orders').where('status', '==', 'nouvelle').onSnapshot(function (q) { orderCount = q.size; paint(); }, function () {});
    S.unsub.push(function () { orderUnsub(); orderUnsub = null; });
  }
  /* Retour : on revient sur la page d'avant à l'endroit où on l'avait laissée (même hauteur dans la page).
     Chaque passage dans l'historique reçoit un numéro ; la hauteur de la page y est notée quand on la quitte. */
  var POS = {}; try { POS = JSON.parse(sessionStorage.getItem('su_pos') || '{}') || {}; } catch (e) { POS = {}; }
  var curKey = '', restoreT = 0;
  function scrollNow() { var c = document.querySelector('.content'); return Math.max(window.scrollY || 0, c ? c.scrollTop : 0); }
  function savePos() { if (!curKey) return; POS[curKey] = scrollNow(); var ks = Object.keys(POS); if (ks.length > 80) delete POS[ks[0]]; try { sessionStorage.setItem('su_pos', JSON.stringify(POS)); } catch (e) {} }
  window.addEventListener('scroll', function () { if (curKey && !restoreT) POS[curKey] = scrollNow(); }, { passive: true });
  function keyHere() {
    var st = history.state || {};
    if (st.suk) return { k: st.suk, back: POS[st.suk] != null };
    var k = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try { history.replaceState(Object.assign({}, st, { suk: k }), ''); } catch (e) {}
    return { k: k, back: false };
  }
  /* L'ÉCRAN RESTE LÀ OÙ ON L'A LAISSÉ — pour toutes les pages, sans exception (règle à ne jamais enlever).
     En quittant une page, on garde une « photo » de ce qu'elle montrait. Au Retour, la photo s'affiche tout de suite,
     à la même hauteur, pendant que la vraie page se recharge en dessous ; dès que la vraie page est prête, on l'échange
     sans bouger l'écran. Si on touche l'écran avant, on rend la main tout de suite : l'écran ne saute jamais tout seul. */
  var SNAP = {}, SNAPK = [];
  function snapPage() {
    var m = document.getElementById('main'); if (!curKey || !m) return;
    var sp = document.getElementById('suSnap'); if (sp) return; /* la page n'était pas encore prête : on garde l'ancienne photo */
    SNAP[curKey] = { html: m.innerHTML, h: m.offsetHeight };
    SNAPK = SNAPK.filter(function (k) { return k !== curKey; }); SNAPK.push(curKey);
    while (SNAPK.length > 15) delete SNAP[SNAPK.shift()];
  }
  function endSnap() {
    var d = document.getElementById('suSnap'); if (d) d.remove();
    var m = document.getElementById('main'); if (m) { m.classList.remove('su-rest'); m.style.minHeight = ''; }
  }
  function putY(y) { window.scrollTo(0, y); var c = document.querySelector('.content'); if (c && c.scrollHeight > c.clientHeight) c.scrollTop = y; }
  function restorePos(y, k) {
    clearInterval(restoreT); restoreT = 0; endSnap(); if (!(y > 0)) return;
    var m = document.getElementById('main'), sp = k && SNAP[k];
    if (m && sp && sp.html) {
      var d = document.createElement('div'); d.id = 'suSnap'; d.setAttribute('aria-hidden', 'true'); d.innerHTML = sp.html;
      [].forEach.call(d.querySelectorAll('[id]'), function (x) { x.removeAttribute('id'); });
      [].forEach.call(d.querySelectorAll('input,select,textarea,button,a'), function (x) { x.setAttribute('tabindex', '-1'); });
      m.style.minHeight = sp.h + 'px'; m.classList.add('su-rest'); m.appendChild(d);
    }
    putY(y);
    var t0 = Date.now();
    var realBottom = function () { var b = 0; if (!m) return 0; [].forEach.call(m.children, function (x) { if (x.id !== 'suSnap') b = Math.max(b, x.offsetTop + x.offsetHeight); }); return b; };
    restoreT = setInterval(function () {
      var c = document.querySelector('.content'), h = Math.max(document.documentElement.scrollHeight, c ? c.scrollHeight : 0);
      var ready = document.getElementById('suSnap') ? realBottom() >= y + window.innerHeight * 0.6 : h >= y + window.innerHeight * 0.6;
      if (ready || Date.now() - t0 > 8000) { clearInterval(restoreT); restoreT = 0; endSnap(); putY(y); }
    }, 80);
  }
  window.SU_KEEP = function () { savePos(); };
  /* Pendant qu'on est sur une page, elle se redessine souvent (nouvelles données, filtre, fenêtre fermée…).
     On retient la hauteur choisie par la personne ; si la page la perd toute seule (sans qu'on ait touché l'écran),
     on la remet aussitôt. Et on note la page et la hauteur pour la prochaine ouverture du logiciel. */
  var lastTouch = 0, holdY = 0, holdKey = '', holdT = 0;
  ['touchstart', 'touchmove', 'wheel', 'mousedown', 'keydown'].forEach(function (ev) { window.addEventListener(ev, function () { lastTouch = Date.now(); }, { passive: true, capture: true }); });
  function onScrollHold() {
    if (restoreT || document.body.style.position === 'fixed') return;
    if (Date.now() - lastTouch < 3000 || !holdKey) { holdY = scrollNow(); holdKey = curKey; }
  }
  window.addEventListener('scroll', onScrollHold, { passive: true });
  document.addEventListener('scroll', function (e) { if (e.target && e.target.classList && e.target.classList.contains('content')) onScrollHold(); }, { passive: true, capture: true });
  /* Chaque touche a son icône, celle de sa tâche (demande du propriétaire, 05/12/2026). Posée toute seule d'après le texte de la touche :
     aucune page n'a à y penser, et une nouvelle touche est servie aussi. Une touche qui a déjà son icône (ou `data-noic`) n'est pas touchée. */
  var BTN_IC = [[/repas/i, 'meal'], [/retour au fournisseur|retour d.articles|rendre|rembours/i, 'undo'], [/^retour|revenir|précédent/i, 'back'], [/fermer/i, 'no'], [/supprim|effac|vider|retir|enlever/i, 'trash'], [/non trait|à traiter|à faire|à trier/i, 'inbox'], [/^non\b|refus|annul|arrêt/i, 'no'],
    [/imprim/i, 'print'], [/télécharg|pdf|export/i, 'download'], [/partag/i, 'share'], [/whatsapp|envoy|prévenir|relanc|message/i, 'send'], [/appel|téléphon/i, 'phone'], [/photo|scann|caméra/i, 'camera'],
    [/espèce/i, 'cash'], [/wave|orange money|mobile money/i, 'phone'], [/chèque/i, 'doc'], [/virement|banque/i, 'bank'], [/crédit/i, 'clock'], [/a payé|pay|encaiss|versement|argent|monnaie/i, 'cash'], [/récep|recevoir/i, 'inbox'], [/enregistr|valider|confirm|^oui\b|créer|terminer|accept|^ok\b|marquer|noter/i, 'check'], [/modifi|corrig|changer|remplacer|renommer|définir/i, 'edit'],
    [/nouveau|nouvelle|ajouter|^\s*[+➕]/i, 'plus'], [/cherch|recherch|trouver/i, 'search'], [/réessay|actualis|recharg|mettre à jour|remettre/i, 'refresh'], [/voir|ouvrir|afficher|détail|fiche|lire/i, 'eye'],
    [/command|achat|fournisseur|livr/i, 'truck'], [/factur|devis|document|relevé/i, 'doc'], [/client|personne|équipe/i, 'user'], [/produit|pièce|stock|rayon|entrepôt/i, 'box'], [/vente|vendre|panier|caisse/i, 'cart'],
    [/alerte|rupture|seuil|manque/i, 'bell'], [/en cours|attente|bientôt|prévu/i, 'clock'], [/reçu|terminé|payé|exécuté|fait/i, 'check'],
    [/journalier|ouvrier/i, 'user'], [/matériel|outil/i, 'wrench'], [/arros|irrig/i, 'drop'], [/engrais/i, 'leaf'], [/traitement/i, 'shield'], [/semence|semis|culture/i, 'sprout'], /* Suivi des cultures (v1041) : avant, ces touches n'avaient qu'une petite flèche */
    [/rendez|date|jour|agenda|semaine|mois|année|^\d{4}$/i, 'cal'], [/atelier|répar|diagnos/i, 'wrench'], [/\bauto\b|véhicule|voiture/i, 'car'], [/agro|fruit|légume|poisson/i, 'leaf'], [/boutique/i, 'cart'],
    [/demandé|rapport|statist|chiffre|bénéfice/i, 'chart'], [/accueil/i, 'home'], [/dépense/i, 'cash'], [/liste|tout|tous/i, 'list']];
  /* Choisir entre les deux sociétés : chaque touche porte le logo, la couleur et le nom de sa société, sans exception
     (demande du propriétaire, 05/12/2026). Toute touche `data-co="SA|SUNUS"` est habillée ici ; une liste déroulante qui ne propose
     que les deux sociétés devient deux touches (la liste reste en dessous, cachée, et garde sa valeur). */
  var CO_LG = { SA: 'img/saloum-automobile.png', SUNUS: 'img/logo-su.png' }, CO_NM = { SA: 'Saloum Automobile', SUNUS: 'Saloum Univers Services Groupe' };
  function coDress() {
    var l = document.querySelectorAll('select:not([data-cod])'), i, b, c;
    for (i = 0; i < l.length; i++) { (function (se) {
      se.setAttribute('data-cod', '1'); var o = se.options; if (o.length !== 2 || o[0].value !== 'SA' || o[1].value !== 'SUNUS') return;
      var box = document.createElement('div'); box.className = 'seg co-wrap co-sel';
      box.innerHTML = ['SA', 'SUNUS'].map(function (k) { return '<button type="button" data-co="' + k + '" class="' + (se.value === k ? 'on' : '') + '">' + CO_NM[k] + '</button>'; }).join('');
      box.onclick = function (e) { var x = e.target.closest('[data-co]'); if (!x) return; e.preventDefault(); se.value = x.getAttribute('data-co'); [].forEach.call(box.children, function (y) { y.classList.toggle('on', y === x); }); se.dispatchEvent(new Event('change', { bubbles: true })); };
      se.style.display = 'none'; se.parentNode.insertBefore(box, se.nextSibling);
    })(l[i]); }
    l = document.querySelectorAll('button[data-co]:not([data-paylink]):not(.co-pick)');
    for (i = 0; i < l.length; i++) {
      b = l[i]; c = b.getAttribute('data-co'); if (!CO_LG[c]) continue;
      var tx = document.createElement('span'); tx.className = 'co-tx'; while (b.firstChild) tx.appendChild(b.firstChild);
      var im = document.createElement('img'); im.className = 'co-lg'; im.alt = ''; im.src = CO_LG[c]; b.appendChild(im); b.appendChild(tx);
      b.classList.add('co-pick'); b.classList.add('co-' + c); if (b.parentNode && b.parentNode.classList) b.parentNode.classList.add('co-wrap');
    }
  }
  /* Petits dessins de couleur (émojis) utilisés comme icônes : remplacés par l'icône du logiciel, à la couleur de la touche. */
  var EMO = { '➕': 'plus', '🔧': 'wrench', '📅': 'cal', '🧾': 'doc', '💳': 'cash', '💬': 'chat', '📌': 'tag', '✏': 'edit', '🍽': 'meal', '✕': 'no', '×': 'no', '←': 'back', '✓': 'check', '✔': 'check' }, EMO_RE = /^\s*(➕|🔧|📅|🧾|💳|💬|📌|✏|🍽|[✕×←✓✔](?=\s*[A-Za-zÀ-ÿ]))️?\s*/; /* ✕ ← ✓ écrits devant un mot deviennent l'icône (avant : « ✕ ✕Fermer », deux croix) ; une petite croix seule (« ✕ » pour retirer une ligne) reste comme elle est */
  function firstText(el) { var w = document.createTreeWalker(el, 4, null, false), n; while ((n = w.nextNode())) if (n.nodeValue && n.nodeValue.trim()) return n; return null; }
  /* Dates affichées jj/mm/aa partout (demande du propriétaire, 09/12/2026 : « la date doit être comme ça jj/mm/aa ») : le téléphone montrait mm/jj/aaaa
     dans les cases de date. Chaque input[type=date] garde son calendrier, mais sa valeur est cachée et réécrite par-dessus en jj/mm/aa (`.su-dt`, `.su-dtv`). */
  function dateTxt(v) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? m[3] + '/' + m[2] + '/' + m[1].slice(2) : ''; }
  /* Contacts du téléphone partout (demande du propriétaire, 10/12/2026 : « le téléphone doit proposer la liste des contacts au lieu de copier-coller,
     pour tout le logiciel, dans tous les endroits ») : chaque case de numéro (type tel ou clavier tel) reçoit la petite touche « 📇 Contacts »
     (sélecteur de contacts du téléphone, Chrome Android ; cachée là où il n'existe pas). Une case qui ne doit pas l'avoir : data-noctc. */
  var CTC = !!(navigator.contacts && navigator.contacts.select), IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  /* iPhone (demande du propriétaire, 10/12/2026 : « Android et iPhone ») : Safari a aussi la liste des contacts, mais il faut l'allumer une fois dans les réglages. */
  function ctcHelp() { sheet('<h2>📇 Contacts sur iPhone</h2><p>Sur iPhone, il faut l\'allumer <b>une seule fois</b> :</p><ol style="line-height:1.7;padding-left:20px">' +
    '<li>Ouvrez <b>Réglages</b> de l\'iPhone.</li><li>Touchez <b>Safari</b> (ou <b>Apps › Safari</b>).</li><li>Tout en bas : <b>Avancé</b>.</li>' +
    '<li><b>Indicateurs de fonctionnalités</b> (ou <b>Fonctionnalités expérimentales</b>).</li><li>Allumez <b>Contact Picker API</b>.</li>' +
    '<li>Fermez puis rouvrez le logiciel <b>dans Safari</b> (ou depuis l\'écran d\'accueil).</li></ol><p class="muted small">Ensuite, la touche « 📇 Contacts » ouvre directement vos contacts, comme sur Android. Dans Chrome sur iPhone, Apple ne le permet pas encore : utilisez Safari.</p><button class="btn full" id="chOk">J\'ai compris</button>',
    function (el, close) { el.querySelector('#chOk').onclick = close; }); }
  window.SU_CTCHELP = ctcHelp;
  function telFix() {
    if (!CTC && !IOS) return;
    [].forEach.call(document.querySelectorAll('input[type=tel]:not([data-ctc]):not([data-noctc]), input[inputmode=tel]:not([data-ctc]):not([data-noctc])'), function (i) {
      i.setAttribute('data-ctc', '1'); if (i.id === 'phN') return;
      /* La touche est DANS la case, à droite (demande du propriétaire, 10/12/2026 : « à l'intérieur, pas à l'extérieur ») */
      var cs = getComputedStyle(i), w = document.createElement('span'); w.className = 'su-telw'; w.style.display = cs.display === 'block' ? 'block' : 'inline-block'; w.style.flex = cs.flex;
      if (cs.display !== 'block') w.style.verticalAlign = 'middle'; if (i.style.width) w.style.width = i.style.width; if (/%$/.test(i.style.width || '')) i.style.width = '100%';
      i.parentNode.insertBefore(w, i); w.appendChild(i);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'su-ctc'; b.textContent = '📇'; b.title = 'Choisir dans les contacts du téléphone'; b.setAttribute('aria-label', 'Contacts');
      b.onclick = function (e) { e.preventDefault(); if (!(navigator.contacts && navigator.contacts.select)) return ctcHelp(); navigator.contacts.select(['name', 'tel'], { multiple: false }).then(function (L) { var c = L && L[0], t = c && (c.tel || [])[0];
        if (!c) return; if (!t) return toast('Ce contact n\'a pas de numéro'); i.value = String(t).replace(/[^\d+]/g, '');
        var nm = i.getAttribute('data-ctcname') && document.getElementById(i.getAttribute('data-ctcname')); if (nm && !nm.value.trim() && (c.name || [])[0]) nm.value = c.name[0]; /* le nom aussi, si la case du nom est vide */
        ['input', 'change'].forEach(function (k) { i.dispatchEvent(new Event(k, { bubbles: true })); }); toast('Numéro ajouté : ' + t + ((c.name || [])[0] ? ' (' + c.name[0] + ')' : '')); }).catch(function () {}); };
      w.appendChild(b);
    });
  }
  function dateFix() {
    [].forEach.call(document.querySelectorAll('input[type=date]:not([data-dt])'), function (i) {
      i.setAttribute('data-dt', '1'); var cs = getComputedStyle(i), w = document.createElement('span'); w.className = 'su-dt'; w.style.display = cs.display === 'block' ? 'block' : 'inline-block'; w.style.flex = cs.flex; if (cs.display !== 'block') w.style.verticalAlign = 'middle'; if (i.style.width) w.style.width = i.style.width; if (/%$/.test(i.style.width || '')) i.style.width = '100%';
      i.parentNode.insertBefore(w, i); w.appendChild(i); var t = document.createElement('span'); t.className = 'su-dtv'; w.appendChild(t);
    });
    [].forEach.call(document.querySelectorAll('.su-dtv'), function (t) { var i = t.previousSibling; if (!i) return; var x = dateTxt(i.value); if (t.textContent !== (x || 'jj/mm/aa')) t.textContent = x || 'jj/mm/aa'; t.classList.toggle('su-dte', !x); });
  }
  document.addEventListener('input', function (e) { if (e.target && e.target.type === 'date') dateFix(); }, true);
  document.addEventListener('change', function (e) { if (e.target && e.target.type === 'date') dateFix(); }, true);
  setInterval(dateFix, 1000);
  function iconize() {
    coDress();
    var l = document.querySelectorAll('button,a.btn,.chip,.at-mini,.ach-mini'), i, b, t, k, j, tn, m, row, soft, tmp;
    for (i = 0; i < l.length; i++) {
      b = l[i]; if (b.hasAttribute('data-noic') || b.querySelector('svg,img')) continue;
      if (b.classList.contains('btn-google') || b.classList.contains('co-pick') || b.classList.contains('at-day') || (b.closest && b.closest('[class*="wa-"],#waDockBox,.wfn'))) continue; /* .wfn : page Tickets Wi-Fi, à l'identique de l'application */
      tn = firstText(b); if (!tn) continue; t = (b.textContent || '').trim();
      row = /(^|\s)(item|tile|tv-row|ach-row|cl-row)(\s|$)/.test(b.className); /* une ligne de liste n'est pas une touche : seulement son émoji */
      m = EMO_RE.exec(tn.nodeValue); k = '';
      if (m) { k = EMO[m[1]]; tn.nodeValue = tn.nodeValue.replace(EMO_RE, ''); }
      else if (row || t.length < 3 || /^[\d\s.,+\-−×:/]+$/.test(t)) continue;
      soft = !b.classList.contains('btn'); /* onglet, choix, petite touche : icône plus discrète */
      if (!k && b.hasAttribute('data-site')) { k = 'shop'; b.classList.add('site-pick'); } /* une boutique : l'icône du magasin */
      if (!k) { k = b.classList.contains('ach-retb') || (soft && /^retours?\b/i.test(t)) ? 'undo' : ''; if (!k) for (j = 0; j < BTN_IC.length; j++) if (BTN_IC[j][0].test(t)) { k = BTN_IC[j][1]; break; } }
      if (!k) k = soft ? 'tag' : 'go';
      if (!I[k]) continue;
      if (k === 'plus') tn.nodeValue = tn.nodeValue.replace(/^\s*\+\s*/, '');
      if (/\S\s*→\s*$/.test(tn.nodeValue)) tn.nodeValue = tn.nodeValue.replace(/\s*→\s*$/, ''); /* « Suivant → » : l'icône suffit (une seule flèche) */
      tmp = document.createElement('span'); tmp.innerHTML = I[k].replace('<svg ', '<svg class="bi" ');
      /* Onglet ou choix sur plusieurs lignes : l'icône reste sur la ligne du mot (la touche ne grandit pas). */
      if (soft && tn.parentNode === b && b.children.length) { tmp.className = 'bi-w'; b.insertBefore(tmp, tn); tmp.appendChild(tn); }
      else tn.parentNode.insertBefore(tmp.firstChild, tn);
    }
  }
  /* Vue dégagée (demande du propriétaire, 05/12/2026) : ce qui ne peut pas servir là où il est ne s'affiche pas, et revient dès qu'il peut servir.
     1. Une liste vide n'a rien à filtrer : ses filtres encore au repos (dates vides, liste sur « Tous… », recherche vide) sont cachés.
        Un filtre déjà réglé reste visible, pour pouvoir le défaire.
     2. Les compteurs d'étapes de l'atelier sont cachés quand ils sont tous à zéro.
     Rien n'est retiré du logiciel : dès qu'une ligne arrive, tout réapparaît. */
  function tidy() {
    var m = document.getElementById('main'); if (!m) return;
    var vis = function (e) { return !!(e.offsetParent || e.getClientRects().length); }, i, e, w;
    var back = m.querySelectorAll('[data-tidy]'); for (i = 0; i < back.length; i++) { back[i].classList.remove('su-hid'); back[i].removeAttribute('data-tidy'); }
    var hide = function (x) { if (x && !x.hasAttribute('data-tidy')) { x.setAttribute('data-tidy', '1'); x.classList.add('su-hid'); } };
    /* Seulement les compteurs eux-mêmes : les touches d'à côté (« Sortis », « Annulés ») restent, elles servent. */
    var fl = m.querySelectorAll('.fl-b'); if (fl.length && [].every.call(fl, function (b) { return b.classList.contains('zero') && !b.classList.contains('on'); })) for (i = 0; i < fl.length; i++) hide(fl[i]);
    var em = [].filter.call(m.querySelectorAll('.empty'), function (x) { return vis(x) && !/chargement|calcul|un instant/i.test(x.textContent); });
    if (!em.length) return;
    var rows = m.querySelectorAll('.item, tbody tr, .tile, .cl-row, .ach-oc, .tv-row'); for (i = 0; i < rows.length; i++) if (vis(rows[i])) return;
    var fs = m.querySelectorAll('input[type=date], input[type=search], select'), cards = [];
    for (i = 0; i < fs.length; i++) {
      e = fs[i]; if (!vis(e) && !(e.tagName === 'SELECT' && e.hasAttribute('data-cod'))) continue;
      if (e.type === 'date' || e.type === 'search') { if (e.value) continue; }
      else { if (e.selectedIndex > 0 || !/^(tou[st]|toutes)\b/i.test(((e.options[0] || {}).text || '').trim())) continue; }
      w = e.closest('label') || e; hide(w); if (w.parentNode && w.parentNode !== m && cards.indexOf(w.parentNode) < 0) cards.push(w.parentNode);
    }
    /* Une carte qui ne contenait que des filtres cachés disparaît aussi. */
    cards.forEach(function (c) { if (c.classList.contains('stack') || c.id === 'main') return; if (![].some.call(c.children, function (k) { return !k.classList.contains('su-hid') && vis(k); })) hide(c); });
  }
  function holdCheck() {
    holdT = 0;
    if (restoreT || holdKey !== curKey || !(holdY > 0) || Date.now() - lastTouch < 3000) return;
    if (document.body.style.position === 'fixed') return; /* une fenêtre est ouverte par-dessus : on n'y touche pas */
    if (Math.abs(scrollNow() - holdY) < 30) return;
    var c = document.querySelector('.content'), h = Math.max(document.documentElement.scrollHeight, c ? c.scrollHeight : 0);
    if (h >= holdY + window.innerHeight * 0.6) putY(holdY);
  }
  /* 6. Longues listes par morceaux : le bouton « Afficher plus » se déclenche tout seul quand on arrive en bas. */
  var moreIO = window.IntersectionObserver ? new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting && !x.target.disabled) { moreIO.unobserve(x.target); x.target.click(); } }); }, { rootMargin: '600px' }) : null;
  function watchMore() { if (!moreIO) return; [].forEach.call(document.querySelectorAll('#moreBtn:not([data-io]), [data-more]:not([data-io])'), function (b) { b.setAttribute('data-io', '1'); moreIO.observe(b); }); }
  /* Lignes horizontales sur téléphone (demande du propriétaire, 15/12/2026 : « plus saines et organisées, les lignes doivent être horizontales ») :
     dans une liste, quand le texte d'une ligne est serré dans une colonne étroite (un ou deux mots par ligne) à côté des montants, des étiquettes
     ou des cases à remplir, toutes les lignes de cette liste passent sur deux étages : le texte sur toute la largeur, le reste dessous, à droite
     (classe it-w, fin de css/app.css). Chaque ligne est mesurée une seule fois (data-hz = la place prise à gauche du texte : photo, heure…).
     Rien n'est retiré ni déplacé dans la page : seule la mise en place change. */
  var rowW = 0, ROW_OWN = /(^|\s)(ln-row|ach-ci|ach-ol)(\s|$)/;
  function rowFix() {
    var W = window.innerWidth, l, i, it, g, k, n, a, b, li, todo = [], hot = [];
    if (W !== rowW) { /* écran tourné ou fenêtre changée : tout est remesuré */
      l = document.querySelectorAll('[data-hz]'); for (i = 0; i < l.length; i++) { l[i].removeAttribute('data-hz'); l[i].removeAttribute('data-hzs'); l[i].classList.remove('it-w'); l[i].style.removeProperty('--lw'); }
      l = document.querySelectorAll('[data-hzl]'); for (i = 0; i < l.length; i++) l[i].removeAttribute('data-hzl');
      rowW = W;
    }
    if (W > 640) return;
    l = document.querySelectorAll('.list>.item:not([data-hz])'); if (!l.length) return;
    for (i = 0; i < l.length; i++) {
      it = l[i]; if (!it.offsetParent) continue; /* pas encore à l'écran : mesurée plus tard */
      g = null; n = 0; a = 0;
      for (k = it.firstElementChild; k; k = k.nextElementSibling) { if (k.classList.contains('grow')) { a++; g = k; n = 0; } else if (g) n++; }
      if (a !== 1 || !n || ROW_OWN.test(it.className) || (it.closest && it.closest('.wfn,#waRoot,#waDockBox'))) { todo.push([it, 'x']); continue; }
      b = g.getBoundingClientRect();
      todo.push([it, Math.max(0, Math.ceil(b.left - it.getBoundingClientRect().left - (parseFloat(getComputedStyle(it).paddingLeft) || 0) + 0.5)), b.width, b.height, (g.textContent || '').length]);
    }
    for (i = 0; i < todo.length; i++) { a = todo[i]; li = a[0].parentNode; if (a[1] !== 'x' && a[2] > 0 && a[2] < 150 && a[3] >= 62 && a[4] >= 28 && !li.hasAttribute('data-hzl') && hot.indexOf(li) < 0) hot.push(li); }
    for (i = 0; i < todo.length; i++) todo[i][0].setAttribute('data-hz', String(todo[i][1]));
    /* v947 : une petite ligne « nom → chiffre » (Total HT … 2 350 000 F) qui tient sur une seule ligne y reste, même dans une liste passée sur deux étages */
    for (i = 0; i < todo.length; i++) { a = todo[i]; if (a[1] === 'x' || !(a[3] > 0 && a[3] < 34 && a[4] < 28)) continue; n = 0; for (k = a[0].firstElementChild; k; k = k.nextElementSibling) { if (!k.classList.contains('grow') && (/^(BUTTON|INPUT|SELECT|TEXTAREA|A|LABEL)$/.test(k.tagName) || k.querySelector('button,input,select,textarea,a'))) n = 1; } if (!n) a[0].setAttribute('data-hzs', '1'); }
    for (i = 0; i < hot.length; i++) hot[i].setAttribute('data-hzl', '1');
    l = document.querySelectorAll('.list[data-hzl]>.item[data-hz]:not(.it-w):not([data-hzs])'); /* toutes les lignes d'une liste marquée, celles d'avant comme les nouvelles */
    for (i = 0; i < l.length; i++) { k = l[i].getAttribute('data-hz'); if (k === 'x') continue; if (+k > 0) l[i].style.setProperty('--lw', k + 'px'); l[i].classList.add('it-w'); }
  }
  window.addEventListener('resize', function () { if (window.innerWidth !== rowW) rowFix(); });
  if (window.MutationObserver) new MutationObserver(function () { if (!holdT) holdT = setTimeout(function () { holdCheck(); watchMore(); iconize(); tidy(); kpiWire(); dateFix(); telFix(); rowFix(); }, 60); }).observe(document.documentElement, { childList: true, subtree: true });
  /* Si on touche l'écran pendant que la page revient à sa place, on laisse la main : l'écran ne saute plus tout seul. */
  ['touchstart', 'wheel', 'mousedown', 'keydown'].forEach(function (ev) { window.addEventListener(ev, function () { if (restoreT) { clearInterval(restoreT); restoreT = 0; endSnap(); } }, { passive: true }); });
  /* Fenêtres par-dessus la page (fiches, détails, alertes) sur téléphone : elles prennent tout l'écran,
     et la touche Retour du téléphone les ferme et laisse la page là où elle était, au lieu de quitter la page.
     Chaque fenêtre ouverte ajoute un pas dans l'historique ; si on la ferme avec la croix, ce pas devient « vide »
     et le Retour suivant le saute tout seul. */
  var OV = [], onDead = false, ovHash = '', menuBack = 0, menuG = '', quitT = 0, quitOn = false, quitKey = '';
  function ovPhone() { return !!(window.matchMedia && window.matchMedia('(max-width:899px)').matches); }
  window.SU_OVER = {
    open: function (closeFn, tag) {
      if (!ovPhone()) return null;
      var o = { close: closeFn }, st = Object.assign({}, history.state, { suOv: Date.now() });
      delete st.suMenu; delete st.suQuit; if (tag) st[tag] = 1; /* tag « suMenu » : le pas du menu, où le Retour revient */
      try { history.pushState(st, ''); OV.push(o); onDead = false; return o; } catch (e) { return null; }
    },
    /* Le pas d'historique existe déjà (Retour jusqu'au menu) : la fenêtre s'y rattache sans en ajouter un. */
    keep: function (closeFn) { var o = { close: closeFn }; OV.push(o); onDead = false; return o; },
    done: function (o) {
      if (!o) return; var i = OV.indexOf(o); if (i < 0) return; OV.splice(i, 1);
      onDead = !!(history.state && history.state.suOv); ovHash = location.hash;
    }
  };
  /* Avant de quitter, sur téléphone, le logiciel demande (demande du propriétaire, 15/12/2026 : « le logiciel sur téléphone, avant de quitter,
     il doit demander de confirmation », v811). Un pas « du bas » (suQuit) est gardé sous la première page : le Retour qui allait quitter y arrive,
     et la question s'affiche. « Rester dans le logiciel » remonte d'un pas ; un 2e Retour du téléphone quitte. Le pas se prépare au premier geste de la personne
     (quitArm) : Chrome saute les pas ajoutés sans geste. Il faut l'API Navigation (Chrome Android) pour savoir qu'on est tout en bas ; sans elle, rien ne change. */
  function quitHide() { var q = document.getElementById('suQuit'); if (q && q.parentNode) q.parentNode.removeChild(q); }
  function quitUp() {
    var st = history.state || {}, up = {}, nv = window.navigation; Object.keys(st).forEach(function (k) { if (k !== 'suQuit') up[k] = st[k]; });
    try { if (!st.suQuit) history.replaceState(Object.assign({}, st, { suQuit: 1 }), ''); if (nv && nv.currentEntry) quitKey = nv.currentEntry.key; history.pushState(up, ''); } catch (e) {}
  }
  function quitAsk() {
    if (document.getElementById('suQuit') || !ovPhone()) return;
    var q = document.createElement('div'); q.id = 'suQuit'; q.className = 'su-quit'; q.setAttribute('role', 'dialog'); q.setAttribute('aria-modal', 'true');
    /* Pas de touche « Quitter » (le propriétaire, 16/12/2026 : « ça ne quitte pas lorsqu'on appuie sur Quitter », v829) : Chrome sur Android interdit à une page
       de fermer l'application dès qu'elle a plus d'un pas d'historique (window.close() refusé, history.back() sans effet tout en bas). Seule la touche Retour
       du téléphone peut quitter : c'est elle le « oui », et la question le dit tout de suite. Ne pas remettre une touche qui ne peut rien faire. */
    q.innerHTML = '<div class="su-quit-b"><b>Quitter le logiciel ?</b>' +
      '<div class="su-quit-k"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M15.5 5 6.5 12l9 7z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>' +
      '<span>Pour quitter, touchez encore la touche <b>Retour</b> du téléphone.</span></div>' +
      '<button type="button" class="btn" id="suQuitNo">Rester dans le logiciel</button></div>';
    document.body.appendChild(q);
    var stay = function () { quitHide(); if (history.state && history.state.suQuit) quitUp(); };
    q.onclick = function (e) { if (e.target === q) stay(); };
    document.getElementById('suQuitNo').onclick = stay;
  }
  /* Le logiciel passe derrière pendant la question (on vient de quitter, ou un appel arrive) : elle est retirée, pour ne pas la retrouver en revenant.
     Le pas du bas se prépare de nouveau au premier geste (quitArm). */
  document.addEventListener('visibilitychange', function () { if (document.hidden) quitHide(); });
  function quitArm(e) {
    if (!quitOn || !ovPhone() || (e && e.target && e.target.closest && e.target.closest('#suQuit'))) return;
    var nv = window.navigation, ua = navigator.userActivation;
    if (!nv || !nv.currentEntry || nv.currentEntry.index !== 0 || (ua && !ua.isActive)) return;
    quitUp();
  }
  ['click', 'touchend', 'keydown'].forEach(function (ev) { document.addEventListener(ev, quitArm, true); });
  /* La flèche « Retour » de la barre du haut, quand il ne reste que le pas du bas : elle ramène au tableau de bord (la question est pour la touche du téléphone). */
  function quitNext() { var nv = window.navigation; try { return !!(quitKey && nv && nv.currentEntry && nv.currentEntry.index === 1 && nv.entries()[0].key === quitKey && !(history.state && history.state.suOv)); } catch (e) { return false; } }
  window.addEventListener('popstate', function (e) {
    if (OV.length) { var o = OV.pop(); try { o.close(true); } catch (x) {} onDead = !!(history.state && history.state.suOv); return; }
    if (e.state && e.state.suQuit) { onDead = false; quitT = Date.now(); quitAsk(); return; }
    if (e.state && e.state.suOv) {
      /* Retour jusqu'au menu : la page d'en dessous va se redessiner (hashchange → route), puis le menu se rouvre (menuRevive). La rubrique d'où l'on vient reste dépliée.
         Sans changement de page dans les 120 ms (même page dessous), ce pas est sauté comme une fenêtre fermée. */
      if (e.state.suMenu && ovPhone()) { var mg = document.querySelector('#menu .mg.open'), t = menuBack = Date.now(); menuG = mg ? mg.getAttribute('data-g') || '' : ''; setTimeout(function () { if (menuBack === t) { menuBack = 0; history.back(); } }, 120); return; }
      history.back(); return;
    }
    /* Un lien du menu change l'adresse : ce n'est pas un Retour, on ne revient pas en arrière (sinon la page ne s'ouvrait pas sur téléphone). */
    if (onDead && location.hash !== ovHash) { onDead = false; return; }
    if (onDead) { onDead = false; history.back(); }
  });
  function route() {
    route.at = Date.now(); checkUpdate(true); /* changer de page = regarder s'il y a une nouvelle version (au plus toutes les 20 s) */
    if (window.SU_GARDE) window.SU_GARDE.leave(); /* la page qu'on quitte reste gardée 7 jours (js/garde.js) */
    savePos(); snapPage(); onDead = false; menuPick = null;
    if (menuBack) { menuBack = 0; route.mb = 1; } /* Retour jusqu'au menu : il se rouvre une fois la page dessinée */
    if (route.mb && menuG) menuPick = { p: (location.hash.replace(/^#\/?/, '') || 'accueil').split('?')[0], g: menuG };
    if (Date.now() - quitT > 700) quitHide(); /* on change de page : la question « Quitter ? » n'a plus lieu d'être */
    while (OV.length) { var ov = OV.pop(); try { ov.close(true); } catch (x) {} }
    var kh = keyHere(); curKey = kh.k;
    S.back = !!kh.back; /* un Retour : la page revient comme on l'a laissée ; sinon (menu, lien) elle repart de zéro, recherche comprise (js/garde.js) */
    clearViewSubs();
    try { salesWatch(); } catch (e) {}
    var parts = (location.hash.replace(/^#\/?/, '') || 'accueil').split('?')[0].split('/');
    var id = parts[0], arg = decodeURIComponent(parts.slice(1).join('/'));
    if (S.wifiOnly && id !== 'wifi') { id = 'wifi'; arg = ''; }
    if (!TITLES[id] || (id === 'echanges' && !OWNERS[S.email] && !S.ro && !((window.SU_HOLDERS || {})[S.email] || {}).agro) || (!S.manager && (id === 'equipe' || id === 'parametres')) || (id === 'notes' && !S.owner && !S.manager && !S.ro) || (!hasPerm('chiffres') && id === 'journal') || (MENU_ROLES[id] && !roleIn(MENU_ROLES[id]) && !(agroOnly() && AGRO_PAGES[id]))) id = 'accueil';
    S.route = id; S.nav = (S.nav || 0) + 1;
    var V = { accueil: viewHome, equipe: viewTeam, journal: viewJournal, compte: viewAccount };
    if (window.SU_VIEWS) Object.keys(window.SU_VIEWS).forEach(function (k) { V[k] = window.SU_VIEWS[k]; });
    /* Si une page ne s'ouvre pas (fichier mal chargé, erreur), on le dit et on propose de recharger, au lieu de rester sur « Chargement… ». */
    /* Le fichier de la page arrive parfois juste après la connexion (téléphone lent, mise à jour) : on attend un peu avant de dire qu'elle ne s'ouvre pas. */
    /* La connexion est parfois retrouvée avant que tous les fichiers du logiciel soient arrivés (vérification du 20/12/2026, v946) : l'accueil s'ouvrait alors sans
       data.js ni le tableau de bord (« Cette page ne s'est pas ouverte : SU_DATA is not defined »), ou une page sans les fichiers dont elle a besoin. Tant que la page
       du navigateur charge encore ses fichiers (tableau.js est le dernier), on attend, pour l'accueil aussi ; au plus 6 secondes, puis comme avant. */
    if (document.readyState === 'loading' && !window.SU_DASH && (route.waitL = (route.waitL || 0) + 1) <= 40) { var navL = S.nav; setTimeout(function () { if (S.nav === navL) route(); }, 150); return; }
    if (typeof V[id] !== 'function' && id !== 'accueil' && (route.wait = (route.wait || 0) + 1) <= 20) { var nav0 = S.nav; setTimeout(function () { if (S.nav === nav0) route(); }, 250); return; }
    route.wait = 0;
    try { if (typeof V[id] !== 'function') throw new Error('page « ' + id + ' » non chargée'); V[id](arg); }
    catch (e) {
      if (window.console) console.error(e);
      var box = document.querySelector('main') || document.getElementById('app');
      if (box) { box.innerHTML = '<div class="card" style="max-width:520px;margin:40px auto;padding:18px;text-align:center"><b>Cette page ne s\'est pas ouverte.</b><div class="small muted" style="margin:8px 0 14px">' + String((e && e.message) || 'erreur').replace(/[<>&]/g, '') + '</div><button class="btn" id="suReload">Recharger</button> <a class="btn ghost" href="#/accueil">Tableau de bord</a></div>'; var rb = document.getElementById('suReload'); if (rb) rb.onclick = function () { location.reload(); }; }
    }
    if (window.SU_GARDE) window.SU_GARDE.arrive(); /* on retrouve ce qu'on faisait, avec un petit rappel */
    if (route.mb) { route.mb = 0; menuRevive(); }
    clearInterval(restoreT); restoreT = 0; window.scrollTo(0, 0);
    holdKey = curKey; holdY = kh.back ? (POS[kh.k] || 0) : 0;
    if (kh.back) restorePos(POS[kh.k], kh.k);
    /* 5. Plus de « Chargement… » sans fin : au bout de 12 secondes, on propose de réessayer. */
    clearTimeout(route.wd); var rk = curKey;
    route.wd = setTimeout(function () {
      if (curKey !== rk) return; var m = document.getElementById('main'); if (!m) return;
      [].forEach.call(m.querySelectorAll('.empty, .muted'), function (x) {
        if (x.children.length || !/^Chargement/.test(x.textContent.trim())) return;
        x.innerHTML = 'Le réseau est lent ou coupé. <button class="btn sm" type="button">Réessayer</button>';
        x.querySelector('button').onclick = function () { route(); };
      });
    }, 12000);
    var todo = null; try { todo = sessionStorage.getItem('su_do'); sessionStorage.removeItem('su_do'); } catch (e) {}
    if (todo) { var tries = 0, t = setInterval(function () { var b = document.getElementById(todo); if (b || ++tries > 20) { clearInterval(t); if (b) b.click(); } }, 150); }
  }
  var viewSubs = [];
  function clearViewSubs() { viewSubs.forEach(function (u) { try { u(); } catch (e) {} }); viewSubs = []; }

  // ---------- Tableau de bord ----------
  /* Actions rapides : boutons normaux, rangés sur deux colonnes, adaptés au rôle de chacun. */
  var QA = {
    vente: ['Nouvelle vente', '#/caisse', 'cart', '', 'caisse'],
    dette: ['Encaisser une dette', '#/clients', 'cash', '', 'clients'],
    cmd: ['Commandes du site', '#/commandes', 'truck', '', 'commandes'],
    liv: ['Mes livraisons', '#/livraisons', 'truck', '', 'livraisons'],
    dep: ['Noter une dépense', '#/depenses', 'doc', 'eN', 'depenses'],
    find: ['Chercher un produit', '#/stock', 'search', '', 'stock'],
    scan: ['Scanner un code', '#/stock', 'qr', 'scanBtn', 'stock'],
    rep: ['Fiche de réception', '#/atelier/fiche', 'wrench', '', 'atelier'],
    rdv: ['Rendez-vous', '#/atelier/rdv', 'cal', '', 'atelier'],
    recv: ['Nouvel achat', '#/achats', 'box', 'aNew', 'achats'],
    prod: ['Nouveau produit', '#/stock', 'plus', 'addBtn', 'stock'],
    compta: ['Comptabilité', '#/compta', 'grid', '', 'compta'],
    jour: ['Ventes du jour', '#/caisse/jour', 'log', '', 'caisse'],
    reord: ['À commander', '#/achats/commander', 'truck', '', 'achats'],
    veh: ['Voitures à l\'atelier', '#/atelier', 'wrench', '', 'atelier']
  };
  var QA_ROLE = {
    owner: ['vente', 'dette', 'cmd', 'dep', 'rep', 'recv', 'compta', 'find'],
    vendeur: ['vente', 'jour'],
    ouvrier: ['veh'],
    magasinier: ['find', 'scan'],
    atelier: ['rep', 'veh', 'rdv'],
    comptable: ['compta', 'dep', 'dette', 'jour', 'recv'],
    agro: ['vente', 'cmd', 'jour'],
    livreur: ['liv']
  };
  /* Actions rapides : grandes icônes, quatre par ligne, nom court (jamais coupé). */
  var QA_SHORT = { liv: 'Livraisons', vente: 'Vendre', dette: 'Encaisser', cmd: 'Commandes', dep: 'Dépense', find: 'Chercher', scan: 'Scanner', rep: 'Réparation', rdv: 'Rendez-vous', recv: 'Achat', prod: 'Produit', compta: 'Comptes', jour: 'Ventes du jour', reord: 'À commander', veh: 'Voitures' };
  function quickActions() {
    if ((window.SU_OPTS || {}).quick === false) return '';
    var list = (QA_ROLE[S.owner || (S.staff && S.staff.role === 'direction') ? 'owner' : (S.staff && S.staff.role)] || []).filter(function (k) {
      var q = QA[k]; if (k === 'scan' && !('BarcodeDetector' in window)) return false; if (k === 'reord' && (window.SU_OPTS || {}).reorder === false) return false;
      return !MENU_ROLES[q[4]] || roleIn(MENU_ROLES[q[4]]);
    });
    if (!list.length) return '';
    return '<div class="hq">' + list.map(function (k) {
      var q = QA[k]; return '<a class="hq-b" href="' + q[1] + '"' + (q[3] ? ' data-do="' + q[3] + '"' : '') + ' title="' + esc(q[0]) + '"><span class="hq-i">' + (I[q[2]] || '') + '</span><span class="hq-t">' + esc(QA_SHORT[k] || q[0]) + '</span></a>';
    }).join('') + '</div>';
  }
  function bindQuick() {
    document.querySelectorAll('.hq-b[data-do]').forEach(function (a) { a.addEventListener('click', function () { try { sessionStorage.setItem('su_do', a.dataset.do); } catch (e) {} }); });
  }
  /* Accueil : bandeau de l'entreprise, « À faire aujourd'hui » (toutes les alertes au même endroit), actions, chiffres, ventes de la semaine. */
  function viewHome() {
    /* Comptes de Saloum Agro pour le responsable agro : recalculés en arrière-plan (au plus toutes les 20 minutes) par ceux qui voient tout. */
    if (S.owner || roleIn(['comptable'])) setTimeout(function () { if (window.SU_ACCT && window.SU_ACCT.agroSnap) window.SU_ACCT.agroSnap(); }, 20000);
    /* Gérant et entreprise : la page d'accueil est la copie du tableau de bord de l'ancien logiciel. */
    if ((hasPerm('chiffres') || agroOnly()) && window.SU_DASH) { shell('accueil', '<div class="stack home"><div id="tbd"></div></div>'); window.SU_DASH.render(document.getElementById('tbd')); return; }
    var today = cap(D_LONG.format(new Date()));
    var first = (S.owner && OWNERS[S.email] && OWNERS[S.email].hello) || (function (w) { var f = /^(el|al|mame|serigne|cheikh|pape|mouhamed)$/i.test(w[0] || '') && w[1] ? w[0] + ' ' + w[1] : w[0] || ''; return f.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }); })(myName().split(' ')); /* « EL HADJ MBOW » → « El Hadj » */
    var role = S.owner ? 'owner' : (S.staff && S.staff.role) || '';
    var can = function (roles) { return roleIn(roles); };
    var money = can(['vendeur', 'comptable', 'agro']);
    var body = '<div class="stack home">' +
      '<div class="hero"><div class="hero-top"><div><div class="hero-d">' + esc(today) + '</div><h1>Bonjour ' + esc(first) + '</h1><div class="hero-s">' + (S.owner ? 'Voici votre entreprise aujourd\'hui' : esc(roleLabel()) + (S.staff.site ? ' · ' + esc(S.staff.site) : '')) + '</div></div>' +
      '<img src="img/icon-192.png" alt="" class="hero-logo" onerror="this.remove()"></div>' +
      (money ? '<div class="hero-k"><a href="#/caisse/jour"><span>Ventes du jour</span><b id="kSales">…</b><small id="kSalesSub">&nbsp;</small></a><a href="#/caisse/jour"><span>Espèces reçues</span><b id="kCash">…</b><small id="kCashSub">&nbsp;</small></a></div>' : '') + '</div>' +
      '<label class="search" id="sWrap">' + I.search + '<input id="bigSearch" type="search" autocomplete="off" placeholder="Chercher une page, un client, une pièce…" aria-label="Recherche"><span class="kbd">Ctrl K</span><div class="results" id="sRes" hidden></div></label>' +
      '<div class="card todo"><div class="card-h"><span>' + I.bell + ' À faire aujourd\'hui</span><span class="badge grey" id="tdN">…</span></div><div class="list" id="tdL"><div class="empty">Vérification…</div></div></div>' +
      quickActions();
    if (S.owner) {
      body += '<div class="card" id="tbd"></div><div class="grid2f hk">' +
        '<a class="card kpi" href="#/clients"><div class="t">Clients me doivent</div><div class="v warn" id="kDebt">…</div><div class="small muted" id="kDebtSub">&nbsp;</div></a>' +
        '<a class="card kpi" href="#/achats"><div class="t">Je dois aux fournisseurs</div><div class="v" id="kSupp">…</div><div class="small muted" id="kSuppSub">&nbsp;</div></a></div>' +
        '<div class="card"><div class="card-h"><span>Ventes des 7 derniers jours</span><b id="wkT"></b></div><div class="wk" id="wk"><div class="empty">Chargement…</div></div></div>' +
        '<div class="grid2f"><div class="card"><div class="card-h">Équipe <a href="#/equipe">Gérer ›</a></div><div class="list" id="teamMini"><div class="empty">Chargement…</div></div></div>' +
        '<div class="card"><div class="card-h">Dernières actions <a href="#/journal">Journal ›</a></div><div class="list" id="recent"><div class="empty">Chargement…</div></div></div></div>';
    }
    body += '</div>';
    shell('accueil', body);
    bindSearch(); bindQuick();

    /* « À faire aujourd'hui » : chaque source ajoute sa ligne ; on ne montre que ce que la personne peut traiter. */
    var T = {}, ORDER = ['liv', 'late', 'cmd', 'rdv', 'ready', 'stock', 'wa']; /* toute ligne posée par setT() doit être ici, sinon elle ne se voit pas (« liv », les missions du livreur, manquait : v957) */
    var drawTodo = function () {
      var el = document.getElementById('tdL'), n = document.getElementById('tdN'); if (!el) return;
      var rows = ORDER.filter(function (k) { return T[k]; }).map(function (k) { var t = T[k]; return '<a class="item td ' + t.c + '" href="' + t.h + '"><span class="td-i">' + t.i + '</span><div class="grow"><b>' + esc(t.t) + '</b>' + (t.s ? '<div class="small muted">' + esc(t.s) + '</div>' : '') + '</div></a>'; });
      el.innerHTML = rows.join('') || '<div class="item td ok"><span class="td-i">' + I.shield + '</span><div class="grow"><b>Tout est à jour</b><div class="small muted">Aucune alerte pour le moment.</div></div></div>';
      if (n) { n.textContent = rows.length || '0'; n.className = 'badge' + (rows.length ? ' out' : ''); }
    };
    var setT = function (k, v) { if (v) T[k] = v; else delete T[k]; drawTodo(); };
    var subs = [];
    var dk = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
    if (can(['agro'])) subs.push(db.collection('orders').where('status', '==', 'nouvelle').onSnapshot(function (q0) { var q = { size: 0 }; q0.forEach(function (d) { if (!agroOnly() || SU_IS_AGRO(d.data().cat)) q.size++; }); setT('cmd', q.size ? { c: 'warn', i: I.truck, t: q.size + ' commande' + (q.size > 1 ? 's' : '') + ' du site à confirmer', s: 'Appeler le client puis confirmer', h: '#/commandes' } : null); }, function () {}));
    if (!S.owner && S.staff && S.staff.role === 'livreur') subs.push(db.collection('deliveries').where('driver', '==', S.email).onSnapshot(function (q) { var n = 0, go = 0; q.forEach(function (d) { var s = d.data().status; if (s === 'confiee' || s === 'enroute' || s === 'probleme') n++; if (s === 'enroute') go++; }); setT('liv', n ? { c: 'warn', i: I.truck, t: n + ' mission' + (n > 1 ? 's' : '') + ' à faire' + (go && go < n ? ', dont ' + go + ' en route' : ''), s: go === n ? 'En route : touchez ici, ouvrez la mission, puis « C\'est fait »' : 'Touchez ici, ouvrez la mission, puis « Je pars »', h: '#/livraisons' } : null); }, function () {}));
    if (can(['atelier'])) {
      subs.push(db.collection('appointments').where('date', '==', dk).onSnapshot(function (q) { var n = 0; q.forEach(function (d) { if (d.data().status === 'prevu') n++; }); setT('rdv', n ? { c: 'info', i: I.cal, t: n + ' rendez-vous à l\'atelier aujourd\'hui', s: '', h: '#/atelier/rdv' } : null); }, function () {}));
      subs.push(db.collection('repairs').where('status', '==', 'terminee').onSnapshot(function (q) { setT('ready', q.size ? { c: 'ok', i: I.wrench, t: q.size + ' véhicule' + (q.size > 1 ? 's' : '') + ' prêt' + (q.size > 1 ? 's' : '') + ' à livrer', s: 'Facturer et prévenir le client', h: '#/atelier' } : null); }, function () {}));
    }
    if (can(['magasinier'])) subs.push(SU_DATA.products.onSnapshot(function (q) {
      if (window.SU_STOCK && SU_STOCK.autoVis) { var avL = []; q.forEach(function (d) { var p = d.data(); if (p.autoVis === true && +p.price > 0) avL.push(Object.assign({ id: d.id }, p)); }); if (avL.length) SU_STOCK.autoVis(avL); } /* créée sans prix : en ligne toute seule dès qu'elle a un prix (v1015) */
      var out = 0; q.forEach(function (d) { var p = d.data(); if (p.unit === 'service' || p.hasVariants) return; if (!window.SU_IS_RECENT(Object.assign({ id: d.id }, p))) return; var al = typeof p.alertAt === 'number' ? p.alertAt : (window.SU_DEFAULT_ALERT || 0); if (p.own && !(p.qty > 0)) return; /* notre production à zéro : en récolte, pas une alerte (v831) */ if (typeof p.qty === 'number' ? p.qty <= al : p.inStock === false) out++; });
      setT('stock', out ? { c: 'warn', i: I.box, t: out + ' pièce' + (out > 1 ? 's' : '') + ' à commander', s: 'Stock épuisé ou presque', h: (window.SU_OPTS || {}).reorder === false ? '#/stock' : '#/achats/commander' } : null);
    }, function () {}));
    if (can(['comptable']) && window.SU_CLIENTS) window.SU_CLIENTS.watchDebts(function (D) {
      var t = 0, n = {}, late = {}, lateT = 0;
      D.sales.forEach(function (x) { if (x.status === 'annulee' || !(x.left > 0)) return; var k = x.clientKey || x.id; t += x.left; n[k] = 1; var at = x.oldAt ? new Date(x.oldAt) : toDate(x.at); if (at && Date.now() - at > 30 * 864e5) { late[k] = 1; lateT += x.left; } });
      var nl = Object.keys(late).length;
      setT('late', nl ? { c: 'out', i: I.cash, t: nl + ' client' + (nl > 1 ? 's' : '') + ' en retard de paiement', s: fmt(lateT) + ' F depuis plus de 30 jours · relancer en un clic', h: '#/clients/relance' } : null);
      setTxt('kDebt', fmt(t) + ' F'); setTxt('kDebtSub', Object.keys(n).length + ' client(s) · Voir ›');
    });
    var W = (window.SU_OPTS || {}).wa || {};
    if (S.owner && W.on && W.lastRun === new Date().toISOString().slice(0, 10)) setT('wa', { c: 'ok', i: I.bell, t: 'Rappels WhatsApp envoyés ce matin', s: 'Le détail est dans le Journal', h: '#/journal' });
    if (!Object.keys(T).length) setTimeout(drawTodo, 2500);
    var dq = db.collection('sales').where('day', '==', dk); if (!can(['comptable'])) dq = dq.where('by', '==', S.email); /* le vendeur ne voit que ses ventes */
    if (money) subs.push(dq.onSnapshot(function (q) {
      var t = 0, n = 0, cash = 0, nc = 0; q.forEach(function (d) { var x = d.data(); if (x.status !== 'annulee') { t += x.total || 0; n++; if (x.pay === 'especes') { cash += x.total || 0; nc++; } } });
      setTxt('kSales', fmt(t) + ' F'); setTxt('kSalesSub', n + ' vente' + (n > 1 ? 's' : '')); setTxt('kCash', fmt(cash) + ' F'); setTxt('kCashSub', nc + ' en espèces');
    }, function () { setTxt('kSales', '—'); setTxt('kCash', '—'); }));
    viewSubs.push.apply(viewSubs, subs);
    if (!S.owner) return;

    if (window.SU_DASH) { var tb = document.getElementById('tbd'); if (tb) window.SU_DASH.render(tb); }
    /* Ventes des 7 derniers jours, en barres. */
    var days = []; for (var i = 6; i >= 0; i--) days.push(new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(Date.now() - i * 864e5)));
    viewSubs.push(db.collection('sales').where('day', '>=', days[0]).onSnapshot(function (q) {
      var tot = {}; days.forEach(function (d) { tot[d] = 0; }); q.forEach(function (d) { var x = d.data(); if (x.status !== 'annulee' && tot[x.day] != null) tot[x.day] += x.total || 0; });
      var max = Math.max.apply(null, days.map(function (d) { return tot[d]; })) || 1, sum = days.reduce(function (t, d) { return t + tot[d]; }, 0), el = document.getElementById('wk'); if (!el) return;
      var J = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
      el.innerHTML = days.map(function (d, k) { var h = Math.round(tot[d] / max * 100); return '<div class="wk-c' + (k === 6 ? ' now' : '') + '" title="' + esc(fmt(tot[d])) + ' F"><div class="wk-v">' + (tot[d] ? esc(tot[d] >= 1e6 ? (Math.round(tot[d] / 1e5) / 10).toString().replace('.', ',') + ' M' : Math.round(tot[d] / 1e3) + ' k') : '') + '</div><div class="wk-b"><i style="height:' + Math.max(tot[d] ? 4 : 2, h) + '%"></i></div><span>' + J[new Date(d + 'T12:00:00').getDay()] + '</span></div>'; }).join('');
      setTxt('wkT', fmt(sum) + ' F');
      if (!sum) el.insertAdjacentHTML('beforeend', '<div class="wk-0">Les ventes s\'afficheront ici, jour par jour.</div>');
    }, function () { var el = document.getElementById('wk'); if (el) el.innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
    viewSubs.push(db.collection('staff').onSnapshot(function (q) {
      var el = document.getElementById('teamMini'); if (!el) return;
      var list = []; q.forEach(function (d) { list.push(d.data()); });
      var rows = Object.keys(OWNERS).map(function (e) { return '<div class="item"><span class="avatar own">' + esc(initials(OWNERS[e].name)) + '</span><div class="grow ellipsis"><b>' + esc(OWNERS[e].name) + '</b></div><span class="badge">' + esc(OWNERS[e].title) + '</span></div>'; });
      list.slice(0, 3).forEach(function (s) { var w = s.status !== 'actif'; rows.push('<div class="item"><span class="avatar' + (w ? ' wait' : '') + '">' + esc(initials(s.name || s.email)) + '</span><div class="grow ellipsis"><b>' + esc(s.name || s.email) + '</b></div><span class="badge' + (w ? ' grey' : '') + '">' + esc((ROLES[s.role] || {}).label || '') + '</span></div>'); });
      if (!list.length) rows.push('<a class="item" href="#/equipe"><div class="grow muted">Aucun gestionnaire. Inviter quelqu\'un ›</div></a>');
      el.innerHTML = rows.join('');
    }));
    viewSubs.push(db.collection('journal').orderBy('at', 'desc').limit(5).onSnapshot(function (q) {
      var el = document.getElementById('recent'); if (!el) return;
      var rows = []; q.forEach(function (d) { var r = d.data(), t = toDate(r.at) || new Date(); rows.push('<div class="item" style="align-items:flex-start"><span class="time">' + D_TIME.format(t) + '</span><div class="grow">' + esc(r.text) + '</div></div>'); });
      el.innerHTML = rows.join('') || '<div class="empty">Aucune action pour le moment.</div>';
    }, function () {}));
    if (window.SU_PURCH) window.SU_PURCH.watch(function (D) { var t = 0, n = 0; D.pur.forEach(function (x) { if (x.left > 0) { t += x.left; n++; } }); Object.keys(D.sup).forEach(function (k) { t -= D.sup[k].oldCredit || 0; }); t = Math.max(0, t); setTxt('kSupp', fmt(t) + ' F'); setTxt('kSuppSub', n + ' achat(s) non soldé(s) · Voir ›'); });
  }
  function bindSearch() {
    var inp = document.getElementById('bigSearch'), res = document.getElementById('sRes'); if (!inp) return;
    var staff = [];
    if (S.owner) db.collection('staff').get().then(function (q) { q.forEach(function (d) { staff.push(d.data()); }); }).catch(function () {});
    var draw = function () {
      var q = inp.value.trim().toLowerCase();
      if (!q) { res.hidden = true; return; }
      var hits = [];
      menus().forEach(function (m) { if (m.id && !m.soon && m.label.toLowerCase().indexOf(q) >= 0) hits.push('<a href="#/' + m.id + '">' + m.ico + '<span>' + esc(m.label) + '</span></a>'); });
      menus().forEach(function (m) { if (m.id && m.soon && m.label.toLowerCase().indexOf(q) >= 0) hits.push('<a href="#/accueil" class="muted">' + m.ico + '<span>' + esc(m.label) + ' · bientôt</span></a>'); });
      staff.forEach(function (s) { if ([s.name, s.email].join(' ').toLowerCase().indexOf(q) >= 0) hits.push('<a href="#/equipe">' + I.team + '<span>' + esc(s.name || s.email) + ' · ' + esc((ROLES[s.role] || {}).label || '') + '</span></a>'); });
      res.innerHTML = hits.slice(0, 8).join('') || '<div class="empty">Aucun résultat pour « ' + esc(inp.value) + ' ».</div>';
      res.hidden = false;
    };
    inp.oninput = draw;
    inp.onkeydown = function (e) { if (e.key === 'Enter') { var a = res.querySelector('a'); if (a) location.hash = a.getAttribute('href'); } if (e.key === 'Escape') { inp.value = ''; draw(); } };
    inp.onblur = function () { setTimeout(function () { res.hidden = true; }, 200); };
  }
  function kpi(t, v, cls, sub) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v ' + cls + '">' + v + '</div><div class="small muted">' + sub + '</div></div>'; }
  function setTxt(id, t) { var e = document.getElementById(id); if (e) e.textContent = t; }

  // ---------- Équipe ----------
  function viewTeam() {
    var own = Object.keys(OWNERS).map(function (e) {
      return '<div class="item"><div class="avatar own">' + esc(initials(OWNERS[e].name)) + '</div><div class="grow"><div class="ellipsis"><b>' + esc(OWNERS[e].name) + '</b></div><div class="small muted ellipsis">' + esc(e) + '</div></div><span class="badge">' + esc(OWNERS[e].title) + '</span></div>';
    }).join('');
    shell('equipe',
      '<div class="stack"><div class="head"><div><h1>Équipe</h1><div class="muted">Les personnes qui ont accès au logiciel, et leur tâche.</div></div><button class="btn" id="invBtn">' + 'Inviter une personne</button></div>' +
      '<div class="label">Propriétaires · voient tout</div><div class="card list">' + own + '</div>' +
      '<div class="label">Gestionnaires</div>' +
      '<label class="search">' + I.search + '<input id="tq" type="search" placeholder="Chercher un nom, un e-mail, une tâche" aria-label="Chercher dans l\'équipe" value="' + esc(S.teamQuery) + '"></label>' +
      '<div class="card list" id="staffList"><div class="empty">Chargement…</div></div>' +
      '<div class="note">' + I.shield + '<span>« Retirer » coupe l\'accès immédiatement, sur tous les appareils. Seuls les propriétaires peuvent inviter ou retirer.</span></div></div>');
    document.getElementById('invBtn').onclick = function () { inviteSheet(); };
    var staff = [], tpf = null, tdf = null;
    var draw = function () {
      var el = document.getElementById('staffList'); if (!el) return;
      var q = S.teamQuery.trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null; if (QR) q = '';
      /* Une personne avec Gmail et numéro (v837) : une seule ligne, la fiche principale (la 2e porte « altOf »). */
      var list = staff.filter(function (s) { return !s.altOf; }).filter(function (s) { return (!tdf || tdf.ok([s.invitedAt, s.createdAt, s.lastSeen, s.updatedAt])) && (!QR || window.SU_FIND.inR(QR, [s.invitedAt, s.createdAt, s.lastSeen, s.updatedAt])) && (!q || (tpf ? tpf.hay({ nom: s.name, mail: [s.email, s.alt || ''].join(' '), role: [(ROLES[s.role] || {}).label, s.site].join(' ') }) : [s.name, s.email, s.alt || '', (ROLES[s.role] || {}).label, s.site].join(' ')).toLowerCase().indexOf(q) >= 0); });
      el.innerHTML = list.length ? list.map(function (s, i) {
        var wait = s.status !== 'actif';
        var r = s.title || (ROLES[s.role] || {}).label || s.role; /* titre écrit sur la fiche (ex. Responsable agro et technique) */
        return '<div class="item"><div class="avatar' + (wait ? ' wait' : '') + '">' + esc(initials(s.name || s.email)) + '</div>' +
          '<div class="grow"><div class="ellipsis"><b>' + esc(s.name || s.email) + '</b></div><div class="small ellipsis" style="color:' + (wait ? 'var(--orange)' : 'var(--gris)') + '">' +
          esc(r) + (s.site ? ' · ' + esc(s.site) : '') + ' · ' + (wait ? 'Invitation en attente' : 'Actif') + ' · ' + (s.alt ? 'Gmail et numéro' : String(s.email || '').charAt(0) === '+' ? 'numéro seulement' : 'Gmail seulement') + '</div></div>' +
          '<button class="btn sm ghost" data-i="' + i + '">Gérer</button></div>';
      }).join('') : '<div class="empty">' + (staff.length ? 'Aucun résultat.' : 'Personne pour le moment. Invitez votre premier gestionnaire.') + '</div>';
      el.querySelectorAll('button[data-i]').forEach(function (b) { b.onclick = function () { manageSheet(list[+b.dataset.i]); }; });
    };
    document.getElementById('tq').oninput = function (e) { S.teamQuery = e.target.value; draw(); };
    /* Petit filtre avant d'écrire : nom, e-mail ou téléphone, tâche. */
    tdf = window.SU_FIND && window.SU_FIND.dateFilter ? window.SU_FIND.dateFilter('tq', 'equipe', function () { draw(); }) : null;
    tpf = window.SU_FIND ? window.SU_FIND.pageFilter('tq', 'equipe', [['tout', 'Tout'], ['nom', 'Nom', 'Nom de la personne'], ['mail', 'E-mail ou téléphone', 'E-mail ou téléphone'], ['role', 'Tâche', 'Tâche ou lieu (ex. Magasinier)']], function () { draw(); }) : null;
    var un = db.collection('staff').onSnapshot(function (q) {
      staff = []; q.forEach(function (d) { staff.push(d.data()); });
      staff.sort(function (a, b) { return (a.status === 'actif' ? 0 : 1) - (b.status === 'actif' ? 0 : 1) || String(a.name || a.email).localeCompare(String(b.name || b.email), 'fr'); });
      draw();
    }, function () { var el = document.getElementById('staffList'); if (el) el.innerHTML = '<div class="empty">Lecture refusée. Publiez les nouvelles règles Firestore.</div>'; });
    viewSubs.push(un);
  }

  /* Fenêtre ouverte : la page derrière reste en place quand on fait défiler. */
  var __lockY = 0, __locks = 0;
  function lockScroll() { if (__locks++) return; __lockY = window.scrollY; var b = document.body.style; b.position = 'fixed'; b.top = -__lockY + 'px'; b.left = '0'; b.right = '0'; b.width = '100%'; b.overflow = 'hidden'; }
  function unlockScroll() { if (!__locks || --__locks) return; var b = document.body.style; b.position = b.top = b.left = b.right = b.width = b.overflow = ''; window.scrollTo(0, __lockY); }
  /* Les listes de choix s'ouvrent dans le logiciel (le propriétaire, 21/12/2026, captures de « Zone de culture » et de « Comment cette culture est arrosée »
     ouvertes dans la fenêtre du téléphone : « ces fenêtres doivent s'ouvrir dans le logiciel comme dans Vente », v951). Sur un écran tactile, toucher une case de
     choix (<select>) n'ouvre plus la fenêtre d'Android ou de l'iPhone : chOpen() montre les choix dans une fenêtre du logiciel (le nom de la case en titre, « Fermer »,
     le choix actuel en vert, une recherche au-dessus de 12 choix ; le Retour du téléphone la ferme). La case reste la même : sa valeur change et « change » est
     envoyé, donc aucune page n'est à modifier. Avec la souris (ordinateur), rien ne change. `data-nochoix` sur une case garde la fenêtre du téléphone. */
  var CHX = null, chT = null, chAt = 0;
  function chOk(s) { return !!(s && s.tagName === 'SELECT' && !s.multiple && !s.disabled && !(s.size > 1) && !s.hasAttribute('data-nochoix')); }
  function chTitle(s) {
    var l = s.closest('label'), t = '';
    if (l) [].forEach.call(l.childNodes, function (n) { if (n === s || (n.nodeType === 1 && (n.contains(s) || /^(SELECT|INPUT|BUTTON|TEXTAREA)$/.test(n.tagName)))) return; if (n.nodeType === 3 || n.nodeType === 1) t += ' ' + n.textContent; });
    if (!t.trim() && s.id) { try { var f = document.querySelector('label[for="' + s.id + '"]'); if (f) t = f.textContent; } catch (e) {} }
    if (!t.trim()) t = s.getAttribute('aria-label') || s.title || '';
    t = t.replace(/\s+/g, ' ').replace(/\s*[*:]+\s*$/, '').trim();
    return t ? t.slice(0, 70) : 'Choisir';
  }
  function chOpen(s) {
    if (CHX || !chOk(s)) return; chAt = Date.now();
    var ae = document.activeElement; if (ae && ae !== document.body && ae !== s && ae.blur) try { ae.blur(); } catch (e) {} /* le clavier se ferme */
    var cur = s.selectedIndex, n = 0, h = '';
    var one = function (o) { if (o.hidden) return; n++; h += '<button type="button" class="su-choix-o' + (o.index === cur ? ' on' : '') + '" data-noic data-i="' + o.index + '"' + (o.disabled ? ' disabled' : '') + '><span>' + esc(o.textContent.replace(/\s+/g, ' ').trim() || '—') + '</span>' + (o.index === cur ? '<i>✓</i>' : '') + '</button>'; };
    [].forEach.call(s.children, function (c) { if (c.tagName === 'OPTGROUP') { h += '<div class="su-choix-g">' + esc(c.label || '') + '</div>'; [].forEach.call(c.children, function (o) { if (o.tagName === 'OPTION') one(o); }); } else if (c.tagName === 'OPTION') one(c); });
    if (!n) return;
    var vals = [].map.call(s.options, function (o) { return o.value; });
    var bg = document.createElement('div'); bg.className = 'sheet-bg su-choix-bg';
    bg.innerHTML = '<div class="su-choix" role="dialog" aria-modal="true"><div class="su-choix-h"><b>' + esc(chTitle(s)) + '</b><button type="button" class="icon-btn btn-fermer su-choix-x" aria-label="Fermer">Fermer</button></div>' +
      (n > 12 ? '<div class="su-choix-q"><input class="input" type="search" placeholder="Chercher dans la liste" data-nogarde></div>' : '') + '<div class="su-choix-l">' + h + '</div></div>';
    var ov = null, closed = false, onKey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    var close = function () { if (closed) return; closed = true; CHX = null; bg.remove(); unlockScroll(); document.removeEventListener('keydown', onKey, true); if (window.SU_OVER) window.SU_OVER.done(ov); };
    var pick = function (i) {
      close(); var t = s;
      if (!t.isConnected && t.id) { var t2 = document.getElementById(t.id); if (t2 && t2.tagName === 'SELECT') t = t2; }
      if (!t.isConnected || !t.options[i] || t.options[i].value !== vals[i]) return; /* la page a été redessinée entre-temps : rien n'est changé */
      try { t.focus({ preventScroll: true }); } catch (e) {}
      if (t.selectedIndex === i) return; t.selectedIndex = i;
      t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true }));
    };
    bg.addEventListener('click', function (e) { if (e.target === bg || e.target.closest('.su-choix-x')) return close(); var b = e.target.closest('.su-choix-o'); if (b && !b.disabled) pick(+b.dataset.i); });
    var q = bg.querySelector('.su-choix-q input'), nz = function (x) { x = String(x || '').toLowerCase(); return x.normalize ? x.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : x; };
    if (q) q.addEventListener('input', function () { var v = nz(q.value.trim()); [].forEach.call(bg.querySelectorAll('.su-choix-o'), function (b) { b.hidden = !!v && nz(b.textContent).indexOf(v) < 0; }); });
    document.addEventListener('keydown', onKey, true); document.body.appendChild(bg); lockScroll(); CHX = bg;
    if (window.SU_OVER) ov = window.SU_OVER.open(close);
    var on = bg.querySelector('.su-choix-o.on'), L = bg.querySelector('.su-choix-l'); if (on && L) L.scrollTop = Math.max(0, on.offsetTop - (L.clientHeight - on.offsetHeight) / 2);
  }
  document.addEventListener('touchstart', function (e) { chT = null; if (CHX || !e.touches || e.touches.length !== 1) return; var s = e.target && e.target.closest ? e.target.closest('select') : null; if (!chOk(s)) return; chT = { s: s, x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() }; }, { capture: true, passive: true });
  document.addEventListener('touchmove', function (e) { var t = chT && e.touches && e.touches[0]; if (chT && (!t || Math.abs(t.clientX - chT.x) > 10 || Math.abs(t.clientY - chT.y) > 10)) chT = null; /* le doigt glisse : on fait défiler, on ne choisit pas */ }, { capture: true, passive: true });
  document.addEventListener('touchcancel', function () { chT = null; }, true);
  document.addEventListener('touchend', function (e) { var c = chT; chT = null; if (!c || !c.s.isConnected || Date.now() - c.at > 900) return; if (e.cancelable) e.preventDefault(); /* pas d'appui de souris ensuite : la fenêtre du téléphone ne s'ouvre pas */ chOpen(c.s); }, { capture: true, passive: false });
  /* Secours : si le téléphone envoie quand même l'appui de souris qui suit le toucher, la fenêtre du téléphone ne s'ouvre pas non plus. */
  document.addEventListener('mousedown', function (e) { var s = e.target && e.target.closest ? e.target.closest('select') : null; if (!chOk(s)) return; if (!(Date.now() - chAt < 900 || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents))) return; e.preventDefault(); if (!CHX) chOpen(s); }, true);
  /* Le détail d'une case de chiffres s'ouvre à droite, comme les tuiles du tableau de bord (demande du propriétaire, 07/12/2026) :
     une fenêtre ouverte juste après avoir touché une .kpi devient un panneau sur toute la hauteur, à droite (sur téléphone : tout l'écran). */
  var kpiAt = 0; document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.kpi') && !e.target.closest('.sheet')) kpiAt = Date.now(); }, true);
  function sideW(min) { var c = document.querySelector('.topbar .tb-pos'), W = document.documentElement.clientWidth, r = c && c.offsetParent ? c.getBoundingClientRect() : null; return Math.round(r && r.left > 0 ? Math.max(min || 0, W - r.left) : Math.min(W * 0.5, Math.max(min || 0, 620))); }
  function sheet(html, onReady) {
    var bg = document.createElement('div'); bg.className = 'sheet-bg';
    if (Date.now() - kpiAt < 1500) { kpiAt = 0; bg.classList.add('kpi-side'); if (window.innerWidth >= 900) bg.style.setProperty('--kw', Math.min(sideW(440), window.innerWidth - 24) + 'px'); }
    bg.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><button class="icon-btn sheet-x btn-fermer" aria-label="Fermer">Fermer</button>' + html + '</div>';
    var ov = null, closed = false, close = function () { if (closed) return; closed = true; if (window.SU_GARDE) window.SU_GARDE.closed(bg.querySelector('.sheet')); bg.remove(); unlockScroll(); document.removeEventListener('keydown', onKey); if (window.SU_OVER) window.SU_OVER.done(ov); };
    var onKey = function (e) { if (e.key !== 'Escape') return; var L = document.querySelectorAll('.sheet-bg'); if (L[L.length - 1] === bg) close(); }; /* seulement la fenêtre du dessus (règle du Retour) */
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    /* Toutes les fenêtres : la molette ou le pavé tactile fait défiler la fenêtre, même quand la souris est à côté (sur la partie grisée). */
    bg.addEventListener('wheel', function (e) { var sh = bg.querySelector('.sheet'); if (!sh || sh.contains(e.target)) return; e.preventDefault(); sh.scrollTop += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY; }, { passive: false });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg); lockScroll();
    if (window.SU_OVER) ov = window.SU_OVER.open(close);
    bg.querySelector('.sheet-x').onclick = close;
    var first = bg.querySelector('input,select,.sheet .btn'); if (first) try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); } /* la fenêtre s'ouvre en haut, même si le premier bouton est en bas */
    onReady(bg.querySelector('.sheet'), close);
    if (window.SU_GARDE) window.SU_GARDE.opened(bg.querySelector('.sheet')); /* une fenêtre commencée reste gardée 7 jours */
    /* En-tête propre de chaque fenêtre : le titre à gauche, « Fermer » à droite, toujours visibles en haut (même en descendant). */
    var shx = bg.querySelector('.sheet'); if (shx && !shx.classList.contains('wz') && !shx.querySelector(':scope>.sheet-head')) {
      var hd = document.createElement('div'), x0 = shx.querySelector(':scope>.sheet-x'), h0 = shx.querySelector(':scope>h2'); hd.className = 'sheet-head';
      /* « Retour » avec sa flèche dans chaque fenêtre (demande du propriétaire, 05/12/2026) : il ramène là où l'on était, comme « Fermer ». */
      var bk = document.createElement('button'); bk.type = 'button'; bk.className = 'sheet-back'; bk.setAttribute('aria-label', 'Retour'); bk.innerHTML = I.back + '<span>Retour</span>'; bk.onclick = close; hd.appendChild(bk);
      if (h0) hd.appendChild(h0); else { var sp = document.createElement('span'); sp.className = 'grow'; hd.appendChild(sp); }
      if (x0) hd.appendChild(x0); shx.insertBefore(hd, shx.firstChild);
    }
  }
  /* Règle du Retour (v955) : une fenêtre ouverte depuis une autre s'ouvre par-dessus, celle du dessous reste là. onTop(fenêtre, f) appelle f() chaque fois que la fenêtre
     du dessous redevient celle du dessus (la fenêtre ouverte par-dessus vient de se fermer) : elle relit alors ce qu'elle montre. Les listes de choix ne comptent pas. */
  function onTop(el, f) {
    var bg = el && el.closest ? el.closest('.sheet-bg') : null; if (!bg || !window.MutationObserver) return;
    var under = false, isTop = function () { var L = document.querySelectorAll('.sheet-bg:not(.su-choix-bg)'); return L[L.length - 1] === bg; };
    var mo = new MutationObserver(function () { if (!document.body.contains(bg)) { mo.disconnect(); return; } if (!isTop()) { under = true; return; } if (under) { under = false; try { f(); } catch (e) {} } });
    mo.observe(document.body, { childList: true });
  }
  /* Questions dans une fenêtre du logiciel (jamais les fenêtres grises du navigateur, qui bloquent tout). */
  /* ---------- Tri des listes de choix (clients, pièces, fournisseurs…) ----------
     Trois façons : A → Z (par défaut), Plus récents, Plus utilisés. Le choix est retenu sur l'appareil, une clé par liste.
     sortBar(clé) donne le petit « Trier : A → Z ▾ » ; sortList(clé, liste, nom, date, id) range la liste ; used(clé, id) compte un choix. */
  var SORTS = [['az', 'A → Z'], ['recent', 'Plus récents'], ['used', 'Plus utilisés']];
  function sortMode(k) { var v = ''; try { v = localStorage.getItem('su_sort_' + k) || ''; } catch (e) {} return SORTS.some(function (x) { return x[0] === v; }) ? v : 'az'; }
  function usedMap(k) { try { return JSON.parse(localStorage.getItem('su_use_' + k) || '{}'); } catch (e) { return {}; } }
  function used(k, id) { if (!id) return; var m = usedMap(k); m[id] = (m[id] || 0) + 1; var ks = Object.keys(m); if (ks.length > 600) ks.sort(function (a, b) { return m[a] - m[b]; }).slice(0, ks.length - 600).forEach(function (x) { delete m[x]; }); try { localStorage.setItem('su_use_' + k, JSON.stringify(m)); } catch (e) {} }
  function tsOf(v) { if (!v) return 0; if (typeof v === 'number') return v; if (v.toMillis) return v.toMillis(); if (v.seconds) return v.seconds * 1000; var t = Date.parse(v); return isNaN(t) ? 0 : t; }
  function sortList(k, list, nameOf, dateOf, idOf) {
    var m = sortMode(k), u = m === 'used' ? usedMap(k) : null;
    /* A → Z : on ne tient pas compte des signes au début (« : », « * », « / »…) ; les noms qui commencent par un chiffre viennent après les lettres. */
    var nm = function (x) { return String(nameOf(x) || '').toLowerCase().replace(/^[^0-9a-zà-ÿ]+/i, ''); }, dg = function (t) { return /^(à|a) compléter/.test(t) ? 2 : /^[0-9]/.test(t) ? 1 : 0; }; /* « À COMPLÉTER » (nom pas encore connu) tout à la fin */
    var az = function (a, b) { var x = nm(a), y = nm(b); return (dg(x) - dg(y)) || x.localeCompare(y, 'fr', { sensitivity: 'base', numeric: true }); };
    return list.slice().sort(m === 'recent' ? function (a, b) { return tsOf(dateOf ? dateOf(b) : 0) - tsOf(dateOf ? dateOf(a) : 0) || az(a, b); }
      : m === 'used' ? function (a, b) { return ((u[idOf(b)] || 0) - (u[idOf(a)] || 0)) || az(a, b); } : az);
  }
  function sortBar(k) { var m = sortMode(k); return '<div class="sort-bar"><label>Trier : <select data-sort="' + esc(k) + '">' + SORTS.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === m ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label></div>'; }
  /* Toucher le petit menu : on retient le choix, et la liste se redessine (événement « su-sort »). */
  document.addEventListener('change', function (e) { var t = e.target; if (!t || !t.dataset || !t.dataset.sort) return; try { localStorage.setItem('su_sort_' + t.dataset.sort, t.value); } catch (er) {} t.dispatchEvent(new CustomEvent('su-sort', { bubbles: true, detail: { key: t.dataset.sort, mode: t.value } })); });
  function ask(msg, okLabel, danger) {
    return new Promise(function (res) {
      var done = false;
      sheet('<h2>' + esc(msg) + '</h2><button class="btn full' + (danger ? ' danger' : '') + '" id="qOk">' + esc(okLabel || 'Oui') + '</button><button class="btn ghost full" id="qNo">Non</button>', function (el, close) {
        var fin = function (v) { if (done) return; done = true; close(); res(v); };
        el.querySelector('#qOk').onclick = function () { fin(true); };
        el.querySelector('#qNo').onclick = function () { fin(false); };
        el.classList.add('sheet-sm'); el.parentElement.classList.add('sm-bg'); /* petite question : au centre */
        el.parentElement.addEventListener('click', function (e) { if (e.target === el.parentElement) fin(false); });
        el.querySelector('.sheet-x').addEventListener('click', function () { fin(false); });
      });
    });
  }
  function askText(title, placeholder, okLabel) {
    return new Promise(function (res) {
      var done = false;
      sheet('<h2>' + esc(title) + '</h2><label class="field"><input class="input" id="qT" maxlength="120" placeholder="' + esc(placeholder || '') + '"></label><button class="btn full" id="qOk">' + esc(okLabel || 'Ajouter') + '</button>', function (el, close) {
        var fin = function (v) { if (done) return; done = true; close(); res(v); };
        var t = el.querySelector('#qT'); t.focus(); el.classList.add('sheet-sm'); el.parentElement.classList.add('sm-bg');
        el.querySelector('#qOk').onclick = function () { var v = t.value.trim(); if (v.length < 2) return toast('Écrivez la désignation'); fin(v); };
        t.addEventListener('keydown', function (e) { if (e.key === 'Enter') el.querySelector('#qOk').click(); });
        el.parentElement.addEventListener('click', function (e) { if (e.target === el.parentElement) fin(null); });
        el.querySelector('.sheet-x').addEventListener('click', function () { fin(null); });
      });
    });
  }
  /* Chef d'entreprise : c'est le gérant qui coche ce qu'il peut voir et faire. */
  var PERMS = [['chiffres', 'Chiffres de l\'entreprise', 'Tableau de bord, bénéfice, journal, créances, achats, dépenses, comptabilité'], ['vendeur', 'Comptoir et ventes', 'Faire des ventes et voir les ventes'],
    ['atelier', 'Atelier', 'Réparations, rendez-vous, confier une voiture à un ouvrier'], ['magasinier', 'Stock', 'Entrées et sorties de stock'], ['agro', 'Boutique Agro', 'Ventes et commandes Agro'],
    ['factures', 'Modifier les factures', 'Changer le client, les articles, les prix, la date, la société et les paiements d\'une facture (ancienne ou nouvelle)'],
    ['patron', 'Tout, comme le gérant', 'Tout voir et tout modifier (prix, produits, annulations), sauf l\'équipe et les paramètres'],
    ['lecture', 'Lecture seule (tout voir)', 'Voit tout le logiciel mais ne change rien. Discute avec le gérant, signale l\'argent reçu, demande des factures. Cochez aussi « Contact avec les clients » pour qu\'il parle aux clients, et « Boutique Agro » pour qu\'il fasse tout l\'agro']];
  function permBox(cur) { cur = cur || []; return '<div class="field" id="pBox"><span>Ce qu\'il peut voir et faire (vous choisissez)</span><div class="roles">' + PERMS.map(function (p) { return '<label class="choice"><input type="checkbox" name="perm" value="' + p[0] + '"' + (cur.indexOf(p[0]) >= 0 ? ' checked' : '') + '><span><b style="font-size:14px">' + esc(p[1]) + '</b><br><span class="small muted">' + esc(p[2]) + '</span></span></label>'; }).join('') + '</div></div>'; }
  function permRead(el) { var l = [].map.call(el.querySelectorAll('input[name=perm]:checked'), function (i) { return i.value; }); if (l.indexOf('lecture') >= 0) return ['lecture'].concat(l.indexOf('agro') >= 0 ? ['agro'] : []); /* lecture seule, avec ou sans tout l'agro */ if (l.indexOf('chiffres') >= 0 && l.indexOf('comptable') < 0) l.push('comptable'); return l; }
  function permToggle(el) { var b = el.querySelector('#pBox'), f = function () { b.hidden = ((el.querySelector('input[name=role]:checked') || {}).value !== 'direction'); }; el.querySelectorAll('input[name=role]').forEach(function (i) { i.addEventListener('change', f); }); f(); }
  function roleChoices(cur) {
    return Object.keys(ROLES).map(function (k) {
      return '<label class="choice"><input type="radio" name="role" value="' + k + '"' + (k === cur ? ' checked' : '') + '><span><b style="font-size:14px">' + esc(ROLES[k].label) + '</b><br><span class="small muted">' + esc(ROLES[k].desc) + '</span></span></label>';
    }).join('');
  }
  /* Sous chaque « Lieu de travail » : le gérant peut ajouter ou retirer un lieu sans quitter la fenêtre. */
  function sitesLink() { return OWNERS[S.email] ? '<button type="button" class="btn sm ghost" data-sites style="margin-top:6px">Ajouter ou retirer un lieu</button>' : ''; }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-sites]'); if (b && window.SU_STOCK && window.SU_STOCK.sitesSheet) { e.preventDefault(); window.SU_STOCK.sitesSheet(); } });
  function siteOptions(cur) { return (window.SU_SITES || []).map(function (s) { return '<option' + (s === cur ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join(''); }

  /* Un ouvrier ou un chef d'atelier de l'équipe apparaît tout seul dans Atelier › Intervenants, relié à son compte :
     rien à retaper (le compte doit être exactement le même, sinon il ne voit pas les voitures qu'on lui confie). */
  function mechLink(mail, name, role, alt) {
    if (role !== 'ouvrier' && role !== 'atelier') return;
    var col = db.collection('mechanics');
    /* Jamais de doublon : on cherche d'abord la même personne (même compte, ou même numéro de téléphone déjà noté à la main). */
    var nine = function (v) { return String(v || '').replace(/\D/g, '').slice(-9); }, k = nine(mail), ka = nine(alt);
    col.get().then(function (q) {
      var d = { email: mail, active: true, updatedAt: Date.now(), updatedBy: S.email }, hit = null;
      /* Gmail et numéro en même temps (v837) : l'autre façon d'entrer est gardée dans « alt », pour que les voitures confiées se voient des deux façons. */
      if (alt) d.alt = alt;
      q.forEach(function (x) { var m = x.data(); if (!hit && (m.email === mail || (alt && (m.email === alt || m.alt === alt)) || (k.length === 9 && (nine(m.phone) === k || nine(m.email) === k)) || (ka.length === 9 && (nine(m.phone) === ka || nine(m.email) === ka)))) hit = x; });
      if (hit) return hit.ref.update(d);
      d.name = name || prettyId(mail); d.phone = mail.charAt(0) === '+' ? prettyId(mail) : (alt && alt.charAt(0) === '+' ? prettyId(alt) : ''); d.specialty = role === 'atelier' ? 'Chef d\'atelier' : 'Mécanicien'; d.notes = ''; d.fromTeam = true;
      return col.add(d);
    }).catch(function () { toast('À ajouter à la main dans Atelier › Intervenants'); });
  }
  function inviteSheet() {
    /* Gmail et numéro en même temps (le propriétaire, 16/12/2026 : le code SMS n'arrivait plus, « je dois aussi inviter tout le monde avec l'adresse Gmail », « et numéros en même temps », v837) :
       avec les deux, deux fiches liées (staff/<gmail> et staff/<numéro>, champs « alt » et « altOf ») : la personne entre avec Google (sans code SMS) ou avec son numéro, mêmes droits. */
    sheet('<h2>Inviter une personne</h2>' +
      '<label class="field"><span>Son adresse Gmail</span><input class="input" id="iGm" type="email" inputmode="email" autocomplete="off" placeholder="prenom.nom@gmail.com"></label>' +
      '<label class="field"><span>Son numéro de téléphone</span><input class="input" id="iMail" type="tel" inputmode="tel" autocomplete="off" placeholder="77 123 45 67"></label>' +
      '<div class="small muted" style="margin:-4px 0 8px">Écrivez les deux si possible : elle entrera avec « Continuer avec Google » (sans code SMS) ou avec son numéro (code SMS). L\'un des deux suffit.</div>' +
      '<label class="field"><span>Nom (facultatif)</span><input class="input" id="iName" type="text" maxlength="80" placeholder="Prénom Nom"></label>' +
      '<div class="field"><span>Sa tâche</span><div class="roles">' + roleChoices('vendeur') + '</div></div>' + permBox([]) +
      '<label class="field"><span>Lieu de travail</span><select class="input su-sites" id="iSite">' + siteOptions() + '</select>' + sitesLink() + '</label>' +
      '<div id="iErr" class="small" style="color:var(--orange)" hidden></div>' +
      '<button class="btn full" id="iGo">Enregistrer l\'invitation</button><button class="btn ghost full" id="iNo">Annuler</button>',
      function (el, close) {
        permToggle(el);
        el.querySelector('#iNo').onclick = close;
        el.querySelector('#iGo').onclick = function () {
          var err = el.querySelector('#iErr');
          var fail = function (m) { err.textContent = m; err.hidden = false; };
          var raw = el.querySelector('#iMail').value.trim(), gm = el.querySelector('#iGm').value.trim().toLowerCase();
          if (raw.indexOf('@') >= 0 && !gm) { gm = raw.toLowerCase(); raw = ''; }
          var ph = raw ? phoneId(raw) : '';
          if (gm && !validEmail(gm)) return fail('Cette adresse Gmail n\'est pas valable.');
          if (raw && !ph) return fail('Ce numéro n\'est pas valable (ex. 77 123 45 67).');
          var mail = gm || ph, alt = gm && ph ? ph : '';
          var name = el.querySelector('#iName').value.trim().slice(0, 80);
          var role = (el.querySelector('input[name=role]:checked') || {}).value;
          var site = el.querySelector('#iSite').value;
          if (!mail || (mail.charAt(0) !== '+' && !validEmail(mail))) return fail('Écrivez son adresse Gmail, son numéro de téléphone (ex. 77 123 45 67), ou les deux.');
          if (OWNERS[mail] || OWNERS[alt]) return fail('Cette adresse est déjà propriétaire.');
          if (!ROLES[role]) return fail('Choisissez une tâche.');
          var perms = role === 'direction' ? permRead(el) : null;
          if (perms && !perms.length) return fail('Cochez au moins une chose qu\'il peut voir.');
          var btn = this; btn.disabled = true;
          var ref = db.collection('staff').doc(mail), ref2 = alt ? db.collection('staff').doc(alt) : null;
          Promise.all([ref.get(), ref2 ? ref2.get() : null]).then(function (g) {
            if (g[0].exists || (g[1] && g[1].exists)) { btn.disabled = false; return fail('Cette personne est déjà dans l\'équipe' + (g[1] && g[1].exists && !g[0].exists ? ' avec son numéro : touchez « Gérer » puis « Ajouter son adresse Gmail »' : '') + '. Utilisez « Gérer ».'); }
            var d = { email: mail, role: role, site: site, active: true, status: 'invité', invitedBy: S.email, invitedAt: TS() };
            if (name) d.name = name;
            if (perms) d.perms = perms;
            var b = db.batch();
            if (alt) { d.alt = alt; b.set(ref2, Object.assign({}, d, { email: alt, alt: '', altOf: mail })); }
            b.set(ref, d);
            return b.commit().then(function () {
              log('equipe', myName() + ' a invité ' + (name || mail) + ' · ' + ROLES[role].label + (alt ? ' (Gmail et numéro)' : ''), { email: mail, role: role });
              mechLink(mail, name, role, alt);
              close(); shareSheet(mail, name, role, alt);
            });
          }).catch(function (e) { btn.disabled = false; fail('Enregistrement refusé (' + esc(e.code || 'erreur') + ').'); });
        };
      });
  }
  function inviteText(name, role, id, alt) {
    var ph = String(id || '').charAt(0) === '+', tel = ph ? id : (String(alt || '').charAt(0) === '+' ? alt : '');
    return 'Bonjour' + (name ? ' ' + name : '') + ', vous êtes invité(e) dans le logiciel de gestion de ' + SU_COMPANY.name + ' comme « ' + ROLES[role].label + ' ».\n' +
      (ph ? 'Ouvrez ce lien, écrivez votre numéro ' + prettyId(id) + ', puis le code reçu par SMS :\n' :
        'Ouvrez ce lien et appuyez sur « Continuer avec Google » avec votre adresse ' + id + ' (pas de code SMS)' + (tel ? ', ou écrivez votre numéro ' + prettyId(tel) + ' puis le code reçu par SMS' : '') + ' :\n') +
      SU_COMPANY.app + '\n\n' + (SU_COMPANY.manager || 'Mandiaye MBOW') + ', gérant · ' + SU_COMPANY.name;
  }
  function shareSheet(mail, name, role, alt) {
    var txt = inviteText(name, role, mail, alt), ph = mail.charAt(0) === '+', tel = ph ? mail : (String(alt || '').charAt(0) === '+' ? alt : '');
    sheet('<h2>Invitation enregistrée</h2><p class="muted" style="margin:0">' + esc(name || mail) + ' peut maintenant entrer. Envoyez-lui le lien :</p>' +
      '<a class="btn full" target="_blank" rel="noopener" href="https://wa.me/' + (tel ? tel.slice(1).replace(/\D/g, '') : '') + '?text=' + encodeURIComponent(txt) + '">Envoyer par WhatsApp</a>' +
      (ph ? '' : '<a class="btn ghost full" href="mailto:' + encodeURIComponent(mail) + '?subject=' + encodeURIComponent('Invitation · Gestion ' + SU_COMPANY.name) + '&body=' + encodeURIComponent(txt) + '">Envoyer par e-mail</a>') +
      '<button class="btn ghost full" id="sCopy">Copier le message</button><button class="btn ghost full" id="sOk">Terminé</button>',
      function (el, close) {
        el.querySelector('#sOk').onclick = close;
        el.querySelector('#sCopy').onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { toast('Message copié'); }, function () { toast('Copie impossible sur cet appareil'); }); };
      });
  }
  function manageSheet(s) {
    if (!s) return;
    /* Gmail et numéro en même temps (v837) : la 2e façon d'entrer s'ajoute ici (fiche liée « altOf »), mêmes droits ; Enregistrer et Retirer touchent les deux fiches. */
    var isPh = String(s.email || '').charAt(0) === '+', pr = function (v) { return String(v || '').charAt(0) === '+' ? prettyId(v) : v; };
    sheet('<h2>' + esc(s.name || s.email) + '</h2><div class="small muted">' + esc(pr(s.email)) + (s.alt ? ' et ' + esc(pr(s.alt)) : '') + ' · ' + (s.status === 'actif' ? 'Actif' : 'Invitation en attente') +
      (toDate(s.lastSeen) ? ' · vu le ' + esc(D_DAY.format(toDate(s.lastSeen))) : '') + '</div>' +
      (s.alt ? '<div class="note small">Elle entre avec « Continuer avec Google » ou avec son numéro (code SMS) : les deux marchent, mêmes droits.</div>' :
        '<div class="field"><span>' + (isPh ? 'Ajouter son adresse Gmail (pour entrer avec Google, sans code SMS)' : 'Ajouter son numéro de téléphone (pour entrer aussi avec son numéro)') + '</span><div class="row" style="gap:6px"><input class="input" id="mAlt" ' + (isPh ? 'type="email" inputmode="email" placeholder="prenom.nom@gmail.com"' : 'type="tel" inputmode="tel" placeholder="77 123 45 67"') + ' autocomplete="off" style="flex:1"><button class="btn ghost" id="mAltGo" type="button">Ajouter</button></div></div>') +
      '<div class="field"><span>Sa tâche</span><div class="roles">' + roleChoices(s.role) + '</div></div>' + permBox(s.perms) +
      '<label class="field"><span>Lieu de travail</span><select class="input su-sites" id="mSite">' + siteOptions(s.site) + '</select>' + sitesLink() + '</label>' +
      '<label class="choice"><input type="checkbox" id="mWa"' + (s.waReply ? ' checked' : '') + '><span><b style="font-size:14px">Contact avec les clients</b><br><span class="small muted">Sans cette case : numéros des clients masqués, pas de bouton WhatsApp ni Appeler, pas de Messages WhatsApp ; les messages au client partent du numéro de l\'entreprise. Avec : elle voit les numéros, appelle, écrit et lit les Messages WhatsApp au nom de l\'entreprise</span></span></label>' +
      '<button class="btn full" id="mSave">Enregistrer</button>' +
      (s.status !== 'actif' ? '<button class="btn ghost full" id="mShare">Renvoyer le lien d\'invitation</button>' : '') +
      ((window.SU_CHIEFS || {})[s.email] ? '<div class="note small">Responsable : son accès est protégé, personne ne peut le retirer.</div>' : '<button class="btn danger full" id="mDel">' + (s.status === 'actif' ? 'Retirer l\'accès' : 'Annuler l\'invitation') + '</button>') +
      '<button class="btn ghost full" id="mNo">Fermer</button>',
      function (el, close) {
        el.querySelector('#mNo').onclick = close;
        permToggle(el);
        if (el.querySelector('#mShare')) el.querySelector('#mShare').onclick = function () { shareSheet(s.email, s.name, s.role, s.alt); }; /* par-dessus (règle du Retour, v956) */
        if (el.querySelector('#mAltGo')) el.querySelector('#mAltGo').onclick = function () {
          var v = el.querySelector('#mAlt').value.trim(), alt = isPh ? v.toLowerCase() : phoneId(v), btn = this;
          if (isPh ? !validEmail(alt) : !alt) return toast(isPh ? 'Écrivez une adresse Gmail valable.' : 'Écrivez un numéro valable (ex. 77 123 45 67).');
          if (OWNERS[alt]) return toast('Cette adresse est déjà propriétaire.');
          btn.disabled = true;
          var ref2 = db.collection('staff').doc(alt);
          ref2.get().then(function (g) {
            if (g.exists) { btn.disabled = false; return toast('Cette adresse ou ce numéro est déjà dans l\'équipe.'); }
            var d = { email: alt, role: s.role, site: s.site || '', active: true, status: 'invité', invitedBy: S.email, invitedAt: TS(), altOf: s.email };
            if (s.name) d.name = s.name; if (s.perms) d.perms = s.perms; if (s.waReply) d.waReply = true; if (s.title) d.title = s.title;
            var b = db.batch(); b.set(ref2, d); b.update(db.collection('staff').doc(s.email), { alt: alt });
            return b.commit().then(function () {
              log('equipe', myName() + ' a ajouté ' + (isPh ? 'l\'adresse Gmail' : 'le numéro') + ' de ' + (s.name || s.email), { email: s.email });
              mechLink(s.email, s.name, s.role, alt);
              /* Voitures déjà confiées : elle les voit aussi en entrant de l'autre façon. */
              db.collection('jobs').where('assignEmails', 'array-contains', s.email).get().then(function (q) { q.forEach(function (x) { x.ref.update({ assignEmails: firebase.firestore.FieldValue.arrayUnion(alt) }).catch(function () {}); }); }).catch(function () {});
              close(); shareSheet(s.email, s.name, s.role, alt);
            });
          }).catch(function (e) { btn.disabled = false; toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
        el.querySelector('#mSave').onclick = function () {
          var role = (el.querySelector('input[name=role]:checked') || {}).value, site = el.querySelector('#mSite').value;
          var perms = role === 'direction' ? permRead(el) : [];
          if (role === 'direction' && !perms.length) return toast('Cochez au moins une chose qu\'il peut voir.');
          var waR = !!el.querySelector('#mWa').checked;
          if (role === s.role && site === s.site && JSON.stringify(perms) === JSON.stringify(s.perms || []) && waR === !!s.waReply) return close();
          var ub = db.batch(); ub.update(db.collection('staff').doc(s.email), { role: role, site: site, email: s.email, perms: perms, waReply: waR });
          if (s.alt) ub.update(db.collection('staff').doc(s.alt), { role: role, site: site, email: s.alt, perms: perms, waReply: waR }); /* la 2e façon d'entrer garde les mêmes droits */
          ub.commit().then(function () {
            if (waR !== !!s.waReply) log('equipe', myName() + (waR ? ' a autorisé ' : ' a retiré à ') + (s.name || s.email) + (waR ? ' à contacter les clients' : ' le droit de contacter les clients'), { email: s.email });
            if (role === 'direction' && JSON.stringify(perms) !== JSON.stringify(s.perms || [])) log('equipe', myName() + ' a choisi ce que voit ' + (s.name || s.email) + ' : ' + perms.filter(function (p) { return p !== 'comptable'; }).map(function (p) { return PERMS.filter(function (x) { return x[0] === p; })[0][1]; }).join(', '), { email: s.email });
            if (role !== s.role) { log('equipe', myName() + ' a changé la tâche de ' + (s.name || s.email) + ' : ' + ((ROLES[s.role] || {}).label || s.role) + ' → ' + ROLES[role].label, { email: s.email }); mechLink(s.email, s.name, role, s.alt); }
            if (site !== s.site) log('equipe', myName() + ' a changé le lieu de ' + (s.name || s.email) + ' : ' + site, { email: s.email });
            close(); toast('Modifications enregistrées');
          }).catch(function (e) { toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
        if (el.querySelector('#mDel')) el.querySelector('#mDel').onclick = function () {
          var b = this;
          if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Confirmer : couper l\'accès de ' + (s.name || s.email); return; }
          if ((window.SU_CHIEFS || {})[s.email]) return toast('Accès protégé : c\'est l\'un des 4 responsables.');
          b.disabled = true;
          var db2 = db.batch(); db2.delete(db.collection('staff').doc(s.email)); if (s.alt) db2.delete(db.collection('staff').doc(s.alt)); /* les deux façons d'entrer sont coupées ensemble */
          db2.commit().then(function () {
            log('equipe', myName() + (s.status === 'actif' ? ' a retiré l\'accès de ' : ' a annulé l\'invitation de ') + (s.name || s.email), { email: s.email });
            close(); toast('Accès retiré');
          }).catch(function (e) { b.disabled = false; toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  // ---------- Journal ----------
  var FILTERS = [['tout', 'Tout'], ['argent', 'Comptabilité'], ['stock', 'Stock'], ['vente', 'Ventes'], ['equipe', 'Équipe'], ['connexion', 'Connexions'], ['annulation', 'Annulations']];
  function viewJournal() {
    shell('journal', '<div class="stack"><div class="head"><div><h1>Journal</h1><div class="muted">Toutes les actions, avec qui, quand et quoi.</div></div></div><div class="chips" id="chips">' + FILTERS.map(function (f) {
      return '<button class="chip' + (S.journalFilter === f[0] ? ' on' : '') + '" data-f="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>' +
      '<label class="search">' + I.search + '<input id="jq" type="search" placeholder="Chercher une personne, un numéro, un produit" aria-label="Chercher dans le journal"></label>' +
      '<div id="jList"><div class="card"><div class="empty">Chargement…</div></div></div>' +
      '<div class="note">' + I.log + '<span>Rien ne s\'efface : chaque action garde qui, quand et quoi. Seuls les propriétaires voient ce journal.</span></div></div>');
    var rows = [], query = '', jpf = null, jdf = null;
    var draw = function () {
      var el = document.getElementById('jList'); if (!el) return;
      var f = S.journalFilter, q = query.trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null; if (QR) q = '';
      var list = rows.filter(function (r) { return (f === 'tout' || r.type === f) && (!jdf || jdf.ok(r.at)) && (!QR || window.SU_FIND.inR(QR, r.at)) && (!q || (jpf ? jpf.hay({ qui: [r.byName, r.by].join(' '), quoi: r.text }) : r.text + ' ' + r.by + ' ' + (r.byName || '')).toLowerCase().indexOf(q) >= 0); });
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
    /* Filtre « Tout ▾ » choisi avant d'écrire, comme les autres recherches. */
    jdf = window.SU_FIND && window.SU_FIND.dateFilter ? window.SU_FIND.dateFilter('jq', 'journal', function () { listen(); }) : null;
    jpf = window.SU_FIND ? window.SU_FIND.pageFilter('jq', 'journal', [['tout', 'Tout'], ['qui', 'Personne', 'Nom de la personne'], ['quoi', 'Action', 'Ce qui a été fait (vente, numéro, produit…)']], function () { draw(); }) : null;
    document.getElementById('jq').oninput = function (e) { query = e.target.value; draw(); };
    /* Sans date : les 300 dernières actions. Avec une période : toutes les actions de la période (jusqu'à 2 000). */
    var un = null, listen = function () {
      if (un) un(); var r = jdf && jdf.on() ? jdf.range() : ['', ''], qy = db.collection('journal').orderBy('at', 'desc');
      if (r[0]) qy = qy.where('at', '>=', firebase.firestore.Timestamp.fromDate(new Date(r[0] + 'T00:00:00Z')));
      if (r[1]) qy = qy.where('at', '<', firebase.firestore.Timestamp.fromDate(new Date(new Date(r[1] + 'T00:00:00Z').getTime() + 864e5)));
      var el0 = document.getElementById('jList'); if (el0 && (r[0] || r[1])) el0.innerHTML = '<div class="card"><div class="empty">Chargement…</div></div>';
      un = qy.limit(r[0] || r[1] ? 2000 : 300).onSnapshot(function (q) {
        rows = []; q.forEach(function (d) { rows.push(d.data()); }); draw();
      }, function () { var el = document.getElementById('jList'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture refusée. Publiez les nouvelles règles Firestore.</div></div>'; });
    };
    listen();
    viewSubs.push(function () { if (un) un(); });
  }

  // ---------- Mon compte ----------
  function viewAccount() {
    shell('compte', '<div class="stack" style="max-width:560px"><div class="head"><h1>Mon compte</h1></div><div class="card list"><div class="item"><div class="avatar' + (S.owner ? ' own' : '') + '">' + esc(initials(myName())) + '</div><div class="grow"><b>' + esc(myName()) + '</b><div class="small muted">' + esc(S.email) + '</div></div><span class="badge">' + esc(roleLabel()) + '</span></div></div>' +
      '<div class="card list"><div class="item"><div class="grow"><b>Ce que vous voyez</b><div class="small muted">' + (S.owner ? 'Tout le logiciel : ventes, stock, atelier, comptabilité, équipe et journal. Vous invitez et retirez le personnel.' : esc((ROLES[S.staff.role] || {}).desc || '') + (S.staff.site ? ' · ' + esc(S.staff.site) : '')) + '</div></div></div>' +
      '<div class="item"><div class="grow"><b>Installer sur le téléphone</b><div class="small muted">Dans Chrome : menu ⋮ puis « Ajouter à l\'écran d\'accueil ». Le logiciel s\'ouvre alors comme une application.</div></div></div></div>' +
      (S.owner ? '' : '<div class="note">' + I.shield + '<span>Votre accès a été donné par le gérant. Lui seul peut le modifier ou le retirer.</span></div>') +
      (window.SU_LOCK && !window.SU_LOCK.phone ? '<button class="btn ghost full" id="lkSet">Verrouillage de l\'écran (après 30 minutes)</button>' : '') +
      '<button class="btn ghost full" id="outBtn">Se déconnecter</button>' +
      '<p class="small muted" style="text-align:center">' + esc(SU_COMPANY.name) + ' · ' + esc(SU_COMPANY.motto) + '</p></div>');
    document.getElementById('outBtn').onclick = function () { signOut(); };
    var lk = document.getElementById('lkSet'); if (lk) lk.onclick = function () { window.SU_LOCK.setup(); };
  }


  // ---------- Barre du haut : caisse, installer, résumé du jour, mode sombre, plein écran, compte ----------
  var SV = function (d) { return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  var TB = {
    calc: SV('<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>'),
    down: SV('<path d="M12 4v11"/><path d="M7.5 11l4.5 4.5 4.5-4.5"/><path d="M5 20h14"/>'),
    pie: SV('<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>'),
    bulb: SV('<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.300 1.100 2.200h5c0-.900.4-1.600 1.100-2.200A6 6 0 0 0 12 3z"/>'),
    sun: SV('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400"/>'),
    full: SV('<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>'),
    small: SV('<path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/>'),
    chev: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    gear: SV('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.100-1.300l2-1.500-2-3.400-2.300.900a7 7 0 0 0-2.200-1.300L14 3h-4l-.400 2.400a7 7 0 0 0-2.200 1.300l-2.300-.900-2 3.400 2 1.500a7 7 0 0 0 0 2.600l-2 1.500 2 3.400 2.300-.900a7 7 0 0 0 2.200 1.300L10 21h4l.400-2.400a7 7 0 0 0 2.200-1.300l2.300.900 2-3.400-2-1.500c.100-.400.100-.900.100-1.300z"/>'),
    fold: SV('<path d="M4 6h16"/><path d="M10 12h10"/><path d="M4 18h16"/><path d="M7 9.500L4.500 12 7 14.500"/>'),
    out: SV('<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M16 8l4 4-4 4"/><path d="M20 12H10"/>')
  };
  /* wa-fold : WhatsApp est ouvert à côté sur un écran pas très large, le menu reste plié pour laisser la place aux pages (js/wamsg.js). */
  function folded() { try { return localStorage.getItem('su_fold') === '1' || document.body.classList.contains('wa-fold'); } catch (e) { return false; } }
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; });
  function theme() { try { return localStorage.getItem('su_theme') === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; } }
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', t === 'dark' ? '#0f140e' : '#173d12');
    var b = document.getElementById('tbTheme'), l = document.getElementById('tbThemeL'), txt = t === 'dark' ? 'Mode clair' : 'Mode sombre';
    if (b) { b.innerHTML = t === 'dark' ? TB.sun : TB.bulb; b.title = txt; b.setAttribute('aria-label', txt); }
    if (l) { l.textContent = txt; var ic = l.previousElementSibling; if (ic) ic.outerHTML = t === 'dark' ? TB.sun : TB.bulb; }
  }
  applyTheme(theme());
  function fullNow() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function paintFull() { var b = document.getElementById('tbFull'); if (!b) return; var on = fullNow(), txt = on ? 'Quitter le plein écran' : 'Plein écran'; b.innerHTML = on ? TB.small : TB.full; b.title = txt; b.setAttribute('aria-label', txt); }
  document.addEventListener('fullscreenchange', paintFull); document.addEventListener('webkitfullscreenchange', paintFull);
  function daySummary() {
    var dk = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()), t0 = firebase.firestore.Timestamp.fromDate(new Date(dk + 'T00:00:00Z'));
    var MODE = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Banque', cheque: 'Chèque', livraison: 'À la livraison' };
    var line = function (l, v, cls) { return '<div class="item"><span class="grow' + (cls === 'b' ? '' : ' muted') + '">' + (cls === 'b' ? '<b>' + l + '</b>' : l) + '</span><b' + (cls === 'b' ? ' style="font-size:17px"' : '') + '>' + v + '</b></div>'; };
    sheet('<h2>Résumé du jour</h2><div class="small muted">' + esc(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', dateStyle: 'full' }).format(new Date())) + '</div><div id="dsB" style="margin-top:10px"><div class="empty">Calcul…</div></div>' +
      '<a class="btn ghost full" href="#/accueil" id="dsGo" style="margin-top:10px">Voir le tableau de bord</a><button class="btn full" id="dsOk" style="margin-top:8px">Fermer</button>', function (el, close) {
        el.querySelector('#dsOk').onclick = close; el.querySelector('#dsGo').onclick = close;
        var safe = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { l.push(d.data()); }); return l; }).catch(function () { return null; }); };
        Promise.all([safe(db.collection('sales').where('day', '==', dk)), safe(db.collection('payments').where('at', '>=', t0)), safe(db.collection('expenses').where('date', '==', dk)), (hasPerm('chiffres') && window.SU_DATA ? window.SU_DATA.priv.get().then(function (q) { var c = {}; q.forEach(function (d) { c[d.id] = +d.data().cost || 0; }); return c; }).catch(function () { return null; }) : Promise.resolve(null))]).then(function (r) {
          var box = el.querySelector('#dsB'); if (!box) return;
          if (!r[0] || !r[1] || !r[2]) { box.innerHTML = '<div class="empty">Lecture impossible pour le moment. Réessayez dans un instant.</div>'; return; }
          var n = 0, tot = 0, credit = 0, cash = {}, add = function (m, v) { if (!v) return; var k = MODE[m] || m || 'Espèces'; cash[k] = (cash[k] || 0) + v; };
          r[0].forEach(function (s) { if (s.status === 'annulee' || s.legacy) return; n++; tot += s.total || 0; if (s.pay === 'credit') credit += s.total || 0; else add(s.pay, s.total || 0); });
          var debts = 0, paidOnCredit = 0; r[1].forEach(function (p) { var same = r[0].some(function (s) { return s.no && s.no === p.saleNo; }); if (same) paidOnCredit += p.amount || 0; else debts += p.amount || 0; add(p.mode, p.amount || 0); });
          var exp = 0; r[2].forEach(function (x) { if (x.status !== 'annulee' && !x.legacy) exp += x.amount || 0; });
          var inn = Object.keys(cash).reduce(function (t, k) { return t + cash[k]; }, 0), F = function (v) { return fmt(v) + ' F'; };
          box.innerHTML = '<div class="card list">' + line('Ventes du jour · ' + n + ' facture' + (n > 1 ? 's' : ''), F(tot), 'b') + line('dont vendu à crédit, pas encore payé', F(Math.max(0, credit - paidOnCredit))) + '</div>' +
            '<div class="card list" style="margin-top:10px">' + line('Argent reçu aujourd\'hui', F(inn), 'b') + Object.keys(cash).map(function (k) { return line(esc(k), F(cash[k])); }).join('') + (debts ? line('dont anciennes dettes payées', F(debts)) : '') + '</div>' +
            '<div class="card list" style="margin-top:10px">' + line('Dépenses du jour', F(exp)) + line('Reçu moins dépenses', (inn - exp < 0 ? '− ' : '') + F(Math.abs(inn - exp)), 'b') + '</div>' +
            (function () {
              /* Bénéfice du jour : ventes − prix d'achat des pièces vendues − dépenses. Réservé à ceux qui voient les chiffres. */
              var C = r[3]; if (!C) return '<div class="small muted" style="margin-top:8px">Le bénéfice réel (avec le prix d\'achat des pièces) se lit sur le tableau de bord.</div>';
              var cost = 0, miss = 0; r[0].forEach(function (s) { if (s.status === 'annulee' || s.legacy) return; (s.items || []).forEach(function (i) { if (!i.pid) return; var k = C[i.pid]; if (k > 0) cost += (+i.qty || 0) * k; else miss++; }); });
              var ben = tot - cost - exp;
              return '<div class="card list" style="margin-top:10px">' + line('Prix d\'achat des pièces vendues', F(Math.round(cost))) + line('Bénéfice du jour', '<span style="color:' + (ben < 0 ? '#c1502a' : '#1f6f2a') + '">' + (ben < 0 ? '− ' : '') + F(Math.abs(Math.round(ben))) + '</span>', 'b') + '</div>' +
                '<div class="small muted" style="margin-top:8px">Ventes − prix d\'achat − dépenses du jour.' + (miss ? ' ' + miss + ' article(s) vendu(s) sans prix d\'achat : comptés à 0 F.' : '') + ' Les salaires et le détail se lisent sur le tableau de bord.</div>';
            })();
        });
      });
  }
  function bindTop() {
    var $ = function (id) { return document.getElementById(id); }, menu = $('tbMenu'), ub = $('tbUser');
    var shut = function () { if (menu && !menu.hidden) { menu.hidden = true; ub.setAttribute('aria-expanded', 'false'); } };
    if (ub) ub.onclick = function (e) { e.stopPropagation(); menu.hidden = !menu.hidden; ub.setAttribute('aria-expanded', String(!menu.hidden)); };
    if (!bindTop.done) { bindTop.done = true; document.addEventListener('click', function (e) { var m = document.getElementById('tbMenu'); if (m && !m.hidden && !m.contains(e.target)) { m.hidden = true; var u = document.getElementById('tbUser'); if (u) u.setAttribute('aria-expanded', 'false'); } }); }
    var act = {
      tbInst: function () {
        if (installEvt) { installEvt.prompt(); installEvt.userChoice.then(function () { installEvt = null; }); return; }
        var alone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
        sheet('<h2>Installer l\'application</h2>' + (alone ? '<div class="muted">L\'application est déjà installée sur cet appareil.</div>' :
          '<div class="muted">Pour ouvrir le logiciel comme une application, avec son icône :</div><div class="card list" style="margin-top:10px">' +
          '<div class="item"><span class="grow"><b>Ordinateur (Chrome ou Edge)</b><div class="small muted">Touchez les trois points en haut à droite du navigateur, puis « Applications » ou « Installer Gestion SU ».</div></span></div>' +
          '<div class="item"><span class="grow"><b>Téléphone Android</b><div class="small muted">Touchez les trois points du navigateur, puis « Ajouter à l\'écran d\'accueil ».</div></span></div>' +
          '<div class="item"><span class="grow"><b>iPhone</b><div class="small muted">Dans Safari, touchez le bouton de partage, puis « Sur l\'écran d\'accueil ».</div></span></div></div>') +
          '<button class="btn full" id="inOk" style="margin-top:10px">Fermer</button>', function (el, close) { el.querySelector('#inOk').onclick = close; });
      },
      tbSum: daySummary,
      tbTheme: function () { var t = theme() === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('su_theme', t); } catch (e) {} applyTheme(t); },
      tbFull: function () {
        var d = document, el = d.documentElement;
        if (fullNow()) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
        else { var rq = el.requestFullscreen || el.webkitRequestFullscreen; if (rq) { var pr = rq.call(el); if (pr && pr.catch) pr.catch(function () { toast('Plein écran impossible sur cet appareil'); }); } else toast('Plein écran impossible sur cet appareil'); }
      }
    };
    Object.keys(act).forEach(function (k) { var b = $(k); if (b) b.onclick = act[k]; });
    var lay = $('lay'), fb = $('tbFold'), setFold = function (on) { lay.classList.toggle('fold', on); try { localStorage.setItem('su_fold', on ? '1' : '0'); } catch (e) {} };
    if (fb) fb.onclick = function () { setFold(!lay.classList.contains('fold')); };
    /* Menu plié : toucher une rubrique le déplie d'abord (la rubrique s'ouvre ensuite toute seule). */
    var mn = $('menu'); if (mn) mn.addEventListener('click', function (e) { if (lay.classList.contains('fold') && e.target.closest('.mg-h')) { setFold(false); var g = e.target.closest('.mg'); if (g && g.classList.contains('open')) e.stopPropagation(); } }, true);
    if (menu) { menu.querySelectorAll('[data-do]').forEach(function (b) { b.onclick = function () { shut(); act[b.dataset.do](); }; }); menu.querySelectorAll('a').forEach(function (x) { x.onclick = shut; }); }
    var out = $('tbOut'); if (out) out.onclick = function () { shut(); signOut(); };
    applyTheme(theme()); paintFull();
  }

  // ---------- Outils partagés avec les modules (stock, commandes, caisse) ----------
  /* Contact avec les clients : le gérant, et seulement les personnes qu'il a cochées dans Équipe.
     Pour les autres : pas de bouton WhatsApp ni Appeler vers un client, les numéros des clients sont masqués,
     et les messages au client partent du numéro de l'entreprise (« Prévenir le client »). Les fournisseurs ne sont pas concernés. */
  /* Les 4 responsables (SU_CHIEFS : Mandiaye, Cheikh, Abdoulaye, Elhadji) voient toujours les numéros des clients en entier (décision du propriétaire, 18/12/2026, v876). */
  function isChief() { var C = window.SU_CHIEFS || {}, e = S.email || '', d = e.replace(/\D/g, ''); if (C[e]) return true; return !!d && Object.keys(C).some(function (k) { return d.slice(-9) === C[k].phone; }); }
  function canContact() { return !!S.manager || isChief() || !!(S.staff && S.staff.waReply); }
  var COMPANY_NUMS = ['779483690', '775374030', '766289624', '762600792', '777281699'];
  var PH_RX = /(?:\+?221[\s.]?|\b)(7[05678])[\s.]?(\d{3})[\s.]?(\d{2})[\s.]?(\d{2})\b/g;
  function maskText(t) { return t.replace(PH_RX, function (m, a, b, c, d) { return COMPANY_NUMS.indexOf(a + b + c + d) >= 0 ? m : a + ' ••• •• ' + d; }); }
  function maskNode(root) {
    if (!root || canContact() || /^#\/(achats|chargements)/.test(location.hash)) return; /* Achats et Chargements : numéros des fournisseurs et des vendeurs toujours en entier (pour choisir le bon et les appeler) */
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { var p = n.parentNode; if (!p || /^(SCRIPT|STYLE|TEXTAREA|INPUT|OPTION)$/.test(p.nodeName) || (p.closest && p.closest('[data-sup],[contenteditable]'))) return NodeFilter.FILTER_REJECT; return /\d{2}/.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP; } }), n, l = [];
    while ((n = w.nextNode())) l.push(n);
    l.forEach(function (x) { var v = x.nodeValue, m = maskText(v); if (m !== v) x.nodeValue = m; }); /* on n'écrit que si le texte change, sinon la surveillance tournerait sans fin */
  }
  var maskObs = null;
  function applyContact() {
    var no = !canContact(); document.body.classList.toggle('su-nocontact', no);
    if (no && !maskObs && window.MutationObserver) {
      maskObs = new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === 'characterData') maskNode(m.target.parentNode); else m.addedNodes.forEach(function (x) { maskNode(x.nodeType === 3 ? x.parentNode : x); }); }); });
      maskObs.observe(document.body, { childList: true, subtree: true, characterData: true }); maskNode(document.body);
    } else if (!no && maskObs) { maskObs.disconnect(); maskObs = null; }
  }
  /* Ouvrir WhatsApp vers un client : bloqué sans la case. Les fournisseurs passent (window.SU_SUPPLIER). */
  /* Messages aux clients : toujours le numéro WhatsApp de l'entreprise pour nous écrire (une seule fois par message). */
  var WA_NUM = '76 628 96 24';
  function waLine(t) {
    t = String(t || ''); if (!/^Bonjour/.test(t) || /invit[ée]/i.test(t) || /76\s?628\s?96\s?24/.test(t)) return t;
    var L = t.replace(/\s+$/, '').split('\n'), last = L[L.length - 1];
    var line = 'Pour nous écrire sur WhatsApp : ' + WA_NUM;
    /* Avant la signature (dernière ligne courte sans point), sinon à la fin. */
    if (L.length > 1 && last.length < 60 && !/[.!?:]$/.test(last)) L.splice(L.length - 1, 0, line); else L.push(line);
    return L.join('\n');
  }
  window.SU_WALINE = waLine;
  function waUrl(u) {
    var m = /^(https:\/\/wa\.me\/[^?]*\?(?:.*&)?text=)([^&]*)(.*)$/.exec(String(u || '')); if (!m) return u;
    try { return m[1] + encodeURIComponent(waLine(decodeURIComponent(m[2].replace(/\+/g, ' ')))) + m[3]; } catch (e) { return u; }
  }
  var openW = window.open;
  window.open = function (u) {
    if (!canContact() && /wa\.me\//.test(String(u || '')) && !window.SU_SUPPLIER) { toast('Le contact avec les clients passe par le numéro de l\'entreprise.'); return null; }
    var args = [].slice.call(arguments); if (!window.SU_SUPPLIER && /wa\.me\//.test(String(u || ''))) args[0] = waUrl(u);
    window.SU_SUPPLIER = false; return openW.apply(window, args);
  };
  document.addEventListener('click', function (e) {
    var l = e.target.closest && e.target.closest('a[href^="https://wa.me/"],a[href^="tel:"]'); if (!l || l.closest('[data-sup]')) return;
    if (canContact()) { if (/^https:\/\/wa\.me\//.test(l.href)) l.href = waUrl(l.href); return; }
    e.preventDefault(); e.stopPropagation(); toast('Le contact avec les clients passe par le numéro de l\'entreprise.');
  }, true);
  /* « Prévenir le client » : le message part du numéro de l'entreprise (texte fixe). Si Meta ne l'a pas encore accepté, la demande attend chez le gérant. */
  function notifyClient(x, pdf) {
    var W = ((window.SU_OPTS || {}).wa || {}), to = String(x.phone || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1');
    /* Le logiciel envoie à tout le monde (demande du propriétaire, 05/12/2026) : Sénégal (9 chiffres) ou étranger, avec l'indicatif du pays. */
    if (!/^\d{10,15}$/.test(to)) { toast('Pas de numéro WhatsApp valable (pour l\'étranger, mettez l\'indicatif du pays)'); return Promise.reject({ error: 'numéro' }); }
    if (!W.phoneId) { toast('Le numéro de l\'entreprise n\'est pas réglé dans Paramètres'); return Promise.reject({ error: 'réglage' }); }
    var q = 'phoneId=' + encodeURIComponent(W.phoneId) + '&to=' + to + '&kind=' + (pdf ? 'doc' : 'pret') + '&name=' + encodeURIComponent(x.name || '') + '&title=' + encodeURIComponent(x.title || '') + '&plate=' + encodeURIComponent(x.plate || '') + '&byName=' + encodeURIComponent(myName()) + '&contact=' + encodeURIComponent(x.contact || W.reply || '') + (x.file ? '&file=' + encodeURIComponent(x.file) : '') + (x.long ? '&long=1' : ''); /* long : détails du document (envois entre Mandiaye et Ablaye) ; x.contact : le numéro à appeler écrit dans ce message (sinon celui des Paramètres) */
    return firebase.auth().currentUser.getIdToken().then(function (tok) {
      return fetch(RELAY + '/wa/notify' + (pdf ? '?' + q : ''), { method: 'POST', headers: { 'Content-Type': pdf ? 'application/pdf' : 'application/json', Authorization: 'Bearer ' + tok }, body: pdf || JSON.stringify({ phoneId: W.phoneId, to: to, kind: 'pret', name: x.name, plate: x.plate, byName: myName(), contact: W.reply || '' }) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { j.status = r.status; throw j; } return j; }); }).then(function (j) {
      log('relance', myName() + (pdf ? ' a fait envoyer « ' + (x.title || 'un document') + ' » à ' : ' a fait prévenir que le véhicule ' + (x.plate || '') + ' est prêt : ') + (x.name || 'client') + (j.queued ? ' (en attente chez le gérant)' : ' (parti du numéro de l\'entreprise)'));
      toast(j.queued ? 'Demande envoyée au gérant : il fera partir le message.' : 'Message envoyé depuis le numéro de l\'entreprise.');
      return j;
    }).catch(function (e) { toast('Non envoyé : ' + ((e && e.error) || 'erreur')); throw e; });
  }
  /* Payer avec plusieurs moyens (demande du propriétaire, 06/12/2026) : des lignes « moyen + montant » qu'on ajoute et qu'on retire,
     avec ce qui est payé et ce qui reste. Utilisé partout où l'on vend ou encaisse une facture (caisse, facture de l'atelier,
     paiement d'une facture à crédit), jamais dans les devis. get() rend [{ m: moyen, a: montant }], les moyens identiques réunis. */
  var MP_MODES = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque', echange: 'Échange (véhicule, terrain…)' };
  /* Échange (demande du propriétaire, 06/12/2026) : le client paie avec un bien (véhicule, terrain…). On note ce que c'est, le détail et sa valeur.
     Ce n'est pas de l'argent : il ne va dans aucune caisse, mais il compte comme payé sur la facture. */
  var MP_GOODS = ['Véhicule', 'Terrain', 'Marchandise', 'Autre'];
  /* Garantie d'une ligne de facture ou de devis (demande du propriétaire, 07/12/2026 : « la garantie et sa durée partout où l'on fait une facture ou un devis ») :
     warBtn(texte) = la petite touche sous la ligne ; warSheet(texte, fait) = la fenêtre pour la choisir ; warSub(ligne) = la sous-ligne du PDF. */
  var WAR_Q = ['Sans garantie', '7 jours', '15 jours', '1 mois', '3 mois', '6 mois', '1 an', '2 ans'];
  function warBtn(w, attr) { return '<button type="button" class="war-b' + (w ? ' on' : '') + '" ' + (attr || '') + '>' + (w ? '🛡 Garantie : ' + esc(w) + ' ✎' : '+ Garantie') + '</button>'; }
  function warSheet(cur, done) {
    sheet('<h2>Garantie</h2><div class="small muted">Elle s\'écrit sur la facture ou le devis, sous l\'article.</div><div class="chips" id="wQ" style="flex-wrap:wrap">' + WAR_Q.map(function (q) { return '<button type="button" class="chip' + (q === cur ? ' on' : '') + '" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>' +
      '<label class="field"><span>Ou écrivez la durée (et les conditions)</span><input class="input" id="wT" maxlength="80" placeholder="ex. 3 mois, pièce d\'origine" value="' + esc(cur || '') + '"></label>' +
      '<button class="btn full" id="wOk">Enregistrer la garantie</button>' + (cur ? '<button class="btn ghost full" id="wNo">Enlever la garantie</button>' : ''), function (el, close) {
      el.querySelector('#wQ').onclick = function (e) { var b = e.target.closest('[data-q]'); if (!b) return; var v = b.dataset.q === 'Sans garantie' ? '' : b.dataset.q; close(); done(v); };
      el.querySelector('#wOk').onclick = function () { var v = el.querySelector('#wT').value.trim().slice(0, 80); close(); done(v === 'Sans garantie' ? '' : v); };
      if (el.querySelector('#wNo')) el.querySelector('#wNo').onclick = function () { close(); done(''); };
    });
  }
  function warSub(it) { return [it.ref ? 'Réf. ' + it.ref : '', it.serial ? 'N° de série : ' + it.serial : '', it.warranty ? 'Garantie : ' + it.warranty : ''].filter(Boolean).join(' · '); }
  /* ---------- Carte grise et VIN par photo (demande du propriétaire, 08/12/2026) ----------
     Mandiaye photographie la carte grise (ou le VIN sous le pare-brise, sur la porte) : le relais (/wa/cg, Opus) lit l'immatriculation, le VIN, la marque,
     le modèle, l'année, le carburant, la motorisation et le titulaire. Rien n'est écrit par le relais : la fiche se remplit et on vérifie avant d'enregistrer.
     VIN : de 7 à 17 lettres ou chiffres (souvent seuls les 7 derniers sont notés) ; I, O et Q n'existent jamais dans un VIN : ils deviennent 1, 0 et 0. */
  function vinClean(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[OQ]/g, '0').replace(/I/g, '1'); }
  function vinBad(v) { var t = vinClean(v); return t && (t.length < 7 || t.length > 17) ? 'Le VIN doit avoir de 7 à 17 lettres ou chiffres (ou laissez vide).' : ''; }
  /* Code type BMW (4e à 7e caractère d'un VIN complet, ex. WBA3A5100… → 3A51) : il dit le modèle exact de la voiture. */
  function vinType(v) { var t = vinClean(v); return t.length === 17 && /^(WB|WM|4US|5UX|5UM|5YM|X4X|WBY)/.test(t) ? t.slice(3, 7) : ''; }
  /* gal : choisir une photo déjà prise (galerie du téléphone, fichier de l'ordinateur) au lieu d'ouvrir l'appareil photo (demande du propriétaire, 08/12/2026) */
  function cgPhoto(info, done, gal) {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; if (!gal) inp.setAttribute('capture', 'environment');
    inp.onchange = function () { var f = inp.files && inp.files[0]; if (f) cgBlob(f, info, done); };
    inp.click();
  }
  /* Lit une photo (fichier ou photo reçue sur WhatsApp) : réduite à 1800 px, envoyée au relais /wa/cg qui rend ce qu'il a lu. */
  function cgBlob(f, info, done) {
    if (info) info('Lecture de la photo…');
    {
      var img = new Image(), url = URL.createObjectURL(f);
      img.onload = function () {
        var m = 1800, k = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        if (!window.SU_CLIENTS) { if (info) info(''); return done(null); }
        window.SU_CLIENTS.waCall('/wa/cg', { type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.88).split(',')[1] }).then(function (j) { done(j && j.r || null); }, function () { done(null); });
      };
      img.onerror = function () { URL.revokeObjectURL(url); if (info) info('Photo illisible.'); done(null); };
      img.src = url;
    }
  }
  /* « Photo reçue sur WhatsApp » (demande du propriétaire, 08/12/2026 : « pour ne pas télécharger toutes les photos des clients sur notre téléphone ») :
     les photos reçues sur le WhatsApp de l'entreprise (Messages, /wa/log), les plus récentes d'abord, chargées par le relais (/wa/media/…) ;
     on touche la bonne et elle est lue comme une photo prise. Seulement pour ceux qui voient Messages (SU_WAMSG.allowed()). */
  function cgWaOk() { return !!(window.SU_WAMSG && window.SU_WAMSG.allowed && window.SU_WAMSG.allowed() && window.SU_CLIENTS); }
  /* o (v1000, reçu de paiement envoyé par le client) : { raw: rend la photo choisie sans la lire, key: le numéro du client à ouvrir tout de suite, t / s: le titre et l'explication }. */
  function cgWa(info, done, o) {
    o = o || {}; if (!cgWaOk()) { toast('Seules les personnes qui voient Messages peuvent prendre une photo reçue sur WhatsApp.'); return; }
    var C = window.SU_CLIENTS, cache = {};
    /* Comme dans WhatsApp (demande du propriétaire, 08/12/2026 : « l'ouvrir sans quitter le logiciel, chercher le client, choisir la photo, l'assistant lit la carte ») :
       1) les clients qui ont envoyé des photos (recherche par nom ou numéro), 2) les photos du client choisi, 3) on touche la carte grise : elle est lue. */
    sheet('<h2>' + esc(o.t || 'WhatsApp : photo d\'un client') + '</h2><div class="muted small">' + esc(o.s || 'Cherchez le client, ouvrez ses photos, touchez la carte grise : l\'assistant la lit.') + '</div><input class="input" id="cwQ" type="search" style="margin-top:8px" placeholder="Chercher un client (nom ou numéro)…" autocomplete="off"><div id="cwL" class="list" style="margin-top:8px"><div class="empty">Chargement…</div></div>' +
      '<div class="small muted" style="margin-top:10px"' + (o.raw ? ' hidden' : '') + '>Photo dans le WhatsApp de votre téléphone ? Transférez-la au numéro WhatsApp de l\'entreprise : elle apparaîtra ici. <button type="button" class="btn ghost sm" id="cwGal" style="margin-top:6px">Choisir dans le téléphone ou l\'ordinateur</button></div>', function (el, close) {
      var P = [], G = [], cur = null, N = 40, Q = '';
      var get = function (m) { return cache[m] || (cache[m] = C.waRaw('/wa/media/' + encodeURIComponent(m)).then(function (r) { if (!r.ok) throw r; return r.blob(); })); };
      var when = function (t) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t)); };
      var thumbs = function () { var th = [].slice.call(el.querySelectorAll('[data-th]')), k = 0, next = function () { var t = th[k++]; if (!t) return; get(t.getAttribute('data-th')).then(function (b) { t.style.backgroundImage = 'url(' + URL.createObjectURL(b) + ')'; }, function () { t.textContent = '—'; }).then(next, next); }; next(); next(); next(); };
      var box = 'flex:0 0 56px;width:56px;height:56px;border-radius:50%;background:#eef3ea center/cover no-repeat';
      var draw = function () {
        var L = el.querySelector('#cwL'), q = Q.toLowerCase().replace(/\s/g, '');
        if (cur) {
          var ph = P.filter(function (x) { return x.key === cur.key; });
          L.innerHTML = '<button type="button" class="btn ghost sm" id="cwBk">‹ Tous les clients</button><div style="margin:8px 0"><b>' + esc(cur.name || C.prettyPhone(cur.key)) + '</b> <span class="small muted">' + esc(C.prettyPhone(cur.key)) + ' · ' + ph.length + ' photo' + (ph.length > 1 ? 's' : '') + '</span></div>' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px">' + ph.map(function (x) { return '<button type="button" class="cw-ph" data-m="' + esc(x.media) + '" style="border:1px solid #d6e3cf;border-radius:12px;padding:0;background:#fff;overflow:hidden;text-align:left"><span data-th="' + esc(x.media) + '" style="display:block;aspect-ratio:1;background:#eef3ea center/cover no-repeat"></span><span class="small muted" style="display:block;padding:4px 6px">' + esc(when(x.t)) + '</span></button>'; }).join('') + '</div>';
          el.querySelector('#cwBk').onclick = function () { cur = null; draw(); };
          [].forEach.call(L.querySelectorAll('.cw-ph'), function (b) { b.onclick = function () { b.disabled = true; b.style.opacity = '.5'; get(b.dataset.m).then(function (bl) { close(); if (o.raw) return o.raw(bl); cgBlob(bl, info, done); }, function () { b.disabled = false; b.style.opacity = ''; toast('Cette photo n\'est plus disponible.'); }); }; });
          thumbs(); return;
        }
        var R = G.filter(function (g) { return !q || (g.name + g.key + C.prettyPhone(g.key)).toLowerCase().replace(/\s/g, '').indexOf(q) >= 0; });
        L.innerHTML = (R.length ? R.slice(0, N).map(function (g) { return '<button type="button" class="item cw-cl" data-k="' + esc(g.key) + '" style="display:flex;gap:10px;align-items:center;width:100%;text-align:left"><span data-th="' + esc(g.last) + '" style="' + box + '"></span><span class="grow"><b>' + esc(g.name || C.prettyPhone(g.key)) + '</b><br><span class="small muted">' + esc(g.name ? C.prettyPhone(g.key) + ' · ' : '') + g.n + ' photo' + (g.n > 1 ? 's' : '') + ' · ' + esc(when(g.t)) + '</span></span><span class="muted">›</span></button>'; }).join('') : '<div class="empty">Aucun client' + (q ? ' trouvé' : ' n\'a envoyé de photo') + '.</div>') +
          (R.length > N ? '<button type="button" class="btn ghost sm" id="moreBtn" style="margin-top:8px">Afficher plus (' + (R.length - N) + ')</button>' : '');
        var mb = el.querySelector('#moreBtn'); if (mb) mb.onclick = function () { N += 40; draw(); };
        [].forEach.call(L.querySelectorAll('.cw-cl'), function (b) { b.onclick = function () { cur = G.filter(function (g) { return g.key === b.dataset.k; })[0]; draw(); try { el.scrollTop = 0; } catch (e) {} }; });
        thumbs();
      };
      el.querySelector('#cwGal').onclick = function () { close(); cgPhoto(info, done, true); };
      var tq; el.querySelector('#cwQ').oninput = function () { clearTimeout(tq); var v = this.value; tq = setTimeout(function () { Q = v.trim(); N = 40; cur = null; draw(); }, 170); };
      C.waCall('/wa/log').then(function (r) {
        var D = window.SU_WAMSG.sort(r.items || []), by = {};
        (D.chats || []).forEach(function (c) { (c.lines || []).forEach(function (l) { if (!l.me && l.type === 'image' && l.media) { P.push({ key: c.key, name: c.name || '', media: l.media, t: l.t || 0 }); } }); });
        P.sort(function (x, y) { return y.t - x.t; });
        P.forEach(function (x) { var g = by[x.key] || (by[x.key] = { key: x.key, name: x.name, n: 0, t: x.t, last: x.media }); g.n++; if (!g.name && x.name) g.name = x.name; });
        G = Object.keys(by).map(function (k) { return by[k]; }).sort(function (x, y) { return y.t - x.t; }); if (o.key && by[o.key]) cur = by[o.key]; draw();
      }, function () { el.querySelector('#cwL').innerHTML = '<div class="empty">Les messages n\'ont pas pu être chargés. Réessayez.</div>'; });
    });
  }
  /* Remplit une fiche avec ce qui est lu. m = { plate, brand, model, year, vin, fuel, engine, last, first } : les cases de la fiche (éléments).
     La plaque déjà écrite n'est jamais remplacée : si elle diffère, on le dit. Rend le texte à montrer sous la touche. */
  function cgFill(r, m) {
    if (!r) return 'Rien n\'a été lu : reprenez la photo de plus près, bien éclairée, toute la carte dans l\'image.';
    var set = function (el, v, keep) { if (!el || v == null || v === '') return; if (keep && el.value.trim()) return; el.value = v; try { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {} };
    var warn = [], pl = String(r.plaque || '').toUpperCase().trim(), vin = vinClean(r.vin);
    if (m.plate && pl) { var cur = m.plate.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (cur && cur !== pl.replace(/[^A-Z0-9]/g, '')) warn.push('la plaque de la carte grise est ' + pl + ', pas ' + m.plate.value); else set(m.plate, pl); }
    if (vin && (vin.length < 7 || vin.length > 17)) { warn.push('VIN lu « ' + vin + ' » : pas 7 à 17 caractères, vérifiez-le'); vin = ''; }
    set(m.brand, r.marque); set(m.model, r.modele); set(m.year, r.annee); set(m.vin, vin); set(m.engine, r.motorisation);
    if (m.fuel && r.energie) { var o = [].filter.call(m.fuel.options || [], function (x) { return x.value && x.value.toLowerCase() === String(r.energie).toLowerCase(); })[0]; if (o) set(m.fuel, o.value); }
    set(m.last, r.nom ? String(r.nom).toUpperCase() : '', true); set(m.first, r.prenom, true);
    if (r.doute) warn.push(r.doute);
    return (r.document === 'plaque_vin' ? 'VIN lu sur la voiture' : 'Carte grise lue') + ' : vérifiez chaque case avant d\'enregistrer.' + (warn.length ? ' ⚠️ ' + warn.join(' ; ') + '.' : '') + (r.sur === false ? ' Lecture pas sûre : comparez avec la carte.' : '');
  }
  /* Touche « Photo de la carte grise » : box = élément où la mettre, m = cases à remplir. */
  function cgWire(btn, m, infoEl) {
    if (!btn) return; var info = function (t) { if (infoEl) infoEl.textContent = t || ''; };
    var go = function (gal) { cgPhoto(info, function (r) { info(cgFill(r, typeof m === 'function' ? m() : m)); }, gal); };
    btn.onclick = function () { go(false); };
    /* à côté : « Choisir une photo (galerie) », pour une photo déjà prise ou un fichier de l'ordinateur */
    if (!btn.getAttribute('data-cgg') && btn.parentNode) { btn.setAttribute('data-cgg', '1'); var g = document.createElement('button'); g.type = 'button'; g.className = btn.className; g.textContent = 'Choisir une photo (galerie)'; g.onclick = function () { go(true); }; btn.parentNode.insertBefore(g, btn.nextSibling); }
    /* et « Photo reçue sur WhatsApp » : sans l'enregistrer sur le téléphone */
    if (!btn.getAttribute('data-cgw') && btn.parentNode && cgWaOk()) { btn.setAttribute('data-cgw', '1'); var w = document.createElement('button'); w.type = 'button'; w.className = btn.className; w.textContent = 'Photo reçue sur WhatsApp'; w.onclick = function () { cgWa(info, function (r) { info(cgFill(r, typeof m === 'function' ? m() : m)); }); }; var g0 = btn.nextSibling; btn.parentNode.insertBefore(w, g0 ? g0.nextSibling : null); }
  }
  function multiPay(box, total, modes, start) {
    modes = modes || MP_MODES; var keys = Object.keys(modes), T = total;
    var row = function (m, v) { return '<div class="mp-row"><select class="input mp-m">' + keys.map(function (k) { return '<option value="' + k + '"' + (k === m ? ' selected' : '') + '>' + esc(modes[k]) + '</option>'; }).join('') + '</select><input class="input mp-a" type="number" inputmode="numeric" min="0" placeholder="' + (m === 'echange' ? 'Valeur (F)' : 'Montant') + '" value="' + (v > 0 ? v : '') + '"><button type="button" class="btn sm ghost mp-x" data-noic>Retirer</button>' +
      '<div class="mp-d"' + (m === 'echange' ? '' : ' hidden') + '><select class="input mp-t">' + MP_GOODS.map(function (g) { return '<option>' + g + '</option>'; }).join('') + '</select><input class="input mp-n" maxlength="120" placeholder="Lequel ? (marque et plaque, lieu du terrain…)"></div></div>'; };
    box.innerHTML = '<div class="mp-rows"></div><button type="button" class="btn sm ghost mp-add">Ajouter un moyen de paiement</button><div class="note mp-sum"></div>';
    var rows = box.querySelector('.mp-rows');
    var sum = function () { return [].reduce.call(rows.querySelectorAll('.mp-a'), function (t, i) { return t + Math.max(0, Math.round(+i.value || 0)); }, 0); };
    var show = function () { var s = sum(), r = T - s; box.querySelector('.mp-sum').innerHTML = 'Payé : <b>' + fmt(s) + ' F</b>' + (r > 0 ? ' · reste <b>' + fmt(r) + ' F</b>' : r < 0 ? ' · <b style="color:var(--rouge)">' + fmt(-r) + ' F de trop</b>' : ' · tout est payé'); };
    var add = function (m, v) { rows.insertAdjacentHTML('beforeend', row(m, v)); show(); };
    var free = function () { var used = [].map.call(rows.querySelectorAll('.mp-m'), function (x) { return x.value; }); return keys.filter(function (k) { return used.indexOf(k) < 0; })[0] || keys[0]; };
    if (start && modes[start]) add(start, T); else { add(keys[0], T); add(keys[1] || keys[0], 0); }
    rows.addEventListener('change', function (e) { var m = e.target.closest('.mp-m'); if (!m) return; var r = m.closest('.mp-row'), x = m.value === 'echange'; r.querySelector('.mp-d').hidden = !x; r.querySelector('.mp-a').placeholder = x ? 'Valeur (F)' : 'Montant'; });
    box.querySelector('.mp-add').onclick = function () { add(free(), Math.max(0, T - sum())); };
    rows.addEventListener('input', show); rows.addEventListener('change', show);
    rows.addEventListener('click', function (e) { var x = e.target.closest('.mp-x'); if (!x) return; if (rows.children.length <= 1) return toast('Il faut au moins un moyen de paiement'); x.closest('.mp-row').remove(); show(); });
    return {
      /* Un échange garde son détail (d : « Véhicule : Toyota DK-1234-AB ») ; chaque bien reste sur sa ligne. */
      get: function () { var by = {}, out = []; [].forEach.call(rows.children, function (r) { var v = Math.round(+r.querySelector('.mp-a').value || 0), m = r.querySelector('.mp-m').value; if (!(v > 0)) return; if (m === 'echange') { var n = r.querySelector('.mp-n').value.trim(); out.push({ m: m, a: v, d: (r.querySelector('.mp-t').value + (n ? ' : ' + n : '')).slice(0, 140), ok: !!n }); return; } if (!by[m]) { by[m] = { m: m, a: 0 }; out.push(by[m]); } by[m].a += v; }); return out; },
      sum: sum, setTotal: function (t) { T = t; show(); }
    };
  }
  /* Le texte du paiement d'une vente : « Espèces 50 000 F + Wave 100 000 F » quand elle a été payée avec plusieurs moyens. */
  function payTxt(s, labels) { labels = labels || MP_MODES; return s && s.split && s.split.length ? s.split.map(function (l) { return (l.d ? 'Échange (' + l.d + ')' : (labels[l.m] || (l.m === 'avoir' ? 'Avoir' : l.m === 'avance' ? 'Avance' : l.m))) + ' ' + fmt(l.a) + ' F'; }).join(' + ') : ''; } /* avoir : avoir du client (retour) dépensé sur la facture (v934) */
  /* Vérifie les lignes de paiement : un échange doit dire ce qu'on reçoit. Renvoie le message à montrer, ou ''. Retire « ok » avant d'écrire. */
  /* Pièces jointes (demande du propriétaire, 06/12/2026) : factures en PDF et photos pour les dépenses, les versements et l'argent reçu.
     Les photos sont réduites (1600 px), les PDF jusqu'à 10 Mo ; tout part dans R2 (dossier pieces/<dossier>/) par le relais.
     attach(boîte, dossier) rend { get() : [{ u: adresse, n: nom, t: 'pdf' | 'img' }], busy() : envoi en cours }. filesHTML(liste) : les liens à afficher. */
  /* o (v1000, reçus de paiement) : { t: le titre, b: le texte de la touche, on: appelé à chaque changement }. La petite image vient de l'appareil : une pièce jointe n'a pas de lien public. */
  function attach(box, folder, o) {
    o = o || {}; var L = [], busy = 0, PV = {}, PUB = 'https://medias.saloumuniversservices-groupe.com/';
    box.innerHTML = '<div class="field"><span>' + esc(o.t || 'Factures, documents et photos (facultatif)') + '</span><div class="att-l small"></div>' +
      '<label class="btn ghost sm">' + esc(o.b || 'Ajouter un PDF ou une photo') + '<input type="file" accept="image/*,application/pdf" multiple hidden></label></div>';
    var list = box.querySelector('.att-l'), paint = function () { list.innerHTML = L.map(function (f, i) { return '<div class="row" style="gap:6px;align-items:center;margin:4px 0">' + (f.t === 'img' ? '<img src="' + esc(PV[f.u] || f.u) + '" alt="" style="width:40px;height:40px;object-fit:cover;border-radius:6px">' : '<b>PDF</b>') + '<span class="grow ellipsis">' + esc(f.n) + '</span><button type="button" class="btn sm ghost" data-rm="' + i + '">Retirer</button></div>'; }).join('') + (busy ? '<div class="muted">Envoi en cours…</div>' : ''); if (o.on) o.on(L.length, busy); };
    list.onclick = function (e) { var b = e.target.closest('[data-rm]'); if (!b) return; L.splice(+b.dataset.rm, 1); paint(); };
    var put = function (blob, type, name) {
      var path = 'pieces/' + folder + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 10) + (type === 'application/pdf' ? '.pdf' : '.jpg');
      busy++; paint();
      return firebase.auth().currentUser.getIdToken().then(function (tok) { return fetch(RELAY + '/o/' + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': type }, body: blob }); })
        .then(function (r) { if (!r.ok) throw r.status; if (type !== 'application/pdf') try { PV[PUB + path] = URL.createObjectURL(blob); } catch (e) {} L.push({ u: PUB + path, n: String(name || 'document').slice(0, 80), t: type === 'application/pdf' ? 'pdf' : 'img' }); })
        .catch(function (e) { toast('Envoi impossible (' + e + ')'); }).then(function () { busy--; paint(); });
    };
    box.querySelector('input[type=file]').onchange = function () {
      [].forEach.call(this.files, function (f) {
        if (f.type === 'application/pdf') { if (f.size > 10e6) return toast('PDF trop lourd (10 Mo au plus)'); put(f, 'application/pdf', f.name); return; }
        if (!/^image\//.test(f.type)) return toast('Seulement des PDF ou des photos');
        var img = new Image(), url = URL.createObjectURL(f);
        img.onload = function () { var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob(function (b) { if (b) put(b, 'image/jpeg', f.name); }, 'image/jpeg', 0.75); };
        img.onerror = function () { toast('Photo illisible'); }; img.src = url;
      });
      this.value = '';
    };
    paint();
    return { get: function () { return L.slice(); }, busy: function () { return busy > 0; }, add: function (blob, type, name) { return put(blob, type, name); } };
  }
  /* Les pièces jointes ne sont jamais publiques : elles s'ouvrent dans le logiciel, lues par le relais avec la connexion (demande du propriétaire, 06/12/2026 :
     le lien direct était bloqué par la protection Cloudflare). Photo : dans une fenêtre ; PDF : dans la visionneuse du logiciel. */
  /* Toutes les cases de chiffres sont des touches, décorées comme les tuiles du tableau de bord (demande du propriétaire, 07/12/2026, « sans exception ») :
     chaque .kpi reçoit le décor (fin de css/app.css) et « Voir le détail › ». Une page peut donner son propre détail (onclick, data-k, ou un lien) ;
     sinon kpiGeneric() ouvre une fenêtre avec le chiffre et toutes les lignes de la liste de la page qu'il résume (filtrées sur son nom quand ça a un sens),
     chaque ligne ramenant à la vraie ligne de la page. */
  function kpiWire() {
    var L = document.querySelectorAll('main .kpi:not([data-kw]), .sheet .kpi:not([data-kw])');
    for (var i = 0; i < L.length; i++) (function (k) {
      k.setAttribute('data-kw', '1'); k.classList.add('kpi-tap');
      if (!k.querySelector('.kpi-more')) k.insertAdjacentHTML('beforeend', '<div class="kpi-more">' + (k.closest('.sheet') && !k.onclick && !k.dataset.k && !k.closest('a') ? '' : 'Voir le détail ›') + '</div>');
      if (k.closest('.sheet') || k.closest('a') || k.tagName === 'A') return;
      if (!k.getAttribute('role') && k.tagName !== 'BUTTON') { k.setAttribute('role', 'button'); k.tabIndex = 0; }
      k.addEventListener('click', function (e) { if (k.onclick || k.dataset.k || e.defaultPrevented || e.target.closest('a,button:not(.kpi),input,select,label')) return; kpiGeneric(k); });
    })(L[i]);
  }
  function kpiGeneric(k) {
    var tx = function (sel) { var e = k.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
    var title = tx('.t') || 'Détail', val = tx('.v'), sub = k.querySelector('.small') ? tx('.small') : '';
    var grid = k.parentNode, src = null, all = document.querySelectorAll('main .card.list, main .tw, main table, main .list');
    for (var i = 0; i < all.length && !src; i++) { var c = all[i]; if (grid.compareDocumentPosition(c) & 4 && !c.closest('.kpi') && (c.querySelector('.item') || c.querySelector('tr'))) src = c.matches('table') ? c : (c.querySelector('table') && !c.querySelector('.item') ? c.querySelector('table') : c); }
    var rows = src ? [].slice.call(src.querySelectorAll(src.matches('table') ? 'tbody tr, tr' : ':scope > .item, .item')).filter(function (r, n, a) { return a.indexOf(r) === n && !r.querySelector('th') && r.textContent.trim(); }) : [];
    var nrm = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
    var key = nrm(title.split('·')[0]).replace(/\b(total|du|de|des|la|le|les|ce|cette|mois|jour|annee|semaine)\b/g, ' ').replace(/\s+/g, ' ').trim();
    var hit = key.length > 2 ? rows.filter(function (r) { return nrm(r.textContent).indexOf(key) >= 0; }) : [];
    var pre = hit.length && hit.length < rows.length ? title.split('·')[0].trim() : '';
    sheet('<h2>' + esc(title) + '</h2><div class="card kpi"><div class="t">' + esc(title) + '</div><div class="v">' + esc(val) + '</div>' + (sub ? '<div class="small muted">' + esc(sub) + '</div>' : '') + '</div>' +
      (rows.length ? '<label class="field" style="margin-top:10px"><span>Chercher dans le détail</span><input class="input" id="kgQ" value="' + esc(pre) + '" placeholder="Nom, numéro, montant…"></label><div class="small muted" id="kgN"></div><div class="card list" id="kgL"></div>'
        : '<div class="note" style="margin-top:10px">Ce chiffre est calculé à partir de tout ce qui est enregistré sur cette page.</div>'), function (el, close) {
      var q = el.querySelector('#kgQ'); if (!q) return;
      var draw = function () {
        var w = nrm(q.value).trim(), on = rows.map(function (r, n) { return { r: r, n: n }; }).filter(function (o) { return !w || nrm(o.r.textContent).indexOf(w) >= 0; });
        el.querySelector('#kgN').textContent = on.length + ' ligne' + (on.length > 1 ? 's' : '') + (w ? ' pour « ' + q.value.trim() + ' »' : '') + ' · touchez une ligne pour l\'ouvrir';
        el.querySelector('#kgL').innerHTML = on.length ? on.map(function (o) { return '<div class="item kg-row" data-n="' + o.n + '"><div class="grow">' + esc(o.r.innerText || o.r.textContent).replace(/\n+/g, '<br>') + '</div></div>'; }).join('') : '<div class="empty">Rien pour cette recherche.</div>';
      };
      q.oninput = draw; draw();
      el.querySelector('#kgL').onclick = function (e) { var r = e.target.closest('[data-n]'); if (!r) return; var o = rows[+r.dataset.n]; close(); setTimeout(function () { try { o.scrollIntoView({ block: 'center', behavior: 'smooth' }); o.classList.add('kg-flash'); setTimeout(function () { o.classList.remove('kg-flash'); }, 1600); } catch (x) {} if (o.onclick || o.tagName === 'A' || Object.keys(o.dataset || {}).length) o.click(); }, 250); };
    });
  }
  function filesHTML(l) { return (l || []).length ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px">' + l.map(function (f) { return '<a class="btn sm ghost" href="#" data-piece="' + esc(f.u) + '" data-pt="' + esc(f.t || '') + '" data-pn="' + esc(String(f.n || '').slice(0, 60)) + '">' + (f.t === 'img' ? 'Photo' : 'PDF') + ' · ' + esc(String(f.n || '').slice(0, 24)) + '</a>'; }).join('') + '</div>' : ''; }
  function pieceGet(u) { var path = String(u || '').replace(/^https:\/\/medias\.saloumuniversservices-groupe\.com\//, ''); return firebase.auth().currentUser.getIdToken().then(function (tok) { return fetch(RELAY + '/o/' + path, { headers: { Authorization: 'Bearer ' + tok } }); }).then(function (r) { if (!r.ok) throw r.status; return r.blob(); }); }
  function openPiece(u, t, n) {
    if (t === 'pdf' && window.SU_FIND && window.SU_FIND.viewPdf) return window.SU_FIND.viewPdf(function () { return pieceGet(u); }, (n || 'Piece jointe').replace(/\.pdf$/i, '') + '.pdf', '', '');
    sheet('<h2>' + esc(n || 'Photo') + '</h2><div id="pcB" class="empty">Ouverture…</div>', function (el) {
      pieceGet(u).then(function (b) { var x = el.querySelector('#pcB'); if (x) x.outerHTML = '<img src="' + URL.createObjectURL(b) + '" alt="Pièce jointe" style="width:100%;border-radius:10px">'; })
        .catch(function (e) { var x = el.querySelector('#pcB'); if (x) x.textContent = 'Ouverture impossible (' + e + '). Vérifiez la connexion.'; });
    });
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-piece]'); if (!b) return; e.preventDefault(); openPiece(b.getAttribute('data-piece'), b.getAttribute('data-pt'), b.getAttribute('data-pn')); });
  /* Jamais de doublon, dans tout le logiciel (demande du propriétaire, 07/12/2026) : avant d'enregistrer, chaque page cherche si la même chose existe déjà.
     Si oui, dupWarn() montre ce qui existe juste au-dessus de la touche, et il faut toucher la touche une 2e fois pour enregistrer quand même.
     found : les lignes qui décrivent ce qui existe ; rend true quand il faut s'arrêter (1er appui). */
  function dupWarn(btn, found, what) {
    if (!btn || !found || !found.length || btn._dupOk) return false;
    btn._dupOk = true; var box = document.createElement('div'); box.className = 'note warn su-dup';
    box.innerHTML = '<div><b>' + esc(what || 'Cette opération') + ' existe peut-être déjà :</b><br>' + found.slice(0, 4).map(function (t) { return '• ' + esc(t); }).join('<br>') + '<br>Comparez bien tous les détails. Si c\'est bien autre chose, touchez de nouveau la touche.</div>';
    btn.parentNode.insertBefore(box, btn); btn.disabled = false; try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    toast('Déjà enregistré ? Vérifiez avant de continuer'); return true;
  }
  /* dupGate : à mettre au début d'un onclick, après les vérifications. finder() rend (ou promet) la liste de ce qui existe déjà.
     Rien de pareil : la touche continue toute seule. Quelque chose de pareil : dupWarn() le montre, et un 2e appui enregistre quand même. */
  function dupGate(btn, finder, what) {
    if (!btn || btn._dupOk) return false; if (btn._dupBusy) return true;
    btn._dupBusy = true; var was = btn.disabled; btn.disabled = true;
    var go = function () { btn._dupBusy = false; btn.disabled = was; btn._dupOk = true; if (btn.onclick) btn.onclick.call(btn); };
    Promise.resolve().then(finder).then(function (found) { if (found && found.length) { btn._dupBusy = false; btn.disabled = was; dupWarn(btn, found, what); return; } go(); }, go);
    return true;
  }
  function mpBad(L) { var b = (L || []).filter(function (l) { return l.m === 'echange' && !l.ok; })[0]; (L || []).forEach(function (l) { delete l.ok; }); return b ? 'Échange : écrivez quel ' + (b.d.split(' :')[0] === 'Terrain' ? 'terrain' : 'bien') + ' le client donne (marque et plaque, lieu du terrain…)' : ''; }
  window.SU = {
    fastGet: fastGet, agroOnly: agroOnly, warBtn: warBtn, warSheet: warSheet, warSub: warSub, multiPay: multiPay, vinClean: vinClean, vinBad: vinBad, vinType: vinType, cgPhoto: cgPhoto, cgBlob: cgBlob, cgWa: cgWa, cgWaOk: cgWaOk, cgFill: cgFill, cgWire: cgWire, payTxt: payTxt, mpBad: mpBad, dupWarn: dupWarn, dupGate: dupGate, attach: attach, filesHTML: filesHTML, openPiece: openPiece, MP_MODES: MP_MODES,
    canContact: canContact, notifyClient: notifyClient, sortBar: sortBar, sortList: sortList, sortMode: sortMode, used: used, applyContact: applyContact,
    db: db, TS: TS, S: S, I: I, esc: esc, fmt: fmt, qty: qtyF, cap: cap, toDate: toDate, D_DAY: D_DAY, D_TIME: D_TIME, swipeTabs: swipeTabs,
    toast: toast, log: log, sheet: sheet, onTop: onTop, ask: ask, askText: askText, shell: shell, say: say, addMics: addMics, payMessage: payMessage, myName: myName, ROLES: ROLES, OWNERS: OWNERS,
    sub: function (u) { viewSubs.push(u); },
    live: live, liveSnap: function (k) { return LIVE[k] && LIVE[k].snap || null; }, reportErr: reportErr, phoneId: phoneId, prettyId: prettyId, signOut: signOut,
    can: function (roles) { return roleIn(roles); }, hasPerm: hasPerm
  };
})();
