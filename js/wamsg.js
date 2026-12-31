/* Messages WhatsApp : la messagerie du numéro de l'entreprise, rangée comme une application de discussion.
   À gauche la liste des discussions et les contacts ; à droite la discussion, avec ce que le client a écrit,
   ce que l'entreprise a envoyé (réponses, rappels, rendez-vous) et l'état de chaque message (envoyé, livré, lu, échec).
   Les messages viennent de Meta, et le relais les garde tous (rangés par mois).
   Accès : le gérant, et ceux qu'il a autorisés un par un (case dans la fiche de l'équipe). Les autres membres du personnel peuvent écrire
   au numéro depuis leur propre WhatsApp, comme un client, mais ils n'entrent pas dans cette page. Les inconnus : le gérant seul. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  /* Le micro (partagé avec js/eaumsg.js, v1049) : la case d'écriture devient « Annuler, 0:05, Parlez…, Envoyer » ; 2 minutes au plus. Le son est mis au format que WhatsApp demande.
     o.send(son) rend la réponse du relais ; o.ok(j) = parti ; o.end(parti) = fini, dans tous les cas (la page se redessine). */
  function vocal(box, o) {
    var a = A(), fini = false, end = function (ok) { if (fini) return; fini = true; o.end(!!ok); };
    var lib = window.Recorder ? Promise.resolve() : new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/opus-recorder.min.js'; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); });
    lib.then(function () {
      if (!window.Recorder || !window.Recorder.isRecordingSupported()) { a.toast('Ce navigateur ne permet pas d\'enregistrer la voix'); return end(); }
      var rec = new window.Recorder({ encoderPath: 'js/vendor/encoderWorker.min.js', numberOfChannels: 1, encoderSampleRate: 24000, encoderBitRate: 24000, encoderApplication: 2048, streamPages: false }), t0 = 0, iv = 0, go = false;
      var stop = function (ok) { clearInterval(iv); try { rec.close(); } catch (e) {} end(ok); };
      rec.ondataavailable = function (buf) {
        if (!go) return stop();
        var st = box.isConnected ? box.querySelector('#wvT') : null; if (st) st.textContent = 'Envoi…';
        o.send(new Blob([buf], { type: 'audio/ogg' })).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { j.status = r.status; throw j; } return j; }); }).then(function (j) { o.ok(j); stop(true); })
          .catch(function (e) { stop(); a.toast(e && e.status === 403 ? 'Vous n\'avez pas le droit de répondre' : e && +e.code === 131047 ? 'Plus de 24 heures : WhatsApp refuse d\'envoyer ce message.' : 'Vocal non envoyé : ' + ((e && e.error) || 'erreur')); });
      };
      rec.start().then(function () {
        t0 = Date.now();
        box.innerHTML = '<button class="btn ghost" id="wvNo">Annuler</button><div class="wa-rec"><i></i><b id="wvT">0:00</b><span class="small muted">Parlez…</span></div><button class="wa-send" id="wvGo" aria-label="Envoyer le message vocal"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M3 20v-6l10-2-10-2V4l19 8z"/></svg></button>';
        var fin = function (ok) { if (ok && Date.now() - t0 < 1000) { a.toast('Message trop court'); ok = false; } go = ok; clearInterval(iv); try { rec.stop(); } catch (e) { stop(); } };
        box.querySelector('#wvNo').onclick = function () { fin(false); }; box.querySelector('#wvGo').onclick = function () { this.disabled = true; fin(true); };
        iv = setInterval(function () { var s = Math.floor((Date.now() - t0) / 1000), n = box.isConnected ? box.querySelector('#wvT') : null; if (!n) return fin(false); n.textContent = Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); if (s >= 120) fin(true); }, 500);
      }).catch(function () { end(); a.toast('Le micro est refusé. Autorisez le micro pour ce site, puis réessayez.'); });
    }).catch(function () { end(); a.toast('Impossible de préparer le micro. Vérifiez la connexion.'); });
  }
  window.SU_VOCAL = vocal;
  /* Le gérant, et seulement les personnes qu'il a autorisées une par une dans l'équipe. Sans cette autorisation, le personnel n'a pas le droit
     d'écrire aux clients de l'entreprise ni de lire leurs messages. */
  /* Assistant WhatsApp (IA) : le gérant l'allume, l'éteint, et choisit à qui il répond (essai : quelques numéros ; ou tous les clients). */
  function aiSheet() {
    var a = A(), esc = a.esc, O = ((window.SU_OPTS || {}).ai) || {}, mode = O.mode === 'tous' ? 'tous' : 'test';
    var nums = (O.test && O.test.length ? O.test : ['76 260 07 92', '77 728 16 99']).join(', '), days = O.days && O.days.length ? O.days.map(Number) : [1, 2, 3, 4, 5, 6];
    a.sheet('<h2>Assistant WhatsApp</h2>' +
      '<div class="card" id="aiCr" style="padding:10px 12px" hidden><b>Crédit Claude</b><div class="small muted" id="aiCrT">Lecture…</div><div class="row" style="gap:8px;align-items:center;margin-top:8px"><input class="input" id="aiCrV" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Nouveau solde en $" style="flex:1"><button type="button" class="btn sm ghost" id="aiCrGo">J\'ai racheté</button></div><div class="small muted">Après un achat de crédit chez Claude, écrivez ici le solde affiché sur la page Facturation.</div></div>' +
      '<div class="note" style="display:block">Il répond tout seul aux clients sur le numéro de l\'entreprise, et il répond <b>toujours</b> aux questions d\'information : où en est leur véhicule, leurs rendez-vous, ce qui reste à payer, l\'adresse. Il ne promet jamais de prix, de remise, de devis ou de délai : dans ces cas il prévient le client (« Mandiaye MBOW vous répond dans l\'heure ») et Mandiaye MBOW reçoit <b>une seule alerte</b>, avec un résumé et une réponse proposée. Abdoulaye MBOW n\'est prévenu que si personne n\'a répondu après 30 minutes, ou si c\'est urgent (client fâché, montant contesté). En dehors des heures d\'ouverture, aucune alerte : elles partent à l\'ouverture. Il prévient aussi le client à chaque étape de la réparation, au bon moment. Quand quelqu\'un de l\'équipe répond lui-même, il se tait 30 minutes sur cette discussion.</div>' +
'<label class="field" style="flex-direction:row;align-items:center;gap:10px"><input type="checkbox" id="aiOn"' + (O.on ? ' checked' : '') + ' style="width:22px;height:22px"><b>Assistant allumé</b></label>' +
      '<div class="field"><span>À qui il répond</span><div class="seg" id="aiM"><button type="button" data-m="test"' + (mode === 'test' ? ' class="on"' : '') + '>Essai : ces numéros seulement</button><button type="button" data-m="tous"' + (mode === 'tous' ? ' class="on"' : '') + '>Tous les clients</button></div></div>' +
      '<label class="field" id="aiTB"' + (mode === 'tous' ? ' hidden' : '') + '><span>Numéros pour l\'essai (séparés par des virgules)</span><input class="input" id="aiT" value="' + esc(nums) + '"></label>' +
      '<div class="field"><span>Heures d\'ouverture (heure de Dakar)</span><div class="row" style="gap:8px;align-items:center">De <input class="input" id="aiO" type="number" min="0" max="23" value="' + (O.open != null ? +O.open : 8) + '" style="width:76px"> h à <input class="input" id="aiC" type="number" min="1" max="24" value="' + (O.close != null ? +O.close : 19) + '" style="width:76px"> h</div></div>' +
      '<div class="field"><span>Jours d\'ouverture</span><div class="seg" id="aiD">' + ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'].map(function (d, i) { return '<button type="button" data-d="' + i + '"' + (days.indexOf(i) >= 0 ? ' class="on"' : '') + '>' + d + '</button>'; }).join('') + '</div></div>' +
      '<label class="field"><span>Consignes pour l\'assistant (en mots simples, une par ligne)</span><textarea class="input" id="aiR" rows="4" maxlength="1500" placeholder="Exemple : toujours saluer le client par son nom.">' + esc(O.rules || '') + '</textarea></label>' +
      '<div class="note">Il apprend aussi tout seul de vos réponses : chaque message que l\'équipe envoie à un client lui sert d\'exemple pour parler comme vous.</div>' +
      '<button class="btn full" id="aiGo">Enregistrer</button>',
      function (el, close) {
        /* Le crédit Claude estimé par le relais (propriétaires seulement) : ce qui reste, et à peu près combien de réponses. */
        var crShow = function (r) { var box = el.querySelector('#aiCr'); if (!box) return; box.hidden = false; el.querySelector('#aiCrT').textContent = r && r.connu ? 'Il reste environ ' + String(r.reste).replace('.', ',') + ' $, soit à peu près ' + a.fmt(r.reponses) + ' réponses de l\'assistant. (Estimation : ' + String(r.depense).replace('.', ',') + ' $ dépensés depuis le dernier solde noté.)' : 'Solde pas encore noté. Écrivez ci-dessous le solde affiché chez Claude.'; };
        if (window.SU_CLIENTS && window.SU_CLIENTS.waCall) window.SU_CLIENTS.waCall('/wa/setup/credit').then(crShow, function () {});
        el.querySelector('#aiCrGo').onclick = function () { var v = +el.querySelector('#aiCrV').value; if (!(v >= 0) || el.querySelector('#aiCrV').value === '') return a.toast('Écrivez le solde en dollars'); var bt = this; bt.disabled = true; window.SU_CLIENTS.waCall('/wa/setup/credit', { solde: v }).then(function (r) { bt.disabled = false; el.querySelector('#aiCrV').value = ''; crShow(r); a.toast('Solde noté'); if (a.log) a.log('parametres', a.myName() + ' a noté le crédit Claude : ' + v + ' $'); }, function () { bt.disabled = false; a.toast('Le solde n\'a pas pu être noté'); }); };
        el.querySelector('#aiM').onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b) return; mode = b.dataset.m; this.querySelectorAll('[data-m]').forEach(function (x) { x.classList.toggle('on', x === b); }); el.querySelector('#aiTB').hidden = mode === 'tous'; };
        el.querySelector('#aiD').onclick = function (e) { var b = e.target.closest('[data-d]'); if (b) b.classList.toggle('on'); };
        el.querySelector('#aiGo').onclick = function aiSave() {
          var op = Math.round(+el.querySelector('#aiO').value), cl = Math.round(+el.querySelector('#aiC').value), dd = [].map.call(el.querySelectorAll('#aiD .on'), function (x) { return +x.dataset.d; });
          if (!(op >= 0 && cl <= 24 && op < cl)) return a.toast('Heures d\'ouverture : l\'heure de fin doit être après l\'heure de début');
          if (!dd.length) return a.toast('Choisissez au moins un jour d\'ouverture');
          var on = el.querySelector('#aiOn').checked, test = el.querySelector('#aiT').value.split(/[,;\n]+/).map(function (x) { var d = x.replace(/\D/g, ''); return d.length === 9 ? '221' + d : d; }).filter(function (d) { return /^\d{11,15}$/.test(d); });
          if (on && mode === 'test' && !test.length) return a.toast('Écrivez au moins un numéro pour l\'essai');
          if (on && mode === 'tous' && !aiSave.ok) { var me = this; a.ask('L\'assistant va répondre à TOUS les clients qui écrivent au numéro de l\'entreprise. Continuer ?', 'Continuer').then(function (ok) { if (ok) { aiSave.ok = 1; aiSave.call(me); } }); return; } aiSave.ok = 0;
          var btn = this; btn.disabled = true;
          a.db.collection('settings').doc('options').set({ ai: { on: on, mode: mode, test: test, open: op, close: cl, days: dd, rules: el.querySelector('#aiR').value.trim().slice(0, 1500), by: a.S.email, at: Date.now() } }, { merge: true }).then(function () {
            a.log('parametres', a.myName() + (on ? ' a allumé l\'assistant WhatsApp (' + (mode === 'tous' ? 'tous les clients' : 'essai : ' + test.length + ' numéro(s)') + ')' : ' a éteint l\'assistant WhatsApp'));
            a.toast(on ? 'Assistant allumé' : 'Assistant éteint'); close();
          }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function allowed() { var a = A(); return !!a.S.manager || !!(a.S.staff && a.S.staff.waReply); }
  var RANK = { sent: 1, delivered: 2, read: 3, failed: 4 };
  var LABEL = { sent: ['Envoyé', 'grey'], delivered: ['Livré', ''], read: ['Lu', ''], failed: ['Échec', 'auto'] };
  /* Raison d'un échec, en français simple (codes de Meta). */
  function why(err) {
    var e = (err || [])[0] || {}, c = +e.code || 0;
    if (c === 131026) return 'ce numéro n\'a pas WhatsApp, ou ne peut pas recevoir ce message';
    if (c === 131049) return 'Meta limite les messages vers ce client pour le moment, réessayer un autre jour';
    if (c === 131042) return 'problème de paiement chez Meta (carte)';
    if (c === 131048 || c === 131056 || c === 130429) return 'trop de messages envoyés d\'un coup, réessayer plus tard';
    if (c === 131047) return 'le client n\'a pas écrit depuis plus de 24 heures';
    if (c === 131051 || c === 131053) return 'type de message refusé par WhatsApp';
    if (c === 131031) return 'le compte WhatsApp de l\'entreprise est bloqué chez Meta';
    return String(e.title || e.msg || 'refusé par WhatsApp') + (c ? ' (code ' + c + ')' : '');
  }
  function when(ms) {
    var d = new Date(ms), day = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }), t = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit' }).format(d);
    var k = day.format(d), today = day.format(new Date()), yest = day.format(new Date(Date.now() - 864e5));
    return (k === today ? 'aujourd\'hui' : k === yest ? 'hier' : k.slice(8, 10) + '/' + k.slice(5, 7)) + ' ' + t;
  }
  /* Range les rapports : un message par identifiant, avec son état le plus avancé ; et les réponses reçues. */
  /* Un message reçu sans texte (rangé avant v555) : on dit au moins ce que c'est. Photo, vocal et document gardent leur touche « Voir » / « Écouter ». */
  var TYPN = { button: 'Réponse rapide', interactive: 'Réponse rapide', reaction: 'Réaction', location: 'Position envoyée', contacts: 'Contact envoyé', sticker: 'Autocollant', video: 'Vidéo', order: 'Commande', unsupported: 'Message que WhatsApp ne transmet pas', unknown: 'Message que WhatsApp ne transmet pas' };
  function sort(items) {
    var out = {}, inc = [], sent = {}, seen = {}, asks = {}, askDone = {};
    (items || []).forEach(function (it) {
      (it.ev || []).forEach(function (e) {
        if (e.k === 'status' && e.id) {
          var m = out[e.id] || (out[e.id] = { id: e.id, to: e.to, status: '', t: 0, first: 0, err: null });
          var ms = (e.t ? e.t * 1000 : it.at) || 0;
          if (!m.first || ms < m.first) m.first = ms;
          if ((RANK[e.status] || 0) > (RANK[m.status] || 0)) { m.status = e.status; m.t = ms; if (e.status === 'failed') m.err = e.err; }
        } else if (e.k === 'msg' && e.id && !seen[e.id] && String(e.from) !== '16465894168') { /* pas les messages de WhatsApp lui-même */
          seen[e.id] = 1; inc.push({ from: e.from, name: e.name, text: e.text || TYPN[e.type] || '', type: e.type, media: e.media, t: (e.t ? e.t * 1000 : it.at) || 0 });
        } else if (e.k === 'ask' && e.id) { asks[e.id] = e;
        } else if (e.k === 'askdone' && e.id) { askDone[e.id] = 1;
        } else if (e.k === 'out' && e.id && !sent[e.id]) {
          sent[e.id] = { id: e.id, to: e.to, text: e.text, by: e.by, tpl: e.tpl, type: e.type, media: e.media, fail: e.fail, t: (e.t ? e.t * 1000 : it.at) || 0 };
        }
      });
    });
    var msgs = Object.keys(out).map(function (k) { return out[k]; }).filter(function (m) { return m.status && !sent[m.id]; }).sort(function (x, y) { return y.first - x.first; });
    inc.sort(function (x, y) { return y.t - x.t; });
    /* Discussions : par client, ce qu'il a écrit et ce que l'entreprise a répondu, du plus ancien au plus récent. */
    var th = {};
    inc.forEach(function (r) { var k = String(r.from); (th[k] || (th[k] = { key: k, name: '', lines: [], lastIn: 0 })).lines.push({ me: false, text: r.text, type: r.type, t: r.t }); if (r.name) th[k].name = r.name; if (r.t > th[k].lastIn) th[k].lastIn = r.t; });
    Object.keys(sent).forEach(function (id) { var o = sent[id], k = String(o.to); if (!th[k]) return; th[k].lines.push({ me: true, text: o.text, by: o.by, t: o.t, status: (out[id] || {}).status || (o.fail ? 'failed' : 'sent'), err: (out[id] || {}).err || (o.fail ? [{ code: 0, title: o.fail, msg: o.fail }] : null) }); });
    var threads = Object.keys(th).map(function (k) { th[k].lines.sort(function (x, y) { return x.t - y.t; }); return th[k]; }).sort(function (x, y) { return y.lastIn - x.lastIn; });
    /* Toutes les discussions, comme dans une messagerie : par numéro, ce qui est reçu et tout ce qui est parti (réponses, rappels, rendez-vous). */
    var all = {}, T2 = function (k) { return all[k] || (all[k] = { key: k, name: '', lines: [], lastIn: 0, last: 0, fail: false }); };
    inc.forEach(function (r) { var t = T2(String(r.from)); t.lines.push({ me: false, text: r.text, type: r.type, media: r.media, t: r.t }); if (r.name) t.name = r.name; if (r.t > t.lastIn) t.lastIn = r.t; });
    Object.keys(sent).forEach(function (id) { var o = sent[id], st = out[id] || {}; T2(String(o.to)).lines.push({ me: true, text: o.text, by: o.by, tpl: o.tpl, type: o.type, media: o.media, t: o.t, status: st.status || (o.fail ? 'failed' : 'sent'), err: st.err || (o.fail ? [{ code: 0, title: o.fail, msg: o.fail }] : null) }); }); /* un envoi refusé par Meta est noté avec « fail » : il s'affiche comme un échec */
    Object.keys(out).forEach(function (id) { var m = out[id]; if (sent[id] || !m.status || !m.to) return; T2(String(m.to)).lines.push({ me: true, text: '', tpl: 'ancien', t: m.first, status: m.status, err: m.err }); });
    var chats = Object.keys(all).map(function (k) { var t = all[k]; t.lines.sort(function (x, y) { return x.t - y.t; }); var l = t.lines[t.lines.length - 1]; t.last = l ? l.t : 0; t.fail = !!(l && l.me && l.status === 'failed'); return t; }).sort(function (x, y) { return y.last - x.last; });
    /* Demandes de l'équipe (« Prévenir le client ») en attente : Meta n'avait pas encore accepté le message. */
    var pend = Object.keys(asks).filter(function (k) { return !askDone[k]; }).map(function (k) { return asks[k]; }).sort(function (x, y) { return (y.t || 0) - (x.t || 0); });
    return { msgs: msgs, inc: inc, threads: threads, chats: chats, asks: pend };
  }
  window.SU_WAMSG = { sort: sort, why: why, allowed: allowed };

  var WA_NONE = '<div class="wa-none"><svg viewBox="0 0 64 64" width="84" height="84" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M54 30a21 21 0 0 1-31 18.5L10 52l4-11.5A21 21 0 1 1 54 30z"/><path d="M23 27h18M23 34h11"/></svg><b>Messages de l\'entreprise</b><span>Choisissez une discussion dans la liste pour lire et répondre.</span></div>';
  /* Sur un grand écran d'ordinateur, WhatsApp s'ouvre à droite, étroit comme un téléphone posé à côté du logiciel (choix du propriétaire, 05/12/2026) :
     il reste ouvert pendant qu'on travaille dans les autres pages, jusqu'à ce qu'on le ferme ; le logiciel reprend alors tout l'écran.
     Il vit dans #waDockBox, en dehors de la page, pour ne pas être effacé quand on change de page.
     Sur téléphone et petit écran, il prend tout l'écran. Le mode d'utilisation est le même partout (celui du téléphone). */
  function wide() { return !!(window.matchMedia && window.matchMedia('(min-width:1100px)').matches); }
  function dockBox() { return document.getElementById('waDockBox'); }
  function dockClose() {
    var b = dockBox(); if (b) b.remove();
    document.body.classList.remove('wa-dk', 'wa-fold');
    var lay = document.getElementById('lay'), f = false; try { f = localStorage.getItem('su_fold') === '1'; } catch (e) {}
    if (lay) lay.classList.toggle('fold', f);
    /* WhatsApp fermé : tout revient à zéro (discussion, recherche, filtre de date, document). */
    try { sessionStorage.removeItem('su_wa_dock'); sessionStorage.removeItem('su_df_wamsg'); } catch (e) {}
  }
  var authHook = false;
  window.SU_VIEWS.wamsg = function () {
    var a = A();
    if (allowed() && wide()) {
      if (!document.getElementById('waRoot') || !dockBox()) view(true);
      /* Sur grand écran, « Messages » n'est plus une page à part : on rend la place à la page d'avant (ou au tableau de bord). */
      if (a.S.nav > 1) history.back(); else location.replace('#/accueil');
      return;
    }
    view(false);
  };
  /* Un lien vers les messages (menu, fiche du client) ouvre WhatsApp à côté, sans quitter la page où l'on travaille. */
  document.addEventListener('click', function (e) {
    var l = e.target && e.target.closest ? e.target.closest('a[href="#/wamsg"]') : null;
    if (!l || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || !window.SU || !window.SU.S || !wide() || !allowed()) return;
    e.preventDefault();
    if (!document.getElementById('waRoot') || !dockBox()) view(true);
  }, true);
  /* Après un rechargement (mise à jour du logiciel), WhatsApp se rouvre à côté s'il était ouvert. */
  (function () {
    var on = false; try { on = sessionStorage.getItem('su_wa_dock') === '1'; } catch (e) {} if (!on) return;
    var n = 0, iv = setInterval(function () {
      if (++n > 240) return clearInterval(iv);
      if (!window.SU || !window.SU.S || !window.SU_CLIENTS || !document.getElementById('lay')) return;
      clearInterval(iv); if (wide() && allowed() && !document.getElementById('waRoot')) view(true);
    }, 500);
  })();
  function view(dock) {
    var a = A(), esc = a.esc, C = window.SU_CLIENTS;
    if (!allowed()) { a.shell('clients', '<div class="card"><div class="empty">Cette page est réservée au gérant et aux personnes qu\'il a autorisées.</div></div>'); return; }
    var html0 = ('<div class="wa' + (dock ? ' dk' : '') + '" id="waRoot"><div class="wa-l"><div class="wa-top"><button class="wa-ib wa-exit" id="waExit" title="Retour au logiciel" aria-label="Retour au logiciel"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><img class="wa-logo" src="img/wa-profil-96.png" alt="" width="44" height="44"><div class="grow"><b>Messages<span class="wa-tw"> WhatsApp</span></b><div class="small">Numéro de l\'entreprise · tous les messages</div></div><button class="wa-ib wa-sb" id="waSb" title="Chercher" aria-label="Chercher un client ou un numéro">' + a.I.search + '</button><button class="wa-ib" id="wmR" title="Actualiser" aria-label="Actualiser"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.5L3 21l1.9-5.4A8.4 8.4 0 1 1 21 11.5z"/><path d="M8 11h8M8 14h5"/></svg></button>' + (a.S.manager ? '<button class="wa-ib wa-ai" id="wmAI" title="Assistant WhatsApp" aria-label="Assistant WhatsApp">IA</button>' : '') + '</div>' +
      '<div id="waK"></div>' +
      '<div id="waAsk"></div>' + '<div class="wa-se"><label class="search">' + a.I.search + '<input id="waQ" type="search" inputmode="search" enterkeyhint="search" placeholder="Chercher un client ou un numéro" autocomplete="off"></label></div><div class="wa-tabs" id="waT"></div><div class="wa-list" id="waL"><div class="empty">Chargement…</div></div></div>' +
      '<div class="wa-c" id="waC">' + WA_NONE + '</div><div class="wa-doc" id="waDoc" hidden></div></div>');
    if (dock) {
      var bx = dockBox(); if (bx) bx.remove();
      bx = document.createElement('div'); bx.id = 'waDockBox'; bx.innerHTML = html0; document.body.appendChild(bx);
      document.body.classList.add('wa-dk');
      /* Écran pas très large : le menu du logiciel se plie pour laisser de la place aux pages (il se déplie quand on touche une rubrique). */
      if (window.innerWidth < 1700) { document.body.classList.add('wa-fold'); var ly = document.getElementById('lay'); if (ly) ly.classList.add('fold'); }
      try { sessionStorage.setItem('su_wa_dock', '1'); } catch (e) {}
      /* Si on se déconnecte, WhatsApp se ferme avec le logiciel. */
      if (!authHook && window.firebase && firebase.auth) { authHook = true; firebase.auth().onAuthStateChanged(function (u) { if (!u) dockClose(); }); }
    } else { if (dockBox()) dockClose(); a.shell('clients', html0); }
    /* Une seule ouverture vivante à la fois : si on ferme WhatsApp puis qu'on le rouvre, l'ancienne ouverture s'arrête pour de bon.
       Sans cela, les deux dessinaient chacune leur tour dans la même liste, et l'écran bougeait tout seul (corrigé le 05/12/2026). */
    var myRoot = document.getElementById('waRoot'), alive = function () { return !!myRoot && myRoot.isConnected && document.getElementById('waRoot') === myRoot; };
    { var ex = document.getElementById('waExit'); if (ex) { if (dock) { ex.title = 'Fermer WhatsApp'; ex.setAttribute('aria-label', 'Fermer WhatsApp'); } ex.onclick = function () { if (dock) return dockClose(); try { sessionStorage.removeItem('su_df_wamsg'); } catch (e) {} if (a.S.nav > 1) history.back(); else location.hash = '#/accueil'; }; } }
    var names = {}, data = null, failed = '', canReply = allowed(), canSend = !!a.S.manager;
    var tab = 'tout', shown = 150, cur = '', q = '', dues = {}, drafts = {}, unk = {}, blocked = {};
    /* Inconnus : ceux qui écrivent sans être clients, ni du personnel, et à qui l'entreprise n'a pas écrit en premier. Le gérant seul les voit. */
    var SEEN = {}; try { SEEN = JSON.parse(localStorage.getItem('su-wa-vu') || '{}') || {}; } catch (e) { SEEN = {}; }
    var saveSeen = function () { try { localStorage.setItem('su-wa-vu', JSON.stringify(SEEN)); } catch (e) {} };
    var nameOf = function (k, alt) { var c = names[k]; return (c && c.name) || alt || C.prettyPhone(k); };
    var PERS = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M4.5 20c1-3.6 4-5.4 7.5-5.4s6.5 1.8 7.5 5.4"/></svg>';
    /* Le rond : les initiales du client ; un petit bonhomme quand on ne connaît que son numéro. Déjà prêt à afficher. */
    var ini = function (n) { var w = String(n || '').replace(/[^A-Za-zÀ-ÿ ]/g, ' ').trim().split(/\s+/).filter(Boolean); return w.length ? esc((w[0].charAt(0) + (w[1] ? w[1].charAt(0) : w[0].charAt(1) || '')).toUpperCase()) : PERS; };
    /* La couleur du rond : toujours la même pour un même nom (6 teintes douces), comme dans les applications de messagerie. */
    var avc = function (n) { var s = String(n || ''), h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997; return ' c' + (h % 6); };
    /* Un seul mode d'utilisation partout, celui du téléphone : la liste, puis la discussion qui glisse. NARROW : vrai petit écran (clavier du téléphone). */
    var MOB = function () { return true; }, NARROW = function () { return !!(window.matchMedia && window.matchMedia('(max-width:860px)').matches); };
    var chatOf = function (k) { var l = (data ? data.chats : []).filter(function (t) { return t.key === k; })[0]; return l || { key: k, name: '', lines: [], lastIn: 0, last: 0 }; };
    var unread = function (t) { var s = SEEN[t.key] || 0; return t.lines.filter(function (l) { return !l.me && l.t > s; }).length; };
    var tick = function (l) { return l.status === 'failed' ? '' : '<span class="wa-tk' + (l.status === 'read' ? ' rd' : '') + '" title="' + (LABEL[l.status] || ['Envoyé'])[0] + '">' + (l.status === 'sent' ? '✓' : '✓✓') + '</span>'; };
    var kind = function (l) { return l.text ? l.text : l.type === 'audio' ? 'Message vocal' : l.type === 'image' ? 'Photo' : l.me ? (l.tpl === 'ancien' ? 'Message de l\'entreprise (rappel ou rendez-vous)' : 'Message de l\'entreprise') : (l.type === 'video' ? 'Une vidéo' : l.type === 'document' ? 'Un document' : l.type === 'sticker' ? 'Un autocollant' : 'Un message') + ' (ne peut pas encore être ouvert ici)'; };
    /* Un vocal ou une photo : un bouton ; le son ou l'image est chargé seulement quand on appuie. */
    var mediaBtn = function (l) { return l.media && (l.type === 'audio' || l.type === 'image') ? '<button class="wa-md" data-m="' + esc(l.media) + '" data-ty="' + l.type + '">' + (l.type === 'audio' ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg><span>Écouter le message vocal</span>' : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 4 3 3-2 4 3"/></svg><span>Voir la photo</span>') + '</button>' + (l.type === 'image' && !l.me && A().cgBlob ? '<button class="wa-md wa-cg" data-cg="' + esc(l.media) + '"><span>🪪 Lire la carte grise</span></button>' : '') : ''; };
    var who = function (l) { return l.tpl === 'rappel' ? 'Rappel de solde' + (l.by === 'auto' ? ' automatique' : '') : l.tpl === 'rdv' ? 'Rendez-vous' : l.tpl === 'ancien' ? '' : l.by === 'assistant' ? 'Assistant (IA)' : l.by ? String(l.by).split('@')[0] : ''; };
    var hour = function (ms) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)); };
    var dayKey = function (ms) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(ms)); };
    var dayLab = function (ms) { var k = dayKey(ms); return k === dayKey(Date.now()) ? 'Aujourd\'hui' : k === dayKey(Date.now() - 864e5) ? 'Hier' : new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ms)); };
    var short = function (ms) { var k = dayKey(ms); return k === dayKey(Date.now()) ? hour(ms) : k === dayKey(Date.now() - 864e5) ? 'hier' : k.slice(8, 10) + '/' + k.slice(5, 7); };
    var QR = null, match = function (k, n) { if (!q || QR) return true; var s = (String(n || '') + ' ' + k + ' ' + C.prettyPhone(k)).toLowerCase(); return s.indexOf(q) > -1 || s.replace(/\s/g, '').indexOf(q.replace(/\s/g, '')) > -1; };

    /* Demandes de l'équipe : le gérant les fait partir d'un geste, ou les envoie de son téléphone, puis les marque faites. */
    var drawAsks = function () {
      var box = document.getElementById('waAsk'); if (!box || !alive()) return;
      var l = (data && a.S.manager) ? data.asks : [];
      box.innerHTML = l.length ? '<button class="wa-askb" id="waAskB"><b>' + l.length + '</b> demande' + (l.length > 1 ? 's' : '') + ' de l\'équipe à faire partir</button>' : '';
      var b = document.getElementById('waAskB'); if (b) b.onclick = askSheet;
    };
    var askSheet = function () {
      var W = ((window.SU_OPTS || {}).wa || {});
      a.sheet('<h2>Demandes de l\'équipe</h2><div class="note">Ces messages n\'ont pas pu partir tout seuls (Meta n\'avait pas encore accepté le texte). Essayez « Envoyer », ou envoyez-les de votre téléphone puis marquez-les faits.</div><div id="akL"></div>', function (sh, close) {
        var paint = function () {
          var l = data ? data.asks : [], L = sh.querySelector('#akL');
          if (!l.length) { close(); drawAsks(); return; }
          L.innerHTML = l.map(function (x) {
            var what = x.kind === 'doc' ? 'Envoyer « ' + esc(x.title || 'document') + ' »' : 'Véhicule prêt : ' + esc(x.plate || '');
            return '<div class="card pad stack" style="gap:6px;margin-top:10px"><div><b>' + esc(nameOf(x.to, x.name)) + '</b> <span class="small muted">' + esc(C.prettyPhone(x.to)) + '</span></div><div>' + what + '</div><div class="small muted">Demandé par ' + esc(x.byName || String(x.by || '').split('@')[0]) + ' · ' + esc(when((x.t || 0) * 1000)) + '</div>' +
              '<div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm" data-ag="' + esc(x.id) + '">Envoyer</button>' + (x.media ? '<button class="btn sm ghost" data-ad="' + esc(x.media) + '">Voir le document</button>' : '') + '<a class="btn sm ghost" target="_blank" rel="noopener" href="https://wa.me/' + esc(x.to) + '?text=' + encodeURIComponent(x.text || '') + '">De mon WhatsApp</a><button class="btn sm ghost" data-ak="' + esc(x.id) + '">Marquer fait</button></div></div>';
          }).join('');
          var drop = function (id) { data.asks = data.asks.filter(function (y) { return y.id !== id; }); paint(); drawAsks(); };
          [].forEach.call(L.querySelectorAll('[data-ag]'), function (b) { b.onclick = function () { b.disabled = true; C.waCall('/wa/notify', { ask: b.dataset.ag, phoneId: W.phoneId }).then(function () { a.toast('Message envoyé au client'); drop(b.dataset.ag); setTimeout(function () { load(true); }, 3000); }).catch(function (e) { b.disabled = false; a.toast('Pas encore possible : ' + ((e && e.error) || 'erreur') + '. Envoyez-le de votre WhatsApp.'); }); }; });
          [].forEach.call(L.querySelectorAll('[data-ak]'), function (b) { b.onclick = function () { b.disabled = true; C.waCall('/wa/notify', { ask: b.dataset.ak, done: true }).then(function () { drop(b.dataset.ak); }).catch(function () { b.disabled = false; a.toast('Refusé'); }); }; });
          [].forEach.call(L.querySelectorAll('[data-ad]'), function (b) { b.onclick = function () { b.disabled = true; C.waRaw('/wa/media/' + encodeURIComponent(b.dataset.ad)).then(function (r) { if (!r.ok) throw r; return r.blob(); }).then(function (bl) { b.disabled = false; var u = URL.createObjectURL(bl); window.open(u, '_blank'); }).catch(function () { b.disabled = false; a.toast('Document plus disponible'); }); }; });
        };
        paint();
      });
    };
    var drawList = function () {
      var T = document.getElementById('waT'), L = document.getElementById('waL'); if (!T || !L || !alive()) return;
      var every = data ? data.chats : [], chats = every.filter(function (t) { return !unk[t.key]; }), strangers = every.filter(function (t) { return unk[t.key]; }), nU = chats.filter(function (t) { return unread(t) > 0; }).length, nF = chats.filter(function (t) { return t.fail; }).length, nI = strangers.filter(function (t) { return unread(t) > 0 && !blocked[t.key]; }).length;
      if (tab === 'inconnus' && !a.S.manager) tab = 'tout';
      var th = [['tout', 'Toutes'], ['nonlu', 'Non lues' + (nU ? ' ' + nU : '')], ['echec', 'Échecs' + (nF ? ' ' + nF : '')], ['sans', 'Sans discussion'], ['contacts', 'Contacts']].concat(a.S.manager ? [['inconnus', 'Inconnus' + (nI ? ' ' + nI : '')]] : []).map(function (x) { return '<button class="chip' + (tab === x[0] ? ' on' : '') + '" data-t="' + x[0] + '">' + x[1] + '</button>'; }).join(''); if (T._h !== th) { T._h = th; T.innerHTML = th; }
      if (failed) { L._h = ''; L.innerHTML = '<div class="empty">' + esc(failed) + '</div>'; return; }
      if (!data) { L._h = ''; L.innerHTML = '<div class="empty">Chargement…</div>'; return; }
      var row = function (k, n, sub, right, badge, warn) { return '<button class="wa-it' + (k === cur ? ' sel' : '') + '" data-k="' + esc(k) + '"><span class="wa-av' + avc(n) + '">' + ini(n) + '</span><span class="wa-g"><b>' + esc(n) + '</b><span class="wa-p' + (warn ? ' bad' : '') + '">' + sub + '</span></span><span class="wa-r">' + esc(right || '') + (badge ? '<i>' + badge + '</i>' : '') + '</span></button>'; };
      /* Tous les clients s'affichent (demande du propriétaire, 04/12/2026) : d'abord les discussions, puis les clients sans discussion.
         Filtres : Toutes, Non lues, Échecs, Sans discussion, Contacts, Inconnus. Les longues listes s'affichent par morceaux (Afficher plus). */
      var withChat = {}; every.forEach(function (t) { withChat[t.key] = 1; });
      var clientRows = function (onlyNew) {
        var cl = Object.keys(names).filter(function (k) { return /^\d{11,15}$/.test(k) && (!onlyNew || !withChat[k]) && match(k, names[k].name); }).sort(function (x, y) { return String(names[x].name || '').localeCompare(String(names[y].name || ''), 'fr'); });
        return cl.map(function (k) { return row(k, names[k].name || C.prettyPhone(k), esc(C.prettyPhone(k)) + (dues[k] ? ' · doit ' + a.fmt(dues[k]) + ' F' : ''), '', 0); });
      };
      var parts = [];
      if (tab === 'contacts' || tab === 'sans') {
        parts = clientRows(tab === 'sans');
        if (!parts.length) parts = ['<div class="empty">' + (q ? 'Aucun client ne correspond.' : tab === 'sans' ? 'Tous les clients ont déjà une discussion.' : 'Aucun client avec un numéro de téléphone.') + '</div>'];
      } else {
        var dOk = window.SU_FIND && window.SU_FIND.dateOk, l = (tab === 'inconnus' ? strangers : chats).filter(function (t) { return (!dOk || dOk('wamsg', t.lines.map(function (x) { return x.t; }), QR)) && (tab !== 'nonlu' || unread(t) > 0) && (tab !== 'echec' || t.fail) && match(t.key, nameOf(t.key, t.name)); });
        parts = l.map(function (t) { var x = t.lines[t.lines.length - 1] || {}, u = unread(t); return row(t.key, nameOf(t.key, t.name), (blocked[t.key] ? 'Bloqué · ' : '') + (x.me ? (x.status === 'failed' ? 'Non parti · ' : tick(x) + ' ') : '') + esc(String(kind(x)).replace(/\s+/g, ' ').slice(0, 70)), short(t.last), u, x.me && x.status === 'failed'); });
        if (!l.length) parts = ['<div class="empty">' + (q ? 'Aucune discussion ne correspond.' : tab === 'nonlu' ? 'Tout est lu.' : tab === 'echec' ? 'Aucun échec.' : tab === 'inconnus' ? 'Aucun inconnu n\'a écrit.' : 'Aucun message pour le moment.') + '</div>'];
        if (tab === 'tout') { var rest = clientRows(true); if (rest.length) parts = parts.concat(['<div class="wa-sep">Clients sans discussion · ' + rest.length + '</div>'], rest); }
      }
      var html = parts.slice(0, shown).join('') + (parts.length > shown ? '<button type="button" class="btn ghost full" id="moreBtn">Afficher plus (' + (parts.length - shown) + ')</button>' : '');
      if (L._h === html) return; L._h = html;
      L.innerHTML = html;
    };
    var aiW = {};
    /* Chercher dans la discussion ouverte : les bulles trouvées sont entourées, les autres pâlissent, et on va à la dernière trouvée. */
    var find = { on: false, q: '' };
    var applyFind = function () {
      var el = document.getElementById('waC'), M = el && el.querySelector('#waM'); if (!M) return [];
      var q = find.on ? find.q.trim().toLowerCase() : '', hits = [], nEl = el.querySelector('#waFn');
      [].forEach.call(M.querySelectorAll('.wa-b'), function (b) { var ok = !!q && (b.textContent || '').toLowerCase().indexOf(q) >= 0; b.classList.toggle('hit', ok); b.classList.toggle('dim', !!q && !ok); if (ok) hits.push(b); });
      if (nEl) nEl.textContent = !q ? '' : hits.length ? hits.length + ' message' + (hits.length > 1 ? 's' : '') : 'Aucun message';
      return hits;
    };
    var drawChat = function (keep) {
      var el = document.getElementById('waC'), root = document.getElementById('waRoot'); if (!el || !alive()) return;
      root.classList.toggle('open', !!cur && !closing);
      if (!cur) { if (el.dataset.k || el.dataset.sig || !el.querySelector('.wa-none')) { el.innerHTML = WA_NONE; delete el.dataset.k; delete el.dataset.sig; } return; }
      if (REC && REC === cur && el.dataset.k === cur) return;
      var old = el.querySelector('#waTx'), wasTyping = !!old && document.activeElement === old; if (old) drafts[cur] = old.value;
      var oldF = el.querySelector('#waFq'), wasFind = !!oldF && document.activeElement === oldF; if (el.dataset.k && el.dataset.k !== cur) find = { on: false, q: '' };
      var T = chatOf(cur), n = nameOf(cur, T.name), known = !!names[cur], open = T.lastIn && Date.now() - T.lastIn < 24 * 3600e3, due = dues[cur] || 0, last = '', prev = null;
      var body = T.lines.map(function (l) {
        var d = dayLab(l.t), sep = d !== last ? '<div class="wa-day">' + esc(d) + '</div>' : ''; last = d;
        var w = l.me ? who(l) : '', nx = !sep && prev === !!l.me; prev = !!l.me;
        return sep + '<div class="wa-b ' + (l.me ? 'out' : 'in') + (nx ? ' nx' : '') + (l.me && l.status === 'failed' ? ' ko' : '') + '">' + (w ? '<div class="wa-w">' + esc(w) + '</div>' : '') + mediaBtn(l) + (mediaBtn(l) && !l.text ? '' : '<div class="wa-x' + (l.text ? '' : ' it') + '">' + esc(kind(l)) + '</div>') + '<div class="wa-h">' + esc(hour(l.t)) + (l.me ? ' ' + tick(l) : '') + '</div>' + (l.me && l.status === 'failed' ? '<div class="wa-e">Non parti : ' + esc(why(l.err)) + '</div>' : '') + '</div>';
      }).join('') || '<div class="wa-day">Aucun message avec ce client pour le moment.</div>';
      var quick = (known ? '<a class="chip" href="#/clients/' + encodeURIComponent(cur) + '">Fiche du client</a>' : '') + (canSend && due > 0 && /^221\d{9}$/.test(cur) ? '<button class="chip" id="waRem">Rappel de solde</button>' : '') + (known && /^221\d{9}$/.test(cur) ? '<button class="chip" id="waSt" title="Voir le relevé de compte en PDF ; le bouton WhatsApp de l\'aperçu l\'envoie au client">Relevé de compte</button>' : '') + (a.can(['atelier']) ? '<a class="chip" href="#/atelier/rdv">Rendez-vous</a>' : '') + '<a class="chip" href="tel:+' + esc(cur.replace(/\D/g, '')) + '">Appeler</a>';
      var foot = '<div class="wa-q">' + quick + '</div>' + (!canReply ? '<div class="wa-lock">Vous pouvez lire les messages. Seul le gérant et les personnes qu\'il a choisies peuvent répondre.</div>'
        : open ? '<div class="wa-sg" id="waSg" hidden></div><div class="wa-in" id="waIn"><textarea class="input" id="waTx" rows="1" maxlength="1000" placeholder="Écrire un message…"></textarea><button class="wa-send alt" id="waMic" aria-label="Enregistrer un message vocal" title="Message vocal"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg></button><button class="wa-send" id="waGo" aria-label="Envoyer"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M3 20v-6l10-2-10-2V4l19 8z"/></svg></button></div>'
        : '<div class="wa-lock">' + (T.lastIn ? 'Ce client n\'a pas écrit depuis plus de 24 heures.' : 'Ce client n\'a pas encore écrit à l\'entreprise.') + ' WhatsApp permet seulement de lui envoyer un message déjà accepté par Meta (rappel de solde, rendez-vous). Dès qu\'il répond, vous pourrez lui écrire librement pendant 24 heures.</div>');
      /* La discussion ne redescend plus toute seule (demande du propriétaire, 04/12/2026) : à chaque actualisation (toutes les quelques secondes),
         si rien n'a changé on ne touche à rien ; si un message arrive, on garde l'endroit où on lit, et on ne descend en bas que si on y était déjà. */
      var M0 = el.querySelector('#waM'), same = !!M0 && el.dataset.k === cur, top0 = M0 ? M0.scrollTop : 0, atEnd = !M0 || M0.scrollHeight - M0.scrollTop - M0.clientHeight < 60;
      var html = '<div class="wa-ch"><button class="wa-ib" id="waBk" aria-label="Retour à la liste"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><span class="wa-av' + avc(n) + '">' + ini(n) + '</span><div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">' + esc(n) + '</b><div class="small muted">' + esc(C.prettyPhone(cur)) + (due ? ' · doit ' + a.fmt(due) + ' F' : '') + '</div></div><button class="wa-ib" id="waFd" title="Chercher dans la discussion" aria-label="Chercher dans la discussion">' + a.I.search + '</button><button class="wa-ib wa-mn" id="waMn" title="Plus d\'options" aria-label="Plus d\'options" aria-haspopup="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2.1"/><circle cx="12" cy="12" r="2.1"/><circle cx="12" cy="19" r="2.1"/></svg></button></div>' + (find.on ? '<div class="wa-find"><label class="search">' + a.I.search + '<input id="waFq" type="search" inputmode="search" placeholder="Chercher dans la discussion" autocomplete="off"></label><span class="small muted" id="waFn"></span><button type="button" class="btn sm ghost" id="waFx">Fermer</button></div>' : '') + (unk[cur] && a.S.manager ? '<div class="wa-unk"><div>' + (blocked[cur] ? 'Ce numéro est bloqué : il ne peut plus écrire à l\'entreprise.' : 'Ce numéro n\'est pas un client enregistré. Vous seul voyez ses messages.') + '</div><div class="row" style="gap:6px;flex-wrap:wrap">' + (blocked[cur] ? '<button class="btn sm ghost" id="waUb">Débloquer</button>' : '<button class="btn sm" id="waReg">Enregistrer comme client</button><button class="btn sm danger" id="waBl">Bloquer</button>') + '</div></div>' : '') + '<div class="wa-m" id="waM">' + body + '</div>' + foot;
      if (same && el.dataset.sig === html) return;
      el.innerHTML = html; el.dataset.sig = html; el.dataset.k = cur;
      /* Le petit menu ⋮ (téléphone et ordinateur) : les boutons du bas (fiche, rappel, relevé, rendez-vous, appeler) et la recherche y sont rangés, pour laisser toute la place aux messages. */
      { var mn = el.querySelector('#waMn'); if (mn) mn.onclick = function () {
          var h = el.querySelector('.wa-ch'); if (!h || h.querySelector('.wa-menu')) return;
          var m = document.createElement('div'), shut = function () { m.remove(); document.removeEventListener('click', off, true); },
            off = function (ev) { if (m.contains(ev.target)) return; shut(); if (ev.target.closest && ev.target.closest('#waMn')) ev.stopPropagation(); },
            add = function (label, fn) { var b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = label; b.onclick = function () { shut(); fn(); }; m.appendChild(b); };
          m.className = 'wa-menu'; m.setAttribute('role', 'menu');
          [].forEach.call(el.querySelectorAll('.wa-q .chip'), function (c, i) { add(c.textContent, function () { c.click(); }); if (!i) add('Chercher dans la discussion', function () { var f2 = el.querySelector('#waFd'); if (f2) f2.click(); }); });
          if (!m.firstChild) add('Chercher dans la discussion', function () { var f2 = el.querySelector('#waFd'); if (f2) f2.click(); });
          h.appendChild(m); setTimeout(function () { document.addEventListener('click', off, true); }, 0);
        }; }
      { var fd = el.querySelector('#waFd'), fq = el.querySelector('#waFq'), fx = el.querySelector('#waFx');
        if (fd) fd.onclick = function () { find.on = !find.on; if (!find.on) find.q = ''; drawChat(true); var i2 = document.getElementById('waFq'); if (i2) i2.focus(); };
        if (fx) fx.onclick = function () { find = { on: false, q: '' }; drawChat(true); };
        if (fq) { fq.value = find.q; fq.oninput = function () { find.q = fq.value; var h = applyFind(); if (h.length) h[h.length - 1].scrollIntoView({ block: 'center' }); }; if (wasFind) { fq.focus(); try { fq.setSelectionRange(fq.value.length, fq.value.length); } catch (e) {} } applyFind(); } }
      var M = el.querySelector('#waM'); if (M) { if (same && (keep || !atEnd)) M.scrollTop = top0; else M.scrollTop = M.scrollHeight; }
      el.querySelector('#waBk').onclick = closeChat;
      var tx = el.querySelector('#waTx'), go = el.querySelector('#waGo');
      /* Ce que l'assistant a préparé : la demande qui attend, son résumé, et une réponse proposée à reprendre. */
      var sg = el.querySelector('#waSg'), showSg = function (k, w) {
        if (!sg || cur !== k || !w) { if (sg) sg.hidden = true; return; }
        sg.innerHTML = '<div class="wa-sg-t">' + (w.urgent ? 'Urgent · ' : '') + 'L\'assistant attend votre réponse</div>' + (w.summary ? '<div>' + esc(w.summary) + '</div>' : '') + (w.suggest ? '<div class="wa-sg-p">Réponse proposée : « ' + esc(w.suggest) + ' »</div><button class="btn sm" id="waSgU">Utiliser cette réponse</button>' : '');
        sg.hidden = false;
        var u = sg.querySelector('#waSgU'); if (u && tx) u.onclick = function () { tx.value = w.suggest; tx.oninput && tx.oninput(); tx.focus(); };
      };
      if (sg) { var kk = cur, hit = aiW[kk]; if (hit && Date.now() - hit.t < 60e3) showSg(kk, hit.w); else C.waCall('/wa/ai/wait', { to: kk }).then(function (r) { aiW[kk] = { t: Date.now(), w: r.wait }; showSg(kk, r.wait); }).catch(function () {}); }
      if (tx) { tx.value = drafts[cur] || ''; var grow = function () { tx.style.height = 'auto'; tx.style.height = Math.min(140, tx.scrollHeight) + 'px'; }; tx.oninput = grow; grow(); if (wasTyping) try { tx.focus({ preventScroll: true }); } catch (e) {} }
      if (go) go.onclick = function () {
        var k = cur, txt = tx.value.trim(); if (!txt) return a.toast('Écrivez le message d\'abord');
        var W = ((window.SU_OPTS || {}).wa || {}); if (!W.phoneId) return a.toast('Le numéro d\'envoi n\'est pas réglé dans Paramètres');
        go.disabled = true;
        C.waCall('/wa/reply', { phoneId: W.phoneId, to: k, text: txt }).then(function () {
          drafts[k] = ''; aiW[k] = { t: Date.now(), w: null }; a.log('relance', a.myName() + ' a répondu sur WhatsApp à ' + nameOf(k, C.prettyPhone(k)));
          var t = chatOf(k); if (data && data.chats.indexOf(t) < 0) data.chats.unshift(t);
          t.lines.push({ me: true, text: txt, by: a.S.email, t: Date.now(), status: 'sent' }); t.last = Date.now(); t.fail = false;
          if (cur === k) { tx.value = ''; drawChat(); } drawList(); setTimeout(function () { load(true); }, 4000);
        }).catch(function (e) {
          go.disabled = false;
          a.toast(e && e.status === 403 ? (e.error && /inconnu/.test(e.error) ? 'Ce numéro n\'est pas un client enregistré : seul le gérant peut lui écrire' : 'Vous n\'avez pas le droit de répondre') : e && +e.code === 131047 ? 'Plus de 24 heures : WhatsApp refuse d\'envoyer ce message.' : 'Non envoyé : ' + ((e && e.error) || 'erreur'));
        });
      };
      /* « Lire la carte grise » sur une photo reçue (demande du propriétaire, 08/12/2026) : l'assistant lit la photo et ouvre Pièce par le VIN de cette voiture. */
      [].forEach.call(el.querySelectorAll('.wa-cg'), function (b) {
        b.onclick = function () {
          var lab = b.querySelector('span'), say = function (t) { if (lab) lab.textContent = t; }; b.disabled = true; say('Lecture…');
          C.waRaw('/wa/media/' + encodeURIComponent(b.dataset.cg)).then(function (r) { if (!r.ok) throw r; return r.blob(); }).then(function (bl) {
            A().cgBlob(bl, function () {}, function (r) { b.disabled = false; if (!r || !r.vin) return say('VIN pas trouvé sur cette photo'); say('🪪 Lu : ' + [r.plaque, r.marque, r.modele].filter(Boolean).join(' · ')); a.toast('Carte grise lue : ' + (r.plaque || r.vin)); location.hash = '#/vin/' + encodeURIComponent(A().vinClean(r.vin)); });
          }).catch(function () { b.disabled = false; say('Photo plus disponible'); });
        };
      });
      [].forEach.call(el.querySelectorAll('.wa-md:not(.wa-cg)'), function (b) {
        b.onclick = function () {
          b.disabled = true; var lab = b.querySelector('span'); if (lab) lab.textContent = 'Chargement…';
          C.waRaw('/wa/media/' + encodeURIComponent(b.dataset.m)).then(function (r) { if (!r.ok) throw r; return r.blob(); }).then(function (bl) {
            var u = URL.createObjectURL(bl), n = b.dataset.ty === 'audio' ? document.createElement('audio') : document.createElement('img');
            n.src = u; n.className = 'wa-' + (b.dataset.ty === 'audio' ? 'au' : 'im'); if (b.dataset.ty === 'audio') { n.controls = true; n.autoplay = true; } else { n.alt = 'Photo envoyée dans la discussion'; n.onclick = function () { window.open(u, '_blank'); }; }
            b.replaceWith(n);
          }).catch(function (e) { b.disabled = false; if (lab) lab.textContent = e && e.status === 404 ? 'Plus disponible' : 'Impossible à ouvrir, réessayer'; });
        };
      });
      var W0 = ((window.SU_OPTS || {}).wa || {}), reg = el.querySelector('#waReg'), bl = el.querySelector('#waBl'), ub = el.querySelector('#waUb');
      if (reg) reg.onclick = function () {
        var k = cur;
        a.sheet('<h2>Enregistrer comme client</h2><p class="muted" style="margin:0 0 8px">' + esc(C.prettyPhone(k)) + '</p><label class="field"><span>Nom du client *</span><input class="input" id="wkN" maxlength="80" value="' + esc(T.name || '') + '"></label><div class="note">Une fois enregistré, ses messages apparaissent dans les discussions normales, pour vous et pour les personnes que vous avez choisies.</div><button class="btn full" id="wkGo" style="margin-top:10px">Enregistrer</button><button class="btn ghost full" id="wkNo" style="margin-top:8px">Fermer</button>', function (sh, close) {
          sh.querySelector('#wkNo').onclick = close;
          sh.querySelector('#wkGo').onclick = function () {
            var nm = sh.querySelector('#wkN').value.trim(); if (nm.length < 2) return a.toast('Écrivez le nom'); var b = this; b.disabled = true;
            a.db.collection('clients').doc(k).set({ name: nm, phone: C.prettyPhone(k), updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true }).then(function () {
              names[k] = Object.assign({}, names[k], { name: nm, phone: C.prettyPhone(k) }); delete unk[k];
              C.waCall('/wa/setup/forget', { phoneId: W0.phoneId, user: k }).catch(function () {});
              a.log('client', a.myName() + ' a enregistré comme client un numéro qui avait écrit sur WhatsApp : ' + nm + ' (' + C.prettyPhone(k) + ')'); close(); a.toast('Client enregistré'); if (tab === 'inconnus') tab = 'tout'; drawList(); if (cur === k) drawChat(true);
            }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
      };
      var block = function (undo) {
        var k = cur;
        a.sheet('<h2>' + (undo ? 'Débloquer ce numéro' : 'Bloquer ce numéro') + '</h2><p class="muted" style="margin:0 0 8px">' + esc(C.prettyPhone(k)) + '</p><div class="note">' + (undo ? 'Il pourra de nouveau écrire au numéro de l\'entreprise.' : 'Il ne pourra plus écrire au numéro de l\'entreprise. Vous pourrez le débloquer plus tard. WhatsApp permet de bloquer seulement un numéro qui a écrit dans les dernières 24 heures.') + '</div><button class="btn full' + (undo ? '' : ' danger') + '" id="wbGo" style="margin-top:10px">' + (undo ? 'Débloquer' : 'Bloquer') + '</button><button class="btn ghost full" id="wbNo" style="margin-top:8px">Fermer</button>', function (sh, close) {
          sh.querySelector('#wbNo').onclick = close;
          sh.querySelector('#wbGo').onclick = function () {
            var b = this; b.disabled = true;
            C.waCall('/wa/setup/block', { phoneId: W0.phoneId, user: k, undo: !!undo }).then(function () {
              if (undo) delete blocked[k]; else blocked[k] = 1;
              a.log('relance', a.myName() + (undo ? ' a débloqué' : ' a bloqué') + ' sur WhatsApp le numéro ' + C.prettyPhone(k)); close(); a.toast(undo ? 'Numéro débloqué' : 'Numéro bloqué'); drawList(); if (cur === k) drawChat(true);
            }).catch(function (e) { b.disabled = false; a.toast('Refusé : ' + ((e && e.error) || 'erreur')); });
          };
        });
      };
      if (bl) bl.onclick = function () { block(false); }; if (ub) ub.onclick = function () { block(true); };
      var mic = el.querySelector('#waMic'); if (mic) mic.onclick = function () { voice(cur, el.querySelector('#waIn')); };
      /* Relevé de compte : on le voit en PDF (format A4, comme les factures) ; le bouton WhatsApp de l'aperçu l'envoie au client par le numéro de l'entreprise. */
      var sb = el.querySelector('#waSt'); if (sb) sb.onclick = function () {
        var D = window.SU_DOCS; if (!D || !window.SU_FIND) return; var key = cur, nm = nameOf(key), b = this; b.disabled = true;
        D.openFor(key).then(function (items) {
          b.disabled = false; var by = {}; (items || []).forEach(function (x) { if (x.left > 0) { var k = x.company === 'SUNUS' ? 'SUNUS' : 'SA'; (by[k] = by[k] || []).push(x); } });
          var cos = ['SA', 'SUNUS'].filter(function (k) { return by[k]; }); if (!cos.length) cos = ['SA'];
          var show = function (co) { var it = by[co] || [], due = it.reduce(function (t, x) { return t + x.left; }, 0);
            window.SU_FIND.viewPdf(function () { return D.statement({ client: { name: nm, phone: C.prettyPhone(key) }, items: it, company: co }); }, 'Relevé-' + nm.replace(/[^\wÀ-ÿ]+/g, '-').slice(0, 30) + (cos.length > 1 ? '-' + (co === 'SA' ? 'Saloum-Automobile' : 'Saloum-Univers-Services-Groupe') : '') + '.pdf',
              'Bonjour ' + nm + ', voici votre relevé de compte : il reste ' + a.fmt(due) + ' F à payer. Merci de votre confiance.', key, document.getElementById('waDoc')); };
          if (cos.length === 1) return show(cos[0]);
          a.sheet('<h2>Relevé de ' + esc(nm) + '</h2><div class="muted small">Ce client doit aux deux sociétés : un relevé pour chacune.</div><div class="grid2f" style="margin-top:10px">' + cos.map(function (k) { return '<button class="btn ghost" data-co="' + k + '">' + (k === 'SA' ? 'Saloum Automobile' : 'Saloum Univers Services Groupe') + '<br><small>' + a.fmt(by[k].reduce(function (t, x) { return t + x.left; }, 0)) + ' F</small></button>'; }).join('') + '</div>', function (e2, close) {
            e2.querySelectorAll('[data-co]').forEach(function (x) { x.onclick = function () { close(); show(x.dataset.co); }; }); });
        }).catch(function () { b.disabled = false; a.toast('Relevé impossible à ouvrir, réessayez'); });
      };
      var rb = el.querySelector('#waRem'); if (rb) rb.onclick = function () {
        var k = cur, W = ((window.SU_OPTS || {}).wa || {}); if (!W.phoneId) return a.toast('Le numéro d\'envoi n\'est pas réglé dans Paramètres');
        a.sheet('<h2>Envoyer le rappel de solde</h2><p class="muted" style="margin:0 0 10px">' + esc(n) + ' · ' + esc(C.prettyPhone(k)) + '<br>Montant calculé par le logiciel : <b>' + a.fmt(due) + ' F</b>.</p><div class="note">Le client reçoit le message de rappel accepté par Meta, avec ce montant.</div><button class="btn full" id="wrGo" style="margin-top:10px">Envoyer le rappel</button><button class="btn ghost full" id="wrNo" style="margin-top:8px">Fermer</button>', function (sh, close) {
          sh.querySelector('#wrNo').onclick = close;
          sh.querySelector('#wrGo').onclick = function () {
            var b = this; b.disabled = true;
            C.waCall('/wa/send', { phoneId: W.phoneId, to: k, name: n, amount: due, reply: W.reply || 'Mandiaye MBOW 77 948 36 90 ou Abdoulaye MBOW 77 537 40 30' }).then(function () {
              a.db.collection('clients').doc(k).set({ lastReminder: Date.now(), reminders: ((names[k] || {}).reminders || 0) + 1, lastReminderBy: a.S.email, lastReminderDue: due, lastReminderHow: 'whatsapp-auto' }, { merge: true }).catch(function () {});
              a.log('relance', a.myName() + ' a envoyé un rappel de solde WhatsApp à ' + n + ' (' + a.fmt(due) + ' F)'); close(); a.toast('Rappel envoyé'); setTimeout(function () { load(true); }, 2500);
            }).catch(function (e) { b.disabled = false; a.toast(e && e.status === 403 ? 'Vous n\'avez pas le droit d\'envoyer un rappel' : 'Non envoyé : ' + ((e && e.error) || 'erreur')); });
          };
        });
      };
    };
    /* Message vocal : on appuie sur le micro, on parle (2 minutes au plus), puis Envoyer ou Annuler. Le son est mis au format que WhatsApp demande. */
    var REC = ''; /* la discussion où l'on parle : rien ne s'y redessine pendant ce temps (avant : un message qui arrivait coupait l'enregistrement) */
    var voice = function (k, box) {
      var W = ((window.SU_OPTS || {}).wa || {}); if (!W.phoneId) return a.toast('Le numéro d\'envoi n\'est pas réglé dans Paramètres');
      if (REC) return; REC = k;
      vocal(box, {
        send: function (son) { return C.waRaw('/wa/voice?phoneId=' + encodeURIComponent(W.phoneId) + '&to=' + encodeURIComponent(k), { method: 'POST', headers: { 'Content-Type': 'audio/ogg' }, body: son }); },
        ok: function (j) {
          a.log('relance', a.myName() + ' a envoyé un message vocal WhatsApp à ' + nameOf(k, C.prettyPhone(k)));
          var t = chatOf(k); if (data && data.chats.indexOf(t) < 0) data.chats.unshift(t);
          t.lines.push({ me: true, text: '', type: 'audio', media: j.media, by: a.S.email, t: Date.now(), status: 'sent' }); t.last = Date.now(); t.fail = false;
        },
        end: function (sent) { REC = ''; var e0 = document.getElementById('waC'); if (e0) delete e0.dataset.sig; /* la case d'écriture revient (avant : « Annuler » laissait la barre du micro) */ if (sent) { drawList(); if (cur === k) drawChat(); setTimeout(function () { load(true); }, 4000); } else if (cur === k) drawChat(true); }
      });
    };
    /* Sur téléphone, la touche Retour du téléphone ferme la discussion et revient à la liste (au lieu de quitter la page). */
    var pushed = false, myRoot = document.getElementById('waRoot'), onPop = function () { if (!myRoot || !myRoot.isConnected) { window.removeEventListener('popstate', onPop); return; } if (pushed && history.state && history.state.waChat) return; if (pushed) { pushed = false; if (cur) lastKey = cur; var r0 = document.getElementById('waRoot'), fin = function () { closing = 0; var dc = document.getElementById('waDoc'); if (dc && dc._pvClose) dc._pvClose(); cur = ''; drawChat(); drawList(); }; if (r0 && MOB() && r0.classList.contains('open')) { r0.classList.remove('open'); clearTimeout(closing); closing = setTimeout(fin, 230); } else fin(); } };
    window.addEventListener('popstate', onPop);
    var reopen = history.state && history.state.waChat; if (reopen) { pushed = true; cur = String(reopen); }
    /* Sur téléphone, la discussion glisse : elle sort vers la droite, puis la liste revient (comme dans une application de messagerie). */
    var lastKey = '', closing = 0;
    var closeChat = function () {
      var root = document.getElementById('waRoot'), end = function () { closing = 0; if (pushed) history.back(); else { var dc = document.getElementById('waDoc'); if (dc && dc._pvClose) dc._pvClose(); cur = ''; drawChat(); drawList(); } };
      if (cur) lastKey = cur;
      if (root && MOB() && root.classList.contains('open')) { root.classList.remove('open'); clearTimeout(closing); closing = setTimeout(end, 230); } else end();
    };
    /* Le geste du doigt, sur téléphone : de gauche à droite dans une discussion, on revient à la liste (la page suit le doigt) ;
       de droite à gauche sur la liste, on rouvre la dernière discussion. Les zones qui défilent déjà de côté gardent leur geste. */
    (function () {
      var root = myRoot; if (!root) return;
      var x0 = 0, y0 = 0, dx = 0, t0 = 0, w = 1, ok = false, horiz = null, wasOpen = false;
      var panes = function () { return [root.querySelector('.wa-l'), root.querySelector('.wa-c')]; };
      var sideScroll = function (n) { for (; n && n !== root; n = n.parentElement) { if (n.scrollWidth > n.clientWidth + 2) { var ox = getComputedStyle(n).overflowX; if (ox === 'auto' || ox === 'scroll') return true; } } return false; };
      var put = function (v) { panes().forEach(function (p) { if (p) p.style.transform = v; }); };
      root.addEventListener('touchstart', function (e) {
        var t = e.target; ok = MOB() && e.touches.length === 1 && !closing && !t.closest('textarea,input,select,audio,.wa-tabs,.wa-q,.wa-doc,.sheet') && !sideScroll(t);
        x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; t0 = Date.now(); w = root.clientWidth || 1; horiz = null; wasOpen = root.classList.contains('open');
      }, { passive: true });
      root.addEventListener('touchmove', function (e) {
        if (!ok) return; var p = e.touches[0]; dx = p.clientX - x0; var dy = p.clientY - y0;
        if (horiz === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) { horiz = Math.abs(dx) > Math.abs(dy) * 1.4; if (!horiz) ok = false; }
        if (!horiz || !wasOpen) return; /* la liste ne bouge pas sous le doigt : on ouvre seulement à la fin du geste */
        root.classList.add('drag'); put('translateX(' + (-w + Math.max(0, Math.min(w, dx))) + 'px)');
      }, { passive: true });
      var end = function () {
        if (!ok || !horiz) { ok = false; return; } ok = false;
        var fast = Math.abs(dx) > 40 && Date.now() - t0 < 300, far = Math.abs(dx) > w * 0.3;
        root.classList.remove('drag'); put('');
        if (wasOpen && dx > 0 && (far || fast)) closeChat();
        else if (!wasOpen && dx < 0 && (far || fast) && (lastKey || firstKey())) openChat(lastKey || firstKey());
      };
      root.addEventListener('touchend', end, { passive: true });
      root.addEventListener('touchcancel', function () { ok = false; root.classList.remove('drag'); put(''); }, { passive: true });
    })();
    var firstKey = function () { var b = document.querySelector('#waL .wa-it[data-k]'); return b ? b.dataset.k : ''; };
    var openChat = function (k) { if (!pushed && !dock) { try { if (window.SU_KEEP) window.SU_KEEP(); history.pushState({ waChat: k }, ''); pushed = true; } catch (e) {} } { var dc = document.getElementById('waDoc'); if (dc && dc._pvClose) dc._pvClose(); } cur = k; lastKey = k; var t = chatOf(k); if (t.lastIn) { SEEN[k] = Math.max(SEEN[k] || 0, t.lastIn); saveSeen(); } drawChat(); drawList(); };
    var load = function (quiet) {
      if (!alive()) return;
      if (!quiet) { failed = ''; data = null; drawList(); }
      C.waCall('/wa/log').then(function (r) { canReply = !!r.reply; failed = ''; data = sort(r.items); setTimeout(drawAsks, 0); unk = {}; (r.unknown || []).forEach(function (n) { if (!names[n]) unk[n] = 1; }); if (cur) { var t = chatOf(cur); if (t.lastIn) { SEEN[cur] = Math.max(SEEN[cur] || 0, t.lastIn); saveSeen(); } } drawList(); if (!document.getElementById('waRoot')) return; drawChat(quiet && !!document.getElementById('waTx') && document.activeElement === document.getElementById('waTx')); })
        .catch(function (e) { if (quiet) return; failed = e && e.status === 403 ? 'Accès réservé au gérant et aux personnes qu\'il a choisies.' : 'Impossible de lire les messages pour le moment. Vérifiez la connexion puis appuyez sur Actualiser.'; drawList(); });
    };
    document.getElementById('waT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; tab = b.dataset.t; shown = 150; drawList(); };
    document.getElementById('waL').addEventListener('click', function (e) { if (e.target.closest('#moreBtn')) { shown += 150; drawList(); } });
    document.getElementById('waL').onclick = function (e) { var b = e.target.closest('[data-k]'); if (b) openChat(b.dataset.k); };
    /* La case de recherche est rangée derrière la petite loupe du haut (téléphone et ordinateur) ; elle reste ouverte tant qu'on cherche ou qu'un filtre de date est choisi. */
    var seOpen = false, seSync = function () { var r = document.getElementById('waRoot'), f = r && r.querySelector('.wa-se .df-flt'); if (r) r.classList.toggle('se', seOpen || !!q || !!(f && f.classList.contains('on'))); };
    document.getElementById('waQ').oninput = function () { q = this.value.trim().toLowerCase(); QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null; drawList(); seSync(); };
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('waQ', 'wamsg', function () { drawList(); seSync(); });
    { var sb = document.getElementById('waSb'); if (sb) sb.onclick = function () { var r = document.getElementById('waRoot'), i = document.getElementById('waQ'); if (r.classList.contains('se')) { seOpen = false; if (i.value) { i.value = ''; i.oninput(); } } else seOpen = true; seSync(); if (seOpen) i.focus(); }; }
    seSync();
    /* Sur téléphone, quand le clavier s'ouvre : la page se serre juste au-dessus du clavier (l'en-tête reste visible, la case d'écriture aussi). */
    (function () {
      var vv = window.visualViewport, root = document.getElementById('waRoot'); if (!vv || !root) return;
      var fit = function () {
        if (!root.isConnected) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); return; }
        var kb = NARROW() && (vv.scale || 1) < 1.05 && window.innerHeight - vv.height > 80;
        if (!kb) { if (root.style.height) { root.style.height = ''; root.style.top = ''; root.style.bottom = ''; } return; }
        var M = root.querySelector('#waM'), atEnd = M && M.scrollHeight - M.scrollTop - M.clientHeight < 80;
        root.style.top = Math.round(vv.offsetTop) + 'px'; root.style.bottom = 'auto'; root.style.height = Math.round(vv.height) + 'px';
        if (atEnd) M.scrollTop = M.scrollHeight;
      };
      vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    })();
    document.getElementById('wmR').onclick = function () { load(); };
    var ai = document.getElementById('wmAI'); if (ai) ai.onclick = aiSheet;
    /* Le conseil du soir de l'assistant (gérant et chef d'entreprise) : comment soigner les clients, tiré des discussions du jour. */
    C.waCall('/wa/ai/conseil').then(function (r) {
      var k = r && r.conseil, el = document.getElementById('waK'); if (!k || !el || !alive() || Date.now() - (k.at || 0) > 36 * 3600e3) return;
      el.innerHTML = '<details class="wa-k"><summary><b>' + a.esc(k.title || 'Le conseil du soir') + '</b></summary><div class="wa-k-t">' + a.esc(k.text).replace(/\n/g, '<br>') + '</div></details>';
    }).catch(function () {});
    a.db.collection('clients').get().then(function (qs) { qs.forEach(function (d) { names[d.id] = d.data(); }); drawList(); if (cur) drawChat(true); }).catch(function () {});
    /* Ce que chaque client doit, calculé depuis les factures (pour ceux qui ont le droit de le voir). */
    if (canSend && C.debts) C.debts().then(function (d) { (d.sales || []).forEach(function (s) { if (s.status === 'annulee' || !(s.left > 0)) return; var k = s.clientKey || C.keyOf(s.client && s.client.phone); if (k) dues[k] = (dues[k] || 0) + s.left; }); drawList(); if (cur) drawChat(true); }).catch(function () {});
    if (a.S.manager) { var Wb = ((window.SU_OPTS || {}).wa || {}); if (Wb.phoneId) C.waCall('/wa/setup/blocked?phoneId=' + encodeURIComponent(Wb.phoneId)).then(function (r) { (r.list || []).forEach(function (n) { blocked[n] = 1; }); drawList(); if (cur) drawChat(true); }).catch(function () {}); }
    load();
    /* Les nouveaux messages arrivent tout seuls, sans appuyer sur Actualiser. */
    var iv = setInterval(function () { if (!alive()) return clearInterval(iv); if (!document.hidden) load(true); }, 30000);
  };
})();
