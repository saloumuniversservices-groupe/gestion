/* Messages WhatsApp : ce que deviennent les rappels envoyés (livré, lu, échec) et les réponses des clients.
   Les rapports viennent de Meta, gardés par le relais pendant 30 jours. Page pour lire seulement :
   on rappelle ou on répond au client depuis le téléphone.
   Accès : le gérant et le comptable (comme les rappels). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function allowed() { var a = A(); return !!a.S.owner || a.can(['patron', 'comptable']) || !!(a.S.staff && a.S.staff.waReply); }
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
  function sort(items) {
    var out = {}, inc = [], sent = {}, seen = {};
    (items || []).forEach(function (it) {
      (it.ev || []).forEach(function (e) {
        if (e.k === 'status' && e.id) {
          var m = out[e.id] || (out[e.id] = { id: e.id, to: e.to, status: '', t: 0, first: 0, err: null });
          var ms = (e.t ? e.t * 1000 : it.at) || 0;
          if (!m.first || ms < m.first) m.first = ms;
          if ((RANK[e.status] || 0) > (RANK[m.status] || 0)) { m.status = e.status; m.t = ms; if (e.status === 'failed') m.err = e.err; }
        } else if (e.k === 'msg' && e.id && !seen[e.id] && String(e.from) !== '16465894168') { /* pas les messages de WhatsApp lui-même */
          seen[e.id] = 1; inc.push({ from: e.from, name: e.name, text: e.text, type: e.type, t: (e.t ? e.t * 1000 : it.at) || 0 });
        } else if (e.k === 'out' && e.id && !sent[e.id]) {
          sent[e.id] = { id: e.id, to: e.to, text: e.text, by: e.by, t: (e.t ? e.t * 1000 : it.at) || 0 };
        }
      });
    });
    var msgs = Object.keys(out).map(function (k) { return out[k]; }).filter(function (m) { return m.status && !sent[m.id]; }).sort(function (x, y) { return y.first - x.first; });
    inc.sort(function (x, y) { return y.t - x.t; });
    /* Discussions : par client, ce qu'il a écrit et ce que l'entreprise a répondu, du plus ancien au plus récent. */
    var th = {};
    inc.forEach(function (r) { var k = String(r.from); (th[k] || (th[k] = { key: k, name: '', lines: [], lastIn: 0 })).lines.push({ me: false, text: r.text, type: r.type, t: r.t }); if (r.name) th[k].name = r.name; if (r.t > th[k].lastIn) th[k].lastIn = r.t; });
    Object.keys(sent).forEach(function (id) { var o = sent[id], k = String(o.to); if (!th[k]) return; th[k].lines.push({ me: true, text: o.text, by: o.by, t: o.t, status: (out[id] || {}).status || 'sent', err: (out[id] || {}).err }); });
    var threads = Object.keys(th).map(function (k) { th[k].lines.sort(function (x, y) { return x.t - y.t; }); return th[k]; }).sort(function (x, y) { return y.lastIn - x.lastIn; });
    return { msgs: msgs, inc: inc, threads: threads };
  }
  window.SU_WAMSG = { sort: sort, why: why, allowed: allowed };

  window.SU_VIEWS.wamsg = function () {
    var a = A(), esc = a.esc, C = window.SU_CLIENTS;
    if (!allowed()) { a.shell('clients', '<div class="card"><div class="empty">Accès réservé.</div></div>'); return; }
    a.shell('clients', '<div class="stack"><div class="head"><div><h1>Messages WhatsApp</h1><div class="muted">Ce que deviennent les rappels envoyés aux clients, et leurs réponses. Les 30 derniers jours.</div></div><button class="btn sm" id="wmR">Actualiser</button></div><div id="wmBox"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var names = {}, data = null, failed = '', canReply = !!a.S.owner || !!(a.S.staff && a.S.staff.waReply);
    var nameOf = function (k, alt) { var c = names[k]; return (c && c.name) || alt || 'Client inconnu'; };
    var kpi = function (t, v, cls) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + v + '</div></div>'; };
    var draw = function () {
      var el = document.getElementById('wmBox'); if (!el) return;
      if (failed) { el.innerHTML = '<div class="card"><div class="empty">' + esc(failed) + '</div></div>'; return; }
      if (!data) return;
      var n = { sent: 0, delivered: 0, read: 0, failed: 0 };
      data.msgs.forEach(function (m) { n[m.status] = (n[m.status] || 0) + 1; });
      var rows = data.msgs.map(function (m) {
        var L = LABEL[m.status] || ['?', 'grey'], known = !!names[m.to];
        return '<div class="item" style="display:flex;gap:10px;align-items:center;padding:10px 14px"><div class="grow" style="min-width:0"><b>' + esc(nameOf(m.to)) + '</b><div class="small ' + (m.status === 'failed' ? '' : 'muted') + '"' + (m.status === 'failed' ? ' style="color:#a8261d"' : '') + '>' +
          (m.status === 'failed' ? 'Échec : ' + esc(why(m.err)) : esc(C.prettyPhone(m.to)) + ' · ' + esc(when(m.first))) + '</div>' +
          (m.status === 'failed' ? '<div class="small muted">' + esc(C.prettyPhone(m.to)) + ' · ' + esc(when(m.first)) + '</div>' : '') + '</div>' +
          (known ? '<a class="btn sm" href="#/clients/' + encodeURIComponent(m.to) + '">Fiche</a>' : '') +
          '<span class="badge ' + L[1] + '">' + L[0] + '</span></div>';
      }).join('');
      var reps = data.threads.map(function (T) {
        var known = !!names[T.key], open = Date.now() - T.lastIn < 24 * 3600e3;
        var lines = T.lines.slice(-12).map(function (l) {
          var body = l.text ? esc(l.text) : '<span class="muted">' + (l.type === 'image' ? 'Une photo' : l.type === 'audio' ? 'Un message vocal' : l.type === 'video' ? 'Une vidéo' : l.type === 'document' ? 'Un document' : 'Un message') + ' (à voir sur le téléphone)</span>';
          var st = l.me ? (l.status === 'failed' ? ' · non parti : ' + esc(why(l.err)) : ' · ' + (LABEL[l.status] || ['Envoyé'])[0].toLowerCase()) : '';
          return '<div style="display:flex;justify-content:' + (l.me ? 'flex-end' : 'flex-start') + '"><div style="max-width:85%;padding:8px 12px;border-radius:12px;background:' + (l.me ? '#e3f3dc' : '#f0f1ee') + ';color:#1c2319"><div style="font-size:16px;white-space:pre-wrap;word-break:break-word">' + body + '</div><div class="small" style="color:#5a6156;margin-top:2px">' + (l.me ? 'Nous' + (l.by ? ' (' + esc(String(l.by).split('@')[0]) + ')' : '') : 'Client') + ' · ' + esc(when(l.t)) + st + '</div></div></div>';
        }).join('');
        var box = !canReply ? '' : open
          ? '<div class="row" style="gap:8px;align-items:flex-end"><textarea class="input grow" rows="2" maxlength="1000" placeholder="Écrire la réponse…" data-rt="' + esc(T.key) + '"></textarea><button class="btn" data-rs="' + esc(T.key) + '">Envoyer</button></div>'
          : '<div class="small muted">Plus de 24 heures depuis son dernier message : WhatsApp ne permet plus de lui écrire d\'ici. Appelez-le.</div>';
        return '<div class="card pad stack" style="gap:8px"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><b>' + esc(nameOf(T.key, T.name)) + ' <span class="small muted" style="font-weight:400">' + esc(C.prettyPhone(T.key)) + '</span></b><span class="row" style="gap:8px">' + (known ? '<a class="btn sm" href="#/clients/' + encodeURIComponent(T.key) + '">Voir le client</a>' : '') + '<a class="btn sm" href="tel:+' + esc(String(T.key).replace(/\D/g, '')) + '">Appeler</a></span></div>' + lines + box + '</div>';
      }).join('');
      el.innerHTML = '<div class="stack"><div class="grid4">' + kpi('Envoyés', data.msgs.length) + kpi('Lus', n.read, 'ok') + kpi('Livrés, pas encore lus', n.delivered + n.sent) + kpi('Échecs', n.failed, n.failed ? 'warn' : '') + '</div>' +
        '<div class="card"><div class="card-h">Rappels envoyés</div>' + (rows || '<div class="empty">Aucun rappel envoyé ces 30 derniers jours.</div>') + '</div>' +
        '<div class="card-h" style="padding:0 2px">Discussions avec les clients</div>' + (reps || '<div class="card"><div class="empty">Aucune réponse reçue.</div></div>') +
        '<div class="small muted">' + (canReply ? 'Vous pouvez répondre à un client pendant les 24 heures qui suivent son dernier message. ' : 'Pour répondre à un client, appelez-le. ') + '« Envoyé » veut dire que le message est parti mais que le téléphone du client ne l\'a pas encore reçu.</div></div>';
      wire();
    };
    var wire = function () {
      [].forEach.call(document.querySelectorAll('[data-rs]'), function (b) {
        b.onclick = function () {
          var k = b.dataset.rs, ta = document.querySelector('[data-rt="' + k + '"]'), txt = ta ? ta.value.trim() : '';
          if (!txt) return a.toast('Écrivez la réponse d\'abord');
          var W = ((window.SU_OPTS || {}).wa || {}); if (!W.phoneId) return a.toast('Le numéro d\'envoi n\'est pas réglé dans Paramètres');
          b.disabled = true; b.textContent = 'Envoi…';
          C.waCall('/wa/reply', { phoneId: W.phoneId, to: k, text: txt }).then(function () {
            a.toast('Réponse envoyée'); a.log('relance', a.myName() + ' a répondu sur WhatsApp à ' + nameOf(k, C.prettyPhone(k)));
            setTimeout(load, 1200);
          }).catch(function (e) {
            b.disabled = false; b.textContent = 'Envoyer';
            a.toast(e && e.status === 403 ? 'Vous n\'avez pas le droit de répondre' : e && +e.code === 131047 ? 'Plus de 24 heures : WhatsApp refuse. Appelez le client.' : 'Non envoyé : ' + ((e && e.error) || 'erreur'));
          });
        };
      });
    };
    var load = function () {
      failed = ''; data = null;
      var el = document.getElementById('wmBox'); if (el) el.innerHTML = '<div class="card"><div class="empty">Chargement…</div></div>';
      C.waCall('/wa/log').then(function (r) { canReply = !!r.reply; data = sort(r.items); draw(); })
        .catch(function (e) { failed = e && e.status === 403 ? 'Accès réservé au gérant et aux personnes qu\'il a choisies.' : 'Impossible de lire les rapports pour le moment. Vérifiez la connexion puis appuyez sur Actualiser.'; draw(); });
    };
    a.db.collection('clients').get().then(function (q) { q.forEach(function (d) { names[d.id] = d.data(); }); draw(); }).catch(function () {});
    var b = document.getElementById('wmR'); if (b) b.onclick = load;
    load();
  };
})();
