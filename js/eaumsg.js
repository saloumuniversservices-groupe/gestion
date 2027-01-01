/* Gestion SU — messages des clients de l'eau (numéro 76 260 07 92), avec la même apparence et les mêmes gestes que la rubrique Messages
   (demande du propriétaire, 30/12/2026 : « je veux qu'il soit comme message dans la rubrique Messages », v1043).
   La liste des discussions, puis la discussion qui glisse ; ronds avec les initiales, bulles, jours, non lus, loupe, menu ⋮. Mêmes styles (.wa-…) que js/wamsg.js.
   Ouverte par « Messages des clients » de Robinets d'eau (js/prive.js), qui donne les clients : SU_EAUMSG.open({ people, fiche }).
   Seul le propriétaire de l'espace privé la voit : le relais garde ces messages à part (`eau-log/`), jamais dans Messages.
   Vocaux (v1049, puis exactement comme dans WhatsApp, v1050) : js/vocaux.js (SU_VOX), le même que dans Messages ; relais /wa/eau/media/<id> et /wa/eau/voice. ✓ envoyé, ✓✓ livré, ✓✓ bleu lu.
   « Reçu », dans la case du message (31/12/2026 : « à partir d'ici je dois pouvoir partager le reçu sans sortir d'ici », v1053) : ses reçus et ses paiements, le plus récent en haut ;
   on touche « Envoyer », la photo part dans la discussion. La page de l'eau donne la liste (recus) et fait l'envoi (envoyer). Les photos s'affichent toutes seules et s'agrandissent sur place.
   Téléphone : tout l'écran, et la touche Retour revient à la liste, puis à la page. Grand écran : colonne à droite, comme Messages. */
(function () {
  'use strict';
  var META = '16465894168'; /* le numéro de WhatsApp lui-même (ses annonces) : caché, comme dans Messages */
  var svg = function (p, w) { return '<svg viewBox="0 0 24 24" width="' + (w || 22) + '" height="' + (w || 22) + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var BACK = '<path d="M15 5l-7 7 7 7"/>';
  var DOTS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2.1"/><circle cx="12" cy="12" r="2.1"/><circle cx="12" cy="19" r="2.1"/></svg>';
  var PERS = svg('<circle cx="12" cy="8.5" r="3.6"/><path d="M4.5 20c1-3.6 4-5.4 7.5-5.4s6.5 1.8 7.5 5.4"/>', 24);
  var Z = 'Africa/Dakar', DAYF = new Intl.DateTimeFormat('fr-CA', { timeZone: Z }), HF = new Intl.DateTimeFormat('fr-FR', { timeZone: Z, hour: '2-digit', minute: '2-digit' }), LF = new Intl.DateTimeFormat('fr-FR', { timeZone: Z, day: 'numeric', month: 'long', year: 'numeric' });
  var hour = function (ms) { return HF.format(new Date(ms)); }, dayKey = function (ms) { return DAYF.format(new Date(ms)); };
  var dayLab = function (ms) { var k = dayKey(ms); return k === dayKey(Date.now()) ? 'Aujourd\'hui' : k === dayKey(Date.now() - 864e5) ? 'Hier' : LF.format(new Date(ms)); };
  var shortD = function (ms) { var k = dayKey(ms); return k === dayKey(Date.now()) ? hour(ms) : k === dayKey(Date.now() - 864e5) ? 'hier' : k.slice(8, 10) + '/' + k.slice(5, 7); };
  var KIND = { audio: 'Message vocal', image: 'Photo', video: 'Vidéo', document: 'Document', sticker: 'Autocollant', location: 'Position envoyée', contacts: 'Contact envoyé', reaction: 'Réaction' };
  var voir = function (l) { return !!l.media && (l.type === 'audio' || l.type === 'image'); };
  var kind = function (l) { return l.text || (KIND[l.type] ? KIND[l.type] + (l.me || voir(l) || l.type === 'reaction' ? '' : ' (ne peut pas encore être ouvert ici)') : 'Message'); };
  var V = window.SU_VOX, voc = function (l) { return l.type === 'audio' && !!(l.media || l.loc); }, PIC = svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 4 3 3-2 4 3"/>', 20);
  var RECU = svg('<path d="M6 3h12v18l-2.4-1.7-1.8 1.7-1.8-1.7-1.8 1.7-1.8-1.7L6 21z"/><path d="M9.3 8h5.4M9.3 12h5.4"/>', 20);
  var RANG = { sent: 1, delivered: 2, read: 3, played: 4, failed: 5 };
  /* Les vocaux qui partent d'ici : gardés et renvoyés par js/vocaux.js, même la messagerie fermée. */
  V.app('eau', {
    get: function (id) { return window.SU_CLIENTS.waRaw('/wa/eau/media/' + encodeURIComponent(id)); },
    send: function (k, son, cid) { return window.SU_CLIENTS.waRaw('/wa/eau/voice?to=' + encodeURIComponent(k) + '&cid=' + encodeURIComponent(cid), { method: 'POST', headers: { 'Content-Type': 'audio/ogg' }, body: son }); }
  });
  /* Ce que le relais rend → une discussion par numéro, du plus ancien au plus récent ; chaque message envoyé avec son état le plus avancé. */
  function chatsOf(ev) {
    var G = {}, E = {};
    (ev || []).forEach(function (e) { if (e.k === 'status' && e.id && (RANG[e.status] || 0) > (RANG[(E[e.id] || {}).status] || 0)) E[e.id] = e; });
    (ev || []).forEach(function (e) {
      var me = e.k === 'out', n = String((me ? e.to : e.from) || '').replace(/\D/g, ''); if (!n || n === META || e.k === 'status') return;
      var t = G[n] || (G[n] = { key: n, name: '', lines: [], lastIn: 0, last: 0, fail: false }), ms = (+e.t || 0) * 1000;
      var st = (me && E[e.id]) || {}; t.lines.push({ me: me, text: e.text || '', type: e.type, media: e.media || '', t: ms, by: e.by, fail: e.fail || (st.status === 'failed' ? st.err || 'refusé par WhatsApp' : ''), status: st.status || 'sent', lu: st.status === 'played' }); if (!me && e.name) t.name = e.name; if (!me && ms > t.lastIn) t.lastIn = ms;
    });
    return Object.keys(G).map(function (k) { var t = G[k]; t.lines.sort(function (x, y) { return x.t - y.t; }); var l = t.lines[t.lines.length - 1]; t.last = l.t; t.fail = !!(l.me && l.fail); return t; }).sort(function (x, y) { return y.last - x.last; });
  }
  var CLOSE = null, HOOK = false;

  function open(o) {
    if (CLOSE) CLOSE(true);
    var a = window.SU, esc = a.esc, C = window.SU_CLIENTS, OV = window.SU_OVER;
    var dock = !!(window.matchMedia && window.matchMedia('(min-width:1100px)').matches);
    var chats = null, failed = '', cur = '', lastKey = '', tab = 'tout', q = '', seOpen = false, drafts = {}, find = { on: false, q: '' }, closing = 0, ov = null, ovC = null, gone = false, OUV = {}, RUN = {}, KO = {}; /* OUV : les photos déjà ouvertes ; RUN : en cours ; KO : impossibles à ouvrir */
    var RC = null, ovR = null; /* la liste « Envoyer un reçu », ouverte au-dessus de la case : { k, busy } */
    var SEEN = {}; try { SEEN = JSON.parse(localStorage.getItem('su-eau-vu') || '{}') || {}; } catch (e) { SEEN = {}; }
    if (!SEEN._) SEEN._ = Date.now() - 864e5; /* 1re ouverture : les messages d'avant ne sont pas « non lus » */
    var saveSeen = function () { try { localStorage.setItem('su-eau-vu', JSON.stringify(SEEN)); } catch (e) {} };
    var pretty = function (k) { return C && C.prettyPhone ? C.prettyPhone(k) : '+' + k; };
    /* Les clients des robinets, par numéro : un même numéro peut avoir plusieurs robinets (ce qu'il doit s'additionne). */
    var people = function () { var P = {}; (o.people() || []).forEach(function (x) { var p = P[x.k]; if (!p) P[x.k] = { n: x.n, due: +x.due || 0, id: x.id, ids: [x.id] }; else if (p.ids.indexOf(x.id) < 0) { p.ids.push(x.id); p.due += +x.due || 0; } }); return P; };
    var root = document.createElement('div'); root.className = 'wa' + (dock ? ' dk' : ''); root.id = 'eauWa'; root.setAttribute('data-nogarde', ''); root.setAttribute('data-nolist', '');
    root.innerHTML = '<div class="wa-l"><div class="wa-top"><button type="button" class="wa-ib wa-exit" data-x="exit" aria-label="Retour" title="Retour">' + svg(BACK, 20) + '</button><img class="wa-logo" src="img/wa-profil-96.png" alt="" width="44" height="44"><div class="grow"><b>Messages de l\'eau</b></div>' +
      '<button type="button" class="wa-ib wa-sb" data-x="loupe" aria-label="Chercher un client ou un numéro" title="Chercher">' + a.I.search + '</button><button type="button" class="wa-ib" data-x="maj" aria-label="Actualiser" title="Actualiser">' + svg('<path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/>', 20) + '</button></div>' +
      '<div class="wa-se"><label class="search">' + a.I.search + '<input data-x="q" type="search" inputmode="search" enterkeyhint="search" placeholder="Chercher un client ou un numéro" autocomplete="off"></label></div><div class="wa-tabs" data-x="tabs"></div><div class="wa-list" data-x="list"></div></div><div class="wa-c" data-x="chat"></div>';
    document.body.appendChild(root); if (dock) document.body.classList.add('wa-dk');
    var $ = function (x) { return root.querySelector('[data-x="' + x + '"]'); };
    var L = $('list'), T = $('tabs'), K = $('chat'), Q = $('q');
    L.insertAdjacentHTML('beforebegin', V.bar('eau'));

    var ini = function (n) { var w = String(n || '').replace(/\(.*\)/, '').replace(/[^A-Za-zÀ-ÿ ]/g, ' ').trim().split(/\s+/).filter(Boolean); return w.length ? esc((w[0].charAt(0) + (w[1] ? w[1].charAt(0) : w[0].charAt(1) || '')).toUpperCase()) : PERS; };
    var avc = function (n) { var s = String(n || ''), h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997; return ' c' + (h % 6); };
    /* *mot* s'écrit en gras, comme dans WhatsApp. */
    var bold = function (t) { return esc(t).replace(/(^|[\s(])\*(\S(?:[^*\n]*\S)?)\*(?=$|[\s).,:;!?])/g, '$1<b>$2</b>'); };
    var tick = function (l) { return l.wait ? V.tick() : '<span class="wa-tk' + (l.status === 'read' || l.status === 'played' ? ' rd' : '') + '" title="' + ({ delivered: 'Livré', read: 'Lu', played: 'Écouté' }[l.status] || 'Envoyé') + '">' + (!l.status || l.status === 'sent' ? '✓' : '✓✓') + '</span>'; };
    var chatOf = function (k) { return (chats || []).filter(function (t) { return t.key === k; })[0] || { key: k, name: '', lines: [], lastIn: 0, last: 0 }; };
    var unread = function (t) { var s = Math.max(SEEN[t.key] || 0, SEEN._); return t.lines.filter(function (l) { return !l.me && l.t > s; }).length; };
    var match = function (k, n) { if (!q) return true; var s = (String(n || '') + ' ' + k + ' ' + pretty(k)).toLowerCase(); return s.indexOf(q) >= 0 || s.replace(/\s/g, '').indexOf(q.replace(/\s/g, '')) >= 0; };
    var see = function (k) { var t = chatOf(k); if (t.lastIn > (SEEN[k] || 0)) { SEEN[k] = t.lastIn; saveSeen(); } };

    var drawList = function () {
      if (gone) return; var P = people(), all = chats || [], nm = function (t) { return (P[t.key] && P[t.key].n) || t.name || pretty(t.key); };
      var nU = all.filter(function (t) { return unread(t) > 0; }).length, nF = all.filter(function (t) { return t.fail; }).length;
      var th = [['tout', 'Toutes'], ['nonlu', 'Non lues' + (nU ? ' ' + nU : '')], ['echec', 'Échecs' + (nF ? ' ' + nF : '')], ['sans', 'Sans discussion'], ['contacts', 'Contacts']].map(function (x) { return '<button type="button" data-noic class="chip' + (tab === x[0] ? ' on' : '') + '" data-t="' + x[0] + '">' + x[1] + '</button>'; }).join('');
      if (T._h !== th) { T._h = th; T.innerHTML = th; }
      var row = function (k, n, sub, right, badge, warn) { return '<button type="button" class="wa-it' + (k === cur ? ' sel' : '') + '" data-k="' + esc(k) + '"><span class="wa-av' + avc(n) + '">' + ini(n) + '</span><span class="wa-g"><b>' + esc(n) + '</b><span class="wa-p' + (warn ? ' bad' : '') + '">' + sub + '</span></span><span class="wa-r">' + esc(right || '') + (badge ? '<i>' + badge + '</i>' : '') + '</span></button>'; };
      var has = {}; all.forEach(function (t) { has[t.key] = 1; });
      var clients = function (onlyNew) { return Object.keys(P).filter(function (k) { return (!onlyNew || !has[k]) && match(k, P[k].n); }).sort(function (x, y) { return String(P[x].n).localeCompare(String(P[y].n), 'fr'); }).map(function (k) { return row(k, P[k].n, esc(pretty(k)) + (P[k].due > 0 ? ' · doit ' + a.fmt(P[k].due) + ' F' : '')); }); };
      var parts = [];
      if (failed) parts = ['<div class="empty">' + esc(failed) + '</div>'];
      else if (!chats) parts = ['<div class="empty">Chargement…</div>'];
      else if (tab === 'contacts' || tab === 'sans') { parts = clients(tab === 'sans'); if (!parts.length) parts = ['<div class="empty">' + (q ? 'Aucun client ne correspond.' : tab === 'sans' ? 'Tous les clients ont déjà une discussion.' : 'Aucun client avec un numéro de téléphone.') + '</div>']; }
      else {
        parts = all.filter(function (t) { return (tab !== 'nonlu' || unread(t) > 0) && (tab !== 'echec' || t.fail) && match(t.key, nm(t)); }).map(function (t) { var x = t.lines[t.lines.length - 1]; return row(t.key, nm(t), (x.me ? (x.fail ? 'Non parti · ' : tick(x) + ' ') : '') + (voc(x) ? V.list(x) : (x.type === 'image' ? '📷 ' : '') + bold(String(kind(x)).replace(/\s+/g, ' ').slice(0, 70))), shortD(t.last), unread(t), x.me && x.fail); });
        if (!parts.length) parts = ['<div class="empty">' + (q ? 'Aucune discussion ne correspond.' : tab === 'nonlu' ? 'Tout est lu.' : tab === 'echec' ? 'Aucun échec.' : 'Aucun message pour le moment.') + '</div>'];
        if (tab === 'tout') { var rest = clients(true); if (rest.length) parts = parts.concat(['<div class="wa-sep">Clients sans discussion · ' + rest.length + '</div>'], rest); }
      }
      var h = parts.join('') + '<div class="small muted" style="text-align:center;padding:14px 12px">🔒 Numéro de l\'eau 76 260 07 92. Vous seul voyez ces messages.</div>';
      if (L._h !== h) { var y = L.scrollTop; L._h = h; L.innerHTML = h; L.scrollTop = y; }
    };
    var applyFind = function () {
      var M = K.querySelector('.wa-m'), f = find.on ? find.q.trim().toLowerCase() : '', hits = [], n = K.querySelector('[data-x="fn"]'); if (!M) return hits;
      [].forEach.call(M.querySelectorAll('.wa-b'), function (b) { var ok = !!f && (b.textContent || '').toLowerCase().indexOf(f) >= 0; b.classList.toggle('hit', ok); b.classList.toggle('dim', !!f && !ok); if (ok) hits.push(b); });
      if (n) n.textContent = !f ? '' : hits.length ? hits.length + ' message' + (hits.length > 1 ? 's' : '') : 'Aucun message'; return hits;
    };
    var drawChat = function () {
      if (gone) return; root.classList.toggle('open', !!cur && !closing); if (!cur) { K.innerHTML = ''; K._h = ''; return; }
      if (V.rec('eau', cur) && K._k === cur) return; /* on parle au micro : rien ne bouge pendant ce temps */
      var P = people()[cur], t = chatOf(cur), n = (P && P.n) || t.name || pretty(cur), can = t.lastIn && Date.now() - t.lastIn < 23.5 * 3600e3, last = '', prev = null;
      var body = t.lines.map(function (l) {
        var d = dayLab(l.t), sep = d !== last ? '<div class="wa-day">' + esc(d) + '</div>' : ''; last = d; var nx = !sep && prev === l.me; prev = l.me;
        var w = !l.me ? '' : l.by === 'assistant' ? 'Assistant (IA)' : l.by === 'pont' ? 'Vous, depuis votre WhatsApp' : l.by === 'rappel' ? 'Rappel automatique' : '';
        return sep + '<div class="wa-b ' + (l.me ? 'out' : 'in') + (nx ? ' nx' : '') + (l.fail ? ' ko' : '') + '">' + (w ? '<div class="wa-w">' + w + '</div>' : '') +
          (voc(l) ? V.html(l, { app: 'eau', name: n, av: '<span class="wa-av' + avc(n) + '">' + ini(n) + '</span>' }) + (l.text ? '<div class="wa-x">' + bold(l.text) + '</div>' : '') : (voir(l) ? '<button type="button" class="wa-md" data-m="' + esc(l.media) + '">' + PIC + '<span>Voir la photo</span></button>' : l.me && l.type === 'document' ? '<div class="wa-w">Document PDF</div>' : '') + (l.text || !voir(l) ? '<div class="wa-x' + (l.text ? '' : ' it') + '">' + bold(kind(l)) + '</div>' : '')) +
          '<div class="wa-h">' + esc(hour(l.t)) + (l.me && !l.fail ? ' ' + tick(l) : '') + '</div>' + (l.loc && l.fail ? V.foot(l) : l.fail ? '<div class="wa-e">Non parti : ' + esc(l.fail) + '</div>' : '') + '</div>';
      }).join('') || '<div class="wa-day">Aucun message avec ce client pour le moment.</div>';
      var rs = o.recus ? o.recus(cur) : [], on = !!RC && RC.k === cur && rs.length > 0;
      var foot = can ? '<div class="wa-in' + (rs.length ? ' rc' : '') + '"><textarea class="input" data-x="tx" rows="1" maxlength="1000" placeholder="Écrire un message…"></textarea>' + (rs.length ? '<button type="button" class="wa-rc" data-x="rc" data-noic aria-label="Envoyer un reçu" title="Envoyer un reçu">' + RECU + '<span>Reçu</span></button>' : '') + '<button type="button" class="wa-send"></button></div>'
        : '<div class="wa-lock">' + (t.lastIn ? 'Ce client n\'a pas écrit depuis plus de 24 heures.' : 'Ce client n\'a pas encore écrit au numéro de l\'eau.') + ' WhatsApp ne permet de lui écrire que dans les 24 heures après son message. Appelez-le (menu ⋮), ou attendez qu\'il écrive.' + (rs.length ? ' Un reçu peut quand même partir.<button type="button" class="wa-rk" data-x="rc" data-noic>' + RECU + 'Envoyer un reçu</button>' : '') + '</div>';
      if (on) foot = '<div class="wa-rp"><div class="wa-rh"><b>Envoyer un reçu à ' + esc(n) + '</b><button type="button" class="btn sm ghost" data-x="rx" data-noic>Fermer</button></div><div class="wa-rl">' + rs.map(function (x) {
        return '<div class="wa-ri"><span class="grow"><b>' + esc(x.t) + ' · ' + (a.fmt(x.m) + ' F').replace(/\s/g, '\u00a0') + '</b><span>' + esc([x.qui, x.s, x.deja ? 'déjà envoyé' : ''].filter(Boolean).join(' · ')) + '</span></span><button type="button" class="btn sm' + (x.deja ? ' ghost' : '') + '" data-rc="' + esc(x.id) + '" data-noic' + (RC.busy ? ' disabled' : '') + '>' + (RC.busy === x.id ? 'Envoi…' : x.deja ? 'Renvoyer' : 'Envoyer') + '</button></div>';
      }).join('') + '</div></div>' + foot;
      var html = '<div class="wa-ch"><button type="button" class="wa-ib" id="waBk" data-x="bk" aria-label="Retour à la liste">' + svg(BACK) + '</button><span class="wa-av' + avc(n) + '">' + ini(n) + '</span><div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">' + esc(n) + '</b><div class="small muted">' + esc(pretty(cur)) + (P && P.due > 0 ? ' · doit ' + a.fmt(P.due) + ' F' : '') + '</div></div><button type="button" class="wa-ib wa-mn" data-x="mn" aria-label="Plus d\'options" aria-haspopup="true">' + DOTS + '</button></div>' + V.bar('eau') +
        (find.on ? '<div class="wa-find"><label class="search">' + a.I.search + '<input data-x="fq" type="search" inputmode="search" placeholder="Chercher dans la discussion" autocomplete="off"></label><span class="small muted" data-x="fn"></span><button type="button" class="btn sm ghost" data-x="fx">Fermer</button></div>' : '') + '<div class="wa-m">' + body + '</div>' + foot;
      if (K._h === cur + html) return; /* rien de nouveau : on ne touche à rien (ni la hauteur, ni ce qu'on écrit) */
      var M0 = K.querySelector('.wa-m'), same = !!M0 && K._k === cur, y = M0 ? M0.scrollTop : 0, end = !M0 || M0.scrollHeight - M0.scrollTop - M0.clientHeight < 60, ry = (K.querySelector('.wa-rl') || {}).scrollTop || 0, old = K.querySelector('[data-x="tx"]'), typing = !!old && document.activeElement === old;
      if (old && K._k) drafts[K._k] = old.value;
      K.innerHTML = html; K._h = cur + html; K._k = cur;
      [].forEach.call(K.querySelectorAll('.wa-md'), function (b) { var x = OUV[b.dataset.m]; if (x) b.replaceWith(x); }); V.paint(K);
      if (on) K.querySelector('.wa-rl').scrollTop = ry; [].forEach.call(K.querySelectorAll('.wa-md'), function (b) { if (RUN[b.dataset.m]) dit(b.dataset.m, 'Chargement…', true); else if (VUE && !KO[b.dataset.m]) VUE.observe(b); });
      var M = K.querySelector('.wa-m'), tx = K.querySelector('[data-x="tx"]'), fq = K.querySelector('[data-x="fq"]'); M.scrollTop = same && !end ? y : M.scrollHeight;
      if (tx) { tx.value = drafts[cur] || ''; V.composer(K.querySelector('.wa-in'), { app: 'eau', k: cur, name: n, text: send, start: function () { drafts[cur] = tx.value; }, end: function () { if (gone || !cur) return; K._h = ''; drawChat(); } }); var grow = function () { tx.parentNode.classList.toggle('ecrit', !!tx.value); tx.style.height = 'auto'; tx.style.height = Math.min(140, tx.scrollHeight) + 'px'; }; tx.oninput = function () { drafts[cur] = tx.value; grow(); }; grow(); if (typing) try { tx.focus({ preventScroll: true }); } catch (e) {} }
      if (fq) { fq.value = find.q; fq.oninput = function () { find.q = fq.value; var h = applyFind(); if (h.length) h[h.length - 1].scrollIntoView({ block: 'center' }); }; applyFind(); }
    };
    var send = function (b) {
      var k = cur, tx = K.querySelector('[data-x="tx"]'), txt = tx.value.trim(); if (!txt) return a.toast('Écrivez le message d\'abord'); b.disabled = true;
      C.waCall('/wa/eau/reply', { to: k, text: txt }).then(function () {
        drafts[k] = ''; var t = chatOf(k); t.lines.push({ me: true, text: txt, t: Date.now() }); t.last = Date.now(); t.fail = false; (chats || []).sort(function (x, y) { return y.last - x.last; });
        if (cur === k && !gone) { tx.value = ''; var M = K.querySelector('.wa-m'); M.scrollTop = M.scrollHeight; drawChat(); } drawList(); setTimeout(function () { load(true); }, 4000);
      }).catch(function (e) { b.disabled = false; a.toast('Non envoyé : ' + ((e && e.error) || 'refusé')); });
    };
    /* Les photos : chargées quand elles arrivent à l'écran (ou en touchant « Voir la photo »), gardées ouvertes ; on touche pour agrandir, sans sortir de la discussion (v1053). */
    var btn = function (m) { return K.querySelector('.wa-md[data-m="' + m + '"]'); }, dit = function (m, t, off) { var b = btn(m); if (b) { b.disabled = !!off; b.querySelector('span').textContent = t; } };
    var ouvre = function (m) {
      dit(m, 'Chargement…', true); if (RUN[m]) return; RUN[m] = 1;
      C.waRaw('/wa/eau/media/' + encodeURIComponent(m)).then(function (r) { if (!r.ok) throw r; return r.blob(); }).then(function (bl) {
        var u = URL.createObjectURL(bl), n = document.createElement('img'), b = btn(m), M = K.querySelector('.wa-m'), end = !!M && M.scrollHeight - M.scrollTop - M.clientHeight < 60; n.className = 'wa-im'; n.alt = 'Photo envoyée dans la discussion';
        n.onload = function () { if (end && M.isConnected) M.scrollTop = M.scrollHeight; }; n.onclick = function () { a.sheet('<h2>Photo</h2><img class="ph-big" src="' + u + '" alt="Photo envoyée dans la discussion">', function () {}); };
        n.src = u; OUV[m] = n; delete RUN[m]; if (b) b.replaceWith(n);
      }).catch(function (e) { delete RUN[m]; KO[m] = 1; dit(m, e && e.status === 404 ? 'Plus disponible' : 'Impossible à ouvrir, réessayez'); });
    };
    var VUE = window.IntersectionObserver ? new IntersectionObserver(function (l) { l.forEach(function (x) { if (x.isIntersecting && !gone) { VUE.unobserve(x.target); if (x.target.isConnected) ouvre(x.target.dataset.m); } }); }) : null;
    /* « Reçu » : la liste s'ouvre au-dessus de la case (le Retour la referme) ; « Envoyer » : la photo part à ce client, puis se voit dans la discussion. */
    var openRc = function () { if (RC) return shutRc(); if (document.activeElement && K.contains(document.activeElement)) document.activeElement.blur(); RC = { k: cur, busy: '' }; if (!dock && OV) ovR = OV.open(function () { ovR = null; RC = null; drawChat(); }); drawChat(); };
    var shutRc = function () { if (!RC) return; RC = null; var h = ovR; ovR = null; if (h && OV) OV.done(h); drawChat(); };
    var partage = function (id) {
      if (!RC || RC.busy) return; var k = cur, t = chatOf(k), mine = RC; RC.busy = id; drawChat();
      o.envoyer(k, id, !!t.lastIn && Date.now() - t.lastIn < 23.5 * 3600e3).then(function (r) {
        if (gone) return a.toast('Reçu envoyé'); var c = chatOf(k); if (!chats) chats = []; if (chats.indexOf(c) < 0) chats.push(c);
        c.lines.push({ me: true, text: r.text, type: r.media ? 'image' : 'document', media: r.media, t: Date.now(), status: 'sent' }); c.last = Date.now(); c.fail = false; chats.sort(function (x, y) { return y.last - x.last; });
        if (RC === mine) shutRc(); else if (cur === k) drawChat(); if (cur === k) { var M = K.querySelector('.wa-m'); if (M) M.scrollTop = M.scrollHeight; } drawList(); a.toast(r.media ? 'Reçu envoyé en photo' : 'Reçu envoyé en PDF'); setTimeout(function () { load(true); }, 4000);
      }).catch(function (e) { mine.busy = ''; a.toast(e && e.http ? 'Non envoyé : refusé par WhatsApp, réessayez' : 'Non envoyé : vérifiez la connexion, puis réessayez'); if (gone) return; if (cur === k) drawChat(); load(true); });
    };
    /* Un vocal part, est parti, ou n'a pas pu partir : la discussion et la liste le montrent tout de suite. */
    V.src.eau.chg = function (x) { if (gone || !chats) return; chats = V.mix('eau', chats); if (cur === x.k && !closing) { drawChat(); if (x.st === 'wait' && x.tour < 2) { var M = K.querySelector('.wa-m'); if (M) M.scrollTop = M.scrollHeight; } } drawList(); if (x.st === 'sent') setTimeout(function () { load(true); }, 4000); };
    /* Ouvrir et fermer une discussion : elle glisse. Sur téléphone, un pas d'historique chacune (SU_OVER) : le Retour revient à la liste, puis à la page. */
    var openChat = function (k) { clearTimeout(closing); closing = 0; find = { on: false, q: '' }; if (!cur && !dock && OV) ovC = OV.open(function () { ovC = null; shutChat(); }); cur = lastKey = k; see(k); drawChat(); drawList(); };
    var shutChat = function () { if (!cur || closing) return; shutRc(); var h = ovC; ovC = null; if (h && OV) OV.done(h); root.classList.remove('open'); closing = setTimeout(function () { closing = 0; var x = K.querySelector('[data-x="tx"]'); if (x) drafts[cur] = x.value; cur = ''; K._k = ''; drawChat(); drawList(); }, 230); };
    var shut = function (noBack) {
      if (gone) return; gone = true; CLOSE = null; V.src.eau.chg = null; clearInterval(iv); clearTimeout(closing); window.removeEventListener('keydown', key, true); window.removeEventListener('hashchange', nav);
      if (VUE) VUE.disconnect(); root.remove(); if (dock && !document.getElementById('waDockBox')) document.body.classList.remove('wa-dk');
      var h = [ovR, ovC, ov]; ovR = ovC = ov = null; RC = null; if (!noBack && OV) h.forEach(function (x) { if (x) OV.done(x); });
    };
    var key = function (e) { if (e.key !== 'Escape' || document.querySelector('.sheet-bg')) return; e.stopPropagation(); if (RC) shutRc(); else if (cur) shutChat(); else shut(); };
    var nav = function () { if (!/^#\/prive/.test(location.hash)) shut(true); }; /* une autre page s'ouvre : la messagerie privée se ferme */
    if (!dock && OV) ov = OV.open(function () { ov = null; shut(); });
    CLOSE = shut; window.addEventListener('keydown', key, true); window.addEventListener('hashchange', nav);
    if (!HOOK && window.firebase && window.firebase.auth) { HOOK = true; window.firebase.auth().onAuthStateChanged(function (u) { if (!u && CLOSE) CLOSE(true); }); }

    var load = function (quiet) {
      if (gone) return; if (!quiet) { failed = ''; chats = null; drawList(); }
      C.waCall('/wa/eau/log').then(function (r) { if (gone) return; failed = ''; chats = V.mix('eau', chatsOf(r && r.ev)); if (cur && !closing) { see(cur); drawChat(); } drawList(); })
        .catch(function () { if (gone || quiet) return; failed = 'Impossible de lire les messages pour le moment. Vérifiez la connexion puis touchez Actualiser.'; drawList(); });
    };
    var seSync = function () { root.classList.toggle('se', seOpen || !!q); };
    Q.oninput = function () { q = this.value.trim().toLowerCase(); drawList(); seSync(); };
    var menu = function () {
      var h = K.querySelector('.wa-ch'), P = people()[cur], k = cur; if (!h || h.querySelector('.wa-menu')) return;
      var m = document.createElement('div'), off = function (ev) { if (!m.contains(ev.target)) { bye(); if (ev.target.closest && ev.target.closest('[data-x="mn"]')) ev.stopPropagation(); } }, bye = function () { m.remove(); document.removeEventListener('click', off, true); };
      var add = function (label, f) { var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-noic', ''); b.setAttribute('role', 'menuitem'); b.textContent = label; b.onclick = function () { bye(); f(); }; m.appendChild(b); };
      m.className = 'wa-menu'; m.setAttribute('role', 'menu');
      if (P) add('Fiche et compte du client', function () { o.fiche(P.id); });
      add('Appeler', function () { location.href = 'tel:+' + k; }); add('Chercher dans la discussion', function () { find = { on: true, q: '' }; drawChat(); var i = K.querySelector('[data-x="fq"]'); if (i) i.focus(); });
      h.appendChild(m); setTimeout(function () { document.addEventListener('click', off, true); }, 0);
    };
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || !root.contains(b)) return; var x = b.getAttribute('data-x');
      if (b.dataset.k) return openChat(b.dataset.k); if (b.dataset.t) { tab = b.dataset.t; L.scrollTop = 0; return drawList(); }
      if (x === 'exit') shut(); else if (x === 'bk') shutChat(); else if (x === 'maj') load(); else if (b.dataset.m) ouvre(b.dataset.m); else if (x === 'rc') openRc(); else if (x === 'rx') shutRc(); else if (b.dataset.rc) partage(b.dataset.rc); else if (x === 'mn') menu();
      else if (x === 'fx') { find = { on: false, q: '' }; drawChat(); }
      else if (x === 'loupe') { seOpen = !root.classList.contains('se'); if (!seOpen) { Q.value = ''; q = ''; drawList(); } seSync(); if (seOpen) Q.focus(); }
    });
    /* Le geste du doigt, comme dans Messages : vers la droite dans une discussion, on revient à la liste (elle suit le doigt) ; vers la gauche sur la liste, on rouvre la dernière. */
    (function () {
      var x0 = 0, y0 = 0, dx = 0, t0 = 0, w = 1, ok = false, hz = null, was = false, put = function (v) { root.querySelector('.wa-l').style.transform = v; K.style.transform = v; };
      root.addEventListener('touchstart', function (e) { e.stopPropagation(); ok = e.touches.length === 1 && !closing && !e.target.closest('textarea,input,.wa-tabs,.wa-menu,.wa-in,.wa-rp,.wv-w'); x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; t0 = Date.now(); w = root.clientWidth || 1; hz = null; was = !!cur; }, { passive: true });
      root.addEventListener('touchmove', function (e) { e.stopPropagation(); if (!ok) return; dx = e.touches[0].clientX - x0; var dy = e.touches[0].clientY - y0; if (hz === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) { hz = Math.abs(dx) > Math.abs(dy) * 1.4; if (!hz) ok = false; } if (!hz || !was) return; root.classList.add('drag'); put('translateX(' + (-w + Math.max(0, Math.min(w, dx))) + 'px)'); }, { passive: true });
      root.addEventListener('touchend', function (e) { e.stopPropagation(); if (!ok || !hz) { ok = false; return; } ok = false; root.classList.remove('drag'); put(''); if (Math.abs(dx) > w * 0.3 || Math.abs(dx) > 40 && Date.now() - t0 < 300) { if (was && dx > 0) shutChat(); else if (!was && dx < 0 && lastKey) openChat(lastKey); } }, { passive: true });
      root.addEventListener('touchcancel', function () { ok = false; root.classList.remove('drag'); put(''); }, { passive: true });
    })();
    /* Clavier du téléphone ouvert : la messagerie se serre juste au-dessus (l'en-tête et la case d'écriture restent visibles). */
    (function () {
      var vv = window.visualViewport; if (!vv || dock) return;
      var fit = function () {
        if (gone) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); return; }
        if (!((vv.scale || 1) < 1.05 && window.innerHeight - vv.height > 80)) { if (root.style.height) { root.style.height = ''; root.style.top = ''; root.style.bottom = ''; } return; }
        var M = K.querySelector('.wa-m'), end = M && M.scrollHeight - M.scrollTop - M.clientHeight < 80; root.style.top = Math.round(vv.offsetTop) + 'px'; root.style.bottom = 'auto'; root.style.height = Math.round(vv.height) + 'px'; if (end) M.scrollTop = M.scrollHeight;
      };
      vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    })();
    /* Les nouveaux messages arrivent tout seuls. */
    var iv = setInterval(function () { if (!document.hidden) load(true); }, 30000);
    load();
  }
  window.SU_EAUMSG = { open: open, chats: chatsOf };
})();
