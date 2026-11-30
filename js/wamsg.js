/* Messages WhatsApp : ce que deviennent les rappels envoyés (livré, lu, échec) et les réponses des clients.
   Les rapports viennent de Meta, gardés par le relais pendant 30 jours. Page pour lire seulement :
   on rappelle ou on répond au client depuis le téléphone.
   Accès : le gérant et le comptable (comme les rappels). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function allowed() { var a = A(); return !!a.S.owner || a.can(['patron', 'comptable']); }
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
    var out = {}, inc = [], seen = {};
    (items || []).forEach(function (it) {
      (it.ev || []).forEach(function (e) {
        if (e.k === 'status' && e.id) {
          var m = out[e.id] || (out[e.id] = { id: e.id, to: e.to, status: '', t: 0, first: 0, err: null });
          var ms = (e.t ? e.t * 1000 : it.at) || 0;
          if (!m.first || ms < m.first) m.first = ms;
          if ((RANK[e.status] || 0) > (RANK[m.status] || 0)) { m.status = e.status; m.t = ms; if (e.status === 'failed') m.err = e.err; }
        } else if (e.k === 'msg' && e.id && !seen[e.id] && String(e.from) !== '16465894168') { /* pas les messages de WhatsApp lui-même */
          seen[e.id] = 1; inc.push({ from: e.from, name: e.name, text: e.text, type: e.type, t: (e.t ? e.t * 1000 : it.at) || 0 });
        }
      });
    });
    var msgs = Object.keys(out).map(function (k) { return out[k]; }).filter(function (m) { return m.status; }).sort(function (x, y) { return y.first - x.first; });
    inc.sort(function (x, y) { return y.t - x.t; });
    return { msgs: msgs, inc: inc };
  }
  window.SU_WAMSG = { sort: sort, why: why, allowed: allowed };

  window.SU_VIEWS.wamsg = function () {
    var a = A(), esc = a.esc, C = window.SU_CLIENTS;
    if (!allowed()) { a.shell('clients', '<div class="card"><div class="empty">Accès réservé.</div></div>'); return; }
    a.shell('clients', '<div class="stack"><div class="head"><div><h1>Messages WhatsApp</h1><div class="muted">Ce que deviennent les rappels envoyés aux clients, et leurs réponses. Les 30 derniers jours.</div></div><button class="btn sm" id="wmR">Actualiser</button></div><div id="wmBox"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var names = {}, data = null, failed = '';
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
      var reps = data.inc.map(function (r) {
        var known = !!names[r.from], body = r.text ? esc(r.text) : '<span class="muted">' + (r.type === 'image' ? 'Une photo' : r.type === 'audio' ? 'Un message vocal' : r.type === 'video' ? 'Une vidéo' : r.type === 'document' ? 'Un document' : 'Un message') + ' (à voir sur le téléphone)</span>';
        return '<div class="card pad stack" style="gap:6px"><div class="small muted">' + esc(nameOf(r.from, r.name)) + ' · ' + esc(C.prettyPhone(r.from)) + ' · ' + esc(when(r.t)) + '</div><div style="font-size:16px;white-space:pre-wrap;word-break:break-word">' + body + '</div>' +
          '<div class="row" style="gap:8px;flex-wrap:wrap">' + (known ? '<a class="btn sm" href="#/clients/' + encodeURIComponent(r.from) + '">Voir le client</a>' : '') + '<a class="btn sm" href="tel:+' + esc(String(r.from).replace(/\D/g, '')) + '">Appeler</a></div></div>';
      }).join('');
      el.innerHTML = '<div class="stack"><div class="grid4">' + kpi('Envoyés', data.msgs.length) + kpi('Lus', n.read, 'ok') + kpi('Livrés, pas encore lus', n.delivered + n.sent) + kpi('Échecs', n.failed, n.failed ? 'warn' : '') + '</div>' +
        '<div class="card"><div class="card-h">Rappels envoyés</div>' + (rows || '<div class="empty">Aucun rappel envoyé ces 30 derniers jours.</div>') + '</div>' +
        '<div class="card-h" style="padding:0 2px">Réponses des clients</div>' + (reps || '<div class="card"><div class="empty">Aucune réponse reçue.</div></div>') +
        '<div class="small muted">Pour répondre à un client, appelez-le ou écrivez-lui depuis le téléphone. « Envoyé » veut dire que le message est parti mais que le téléphone du client ne l\'a pas encore reçu.</div></div>';
    };
    var load = function () {
      failed = ''; data = null;
      var el = document.getElementById('wmBox'); if (el) el.innerHTML = '<div class="card"><div class="empty">Chargement…</div></div>';
      C.waCall('/wa/setup/log').then(function (r) { data = sort(r.items); draw(); })
        .catch(function (e) { failed = e && e.status === 403 ? 'Accès réservé au gérant et au comptable.' : 'Impossible de lire les rapports pour le moment. Vérifiez la connexion puis appuyez sur Actualiser.'; draw(); });
    };
    a.db.collection('clients').get().then(function (q) { q.forEach(function (d) { names[d.id] = d.data(); }); draw(); }).catch(function () {});
    var b = document.getElementById('wmR'); if (b) b.onclick = load;
    load();
  };
})();
