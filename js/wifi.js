/* Gestion SU — module Tickets Wi-Fi (demande du propriétaire Cheikh, 10/12/2026 : « pour le Wi-Fi, je veux pouvoir vendre à partir du logiciel
   et héberger le tableau de bord chez Cloudflare, tickets.saloumuniversservices-groupe.com » ; vendeurs : « moi et des personnes que je choisis » ;
   « le routeur vient chercher »). Page `#/wifi`. On choisit un forfait, le relais fabrique le ticket (nom et mot de passe de 6 chiffres, comme
   l'application Wi-Fi Natif) et le met en attente ; le routeur MikroTik vient le chercher toutes les 30 secondes et le crée dans User Manager.
   Le ticket s'imprime (papier de 80 mm) ou part sur WhatsApp. L'argent entre dans « Mon espace privé › Wi-Fi Ngayen Daour ».
   Qui peut vendre : le responsable (variable WF_BOSS du relais) et les vendeurs qu'il choisit (touche « Vendeurs »). Rien n'est gardé dans Firestore
   sauf l'entrée d'argent : tout passe par le relais (R2 ai/wifi.json). */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  window.SU_VIEWS = window.SU_VIEWS || {};
  /* La page peut s'ouvrir avant que clients.js soit prêt (adresse #/wifi ouverte directement) : on attend waCall, au plus 10 s. */
  var call = function (p, b) { var n = 0; return new Promise(function (ok, ko) { (function w() { if (window.SU_CLIENTS && window.SU_CLIENTS.waCall) return window.SU_CLIENTS.waCall(p, b).then(ok, ko); if (++n > 100) return ko({ error: 'Le logiciel n\'est pas encore prêt, réessayez' }); setTimeout(w, 100); })(); }); };
  var SSID = 'Ngayen daour souniou fierté', LOGIN = '172.16.0.1';
  /* Le menu montre « Tickets Wi-Fi » à ceux qui ont le droit : « oui » gardé 12 heures, « non » revérifié toutes les 2 minutes (su_wf_ok).
     Un vendeur ajouté dans « Vendeurs » voit la page arriver dans son menu tout seul, sans se reconnecter (demande du propriétaire, 12/12/2026). */
  var KEY = function () { var S = (A() || {}).S || {}; return 'su_wf_ok_' + String(S.email || ''); };
  function can() { try { var o = JSON.parse(localStorage.getItem(KEY()) || 'null'); return !!(o && o.ok); } catch (e) { return false; } }
  /* Gardés tant que le logiciel reste ouvert (v828) : la dernière réponse du relais (MEM : un écran du Wi-Fi rouvert se dessine tout de suite, sans « Chargement… »),
     le changement d'écran en cours (NAV) et la page Wi-Fi vivante (LIVE : une ancienne page ne redessine plus rien). */
  var MEM = null, NAV = { at: 0, up: 0 }, LIVE = 0, PING = null; /* PING : relire la page vivante, quand une fenêtre ouverte avant qu'elle se redessine vient de changer quelque chose (v1071) */
  function check() {
    try { var o = JSON.parse(localStorage.getItem(KEY()) || 'null'); if (o && Date.now() - o.at < (o.ok ? 432e5 : 12e4)) return; } catch (e) {}
    if (!window.firebase || !firebase.auth().currentUser || !window.SU_CLIENTS) return;
    call('/wf/info').then(function (j) { var was = can(); try { localStorage.setItem(KEY(), JSON.stringify({ ok: !!(j && j.ok), at: Date.now() })); } catch (e) {} if (was !== can() && window.SU_MENU_REFRESH) SU_MENU_REFRESH(); }).catch(function () {});
  }
  setTimeout(check, 6000); setInterval(check, 12e4);
  window.SU_WIFI = { can: can, check: check };

  function ago(t) { if (!t) return 'jamais'; var m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : m < 1440 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' j'; }
  function when(t) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t)); }
  function stTxt(x) { return x.st === 'cree' ? '✅ Prêt à utiliser' : x.st === 'refuse' ? '❌ Refusé par le routeur' : '⏳ En attente du routeur'; }

  /* Ticket pour l'imprimante thermique (Cheikh, 01/01/2027, photo du ticket ouvert sur son ordinateur : « ces touches doivent marcher aussi », v1057) :
     le même ticket que celui affiché, avec son QR code, dessiné 3 fois plus fin, sur un papier de 72 mm (la largeur que la tête imprime).
     Avant, l'outil qui fait les PDF n'était pas chargé ici et le document n'était pas un vrai fichier : « Imprimer » ne faisait rien, sans le dire. */
  function ticketPdf(t) {
    return Promise.all([ticketImg(t, 3), window.SU_DOCS.pdfLib()]).then(function (r) {
      var c = r[0], J = r[1], h = 72 * c.height / c.width, d = new J({ unit: 'mm', format: [72, h] });
      d.addImage(c.toDataURL('image/png'), 'PNG', 0, 0, 72, h, undefined, 'FAST'); return d.output('blob');
    });
  }
  /* Copier un texte : dit « Copié » seulement quand c'est vrai. */
  function copy(txt, ok) {
    var old = function () {
      var z = document.createElement('textarea'), r = false; z.value = txt; z.setAttribute('readonly', ''); z.style.cssText = 'position:fixed;top:0;left:0;opacity:0'; document.body.appendChild(z); z.select();
      try { r = document.execCommand('copy'); } catch (e) {} z.remove(); A().toast(r ? ok : 'Cet appareil ne permet pas de copier');
    };
    if (!navigator.clipboard || !navigator.clipboard.writeText) return old();
    navigator.clipboard.writeText(txt).then(function () { A().toast(ok); }, old);
  }
  /* WhatsApp : sur téléphone, la photo du ticket et son texte partent par Partager. Sur ordinateur, la discussion s'ouvre avec le texte déjà écrit,
     et la photo est copiée, à coller (Ctrl + V) ; avant, Windows ouvrait sa propre fenêtre de partage, souvent sans WhatsApp. say(texte) : le mot sous les touches. */
  function toWa(t, say) {
    var n = String(t.tel || '').replace(/\D/g, ''), c = t.cv, url, go = function () { if (!window.open(url, '_blank')) location.href = url; };
    if (n.length === 9) n = '221' + n; url = 'https://wa.me/' + n + '?text=' + encodeURIComponent(waText(t));
    if (!c || !c.toBlob) return go();
    var png = new Promise(function (ok, ko) { c.toBlob(function (b) { if (b) ok(b); else ko(); }, 'image/png'); });
    if (/Android|iPhone|iPad/i.test(navigator.userAgent)) { png.then(function (b) { if (navigator.canShare && window.SU_PRINT) window.SU_PRINT.share(b, 'ticket-' + t.u + '.png', 'image/png', waText(t)); else go(); }, go); return; }
    var w = n ? 'WhatsApp s\'ouvre chez ' + (t.client || 'le client') + ', avec le texte du ticket.' : 'WhatsApp s\'ouvre avec le texte du ticket : choisissez la personne.';
    if (!navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) { say(w); return go(); }
    navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).then(function () { say(w + ' Pour envoyer aussi la photo du ticket : dans la discussion, faites Ctrl + V.'); go(); }, function () { say(w); go(); });
  }
  function waText(x) { return 'Votre ticket Wi-Fi Ngayen Daour\nForfait : ' + x.prof + '\nNom d\'utilisateur : ' + x.u + '\nMot de passe : ' + x.p + '\nRéseau : ' + SSID + '\nUn ticket = un seul appareil. Jërëjëf !'; }

  /* ===== La page, à l'identique de l'application Gestion Wi-Fi (demande du propriétaire, 10/12/2026 : « même apparence, même technique de vente,
     même affichage des détails, sans sortir du logiciel ») : Accueil, Vente, Tickets, Clients, Comptabilité (barre du bas).
     Les données du routeur arrivent toutes les 10 minutes par le script su-wifi-data (relais : ai/wifi-data.json) ; les calculs sont ceux
     de l'application (RouterData.java) : une vente = un ticket payant + sa première connexion, archives #CLIENTARCH comprises.
     Le responsable voit tout ; un vendeur voit la même page, avec seulement les tickets qu'il a vendus. Couleurs de l'application (exception voulue). ===== */
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var dk = function (t) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(t || Date.now())); };
  var num = function (v) { return String(Math.round(+v || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  var fcfa = function (v) { return num(v) + ' FCFA'; };
  var price = function (c) { var a = String(c || '').split('|'); for (var i = 0; i < a.length; i++) if (/FCFA/i.test(a[i])) return +(a[i].replace(/\D/g, '')) || 0; return 0; };
  var client = function (c) { c = String(c || ''); var i = c.toUpperCase().indexOf('CLIENT:'); if (i < 0) return ''; var r = c.slice(i + 7), b = r.indexOf('|'); return (b >= 0 ? r.slice(0, b) : r).trim(); };
  var isFree = function (c, p) { return /(^|[^A-Z])GRATUIT([^A-Z]|$)/.test(String(c || '').toUpperCase()) || /GRATUIT/i.test(p || ''); };
  var darou = function (p) { return /^darou salam$/i.test(p || ''); };
  var pdate = function (s) { s = String(s || '').replace('T', ' '); var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/); return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : null; };
  var sdate = function (s) { var m = String(s || '').replace('T', ' ').match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}:\d{2}))?/); return m ? m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] : '') : String(s || ''); };
  var dateAt = function (s) { var r = sdate(s); return r.length > 10 ? r.slice(0, 10) + ' à ' + r.slice(11) : r; };
  var day = function (s) { return sdate(s).slice(0, 10); };
  var vms = function (v) { var t = 0, re = /(\d+)([wdhms])/g, m, k = { w: 6048e5, d: 864e5, h: 36e5, m: 6e4, s: 1e3 }; while ((m = re.exec(String(v || '')))) t += +m[1] * k[m[2]]; return t; };
  var duree = function (v) { if (!v || v === 'unlimited') return 'Illimité'; var m = vms(v); if (!m) return v; var d = Math.floor(m / 864e5), h = Math.floor(m % 864e5 / 36e5); return ((d ? d + ' jour' + (d > 1 ? 's' : '') : '') + (h ? ' ' + h + ' h' : '')).trim(); };
  var reste = function (e) { if (!e) return 'Illimité'; var d = pdate(e); if (!d) return '-'; var m = d - Date.now(); if (m <= 0) return 'Expiré'; var j = Math.floor(m / 864e5); m %= 864e5; var h = Math.floor(m / 36e5); m %= 36e5; return (j ? j + ' j ' : '') + (h ? h + ' h ' : '') + Math.floor(m / 6e4) + ' min'; };
  var upFr = function (u) { var o = { w: 0, d: 0, h: 0, m: 0, s: 0 }, re = /(\d+)([wdhms])/g, m; while ((m = re.exec(String(u || '')))) o[m[2]] = +m[1]; var d = o.d + o.w * 7, r = (d ? d + ' j ' : '') + (o.h ? o.h + ' h ' : '') + (!d && (o.m || o.h) ? o.m + ' min' : ''); return r.trim() || (o.s ? 'moins d\'une minute' : (u || '-')); };
  var ago = function (s) { var d = pdate(s); if (!d) return ''; var n = Math.floor((Date.now() - d) / 864e5); return n <= 0 ? 'aujourd\'hui' : n === 1 ? 'il y a 1 jour' : 'il y a ' + n + ' jours'; };
  var planLabel = function (n) { return darou(n) ? 'DAROU SALAM' : /^\d+-(JOURS?|SEMAINES?|HEURES?|MOIS)$/i.test(n) ? n.replace('-', ' ').toLowerCase() : n; };
  var amount = function (x) { var v = x.amount != null ? x.amount : x.price; return Math.round(+v || 0); };
  var ticketOf = function (x) { return x.ticket || x.user || ''; };
  var archField = function (src, k) { var m = String(src || '').replace(/^#CLIENTARCH\s*/i, '').match(new RegExp('(?:^|\\|\\s*)' + k + '=([^|]*)', 'i')); return m ? m[1].trim() : ''; };
  var archPrice = function (s) { if (/RETOUR/i.test(s)) { var m = String(s).match(/ANCIEN:\s*([0-9 .]+)\s*FCFA/i); if (m) return +(m[1].replace(/\D/g, '')) || 0; } return price(s); };

  /* Les calculs de l'application (RouterData.compute). */
  function compute(D, st) {
    var d = { users: [], up: {}, ses: {}, online: {}, act: {}, prof: {}, com: {}, dis: {}, sales: [], free: [], exp: [], cr: [], pay: [], lost: [], lostT: {}, lostS: {}, lostTotal: 0, ret: [], owed: [], back: [], paid: {}, sold: {}, owedDone: {}, val: {} };
    D = D || { users: [], up: {}, ses: {}, scr: [], bind: [], res: {} }; d.D = D; d.users = D.users || []; d.up = D.up || {}; d.ses = D.ses || {};
    ((st && st.active) || []).forEach(function (x) { d.online[x.u] = 1; d.act[x.u] = x; });
    ((st && st.profiles) || []).forEach(function (p) { d.val[p.name] = p.validity; });
    Object.keys(d.up).forEach(function (u) { d.prof[u] = d.up[u].p; });
    d.users.forEach(function (u) { d.com[u.n] = u.c; if (u.d) d.dis[u.n] = 1; });
    d.bypass = (D.bind || []).filter(function (b) { return /bypass/i.test(b.t); }).length;
    var first = function (n) { return (d.ses[n] || [])[0] || ''; };
    d.first = first;
    d.users.forEach(function (u) { var p = d.prof[u.n] || ''; if (isFree(u.c, p)) d.free.push([u.n, client(u.c), p, first(u.n)]); });
    d.free.sort(function (a, b) { return a[3] < b[3] ? 1 : -1; });
    var by = {}, put = function (t, c, p, pr, s) { var k = t + '|' + s; if (!by[k]) by[k] = { ticket: t, client: c, profile: p, price: pr, started: s }; };
    d.users.forEach(function (u) { var s = first(u.n), pr = price(u.c), p = d.prof[u.n] || ''; if (s && pr > 0 && !darou(p)) put(u.n, client(u.c), p, pr, s); });
    var grab = function (x, pre, tag, into) { if (x.n.indexOf(pre) === 0 && x.s.indexOf(tag) === 0) { try { into.push(JSON.parse(x.s.slice(tag.length))); } catch (e) {} } };
    (D.scr || []).forEach(function (x) {
      if (x.s.indexOf('#CLIENTARCH') === 0) { var t = archField(x.s, 'ticket'), p = archField(x.s, 'profile'), s = archField(x.s, 'started'), pr = archPrice(x.s); if (t && s && pr > 0 && !darou(p)) put(t, client(x.s), p, pr, s); }
      grab(x, 'ACC-DEP-', '#ACCEXP ', d.exp); grab(x, 'ACC-CR-', '#ACCCR ', d.cr); grab(x, 'ACC-PERTE-', '#ACCPERTE ', d.lost); grab(x, 'ACC-PAY-', '#ACCPAY ', d.pay); grab(x, 'ACC-RET-', '#ACCRET ', d.ret); grab(x, 'ACC-DUR-', '#ACCDUR ', d.back); grab(x, 'ACC-DU-', '#ACCDU ', d.owed);
    });
    /* Créances perdues (Wi-Fi Natif 3.9, le propriétaire, 20/12/2026 : « on doit pouvoir supprimer les créances non payées », v939) :
       le client ne paiera pas ; la vente sort des Ventes, des Créances et du Solde, son nom reste dans la liste (en gris). Une fiche « annule » ne compte plus. */
    d.lost = d.lost.filter(function (l) { return !l.annule; });
    d.lost.forEach(function (l) { var t = ticketOf(l); d.lostT[t] = 1; d.lostS[t] = l.started || ''; d.lostTotal += amount(l); });
    Object.keys(by).forEach(function (k) { var s = by[k]; if (d.lostT[s.ticket] && (!d.lostS[s.ticket] || d.lostS[s.ticket] === s.started)) delete by[k]; });
    d.sales = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.started < b.started ? 1 : -1; });
    var desc = function (L) { L.sort(function (a, b) { return String(a.date || '') < String(b.date || '') ? 1 : -1; }); };
    d.salesTotal = 0; d.sales.forEach(function (s) { d.sold[s.ticket] = 1; d.salesTotal += s.price; });
    d.pay.forEach(function (p) { d.paid[ticketOf(p)] = 1; });
    d.debt = 0; d.unpaid = d.cr.filter(function (c) { var t = ticketOf(c); return d.sold[t] && !d.paid[t] && !d.lostT[t]; }); d.unpaid.forEach(function (c) { d.debt += amount(c); });
    d.expTotal = 0; d.exp.forEach(function (e) { d.expTotal += amount(e); });
    d.retTotal = 0; d.ret.forEach(function (r) { d.retTotal += amount(r); });
    d.back.forEach(function (b) { d.owedDone[b.owedId] = 1; });
    d.owedTotal = 0; d.owed.forEach(function (o) { if (!d.owedDone[o.id]) d.owedTotal += amount(o); });
    desc(d.owed); desc(d.exp); desc(d.ret);
    d.cash = d.salesTotal - d.debt; d.balance = d.cash - d.expTotal;
    d.creditFor = function (t) { return d.cr.filter(function (c) { return ticketOf(c) === t; })[0]; };
    return d;
  }
  function etat(d, n) { var c = d.com[n] || '', p = d.prof[n] || '', e = (d.up[n] || {}).e || ''; if (darou(p)) return 'DAROU SALAM'; if (/^\s*VENDU/i.test(c) || (e && e !== 'not-yet-running')) return 'Ticket vendu'; return 'Ticket non vendu'; }
  function etatFr(d, n) { if (d.dis[n]) return 'Désactivé'; var s = String((d.up[n] || {}).s || '').toLowerCase(); if (s.indexOf('running') === 0) return 'Actif'; if (s.indexOf('waiting') >= 0) return 'Pas encore utilisé'; if (s === 'used' || s.indexOf('expired') >= 0) return 'Terminé'; var e = etat(d, n); return e === 'DAROU SALAM' ? 'Actif' : e; }

  /* Image du ticket, comme l'application (576 × 650 px, imprimante 80 mm) : en-tête, identifiant, mot de passe, client, offre, QR code. */
  function loadQr() { if (window.qrcode) return Promise.resolve(window.qrcode); return new Promise(function (ok) { var sc = document.createElement('script'); sc.src = 'js/vendor/qrcode.js'; sc.onload = function () { ok(window.qrcode); }; sc.onerror = function () { ok(null); }; document.head.appendChild(sc); }); }
  function loginUrl(t) { return 'http://' + LOGIN + '/qr/login.html?u=' + encodeURIComponent(t.u) + '&p=' + encodeURIComponent(t.p); }
  function ticketImg(t, z) {
    z = z || 1;
    return loadQr().then(function (Q) {
      var W = 576, H = 650, c = document.createElement('canvas'); c.width = W * z; c.height = H * z; var g = c.getContext('2d'); g.scale(z, z);
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.strokeStyle = '#111'; g.lineWidth = 3; g.strokeRect(12, 12, W - 24, H - 24); g.fillStyle = '#111';
      var fit = function (s, x, y, max, size, bold, al) { g.textAlign = al || 'left'; var z = size; do { g.font = (bold ? 'bold ' : '') + z + 'px sans-serif'; z--; } while (g.measureText(s).width > max && z > 11); g.fillText(s, x, y); };
      fit('NGAYEN DAOUR', W / 2, 58, W - 40, 27, 1, 'center'); fit('SOUNIOU FIERTE', W / 2, 91, W - 40, 22, 1, 'center'); fit('TICKET WI-FI', W / 2, 124, W - 40, 20, 1, 'center');
      fit('Identifiant : ' + t.u, 28, 177, W - 56, 21, 1); fit('Mot de passe : ' + t.p, 28, 217, W - 56, 21, 1);
      var y = 257; if (t.client) { fit('Client : ' + t.client, 28, y, W - 56, 19, 1); y += 40; }
      fit(planLabel(t.prof) + (t.price ? ' · ' + fcfa(t.price) : ''), 28, y, W - 56, 20, 1);
      var qs = t.client ? 190 : 210, qy = t.client ? 316 : 278;
      if (Q) { var q = Q(0, 'M'); q.addData(loginUrl(t)); q.make(); var n = q.getModuleCount(), cs = qs / (n + 2), x0 = (W - qs) / 2; g.fillStyle = '#fff'; g.fillRect(x0, qy, qs, qs); g.fillStyle = '#000';
        for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect(Math.floor((x0 + (k + 1) * cs) * z) / z, Math.floor((qy + (r + 1) * cs) * z) / z, Math.ceil(cs * z) / z, Math.ceil(cs * z) / z); }
      g.fillStyle = '#111'; fit('Scannez le QR code pour vous connecter', W / 2, 550, W - 32, 15, 1, 'center'); fit('Wi-Fi Ngayen Daour', W / 2, 578, W - 32, 15, 0, 'center');
      return c;
    });
  }

  var ICO = {
    home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    sale: '<svg viewBox="0 0 24 24"><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.5 12h11l2-8H6.5"/></svg>',
    tickets: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-3a2 2 0 0 0 0-4z"/><path d="M9 9h6M9 15h6"/></svg>',
    clients: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M17 11a3 3 0 1 0-1-5.8M21.5 20a5.5 5.5 0 0 0-4-5.3"/></svg>',
    account: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>'
  };
  /* La console complète de l'application, servie par Cloudflare (tunnel vers le routeur, accès protégé) : 100 % des fonctions, pour le responsable. */
  var CONSOLE = 'https://vente.saloumuniversservices-groupe.com/natif.html';
  /* Petites icônes des cases, comme l'application (traits blancs). */
  var SV = function (d) { return '<svg viewBox="0 0 24 24" class="wfn-ic"><path d="' + d + '"/></svg>'; };
  var IC = { Connectés: SV('M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M17 11a3 3 0 1 0-1-5.8M21.5 20a5.5 5.5 0 0 0-4-5.3'), Tickets: SV('M3 7a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-3a2 2 0 0 0 0-4zM9 9h6M9 15h6'),
    Bypass: SV('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'), RouterOS: SV('M3 14h18v6H3zM7 17h.01M11 17h.01M8 14l-3-6M16 14l3-6'),
    Ventes: SV('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.2 0-2.2-.6-2.7-1.6M12 6.5v1.5M12 16v1.5'),
    Encaissements: SV('M3 7h18v12H3zM3 11h18M7 15h3'), Créances: SV('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2'), Dépenses: SV('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.2 0-2.2-.6-2.7-1.6'),
    Retours: SV('M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'), Gratuit: SV('M3 7a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-3a2 2 0 0 0 0-4z'),
    Solde: SV('M3 7h18v12H3zM16 13h.01M3 7l3-3h12l3 3'), Aujourd: SV('M4 5h16v15H4zM4 9h16M8 3v4M16 3v4'), Ce: SV('M4 20V10M10 20V4M16 20v-7M22 20H2') };
  var icOf = function (lab) { return IC[String(lab).split(/[ ']/)[0]] || ''; };
  var NAV = [['home', 'Accueil'], ['sale', 'Vente'], ['tickets', 'Tickets'], ['clients', 'Clients'], ['account', 'Comptabilité']];

  window.SU_VIEWS.wifi = function (arg) {
    var a = A(), esc = a.esc, scr = /^(sale|tickets|clients|account|console)$/.test(arg || '') ? arg : 'home';
    var me = ++LIVE, navNow = Date.now() - NAV.at < 4000;
    /* La console ne s'ouvre toute seule qu'en arrivant par le menu : jamais après un Retour ni après un changement d'écran du Wi-Fi. */
    var lastSig = '', conDone = (navNow || (a.S || {}).back) ? 1 : 0, I = { st: null, q: [], ventes: [] }, d = compute(null, null), timer = null, clk = null, q = '', who = 'tous';
    /* Cet écran vient d'être ouvert depuis l'accueil du Wi-Fi : son pas d'historique le note (wfUp), pour que « Accueil » revienne sur le pas de l'accueil. */
    if (NAV.up && navNow && scr !== 'home' && scr !== 'console') { try { history.replaceState(Object.assign({}, history.state, { wfUp: 1 }), ''); } catch (e) {} }
    NAV.up = 0;
    a.shell('wifi', '<div class="wfn"><div class="wfn-top"><div class="wfn-tl" id="wnTl"></div><div class="wfn-brand">Gestion <span>Wi-Fi</span><small>Ngayen Daour ❧</small></div><div class="wfn-cnl">Console</div><div class="wfn-tb" id="wnTb"></div></div>' +
      '<div class="wfn-body" id="wnB"><div class="wfn-panel"><div class="wfn-sub">Chargement…</div></div></div>' +
      '<nav class="wfn-nav">' + NAV.map(function (n) { return '<button type="button" data-go="' + n[0] + '" class="' + (n[0] === scr ? 'on' : '') + '">' + ICO[n[0]] + '<span>' + n[1] + '</span></button>'; }).join('') + '</nav></div>');
    var root = document.querySelector('.wfn');
    /* La vue simple prend tout l'écran, du dessous de la barre du haut jusqu'en bas (le propriétaire, 20/12/2026 : « il doit prendre tout l'écran », v938) :
       sa hauteur suit l'écran, aussi quand il tourne ; la barre du bas reste donc tout en bas, même quand la page est courte. */
    var fullFit = function () {
      var w = document.querySelector('.wfn'); if (!w) return;
      if (w.classList.contains('wfn-con')) { w.style.minHeight = ''; return; }
      var top = 0, e = w; while (e) { top += e.offsetTop || 0; e = e.offsetParent; }
      w.style.minHeight = Math.max(360, Math.round(window.innerHeight - top)) + 'px';
    };
    fullFit(); setTimeout(fullFit, 300);
    window.SU_WF_FULL = fullFit;
    /* Compte sans droit (demande du propriétaire, 12/12/2026 : « même cette image ne doit pas s'afficher ici ») : rien du décor Wi-Fi n'est montré
       tant que le droit n'est pas confirmé ; refusé = une simple carte du logiciel, sans nom ni image du Wi-Fi. */
    if (!can() && !(a.S || {}).wifiOnly) root.style.visibility = 'hidden';
    var deny = function () { try { localStorage.setItem(KEY(), JSON.stringify({ ok: false, at: Date.now() })); } catch (e) {} if (root.parentNode) root.outerHTML = '<div class="card"><div class="empty">Cette page n\'est pas disponible pour votre compte.</div></div>'; };
    [].forEach.call(root.querySelectorAll('[data-go]'), function (b) { b.onclick = function () { go(b.dataset.go); }; });
    /* Changer d'écran sur place, sans pas d'historique : le même écran touché de nouveau, et la console (« Console complète » / « Vue simple » : une autre vue de la même page). */
    var goIn = function (s) { scr = s; q = ''; lastSig = ''; if ($('wnB')) $('wnB').innerHTML = ''; [].forEach.call(root.querySelectorAll('.wfn-nav [data-go]'), function (b) { b.classList.toggle('on', b.dataset.go === s); }); try { history.replaceState(history.state, '', '#/wifi' + (s === 'home' ? '' : '/' + s)); } catch (e) {} render(); window.scrollTo(0, 0); };
    /* Le Retour dans Tickets Wi-Fi (demande du propriétaire, 16/12/2026, vidéo : « le Retour doit être revu » ; depuis Clients, le Retour ramenait au menu du logiciel, v828) :
       l'accueil du Wi-Fi est la base. Ouvrir Vente, Tickets, Clients ou Comptabilité depuis l'accueil ajoute UN pas d'historique (adresse #/wifi/<écran>, une vraie page pour route()) :
       le Retour (flèche du haut ou touche du téléphone) revient à l'accueil du Wi-Fi, à la même hauteur. Passer d'un de ces écrans à un autre ne rajoute pas de pas,
       et toucher « Accueil » revient sur le pas de l'accueil. Depuis l'accueil du Wi-Fi, le Retour fait comme avant (le menu). */
    var go = function (s) {
      var h = '#/wifi' + (s === 'home' ? '' : '/' + s), st = history.state || {};
      if (s === scr || s === 'console' || scr === 'console' || location.hash === h) return goIn(s);
      NAV.at = Date.now(); NAV.up = 0;
      if (scr === 'home') { NAV.up = 1; location.hash = h; return; }
      if (s === 'home' && st.wfUp) { history.back(); return; }
      if (s !== 'home' && st.wfUp) NAV.up = 1;
      try { location.replace(h); } catch (e) { location.hash = h; }
    };
    var $ = function (id) { return document.getElementById(id); };
    /* La console complète prend toute la page du logiciel, jusqu'en bas de l'écran (demande du propriétaire, 16/12/2026 :
       « il faut qu'il prenne bien la page du logiciel », v825) : sa hauteur suit l'écran, aussi quand il tourne. */
    var conFit = function () {
      var f = $('wnFr'); if (!f) return;
      var m = document.querySelector('main'), pb = m ? parseFloat(getComputedStyle(m).paddingBottom) || 0 : 0;
      /* La place du cadre se compte sans le petit glissement d'entrée de la page (suIn : 16 px), sinon il restait un vide en bas (v826). */
      var top = 0, e = f; while (e) { top += e.offsetTop || 0; e = e.offsetParent; }
      f.style.height = Math.max(420, Math.round(window.innerHeight - top - pb - 2)) + 'px';
    };
    window.SU_WF_FIT = conFit;
    if (!window.SU_WF_RZ) {
      window.SU_WF_RZ = 1;
      window.addEventListener('resize', function () { if (document.getElementById('wnFr') && window.SU_WF_FIT) window.SU_WF_FIT(); if (window.SU_WF_FULL) window.SU_WF_FULL(); });
      /* La console dit « je suis affichée » (petit signal du relais, rien de secret dedans) : l'aide ouverte toute seule se referme. */
      window.addEventListener('message', function (e) {
        if (!e.data || e.data.su !== 'console-ok' || !/^https:\/\/[a-z0-9-]+\.saloumuniversservices-groupe\.com$/.test(String(e.origin || ''))) return;
        window.SU_WF_OK = Date.now();
        var x = document.getElementById('wnAide'); if (x && x.getAttribute('data-auto')) { x.classList.remove('on'); x.removeAttribute('data-auto'); if (window.SU_WF_FIT) window.SU_WF_FIT(); }
      });
    }
    /* Pas de signal de la console après 9 secondes (page grise, session Cloudflare finie) : l'aide s'ouvre toute seule. */
    var conWatch = function () {
      var t0 = Date.now(); window.SU_WF_OK = 0;
      setTimeout(function () { var x = $('wnAide'); if (x && $('wnFr') && !(window.SU_WF_OK >= t0) && !x.classList.contains('on')) { x.classList.add('on'); x.setAttribute('data-auto', '1'); conFit(); } }, 9000);
    };
    var card = function (title, right, rc, l2, l3, attr) { return '<button type="button" class="wfn-card"' + (attr || '') + '><div class="grow"><div class="wfn-ct"><b>' + esc(title) + '</b>' + (right ? '<em style="color:' + (rc || 'var(--wo)') + '">' + esc(right) + '</em>' : '') + '</div>' + (l2 ? '<div class="wfn-cl">' + esc(l2) + '</div>' : '') + (l3 ? '<div class="wfn-cl">' + esc(l3) + '</div>' : '') + '</div><i>›</i></button>'; };
    var dlg = function (title, lines, btns, ready) { a.sheet('<div class="wfn-dlg"><h2>' + esc(title) + '</h2><div class="wfn-dl">' + lines + '</div><div class="wfn-db">' + (btns || '') + '</div></div>', ready || function () {}); }; /* sans touche à brancher (ticket archivé), la fenêtre s'ouvre quand même en entier */
    var noData = function () { return !d.D.at ? '<div class="wfn-note">Les détails du routeur (tickets, historique, comptabilité) arrivent dès que le routeur envoie ses données (toutes les 10 minutes).</div>' : ''; };
    var clock = function () { var e = $('wnClk'); if (!e || me !== LIVE) { clearInterval(clk); return; } var n = new Date(); e.innerHTML = '<span>' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(n).replace(/^./, function (c) { return c.toUpperCase(); }) + '</span><b>' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(n) + '</b>'; };

    /* Accueil d'une vendeuse : seulement ce qu'elle a vendu aujourd'hui et ce mois, avec sa commission. */
    var mine = function () { var td = dk(), V = I.ventes || [], T = V.filter(function (x) { return x.d === td; }), M = V.filter(function (x) { return x.d.slice(0, 7) === td.slice(0, 7); }), r = rate(I.me);
      return '<div class="wfn-panel"><div class="wfn-t">Mes ventes</div><div class="wfn-sub">Touchez une carte pour voir chaque ticket</div><div class="wfn-money"><button type="button" class="wfn-m m-teal" data-k="account"><span>' + icOf('Aujourd') + 'Aujourd\'hui</span><b>' + num(sumV(T)) + '</b><small>FCFA · ' + T.length + ' ticket(s)</small>' + ptS(T) + '</button><button type="button" class="wfn-m m-green" data-k="account"><span>' + icOf('Ce') + 'Ce mois</span><b>' + num(sumV(M)) + '</b><small>FCFA' + (r ? ' · ma commission ' + num(Math.round(sumV(M) * r / 100)) : '') + '</small>' + ptS(M) + '</button></div>' + (owed().length ? '<button type="button" class="wfn-bal owed" data-k="account"><span>Crédits à encaisser<small>' + owed().length + ' client(s)</small></span><b>' + num(sumV(owed())) + ' FCFA</b></button>' : '') + '</div>'; };
    /* Les ventes d'un revendeur repartent de 0 à chaque versement (le propriétaire, 29/12/2026 : « les noms qu'ils ont vendus doivent être à 0 à chaque versement,
       mais ils doivent toujours pouvoir ouvrir leurs tickets », v1032) : son accueil montre seulement les noms depuis le dernier versement confirmé ; les anciens tickets s'ouvrent à part. */
    var since = function () { var q0 = vSplit(I.me), N = q0.now, O = q0.old;
      return '<div class="wfn-panel wfn-sales"><div class="wfn-t">' + (q0.t0 ? 'Mes ventes depuis le versement du ' + esc(q0.day) : 'Mes ventes') + ' : ' + N.length + '</div>' +
        (N.length ? N.slice(0, 12).map(function (v) { return card(v.client || 'Sans nom client', v.price ? fcfa(v.price) : 'gratuit', v.mode === 'Crédit' && !v.paidAt ? 'var(--wr)' : '', planLabel(v.prof) + ' · ID ' + v.u, when(v.at), ' data-t="' + esc(v.u) + '"'); }).join('') : '<div class="wfn-sub">Aucune vente pour l\'instant.</div>') +
        (N.length > 12 ? '<button type="button" class="wfn-btn" data-tl="now" style="width:100%;margin-top:10px">Voir les ' + N.length + '</button>' : '') +
        (O.length ? '<button type="button" class="wfn-btn" data-tl="old" style="width:100%;margin-top:10px">Mes anciens tickets (' + O.length + ')</button>' : '') + '</div>'; };
    /* ---------- Accueil ---------- */
    var home = function () {
      var st = I.st || {}, res = d.D.res || {}, late = !I.seen || Date.now() - I.seen > 3 * 6e4;
      var kp = function (lab, b, cls, v, go2) { return '<button type="button" class="wfn-kpi" data-k="' + go2 + '"><div class="h"><span>' + icOf(lab) + lab + '</span><i class="' + cls + '">' + b + '</i></div><div class="v">' + v + '</div></button>'; };
      var mo = function (cls, lab, v, unit, k, sub) { return '<button type="button" class="wfn-m ' + cls + '" data-f="' + k + '"><span>' + icOf(lab) + lab + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '<b>' + v + '</b><small>' + unit + '</small></button>'; };
      $('wnB').innerHTML = '<div class="wfn-hero"><div class="wfn-k">CONSOLE DE GESTION</div><h1>Wi-Fi Ngayen Daour</h1><div class="wfn-sub">Vente, tickets, clients et réseau au même endroit.</div><div class="wfn-clock" id="wnClk"></div></div>' +
        '<div class="wfn-g2">' + kp('Connectés', 'C', 'bg', st.active ? st.active.length : '—', 'clients') + kp('Tickets', 'T', 'bo', d.D.at ? d.users.length : (st.users || '—'), 'tickets') +
        kp('Bypass', 'B', 'bb', d.D.at ? d.bypass : '—', '') + kp('RouterOS', 'R', 'bd', esc(res.v || '—'), '') + '</div>' +
        '<div class="wfn-panel"><div class="wfn-router"><div class="wfn-rb"><b>MikroTik</b><small>' + esc(res.board || 'CCR2004-16G-2S+') + '</small><small>Uptime : ' + esc(upFr(res.up || st.up)) + ' · CPU : ' + esc((res.cpu || st.cpu || '—') + '%') + '</small></div><span class="wfn-chip' + (late ? ' off' : '') + '">● ' + (late ? 'Hors ligne' : 'Sync.') + '</span></div>' +
        '<div class="wfn-note">' + (late ? '⚠️ Le routeur n\'est pas venu ' + (I.seen ? 'depuis ' + ago2(I.seen) : 'encore') + ' : les tickets vendus attendent et seront créés dès qu\'il revient.' : 'Routeur relié (vu ' + ago2(I.seen) + ')' + (d.D.at ? ' · détails du ' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit' }).format(new Date(d.D.at)) : '')) + '</div>' +
        '<div class="wfn-btns"><button type="button" class="wfn-btn" id="wnRe">⟳  Actualiser</button><button type="button" class="wfn-btn or" id="wnNew">+  Nouvelle vente</button></div></div>' +
        wavBtn() + (d.seller ? mine() : '<div class="wfn-panel"><div class="wfn-t">Comptabilité</div><div class="wfn-sub">' + (d.seller ? 'Vos ventes seulement · touchez une carte pour voir le détail' : 'Touchez une carte pour voir le détail') + '</div><div class="wfn-money">' +
        mo('m-green', 'Ventes', num(d.salesTotal), 'FCFA', 'sales') + mo('m-blue', 'Encaissements', num(d.cash), 'FCFA', 'cash') + mo('m-orange', 'Créances', num(d.debt), 'FCFA', 'debt') +
        mo('m-red', 'Dépenses', num(d.expTotal), 'FCFA', 'expenses') + mo('m-orange', 'Retours', num(d.retTotal), 'FCFA', 'returns') + mo('m-purple', 'Gratuit', d.free.length, 'tickets', 'free') + '</div>' +
        '<button type="button" class="wfn-bal" data-f="all"><span>' + icOf('Solde') + 'Solde<small>Encaiss. − Dépenses</small></span><b>' + num(d.balance) + ' FCFA</b></button>' +
        (d.owedTotal ? '<button type="button" class="wfn-bal owed" data-f="owed"><span>Dû aux clients<small>Ce que je dois rendre</small></span><b>' + num(d.owedTotal) + ' FCFA</b></button>' : '') + noData() + '</div>') +
        (d.seller ? since() : '<div class="wfn-panel wfn-sales"><div class="wfn-t">12 dernières ventes</div>' + (d.sales.length ? d.sales.slice(0, 12).map(function (s) { return card(s.client || 'Sans nom client', fcfa(s.price), '', s.profile + ' · ID ' + s.ticket, sdate(s.started), ' data-t="' + esc(s.ticket) + '"'); }).join('') : '<div class="wfn-sub">Aucune vente récente</div>') + '</div>');
      clock(); clearInterval(clk); clk = setInterval(clock, 1000);
      $('wnRe').onclick = function () { a.toast('Actualisation…'); load(); }; $('wnNew').onclick = function () { go('sale'); };
      [].forEach.call($('wnB').querySelectorAll('[data-k]'), function (b) { b.onclick = function () { if (b.dataset.k) go(b.dataset.k); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-tl]'), function (b) { b.onclick = function () { var q0 = vSplit(I.me); tkList(b.dataset.tl === 'old' ? 'Mes anciens tickets' : 'Mes ventes', b.dataset.tl === 'old' ? q0.old : q0.now); }; });
      wire();
    };
    var ago2 = function (t) { var m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : 'il y a ' + Math.round(m / 60) + ' h'; };
    var wire = function () {
      [].forEach.call($('wnB').querySelectorAll('[data-f]'), function (b) { b.onclick = function () { finance(b.dataset.f); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-wq]'), function (b) { b.onclick = function () { wavSheet(); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-t]'), function (b) { b.onclick = function () { ticket(b.dataset.t); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-c]'), function (b) { b.onclick = function () { cli(b.dataset.c); }; });
    };

    /* ---------- Comptabilité : chaque carte ouvre sa liste (comme finance() de l'application) ---------- */
    var finance = function (k) {
      var R = [], sum = '', row = function (t, amt, l2, tk, red) { R.push(card(t, (amt < 0 ? '− ' : '') + fcfa(Math.abs(amt)), red ? 'var(--wr)' : 'var(--wo)', l2.split('\n')[0], l2.split('\n')[1] || '', tk ? ' data-t="' + esc(tk) + '"' : '')); }, T = '';
      if (k === 'sales' || k === 'cash') { var n = 0, tot = 0; T = k === 'sales' ? 'Ventes' : 'Encaissements';
        d.sales.forEach(function (s) { if (k === 'cash' && d.creditFor(s.ticket) && !d.paid[s.ticket]) return; n++; tot += s.price; row(s.client || 'Sans nom client', s.price, s.profile + ' · ID ' + s.ticket + '\n' + sdate(s.started), s.ticket); });
        sum = n + (k === 'sales' ? ' vente(s) · ' : ' encaissement(s) · ') + fcfa(tot); }
      else if (k === 'debt') { T = 'Créances'; var late = 0, td = dk(); d.unpaid.forEach(function (c) { var t = ticketOf(c), over = String(c.dueDate || '').slice(0, 10) && td > String(c.dueDate).slice(0, 10); if (over) late++; row(c.client || 'Client', amount(c), 'ID ' + t + '\nÉchéance ' + day(c.dueDate || '-') + (over ? ' · EN RETARD' : ''), t, over); });
        d.lost.forEach(function (l) { var t = ticketOf(l); R.push(card(l.client || 'Client', fcfa(amount(l)), '#b0b8b4', 'ID ' + t, 'CRÉANCE PERDUE le ' + day(l.date || '-') + (l.why ? ' · ' + l.why : ''), ' data-t="' + esc(t) + '"')); });
        sum = d.unpaid.length + ' crédit(s) impayé(s) · ' + fcfa(d.debt) + (late ? '<br>⚠ ' + late + ' en retard' : '') + (d.lost.length ? '<br>' + d.lost.length + ' créance(s) perdue(s) · ' + fcfa(d.lostTotal) + ' (hors des ventes)' : '') + '<br>« Il ne paiera pas » se fait dans l\'application Wi-Fi Natif (touchez le crédit)'; }
      else if (k === 'expenses') { T = 'Dépenses'; d.exp.forEach(function (e) { row(e.description || 'Dépense', amount(e), (e.category || '-') + ' · ' + sdate(e.date) + (e.note ? '\n' + e.note : ''), '', 1); }); sum = d.exp.length + ' dépense(s) · ' + fcfa(d.expTotal); }
      else if (k === 'returns') { T = 'Retours'; d.ret.forEach(function (r) { row(r.client || 'Sans nom', amount(r), (r.profile || '-') + ' · ID ' + ticketOf(r) + '\n' + sdate(r.date), ''); }); sum = d.ret.length + ' retour(s) · ' + fcfa(d.retTotal); }
      else if (k === 'owed') { T = 'Dû aux clients'; var open = 0; d.owed.forEach(function (o) { var bk = d.owedDone[o.id]; if (!bk) open++; row(o.client || 'Client', amount(o), (o.reason || 'Sans motif') + ' · ' + sdate(o.date) + (bk ? '\nRENDU' : '\nÀ rendre'), '', !bk); }); sum = open + ' montant(s) à rendre · ' + fcfa(d.owedTotal); }
      else if (k === 'free') { T = 'Tickets gratuits'; d.free.forEach(function (f) { R.push(card(f[1] || 'Ticket gratuit', '', '', (f[2] || '-') + ' · ID ' + f[0], f[3] ? sdate(f[3]) : 'Pas encore utilisé', ' data-t="' + esc(f[0]) + '"')); }); sum = d.free.length + ' ticket(s) gratuit(s)'; }
      else { T = 'Comptabilité'; row('Ventes', d.salesTotal, '', ''); row('Créances impayées', -d.debt, '', '', 1); row('Encaissements', d.cash, '', ''); row('Dépenses', -d.expTotal, '', '', 1); row('Solde', d.balance, '', '');
        if (d.owedTotal) { row('Dû aux clients', -d.owedTotal, '', '', 1); row('Après ce que je dois', d.balance - d.owedTotal, '', ''); } sum = 'Solde = Encaissements − Dépenses'; }
      a.sheet('<div class="wfn wfn-sh"><h2>' + esc(T) + '</h2><div class="wfn-sum">' + sum + '</div><div class="wfn-list">' + (R.join('') || '<div class="wfn-sub">Rien pour l\'instant.</div>') + '</div></div>', function (sh) {
        [].forEach.call(sh.querySelectorAll('[data-t]'), function (b) { b.onclick = function () { ticket(b.dataset.t); }; }); });
    };

    /* ---------- Donner un ticket à un autre client (le propriétaire, 31/12/2026 : « modifier les noms des tickets pour les donner à d'autres clients si le premier client
       a changé d'avis, au lieu de créer des tickets qui gonflent leur bénéfice », « pas ce qui est déjà connecté mais ceux qui ne le sont pas encore », v1044) ----------
       Le même ticket, une seule vente, une seule commission. Le responsable : tous ; un vendeur : ceux qu'il a vendus. Le relais vérifie encore (/wf/edit, give). */
    var rowOf = function (u) { return (I.ventes || []).filter(function (x) { return x.u === u; }).sort(function (p, r) { return r.at - p.at; })[0]; };
    /* Jamais connecté ? Même règle que wfUsed() du relais : les deux changent ensemble. */
    var used = function (u) { var up = d.up[u] || {}, s = String(up.s || '').toLowerCase(), e = String(up.e || ''); return !!(d.online[u] || d.ses[u] || (!darou(up.p) && (s.indexOf('running') === 0 || s === 'used' || s.indexOf('expired') >= 0 || (e && e !== 'not-yet-running' && !/unlimited/i.test(e))))); };
    var libre = function (v) { if (!v || !d.D.at || used(v.u) || d.dis[v.u]) return false; if (d.com[v.u] != null) return true; var x = I.q.filter(function (t) { return t.id === v.id; })[0]; return !!(x && (x.st === 'attente' || (x.st === 'cree' && (x.done || 0) > d.D.at - 12e4))); };
    var frees = function () { return (I.ventes || []).filter(libre).sort(function (p, r) { return r.at - p.at; }); };
    var wasTxt = function (v) { var L = (v && v.was) || [], w = L[L.length - 1]; return w ? 'Avant : ' + (w.client || 'sans nom') + ', changé le ' + when(w.at) + (w.byName ? ' par ' + w.byName : '') : ''; };
    /* Seul le nom change : le paiement de la vente reste comme il est (Cheikh, 31/12/2026 : « comment il a payé, ce n'est pas la peine »).
       done(vente) : appelé quand c'est enregistré ; la fenêtre du dessous se refait (règle du Retour). */
    var give = function (v, done) {
      if (!v) return; var cr = v.mode === 'Crédit' && !v.paidAt, S = a.S || {};
      dlg('Donner à un autre client', 'Ticket ' + esc(v.u) + ' · ' + esc(planLabel(v.prof)) + ' · ' + (v.price ? fcfa(v.price) : 'gratuit') + '<br>Au nom de <b>' + esc(v.client || 'Sans nom client') + '</b>, jamais connecté' +
        '<div class="wfn-gv"><label>Nom du nouveau client</label><input class="input" id="gvC" maxlength="40" autocomplete="off"><label>Son WhatsApp (facultatif)</label><input class="input" id="gvT" type="tel" data-ctcname="gvC" autocomplete="off"></div>' +
        '<div class="wfv-chk"><b>C\'est la même vente : aucun ticket de plus.</b><div>Le numéro et le mot de passe restent les mêmes : ' + esc(v.client || 'le premier client') + ' ne doit plus avoir ce ticket.' + (cr ? ' Le crédit pas encore payé passe au nouveau nom.' : '') + '</div></div>',
        '<button type="button" class="wfn-db1" id="gvOk">Donner le ticket</button>', function (sh, close) {
          var g = function (i) { return sh.querySelector('#' + i); }, ok = g('gvOk');
          ok.onclick = function () {
            var n = g('gvC').value.replace(/\s+/g, ' ').trim(); if (!n) { a.toast('Écrivez le nom du nouveau client'); g('gvC').focus(); return; }
            if (n.toLowerCase() === String(v.client || '').toLowerCase()) { a.toast('Ce ticket est déjà au nom de ' + v.client); return; }
            ok.disabled = true;
            edit(v.id)({ give: 1, client: n, tel: g('gvT').value, byName: S.name || S.displayName || '' }).then(function (r) {
              /* Le nouveau nom partout, tout de suite (le relais le rend ensuite avec les données du routeur). */
              I.q.forEach(function (t) { if (t.id === r.id) { t.client = r.client; t.tel = r.tel; } });
              d.users.forEach(function (u) { if (u.n === r.u) { u.c = nameIn(u.c, r.client); d.com[u.n] = u.c; } });
              lastSig = ''; a.toast('Ticket ' + r.u + ' donné à ' + r.client); close(); if (done) done(r); render(); if (me === LIVE && $('wnQ')) (scr === 'tickets' ? tickets : clients)();
            }).catch(function (e) { ok.disabled = false; a.toast((e && e.error) || 'Impossible, réessayez'); });
          };
        });
    };
    /* Le nom du client dans le commentaire du ticket (wfCm du relais). */
    var nameIn = function (c, n) { c = String(c || ''); var i = c.toUpperCase().indexOf('CLIENT:'); if (i < 0) return c.replace(/FCFA/i, function (m) { return m + ' | CLIENT: ' + n; }); var b = c.indexOf('|', i); return c.slice(0, i) + 'CLIENT: ' + n + (b < 0 ? '' : ' ' + c.slice(b)); };

    /* ---------- Changer le forfait d'un ticket jamais connecté (Cheikh, 01/01/2027 : « ils doivent aussi pouvoir modifier leurs forfaits pour les clients qui changent d'avis », v1070) ----------
       Le même ticket (même numéro, même mot de passe), une seule vente : son prix, donc la commission, devient celui du nouveau forfait. La différence que le client ajoute, ou qu'on lui rend, a son moyen.
       C'est le routeur qui le change (script su-wifi-pull, v=2 : I.rv), après avoir vérifié que le ticket n'a jamais servi ; la vente ne change qu'à ce moment-là (wfPlan du relais). */
    var plansF = function (v) { return ((I.st && I.st.profiles) || []).filter(function (p) { var n = String(p.name || '').toUpperCase(); return n && p.price > 0 && !darou(p.name) && p.name !== v.prof && n.indexOf('PERSO-') !== 0 && n.indexOf('GRATUIT') < 0 && n.indexOf('RETOUR') < 0; }).sort(function (x, y) { return (vms(x.validity) - vms(y.validity)) || x.price - y.price; }); };
    var fxOf = function (v) { return v && I.fx.filter(function (x) { return x.rid === v.id && x.st === 'attente'; })[0]; };
    var canF = function (v) { return !!(v && I.rv >= 2 && !darou(v.prof) && !fxOf(v) && libre(v) && plansF(v).length); };
    var fchTxt = function (v) { var L = (v && v.fch) || [], g = L[L.length - 1]; return g ? 'Forfait changé : ' + planLabel(g.prof) + (g.price ? ' ' + F0(g.price) : '') + ' → ' + planLabel(g.to) + (g.toPrice ? ' ' + F0(g.toPrice) : '') + ', le ' + when(g.at) + (g.byName ? ' par ' + g.byName : '') : ''; };
    /* Le prix dans le commentaire du ticket (wfPx du relais). */
    var prixIn = function (c, n) { var k = 0; return String(c || '').split('|').map(function (x) { return !k && /FCFA/i.test(x) ? (k = 1, ' ' + n + ' FCFA ') : x; }).join('|').trim(); };
    /* Les moyens possibles pour la différence : on ne rend pas par Wave plus que ce qui a été payé par Wave (wfDiff du relais). */
    var difM = function (v, df) { return MOY.filter(function (m) { return df > 0 || m === 'Espèces' || partA(v, m) >= -df; }); };
    var chPlan = function (v, done) {
      if (!v) return; var P = plansF(v), cr = v.mode === 'Crédit' && !v.paidAt, gr = v.mode === 'Gratuit', S = a.S || {};
      dlg('Changer le forfait', 'Ticket ' + esc(v.u) + ' · ' + esc(planLabel(v.prof)) + ' · ' + (v.price ? fcfa(v.price) : 'gratuit') + '<br>Au nom de <b>' + esc(v.client || 'Sans nom client') + '</b>, jamais connecté' +
        '<div class="wfn-gv"><label>Nouveau forfait</label><select class="input" id="cpP" data-nogarde><option value="">À choisir</option>' + P.map(function (p, i) { return '<option value="' + i + '">' + esc(planLabel(p.name)) + (gr ? '' : ' · ' + F0(p.price)) + '</option>'; }).join('') + '</select>' +
        '<div id="cpD" hidden><label id="cpL"></label><span class="u-in"><input class="input" id="cpA" readonly tabindex="-1" aria-label="La différence"><select id="cpM" data-nogarde aria-label="Comment"></select></span></div></div>' +
        '<div class="wfv-chk" id="cpI" aria-live="polite"></div>', '<button type="button" class="wfn-db1" id="cpOk">Changer le forfait</button>', function (sh, close) {
          var g = function (i) { return sh.querySelector('#' + i); }, ok = g('cpOk'), pf = function () { return P[+g('cpP').value]; }, df = function () { var p = g('cpP').value === '' ? null : pf(); return !p || gr || cr ? 0 : p.price - (+v.price || 0); };
          var up = function () { var p = g('cpP').value === '' ? null : pf(), n = df(), rt = Math.round((p && !gr ? p.price : 0) * rate(v.by) / 100);
            g('cpD').hidden = !n; if (n) { g('cpL').textContent = n > 0 ? 'Le client ajoute' : (I.boss ? 'On lui rend' : 'Vous lui rendez'); g('cpA').value = F0(n); var m0 = g('cpM').value; g('cpM').innerHTML = '<option value="">À choisir</option>' + difM(v, n).map(function (m) { return '<option' + (m === m0 ? ' selected' : '') + '>' + m + '</option>'; }).join(''); }
            g('cpI').innerHTML = '<b>C\'est la même vente : aucun ticket de plus.</b><div>Même numéro, même mot de passe.' + (p && cr ? ' Le client doit maintenant ' + F0(p.price) + '.' : '') + (p && rt ? ' Commission sur cette vente : ' + F0(rt) + '.' : '') + '</div>'; };
          g('cpP').onchange = up; up();
          var fin = function (r) { /* le nouveau forfait partout, tout de suite (le relais le rend ensuite avec les données du routeur) */
            putV(r); var q1 = I.q.filter(function (t) { return t.id === r.id; })[0], p = ((I.st && I.st.profiles) || []).filter(function (x) { return x.name === r.prof; })[0];
            if (q1) { q1.prof = r.prof; q1.price = r.price; if (p) q1.validity = p.validity; if (r.mode !== 'Crédit') q1.mode = r.mode; if (r.split) q1.split = r.split; else delete q1.split; }
            if (d.up[r.u]) { d.up[r.u] = { p: r.prof, s: 'waiting', e: 'not-yet-running' }; d.prof[r.u] = r.prof; } d.users.forEach(function (u) { if (u.n === r.u) { u.c = prixIn(u.c, r.price); d.com[u.n] = u.c; } });
            lastSig = ''; a.toast('Ticket ' + r.u + ' : ' + planLabel(r.prof) + (r.price ? ', ' + F0(r.price) : '')); if (document.body.contains(sh)) close(); if (done) done(r); render(); if (me === LIVE && $('wnQ')) (scr === 'tickets' ? tickets : clients)(); };
          var non = function (t) { ok.disabled = false; ok.textContent = 'Changer le forfait'; up(); g('cpI').innerHTML = '<div class="wfv-w">' + esc(t) + '</div>'; };
          /* Le routeur vient chercher la demande toutes les 30 secondes. La fenêtre peut être fermée : le changement continue. */
          var wait = function (id) { var t0 = Date.now(); I.fx.push({ id: id, rid: v.id, st: 'attente' }); ok.disabled = true; ok.textContent = 'Le routeur change le forfait…'; g('cpI').innerHTML = '<b>Environ 30 secondes.</b><div>Ne donnez pas encore le ticket. Vous pouvez fermer : le changement continue.</div>';
            var tk = setInterval(function () { if (Date.now() - t0 > 6e5) { clearInterval(tk); tk = 0; return; } /* la page derrière peut se redessiner pendant l'attente : la fenêtre continue (v1071, vrai essai du 01/01/2027) */
              call('/wf/info').then(function (j) { var f = (j && j.fx || []).filter(function (x) { return x.id === id; })[0]; if (!f || tk === 0) return;
                if (f.st === 'attente') { if (Date.now() - t0 > 18e4) { clearInterval(tk); tk = 0; if (document.body.contains(sh)) { ok.textContent = 'En attente du routeur'; g('cpI').innerHTML = '<b>Le routeur n\'a pas encore répondu.</b><div>Le forfait changera dès qu\'il reviendra. Ne donnez pas encore le ticket.</div>'; } } return; }
                clearInterval(tk); tk = 0; I.fx = I.fx.filter(function (x) { return x.id !== id; });
                if (f.st === 'fait') { var r = (j.ventes || []).filter(function (x) { return x.id === v.id; })[0]; if (r) fin(r); } else if (document.body.contains(sh)) non(f.why || 'Le routeur n\'a pas pu changer ce forfait.'); else a.toast('Ticket ' + v.u + ' : ' + (f.why || 'le forfait n\'a pas changé')); }).catch(function () {}); }, 4000); };
          ok.onclick = function () {
            if (g('cpP').value === '') { a.toast('Choisissez le nouveau forfait'); g('cpP').focus(); return; } var n = df(), m = g('cpM').value;
            if (n && !m) { a.toast(n > 0 ? 'Choisissez comment le client paie les ' + F0(n) : 'Choisissez comment vous rendez les ' + F0(n)); g('cpM').focus(); return; }
            ok.disabled = true; call('/wf/edit', { id: v.id, plan: pf().name, diff: n ? m : '', byName: S.name || S.displayName || '' }).then(function (j) { if (!j || !j.ok) throw j; if (j.fx) wait(j.fx); else fin(j.v); }).catch(function (e) { non((e && e.error) || 'Impossible, réessayez'); });
          };
        });
    };

    /* ---------- Détail d'un ticket (showTicketDetail) ---------- */
    var ticket = function (n) {
      var c = d.com[n], pend = I.q.filter(function (x) { return x.u === n; })[0];
      if (c == null && pend) return open(pend);
      if (c == null) { var s0 = d.sales.filter(function (s) { return s.ticket === n; })[0]; if (s0) dlg(s0.client || 'Sans nom client', 'ID ' + esc(n) + ' · Forfait ' + esc(s0.profile) + ' · ' + fcfa(s0.price) + '<br>Vendu le ' + esc(dateAt(s0.started)) + '<br><small>Ticket archivé (retour ou revendu).</small>'); else { var v0 = (I.ventes || []).filter(function (x) { return x.u === n; })[0]; /* plus sur le routeur : ce que le logiciel en a gardé (v1032) */ if (v0) dlg(v0.client || 'Sans nom client', 'ID ' + esc(n) + ' · Forfait ' + esc(planLabel(v0.prof)) + ' · ' + (v0.price ? fcfa(v0.price) : 'gratuit') + '<br>Vendu le ' + esc(when(v0.at)) + ' par ' + esc(nameOf(v0.by)) + ' · ' + esc(modTxt(v0)) + (v0.mode === 'Crédit' ? (v0.paidAt ? ' (payé)' : ' (pas encore payé)') : '') + '<br><small>Ce ticket est terminé, il n\'est plus sur le routeur.</small>'); } return; }
      var w = rowOf(n), can1 = libre(w);
      var lines = function () { c = d.com[n]; w = rowOf(n);
      var p = d.prof[n] || '', up = d.up[n] || {}, e = up.e || '', act = d.act[n], pr = price(c), ses = d.ses[n] || [], L = [];
      L.push('ID ' + esc(n) + ' · Forfait ' + esc(p || '-') + (pr ? ' · ' + fcfa(pr) : ''));
      L.push(act ? '<b style="color:#047857">🟢 En ligne depuis ' + esc(upFr(act.up)) + '</b>' : '<b style="color:#6B7280">⚪ Hors ligne</b>');
      var et = etatFr(d, n); if (et) L.push('État : ' + esc(et)); L.push('');
      if (ses[0]) { L.push('<b>Première connexion : ' + esc(dateAt(ses[0])) + '</b>'); L.push('(' + ago(ses[0]) + ')'); } else L.push('<b>Première connexion : jamais connecté</b>');
      if (act) L.push('Dernière connexion : maintenant'); else if (ses[1]) L.push('Dernière connexion : ' + esc(dateAt(ses[1])));
      if (ses[2]) L.push('Nombre de connexions : ' + ses[2]);
      if (!e || /unlimited/i.test(e) || darou(p)) { if (e || darou(p)) L.push('Expiration : Illimité'); } else if (e !== 'not-yet-running') { L.push('Expiration : ' + esc(dateAt(e))); L.push('Reste : ' + esc(reste(e))); } else L.push('Expiration : démarre à la première connexion');
      L.push(''); var mac = act ? act.mac : ((String(c).match(/MAC:\s*([0-9A-F]{2}(?::[0-9A-F]{2}){5})/i) || [])[1] || '');
      if (mac) L.push('Appareil : ' + esc(mac.toUpperCase())); var cr = (String(c).match(/(\d{4})-(\d{2})-(\d{2})/) || []); if (cr[0]) L.push('Créé le : ' + cr[3] + '/' + cr[2] + '/' + cr[1]);
      if (w) L.push('Vendu dans le logiciel par ' + esc(nameOf(w.by)) + ' · ' + esc(modTxt(w))); if (wasTxt(w)) L.push('<b>' + esc(wasTxt(w)) + '</b>'); if (fchTxt(w)) L.push('<b>' + esc(fchTxt(w)) + '</b>'); if (fxOf(w)) L.push('<b>Le routeur change son forfait en ce moment…</b>');
      if (ses[0]) L.push('<small style="color:#9CA3AF">Dates selon l\'historique du routeur.</small>');
      return L.join('<br>'); }, h0 = lines();
      dlg(client(c) || 'Sans nom client', h0, '<button type="button" class="wfn-db1" id="wnCp">Copier l\'ID</button>' + (pend ? '<button type="button" class="wfn-db2" id="wnSee">Voir le ticket</button>' : '') + (can1 ? '<button type="button" class="wfn-db1 wfn-dbg" id="wnGv">Donner à un autre client</button>' : '') + (canF(w) ? '<button type="button" class="wfn-db1 wfn-dbg" id="wnFo">Changer le forfait</button>' : ''), function (sh) {
        /* Donné : cette fenêtre se refait avec le nouveau nom, et le ticket s'ouvre par-dessus, prêt à imprimer ou à envoyer ; le Retour y ramène. */
        var redo = function () { sh.querySelector('.wfn-dl').innerHTML = lines(); sh.querySelector('.wfn-dlg h2').textContent = client(c) || 'Sans nom client'; pend = I.q.filter(function (x) { return x.u === n; })[0]; if (pend) open(pend); };
        var gb = sh.querySelector('#wnGv'); if (gb) gb.onclick = function () { give(rowOf(n), redo); }; var fb = sh.querySelector('#wnFo'); if (fb) fb.onclick = function () { chPlan(rowOf(n), redo); };
        sh.querySelector('#wnCp').onclick = function () { copy(n, n + ' copié'); };
        var sv = sh.querySelector('#wnSee'); if (sv) sv.onclick = function () { open(pend); };
      });
    };
    /* ---------- Détail d'un client connecté (showClientDetail) ---------- */
    var cli = function (u) {
      var x = d.act[u] || {}, pn = d.prof[u] || '', e = (d.up[u] || {}).e || '', v = d.val[pn] || '', ed = pdate(e), vm = vms(v), deb = ed && vm ? sdate(dk(ed - vm) + ' ' + new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ed - vm))) : '-';
      dlg(client(d.com[u]) || u, 'ID : ' + esc(u) + '<br>Forfait : ' + esc(pn || '-') + '<br>Durée : ' + esc(duree(v)) + '<br>Début : ' + esc(deb) + '<br>Expiration : ' + esc(e ? dateAt(e) : 'Illimité') + '<br>Reste : ' + esc(reste(e)) +
        '<br><br>Durée de connexion : ' + esc(upFr(x.up)) + '<br>MAC : ' + esc(x.mac || '-'), '<button type="button" class="wfn-db1" id="wnTk">Voir le ticket</button>', function (sh) { sh.querySelector('#wnTk').onclick = function () { ticket(u); }; });
    };

    /* ---------- Listes : Tickets et Clients ---------- */
    var listScreen = function (title, count, rows) {
      $('wnB').innerHTML = '<div class="wfn-lh"><div><h2>' + title + '</h2><div class="wfn-sub" id="wnCnt">' + count + '</div></div></div><input class="wfn-inp" id="wnQ" placeholder="Rechercher…" autocomplete="off" value="' + esc(q) + '">' + noData() + '<div class="wfn-list" id="wnL"></div><button type="button" class="wfn-btn" id="wnMore" style="display:none;width:100%;margin-top:10px">Afficher plus</button>';
      var lim = 60, draw = function () { var L = rows.filter(function (r) { return !q || r.k.toLowerCase().indexOf(q) >= 0; }); $('wnL').innerHTML = L.slice(0, lim).map(function (r) { return r.h; }).join('') || '<div class="wfn-sub">Rien à afficher.</div>'; $('wnMore').style.display = L.length > lim ? '' : 'none'; wire(); };
      $('wnQ').oninput = function () { q = this.value.toLowerCase(); lim = 60; draw(); }; $('wnMore').onclick = function () { lim += 60; draw(); }; draw();
    };
    var tickets = function () {
      var rows = [], seen = {};
      I.q.forEach(function (x) { if (d.com[x.u] != null || x.st === 'cree' && d.D.at && x.done < d.D.at) return; seen[x.u] = 1; rows.push({ k: x.u + ' ' + x.client + ' ' + x.prof, h: card(x.client || 'Sans nom client', x.st === 'refuse' ? 'REFUSÉ' : 'EN ATTENTE', x.st === 'refuse' ? 'var(--wr)' : 'var(--wo)', planLabel(x.prof) + ' · ID ' + x.u, stTxt(x), ' data-t="' + esc(x.u) + '"') }); });
      d.users.slice().reverse().forEach(function (u) { var n = u.n, p = d.prof[n] || '', on = d.online[n], e = (d.up[n] || {}).e || '', c = client(u.c);
        rows.push({ k: n + ' ' + u.c + ' ' + p, h: card(c || 'Sans nom client', on ? 'EN LIGNE' : 'hors ligne', on ? 'var(--wg)' : '#9aa5a0', (p || 'Sans profil') + ' · ID ' + n, etat(d, n) + (!e || e === 'not-yet-running' ? '' : ' · Reste ' + reste(e)), ' data-t="' + esc(n) + '"') }); });
      listScreen('Tickets', d.users.length + ' tickets · ' + Object.keys(d.online).length + ' en ligne', rows);
    };
    var clients = function () {
      var A2 = (I.st && I.st.active) || [], rows = A2.map(function (x) { var c = client(d.com[x.u]), p = d.prof[x.u] || '', e = (d.up[x.u] || {}).e || '';
        return { k: x.u + ' ' + c + ' ' + p + ' ' + x.mac, h: card(c || x.u, 'CONNECTÉ', 'var(--wg)', (p || '-') + ' · ID ' + x.u, 'Reste ' + reste(e) + ' · ' + upFr(x.up), ' data-c="' + esc(x.u) + '"') }; });
      listScreen('Clients', rows.length + ' clients connectés', rows);
    };

    /* ---------- Vente (showSale) : nom du client, forfaits en tuiles, prix en orange ---------- */
    var sale = function () {
      var P = ((I.st && I.st.profiles) || []).filter(function (p) { var n = String(p.name || '').toUpperCase(); return n && n.indexOf('PERSO-') !== 0 && n.indexOf('GRATUIT') < 0 && n.indexOf('RETOUR') < 0; });
      P.sort(function (x, y) { var dx = darou(x.name), dy = darou(y.name); if (dx !== dy) return dx ? 1 : -1; return (vms(x.validity) - vms(y.validity)) || (x.name < y.name ? -1 : 1); });
      var nd = P.filter(function (p) { return !darou(p.name); }).length;
      $('wnB').innerHTML = '<h2 class="wfn-h">Nouvelle vente</h2><input class="wfn-inp wfn-tree" style="width:55%" id="wnC" placeholder="Nom du client" autocomplete="off" maxlength="60">' +
        '<div class="wfn-tree" style="width:70%"><select class="wfn-inp" id="wnM" aria-label="Comment il paie"><option value="">Comment il paie ?</option><option>Espèces</option><option>Wave</option><option>Orange Money</option><option value="Gratuit">Gratuit (offert)</option><option value="Crédit">À crédit (il paiera plus tard)</option>' + MXO + '</select></div>' +
        '<div class="wfn-tree" style="width:70%;display:none" id="wnMx">' + mixHTML() + '</div>' +
        '<div class="wfn-tree" style="width:70%;display:none" id="wnDw"><label class="wfn-sub">Il paiera le</label><input class="wfn-inp" id="wnD" type="date" value="' + dk(Date.now() + 3 * 864e5) + '"></div>' +
        '<div class="wfn-tree" style="width:85%"><input class="wfn-inp" id="wnT" type="tel" data-ctcname="wnC" placeholder="WhatsApp du client (facultatif)"></div>' +
        '<div class="wfn-plans">' + (P.length ? P.map(function (p, i) { var wide = darou(p.name) || (i === nd - 1 && nd % 2 === 1); return '<button type="button" class="wfn-plan' + (wide ? ' wide' : '') + '" data-i="' + i + '"><b>' + esc(planLabel(p.name)) + '</b>' + (p.price ? '<span>' + fcfa(p.price) + '</span>' : '') + '</button>'; }).join('') : '<div class="wfn-sub">Les forfaits arrivent dès que le routeur est relié.</div>') + '</div>' +
        '<div class="wfn-status" id="wnSt">Choisis un forfait pour créer le ticket.</div><div class="wfn-bar"><i id="wnBar"></i></div>' +
        '<button type="button" class="wfn-btn" id="wnLast" style="width:100%;margin-top:12px">Voir les derniers tickets créés</button>' +
        '<button type="button" class="wfn-btn" id="wnFree" style="width:100%;margin-top:10px">Un client a changé d\'avis ? Changer son ticket</button>';
      $('wnFree').onclick = function () { if (!frees().length) { a.toast('Aucun ticket vendu et jamais connecté'); return; } tkList('Tickets jamais connectés', frees, 'Touchez le ticket du client qui a changé d\'avis, puis « Donner à un autre client »' + (I.rv >= 2 ? ' ou « Changer le forfait »' : '') + '.'); };
      var mdUp = function () { $('wnDw').style.display = $('wnM').value === 'Crédit' ? '' : 'none'; }; $('wnM').addEventListener('change', mdUp); mxOn($('wnM'), $('wnMx'), 0);
      $('wnLast').onclick = function () { var L = I.q.slice(0, 10); if (!L.length) a.toast('Aucun ticket récent'); else open(L[0], L); };
      [].forEach.call($('wnB').querySelectorAll('[data-i]'), function (b) { b.onclick = function () {
        var p = P[+b.dataset.i], cn = $('wnC').value.trim(); if (!cn) { a.toast('Indiquez le nom du client'); $('wnC').focus(); return; }
        if (!$('wnM').value) { a.toast('Choisissez comment le client a payé'); $('wnM').focus(); return; } /* jamais « Espèces » d'avance : une vente Wave oubliée serait demandée au vendeur (v1045) */
        var mv = mxGet($('wnM'), $('wnMx'), p.price); if (!mv) return; /* « 400 F Wave, le reste en espèces » : le reste se compte avec le prix du forfait touché */
        if (b.disabled) return; [].forEach.call($('wnB').querySelectorAll('[data-i]'), function (x) { x.disabled = true; });
        $('wnSt').textContent = 'Création du ticket ' + planLabel(p.name) + '…'; $('wnBar').style.width = '40%';
        var mode = mv.mode, tel = ($('wnT').value || '').replace(/\D/g, ''), S = a.S || {};
        call('/wf/sell', { profil: p.name, prix: mode === 'Gratuit' ? 0 : p.price, nombre: 1, client: cn, mode: mode, split: mv.split, tel: tel, due: mode === 'Crédit' ? $('wnD').value : '', byName: S.name || S.displayName || '' }).then(function (j) {
          [].forEach.call($('wnB').querySelectorAll('[data-i]'), function (x) { x.disabled = false; });
          if (!j || !j.ok) { $('wnSt').textContent = (j && j.error) || 'Vente refusée'; $('wnBar').style.width = '0'; return; }
          $('wnBar').style.width = '100%'; $('wnSt').textContent = 'Ticket créé : le routeur l\'active en moins d\'une minute.'; $('wnC').value = ''; $('wnT').value = ''; $('wnM').value = ''; $('wnMx').innerHTML = mixHTML(); mdUp(); $('wnMx').style.display = 'none'; mixWire($('wnMx'), 0);
          (j.t || []).forEach(function (x) { x.tel = tel; I.q.unshift(x); I.ventes.push({ id: x.id, u: x.u, prof: x.prof, price: +x.price || 0, mode: x.mode, split: x.split, client: x.client, tel: tel, due: x.due || '', by: x.by, byName: x.byName, at: x.at, d: dk(x.at) }); }); lastSig = '';
          open(j.t[0], j.t);
        }).catch(function (e) { [].forEach.call($('wnB').querySelectorAll('[data-i]'), function (x) { x.disabled = false; }); $('wnSt').textContent = (e && e.error) || 'Connexion impossible, réessayez'; $('wnBar').style.width = '0'; });
      }; });
    };
    /* Le ticket créé : son image (comme l'application), Imprimer, WhatsApp, Copier ; l'état se met à jour tout seul. */
    var open = function (x, all) {
      if (!x) return; all = all || [x];
      a.sheet('<div class="wfn wfn-sh"><h2>' + (all.length > 1 ? 'Derniers tickets' : 'Ticket Wi-Fi') + '</h2>' + all.map(function (t) { return '<div class="wfn-res"><div class="wfn-img" data-img="' + esc(t.id) + '"></div><div class="wfn-cl" data-st="' + esc(t.id) + '">' + stTxt(t) + '</div>' +
        '<div class="wfn-btns"><button type="button" class="wfn-btn or" data-pr="' + esc(t.id) + '">Imprimer</button><button type="button" class="wfn-btn" data-wa="' + esc(t.id) + '">WhatsApp</button><button type="button" class="wfn-btn" data-cp="' + esc(t.id) + '">Copier</button></div><div class="wfn-say" data-say="' + esc(t.id) + '" hidden></div>' + (libre(rowOf(t.u)) ? '<button type="button" class="wfn-btn" data-gv="' + esc(t.id) + '" style="display:block;width:100%;margin-top:8px">Donner à un autre client</button>' : '') + (canF(rowOf(t.u)) ? '<button type="button" class="wfn-btn" data-fo="' + esc(t.id) + '" style="display:block;width:100%;margin-top:8px">Changer le forfait</button>' : '') + '</div>'; }).join('') + '</div>', function (sh) {
        var get = function (id) { return all.filter(function (t) { return t.id === id; })[0]; };
        var img = function (t) { ticketImg(t).then(function (c) { var b = sh.querySelector('[data-img="' + t.id + '"]'); if (b) { c.style.width = '100%'; c.style.height = 'auto'; b.innerHTML = ''; b.appendChild(c); t.cv = c; } }); };
        all.forEach(img);
        [].forEach.call(sh.querySelectorAll('[data-gv]'), function (b) { b.onclick = function () { var t = get(b.dataset.gv); give(rowOf(t.u), function (r) { t.client = r.client; t.tel = r.tel; t.mode = r.mode; img(t); }); }; });
        [].forEach.call(sh.querySelectorAll('[data-fo]'), function (b) { b.onclick = function () { var t = get(b.dataset.fo); chPlan(rowOf(t.u), function (r) { var q1 = I.q.filter(function (x) { return x.id === t.id; })[0]; if (q1 && q1 !== t) { t.prof = q1.prof; t.price = q1.price; t.validity = q1.validity; t.mode = q1.mode; } else { t.prof = r.prof; t.price = r.price; } img(t); }); }; });
        [].forEach.call(sh.querySelectorAll('[data-pr]'), function (b) { b.onclick = function () {
          if (b.disabled) return; var t = get(b.dataset.pr), fin = function () { b.disabled = false; b.textContent = 'Imprimer'; }; b.disabled = true; b.textContent = 'Ouverture…';
          ticketPdf(t).then(function (p) { return window.SU_FIND.printPdf(p, 'ticket-wifi-' + t.u + '.pdf'); }).then(fin, function () { fin(); a.toast('L\'impression n\'a pas pu s\'ouvrir : réessayez'); }); }; });
        [].forEach.call(sh.querySelectorAll('[data-wa]'), function (b) { b.onclick = function () { var t = get(b.dataset.wa); t.tel = t.tel || (rowOf(t.u) || {}).tel || ''; toWa(t, function (m) { var e = sh.querySelector('[data-say="' + t.id + '"]'); if (e) { e.textContent = m; e.hidden = false; e.scrollIntoView({ block: 'nearest' }); } }); }; });
        [].forEach.call(sh.querySelectorAll('[data-cp]'), function (b) { b.onclick = function () { copy(waText(get(b.dataset.cp)), 'Ticket copié : identifiant et mot de passe'); }; });
        var tk = setInterval(function () { if (!document.body.contains(sh)) { clearInterval(tk); return; } if (all.every(function (t) { return t.st !== 'attente'; })) { clearInterval(tk); return; }
          call('/wf/info').then(function (j) { (j.q || []).forEach(function (n) { all.forEach(function (t) { if (t.id === n.id) { t.st = n.st; var e = sh.querySelector('[data-st="' + t.id + '"]'); if (e) e.textContent = stTxt(t); } }); }); }).catch(function () {}); }, 8000);
      });
    };

    /* ---------- Comptabilité (écran) : les cartes de l'application + ventes du logiciel et commissions ---------- */
    /* Le compte connecté s'affiche par son prénom, jamais par son adresse (demande du propriétaire, 16/12/2026). */
    var meName = function () { var n = String(a.myName ? a.myName() || '' : '').trim().split(/\s+/)[0] || ''; return !/[A-Za-zÀ-ÿ]/.test(n) || /@/.test(n) ? 'Moi' : n.charAt(0).toUpperCase() + n.slice(1).toLowerCase(); };
    /* « Mon nom doit s'afficher » (le propriétaire, 16/12/2026, v822 : son adresse restait écrite, car la vente gardait l'adresse comme nom) : un nom gardé qui est une adresse
       ou le compte lui-même ne compte pas ; le compte connecté se reconnaît par ce que rend le relais ou par l'adresse de la connexion, sans regarder majuscules et minuscules. */
    var isMe = function (e) { var k = String(e || '').toLowerCase(); return !!k && (k === String(I.me || '').toLowerCase() || k === String((a.S || {}).email || '').toLowerCase()); };
    var nameOf = function (e) {
      if ((I.names || {})[e]) return I.names[e];
      var x = (I.ventes || []).filter(function (v) { return v.by === e && v.byName && v.byName !== e && !/@/.test(v.byName); })[0];
      return x ? x.byName : isMe(e) ? meName() : e;
    };
    var rate = function (e) { return +((I.rates || {})[e]) || 0; };
    var sumV = function (L) { return L.reduce(function (t, x) { return t + (+x.price || 0); }, 0); };
    /* Espèces, Wave… à part (Cheikh, 31/12/2026 : « pour les vendeurs, on peut séparer ce qu'ils ont vendu en espèces et Wave », v1045).
       payOf : comment la vente a été payée ('' = pas encore, ou gratuit) ; parts : une liste de ventes rangée par moyen. */
    var payOf = function (v) { return v.mode === 'Crédit' ? (v.paidAt ? v.paidMode || 'Espèces' : '') : v.mode === 'Gratuit' ? '' : v.mode || 'Espèces'; };
    var payAt = function (v) { return v.mode === 'Crédit' ? (+v.paidAt || Date.parse(v.paidAt) || v.at) : v.at; };
    var MODC = { 'Espèces': 'm-green', Wave: 'm-blue', 'Orange Money': 'm-orange', 'À crédit': 'm-red', Gratuit: 'm-purple' };
    /* Deux moyens sur la même vente (Cheikh, 31/12/2026 : « sur la même vente on peut par exemple dire 400 F Wave, 100 F espèces », v1046) : mode (ou paidMode d'un crédit) = MX,
       split = [{ m, a }]. Chaque part compte avec son moyen : la part Wave est déjà chez le responsable, le reste est chez le vendeur. pays : ce qui a été payé, moyen par moyen ;
       partA : la part d'un moyen ; moyTxt : en mots. Même calcul que wfPays(), wfPart() et wfMoy() du relais : ils changent ensemble. */
    var MX = 'Plusieurs moyens', MOY = ['Espèces', 'Wave', 'Orange Money'];
    var pays = function (v) { var p = payOf(v); return !p ? [] : p === MX && (v.split || []).length ? v.split : [{ m: p, a: +v.price || 0 }]; };
    var partA = function (v, m) { return pays(v).reduce(function (t, x) { return t + (x.m === m ? +x.a || 0 : 0); }, 0); };
    var moyTxt = function (v) { var S = pays(v); return S.length > 1 ? S.map(function (x) { return x.a < 0 ? 'rendu ' + F0(x.a) + ' en ' + x.m.toLowerCase() : x.m + ' ' + F0(x.a); }).join(S.some(function (x) { return x.a < 0; }) ? ', ' : ' + ') : S.length ? S[0].m : v.mode || ''; };
    var modTxt = function (v) { return v.mode === 'Crédit' ? 'Crédit' : moyTxt(v); };
    /* Les parts d'une vente ; pas encore payée ou gratuite : une seule, pour tout le prix. */
    var partsOf = function (v) { var S = pays(v); return S.length ? S : [{ m: v.mode === 'Crédit' ? 'À crédit' : 'Gratuit', a: +v.price || 0 }]; };
    var amtOf = function (v, m) { return partsOf(v).reduce(function (t, x) { return t + (!m || x.m === m ? +x.a || 0 : 0); }, 0); };
    var parts = function (L) { var o = {}; L.forEach(function (v) { partsOf(v).forEach(function (x) { var g = o[x.m] = o[x.m] || { m: x.m, L: [], t: 0 }; g.L.push(v); g.t += +x.a || 0; }); }); return Object.keys(MODC).concat(Object.keys(o).filter(function (m) { return !MODC[m]; })).filter(function (m) { return o[m]; }).map(function (m) { return o[m]; }); };
    /* Le montant et son moyen dans la même case (« ça doit toujours être à l'intérieur de la case ») : deux cases, la 2e laissée vide = le reste.
       total : le prix du ticket, 0 quand le forfait n'est pas encore touché. */
    var mixHTML = function (S, total) { return '<div class="wfn-mx">' + [0, 1].map(function (i) { var x = (S || [])[i] || {}, m0 = x.m || (i ? 'Espèces' : 'Wave'); return '<span class="u-in"><input class="input" type="number" inputmode="numeric" data-nogarde data-mxa="' + i + '" aria-label="' + (i ? 'Deuxième' : 'Premier') + ' montant" placeholder="' + (i ? 'Le reste' : 'Montant') + '" value="' + (x.a || '') + '"><select data-nogarde data-mxm="' + i + '" aria-label="' + (i ? 'Deuxième' : 'Premier') + ' moyen">' + MOY.map(function (m) { return '<option' + (m === m0 ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></span>'; }).join('') + '</div>'; };
    var mixWire = function (box, total) { var A1 = box.querySelector('[data-mxa="0"]'), A2 = box.querySelector('[data-mxa="1"]'), up = function () { var n = +String(A1.value).replace(/\D/g, '') || 0; A2.placeholder = total && n && n < total ? 'Le reste : ' + F0(total - n) : 'Le reste'; }; A1.addEventListener('input', up); up(); };
    var mixRead = function (box, total) {
      var A3 = [0, 1].map(function (i) { return +String(box.querySelector('[data-mxa="' + i + '"]').value).replace(/\D/g, '') || 0; }), M = [0, 1].map(function (i) { return box.querySelector('[data-mxm="' + i + '"]').value; }), n = A3[0] || A3[1];
      if (!(total > 0)) return { error: 'Ce ticket n\'a pas de prix : choisissez un seul moyen' }; if (!n) return { error: 'Écrivez le premier montant' }; if (M[0] === M[1]) return { error: 'Choisissez deux moyens différents' };
      if (!(A3[0] && A3[1])) { if (n >= total) return { error: 'Le ticket coûte ' + F0(total) + ' : écrivez moins, ou choisissez un seul moyen' }; A3 = A3[0] ? [n, total - n] : [total - n, n]; }
      if (A3[0] + A3[1] !== total) return { error: F0(A3[0]) + ' + ' + F0(A3[1]) + ' = ' + F0(A3[0] + A3[1]) + ', mais le ticket coûte ' + F0(total) };
      return { split: [{ m: M[0], a: A3[0] }, { m: M[1], a: A3[1] }] };
    };
    /* Un choix de moyen (select) et ses deux cases (box), montrées seulement avec « Plusieurs moyens ». mxGet rend { mode, split } ou null (la page dit pourquoi). */
    var MXO = '<option>' + MX + '</option>';
    var mxOn = function (sel, box, total) { var f = function () { box.style.display = sel.value === MX ? '' : 'none'; }; sel.addEventListener('change', f); f(); mixWire(box, total); };
    var mxGet = function (sel, box, total) { if (sel.value !== MX) return { mode: sel.value }; var r = mixRead(box, total); if (r.error) { a.toast(r.error); box.querySelector('[data-mxa="0"]').focus(); return null; } return { mode: MX, split: r.split }; };
    var ptS = function (L) { var t = partTxt(L); return t ? '<small class="wfn-pt">' + esc(t) + '</small>' : ''; };
    var partTxt = function (L) { return parts(L).filter(function (x) { return x.t; }).map(function (x) { return (x.m + ' ' + num(x.t)).replace(/ /g, '\u00a0'); }).join(' · '); }; /* « À crédit 500 » n'est jamais coupé en deux */
    var byWho = function (L) { var o = {}; L.forEach(function (x) { (o[x.by] = o[x.by] || []).push(x); }); return o; };
    var mName = function (m) { return MOIS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); };
    var dName = function (x) { return x.slice(8, 10) + '/' + x.slice(5, 7) + '/' + x.slice(2, 4); };
    var com = function (L) { var o = byWho(L), t = 0; Object.keys(o).forEach(function (e) { t += Math.round(sumV(o[e]) * rate(e) / 100); }); return t; };
    /* Ventes à crédit du logiciel pas encore payées (la vendeuse : les siennes). */
    var owed = function () { return (I.ventes || []).filter(function (x) { return x.mode === 'Crédit' && !x.paidAt && (who === 'tous' || x.by === who); }).sort(function (p, r) { return String(p.due || '9') < String(r.due || '9') ? -1 : 1; }); };
    var dueTxt = function (x) { if (!x.due) return 'Pas de date'; var late = x.due < dk(); return (late ? '⚠ En retard · ' : 'À payer le ') + dName(x.due); };
    var putV = function (n) { (I.ventes || []).forEach(function (v) { if (v.id !== n.id) return; ['wok', 'wokBy', 'wno', 'wnoA', 'split'].forEach(function (k) { if (!(k in n)) delete v[k]; }); Object.assign(v, n); }); };
    var edit = function (id) { return function (fields) { return call('/wf/edit', Object.assign({ id: id }, fields)).then(function (j) { if (!j || !j.ok) throw j; putV(j.v); lastSig = ''; render(); return j.v; }); }; };
    /* « Le client a payé » : un geste, le moyen, et l'argent entre (Mon espace privé › Wi-Fi). */
    var paySheet = function (v, done) { /* done() : appelé quand le paiement est noté */
      dlg(v.client || 'Client', 'Ticket ' + esc(v.u) + ' · ' + esc(planLabel(v.prof)) + '<br>Montant : <b>' + fcfa(v.price) + '</b><br>' + esc(dueTxt(v)) + '<br><br><label>Comment a-t-il payé ?</label><br><select class="input" id="wpM"><option value="">À choisir</option><option>Espèces</option><option>Wave</option><option>Orange Money</option>' + MXO + '</select><div id="wpX" style="display:none">' + mixHTML() + '</div>',
        '<button type="button" class="wfn-db1" id="wpOk">Le client a payé</button>', function (sh, close) {
          var pm = sh.querySelector('#wpM'), px = sh.querySelector('#wpX'); mxOn(pm, px, +v.price);
          sh.querySelector('#wpOk').onclick = function () { var b = this; if (!pm.value) { a.toast('Choisissez comment le client a payé'); return; } var mv = mxGet(pm, px, +v.price); if (!mv) return; b.disabled = true; edit(v.id)({ pay: mv.mode, split: mv.split }).then(function () { a.toast('Paiement noté : ' + fcfa(v.price)); if (close) close(); else { var bg = sh.closest('.sheet-bg'); if (bg) bg.remove(); } if (done) done(); }).catch(function (e) { b.disabled = false; a.toast((e && e.error) || 'Impossible, réessayez'); }); };
        });
    };
    /* Corriger une vente : nom du client, WhatsApp, moyen ; revoir ou réimprimer le ticket. */
    var saleSheet = function (v) {
      var cr = v.mode === 'Crédit', lock = !I.boss && !libre(v), /* déjà connecté : un vendeur ne change plus le nom (v1044) */
        rd = !cr && (v.split || []).some(function (x) { return x.a < 0; }), /* argent rendu au client (forfait changé, v1070) */
        wl = rd || !I.boss && !cr && v.wok, g = (v.chg || [])[(v.chg || []).length - 1]; /* Wave vérifié par le responsable : le vendeur ne change plus le moyen (v1045) */
      dlg('Vente du ' + dName(v.d), 'Ticket ' + esc(v.u) + ' · ' + esc(planLabel(v.prof)) + ' · ' + (v.price ? fcfa(v.price) : 'gratuit') + '<br>Vendu par ' + esc(nameOf(v.by)) + ' à ' + esc(when(v.at).slice(-5)) +
        (cr ? '<br>' + (v.paidAt ? '✅ Crédit payé (' + esc(moyTxt(v)) + ')' : esc(dueTxt(v))) : '') + (g ? '<br>' + esc(g.no ? 'Wave pas arrivé : compté en espèces' : 'Paiement changé : ' + g.from + ' → ' + g.to) + ', le ' + esc(when(g.at)) : '') + (fchTxt(v) ? '<br>' + esc(fchTxt(v)) : '') +
        '<br><br><label>Nom du client</label><input class="input" id="weC" value="' + esc(v.client || '') + '" maxlength="40"' + (lock ? ' readonly' : '') + '>' + (lock ? '<div class="small muted" style="margin:4px 0 8px">Ce ticket a déjà été connecté : son nom ne change plus.</div>' : '') + '<label>WhatsApp du client</label><input class="input" id="weT" type="tel" data-ctcname="weC" value="' + esc(v.tel || '') + '">' +
        (cr ? (v.paidAt ? '' : '<label>Il paiera le</label><input class="input" id="weD" type="date" value="' + esc(v.due || '') + '">') : wl ? '<div class="small muted" style="margin:4px 0 8px">Payé : ' + esc(moyTxt(v)) + '.' + (rd ? '' : ' Wave vérifié par le responsable.') + '</div>' : '<label>Moyen de paiement</label><select class="input" id="weM">' + ['Espèces', 'Wave', 'Orange Money', MX, 'Gratuit'].filter(function (m) { return I.boss || m === v.mode || m !== 'Gratuit' && !((m === 'Wave' || m === MX) && v.wno); }).map(function (m) { return '<option' + (m === v.mode ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select><div id="weX" style="display:none">' + mixHTML(v.split) + '</div>'),
        '<button type="button" class="wfn-db1" id="weOk">Enregistrer</button>' + (cr && !v.paidAt ? '<button type="button" class="wfn-db1" id="wePay" style="background:#0B9963">Le client a payé</button>' : '') + '<button type="button" class="wfn-db2" id="weTk">Voir le ticket</button>', function (sh, close) {
          /* La vraie fermeture de la fenêtre (v956) : avant, la fenêtre était seulement retirée de l'écran et le Retour du téléphone d'après ne faisait rien. */
          var closeIt = function () { if (close) return close(); var bg = sh.closest ? sh.closest('.sheet-bg') : null; if (bg) bg.remove(); };
          var wm = sh.querySelector('#weM'), wx = sh.querySelector('#weX'); if (wm) mxOn(wm, wx, +v.price);
          sh.querySelector('#weOk').onclick = function () { var mv = wm ? mxGet(wm, wx, +v.price) : {}; if (!mv) return; var f = { client: lock ? undefined : sh.querySelector('#weC').value.trim(), tel: sh.querySelector('#weT').value }; if (wm) { f.mode = mv.mode; f.split = mv.split; } if (sh.querySelector('#weD')) f.due = sh.querySelector('#weD').value;
            edit(v.id)(f).then(function () { a.toast('Vente corrigée'); closeIt(); }).catch(function (e) { a.toast((e && e.error) || 'Impossible, réessayez'); }); };
          var pb = sh.querySelector('#wePay'); if (pb) pb.onclick = function () { paySheet(v, closeIt); }; /* par-dessus (règle du Retour) : le Retour ramène à la vente ; payée, elle se ferme */
          sh.querySelector('#weTk').onclick = function () { var t = I.q.filter(function (x) { return x.id === v.id; })[0]; if (t) open(t); else ticket(v.u); };
        });
    };
    /* Versements et commissions de chaque vendeur (demande du propriétaire, 12/12/2026 : « confirmer les versements des commissions des vendeurs », choix « les deux ») :
       l'argent des tickets qu'il a encaissé, ce qu'il a déjà remis, sa commission gagnée et payée ; le vendeur signale « J'ai remis de l'argent », le responsable confirme. */
    var VM = ['Espèces', 'Wave', 'Orange Money'];
    /* L'argent Wave arrive directement sur le compte Wave du responsable (Cheikh, 31/12/2026 : « c'est Wave Business et mon propre lien », « mon propre compte ») : le vendeur ne l'a pas,
       il ne le remet donc pas ; sa commission compte quand même dessus (v1045). Avant, on le lui demandait. Les versements notés avant (sans « wv ») gardent leur calcul : ce qui a été réglé
       reste réglé ; seul un reste de ces versements qui vient de ventes Wave n'est plus demandé (old). Même calcul que wfAcct() du relais : les deux changent ensemble. */
    var encBy = function (v, e) { return v.by === e && +v.price > 0 && !!payOf(v) && (v.mode !== 'Crédit' || (v.paidBy || v.by) === e); };
    var vCut = function (x) { return Math.min(+x.at || 0, Date.parse(x.d + 'T23:59:59Z') || Infinity); }; /* un versement noté après coup compte à la fin de son jour, pas à l'heure où il est écrit */
    var vWav = function (e, W) {
      var A = W.filter(function (x) { return x.st === 'ok' && !x.wv; }), t0 = 0, b = 0, old = 0;
      A.forEach(function (x) { if (x.k === 'argent' && +x.amount > 0) { t0 = Math.max(t0, vCut(x)); b -= +x.amount; } });
      A.forEach(function (x) { if (x.k === 'commission' && x.keep && vCut(x) <= t0) b -= +x.amount || 0; });
      (I.ventes || []).forEach(function (v) { if (encBy(v, e) && payAt(v) <= t0) { b += +v.price; old += partA(v, 'Wave'); } });
      return { t0: t0, old: Math.min(old, Math.max(0, b)) };
    };
    /* enc = l'argent que le vendeur a dans la main (sans Wave) ; wave = ce qui est arrivé directement chez le responsable. */
    var vAcct = function (e) {
      var V = (I.ventes || []).filter(function (x) { return x.by === e && +x.price > 0; }), gain = 0, mo = {}, W = (I.vers || []).filter(function (x) { return x.e === e; }), w = vWav(e, W), enc = -w.old, wave = w.old;
      V.forEach(function (x) { if (encBy(x, e)) { var wp = payAt(x) > w.t0 ? partA(x, 'Wave') : 0; wave += wp; enc += +x.price - wp; } (mo[x.d.slice(0, 7)] = mo[x.d.slice(0, 7)] || []).push(x); });
      Object.keys(mo).forEach(function (m) { gain += Math.round(sumV(mo[m]) * rate(e) / 100); });
      var ok = function (k, f) { return W.filter(function (x) { return x.k === k && x.st === 'ok' && (!f || f(x)); }).reduce(function (t, x) { return t + (+x.amount || 0); }, 0); };
      var remis = ok('argent'), kept = ok('commission', function (x) { return x.keep; }), paid = ok('commission');
      return { enc: enc, wave: wave, remis: remis, kept: kept, reste: Math.max(0, enc - remis - kept), gain: gain, paid: paid, due: Math.max(0, gain - paid), wait: W.filter(function (x) { return x.st === 'attente'; }), W: W };
    };
    var vSend = function (body) { return call('/wf/vers', body).then(function (j) { if (!j || !j.ok) throw j; I.vers = j.vers || I.vers; lastSig = ''; render(); return j; }); };
    /* Le compte d'un revendeur (demandes du propriétaire, 29/12/2026, dessin montré, v1031 : « il ne doit pas y avoir d'annulation », « comme le dessin », « et pour tous les revendeurs ») :
       un seul chiffre, ce qu'il doit remettre, sa commission déjà retirée ; le calcul en lignes ; un historique court. Une ligne enregistrée ne s'annule plus : elle se vérifie avant. */
    var F0 = function (v) { return (num(Math.abs(v)) + ' F').replace(/ /g, '\u00a0'); };
    var Fs = function (v) { return (v < 0 ? '− ' : '') + F0(v); }; /* des espèces rendues au client (forfait changé) s'écrivent en moins */
    var vNet = function (c) { return c.enc - c.remis - c.kept - (c.gain - c.paid); };
    /* Tout repart de 0 à chaque versement confirmé (v1032), aussi quand il n'y a rien à remettre et que le vendeur garde ses espèces pour sa commission (v1045). */
    var vSplit = function (e) {
      var A1 = (I.vers || []).filter(function (x) { return x.e === e && x.st === 'ok' && +x.amount > 0 && (x.k === 'argent' || x.keep && x.wv && !I.vers.some(function (y) { return y.k === 'argent' && y.e === e && y.at === x.at; })); }).sort(function (p, r) { return vCut(p) - vCut(r) || p.at - r.at; }), t0 = 0, last = null, by = {};
      var V = (I.ventes || []).filter(function (v) { return v.by === e; }).sort(function (p, r) { return r.at - p.at; });
      A1.forEach(function (x) { var c = vCut(x); by[x.id] = V.filter(function (v) { return v.at > t0 && v.at <= c; }); t0 = Math.max(t0, c); last = x; });
      return { t0: t0, d0: last ? last.d : '', day: last ? dName(last.d).slice(0, 5) : '', now: V.filter(function (v) { return v.at > t0; }), old: V.filter(function (v) { return v.at <= t0; }), by: by };
    };
    /* Ce qui s'est passé depuis le dernier versement ; « before » = ce qui restait ce jour-là. Le total est toujours vNet(). */
    var vNow = function (e, c, q0) { /* L : ce qu'il a encaissé depuis (Wave à part) et ses crédits pas encore payés, pour les cases par moyen */
      var enc = 0, wave = 0, mo = {}, gb = 0, paid = 0, L = [];
      (I.ventes || []).forEach(function (v) { if (v.by !== e || !(+v.price > 0)) return;
        if (encBy(v, e) && payAt(v) > q0.t0) { var wp = partA(v, 'Wave'); L.push(v); wave += wp; enc += +v.price - wp; } else if (!payOf(v) && v.mode === 'Crédit' && v.at > q0.t0) L.push(v);
        if (v.at <= q0.t0) mo[v.d.slice(0, 7)] = (mo[v.d.slice(0, 7)] || 0) + +v.price; });
      Object.keys(mo).forEach(function (m) { gb += Math.round(mo[m] * rate(e) / 100); });
      c.W.forEach(function (x) { if (x.k === 'commission' && !x.keep && x.st === 'ok' && (!q0.d0 || x.d > q0.d0)) paid += +x.amount || 0; });
      var b0 = vNet(c) - (enc - (c.gain - gb) + paid); if (b0 + paid === 0) b0 = paid = 0; /* la commission du dernier versement payée un peu après : c'est réglé, rien à montrer */
      return { enc: enc, wave: wave, com: c.gain - gb, paid: paid, before: b0, L: L.sort(function (p, r) { return payAt(r) - payAt(p); }) };
    };
    /* Les noms : chaque ligne ouvre son ticket. */
    var tkRow = function (v, m) { /* m : la liste d'un seul moyen montre la part de ce moyen */ var cr = v.mode === 'Crédit', w0 = (v.was || [])[(v.was || []).length - 1]; return '<button type="button" class="wfv-l wfv-b" data-tk="' + esc(v.u) + '" data-noic="1"><span class="wfv-d">' + esc(dName(v.d).slice(0, 5)) + '</span><span class="wfv-t">' + esc(v.client || 'Sans nom client') + '<small>' + esc(planLabel(v.prof) + ' · ID ' + v.u + ' · ') + (cr && !v.paidAt ? '<b>à crédit, pas payé</b>' : esc((cr ? 'crédit payé : ' : '') + moyTxt(v))) + (v.wno ? ' · <b>Wave pas arrivé</b>' : '') + (w0 ? esc(' · avant : ' + (w0.client || 'sans nom')) : '') + (fchTxt(v) ? esc(' · avant : ' + planLabel(v.fch[v.fch.length - 1].prof)) : '') + '</small></span><b class="wfv-m">' + (v.price ? Fs(amtOf(v, m)) : 'gratuit') + '</b></button>'; };
    var tkWire = function (el) { [].forEach.call(el.querySelectorAll('[data-tk]'), function (b) { b.onclick = function () { ticket(b.dataset.tk); }; }); };
    var tkList = function (title, V0, note, m) { /* V0 : la liste, ou une fonction qui la rend (relue quand la fenêtre revient au-dessus) */
      var all = typeof V0 === 'function' ? V0 : function () { return V0; }, V = all();
      a.sheet('<h2>' + esc(title) + '</h2><div class="wfv wfv-db">' + (note ? '<div style="margin:0 0 8px">' + esc(note) + '</div>' : '') + '<div class="small muted" id="tlN"></div>' + (V.length > 5 ? '<input class="input" type="search" id="tlQ" placeholder="Nom, numéro du ticket…" autocomplete="off" style="margin:8px 0">' : '') + '<div class="wfv-card wfv-ls" id="tlL"></div></div>', function (sh) {
        var nz = function (t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
        var draw = function (k) { var L = V.filter(function (v) { return !k || nz([v.client, v.u, planLabel(v.prof), v.tel, dName(v.d)].join(' ')).indexOf(k) >= 0; });
          sh.querySelector('#tlN').textContent = L.length + ' ticket' + (L.length > 1 ? 's' : '') + ' · ' + Fs(L.reduce(function (t, v) { return t + amtOf(v, m); }, 0)); sh.querySelector('#tlL').innerHTML = L.map(function (v) { return tkRow(v, m); }).join('') || '<div class="small muted">Rien à afficher.</div>'; tkWire(sh); };
        var q1 = sh.querySelector('#tlQ'), go1 = function () { draw(q1 ? nz(q1.value.trim()) : ''); }; if (q1) q1.oninput = go1; go1(); if (a.onTop) a.onTop(sh, function () { V = all(); go1(); });
      });
    };
    /* Les ventes d'un seul moyen (« Wave »…) ; f() rend toutes les ventes de la page. */
    var mdList = function (m, title, f) { tkList(title, function () { return f().filter(function (v) { return partsOf(v).some(function (x) { return x.m === m; }); }).sort(function (p, r) { return payAt(r) - payAt(p); }); }, m !== 'Wave' ? '' : I.boss ? 'Cet argent arrive sur votre compte Wave : vous pouvez comparer cette liste avec votre Wave Business.' : 'Cet argent est arrivé directement chez le responsable : vous n\'avez pas à le remettre.', m); };
    /* Wave à vérifier (Cheikh, 31/12/2026 : « comment éviter ce problème » : un vendeur met « Wave » alors qu'il a reçu des espèces, v1045) : chaque vente Wave d'un vendeur attend que
       le responsable la voie dans son Wave Business. « Reçu » : c'est fini, le vendeur ne change plus le moyen. « Pas reçu » : elle est comptée en espèces, le vendeur doit remettre l'argent.
       Pas les ventes déjà réglées par un ancien versement (vWav().t0). Même règle que wfWaveQ() du relais. */
    var wavQ = function (e) {
      var C = {}; return (I.ventes || []).filter(function (v) {
        if ((e && v.by !== e) || v.wok || !partA(v, 'Wave') || !encBy(v, v.by) || (I.sellers || [I.me]).indexOf(v.by) < 0) return false;
        if (C[v.by] == null) C[v.by] = vWav(v.by, (I.vers || []).filter(function (x) { return x.e === v.by; })).t0;
        return payAt(v) > C[v.by];
      }).sort(function (p, r) { return payAt(r) - payAt(p); });
    };
    var wavT = function (L) { return L.reduce(function (t, v) { return t + partA(v, 'Wave'); }, 0); };
    var wavTxt = function (L) { return L.length + ' ticket' + (L.length > 1 ? 's' : '') + ' · ' + F0(wavT(L)); };
    var wavBtn = function () { var L = I.boss ? wavQ() : []; return L.length ? '<button type="button" class="wfn-bal owed" data-wq="1" style="margin:0 0 12px"><span>Wave à vérifier<small>' + L.length + ' ticket(s) · à comparer avec votre Wave Business</small></span><b style="white-space:nowrap">' + num(wavT(L)) + ' FCFA</b></button>' : ''; };
    var wavSheet = function (e, done) {
      a.sheet('<h2>Wave à vérifier</h2><div style="margin:0 0 8px">Ouvrez votre Wave Business. L\'argent de chaque ticket est-il arrivé ?</div><div class="wfv" id="wqB"></div>', function (sh) {
        var box = sh.querySelector('#wqB'), send = function (ids, ok, b) { b.disabled = true;
          call('/wf/wave', { ids: ids, ok: ok }).then(function (j) { if (!j || !j.ok) throw j; (j.v || []).forEach(putV); lastSig = ''; render(); if (done) done(); a.toast(ok ? (ids.length > 1 ? 'Tout est vérifié' : 'Vérifié : l\'argent est arrivé') : 'Compté en espèces : le vendeur doit remettre cette somme'); draw(); })
            .catch(function (x) { b.disabled = false; a.toast((x && x.error) || 'Impossible, réessayez'); }); };
        var sure = function (b, t, w) { if (b.dataset.sure === '1') return true; b.dataset.sure = '1'; b.textContent = t; a.toast(w); return false; };
        var draw = function () { var L = wavQ(e);
          box.innerHTML = !L.length ? '<div class="wfv-chk">✔ Tout est vérifié.</div>' : '<div class="small muted">' + wavTxt(L) + '</div>' + L.map(function (v) { var g = (v.chg || [])[(v.chg || []).length - 1];
            return '<div class="wfv-wq"><div class="wfv-l"><span class="wfv-d">' + esc(dName(dk(payAt(v))).slice(0, 5)) + '<br>' + esc(when(payAt(v)).slice(-5)) + '</span><span class="wfv-t">' + esc(v.client || 'Sans nom client') + '<small>' + esc('vendu par ' + nameOf(v.by) + ' · ID ' + v.u + (pays(v).length > 1 ? ' · le reste : ' + pays(v).filter(function (x) { return x.m !== 'Wave'; }).map(function (x) { return x.m + ' ' + F0(x.a); }).join(' + ') : '')) + (g ? ' · <b>' + esc('avant : ' + g.from.toLowerCase()) + '</b>' : '') + '</small></span><b class="wfv-m">' + F0(partA(v, 'Wave')) + '</b></div>' +
              '<div class="row" style="gap:8px"><button type="button" class="btn grow" data-wy="' + esc(v.id) + '">Reçu</button><button type="button" class="btn danger" data-wn="' + esc(v.id) + '">Pas reçu</button></div></div>'; }).join('') +
            (L.length > 1 ? '<button type="button" class="btn ghost full" id="wqAll" style="margin-top:14px">Tout est arrivé (' + L.length + ' tickets)</button>' : '');
          [].forEach.call(box.querySelectorAll('[data-wy]'), function (b) { b.onclick = function () { send([b.dataset.wy], true, b); }; });
          [].forEach.call(box.querySelectorAll('[data-wn]'), function (b) { b.onclick = function () { if (sure(b, 'Oui, pas reçu', 'Touchez encore : le vendeur devra vous remettre cette somme')) send([b.dataset.wn], false, b); }; });
          var al = box.querySelector('#wqAll'); if (al) al.onclick = function () { if (sure(al, 'Oui, les ' + wavTxt(L) + ' sont arrivés', 'Touchez encore si tout est bien dans votre Wave Business')) send(L.map(function (v) { return v.id; }), true, al); };
        };
        draw();
      });
    };
    var vForm = function (e, k, done) { /* done() : appelé quand le versement est enregistré */
      var c = vAcct(e), arg = k === 'argent', boss = I.boss, who1 = nameOf(e), left = c.gain - c.paid, brut = c.enc - c.remis - c.kept, net = vNet(c), kv = arg ? Math.min(c.due, Math.max(0, brut)) : 0, keep0 = kv > 0; /* kv : il ne peut garder que ce qu'il a dans la main (l'argent Wave n'y est pas) */
      var def = arg ? Math.max(0, brut - kv) : c.due, seen = '';
      a.sheet('<h2>' + esc(arg ? (boss ? who1 + ' m\'a remis de l\'argent' : 'J\'ai remis de l\'argent') : 'J\'ai payé la commission de ' + who1) + '</h2>' +
        '<label class="field"><span>Montant (F)</span><input class="input" id="vfA" type="number" inputmode="numeric" value="' + (def || '') + '"></label>' +
        (arg && c.wave ? '<div class="small muted" style="margin:0 0 6px">L\'argent Wave est déjà ' + (boss ? 'sur votre compte' : 'chez le responsable') + ' : ne le comptez pas ici.</div>' : '') +
        (kv ? '<label class="wfv-k"><input type="checkbox" id="vfK"' + (keep0 ? ' checked' : '') + '><span>' + (boss ? esc(who1) + ' garde sa commission' : 'Je garde ma commission') + ' : <b>' + F0(kv) + '</b>' + (kv < c.due ? ' sur ' + F0(c.due) : '') + '</span></label>' : '') +
        '<label class="field"><span>Moyen</span><select class="input" id="vfM">' + VM.map(function (m) { return '<option>' + m + '</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>Date</span><input class="input" id="vfD" type="date" max="' + dk() + '" value="' + dk() + '"></label>' +
        '<label class="field"><span>Remarque</span><input class="input" id="vfN" maxlength="120" placeholder="Facultatif : référence Wave…"></label>' +
        '<div class="wfv-chk" id="vfC" aria-live="polite" hidden></div>' +
        (boss ? '' : '<div class="small muted" style="margin:6px 0">Le responsable recevra une notification et confirmera.</div>') +
        '<button type="button" class="btn full" id="vfOk" style="margin-top:10px">' + (boss ? 'Enregistrer' : 'Envoyer au responsable') + '</button>', function (sh, close) {
          var $f = function (i) { return sh.querySelector('#' + i); }, kb = $f('vfK'), ok = $f('vfOk'), chk = $f('vfC');
          var read = function () { return { am: +String($f('vfA').value).replace(/\D/g, '') || 0, keep: kb && kb.checked ? kv : 0, mode: $f('vfM').value, d: $f('vfD').value || dk(), note: $f('vfN').value.trim() }; };
          var again = function () { seen = ''; chk.hidden = true; ok.textContent = boss ? 'Enregistrer' : 'Envoyer au responsable'; };
          if (kb) kb.onchange = function () { $f('vfA').value = Math.max(0, brut - (kb.checked ? kv : 0)) || ''; again(); };
          ['vfA', 'vfM', 'vfD', 'vfN'].forEach(function (i) { $f(i).addEventListener('input', again); $f(i).addEventListener('change', again); });
          ok.onclick = function () {
            var r = read(), sig = JSON.stringify(r); if (!r.am && !r.keep) { a.toast('Écrivez le montant'); return; }
            if (r.d > dk()) { a.toast('Cette date n\'est pas encore arrivée'); return; }
            if (seen !== sig) { /* rien ne s'annule après : on montre d'abord ce qui va être écrit */
              seen = sig; var rest = arg ? net - r.am : net + r.am, W = [], max = arg ? brut - r.keep : c.due;
              if (r.am > max) W.push('C\'est plus que ' + (arg ? 'l\'argent des tickets encore à remettre' : 'la commission encore à payer') + ' : ' + F0(Math.max(0, max)) + '.');
              if (c.W.some(function (x) { return x.k === k && !x.keep && (x.st === 'ok' || x.st === 'attente') && x.d === r.d && +x.amount === r.am; })) W.push('Le même montant est déjà noté ce jour-là.');
              if (boss && arg && wavQ(e).length) W.push('Wave pas encore vérifié : ' + wavTxt(wavQ(e)) + '.');
              chk.innerHTML = '<b>Vérifiez : on ne pourra pas l\'annuler.</b><div>' + (arg && !r.am ? esc(boss ? who1 + ' garde ' : 'Vous gardez ') + '<b>' + F0(r.keep) + '</b> de commission, le ' + esc(dName(r.d)) + ', sans rien ' + (boss ? 'vous ' : '') + 'remettre.</div>' : esc(arg ? (boss ? who1 + ' vous a remis ' : 'Vous avez remis ') : 'Vous avez payé à ' + who1 + ' ') + '<b>' + F0(r.am) + '</b> en ' + esc(r.mode === 'Espèces' ? 'espèces' : r.mode) + ', le ' + esc(dName(r.d)) + (r.keep ? ', et ' + (boss ? 'garde' : 'gardez') + ' <b>' + F0(r.keep) + '</b> de commission' : '') + '.</div>') +
                '<div>Après : ' + esc(rest > 0 ? (boss ? who1 + ' doit encore vous remettre ' : 'il vous reste à remettre ') + F0(rest) : rest < 0 ? (boss ? 'vous devez à ' + who1 + ' ' : 'on vous doit ') + F0(rest) : 'tout est réglé') + '.' + (arg ? ' ' + (boss ? 'Sa liste de ventes repart à 0.' : 'Après confirmation, votre liste de ventes repart à 0.') : '') + '</div>' + W.map(function (t) { return '<div class="wfv-w">⚠ ' + esc(t) + '</div>'; }).join('');
              chk.hidden = false; ok.textContent = boss ? 'C\'est juste, enregistrer' : 'C\'est juste, envoyer'; if (chk.scrollIntoView) chk.scrollIntoView({ block: 'center' }); return;
            }
            ok.disabled = true;
            vSend({ act: 'add', k: k, e: e, amount: r.am, keep: r.keep, mode: r.mode, d: r.d, note: r.note })
              .then(function () { a.toast(boss ? 'Enregistré' : 'Envoyé : le responsable va confirmer'); close(); if (done) done(); })
              .catch(function (x) { ok.disabled = false; a.toast((x && x.error) || 'Impossible, réessayez'); }); };
        });
    };
    /* Une ligne par versement : l'argent remis et la commission gardée le même moment vont ensemble. Le jour le plus récent en haut. */
    var vRows = function (W) {
      var K = W.filter(function (x) { return x.keep; }), R = W.filter(function (x) { return !x.keep; }).map(function (x) {
        var j = -1; if (x.k === 'argent') K.forEach(function (y, i) { if (j < 0 && y.e === x.e && y.d === x.d && Math.abs((+y.at || 0) - (+x.at || 0)) < 5000) j = i; });
        return { x: x, y: j < 0 ? null : K.splice(j, 1)[0], d: x.d, at: +x.at || 0 };
      });
      K.forEach(function (y) { R.push({ x: null, y: y, d: y.d, at: +y.at || 0 }); });
      return R.sort(function (p, r) { return p.d === r.d ? r.at - p.at : p.d < r.d ? 1 : -1; });
    };
    var vOut = function (x) { return x.st === 'annule' || x.st === 'refuse'; };
    var vRow = function (r, q0) {
      var x = r.x, y = r.y, m = x || y, tot = (x && !vOut(x) ? +x.amount : 0) + (y && !vOut(y) ? +y.amount : 0), all = (x ? +x.amount : 0) + (y ? +y.amount : 0), S = [];
      var t = !x ? 'Commission gardée' : x.k !== 'argent' ? 'Commission payée' : y ? 'Remis ' + F0(x.amount) + ', commission gardée ' + F0(y.amount) : 'Argent remis';
      [x, y].forEach(function (z) { if (!z) return; var w = z.st === 'annule' ? 'annulé' : z.st === 'refuse' ? 'refusé' : z.st === 'attente' ? 'à confirmer' : ''; if (!w) return; if (!(x && y) || x.st === y.st) { if (z === m) S.push(w.charAt(0).toUpperCase() + w.slice(1)); } else S.push((z === x ? 'Argent ' + w : 'Commission ' + (z.st === 'attente' ? w : w + 'e'))); });
      var tk = q0 && q0.by[m.id] ? q0.by[m.id].length : 0, g = tk ? 'button' : 'div'; /* un versement s'ouvre sur ses tickets */
      return '<' + g + (tk ? ' type="button" data-vt="' + esc(m.id) + '" data-noic="1"' : '') + ' class="wfv-l' + (tk ? ' wfv-b' : '') + (tot ? '' : ' off') + '"><span class="wfv-d">' + esc(dName(r.d).slice(0, 5)) + '</span><span class="wfv-t">' + esc(t) + '<small>' + esc((m.mode || '') + (x && x.note ? ' · ' + x.note : '')) + (S.length ? ' · <b>' + esc(S.join(', ')) + '</b>' : '') + (tk ? ' · <u>' + tk + ' ticket' + (tk > 1 ? 's' : '') + '</u>' : '') + '</small></span><b class="wfv-m">' + F0(tot || all) + '</b></' + g + '>';
    };
    /* Le compte d'un vendeur s'affiche comme les cartes du tableau de bord (Cheikh, 01/01/2027 : « tout doit être affiché comme les cartes du tableau de bord », v1070) :
       une grande carte verte (comme « Bénéfice réel »), puis des cases blanches avec leur icône. hero : lab, montant, phrase, et la barre (P = [nom, somme, couleur]) qui montre où est l'argent des ventes. */
    var SI = function (x) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + x + '</svg>'; };
    var TC = { tout: ['<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M3 4h2l2.4 11h11.2L21 8H6.2"/>', '#edf9eb', '#2f8a22'], com: ['<path d="M19 5L5 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>', '#fae1e0', '#b4221d'],
      'Espèces': ['<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/>', '#eaf8e7', '#2f8a22'], Wave: ['<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', '#e2f4e0', '#23812a'], 'Orange Money': ['<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', '#fae1e0', '#b4221d'],
      'À crédit': ['<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', '#fae1e0', '#b4221d'], Gratuit: ['<rect x="3" y="9" width="18" height="12" rx="1"/><path d="M3 13h18M12 9v12M12 9S7 9 7 6s5-1 5 3zM12 9s5 0 5-3-5-1-5 3z"/>', '#edf1ec', '#4b5563'],
      vers: ['<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 20h16"/>', '#e2f4e0', '#23812a'], old: ['<path d="M3 7a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-3a2 2 0 0 0 0-4z"/><path d="M9 9h6M9 15h6"/>', '#edf1ec', '#4b5563'] };
    var tile = function (attr, ic, lab, val, sub) { var c = TC[ic] || TC.old; return '<button type="button" class="db-t" ' + attr + ' data-noic="1"><span class="db-i" style="background:' + c[1] + ';color:' + c[2] + '">' + SI(c[0]) + '</span><span class="db-l">' + lab + '</span><span class="db-tc">' + SI('<path d="M9 6l6 6-6 6"/>') + '</span><b>' + val + '</b><small>' + sub + '</small></button>'; };
    var hero = function (lab, val, sub, P, neg) { var T = (P || []).filter(function (x) { return x[1] > 0; }); return '<div class="wfv-hero' + (neg ? ' neg' : '') + '"><div class="hr-a"><span class="hr-l">' + lab + '</span><b>' + val + '</b><span class="hr-s">' + sub + '</span></div><i class="hr-lg"></i>' +
      (T.length > 1 ? '<div class="hr-c"><div class="hr-bar">' + T.map(function (x) { return '<i class="' + x[2] + '" style="flex-grow:' + x[1] + '"></i>'; }).join('') + '</div><div class="hr-k">' + T.map(function (x) { return '<span><i class="' + x[2] + '"></i>' + x[0] + '<strong>' + F0(x[1]) + '</strong></span>'; }).join('') + '</div></div>' : '') + '</div>'; };
    /* Ce qui a été vendu, la commission, puis chaque moyen : dans l'ordre qu'il a dit (v1069). */
    var vSheet = function (e) {
      var c = vAcct(e), boss = I.boss, n1 = nameOf(e), net = vNet(c), left = c.gain - c.paid, R = vRows(c.W), q0 = vSplit(e), z = vNow(e, c, q0), wait = boss ? R.filter(function (r) { return (r.x || r.y).st === 'attente'; }) : [], H = R.filter(function (r) { return wait.indexOf(r) < 0; }), N0 = 6, row = function (r) { return vRow(r, q0); }, Q1 = wavQ(e), nQ = function (L) { return L.filter(function (v) { return Q1.indexOf(v) >= 0; }).length; }, no = z.L.filter(function (v) { return v.wno; }), dirty = 0;
      var sumL = function (L) { return L.reduce(function (t, v) { return t + (+v.price || 0); }, 0); }, base = sumL(q0.now), soldT = function (m) { return m === 'À crédit' ? 'Vendu à crédit' : m === 'Espèces' ? 'Vendu en espèces' : 'Vendu par ' + m; };
      var ln = function (lab, v, cls) { return '<div class="' + (cls || '') + '"><span>' + lab + '</span><b>' + (v < 0 ? '− ' : '') + F0(v) + '</b></div>'; };
      var Pz = parts(z.L), simple = !z.before && !z.paid && net > 0 && z.com > 0, D0 = q0.t0 ? ' depuis le ' + q0.day : '', Lv = H[0];
      a.sheet('<h2>' + esc(boss ? n1 : 'Mon argent et ma commission') + '</h2><div class="wfv wfv-db">' +
        hero(net > 0 ? (boss ? esc(n1) + ' doit vous remettre' : 'Vous devez remettre') : net < 0 ? (boss ? 'Vous devez à ' + esc(n1) : 'On vous doit') : 'Tout est réglé', F0(net),
          z.com ? (boss ? 'Sa' : 'Votre') + ' commission de <strong>' + F0(z.com) + '</strong> est déjà ' + (net < 0 ? 'comptée' : 'retirée') : left > 0 ? (boss ? 'Sa' : 'Votre') + ' commission est déjà retirée' : 'Commission de ' + rate(e) + ' % sur ' + (boss ? 'ses' : 'vos') + ' ventes',
          simple ? [['À remettre', net, 'hb-be'], ['Commission', z.com, 'hb-au'], ['Wave, ' + (boss ? 'chez vous' : 'déjà remis'), z.wave, 'hb-px']] : [], net < 0 && boss) +
        '<div class="wfv-tiles">' + (z.L.length ? (Pz.length > 1 ? tile('data-tl="tout"', 'tout', 'Total vendu', F0(sumL(z.L)), z.L.length + ' tickets' + D0) : '') + (z.com ? tile('data-cm="1"', 'com', (boss ? 'Sa' : 'Ma') + ' commission', F0(z.com), rate(e) + ' % de ' + F0(base)) : '') +
          Pz.map(function (x) { return tile('data-md="' + esc(x.m) + '"', x.m, esc(soldT(x.m)), Fs(x.t), x.L.length + ' ticket' + (x.L.length > 1 ? 's' : '') + ' · ' + (x.m === 'Wave' ? (boss ? (nQ(x.L) ? nQ(x.L) + ' à vérifier' : 'vérifié, sur votre compte') : 'déjà chez le responsable') : x.m === 'À crédit' ? 'pas encore payé' : boss ? 'chez ' + esc(n1) : 'avec vous')); }).join('') : '') +
          (q0.old.length ? tile('data-tl="old"', 'old', 'Anciens tickets', num(q0.old.length), 'jusqu\'au versement du ' + q0.day) : '') +
          (H.length ? tile('data-vv="1"', 'vers', 'Versements', num(H.length), 'le dernier : ' + esc(dName(Lv.d).slice(0, 5))) : '') + '</div>' +
        (boss && Q1.length ? '<button type="button" class="btn ghost full" id="vsW" style="margin:0 0 10px">Vérifier Wave : ' + wavTxt(Q1) + '</button>' : '') +
        (no.length ? '<div class="wfv-chk"><b>Wave pas arrivé ' + (boss ? 'sur votre compte' : 'chez le responsable') + '</b><div>' + no.map(function (v) { return esc(v.client || 'Sans nom client') + ' ' + F0(v.wnoA || v.price); }).join(', ') + '. Compté en espèces, à remettre.</div></div>' : '') +
        (!simple && (z.before || z.enc || z.com || z.paid) ? '<div class="wfv-card"><h3 class="wfv-h">Le calcul</h3><div class="wfv-c">' + (z.before ? ln((z.before > 0 ? 'Reste du versement du ' : 'Remis en trop le ') + q0.day, z.before) : '') + ln((parts(z.L).filter(function (x) { return x.m !== 'Wave' && x.m !== 'À crédit'; }).map(function (x) { return x.m; }).join(' et ') || 'Espèces') + (q0.t0 ? ' depuis le ' + q0.day : ''), z.enc) + (z.com ? ln((boss ? 'Sa' : 'Ma') + ' commission (' + rate(e) + ' %' + (z.wave ? ', Wave compris' : '') + ')', -z.com) : '') + (z.paid ? ln('Commission déjà payée à part', z.paid) : '') +
          ln(net < 0 ? (boss ? 'Vous lui devez' : 'On vous doit') : (boss ? 'Reste à vous remettre' : 'Reste à remettre'), Math.abs(net), 'tot') + '</div></div>' : '') +
        /* Encaissé − commission − reçu = ce qu'il reste à remettre : la commission payée à part est déduite de l'argent reçu (v1068 ; avant : « commission gagnée 5 640 F, déjà reçue 7 890 F », qui ne se comprenait pas). */
        (wait.length ? '<h3 class="wfv-h">À confirmer</h3>' + wait.map(function (r) { var x = r.x || r.y; return '<div class="wfv-wait">' + vRow(r) + '<div class="row" style="gap:8px;margin-top:8px"><button type="button" class="btn grow" data-vok="' + esc(x.id) + '">J\'ai reçu l\'argent</button><button type="button" class="btn danger" data-vno="' + esc(x.id) + '">Refuser</button></div>' + '</div>'; }).join('') : '') +
        '<div class="stack" style="gap:8px;margin:0 0 16px"><button type="button" class="btn full" id="vsA">' + (boss ? esc(n1) + ' m\'a remis de l\'argent' : 'J\'ai remis de l\'argent') + '</button>' + (boss ? '<button type="button" class="btn ghost full" id="vsC">J\'ai payé sa commission</button>' : '') + '</div>' +
        '<div class="wfv-card"><h3 class="wfv-h">' + (q0.t0 ? 'Ventes depuis le versement du ' + q0.day : 'Ventes') + ' : ' + q0.now.length + '</h3>' + (q0.now.length ? '<div class="wfv-ls">' + q0.now.slice(0, 5).map(function (v) { return tkRow(v); }).join('') + '</div>' : '<div class="small muted">Aucune vente pour l\'instant.</div>') + (q0.now.length > 5 ? '<button type="button" class="btn ghost full wfv-all" data-tl="now">Voir les ' + q0.now.length + ' ventes</button>' : '') + '</div>' +
        '<div class="wfv-card" id="vsV"><h3 class="wfv-h">Versements</h3>' + (H.length ? '<div class="wfv-ls" id="vsL">' + H.slice(0, N0).map(row).join('') + '</div>' + (H.length > N0 ? '<button type="button" class="btn ghost full wfv-all" id="vsAll">Voir tous les versements (' + H.length + ')</button>' : '') : '<div class="small muted">Rien pour l\'instant.</div>') +
        '<div class="small muted" style="margin:10px 0 0">Depuis le début : encaissé ' + F0(c.enc + c.wave) + ', commission ' + F0(c.gain) + ', ' + (boss ? 'vous avez reçu ' : 'le responsable a reçu ') + F0(c.remis - (c.paid - c.kept) + c.wave) + (c.wave ? ' (dont ' + F0(c.wave) + ' par Wave)' : '') + (c.paid - c.kept > 0 ? ', commissions payées à part déduites' : '') + '.</div>' + '</div></div>', function (sh, close) {
        /* Règle du Retour (v956) : le versement s'écrit par-dessus cette fenêtre ; le Retour y ramène ; enregistré, elle se refait avec les nouveaux chiffres. */
        var redo = function () { close(); vSheet(e); };
        var wb = sh.querySelector('#vsW'); if (wb) wb.onclick = function () { wavSheet(e, function () { dirty = 1; }); }; if (a.onTop) a.onTop(sh, function () { if (dirty) { dirty = 0; redo(); } });
        sh.querySelector('#vsA').onclick = function () { vForm(e, 'argent', redo); };
        var cb = sh.querySelector('#vsC'); if (cb) cb.onclick = function () { vForm(e, 'commission', redo); };
        var al = sh.querySelector('#vsAll'); if (al) al.onclick = function () { sh.querySelector('#vsL').innerHTML = H.map(row).join(''); al.remove(); hist(); };
        var hist = function () { [].forEach.call(sh.querySelectorAll('[data-vt]'), function (b) { b.onclick = function () { var x = c.W.filter(function (y) { return y.id === b.dataset.vt; })[0]; tkList('Tickets du versement du ' + dName(x.d).slice(0, 5), q0.by[x.id]); }; }); };
        [].forEach.call(sh.querySelectorAll('[data-md]'), function (b) { b.onclick = function () { mdList(b.dataset.md, (boss ? n1 + ' · ' : '') + b.dataset.md + (q0.t0 ? ' depuis le ' + q0.day : ''), function () { return vNow(e, vAcct(e), vSplit(e)).L; }); }; });
        var vv = sh.querySelector('[data-vv]'); if (vv) vv.onclick = function () { var x = sh.querySelector('#vsV'); if (x.scrollIntoView) x.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
        var cm = sh.querySelector('[data-cm]'); if (cm) cm.onclick = function () {
          a.sheet('<h2>' + (boss ? 'Commission de ' + esc(n1) : 'Ma commission') + '</h2><div class="wfv wfv-db">' + hero(q0.t0 ? 'Depuis le versement du ' + q0.day : 'Depuis le début', F0(z.com), rate(e) + ' % de tout ce qui est vendu, Wave compris') + '<div class="wfv-card"><h3 class="wfv-h">Le calcul</h3><div class="wfv-c">' +
            parts(q0.now).filter(function (x) { return x.t; }).map(function (x) { return ln(soldT(x.m), x.t); }).join('') + ln('Total vendu', base, 'tot') + ln('Commission (' + rate(e) + ' %)', z.com) + '</div><div class="small muted" style="margin-top:10px">Commission gagnée depuis le début : ' + F0(c.gain) + '.</div></div></div>');
        };
        hist(); tkWire(sh); [].forEach.call(sh.querySelectorAll('[data-tl]'), function (b) { b.onclick = function () { if (b.dataset.tl === 'tout') return tkList((boss ? n1 + ' : ' : '') + 'total vendu' + (q0.t0 ? ' depuis le ' + q0.day : ''), z.L); var o = b.dataset.tl === 'old'; tkList((boss ? n1 + ' : ' : '') + (o ? 'anciens tickets' : 'ventes' + (q0.t0 ? ' depuis le ' + q0.day : '')), o ? q0.old : q0.now); }; });
        [].forEach.call(sh.querySelectorAll('[data-vok]'), function (b) { b.onclick = function () { b.disabled = true; vSend({ act: 'ok', id: b.dataset.vok }).then(function () { a.toast('Versement confirmé'); redo(); }).catch(function (x) { b.disabled = false; a.toast((x && x.error) || 'Impossible'); }); }; });
        [].forEach.call(sh.querySelectorAll('[data-vno]'), function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Oui, refuser'; a.toast('Touchez encore si vous n\'avez pas reçu cet argent'); return; } b.disabled = true; vSend({ act: 'no', id: b.dataset.vno }).then(function () { a.toast('Versement refusé'); redo(); }).catch(function () { b.disabled = false; }); }; });
      });
    };
    var vPanel = function () {
      var P = I.boss ? (I.sellers || []) : [I.me]; if (!P.length) return '';
      return '<div class="wfn-panel"><div class="wfn-t">' + (I.boss ? 'Versements et commissions des vendeurs' : 'Mon argent et ma commission') + '</div><div class="wfn-sub">Touchez pour ' + (I.boss ? 'confirmer un versement ou payer une commission' : 'signaler l\'argent que vous avez remis') + '</div>' +
        P.map(function (e) { var c = vAcct(e), n = vNet(c), cz = vNow(e, c, vSplit(e)).com; return card(I.boss ? nameOf(e) : 'Mon compte', n ? fcfa(Math.abs(n)) : '✔', n ? 'var(--wr)' : '', (n > 0 ? 'À remettre' : n < 0 ? (I.boss ? 'Vous lui devez' : 'On vous doit') : 'Tout est réglé') + (n && cz ? ' · commission de ' + fcfa(cz) + (n > 0 ? ' déjà retirée' : ' comprise') : ''), c.wait.length ? '⏳ ' + c.wait.filter(function (x) { return !x.keep; }).length + ' versement(s) à confirmer' : (function (q0) { var t = partTxt(q0.now); return q0.now.length + ' vente(s)' + (q0.t0 ? ' depuis le versement du ' + q0.day : '') + (t ? ' · ' + t : ''); })(vSplit(e)), ' data-vs="' + esc(e) + '"'); }).join('') + '</div>';
    };
    var account = function () {
      var V = (I.ventes || []).filter(function (x) { return who === 'tous' || x.by === who; }), td = dk(), m0 = td.slice(0, 7), people = Object.keys(byWho(I.ventes || []));
      var tday = V.filter(function (x) { return x.d === td; }), tmon = V.filter(function (x) { return x.d.slice(0, 7) === m0; }), months = {};
      V.forEach(function (x) { (months[x.d.slice(0, 7)] = months[x.d.slice(0, 7)] || []).push(x); });
      var y0 = td.slice(0, 4), tyear = V.filter(function (x) { return x.d.slice(0, 4) === y0; }), cyear = 0, sel0 = function () { return who === 'tous' ? null : who; };
      Object.keys(months).forEach(function (m) { if (m.slice(0, 4) === y0) cyear += com(months[m]); });
      var mo = function (cls, lab, v, unit, k) { return '<button type="button" class="wfn-m ' + cls + '" data-f="' + k + '"><span>' + icOf(lab) + lab + '</span><b>' + v + '</b><small>' + unit + '</small></button>'; };
      /* Une vendeuse ne voit que ses ventes et sa commission (demande du propriétaire, 12/12/2026 : « simple pour moi et la vendeuse ») : pas les cartes du routeur. */
      $('wnB').innerHTML = '<h2 class="wfn-h">' + (d.seller ? 'Mes ventes' : 'Comptabilité') + '</h2>' + (d.seller ? '' : '<div class="wfn-panel"><div class="wfn-sub">Données réelles du routeur. Touchez une carte pour voir le détail.</div><div class="wfn-money">' +
        mo('m-green', 'Ventes', num(d.salesTotal), 'FCFA', 'sales') + mo('m-blue', 'Encaissements', num(d.cash), 'FCFA', 'cash') + mo('m-orange', 'Créances', num(d.debt), 'FCFA', 'debt') +
        mo('m-red', 'Dépenses', num(d.expTotal), 'FCFA', 'expenses') + mo('m-orange', 'Retours', num(d.retTotal), 'FCFA', 'returns') + mo('m-purple', 'Gratuit', d.free.length, 'tickets', 'free') + '</div>' +
        '<button type="button" class="wfn-bal" data-f="all"><span>' + icOf('Solde') + 'Solde<small>Encaiss. − Dépenses</small></span><b>' + num(d.balance) + ' FCFA</b></button>' +
        (d.owedTotal ? '<button type="button" class="wfn-bal owed" data-f="owed"><span>Dû aux clients<small>Ce que je dois rendre</small></span><b>' + num(d.owedTotal) + ' FCFA</b></button>' : '') + noData() + '</div>') +
        wavBtn() + (owed().length ? '<div class="wfn-panel"><div class="wfn-t">Crédits à encaisser</div><div class="wfn-sub">' + owed().length + ' client(s) · ' + fcfa(sumV(owed())) + ' · touchez pour noter le paiement</div>' + owed().map(function (v) { return card(v.client || 'Client', fcfa(v.price), v.due && v.due < dk() ? 'var(--wr)' : '', planLabel(v.prof) + ' · ID ' + v.u + (I.boss ? ' · ' + nameOf(v.by) : ''), dueTxt(v), ' data-pay="' + esc(v.id) + '"'); }).join('') + '</div>' : '') + vPanel() +
        '<div class="wfn-panel"><div class="wfn-t">' + (d.seller ? 'Ce que j\'ai vendu et ma commission' : 'Ventes du logiciel et commissions') + '</div>' +
        (I.boss && people.length > 1 ? '<div class="wfn-chips"><button type="button" class="wfn-chip2' + (who === 'tous' ? ' on' : '') + '" data-w="tous">Tous</button>' + people.map(function (e) { return '<button type="button" class="wfn-chip2' + (who === e ? ' on' : '') + '" data-w="' + esc(e) + '">' + esc(nameOf(e)) + '</button>'; }).join('') + '</div>' : '') +
        '<div class="wfn-money">' + '<button type="button" class="wfn-m m-teal" data-dd="' + td + '"><span>' + icOf('Aujourd') + 'Aujourd\'hui</span><b>' + num(sumV(tday)) + '</b><small>FCFA · ' + tday.length + ' ticket(s)</small>' + ptS(tday) + '</button>' +
        '<button type="button" class="wfn-m m-green" data-mm="' + m0 + '"><span>' + icOf('Ce') + 'Ce mois</span><b>' + num(sumV(tmon)) + '</b><small>FCFA' + (com(tmon) ? ' · commission ' + num(com(tmon)) : '') + '</small>' + ptS(tmon) + '</button>' +
        '<button type="button" class="wfn-m m-blue" data-yy="' + y0 + '" style="grid-column:1/-1"><span>' + icOf('Ce') + 'Cette année</span><b>' + num(sumV(tyear)) + '</b><small>FCFA · ' + tyear.length + ' ticket(s)' + (cyear ? ' · commission ' + num(cyear) : '') + '</small>' + ptS(tyear) + '</button></div>' +
        (Object.keys(months).sort().reverse().map(function (m) { var L = months[m], c = com(L); return card(mName(m), fcfa(sumV(L)), '', L.length + ' ticket(s)' + (partTxt(L) ? ' · ' + partTxt(L) : ''), c ? 'Commission gagnée : ' + fcfa(c) : '', ' data-mm="' + m + '"'); }).join('') || '<div class="wfn-sub">Aucune vente dans le logiciel pour l\'instant.</div>') +
        (I.boss ? '<button type="button" class="wfn-btn" id="wnSel" style="width:100%;margin-top:10px">Vendeurs (' + (I.sellers || []).length + ')</button>' : '') + '</div>';
      wire();
      [].forEach.call($('wnB').querySelectorAll('[data-w]'), function (b) { b.onclick = function () { who = b.dataset.w; account(); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-vs]'), function (b) { b.onclick = function () { vSheet(b.dataset.vs); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-pay]'), function (b) { b.onclick = function () { paySheet((I.ventes || []).filter(function (v) { return v.id === b.dataset.pay; })[0]); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-mm]'), function (b) { b.onclick = function () { sales('m', b.dataset.mm, sel0()); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-dd]'), function (b) { b.onclick = function () { sales('j', b.dataset.dd, sel0()); }; });
      [].forEach.call($('wnB').querySelectorAll('[data-yy]'), function (b) { b.onclick = function () { sales('a', b.dataset.yy, sel0()); }; });
      if ($('wnSel')) $('wnSel').onclick = sellers;
    };
    /* Ventes des vendeurs par jour, par mois, par année (demande du propriétaire, 16/12/2026 : « séparer les détails des vendeurs par jour, par mois, comme par année », dessin validé, v820) :
       trois touches Jour / Mois / Année et deux flèches ; une carte par vendeur (tickets, argent, commission) ; toucher un vendeur = seulement ses ventes
       (par année : ses mois ; par mois : ses jours ; par jour : ses tickets, qui s'ouvrent comme avant). La vendeuse a les mêmes touches, avec ses ventes. */
    var J7 = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'], PL = { j: 10, m: 7, a: 4 }, PW = { j: 'ce jour', m: 'ce mois', a: 'cette année' };
    var ymd = function (t) { var f = function (n) { return (n < 10 ? '0' : '') + n; }; return t.getFullYear() + '-' + f(t.getMonth() + 1) + '-' + f(t.getDate()); };
    var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
    var perName = function (per, k) { return per === 'a' ? k : per === 'm' ? cap(mName(k)) : J7[new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)).getDay()] + ' ' + dName(k); };
    var perMove = function (per, k, n) { var y = +k.slice(0, 4), m = +k.slice(5, 7) || 1, j = +k.slice(8, 10) || 1; return ymd(per === 'a' ? new Date(y + n, 0, 1) : per === 'm' ? new Date(y, m - 1 + n, 1) : new Date(y, m - 1, j + n)).slice(0, PL[per]); };
    /* Commission d'une liste de ventes d'un vendeur : arrondie mois par mois, comme « Versements et commissions ». */
    var comP = function (L, e) { var r = rate(e), o = {}, t = 0; if (!r) return 0; L.forEach(function (x) { o[x.d.slice(0, 7)] = (o[x.d.slice(0, 7)] || 0) + (+x.price || 0); }); Object.keys(o).forEach(function (m) { t += Math.round(o[m] * r / 100); }); return t; };
    var sales = function (per, key, sel) {
      var td = dk(), mine = !I.boss, box = null, P = { per: per, j: td, m: td.slice(0, 7), a: td.slice(0, 4), sel: mine ? (I.me || 'moi') : (sel || null) };
      var setRef = function (p, k) { P.per = p; P[p] = k; if (p !== 'a') P.a = k.slice(0, 4); if (p === 'j') P.m = k.slice(0, 7); };
      var all = function () { return (I.ventes || []).filter(function (x) { return mine || !P.sel || x.by === P.sel; }); };
      /* La dernière période qui a des ventes dans l'année ou le mois choisi ; sinon aujourd'hui, sinon la fin de cette année ou de ce mois. */
      var pick = function (pre, len) {
        var L = all().map(function (x) { return x.d.slice(0, len); }).filter(function (k) { return k.slice(0, pre.length) === pre; }).sort(); if (L.length) return L[L.length - 1];
        if (td.slice(0, pre.length) === pre) return td.slice(0, len);
        return ymd(pre.length === 4 ? new Date(+pre + 1, 0, 0) : new Date(+pre.slice(0, 4), +pre.slice(5, 7), 0)).slice(0, len);
      };
      var tab = function (p) { var base = P.m.slice(0, 4) === P.a ? P.m : P.a; setRef(p, p === 'a' ? P.a : p === 'm' ? (P.m.slice(0, 4) === P.a ? P.m : pick(P.a, 7)) : (P.j.slice(0, base.length) === base ? P.j : pick(base, 10))); };
      var body = function () {
        var k = P[P.per], len = PL[P.per], V = all().filter(function (x) { return x.d.slice(0, len) === k; }), tot = sumV(V), e = P.sel, r = e ? rate(e) : 0, none = '<div class="wfn-sub" style="margin-top:10px">Aucune vente ' + PW[P.per] + '.</div>';
        var grp = function (n) { var o = {}; V.forEach(function (x) { (o[x.d.slice(0, n)] = o[x.d.slice(0, n)] || []).push(x); }); return o; };
        var rows = function (n, p, name) { var G = grp(n); return Object.keys(G).sort().reverse().map(function (g) { var L = G[g], c = n === 7 ? comP(L, e) : 0; return card(name(g), fcfa(sumV(L)), '', L.length + ' ticket(s)' + (partTxt(L) ? ' · ' + partTxt(L) : ''), c ? 'Commission : ' + fcfa(c) : '', ' data-pk="' + p + ':' + g + '"'); }).join(''); };
        var tiles = V.length ? '<div class="wfn-money">' + parts(V).map(function (x) { return '<button type="button" class="wfn-m ' + (MODC[x.m] || 'm-teal') + '" data-md="' + esc(x.m) + '"><span>' + esc(x.m) + '</span><b>' + num(x.t) + '</b><small>FCFA · ' + x.L.length + ' ticket(s)</small></button>'; }).join('') + '</div>' : '';
        var h = '<h2>' + (mine ? 'Mes ventes' : 'Ventes des vendeurs') + '</h2>' +
          '<div class="wfn-per">' + [['j', 'Jour'], ['m', 'Mois'], ['a', 'Année']].map(function (t) { return '<button type="button" class="' + (t[0] === P.per ? 'on' : '') + '" data-pt="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
          '<div class="wfn-pn"><button type="button" data-pm="-1" aria-label="Avant">‹</button><b>' + esc(perName(P.per, k)) + '</b><button type="button" data-pm="1" aria-label="Après"' + (perMove(P.per, k, 1) > td.slice(0, len) ? ' disabled' : '') + '>›</button></div>';
        if (!e) {
          var o = byWho(V);
          return h + '<div class="wfn-sum" style="text-align:center">' + V.length + ' ticket(s) · ' + fcfa(tot) + '</div>' + tiles + '<div class="wfn-list">' + (Object.keys(o).sort(function (x, y) { return sumV(o[y]) - sumV(o[x]) || o[y].length - o[x].length; }).map(function (w) {
            var L = o[w], rw = rate(w); return card(nameOf(w), fcfa(sumV(L)), '', L.length + ' ticket(s)' + (partTxt(L) ? ' · ' + partTxt(L) : ''), rw ? 'Commission (' + rw + ' %) : ' + fcfa(comP(L, w)) : '', ' data-se="' + esc(w) + '"'); }).join('') || none) + '</div>';
        }
        return h + (mine ? '' : '<button type="button" class="wfn-pback" data-pall="1">‹ Tous les vendeurs</button>') +
          '<div class="wfn-who"><b>' + esc((mine ? '' : nameOf(e) + ' · ') + perName(P.per, k)) + '</b><span>' + V.length + ' ticket(s) · ' + fcfa(tot) + '</span>' + (r ? '<em>' + (mine ? 'Ma' : 'Sa') + ' commission (' + r + ' %) : ' + fcfa(comP(V, e)) + '</em>' : '') + '</div>' + tiles +
          (!V.length ? none : '<div class="wfn-t" style="margin-top:12px">' + (mine ? 'Mes ' : 'Ses ') + (P.per === 'a' ? 'mois' : P.per === 'm' ? 'jours' : 'tickets') + '</div><div class="wfn-list">' +
            (P.per === 'a' ? rows(7, 'm', function (g) { return cap(mName(g)); }) : P.per === 'm' ? rows(10, 'j', function (g) { return perName('j', g); }) :
              V.slice().sort(function (p, q2) { return q2.at - p.at; }).map(function (v) { return card(v.client || 'Sans nom client', v.price ? fcfa(v.price) : 'gratuit', v.mode === 'Crédit' && !v.paidAt ? 'var(--wr)' : '', planLabel(v.prof) + ' · ID ' + v.u, when(v.at).slice(-5) + ' · ' + (v.mode === 'Crédit' ? (v.paidAt ? 'crédit payé' : 'à crédit') : moyTxt(v)), ' data-sv="' + esc(v.id) + '"'); }).join('')) + '</div>');
      };
      var draw = function (top) { if (!box) return; box.innerHTML = body(); wv(); var sc = top && box.closest ? box.closest('.sheet') : null; if (sc) sc.scrollTop = 0; };
      var on = function (q2, f) { [].forEach.call(box.querySelectorAll(q2), function (b) { b.onclick = function () { f(b); }; }); };
      /* Le Retour remonte d'un niveau (demande du propriétaire, 16/12/2026, vidéo : depuis les tickets d'un jour, le Retour fermait toute la fenêtre, v828) :
         toucher un vendeur, un mois ou un jour garde la vue d'avant (trail) ; la flèche « Retour » de la fenêtre et la touche Retour du téléphone
         (un pas d'historique par niveau, SU_OVER) y reviennent, à la même hauteur ; au premier niveau, le Retour ferme la fenêtre comme avant. */
      var trail = [], shEl = null;
      var back1 = function (t) { var i = trail.indexOf(t); if (i < 0) return; trail.length = i; P.per = t.per; P.j = t.j; P.m = t.m; P.a = t.a; P.sel = t.sel; draw(); if (shEl) shEl.scrollTop = t.y || 0; };
      var down = function (f) { var t = { per: P.per, j: P.j, m: P.m, a: P.a, sel: P.sel, y: shEl ? shEl.scrollTop : 0 }; t.ov = window.SU_OVER ? window.SU_OVER.open(function () { back1(t); }) : null; trail.push(t); f(); draw(true); };
      var up = function () { var t = trail[trail.length - 1]; if (!t) return false; if (t.ov && window.SU_OVER) window.SU_OVER.done(t.ov); back1(t); return true; };
      var free = function () { trail.forEach(function (t) { if (t.ov && window.SU_OVER) window.SU_OVER.done(t.ov); }); trail = []; };
      var wv = function () {
        on('[data-pt]', function (b) { tab(b.dataset.pt); draw(); });
        on('[data-pm]', function (b) { if (b.disabled) return; setRef(P.per, perMove(P.per, P[P.per], +b.dataset.pm)); draw(); });
        on('[data-pall]', function () { var t = trail[trail.length - 1]; if (t && !t.sel && t.per === P.per && t[t.per] === P[P.per]) { up(); return; } P.sel = null; draw(true); });
        on('[data-se]', function (b) { down(function () { P.sel = b.dataset.se; }); });
        on('[data-pk]', function (b) { down(function () { setRef(b.dataset.pk.charAt(0), b.dataset.pk.slice(2)); }); });
        on('[data-md]', function (b) { var k = P[P.per], n = PL[P.per], sel = P.sel; mdList(b.dataset.md, (mine || !sel ? '' : nameOf(sel) + ' · ') + b.dataset.md + ' · ' + perName(P.per, k), function () { return (I.ventes || []).filter(function (x) { return x.d.slice(0, n) === k && (mine || !sel || x.by === sel); }); }); });
        on('[data-sv]', function (b) { saleSheet((I.ventes || []).filter(function (v) { return v.id === b.dataset.sv; })[0]); });
      };
      setRef(per, key);
      a.sheet('<div class="wfn wfn-sh" id="wvBox">' + body() + '</div>', function (sh, close) {
        shEl = sh; box = sh.querySelector('#wvBox'); wv();
        if (a.onTop) a.onTop(sh, function () { draw(); }); /* une vente corrigée ou payée par-dessus : la liste se refait à la même hauteur (règle du Retour) */
        /* La flèche « Retour » de la fenêtre (posée par sheet() juste après) : un niveau à la fois, puis elle ferme. */
        setTimeout(function () { var bk = sh.querySelector('.sheet-back'); if (bk) bk.onclick = function () { if (!up()) close(); }; }, 0);
        /* Fenêtre fermée d'un coup (« Fermer », à côté) : les pas des niveaux encore ouverts sont rendus. */
        if (window.MutationObserver) { var mo = new MutationObserver(function () { if (!document.body.contains(sh)) { mo.disconnect(); free(); } }); mo.observe(document.body, { childList: true }); }
      });
    };
    /* Vendeurs choisis par le responsable : nom et numéro (ou Gmail), commission, Retirer.
       Gmail d'un vendeur inscrit avec son numéro (le propriétaire, 16/12/2026 : le code SMS n'arrivait plus chez Fatima, « inviter tout le monde avec l'adresse Gmail », v837) :
       il entre avec « Continuer avec Google », sans code SMS, et reste le même vendeur (mêmes ventes, même commission) : M = { numéro: Gmail }, gardé par le relais (s.mails). */
    var sellers = function () {
      var L = (I.sellers || []).slice(), R = JSON.parse(JSON.stringify(I.rates || {})), N = JSON.parse(JSON.stringify(I.names || {})), M = JSON.parse(JSON.stringify(I.mails || {})), T = JSON.parse(JSON.stringify(I.tels || {}));
      a.sheet('<h2>Vendeurs des tickets Wi-Fi</h2><div class="muted small">Ces personnes peuvent vendre des tickets dans le logiciel. Écrivez leur <b>adresse Gmail</b> (ou leur numéro de téléphone). Avec leur Gmail, ils entrent avec « Continuer avec Google », sans code SMS ; avec leur numéro, ils reçoivent un code par SMS. Ils ne voient que les Tickets Wi-Fi, avec leurs propres ventes. « Retirer » leur enlève l\'accès. « Commission » : le pourcentage qu\'il reçoit sur ses propres ventes de chaque mois (ex. 10).<br><b>Ils vendent aussi par WhatsApp</b> : ils écrivent au 76 260 07 92, par exemple « vente 1 semaine Moussa Diop espèces ». Leur numéro WhatsApp doit être ici.</div><div class="list" id="svL"></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap"><input class="input" id="svNm" placeholder="Nom du vendeur" autocomplete="off" style="flex:1 1 160px"><input class="input" id="svI" data-ctcname="svNm" placeholder="77 123 45 67 ou adresse Gmail" autocomplete="off" inputmode="tel"><button class="btn ghost" id="svA">Ajouter</button></div><button class="btn" id="svOk" style="margin-top:8px">Enregistrer</button>', function (sh, close) {
        var dr = function () { sh.querySelector('#svL').innerHTML = L.length ? L.map(function (e, i) { return '<div class="item" style="flex-wrap:wrap;gap:8px"><div class="grow" style="flex:1 1 100%"><input class="input" data-n="' + esc(e) + '" placeholder="Nom du vendeur" value="' + esc(N[e] || '') + '" autocomplete="off"><div class="small muted">' + esc(e) + '</div>' + (/^\+\d{8,15}$/.test(e) ? '<input class="input" data-m="' + esc(e) + '" type="email" inputmode="email" placeholder="Son adresse Gmail (pour entrer sans code SMS)" value="' + esc(M[e] || '') + '"  autocomplete="off" style="margin-top:6px">' : '<input class="input" data-t="' + esc(e) + '" type="tel" placeholder="Son numéro WhatsApp (pour vendre par WhatsApp)" value="' + esc(T[e] || '') + '" autocomplete="off" style="margin-top:6px">') + '</div><label class="small" style="display:flex;align-items:center;gap:6px;flex:1 1 100%">Commission <input class="input" data-r="' + esc(e) + '" inputmode="decimal" style="width:70px" value="' + (R[e] || '') + '"> %</label><div style="display:flex;gap:8px;flex-wrap:wrap;flex:1 1 100%">' + (/^\+\d{8,15}$/.test(e) ? '<button class="btn ghost" data-wl="' + esc(e) + '" style="flex:1 1 auto;white-space:normal">Envoyer le lien sur WhatsApp</button>' : '') + '<button class="btn ghost" data-x="' + i + '" style="flex:0 0 auto">Retirer</button></div></div>'; }).join('') : '<div class="empty">Personne pour l\'instant : vous seul vendez.</div>';
          [].forEach.call(sh.querySelectorAll('[data-x]'), function (b) { b.onclick = function () { L.splice(+b.dataset.x, 1); dr(); }; });
          /* Lien d'accès envoyé par le responsable lui-même, depuis son WhatsApp (wa.me : rien ne part sans lui). */
          [].forEach.call(sh.querySelectorAll('[data-wl]'), function (b) { b.onclick = function () { var e = b.dataset.wl, nm = (N[e] || '').trim(), loc = e.indexOf('+221') === 0 ? e.slice(4).replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4') : e;
            var gm = String(M[e] || '').trim(), t = 'Bonjour' + (nm ? ' ' + nm : '') + ',\nOuvre ce lien : https://tickets.saloumuniversservices-groupe.com\n' + (gm ? 'Touche « Continuer avec Google » et choisis ton compte ' + gm + ' (pas de code SMS).\nOu bien touche « Avec mon numéro de téléphone », écris ' + loc + ', puis le code reçu par SMS.' : 'Touche « Avec mon numéro de téléphone », écris ' + loc + ', puis le code reçu par SMS.') + '\nTu pourras vendre les tickets Wi-Fi et voir tes ventes.\nTu peux aussi vendre par WhatsApp : écris au 76 260 07 92, par exemple « vente 1 semaine Moussa Diop espèces ».';
            window.open('https://wa.me/' + e.replace(/\D/g, '') + '?text=' + encodeURIComponent(t), '_blank'); }; });
          [].forEach.call(sh.querySelectorAll('[data-n]'), function (n) { n.oninput = function () { N[n.dataset.n] = n.value; }; });
          [].forEach.call(sh.querySelectorAll('[data-t]'), function (n) { n.oninput = n.onchange = function () { T[n.dataset.t] = n.value; }; });
          [].forEach.call(sh.querySelectorAll('[data-m]'), function (n) { n.oninput = function () { M[n.dataset.m] = n.value.trim().toLowerCase(); }; });
          [].forEach.call(sh.querySelectorAll('[data-r]'), function (n) { n.oninput = function () { R[n.dataset.r] = +String(n.value).replace(',', '.') || 0; }; }); };
        dr();
        sh.querySelector('#svA').onclick = function () { var v = sh.querySelector('#svI').value.trim().toLowerCase().replace(/\s/g, ''); if (v.indexOf(String.fromCharCode(64)) < 0) { v = v.replace(/[^\d+]/g, '').replace(/^00/, '+'); if (/^\d{9}$/.test(v)) v = '+221' + v; else if (/^221\d{9}$/.test(v)) v = '+' + v; } if (v && L.indexOf(v) < 0) L.push(v); var nm = sh.querySelector('#svNm').value.trim(); if (v && nm) N[v] = nm; sh.querySelector('#svI').value = ''; sh.querySelector('#svNm').value = ''; dr(); };
        sh.querySelector('#svOk').onclick = function () {
          var bad = Object.keys(M).filter(function (e) { return M[e] && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(M[e]); })[0]; if (bad) return a.toast('Adresse Gmail pas valable : ' + M[bad]);
          call('/wf/sellers', { sellers: L, rates: R, names: N, mails: M, tels: T }).then(function (j) { I.tels = j.tels || {}; I.sellers = j.sellers || L; I.rates = j.rates || R; I.names = j.names || N; I.mails = j.mails || {}; var lost = Object.keys(M).filter(function (e) { return M[e] && L.indexOf(e) >= 0 && I.mails[e] !== M[e]; }); a.toast(lost.length ? 'Enregistré, sauf un Gmail déjà pris par un autre vendeur' : 'Vendeurs enregistrés'); close(); render(); }).catch(function () { a.toast('Enregistrement impossible'); });
        };
      });
    };

    var render = function () {
      if (me !== LIVE || !$('wnB')) { clearInterval(timer); if (me !== LIVE && $('wnB') && PING) PING(); return; }
      var due = (d.unpaid || []).filter(function (c) { return String(c.dueDate || '').slice(0, 10) && String(c.dueDate).slice(0, 10) <= dk(); }).length;
      var tl = $('wnTl'); if (tl) { tl.innerHTML = '<button type="button" class="wfn-ib" id="wnRf" aria-label="Actualiser">' + SV('M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7') + '</button><button type="button" class="wfn-ib" id="wnBl" aria-label="Créances à payer">' + SV('M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0') + (due ? '<em>' + due + '</em>' : '') + '</button>'; $('wnRf').onclick = function () { a.toast('Actualisation…'); load(); }; $('wnBl').onclick = function () { if (due) finance('debt'); else a.toast('Aucun crédit à payer aujourd\'hui'); }; }
      var tb = $('wnTb'); if (tb) { tb.innerHTML = I.boss ? (scr === 'console' ? '<button type="button" class="wfn-chip2" id="wnAid">Console grise ?</button>' : '') + '<button type="button" class="wfn-chip2' + (scr === 'console' ? ' on' : '') + '" id="wnCon">' + (scr === 'console' ? 'Vue simple' : 'Console complète') + '</button>' : (I.me ? '<small>Vendeur</small>' : ''); var cb = $('wnCon'); if (cb) cb.onclick = function () { var c = scr !== 'console'; try { localStorage.setItem('su_wf_vue2', c ? 'console' : 'simple'); } catch (e) {} go(c ? 'console' : 'home'); };
        /* L'aide « la console reste grise » ne prend plus le haut de l'écran : elle s'ouvre en touchant « Console grise ? ». */
        var ab = $('wnAid'); if (ab) ab.onclick = function () { var x = $('wnAide'); if (x) { x.classList.toggle('on'); conFit(); } }; }
      [].forEach.call(root.querySelectorAll('.wfn-nav [data-go]'), function (b) { b.onclick = function () { if (scr === 'console' && I.boss) { try { localStorage.setItem('su_wf_vue2', 'simple'); } catch (e) {} } go(b.dataset.go); }; });
      root.classList.toggle('wfn-con', scr === 'console'); fullFit();
      if (scr === 'console') {
        if (!$('wnFr')) {
          $('wnB').innerHTML = '<div class="wfn-note wfn-aide" id="wnAide"><span style="flex:1;min-width:200px">La console reste grise avec un petit dessin triste ? Il faut d\'abord vous connecter une fois (votre e-mail, puis le code reçu).</span><a class="wfn-btn or" href="' + CONSOLE + '" target="_blank" rel="noopener">Se connecter à la console</a><button type="button" class="wfn-btn" id="wnFrR">Recharger la console</button></div><iframe id="wnFr" class="wfn-fr" src="' + CONSOLE + '" title="Console Gestion Wi-Fi" allow="clipboard-write"></iframe>';
          var fr = $('wnFrR'); if (fr) fr.onclick = function () { $('wnFr').src = CONSOLE + '?t=' + Date.now(); conWatch(); };
          conFit(); setTimeout(conFit, 350); setTimeout(conFit, 1200); $('wnFr').onload = conFit; conWatch();
        }
        return;
      }
      if (scr === 'sale') { if (!$('wnC')) sale(); } else if (scr === 'tickets') { if (!$('wnQ')) tickets(); } else if (scr === 'clients') { if (!$('wnQ')) clients(); } else if (scr === 'account') account(); else home();
    };
    var load = function () { return call('/wf/info').then(function (j) {
      if (me !== LIVE) return; /* une autre page Wi-Fi a pris la place (changement d'écran, Retour) : celle-ci ne dessine plus rien */
      if (!j || !j.ok) { MEM = null; if ((a.S || {}).wifiOnly && window.SU_WIFI_OUT) { window.SU_WIFI_OUT(); return; } clearInterval(timer); deny(); return; }
      MEM = { k: KEY(), j: j, at: Date.now() };
      use(j);
    }).catch(function () { if (me !== LIVE) return; if (root.style.visibility === 'hidden') { if (root.parentNode) root.outerHTML = '<div class="card"><div class="empty">Connexion impossible. <button class="btn ghost" onclick="location.reload()">Réessayer</button></div></div>'; return; } if ($('wnB') && !I.me) $('wnB').innerHTML = '<div class="wfn-panel"><div class="wfn-sub">Connexion impossible. <button class="wfn-btn" id="wnRt">Réessayer</button></div></div>'; var r = $('wnRt'); if (r) r.onclick = load; }); };
    var use = function (j, first) {
      root.style.visibility = '';
      I = { st: j.st, q: j.q || [], seen: j.seen, boss: j.boss, me: j.me, sellers: j.sellers || [], rates: j.rates || {}, names: j.names || {}, mails: j.mails || {}, tels: j.tels || {}, ventes: j.ventes || [], vers: j.vers || [], rv: +j.rv || 0, fx: j.fx || [] };
      d = compute(j.data, j.st); d.seller = !!(j.data && j.data.seller);
      if (j.boss && !arg && !conDone) { conDone = 1; var pv = ''; try { pv = localStorage.getItem('su_wf_vue2') || ''; } catch (e) {} if (pv === 'console' && scr === 'home') { go('console'); return; } }
      /* La page ne bouge pas toute seule (demande du propriétaire, 12/12/2026 : « la page se déplace sans que je la touche ») : on ne redessine
         que si quelque chose a vraiment changé, et la hauteur où l'on se trouve est remise exactement après. */
      var st0 = j.st || {}, sig = JSON.stringify([(st0.active || []).map(function (x) { return x.u; }), st0.profiles, st0.users, I.q.map(function (x) { return x.id + x.st; }), I.ventes.length, I.ventes.filter(function (x) { return x.wok; }).length, I.ventes.filter(function (x) { return x.wno; }).length, I.ventes.reduce(function (t, x) { return t + (x.chg || []).length + (x.fch || []).length + (x.was || []).length; }, 0), I.rv >= 2, I.fx.map(function (x) { return x.id + x.st; }), j.data && j.data.at, I.sellers, I.rates, I.names, I.vers.map(function (x) { return x.id + x.st; })]);
      if (sig === lastSig && $('wnB') && $('wnB').firstChild) return; lastSig = sig;
      /* Au premier dessin d'un écran (first), rien à remettre : c'est route() qui place la page (en haut, ou là où on l'avait laissée au Retour). */
      var keep = [], el = first ? null : $('wnB'); while (el) { if (el.scrollTop) keep.push([el, el.scrollTop]); el = el.parentElement; } var wy = first ? 0 : window.scrollY;
      setTimeout(function () { keep.forEach(function (k) { k[0].scrollTop = k[1]; }); if (wy) window.scrollTo(0, wy); }, 0);
      /* Les listes ne se redessinent pas pendant qu'on cherche ou qu'on vend. */
      if (scr === 'tickets' || scr === 'clients') { if ($('wnQ') && document.activeElement !== $('wnQ')) { (scr === 'tickets' ? tickets : clients)(); } else if (!$('wnQ')) render(); } else if (scr === 'sale' && $('wnC') && !$('wnB').querySelector('[data-i]')) { var kc = $('wnC').value, kt = $('wnT').value, km = $('wnM').value; sale(); $('wnC').value = kc; $('wnT').value = kt; $('wnM').value = km; $('wnM').onchange(); } else if (scr !== 'sale' || !$('wnC')) render();
    };
    /* Un écran du Wi-Fi rouvert (changement d'écran, Retour) se dessine tout de suite avec la dernière réponse du relais (15 minutes au plus), puis se met à jour. */
    var warm = false; if (MEM && MEM.k === KEY() && Date.now() - MEM.at < 15 * 6e4) { try { use(MEM.j, true); warm = true; } catch (e) { warm = false; } }
    if (!warm) render();
    PING = load; load(); timer = setInterval(function () { if (me !== LIVE || !$('wnB')) { clearInterval(timer); return; } load(); }, 30000);
  };
})();
