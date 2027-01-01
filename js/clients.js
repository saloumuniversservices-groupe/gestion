/* Gestion SU — Clients, créances, paiements et retours clients.
   Une créance = vente « à crédit » (ou facture atelier à crédit) moins les paiements et les avoirs. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var PAY = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', avoir: 'Avoir (déduit de la dette)', cheque: 'Chèque', echange: 'Échange' };
  var st = { q: '', f: 'tous', c: 'toutes', shown: 100 }, LC = {};
  function A() { return window.SU; }
  function keyOf(phone) { var d = String(phone || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d; }
  function prettyPhone(k) { var d = String(k || ''); if (d.indexOf('ancien-') === 0) return 'pas de téléphone'; if (d.indexOf('221') === 0 && d.length === 12) d = d.slice(3); return d.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4'); }
  /* Le numéro WhatsApp d'une fiche : le sien, ou celui que le gérant a ajouté sur un client de l'ancien logiciel (waPhone).
     Vide = pas de numéro : ce client ne reçoit pas les rappels (même règle que le relais). */
  function waOf(k, c) { k = String(k || ''); if (/^\d{11,15}$/.test(k)) return k; /* fiche ancien-… ou 2e fiche du même numéro (221…-e / -p) : son numéro est dans waPhone */ var w = keyOf(c && c.waPhone); return /^221\d{9}$/.test(w) ? w : ''; }
  /* À qui est déjà ce numéro (une autre fiche) ? Pour prévenir avant d'enregistrer un chiffre mal tapé. */
  function whoHas(w, me) { var cl = LC.cl || {}, ks = Object.keys(cl), i, x; for (i = 0; i < ks.length; i++) { x = ks[i]; if (x !== me && mainOf(cl, x) !== me && (x === w || keyOf(cl[x].waPhone) === w)) return personOf(cl[x]) || cl[x].name || 'un autre client'; } return ''; }
  var canPay = function () { return A().can(['vendeur', 'comptable', 'magasinier', 'agro', 'atelier']); };
  /* Modifier une fiche client : le gérant, les propriétaires et le comptable (même règle que la base de données). */
  var canEdit = function () { return A().can(['comptable', 'factures']); };
  var canReturn = function () { return A().can(['vendeur', 'magasinier', 'agro']); };

  /* Charge ventes à crédit + paiements + retours et calcule ce que chaque vente doit encore. */
  function watchDebts(cb) {
    var a = A(), data = { sales: [], pays: [], rets: [] }, ready = 0;
    var emit = function () {
      if (ready < 3) return;
      var paid = {}, back = {}, rnd = {};
      data.pays.forEach(function (p) { paid[p.saleId] = (paid[p.saleId] || 0) + (p.amount || 0); if (p.rend) rnd[p.saleId] = (rnd[p.saleId] || 0) - (+p.amount || 0); }); /* rend : avoir rendu en argent (v995) */
      data.rets.forEach(function (r) { if (r.refundMode === 'avoir') back[r.saleId] = (back[r.saleId] || 0) + (r.amount || 0); });
      data.sales.forEach(function (s) { s.paidSum = paid[s.id] || 0; s.rend = rnd[s.id] || 0; s.avoir = back[s.id] || 0; s.left = Math.max(0, (s.total || 0) - s.paidSum - s.avoir); s.over = Math.max(0, Math.round(s.paidSum + s.avoir - (s.total || 0))); }); /* over : payé + avoir au-delà de la facture = on doit cet argent au client (v840) */
      cb(data);
    };
    var on = function (k) { return function (q) { data[k] = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; data[k].push(x); }); if (!on[k]) { on[k] = 1; ready++; } emit(); }; };
    var fail = function (k) { return function () { if (!on[k]) { on[k] = 1; ready++; } emit(); }; };
    a.sub(a.live('salesCredit', function () { return a.db.collection('sales').where('pay', '==', 'credit'); }).onSnapshot(on('sales'), fail('sales')));
    a.sub(a.live('payments').onSnapshot(on('pays'), fail('pays')));
    a.sub(a.live('returns').onSnapshot(on('rets'), fail('rets')));
  }
  /* Même calcul que watchDebts, lu une seule fois (pour l'envoi automatique en arrière-plan). */
  function debtsOnce() {
    var a = A(), all = function (q) { var r = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; r.push(x); }); return r; };
    return Promise.all([a.db.collection('sales').where('pay', '==', 'credit').get(), a.db.collection('payments').get(), a.db.collection('returns').get()]).then(function (r) {
      var sales = all(r[0]), paid = {}, back = {};
      all(r[1]).forEach(function (p) { paid[p.saleId] = (paid[p.saleId] || 0) + (p.amount || 0); });
      all(r[2]).forEach(function (x) { if (x.refundMode === 'avoir') back[x.saleId] = (back[x.saleId] || 0) + (x.amount || 0); });
      sales.forEach(function (s) { s.paidSum = paid[s.id] || 0; s.avoir = back[s.id] || 0; s.left = Math.max(0, (s.total || 0) - s.paidSum - s.avoir); });
      return { sales: sales };
    });
  }
  /* Relance en série : le logiciel prépare la liste et chaque message ; on appuie seulement sur Envoyer dans WhatsApp, puis Suivant. */
  var rel = { f: 'j10', skip: 3 };
  function relMsg(name, due, open) {
    var a = A(), C = window.SU_COMPANY || {}, P = (window.SU_SHOP || {}).pay || {}, w = (P.wave && P.wave.number) || '77 948 36 90', o = P.om && P.om.number;
    var lst = open.slice().sort(function (x, y) { return dateOf(x) - dateOf(y); }).slice(0, 8).map(function (s) { return '• ' + s.no + ' du ' + new Intl.DateTimeFormat('fr-FR').format(dateOf(s)) + ' : reste ' + a.fmt(s.left) + ' F'; }).join('\n');
    return 'Bonjour ' + name + ',\nSauf erreur de notre part, il reste ' + a.fmt(due) + ' F à payer sur vos factures :\n' + lst + (open.length > 8 ? '\n… et ' + (open.length - 8) + ' autre(s)' : '') +
      '\nVous pouvez payer en espèces à l\'atelier, ou par Wave' + (o && o !== w ? ' au ' + w + ' ou Orange Money au ' + o : ' ou Orange Money au ' + w) + ' avec votre nom en motif.\nSi vous avez déjà payé, merci de ne pas tenir compte de ce message.\n' + (C.name || 'Saloum Univers Services Groupe');
  }
  /* Liste des clients à relancer : un client par numéro, avec tout ce qu'il doit (calcul automatique depuis les factures). */
  function relQueue(debts, cl, f, skip) {
    var map = {};
    /* Même règle que le relais : un client de l'ancien logiciel entre dans les relances dès qu'il a un numéro WhatsApp (waPhone). */
    debts.sales.forEach(function (s) { if (s.status === 'annulee' || !(s.left > 0)) return; var k = s.clientKey || keyOf(s.client && s.client.phone); if (!k) return; k = mainOf(cl, k); if (/^ancien-/.test(k) || k.length < 11) { k = keyOf(cl[k] && cl[k].waPhone); if (!/^221\d{9}$/.test(k)) return; } (map[k] = map[k] || []).push(s); });
    return Object.keys(map).map(function (k) {
      var open = map[k], info = cl[k] || {}, due = open.reduce(function (t, s) { return t + s.left; }, 0), late = Math.max.apply(null, open.map(function (s) { return Math.floor((Date.now() - dateOf(s)) / 86400000); }));
      return { key: k, name: info.name || (open[0].client && open[0].client.name) || 'Client', due: due, late: late, open: open, last: info.lastReminder || 0, n: info.reminders || 0, log: (info.remindLog || []).map(Number), stop: !!info.relanceStop, until: +info.relanceUntil || 0, every: +info.relanceEvery || 0 };
    }).filter(function (c) {
      /* Mêmes règles que l'envoi automatique : jamais un client en vérification, jamais plus de 2 rappels sur 7 jours. */
      var wk = c.log.filter(function (t) { return Date.now() - t < 7 * 86400000; }).length;
      return (f === 'tous' || (f === 'retard' ? c.late > 30 : c.late >= 10)) && !c.stop && wk < 2 && !(c.until > Date.now()) && !(c.every && c.last && Date.now() - c.last < c.every * 86400000) && (!skip || !c.last || Date.now() - c.last > skip * 86400000);
    })
      .sort(function (x, y) { return y.due - x.due; });
  }
  /* Rappels WhatsApp automatiques : envoyés par le relais avec le numéro d'envoi choisi dans Paramètres. */
  var RELAY = 'https://saloum-envoi.mbow72816.workers.dev';
  function waCfg() { return Object.assign({ on: false, days: [1, 2, 3, 4, 5, 6], hour: 10, scope: 'j10', skip: 3, phoneId: '', reply: 'Mandiaye MBOW 77 948 36 90 ou Abdoulaye MBOW 77 537 40 30' }, (window.SU_OPTS || {}).wa || {}); }
  function waCall(path, body) {
    return firebase.auth().currentUser.getIdToken().then(function (tok) {
      return fetch(RELAY + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(body) } : { headers: { Authorization: 'Bearer ' + tok } });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { j.status = r.status; throw j; } return j; }); });
  }
  /* Même appel, mais pour autre chose que du JSON : écouter un vocal, voir une photo, envoyer un son. Renvoie la réponse brute. */
  function waRaw(path, init) {
    return firebase.auth().currentUser.getIdToken().then(function (tok) { init = init || {}; return fetch(RELAY + path, Object.assign({}, init, { headers: Object.assign({ Authorization: 'Bearer ' + tok }, init.headers || {}) })); });
  }
  function waSendOne(c, how) {
    var a = A(), W = waCfg();
    return waCall('/wa/send', { phoneId: W.phoneId, to: c.to || c.key, name: c.name, amount: c.due, reply: W.reply }).then(function () {
      return a.db.collection('clients').doc(c.key).set({ lastReminder: Date.now(), reminders: (c.n || 0) + 1, lastReminderBy: a.S.email, lastReminderDue: c.due, lastReminderHow: how || 'whatsapp-auto', remindLog: (c.log || []).concat([Date.now()]).slice(-6) }, { merge: true }).catch(function () {});
    });
  }
  /* Envoie à toute la liste, un message toutes les 1,5 seconde. Renvoie { ok, fail, total }. */
  function waSendAll(queue, onStep) {
    var a = A(), ok = 0, fail = 0, sent = 0, i = 0, errs = [];
    return new Promise(function (done) {
      var next = function () {
        if (i >= queue.length) { if (ok) a.log('relance', 'Rappels WhatsApp automatiques : ' + ok + ' client(s), ' + a.fmt(sent) + ' F' + (fail ? ' · ' + fail + ' échec(s)' : '')); return done({ ok: ok, fail: fail, total: queue.length, errs: errs }); }
        var c = queue[i++];
        waSendOne(c).then(function () { ok++; sent += c.due; }).catch(function (e) { fail++; errs.push(c.name + ' : ' + (e.error || 'erreur')); if (e.status === 503 || e.status === 401 || e.status === 403) i = queue.length; })
          .then(function () { if (onStep) onStep(ok, fail, queue.length); setTimeout(next, 1500); });
      };
      next();
    });
  }
  /* Au démarrage (gérant connecté) : si c'est un jour et une heure d'envoi, et pas encore fait aujourd'hui, on envoie tout seul. */
  function waAutoRun() {
    var a = A(), W = waCfg();
    if (!a.S.owner || !W.on || !W.phoneId) return;
    if (W.server) return; /* le relais envoie tout seul à l'heure dite : le logiciel ne double pas l'envoi */
    var now = new Date(), today = now.toISOString().slice(0, 10);
    if (((W.days || []).indexOf(now.getDay()) < 0 && (W.dates || []).indexOf(now.getDate()) < 0) || now.getHours() < (+W.hour || 0) || W.lastRun === today) return;
    a.db.collection('settings').doc('options').set({ wa: Object.assign({}, (window.SU_OPTS || {}).wa || {}, { lastRun: today }) }, { merge: true }).then(function () {
      var cl = null, debts = null, go = function () {
        if (!cl || !debts) return; var q = relQueue(debts, cl, W.scope, +W.skip || 0); cl = null;
        if (!q.length) return;
        waSendAll(q).then(function (r) { a.toast('Rappels WhatsApp envoyés : ' + r.ok + ' client(s)' + (r.fail ? ', ' + r.fail + ' échec(s)' : '')); });
      };
      a.db.collection('clients').get().then(function (q) { var m = {}; q.forEach(function (d) { m[d.id] = d.data(); }); cl = m; go(); }).catch(function () {});
      debtsOnce().then(function (d) { debts = d; go(); }).catch(function () {});
    }).catch(function () {});
  }
  function viewRelance() {
    var a = A(), esc = a.esc;
    if (!canPay()) { a.shell('clients', '<div class="card"><div class="empty">Accès réservé.</div></div>'); return; }
    a.shell('clients', '<div class="stack"><a href="#/clients" class="small">‹ Clients</a><div class="head"><div><h1>Relancer en série</h1><div class="muted">Le message et le montant sont prêts. Appuyez sur WhatsApp, envoyez, puis revenez : le client suivant s\'affiche.</div></div></div>' +
      '<div class="chips" id="rlF">' + [['j10', 'En retard (+10 jours)'], ['retard', '+30 jours'], ['tous', 'Tous ceux qui doivent']].map(function (c) { return '<button class="chip' + (rel.f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<label class="row small muted" style="gap:8px">Ne pas relancer ceux déjà relancés depuis <select class="input sm-input" id="rlS">' + [[3, '3 jours'], [7, '7 jours'], [14, '14 jours'], [30, '30 jours'], [0, 'jamais (relancer tout le monde)']].map(function (o) { return '<option value="' + o[0] + '"' + (rel.skip === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<div id="rlBox"><div class="card"><div class="empty">Préparation de la liste…</div></div></div></div>');
    var cl = {}, clOk = false, debts = null, queue = null, i = 0, done = 0;
    var build = function () {
      if (!debts || !clOk) return;
      queue = relQueue(debts, cl, rel.f, rel.skip);
      i = 0; draw();
    };
    var W = waCfg(), auto = !!(W.phoneId && (a.S.owner || a.can(['comptable'])));
    var draw = function () {
      var el = document.getElementById('rlBox'); if (!el || !queue) return;
      var tot = queue.reduce(function (t, c) { return t + c.due; }, 0);
      if (i >= queue.length) { el.innerHTML = '<div class="card"><div class="empty">' + (queue.length ? 'Terminé : ' + done + ' client(s) relancé(s) aujourd\'hui.' : 'Personne à relancer pour ce choix.') + '</div></div>'; return; }
      var c = queue[i], msg = relMsg(c.name, c.due, c.open);
      el.innerHTML = '<div class="grid4"><div class="card kpi"><div class="t">À relancer</div><div class="v">' + queue.length + '</div><div class="small muted">' + a.fmt(tot) + ' F en tout</div></div><div class="card kpi"><div class="t">Relancés maintenant</div><div class="v ok">' + done + '</div></div></div>' +
        (auto && i === 0 ? '<div class="card pad stack"><b>Envoi automatique WhatsApp</b><div class="small muted">Le message court et aimable part tout seul depuis le numéro des rappels, à chacun des ' + queue.length + ' client(s) de la liste. Les clients répondent au ' + esc(W.reply) + '.</div><button class="btn full wa" id="rlAll">Envoyer à tous automatiquement (' + queue.length + ')</button><div class="small muted" id="rlAllSt"></div></div>' : '') +
        '<div class="card"><div class="card-h">Client ' + (i + 1) + ' sur ' + queue.length + '</div><div style="padding:12px 14px" class="stack">' +
        '<div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><div><b style="font-size:17px">' + esc(c.name) + '</b><div class="small muted">' + esc(prettyPhone(c.key)) + ' · ' + plur(c.open.length, 'facture') + ' · plus ancienne : ' + c.late + ' jours' + (c.last ? ' · dernière relance le ' + esc(new Intl.DateTimeFormat('fr-FR').format(new Date(c.last))) : '') + '</div></div><b style="font-size:20px;color:var(--orange)">' + a.fmt(c.due) + ' F</b></div>' +
        '<div class="note" style="white-space:pre-line">' + esc(msg) + '</div>' +
        '<button class="btn full wa" id="rlGo">Envoyer le rappel (numéro de l\'entreprise)</button>' +
        '<div class="row" style="gap:8px"><button class="btn ghost grow" id="rlPdf">Envoyer aussi le relevé PDF</button><button class="btn ghost grow" id="rlNext">Passer ce client</button></div></div></div>';
      /* Tous les envois passent par le logiciel : le rappel part du numéro de l'entreprise. */
      el.querySelector('#rlGo').onclick = function () { var b = this; b.disabled = true; b.textContent = 'Envoi…'; waSendOne(c, 'whatsapp').then(function () { done++; a.log('relance', a.myName() + ' a relancé ' + c.name + ' (' + a.fmt(c.due) + ' F)'); a.toast('Rappel envoyé depuis le numéro de l\'entreprise'); i++; draw(); }, function (e) { b.disabled = false; b.textContent = 'Réessayer'; a.toast('Non envoyé : ' + ((e && e.error) || 'erreur')); }); };
      el.querySelector('#rlNext').onclick = function () { i++; draw(); };
      var all = el.querySelector('#rlAll');
      if (all) all.onclick = function sendAll() {
        if (!sendAll.ok) { a.ask('Envoyer le rappel WhatsApp à ' + queue.length + ' client(s) maintenant ?', 'Envoyer').then(function (ok) { if (ok) { sendAll.ok = 1; sendAll.call(all); } }); return; } sendAll.ok = 0;
        var st = el.querySelector('#rlAllSt'); all.disabled = true; all.textContent = 'Envoi en cours…';
        waSendAll(queue, function (ok, fail, n) { st.textContent = ok + ' envoyé(s), ' + fail + ' échec(s) sur ' + n; }).then(function (r) {
          done += r.ok; all.textContent = 'Terminé : ' + r.ok + ' envoyé(s)';
          st.innerHTML = r.errs.length ? esc(r.errs.slice(0, 5).join(' · ')) : 'Tout est parti. Chaque envoi est noté dans la fiche du client et dans le Journal.';
          if (r.ok) setTimeout(build, 1500);
        });
      };
      el.querySelector('#rlPdf').onclick = function () {
        var D = window.SU_DOCS, b = this; if (!D) return;
        D.busy(b, function () { return D.openFor(c.key).then(function (items) { return D.statements({ client: { name: c.name, phone: prettyPhone(c.key) }, items: items }, 'Releve-' + c.name.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 30), function (co, due) { return coMsg(msg, co, due); }, c.key); }); });
      };
    };
    document.getElementById('rlF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; rel.f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); build(); };
    document.getElementById('rlS').onchange = function () { rel.skip = +this.value; build(); };
    a.sub(a.live('clients').onSnapshot(function (q) { cl = {}; q.forEach(function (d) { cl[d.id] = d.data(); }); var first = !clOk; clOk = true; if (first) build(); }, function () { clOk = true; build(); }));
    watchDebts(function (d) { var first = !debts; debts = d; if (first) build(); });
  }
  function dateOf(s) { return s.oldAt ? new Date(s.oldAt) : (A().toDate(s.at) || new Date()); }
  /* Habitudes de paiement : visibles seulement par le gérant et le compte de l'entreprise, jamais imprimées pour le client. */
  function habits(mine, pays, info, sales) {
    var a = A(), esc = a.esc, d = function (x) { return a.cap(new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(x)); };
    var firsts = mine.map(dateOf).concat(sales.map(dateOf));
    (info && info.hist || []).forEach(function (h) { var m = String(h.d || '').split('/'); if (m.length === 3) firsts.push(new Date(+m[2], m[1] - 1, +m[0])); });
    var since = firsts.length ? new Date(Math.min.apply(null, firsts)) : null;
    var lastP = pays.filter(function (p) { return +p.amount > 0 && !p.avcIn && !p.avcOf && !p.off; }).sort(function (x, y) { return (a.toDate(y.at) || 0) - (a.toDate(x.at) || 0); })[0];
    var closed = mine.filter(function (s) { return s.left <= 0; }).map(function (s) { var mp = pays.filter(function (p) { return p.saleId === s.id && +p.amount > 0; }).map(function (p) { return a.toDate(p.at) || 0; }); return mp.length ? (Math.max.apply(null, mp) - dateOf(s)) / 86400000 : null; }).filter(function (x) { return x !== null; });
    var avg = closed.length ? Math.round(closed.reduce(function (t, x) { return t + x; }, 0) / closed.length) : null, onTime = closed.filter(function (x) { return x <= 30; }).length;
    var open = mine.filter(function (s) { return s.left > 0; }), oldest = open.length ? Math.max.apply(null, open.map(function (s) { return Math.floor((Date.now() - dateOf(s)) / 86400000); })) : 0;
    var hist = (info && info.hist) || [], hPaid = hist.filter(function (h) { return !(h.r > 0); }).length;
    var row = function (k, v, c) { return '<div class="item"><span class="grow muted small">' + k + '</span><b' + (c ? ' style="color:var(--' + c + ')"' : '') + '>' + v + '</b></div>'; };
    return '<div class="card"><div class="card-h">Habitudes de paiement <span class="badge grey">visible par vous seulement</span></div><div class="list">' +
      (since ? row('Client depuis', esc(d(since))) : '') +
      row('Dernier paiement', lastP ? esc(a.fmt(lastP.amount)) + ' F le ' + esc(new Intl.DateTimeFormat('fr-FR').format(a.toDate(lastP.at) || new Date())) : 'aucun') +
      (avg !== null ? row('Paie en moyenne', 'en ' + avg + ' jour' + (avg > 1 ? 's' : '')) : '') +
      (closed.length ? row('Factures à crédit payées à temps (30 jours)', onTime + ' sur ' + closed.length, onTime === closed.length ? 'vert' : 'orange') : '') +
      (open.length ? row('Plus ancienne facture à payer', oldest + ' jour' + (oldest > 1 ? 's' : ''), oldest > 30 ? 'orange' : '') : '') +
      (hist.length ? row('Historique des achats', hist.length + ' facture' + (hist.length > 1 ? 's' : '') + ', ' + hPaid + ' payée' + (hPaid > 1 ? 's' : '') + ' en entier', hPaid === hist.length ? 'vert' : '') : '') +
      '</div></div>';
  }
  /* L'ancien logiciel mettait la voiture dans le nom (« DR ABDOULAYE DIOP X4 G02 AA 552 MZ ») :
     on sépare la personne et le véhicule (modèle + matricule). */
  var PLATE = /\b([A-Z]{2})[\s-]*(\d{3,4})[\s-]*([A-Z]{1,2})\b/;
  var CARW = /(^|[\s\/,(-])(X[1-7]|S[1-8]|M[1-8]|Z[1-4]|I[3-8]|SERIE|BMW|MINI|MERCEDES|TOYOTA|KIA|HYUNDAI|RANGE|PEUGEOT|[EFG]\d{2}|\d{3}[IDE]X?)(?=$|[\s\/,)-])/;
  function hasCar(t) { return PLATE.test(t) || CARW.test(t); }
  function parseName(name) {
    var s = String(name || '').toUpperCase().replace(/\s+/g, ' ').trim(), cut = s.length, m, i = s.indexOf('/');
    if (i > 0 && hasCar(s)) cut = i; /* « PAPE SECK /AEROPORT » : pas de voiture, le nom reste entier (v1005) */ m = PLATE.exec(s); if (m && m.index < cut) cut = m.index; m = CARW.exec(s); if (m && m.index + m[1].length < cut) cut = m.index + m[1].length;
    var person = s.slice(0, cut).replace(/[\s\/,-]+$/, '').trim(), rest = s.slice(cut).replace(/^[\s\/,-]+/, '').trim();
    if (person.length < 2) { /* le nom commence par la voiture : la personne est dans un autre morceau (« X6 E71 AA 929 EM / THIAM ») */
      var pl = PLATE.exec(s), t = s.replace(PLATE, ' ').split(/[\s\/,]+/).filter(Boolean), TOK = /^(X[1-7]|S[1-8]|M[1-8]|Z[1-4]|I[3-8]|SERIE|BMW|MINI|MERCEDES|TOYOTA|KIA|HYUNDAI|RANGE|PEUGEOT|[EFG]\d{2}|[NBS]\d{2}[A-Z]?|V\d{1,2}|\d{2,3}[IDE]X?|MANUEL|AUTO|AUTOMATIQUE)$/;
      person = t.filter(function (w) { return !TOK.test(w); }).join(' ');
      rest = t.filter(function (w) { return TOK.test(w); }).join(' ') + (pl ? ' ' + pl[0] : '');
    }
    /* Pas de vraie personne (seulement un matricule ou des codes de voiture) : on laisse vide. */
    if (PLATE.test(person) || !/[A-Z]{3,}/.test(person.replace(/\b(X[1-7]|S[1-8]|[EFG]\d{2}|[NBS]\d{2}[A-Z]?|\d{2,3}[IDE]X?|BMW)\b/g, ''))) person = '';
    var pm = PLATE.exec(rest);
    return { person: person, car: rest ? { plate: pm ? pm[1] + ' ' + pm[2] + ' ' + pm[3] : '', desc: rest.replace(PLATE, '').replace(/[\/\s]+/g, ' ').trim() } : null };
  }
  function personKey(p) { return String(p || '').toUpperCase().replace(/\b(MR|MME|MLLE|M|DR|DOCTEUR|EL|HADJI|EL HADJI)\b\.?/g, ' ').replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  /* Catégorie du client (demande de Mandiaye, 09/12/2026) : Particulier, Entreprise ou Garagiste (champ cat). Sans choix enregistré,
     le logiciel devine d'après le nom (même règle que cliGuess() du relais) et Mandiaye corrige dans « Modifier ». */
  var CATS = [['particulier', 'Particulier'], ['entreprise', 'Entreprise'], ['garagiste', 'Garagiste']];
  function catGuess(nm) {
    var t = ' ' + String(nm || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ') + ' ';
    return /\s(GARAGE|GARAGISTE|MECANICIEN|MECANO|TOLIER|TOLERIE|CARROSSERIE|CARROSSIER|DEPANNAGE)\s/.test(t) ? 'garagiste' :
      /\s(SARL|SUARL|SAS|SASU|SA|GIE|SCI|SOCIETE|STE|ETS|ETABLISSEMENTS?|ENTREPRISES?|GROUPE|GROUP|AGENCE|CABINET|BANQUE|BANK|HOTEL|ONG|ASSOCIATION|AMBASSADE|MINISTERE|COMPANY|CIE|SERVICES?|TRANSPORTS?|LOGISTIQUE|INDUSTRIES?|CONSTRUCTION|BTP|IMMOBILIER|HOLDING|INTERNATIONAL|CORPORATION|LTD|UNIVERSITE|ECOLE|INSTITUT|CLINIQUE|HOPITAL|PHARMACIE|FONDATION|LEADER)\s/.test(t) ? 'entreprise' : 'particulier';
  }
  function catOf(c) { return c && CATS.some(function (x) { return x[0] === c.cat; }) ? c.cat : catGuess(c && (c.name || '') + ' ' + (c.oldName || '')); }
  function catTxt(k) { return (CATS.filter(function (x) { return x[0] === k; })[0] || [0, ''])[1]; }
  function catChip(c, k) { var g = !(c && c.cat); return '<span class="cl-i cl-cat"' + (g ? ' title="Catégorie devinée d\'après le nom : à confirmer dans « Modifier »" style="opacity:.7"' : '') + '>' + IC.tag + '<span>' + esc0(catTxt(k)) + (g ? ' ?' : '') + '</span></span>'; }
  /* Fiche d'un client lue sans ouvrir la page Clients (factures PDF, caisse) : la liste déjà chargée par live('clients'). */
  /* La fiche d'un client, toujours à jour (demande du propriétaire, 12/12/2026 : « les remises ne viennent pas des fois ») :
     la liste vient de live('clients'), relue dès qu'elle change (avant, une remise mise sur la fiche n'était vue qu'au prochain démarrage),
     et une fiche « <numéro>-e » / « <numéro>-p » (même numéro qu'une entreprise) est bien trouvée. */
  function clMap() {
    var a = A(), q = a.liveSnap && a.liveSnap('clients');
    if (q && q !== LC.qD) { var m = {}; q.forEach(function (d) { m[d.id] = d.data(); }); LC.cl = m; LC.qD = q; }
    if (!q && !LC.on) { LC.on = 1; try { a.live('clients').onSnapshot(function () {}); } catch (e) {} }
    return LC.cl || null;
  }
  function clDoc(k) {
    var m = clMap(), raw = String(k || ''); if (!m || !raw) return null;
    if (/^\d{11,15}-[ep]$/.test(raw) && m[raw]) return m[mainOf(m, raw)] || m[raw];
    k = keyOf(raw); return k ? m[mainOf(m, k)] || m[k] || null : null;
  }
  /* Attendre que la liste des clients soit là (au plus 8 s) : la remise d'un garagiste n'est plus oubliée juste après l'ouverture du logiciel. */
  function ready() {
    if (clMap()) return Promise.resolve(true);
    return new Promise(function (ok) { var n = 0, t = setInterval(function () { if (clMap() || ++n > 40) { clearInterval(t); ok(!!LC.cl); } }, 200); });
  }
  /* Lignes à écrire sous le client sur les factures et devis : société, NINEA et RCCM d'une entreprise (mentions demandées au Sénégal). */
  function proLines(cli) { var c = clDoc(cli && (cli.key || cli.phone)); if (!c || catOf(c) !== 'entreprise') return []; return [c.company && c.company !== c.name ? c.company : '', c.ninea ? 'NINEA : ' + c.ninea : '', c.rccm ? 'RCCM : ' + c.rccm : '', c.contact ? 'Contact : ' + c.contact : ''].filter(Boolean); }
  /* Remise habituelle d'un garagiste (en %), proposée toute seule à la caisse. */
  function remiseOf(k) { var c = clDoc(k); return c && catOf(c) === 'garagiste' ? Math.max(0, Math.min(50, +c.remise || 0)) : 0; }
  /* Prix d'une pièce pour ce client (garagiste : sa remise habituelle), partout où l'on ajoute une pièce (caisse, devis, facture, atelier).
     Jamais sous le prix minimum ; ceux qui ne voient pas les prix minimum gardent le prix normal (ask : à voir avec Mandiaye). */
  function remPrice(k, p, price) {
    return ready().then(function () {
      var r = k ? remiseOf(k) : 0, St = window.SU_STOCK; price = Math.round(+price || 0);
      if (!(r > 0) || !p || p.own || p.unit === 'service' || !(price > 0)) return { price: price, r: 0 };
      if (!St || !St.canCost || !St.canCost() || !St.minOf) return { price: price, r: r, ask: true };
      var want = Math.round(price * (1 - r / 100));
      return St.minOf(p.id || p.pid).then(function (m) { var np = m.min > 0 && want < m.min ? m.min : want; return np < price ? { price: np, r: r, min: np > want } : { price: price, r: 0 }; }).catch(function () { return { price: price, r: 0 }; });
    });
  }
  function remToast(x, name, before) { var a = A(); if (x.ask) a.toast('Client garagiste : remise habituelle ' + x.r + ' %, à voir avec Mandiaye'); else if (x.r) a.toast('Remise garagiste ' + x.r + ' % : ' + a.fmt(x.price) + ' F au lieu de ' + a.fmt(before) + ' F' + (x.min ? ' (prix minimum)' : '')); }
  function esc0(t) { return String(t).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); }
  /* Prénom écrit proprement : première lettre en majuscule, le reste en minuscules (« ASMAOU » ou « asmaou » → « Asmaou », « mame diarra » → « Mame Diarra ») ;
     demande du propriétaire, 12/12/2026 : « prénom après nom, qu'il respecte aussi majuscules et minuscules ». */
  function prenom(x) { return String(x || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s'’-])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }); }
  /* Nom de la personne : le Prénom puis le Nom, chacun avec la 1re lettre en majuscule (« Asmaou Dieme », demande du propriétaire du 12/12/2026 : « Dieme, pas DIEME ») ; avant : le NOM en majuscules (toujours dans cet ordre, « Asmaou DIEME », demande du propriétaire du 12/12/2026 : « ça doit être prénom nom ») quand la fiche les a ; sinon comme avant. */
  /* Prénom et nom à leur place (demande du propriétaire, 16/12/2026 : « les prénoms ne doivent pas être enregistrés à la place des noms ») :
     avant, un client choisi à la vente gardait tout son nom dans la case Nom (« MANDIAYE MBOW » en Nom, Prénom vide), et des prénoms étaient
     écrits dans Nom (Prénom « MBAYE », Nom « MORIBA »). Le logiciel connaît les noms de famille et les prénoms courants du Sénégal et des pays voisins :
     il sépare un nom écrit d'un seul tenant (« Moussa Diop », « DIOP MOUSSA »), remet un prénom et un nom inversés à leur place, enlève un nom écrit
     deux fois et met un titre (Mr, Mme, Maître…) devant le prénom. Un nom qu'il ne connaît pas n'est jamais changé tout seul (guess). */
  var PN_FAM = 'AGNE ANNE AW BA BAH BADIANE BADJI BALDE BARRY BASSENE BATHILY BEYE BIAYE BODIAN BOUSSO BOYE CAMARA CISS CISSE CISSOKHO COLY COULIBALY DABO DANFA DEMBELE DEME DIA DIABY DIACK DIAGNE DIAKHATE DIAKHITE DIAKITE DIALLO DIAME DIAO DIARRA DIATTA DIAW DIAWARA DIBA DIEDHIOU DIEME DIENG DIEYE DIONE DIONGUE DIOP DIOUCK DIOUF DIOUM DJIBA DOUCOURE DRAME FADIGA FALL FAM FATY FAYE FOFANA GADIAGA GADIO GAKOU GASSAMA GAYE GNING GNINGUE GOMIS GOUDIABY GUENE GUEYE GUISSE HANNE KA KAMARA KANDE KANDJI KANE KANOUTE KANTE KASSE KEBE KEITA KHOUMA KONATE KONE KONTE KOUYATE LAM LEYE LO LOUM LY MANE MANGA MANGANE MBACKE MBALLO MBAYE MBENGUE MBODJ MBODJI MBOUP MBOW MBOYE MENDY NDAO NDIATH NDIAYE NDIONE NDIONGUE NDIOUR NDIR NDONG NDOUR NDOYE NGAIDE NGOM NGUER NGUIRANE NIANE NIANG NIASS NIASSE PENE POUYE SADIO SAGNA SAGNE SAKHO SALL SAMB SAMBE SAMBOU SANE SANGARE SANOGO SARR SECK SECKE SEMBENE SENE SENGHOR SEYE SIDIBE SISSOKO SOCK SONKO SOUANE SOUGOU SOUMARE SOW SY SYLLA TALL TAMBA TAMBIDOU TANDIAN THIAM THIAO THIAW THIONGANE THIOUB THIOUNE TINE TOUNKARA TOURE TRAORE WADE WANE WILLANE WONE YADE BAMBA SOURANG MBAINGUE MBEINGUE DIOUME MBOUPE KOUKA KOUNTA GUINDO BASSE DABAKH DAF SAMACKE'.split(' ');
  var PN_FN = 'ABABACAR ABDALLAH ABDEL ABDOU ABDOUL ABDOULAYE ABDOURAHIM ABDOURAHMANE ABDOURAKHMANE ABLAYE ABOO ABOU ADAMA ADJI AHMADOU AHMED AHMET AICHA AIDA AISSA AISSATOU ALASSANE ALI ALIOU ALIOUNE ALPHA AMADOU AMATH AMETH AMINA AMINATA AMY ANTA ARONA ASMA ASMAOU ASSANE ASTOU AWA AZIZ BABA BABACAR BABOU BACHIR BAMBA BARA BINETA BINTA BIRAHIM BIRAME BIRANE BOUBACAR BOUNA CHEIKH CHEIKHOU CHEIKHOUNA CODOU COUMBA DAOUDA DEMBA DIEYNABA DJIBRIL EL ELHADJ ELHADJI ELIMANE FABI FALLOU FANTA FATA FATIMA FATOU FATOUMATA GORA HABIB HABIBOU HADJ HADJI HAMED HAMIDOU IBOU IBRAHIM IBRAHIMA IDRISSA ISMAILA ISSA ISSAKHA JEAN JOSEPH KADIATOU KADY KARIM KHADIJA KHADIM KHADY KHALIFA KHALIFOU KINE LAMINE LATYR MACKY MADICKE MAFOUDIA MAGATTE MAGUETTE MAIMOUNA MALICK MAMA MAMADOU MAME MAMOUDOU MAMOUR MANDIAYE MANSOUR MAREME MARIAMA MARIE MARIEME MARIETOU MASSAMBA MATAR MBAYE MBACKE MODOU MOHAMADOU MOHAMED MOHAMMED MOMAR MOMODOU MOR MORIBA MOUHAMADOU MOUHAMED MOUHAMETH MOUHAMMED MOUHMETH MOUSSA MOUSTAPHA NAFISSATOU NDEYE NDIAGA NGONE NOROU OMAR OUMAR OUMOU OUSMANE OUSSEYNOU PAPA PAPE PATHE PAUL PIERRE RACINE RAMATA RAMATOULAYE ROKHAYA SAER SALIF SALIMATA SALIOU SAMBA SERIGNE SEYDINA SEYDOU SEYNABOU SHUAIBOU SIDI SIDY SOKHNA SOULEYMANE TALLA TAPHA THIERNO TIDIANE TIDJANE YACINE YAYA YOUSSOU YOUSSOUPHA ZEYNAB ZEYNABOU ABO AKHMADOU ANDRE ASS BADARA BAKHAO BAYE BINTOU CELLOU CHARLI CHARLIE CHEIKHTIDIANE CHERIF DAME DJILY EDMOND EDMONE IDIRISA IDRISA IDY ISSO KHADIME KHALIL KHALILOULAHI MADIOR MADOU MAKHTAR MAKHTARE MARE MASSAL MOCKHTAR MOKHTAR NGALA PARFAIT SENY SIMON SONHIBOU THIAT'.split(' ');
  var PNF = {}, PNP = {}, PNT = {};
  PN_FAM.forEach(function (w) { PNF[w] = 1; }); PN_FN.forEach(function (w) { PNP[w] = 1; });
  'MR M MME MLLE MADAME MONSIEUR MADEMOISELLE MAITRE ME DR DOCTEUR PR PROFESSEUR'.split(' ').forEach(function (w) { PNT[w] = 1; });
  function pnK(w) { return String(w || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, ''); }
  function pnTok(s) { return String(s || '').replace(/\.(?=[^\s.])/g, '. ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); }
  function pnKs(s) { return pnTok(s).map(pnK).join(' '); }
  function isFam(w) { return !!PNF[pnK(w)]; } function isFn(w) { return !!PNP[pnK(w)]; } function isT(w) { return !!PNT[pnK(w)]; }
  function famOnly(w) { return isFam(w) && !isFn(w); } function fnOnly(w) { return isFn(w) && !isFam(w); } function amb(w) { return isFam(w) && isFn(w); }
  function pureFn(t) { return t.length > 0 && t.every(fnOnly); } function allFam(t) { return t.length > 0 && t.every(isFam); }
  /* Un nom écrit d'un seul tenant → { first, last, guess } (guess : le logiciel n'est pas sûr, il ne l'enregistre pas tout seul). */
  function pnSplit(s) {
    var t = pnTok(s).filter(function (x) { return !/\d{5,}/.test(x); }), ti = [], r;
    while (t.length > 1 && isT(t[0])) ti.push(t.shift());
    var n = t.length, L = t[n - 1], F0 = t[0], mid = t.slice(0, -1), rest = t.slice(1);
    if (!n) r = { first: '', last: '', guess: true };
    else if (n === 1) r = fnOnly(L) ? { first: L, last: '' } : { first: '', last: L, guess: !isFam(L) };
    else if (famOnly(L)) r = { first: mid.join(' '), last: L, guess: mid.every(famOnly) }; /* « Moussa Diop » */
    else if (famOnly(F0) && rest.some(isFn) && !rest.some(famOnly)) r = { first: rest.join(' '), last: F0 }; /* « DIOP MOUSSA » (ordre d'avant) */
    else if (amb(L) && mid.every(isFn)) r = { first: mid.join(' '), last: L }; /* « Moriba Mbaye », « Mame Mbacke » */
    else if (amb(F0) && rest.every(fnOnly)) r = { first: rest.join(' '), last: F0 }; /* « MBAYE MORIBA » */
    else if (t.every(isFn)) r = { first: t.join(' '), last: '' }; /* « Abdou Aziz » : que des prénoms */
    else r = famOnly(F0) ? { first: rest.join(' '), last: F0, guess: true } : { first: mid.join(' '), last: L, guess: true };
    if (ti.length) r.first = ti.concat(pnTok(r.first)).join(' ');
    if (/\d/.test(s)) r.guess = true;
    return r;
  }
  /* Prénom et nom déjà écrits dans leurs cases → remis à leur place. */
  function pnFix(f, l) {
    var half = function (s) { var t = pnTok(s), n = t.length; return n >= 2 && n % 2 === 0 && pnKs(t.slice(0, n / 2).join(' ')) === pnKs(t.slice(n / 2).join(' ')) ? t.slice(0, n / 2).join(' ') : t.join(' '); };
    var nodig = function (s) { return pnTok(s).filter(function (x) { return !/\d{5,}/.test(x); }).join(' '); };
    var untit = function (s, ti) { var t = pnTok(s); while (t.length > 1 && isT(t[0])) { var x = t.shift(); if (!ti.some(function (y) { return pnK(y) === pnK(x); })) ti.push(x); } return t.join(' '); };
    var cut = function (a0, b0) { var A0 = pnTok(a0), B0 = pnKs(b0), K0 = A0.map(pnK); for (var i = 0, n = B0.split(' ').length; i + n <= K0.length; i++) if (K0.slice(i, i + n).join(' ') === B0) return A0.slice(0, i).concat(A0.slice(i + n)).join(' '); return a0; };
    var dig = /\d/.test(String(f || '') + String(l || '')), ti = [];
    f = untit(nodig(half(f)), ti); l = untit(nodig(half(l)), ti); /* un titre (Mr, Mme, Maître…) va devant le prénom */
    var run = function (f, l, deep) {
      var Kf = pnKs(f), Kl = pnKs(l), tf = pnTok(f), tl = pnTok(l);
      if (!Kf && !Kl) return { first: '', last: '', guess: true };
      if (Kf && Kl && Kf === Kl) return pnSplit(l); /* le même nom dans les deux cases */
      if (Kf && Kl && !deep && (' ' + Kl + ' ').indexOf(' ' + Kf + ' ') >= 0) return run(f, cut(l, f), 1); /* Nom « DIOP NOROU », Prénom « NOROU » */
      if (Kf && Kl && !deep && (' ' + Kf + ' ').indexOf(' ' + Kl + ' ') >= 0) return run(cut(f, l), l, 1);
      if (!Kf) return pnSplit(l); /* tout le nom dans la case Nom */
      if (!Kl) return tf.every(famOnly) ? { first: '', last: f } : tf.length > 1 ? pnSplit(f) : { first: f, last: '' };
      if (pureFn(tl) && allFam(tf)) return { first: l, last: f }; /* inversés : Prénom « MBAYE », Nom « MORIBA » */
      return { first: f, last: l };
    };
    var r = run(f, l); r = { first: ti.concat(pnTok(r.first)).join(' '), last: r.last, guess: !!r.guess || dig };
    return r;
  }
  /* Une entreprise (ou un garage) garde son nom entier : pas de prénom. */
  function pnCo(c) { return !!(c && (c.company || c.cat === 'entreprise' || catGuess([c.name, c.lastName, c.firstName].join(' ')) !== 'particulier')); }
  /* Une entreprise et un particulier peuvent avoir le même numéro : ce sont deux clients, jamais mélangés (Cheikh, 25/12/2026, v1005). Vrai quand le nom écrit
     n'est pas du même genre que la fiche (raison sociale sur la fiche d'une personne, ou l'inverse), ou n'a aucun mot en commun avec elle : la question
     « Est-ce le même client ? » est posée. Une fiche sans vrai nom (« À COMPLÉTER », seulement une voiture) se nomme librement. */
  function nmNear(x, y) { var w = function (t) { return twN(t).split(' ').filter(function (z) { return z.length > 1 && !isT(z); }); }, a = w(x), b = w(y); return !a.length || !b.length || a.some(function (p) { return b.some(function (q) { return p === q || (p.length > 3 && q.length > 3 && p.slice(0, 4) === q.slice(0, 4)); }); }); }
  function mixC(c, nm, co) {
    var o = c ? personOf(c) || '' : ''; nm = String(nm || '').trim(); if (!o || !nm || /COMPL[ÉE]TER/i.test(o) || (!c.lastName && !c.company && !parseName(c.name).person) || twN(o) === twN(nm)) return false;
    return (!!c.company || catOf(c) === 'entreprise') !== (co == null ? catGuess(nm) === 'entreprise' : !!co) || !nmNear(o + ' ' + (c.name || ''), nm);
  }
  function mixed(k, nm, co) { var m = clMap(), c = m && m[k]; if (c && c.mergedInto) c = m[mainOf(m, k)] || c; return !!c && mixC(c, nm, co); }
  /* Une société ou un garage écrit dans la case Nom garde ses majuscules (« ABC SARL », avant « Abc Sarl », v1005) ; une personne : prenom(). */
  function wrN(x, all) { return catGuess(all || x) === 'particulier' ? prenom(x) : String(x || '').trim().replace(/\s+/g, ' '); }
  function pnFmt(s) { return /\d/.test(s) ? String(s || '').trim() : prenom(s); }
  /* Le prénom et le nom d'une fiche (client, véhicule, réparation), pour remplir les cases. */
  function pnOf(c) {
    c = c || {}; var nm = c.name || c.clientName || '';
    if (pnCo(c)) return { co: true, first: '', last: c.company || [c.firstName, c.lastName].filter(Boolean).join(' ') || c.person || parseName(nm).person || nm, guess: false }; /* sans la voiture écrite dans le nom (« AB IMMOBILIER KIA ») */
    if (c.lastName || c.firstName) { var f0 = c.firstName || '', l0 = c.lastName || '', r = pnFix(f0, l0); if (!pnSame(r, f0, l0)) r = { first: f0, last: l0, guess: true }; return { first: pnFmt(r.first), last: pnFmt(r.last), guess: !!r.guess }; }
    var p = c.person || parseName(nm).person; if (!p) return { first: '', last: nm, guess: true };
    var s = pnSplit(p); if (!pnSame(s, '', p)) s = { first: '', last: p, guess: true }; return { first: pnFmt(s.first), last: pnFmt(s.last), guess: !!s.guess };
  }
  /* Les mêmes mots, dans le même ordre : séparer prénom et nom ne change rien à ce qui se lit (v1005). */
  function pnSame(r, f, l) { return pnKs([r.first, r.last].join(' ')) === pnKs([f, l].join(' ')); }
  /* Les cases Prénom et Nom d'une fenêtre : en les quittant, ce qui est sûr est remis à sa place, avec un mot pour le dire.
     Une seule fois : si la personne remet autre chose, le logiciel la laisse faire. */
  function pnNote(li, t) {
    var h = li.closest('.grid2f') || li.closest('label') || li, n = h.nextElementSibling && h.nextElementSibling.classList.contains('su-pnn') ? h.nextElementSibling : null;
    if (!n && t) { n = document.createElement('div'); n.className = 'small su-pnn'; h.parentNode.insertBefore(n, h.nextSibling); }
    if (n) { n.textContent = t || ''; n.hidden = !t; }
  }
  function pnRun(fi, li, o) {
    if (!fi || !li || fi.dataset.pnno || (o && o.skip && o.skip())) return false;
    pnNote(li, ''); var f = fi.value.trim(), l = li.value.trim(), tf = pnTok(f), tl = pnTok(l);
    if (/\d/.test(f + l) || !((f && l) || (l && (tl.length > 1 || pureFn(tl))) || (f && tf.length > 1))) return false;
    var r = pnFix(f, l); if (r.guess) return false;
    var nf = prenom(r.first), nl = prenom(r.last); if (pnKs(nf) === pnKs(f) && pnKs(nl) === pnKs(l)) return false;
    /* Ce qui se lit changerait (prénom et nom inversés, mot écrit deux fois) : on propose seulement, avec une touche ; rien ne change sans elle (v1005). */
    if (!pnSame({ first: nf, last: nl }, f, l)) {
      pnNote(li, 'Prénom et nom inversés ? '); var nt = (li.closest('.grid2f') || li.closest('label') || li).nextElementSibling, bt = document.createElement('button');
      bt.type = 'button'; bt.className = 'btn sm ghost'; bt.setAttribute('data-noic', ''); bt.textContent = 'Mettre « ' + [nf, nl].filter(Boolean).join(' ') + ' »';
      bt.onclick = function () { fi.value = nf; li.value = nl; fi.dataset.pnno = '1'; pnNote(li, ''); [fi, li].forEach(function (e) { try { e.dispatchEvent(new Event('input', { bubbles: true })); } catch (x) {} }); }; if (nt && nt.classList.contains('su-pnn')) nt.appendChild(bt);
      return false;
    }
    fi.value = nf; li.value = nl; fi.dataset.pnno = '1'; li.dataset.pnAt = String(Date.now());
    pnNote(li, !nl ? '« ' + nf + ' » est un prénom : il est dans la case Prénom. Écrivez le nom de famille dans Nom (ou laissez vide).' : '✓ Prénom et nom séparés : Prénom « ' + nf + ' », Nom « ' + nl + ' ». Si ce n\'est pas juste, corrigez : le logiciel ne les changera plus.');
    [fi, li].forEach(function (e) { try { e.dispatchEvent(new Event('input', { bubbles: true })); } catch (x) {} });
    return true;
  }
  function pnWire(fi, li, o) {
    if (!fi || !li || li._pnW) return; li._pnW = 1;
    var go = function () { pnRun(fi, li, o); }; fi.addEventListener('change', go); li.addEventListener('change', go);
  }
  function pnReset(fi, li) { if (fi) delete fi.dataset.pnno; if (li) { delete li.dataset.pnAt; pnNote(li, ''); } }
  /* Juste remis à leur place en touchant « Enregistrer » : on s'arrête une fois pour que la personne le voie. */
  /* Le nom écrit par la personne reste comme elle l'a écrit (Mandiaye, 25/12/2026 : « certains noms des clients changent par rapport à ce qu'il avait écrit », v1005) :
     la remise en ordre des fiches faite toute seule chaque jour (pnRepair, v838) est retirée ; elle défaisait aussi une correction faite à la main. Ne pas la remettre. */
  function pnHold(li) { var t = li && +li.dataset.pnAt; if (t && Date.now() - t < 2500) { delete li.dataset.pnAt; return true; } return false; }
  function personOf(c) {
    if (c && c.company) return c.company; /* la raison sociale écrite, jamais l'ancien nom de la personne (v1005 : « 2S COM SUARL » s'affichait « ALIOUNE BADARA SYLLA ») */
    if (c && c.lastName) return (pnCo(c) ? [c.firstName, c.lastName] : [pnFmt(c.firstName || ''), pnFmt(c.lastName)]).filter(Boolean).join(' '); /* dans l'ordre écrit : plus jamais inversé tout seul (v1005) */
    var p = (c && (c.person || parseName(c.name).person)) || (c && c.name) || ''; return p && c && catOf(c) === 'particulier' && /[A-Za-zÀ-ÿ]/.test(p) && !/\d/.test(p) ? prenom(p) : p; } /* partout dans le logiciel : un particulier écrit « DIOP MOUSSA » s'affiche « Diop Moussa » (demande du propriétaire, 12/12/2026) ; entreprises, garagistes et noms avec chiffres restent comme écrits */
  /* La voiture écrite dans le nom d'une fiche. Quand le nom a été corrigé avec « Modifier », le nom de l'ancien logiciel
     est gardé dans oldName : la voiture reste affichée et rien n'est perdu. */
  function carOfDoc(c) { return parseName(c && c.name).car || (c && c.oldName ? parseName(c.oldName).car : null); }
  /* Petits dessins des liens discrets (12 px, couleur du texte) : téléphone, voiture, facture, calendrier, crayon. */
  var IC = (function () {
    var s = function (p) { return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
    return { tag: s('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.5"/>'), tel: s('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'), car: s('<path d="M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11"/><rect x="3" y="11" width="18" height="6" rx="2"/><path d="M7 17v2M17 17v2"/>'), doc: s('<path d="M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21z"/><path d="M10 8h4M10 12h4"/>'), cal: s('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>'), pen: s('<path d="M4 20h4L19 9l-4-4L4 16z"/>') };
  })();
  var plur = function (n, w) { return n + ' ' + w + (n > 1 ? 's' : ''); };
  /* Un petit lien discret : dessin + texte. */
  function chip(ic, txt, cls, attr) { return '<span class="cl-i' + (cls ? ' ' + cls : '') + '"' + (attr || '') + '>' + IC[ic] + '<span>' + txt + '</span></span>'; }
  /* Factures de l'ancien logiciel notées sur des fiches (les factures du nouveau logiciel s'y ajoutent : même compte dans la liste et dans la fiche). */
  function histCount(docs) { return (docs || []).reduce(function (t, c) { return t + (c && c.histN != null ? +c.histN || 0 : ((c && c.hist) || []).length); }, 0); }
  /* Première date connue d'une fiche : sa plus ancienne facture de l'ancien logiciel (jj/mm/aaaa), ou le jour où elle a été créée. */
  function dmy(d) { var p = String(d || '').split('/'); return p.length === 3 ? +new Date(+p[2], +p[1] - 1, +p[0], 12) || 0 : 0; }
  function firstOf(c) {
    if (!c) return 0;
    if (c.__f == null) { var m = typeof c.createdAt === 'number' ? c.createdAt : (c.createdAt && c.createdAt.toMillis ? c.createdAt.toMillis() : 0); (c.hist || []).forEach(function (h) { var t = dmy(h.d); if (t && (!m || t < m)) m = t; }); c.__f = m; }
    return c.__f;
  }
  function sinceTxt(t) { return t ? new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric', timeZone: 'Africa/Dakar' }).format(new Date(t)) : ''; }
  /* Les voitures d'un client : celles écrites dans le nom de ses fiches, et celles enregistrées à l'atelier. */
  function carsOf(docs, vehs) {
    var out = [], seen = {};
    docs.forEach(function (c) { var p = carOfDoc(c); if (p) { var k = p.plate ? p.plate.replace(/\s/g, '') : p.desc; if (!seen[k]) { seen[k] = 1; out.push(p); } } });
    (vehs || []).forEach(function (v) { var k = String(v.plate || v.id).replace(/[^A-Z0-9]/gi, '').toUpperCase(); if (!seen[k]) { seen[k] = 1; out.push({ plate: v.plate || v.id, desc: [v.brand, v.model].filter(Boolean).join(' '), id: v.id, off: !!v.off, v: v }); } else out.forEach(function (o) { if (o.plate && o.plate.replace(/[^A-Z0-9]/gi, '').toUpperCase() === k) { o.id = v.id; o.off = !!v.off; o.v = v; } }); });
    return out;
  }
  /* Fiche principale d'un client (après fusion des doublons). */
  function mainOf(cl, k) { var g = 0; while (cl[k] && cl[k].mergedInto && cl[cl[k].mergedInto] && g++ < 5) k = cl[k].mergedInto; return k; }
  /* Est-ce le même client ? (Mandiaye, 24/12/2026, vocal : « quand on entre deux fois le même nom, il devrait demander si ce sont deux clients différents ; au lieu de ça il les réunit tout seul, et le numéro
     aussi », v995). Avant : « Nouveau client » dans une vente, un devis, un rendez-vous, un service ou la réception, avec un numéro déjà connu, écrivait le nouveau nom sur la fiche de l'autre client, et
     sa vente allait sur son compte. Maintenant une question s'affiche sous les cases, et rien n'est enregistré sans réponse : « Oui, c'est … » prend sa fiche ; « Non, deux clients différents » garde les
     deux, même au même numéro (la 2e fiche s'appelle <numéro>-p, ou -e pour une entreprise). Même nom et même numéro : c'est lui, rien à demander. Même règle dans le relais (cliTwinAsk).
     twins(liste des fiches [{ id, … }], { name, phone, co, self }) → { nk, num: [ids], same: [ids], hit, did } ; did : le nom de la 2e fiche si elle est encore libre. */
  function twN(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' '); }
  function twins(all, o) {
    /* Les noms sont préparés une seule fois par liste (I) : la question se recalcule à chaque lettre écrite. */
    all = all || []; var I = all._tw; if (!I) { I = { by: {}, n: {}, wa: [] }; all.forEach(function (c) { I.by[c.id] = c; I.n[c.id] = twN(personOf(c) || c.name); if (c.waPhone && !c.mergedInto) I.wa.push([keyOf(c.waPhone), c.id]); }); try { Object.defineProperty(all, '_tw', { value: I }); } catch (e) {} }
    var by = I.by, nk = keyOf(o.phone), me = twN(o.name), num = [], same = []; if (nk.length < 11) nk = '';
    var nm = function (k) { return personOf(by[k]) || by[k].name || ''; }, put = function (k) { var m = by[k] ? mainOf(by, k) : ''; if (m && m !== o.self && nm(m) && num.indexOf(m) < 0) num.push(m); };
    if (nk) { [nk, nk + '-e', nk + '-p'].forEach(put); I.wa.forEach(function (w) { if (w[0] === nk) put(w[1]); }); }
    if (me.length >= 4 && !o.onlyNum) all.forEach(function (c) { if (I.n[c.id] === me && !c.mergedInto && !c.team && c.id !== o.self && num.indexOf(c.id) < 0) same.push(c.id); });
    var d = nk ? nk + (o.co ? '-e' : '-p') : '', hit = num.filter(function (k) { return I.n[k] === me; })[0] || '';
    return { by: by, nk: nk, num: num, same: same.slice(0, 5), more: Math.max(0, same.length - 5), hit: hit, did: num.length && !by[d] ? d : '' };
  }
  /* La question, dans `box` (vide au départ). o = { all: fn → fiches ou null, read: fn → { name, phone, co, self, onlyNum }, use: fn(fiche) « c'est lui », after: fn, ask: vrai = demander aussi pour le même
     nom et le même numéro (page Clients) }. Rend { ok: fn → '' ou le message à montrer (rien n'est enregistré), key: fn → la clé à garder ('' = celle du numéro), extra: fn → cases de la 2e fiche, link: fn }. */
  var TWL = { q: null, l: null };
  function twAll() { var a = A(), q = a.liveSnap ? a.liveSnap('clients') : null; if (q && q !== TWL.q) { TWL.q = q; TWL.l = []; q.forEach(function (d) { TWL.l.push(Object.assign({ id: d.id }, d.data())); }); } return TWL.l; }
  function twinWire(box, o) {
    var a = A(), esc = a.esc, ans = null, R = null, tm = 0; if (!o.all) { o.all = twAll; ready().then(function () { if (box.isConnected) draw(); }, function () {}); }
    var sig = function (x) { return [twN(x.name), keyOf(x.phone), x.co ? 1 : 0, x.self || ''].join('|'); };
    var calc = function () { var L = o.all(), x = o.read(); R = null; if (!L || !x) return null; R = twins(L, x); R.x = x; R.s = sig(x); return R; };
    var open = function () { return !!R && (o.ask || !R.hit) && !!(R.num.length || R.same.length) && !(ans && ans.s === R.s); };
    var draw = function () {
      calc(); box.hidden = true; box.innerHTML = ''; if (!R) return;
      if (R.hit && !o.ask) { if (o.known && o.known(R.by[R.hit])) return; box.hidden = false; box.innerHTML = '<div class="note su-tw">✓ Client déjà connu : <b>&nbsp;' + esc(personOf(R.by[R.hit]) || '') + '</b></div>'; return; }
      if (!(R.num.length || R.same.length)) return;
      if (ans && ans.s === R.s) { box.hidden = false; box.innerHTML = '<div class="note su-tw"><span class="grow">Deux clients différents : chacun garde sa fiche et son compte.</span><button type="button" class="btn sm ghost" data-tw="again">Changer</button></div>'; }
      else {
        var who = function (k) { var c = R.by[k], n = waOf(k, c); return esc(personOf(c) || c.name || '') + '<small>' + esc([n ? prettyPhone(n) : 'sans numéro', c.team ? 'équipe' : catTxt(catOf(c)), c.address || ''].filter(Boolean).join(' · ')) + '</small>'; };
        box.hidden = false; box.innerHTML = '<div class="note warn su-tw"><b>Est-ce le même client ?</b><div class="small">' + [R.num.length ? 'Ce numéro est déjà celui ' + (R.num.length > 1 ? 'de ' + R.num.length + ' clients.' : 'd\'un client.') : '', R.same.length ? 'Ce nom existe déjà' + (R.more ? ' (' + (R.same.length + R.more) + ' fois).' : '.') : ''].filter(Boolean).join(' ') + '</div>' +
          R.num.concat(R.same).map(function (k) { return '<button type="button" class="btn ghost full su-twb" data-use="' + esc(k) + '"><span>Oui, c\'est ' + who(k) + '</span></button>'; }).join('') +
          (!R.num.length || R.did ? '<button type="button" class="btn full su-twb" data-tw="diff"><span>Non, ce sont deux clients différents' + (R.num.length ? '<small>Les deux gardent ce numéro, chacun avec son compte.</small>' : '') + '</span></button>' : '<div class="small">Ce numéro a déjà deux fiches : choisissez l\'une des deux, ou corrigez le numéro.</div>') + '</div>';
      }
      box.querySelectorAll('[data-use]').forEach(function (b) { b.onclick = function () { var c = R.by[b.dataset.use]; ans = null; box.hidden = true; box.innerHTML = ''; o.use(c); }; });
      box.querySelectorAll('[data-tw]').forEach(function (b) { b.onclick = function () { ans = b.dataset.tw === 'diff' ? { s: R.s, did: R.did, nk: R.nk, others: R.num.concat(R.same) } : null; draw(); if (o.after) o.after(); }; });
    };
    var good = function () { var x = o.read(); return ans && x && ans.s === sig(x) ? ans : null; };
    return {
      see: function () { clearTimeout(tm); tm = setTimeout(draw, 450); }, now: draw, reset: function () { ans = null; R = null; box.hidden = true; box.innerHTML = ''; },
      ok: function () { calc(); if (!open()) return ''; draw(); try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} return 'Répondez d\'abord : est-ce le même client ?'; },
      key: function () { var g = good(); if (g) return g.did && g.nk && R && R.num.length ? g.did : ''; calc(); return R && R.hit && !o.ask ? R.hit : ''; },
      extra: function () { var g = good(), x = o.read(); return g && g.did && x ? { waPhone: g.nk, cat: x.co ? 'entreprise' : catGuess(x.name) } : {}; },
      hit: function () { calc(); return R && R.hit && !o.ask ? R.by[R.hit] : null; },
      ans: good, restore: function (x) { if (x && x.s) ans = x; },
      /* Déjà dit « deux clients différents » : la page Doublons ne proposera pas de les réunir. */
      link: function (key) { var g = good(), FV = firebase.firestore.FieldValue; if (!g || !key || !(a.S.owner || a.can(['comptable'])) || a.S.ro) return; var l = g.others.filter(function (k) { return k !== key; }); if (!l.length) return; var col = a.db.collection('clients'); col.doc(key).set({ dupOk: FV.arrayUnion.apply(null, l) }, { merge: true }).catch(function () {}); l.forEach(function (k) { col.doc(k).set({ dupOk: FV.arrayUnion(key) }, { merge: true }).catch(function () {}); }); }
    };
  }
  /* Doublons possibles : même personne (nom) ou même matricule, pas encore fusionnés ni déclarés différents. */
  function dupGroups(cl) {
    var keys = Object.keys(cl).filter(function (k) { return !cl[k].mergedInto; }), par = {}, find = function (x) { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
    keys.forEach(function (k) { par[k] = k; });
    var by = {};
    keys.forEach(function (k) { var c = cl[k], pk = personKey(personOf(c)), car = carOfDoc(c); if (pk.length >= 4) (by['p:' + pk] = by['p:' + pk] || []).push(k); if (car && car.plate) (by['v:' + car.plate] = by['v:' + car.plate] || []).push(k); });
    Object.keys(by).forEach(function (b) { var l = by[b]; for (var i = 1; i < l.length; i++) { var x = find(l[0]), y = find(l[i]); if (x !== y) par[y] = x; } });
    var grp = {}; keys.forEach(function (k) { (grp[find(k)] = grp[find(k)] || []).push(k); });
    return Object.keys(grp).map(function (r) { return grp[r]; }).filter(function (g) {
      if (g.length < 2) return false;
      /* déjà déclarés « deux personnes » : on ne repropose pas */
      return !g.every(function (k) { return g.every(function (j) { return j === k || (cl[k].dupOk || []).indexOf(j) >= 0; }); });
    });
  }
  /* Payé en trop dans l'ancien logiciel (reste négatif) : c'est une avance du client, comme dans l'ancien logiciel. */
  function advOf(c) { return ((c && c.hist) || []).reduce(function (t, h) { return t + Math.max(0, -(+h.r || 0)); }, 0); }
  function age(s) { var t = s.oldAt ? new Date(s.oldAt) : A().toDate(s.at); return t ? Math.floor((Date.now() - t) / 86400000) : 0; }

  // ---------- Liste des clients ----------
  window.SU_VIEWS.clients = function (arg) {
    if (arg === 'relance') return viewRelance();
    if (arg === 'doublons') return viewDups();
    if (arg) return viewClient(arg);
    var a = A(), esc = a.esc, cpf = null;
    a.shell('clients', '<div class="stack"><div class="head"><div><h1>Clients</h1><div class="muted" id="cCount">Chargement…</div></div>' +
      '<div class="row" style="gap:8px">' + (a.S.owner ? '<a class="btn warn" id="cDup" href="#/clients/doublons" hidden></a>' : '') + (canPay() ? '<a class="btn ghost" href="#/clients/relance">Relancer en série</a><button class="btn" id="cAdd">' + 'Nouveau client</button>' : '') + '</div></div>' +
      '<div class="grid4" id="cK"></div>' +
      '<label class="search">' + a.I.search + '<input id="cq" type="search" placeholder="Nom ou téléphone" aria-label="Chercher un client" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="cF">' + [['tous', 'Tous'], ['doivent', 'Me doivent'], ['retard', 'En retard (+30 jours)'], ['sansnum', 'Sans numéro']].map(function (c) { return '<button class="chip' + (st.f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<div class="chips" data-liste="1" id="cC"></div>' +
      '<div class="card list" id="cList"><div class="empty">Chargement…</div></div><div id="cMore"></div></div>');
    /* On garde les données de la dernière visite : au Retour, la liste s'affiche tout de suite à l'endroit où on l'avait laissée. */
    var cl = LC.cl || {}, debts = LC.debts || null, vehs = LC.vehs || [], allS = LC.allS || [];
    var draw = function () {
      var el = document.getElementById('cList'); if (!el || !debts) return;
      var map = {}, docsOf = {}, fst0 = {};
      Object.keys(cl).forEach(function (k) { var m = mainOf(cl, k); (docsOf[m] = docsOf[m] || []).push(cl[k]); });
      /* Le relais note ses rappels au numéro WhatsApp ajouté sur un ancien client : cette fiche sans nom n'est pas un autre client. */
      var stub = {}; Object.keys(cl).forEach(function (k) { var w = /^ancien-/.test(k) ? keyOf(cl[k].waPhone) : ''; if (w && cl[w] && !cl[w].name && !cl[w].lastName) stub[w] = 1; });
      /* team : fiche d'une personne de l'équipe (ex. le responsable agro et technique) : ce n'est pas un client, elle n'est pas dans la liste. */
      Object.keys(cl).forEach(function (k) { if (mainOf(cl, k) !== k || stub[k] || cl[k].team) return; map[k] = { key: k, name: personOf(cl[k]), phone: cl[k].phone, due: 0, late: 0, n: 0, cars: carsOf(docsOf[k] || [], vehs.filter(function (v) { return v.clientKey && mainOf(cl, v.clientKey) === k; })), raw: (docsOf[k] || []).map(function (c) { return c.name + (c.oldName ? ' ' + c.oldName : ''); }).join(' ') }; });
      debts.sales.forEach(function (s) {
        if (s.status === 'annulee') return;
        var k = s.clientKey || keyOf(s.client && s.client.phone); if (!k) return; k = mainOf(cl, k); if (cl[k] && cl[k].team && !(s.left > 0)) return;
        var m = map[k] = map[k] || { key: k, name: s.client && s.client.name, phone: s.client && s.client.phone, due: 0, late: 0, n: 0 };
        m.due += s.left; m.n++; if (s.left > 0 && age(s) > 30) m.late += s.left; (m.sd = m.sd || []).push(s.oldAt || s.at || s.day);
        if (s.oldAt) { var t1 = +new Date(s.oldAt); if (t1 && (!fst0[k] || t1 < fst0[k])) fst0[k] = t1; }
      });
      /* Nombre de factures et « client depuis » : l'historique de l'ancien logiciel + toutes les factures du nouveau (payées ou non, pas les annulées).
         Les factures reprises de l'ancien logiciel sont déjà dans l'historique : on ne les compte pas deux fois. */
      var cnt = {}, fst = {};
      allS.forEach(function (s) { if (!s.clientKey || s.status === 'annulee') return; var k = mainOf(cl, s.clientKey), d0 = a.toDate(s.at), t0 = d0 ? +d0 : 0; cnt[k] = (cnt[k] || 0) + 1; if (t0 && (!fst[k] || t0 < fst[k])) fst[k] = t0; });
      Object.keys(map).forEach(function (k) {
        var m = map[k], D = docsOf[k] || [], f = fst[k] || 0; if (fst0[k] && (!f || fst0[k] < f)) f = fst0[k];
        m.adv = D.reduce(function (t, c) { return t + advOf(c); }, 0); m.nf = histCount(D) + (cnt[k] || 0);
        D.forEach(function (c) { var t = firstOf(c); if (t && (!f || t < f)) f = t; }); m.first = f;
      });
      var all = Object.keys(map).map(function (k) { return map[k]; });
      /* Sans numéro WhatsApp : pas de rappel possible. Même compte que le relais (clients qui doivent, sans numéro). */
      all.forEach(function (m) { m.wa = waOf(m.key, cl[m.key]); var cd = cl[m.key] || { name: m.name }; m.cat = catOf(cd); m.catDoc = cd; });
      /* Catégories (Entreprise, Particulier, Garagiste) : une rangée de choix avec le nombre de clients. */
      var cN = { toutes: all.length }; all.forEach(function (m) { cN[m.cat] = (cN[m.cat] || 0) + 1; });
      var cCel = document.getElementById('cC'); if (cCel) cCel.innerHTML = [['toutes', 'Toutes catégories']].concat(CATS.map(function (x) { return [x[0], x[1] + 's']; })).map(function (x) { return '<button class="chip' + (st.c === x[0] ? ' on' : '') + '" data-c="' + x[0] + '">' + x[1] + ' (' + (cN[x[0]] || 0) + ')</button>'; }).join('');
      var noNum = all.filter(function (m) { return !m.wa && m.due > 0; }), noNumDue = noNum.reduce(function (t, m) { return t + m.due; }, 0), canEd = canEdit();
      var totalDue = all.reduce(function (t, m) { return t + m.due; }, 0), totalLate = all.reduce(function (t, m) { return t + m.late; }, 0), totalAdv = all.reduce(function (t, m) { return t + (m.adv || 0); }, 0);
      document.getElementById('cK').innerHTML =
        '<div class="card kpi"><div class="t">Les clients me doivent</div><div class="v warn">' + a.fmt(totalDue) + ' F</div><div class="small muted">' + all.filter(function (m) { return m.due > 0; }).length + ' client(s)' + (totalAdv > 0.5 ? ' · avances ' + a.fmt(Math.round(totalAdv)) + ' F · net ' + a.fmt(Math.round(totalDue - totalAdv)) + ' F' : '') + '</div></div>' +
        '<div class="card kpi"><div class="t">En retard (+30 jours)</div><div class="v' + (totalLate ? ' warn' : ' ok') + '">' + a.fmt(totalLate) + ' F</div><div class="small muted">à relancer</div></div>' +
        (noNum.length ? '<div class="card kpi" id="cNoNum" role="button" tabindex="0" style="cursor:pointer"><div class="t">Sans numéro WhatsApp</div><div class="v warn">' + a.fmt(Math.round(noNumDue)) + ' F</div><div class="small muted">' + noNum.length + ' client(s) sans rappel · voir la liste</div></div>' : '');
      var nb = document.getElementById('cNoNum'); if (nb) nb.onclick = function () { var c = document.querySelector('#cF [data-f="sansnum"]'); if (c) c.click(); };
      var q = st.q.trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null; if (QR) q = ''; var qd = q.replace(/\D/g, '');
      /* Filtre par date : le client a acheté, payé ou été ajouté pendant la période choisie. */
      var dOk = window.SU_FIND && window.SU_FIND.dateOk, datesOf = function (m) { var l = (m.sd || []).slice(); (docsOf[m.key] || []).forEach(function (c) { l.push(c.createdAt, c.updatedAt); (c.hist || []).forEach(function (h) { l.push(h.d); }); }); return l; };
      var rows = all.filter(function (m) {
        if (dOk && !dOk('clients', datesOf(m), QR)) return false;
        if (st.f === 'doivent' && !(m.due > 0)) return false;
        if (st.f === 'retard' && !(m.late > 0)) return false;
        if (st.f === 'sansnum' && m.wa) return false;
        if (st.c !== 'toutes' && m.cat !== st.c) return false;
        return true;
      });
      /* En cherchant : le plus conforme à ce qui est écrit d'abord (SU_CHERCHE, v1004) ; sinon ceux qui doivent le plus. */
      if (q) rows = window.SU_CHERCHE(rows, q, { f: cpf ? { nom: 'nom', tel: 'ref', veh: 'mod' }[cpf.k()] || 'tout' : 'tout', doc: function (m) { var t = String(m.wa || '').replace(/^221(?=\d{9}$)/, ''); return { n: m.name, b: [m.raw], r: qd.length >= 3 ? [t] : [], a: qd.length >= 3 ? [m.key] : [], m: (m.cars || []).map(function (c) { return [c.plate, String(c.plate || '').replace(/[^a-z0-9]/gi, ''), c.desc].join(' '); }) }; } });
      else rows.sort(function (x, y) { return y.due - x.due || String(x.name || '').localeCompare(String(y.name || ''), 'fr'); });
      document.getElementById('cCount').textContent = all.length + ' client' + (all.length > 1 ? 's' : '');
      /* Lignes discrètes : le nom, puis de petits liens (numéro, véhicules, factures, client depuis), et ce qu'il doit à droite.
         Un appui sur la ligne ouvre la fiche avec tous les détails ; « Modifier » ouvre la fenêtre sans quitter la liste. */
      var carChip = function (m) {
        var cs = m.cars || []; if (!cs.length) return '';
        var hit = q ? cs.filter(function (c) { return (c.plate + ' ' + c.desc).toLowerCase().indexOf(q) >= 0; })[0] : null, one = hit || (cs.length === 1 ? cs[0] : null);
        return chip('car', one ? (one.plate ? '<b class="plate">' + esc(one.plate) + '</b>' : esc(String(one.desc || '').slice(0, 18))) + (cs.length > 1 ? ' +' + (cs.length - 1) : '') : plur(cs.length, 'véhicule'), '', ' title="' + esc(cs.map(function (c) { return [c.plate, c.desc].filter(Boolean).join(' '); }).join(' · ')) + '"');
      };
      el.innerHTML = rows.length ? rows.slice(0, st.shown).map(function (m) {
        var ed = ' role="button" tabindex="0" data-ed="' + esc(m.key) + '" data-n="' + esc(m.name || '') + '"';
        return '<a class="item cl-row" href="#/clients/' + m.key + '"><span class="avatar">' + esc(String(m.name || '?').slice(0, 2).toUpperCase()) + '</span><div class="grow"><div class="cl-top"><b class="ellipsis">' + esc(m.name || 'Sans nom') + '</b>' +
          (m.due - (m.adv || 0) > 0.5 ? '<span class="badge ' + (m.late ? 'out' : 'warn') + '">doit ' + a.fmt(Math.round(m.due - (m.adv || 0))) + ' F</span>' : (m.adv || 0) - m.due > 0.5 ? '<span class="badge">avance ' + a.fmt(Math.round(m.adv - m.due)) + ' F</span>' : '<span class="badge grey">à jour</span>') + '</div><div class="cl-meta">' +
          (m.wa ? chip('tel', esc(prettyPhone(m.wa))) : canEd ? chip('tel', 'Ajouter le numéro', 'cl-ed add', ed) : chip('tel', 'pas de téléphone')) +
          catChip(m.catDoc, m.cat) + carChip(m) + (m.nf ? chip('doc', plur(m.nf, 'facture')) : '') + (m.first ? chip('cal', 'depuis ' + esc(sinceTxt(m.first))) : '') +
          (canEd && m.wa ? chip('pen', 'Modifier', 'cl-ed', ed) : '') + '</div></div></a>';
      }).join('') : '<div class="empty">' + (all.length ? 'Aucun client pour ce choix.' : 'Aucun client pour le moment. Ils s\'ajoutent tout seuls avec les ventes à crédit, ou avec « Nouveau client ».') + '</div>';
      var mo = document.getElementById('cMore'); if (mo) { mo.innerHTML = rows.length > st.shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(rows.length - st.shown) + ' restants)</button>' : ''; var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { st.shown += 100; draw(); }; }
    };
    document.getElementById('cq').oninput = function (e) { st.q = e.target.value; st.shown = st.q.trim() ? window.SU_CHERCHE.N : 100; draw(); };
    /* Petit filtre avant d'écrire : nom, téléphone ou véhicule (matricule, modèle). */
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('cq', 'clients', function () { st.shown = 100; draw(); });
    cpf = window.SU_FIND ? window.SU_FIND.pageFilter('cq', 'clients', [['tout', 'Tout'], ['nom', 'Nom', 'Nom ou prénom du client'], ['tel', 'Téléphone', 'Numéro de téléphone'], ['veh', 'Véhicule', 'Matricule ou modèle du véhicule']], function () { st.shown = 100; draw(); }) : null;
    document.getElementById('cC').onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; st.c = b.dataset.c; st.shown = 100; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    document.getElementById('cF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; st.f = b.dataset.f; st.shown = 100; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var ad = document.getElementById('cAdd'); if (ad) ad.onclick = function () { editClient(null); };
    /* « Modifier » ou « Ajouter le numéro » dans une ligne : la fenêtre s'ouvre sur la liste, la fiche ne s'ouvre pas. */
    var edRow = function (e) { var b = e.target && e.target.closest && e.target.closest('[data-ed]'); if (!b) return; e.preventDefault(); var k = b.dataset.ed, c = cl[k] || {}; editClient(Object.assign({}, c, { key: k, full: c.name || '', name: personOf(c) || b.dataset.n || '', phone: c.phone || prettyPhone(k) }), b.classList.contains('add')); };
    var cL = document.getElementById('cList'); cL.onclick = edRow; cL.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') edRow(e); };
    if (LC.cl && LC.debts) draw();
    /* Fluidité : plusieurs mises à jour qui arrivent ensemble = un seul dessin ; rien n'est recalculé si les données n'ont pas changé. */
    var dT = 0, drawSoon = function () { if (!dT) dT = setTimeout(function () { dT = 0; draw(); }, 40); };
    var showDup = function () { var b = document.getElementById('cDup'); if (!b || !a.S.owner) return; if (LC.dupFor !== cl) { LC.dupFor = cl; LC.dupN = dupGroups(cl).length; } b.hidden = !LC.dupN; b.textContent = LC.dupN + ' doublon(s) à vérifier'; };
    if (LC.cl) showDup();
    a.sub(a.live('clients').onSnapshot(function (q) { if (q !== LC.qC) { LC.qC = q; cl = {}; q.forEach(function (d) { cl[d.id] = d.data(); }); LC.cl = cl; drawSoon(); } else cl = LC.cl; setTimeout(showDup, 300); }, function () {}));
    a.sub(a.live('vehicles').onSnapshot(function (q) { if (q === LC.qV) return; LC.qV = q; vehs = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; vehs.push(x); }); LC.vehs = vehs; drawSoon(); }, function () {}));
    /* Toutes les factures du nouveau logiciel (3 champs gardés) : nombre de factures et « client depuis » de chaque ligne. */
    a.sub(a.live('sales').onSnapshot(function (q) { if (q === LC.qS) return; LC.qS = q; allS = []; q.forEach(function (d) { var x = d.data(); if (!x.legacy) allS.push({ clientKey: x.clientKey, status: x.status, at: x.at }); }); LC.allS = allS; drawSoon(); }, function () {}));
    watchDebts(function (d) { var sig = d.sales.length + '/' + d.pays.length + '/' + d.rets.length + '/' + d.sales.reduce(function (t, s) { return t + s.left; }, 0); if (LC.debts && sig === LC.dSig) { debts = LC.debts; return; } LC.dSig = sig; debts = d; LC.debts = d; drawSoon(); });
  };

  // ---------- Doublons : le gérant décide, une fois ----------
  function viewDups() {
    var a = A(), esc = a.esc, cl = {}, vehIds = {};
    if (!a.S.owner) { location.hash = '#/clients'; return; }
    a.shell('clients', '<div class="stack"><a href="#/clients" class="small">‹ Clients</a><div class="head"><div><h1>Doublons à vérifier</h1><div class="muted">Certaines fiches ont été faites par voiture. Ici, vous dites si c\'est le même client. Rien n\'est effacé : les factures, dettes et paiements sont réunis sur la fiche principale.</div></div></div>' +
      '<div class="card" id="dVeh"></div><div class="stack" id="dL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var drawVeh = function () {
      var todo = [];
      Object.keys(cl).forEach(function (k) { var c = parseName(cl[k].name).car; if (c && c.plate && !vehIds[c.plate.replace(/[^A-Z0-9]/g, '')]) todo.push([k, c]); });
      var el = document.getElementById('dVeh'); if (!el) return;
      el.innerHTML = todo.length ? '<div class="item"><div class="grow"><b>' + todo.length + ' véhicule(s) écrits dans les noms</b><div class="small muted">Créer leur fiche véhicule (matricule, modèle) rattachée au client, pour la recherche et l\'atelier.</div></div><button class="btn sm" id="dVGo">Créer les fiches</button></div>' : '<div class="item small muted">Toutes les voitures écrites dans les noms ont leur fiche véhicule.</div>';
      var b = el.querySelector('#dVGo'); if (b) b.onclick = function () {
        b.disabled = true; b.textContent = 'Création…';
        var seen = {}, list = todo.filter(function (t) { var id = t[1].plate.replace(/[^A-Z0-9]/g, ''); if (seen[id]) return false; seen[id] = 1; return true; });
        var chunks = []; for (var i = 0; i < list.length; i += 400) chunks.push(list.slice(i, i + 400));
        chunks.reduce(function (pr, ch) { return pr.then(function () { var bt = a.db.batch(); ch.forEach(function (t) { var k = mainOf(cl, t[0]), c = cl[k] || cl[t[0]], car = t[1], w = car.desc.split(' '); bt.set(a.db.collection('vehicles').doc(car.plate.replace(/[^A-Z0-9]/g, '')), { plate: car.plate, brand: /^(X|S|M|Z|I)\d|^[EFG]\d{2}/.test(car.desc) ? 'BMW' : '', model: car.desc, clientKey: k, clientName: personOf(c), phone: c.phone || '', src: 'ancien-nom', updatedAt: Date.now() }, { merge: true }); }); return bt.commit(); }); }, Promise.resolve())
          .then(function () { a.log('reglage', a.myName() + ' a créé ' + list.length + ' fiche(s) véhicule à partir des noms des clients'); a.toast(list.length + ' fiche(s) véhicule créée(s)'); })
          .catch(function (e) { b.disabled = false; b.textContent = 'Créer les fiches'; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    };
    var draw = function () {
      var G = dupGroups(cl), el = document.getElementById('dL'); if (!el) return;
      var real = function (k) { return /^221\d{9}$/.test(k); };
      /* Les plus probables d'abord : une seule fiche avec un téléphone, les autres sans téléphone. */
      var prob = function (g) { var r = g.filter(real).length; return r === 1 && g.length > 1 ? 0 : r === 0 ? 1 : 2; };
      G = G.slice().sort(function (x, y) { return prob(x) - prob(y); });
      el.innerHTML = G.length ? G.slice(0, 80).map(function (g, gi) {
        g = g.slice().sort(function (x, y) { return (real(y) - real(x)) || ((cl[y].histN || 0) - (cl[x].histN || 0)); });
        return '<div class="card" data-g="' + gi + '"><div class="card-h"><span>' + esc(personOf(cl[g[0]])) + '</span><span class="muted small">' + g.length + ' fiches</span></div><div class="list">' + g.map(function (k, i) {
          var c = cl[k], car = carOfDoc(c);
          return '<label class="item" style="gap:10px;align-items:flex-start"><input type="checkbox" data-k="' + esc(k) + '" checked style="margin-top:3px"><div class="grow"><b>' + esc(c.name) + '</b><div class="small muted">' + esc(real(k) ? prettyPhone(k) : 'sans téléphone') + (car ? ' · ' + esc([car.plate, car.desc].filter(Boolean).join(' ')) : '') + (c.histN ? ' · ' + plur(c.histN, 'facture') + ', ' + a.fmt(c.histTotal || 0) + ' F' : '') + '</div></div><span class="small"><input type="radio" name="main' + gi + '" value="' + esc(k) + '"' + (i === 0 ? ' checked' : '') + '> principale</span></label>';
        }).join('') + '</div><div class="row" style="gap:8px;padding:10px 14px;flex-wrap:wrap"><button class="btn sm" data-merge="' + gi + '">Fusionner : même client</button><button class="btn sm ghost" data-diff="' + gi + '">Ce sont des personnes différentes</button></div></div>';
      }).join('') + (G.length > 80 ? '<div class="note small">… et ' + (G.length - 80) + ' autre(s) groupe(s) : ils apparaîtront ensuite.</div>' : '') : '<div class="card"><div class="empty">Aucun doublon à vérifier.</div></div>';
      el.querySelectorAll('[data-merge]').forEach(function (b) { b.onclick = function () {
        var card = b.closest('[data-g]'), keys = [].map.call(card.querySelectorAll('[data-k]:checked'), function (i) { return i.dataset.k; }), main = (card.querySelector('input[type=radio]:checked') || {}).value;
        if (keys.length < 2) return a.toast('Cochez au moins deux fiches'); if (keys.indexOf(main) < 0) return a.toast('La fiche principale doit être cochée');
        b.disabled = true; var bt = a.db.batch(), others = keys.filter(function (k) { return k !== main; });
        others.forEach(function (k) { bt.update(a.db.collection('clients').doc(k), { mergedInto: main, mergedAt: Date.now(), mergedBy: a.S.email }); });
        bt.set(a.db.collection('clients').doc(main), { merged: firebase.firestore.FieldValue.arrayUnion.apply(null, others), person: personOf(cl[main]), updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true });
        bt.commit().then(function () { a.log('reglage', a.myName() + ' a réuni ' + keys.length + ' fiches client : ' + keys.map(function (k) { return cl[k].name; }).join(' + ')); a.toast('Fiches réunies'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      }; });
      el.querySelectorAll('[data-diff]').forEach(function (b) { b.onclick = function () {
        var card = b.closest('[data-g]'), keys = [].map.call(card.querySelectorAll('[data-k]'), function (i) { return i.dataset.k; }), bt = a.db.batch(); b.disabled = true;
        keys.forEach(function (k) { bt.update(a.db.collection('clients').doc(k), { dupOk: firebase.firestore.FieldValue.arrayUnion.apply(null, keys.filter(function (j) { return j !== k; })) }); });
        bt.commit().then(function () { a.toast('Noté : personnes différentes'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      }; });
    };
    a.sub(a.live('clients').onSnapshot(function (q) { cl = {}; q.forEach(function (d) { cl[d.id] = d.data(); }); draw(); drawVeh(); }, function () {}));
    a.sub(a.live('vehicles').onSnapshot(function (q) { vehIds = {}; q.forEach(function (d) { vehIds[d.id] = 1; }); drawVeh(); }, function () {}));
  }

  // ---------- Fiche client ----------
  /* Devis de la fiche du client (v925) : mêmes mots que la page Devis. */
  var QST = { attente: ['En attente', 'warn'], accepte: ['Accepté', ''], vendu: ['Transformé en vente', ''], refuse: ['Refusé', 'grey'], ancien: ['À trier', 'warn'], nonexec: ['Non exécuté', 'grey'], annule: ['Annulé', 'grey'] };
  function qDate(d) { return +(d.oldAt ? new Date(d.oldAt) : (A().toDate(d.at) || (d.createdAt ? new Date(d.createdAt) : 0))) || 0; }
  function dmy2(t) { return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Africa/Dakar' }).format(new Date(t)); }
  function viewClient(key) {
    var a = A(), esc = a.esc, info = null, debts = null, sales = [], orders = [], reps = [], cl = {}, grp = [key], docs = [], vehs = [], started = false, rdvs = {}, quos = {};
    a.shell('clients', '<div class="stack" id="cv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var KS = null /* fenêtre d'une case ouverte */, pvSt = {}, inG = function (k) { return grp.indexOf(k) >= 0; }, avD = 0, avAsk = 0; /* avD : avoir à utiliser (retours « Avoir » sur des factures déjà payées), lu une fois par le relais (v934) */
    var draw = function () {
      var el = document.getElementById('cv'); if (!el || !debts) return;
      var mine = debts.sales.filter(function (s) { return inG(s.clientKey || keyOf(s.client && s.client.phone)) && s.status !== 'annulee'; });
      /* Toutes les anciennes fiches de ce client réunies : historique de l'ancien logiciel mis ensemble. */
      if (docs.length > 1) { info = Object.assign({}, info, { hist: [].concat.apply([], docs.map(function (c) { return c.hist || []; })), histTotal: docs.reduce(function (t, c) { return t + (c.histTotal || 0); }, 0), oldReturns: [].concat.apply([], docs.map(function (c) { return c.oldReturns || []; })) }); }
      var cars = carsOf(docs, vehs.filter(function (v) { return inG(v.clientKey); }));
      var name = (info && personOf(info)) || (mine[0] && mine[0].client && mine[0].client.name) || (sales[0] && sales[0].client && sales[0].client.name) || (orders[0] && orders[0].name) || 'Client';
      var due = mine.reduce(function (t, s) { return t + s.left; }, 0), open = mine.filter(function (s) { return s.left > 0; });
      /* Même compte que dans la liste : factures de l'ancien logiciel + factures du nouveau (pas les annulées) ; client depuis sa première facture. */
      var nf = histCount(docs) + sales.filter(function (s) { return s.status !== 'annulee'; }).length, first = 0;
      docs.forEach(function (c) { var t = firstOf(c); if (t && (!first || t < first)) first = t; });
      sales.concat(mine).forEach(function (s) { if (s.status === 'annulee') return; var d0 = s.oldAt ? new Date(s.oldAt) : a.toDate(s.at), t = d0 ? +d0 : 0; if (t && (!first || t < first)) first = t; });
      var telV = (info && info.phone) || (waOf(key, info) ? prettyPhone(waOf(key, info)) : ''), canVeh = a.can(['atelier', 'comptable']);
      var pays = debts.pays.filter(function (p) { return inG(p.clientKey); });
      var avKs = []; (debts.rets || []).forEach(function (r) { if (r.refundMode === 'avoir' && window.SU_RET_OK(r) && inG(r.clientKey) && avKs.indexOf(r.clientKey) < 0) avKs.push(r.clientKey); });
      /* Avances (v1007, js/avances.js) : l'argent qu'il a donné sans dire pour quoi ; ce qui reste, et ce qui se fait avec. */
      var AVC = window.SU_AVANCE, offS = {}; debts.sales.forEach(function (s) { if (s.status === 'annulee') offS[s.id] = 1; }); sales.forEach(function (s) { if (s.status === 'annulee') offS[s.id] = 1; });
      var avcL = AVC ? AVC.open(pays, function (id) { return !!offS[id]; }) : [], avcT = AVC ? AVC.sum(avcL) : 0, telA = waOf(key, info) || '';
      var avcO = { key: key, name: name, due: due, open: open, L: avcL, pays: pays, tel: /^\d{11,15}/.test(telA) ? telA.replace(/-[ep]$/, '') : '' };
      if (avKs.length && !avAsk && navigator.onLine) { avAsk = 1; Promise.all(avKs.map(function (k) { return waCall('/wa/avoir', { action: 'info', key: k }).then(function (j) { return +(j && j.dispo) || 0; }, function () { return 0; }); })).then(function (l) { avD = Math.round(l.reduce(function (t, x) { return t + x; }, 0)); if (avD > 0) draw(); }); }
      var coOne = open.length && open.every(function (s) { return (s.company || 'SA') === (open[0].company || 'SA'); }) ? (open[0].company || 'SA') : ''; /* sans société notée = Saloum Automobile, comme partout */
      var msg = a.payMessage(due, open.map(function (s) { return s.no; }).join(', '), name, null, coOne);
      var QL = Object.keys(quos).map(function (k) { return quos[k]; }).sort(function (x, y) { return qDate(y) - qDate(x); });
      var RV = Object.keys(rdvs).map(function (k) { return rdvs[k]; }).sort(function (x, y) { var dx = x.date || (x.createdAt ? new Date(x.createdAt).toISOString().slice(0, 10) : ''), dy = y.date || (y.createdAt ? new Date(y.createdAt).toISOString().slice(0, 10) : ''); return (dy + (y.time || '')).localeCompare(dx + (x.time || '')); });
      /* Règle : un même chiffre partout. Ce qui a été payé (ou rendu en avoir) dans le nouveau logiciel sur une ancienne facture
         s'ajoute à son « payé » et se retire de son « dû », comme dans « Factures à crédit » et dans Toutes les ventes. */
      var gotNew = {}; (debts.pays || []).forEach(function (p) { if (/^saau-/.test(p.saleId || '')) { var k = window.SU_REF0(p.saleId); gotNew[k] = (gotNew[k] || 0) + (+p.amount || 0); } });
      (debts.rets || []).forEach(function (r0) { if (r0.refundMode === 'avoir' && /^saau-/.test(r0.saleId || '')) { var k = window.SU_REF0(r0.saleId); gotNew[k] = (gotNew[k] || 0) + (+r0.amount || 0); } });
      var HA = ((info && info.hist) || []).map(function (h0) {
        var cut = Math.min(gotNew[window.SU_REF0(h0.n)] || 0, Math.max(0, +h0.r || 0)); if (!(cut > 0)) return h0;
        var h = Object.assign({}, h0, { p: (+h0.p || 0) + cut, r: (+h0.r || 0) - cut }); h.s = h.r > 0 ? 'Partiel' : ''; return h;
      });
      /* Une vente à crédit dans « Achats » : payée (et comment), ou ce qui reste ; plus jamais « À crédit » tout court quand elle est soldée (v1067). */
      var LF = {}; debts.sales.forEach(function (s) { LF[s.id] = s; });
      var F1 = function (n) { return '<span style="white-space:nowrap">' + a.fmt(n) + ' F</span>'; }; /* un montant ne se coupe jamais en deux lignes */
      var crTxt = function (s) { var d = LF[s.id]; if (s.pay !== 'credit' || s.status === 'annulee' || !d) return esc((window.SU_CAISSE || { PAY: {} }).PAY[s.pay] || s.pay || '');
        if (d.left > 0) return '<b style="color:#b3261e;white-space:nowrap">reste ' + a.fmt(d.left) + ' F</b>'; var M = []; pays.forEach(function (p) { var m = p.saleId === s.id && p.amount > 0 && !p.rend ? (p.mode === 'avoir' ? 'Avoir' : (window.SU_CAISSE || { PAY: {} }).PAY[p.mode] || p.mode) : ''; if (m && M.indexOf(m) < 0) M.push(m); });
        return '<b style="color:#2c7a22">payée</b>' + (M.length ? ' · ' + esc(M.join(' + ')) : ''); };
      /* Achats : une seule liste (comptoir et historique ensemble), les plus récents d'abord. Préparée avant la page : la case du haut, sa fenêtre et la carte
         disent toujours le même nombre et le même total (Mandiaye, 01/01/2027, v1067 : la case disait « 1 vente, 360 000 F », la carte « 2 · 2 765 000 F »). */
      var ACH = (function () {
          var hist = (info && info.hist) || [];
          var A1 = sales.slice(0, 300).map(function (s, i) {
            var t = s.oldAt ? new Date(s.oldAt) : a.toDate(s.at);
            return [t ? +t : 0, '<div class="item cl-ach"><div class="grow" data-sale="s' + i + '" role="button" tabindex="0" style="cursor:pointer"><b>' + esc(s.no) + '</b> · ' + F1(s.total) + ' · ' + crTxt(s) + '<div class="small muted ellipsis">' + (t ? esc(a.cap(a.D_DAY.format(t))) + ' · ' : '') + esc((s.items || []).map(function (i) { return i.name + ' ×' + a.qty(i.qty); }).join(', ')) + '</div></div>' +
              (s.status === 'annulee' ? '<span class="badge grey">annulée</span>' : canReturn() ? '<button class="btn sm ghost" data-ret="' + esc(s.id) + '">Retour d\'articles</button>' : '') + '</div>'];
          });
          var A2 = HA.slice(0, 400).map(function (h) {
            var d = String(h.d || '').split('/'), t = d.length === 3 ? +new Date(+d[2], +d[1] - 1, +d[0], 12) : 0;
            return [t, '<button type="button" class="item" data-oh="' + esc(h.n) + '" data-od="' + esc(h.d) + '" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><div class="grow"><b>' + esc(h.n) + '</b> · ' + F1(h.t) + '<div class="small muted">' + esc(h.d) + ' · payé ' + F1(h.p) + (h.s && !/compl/i.test(h.s) ? ' · ' + esc(h.s) : '') + '</div></div>' + (h.r > 0 ? '<span class="badge warn">dû ' + a.fmt(h.r) + ' F</span>' : '<span class="badge grey">payée</span>') + '<span class="db-go">›</span></button>'];
          });
          var all = A1.concat(A2).sort(function (x, y) { return y[0] - x[0]; }), tot = sales.reduce(function (t2, s) { return t2 + (s.status === 'annulee' ? 0 : s.total || 0); }, 0) + ((info && info.histTotal) || 0);
          return { tot: tot, rows: all.map(function (x) { return x[1]; }), fin: hist.length > 400 ? '<div class="item small muted">… et ' + plur(hist.length - 400, 'facture') + ' de plus, d\'avant décembre 2026</div>' : '' };
      })(), nAn = sales.filter(function (s) { return s.status === 'annulee'; }).length;
      var DUE = window.SU_NEUF(open, dateOf).map(function (s) { var tot = s.legacy ? (s.oldTotal || s.total) : s.total, d = dateOf(s); return '<div class="item" data-sale="m' + mine.indexOf(s) + '" role="button" tabindex="0" style="cursor:pointer"><div class="grow"><b>' + esc(s.no) + '</b> <span class="small muted">' + esc(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)) + '</span><div class="small muted">montant ' + a.fmt(Math.round(tot)) + ' F · payé ' + a.fmt(Math.round(tot - s.left)) + ' F · ' + plur(Math.floor((Date.now() - d) / 864e5), 'jour') + '</div></div><b style="color:#c1502a">' + a.fmt(Math.round(s.left)) + ' F</b></div>'; }).join('');
      var ORD = orders.map(function (o) { return '<a class="item" href="#/commandes/' + encodeURIComponent(o.id) + '"><span class="grow"><b>' + esc(o.no) + '</b> · ' + a.fmt(o.total) + ' F</span><span class="badge grey">' + esc(o.status) + '</span></a>'; }).join('');
      el.innerHTML = '<a href="#/clients" class="small">‹ Clients</a>' +
        '<div class="head"><div><h1 style="font-size:22px">' + esc(name) + '</h1><div class="muted small">' + esc([prettyPhone(waOf(key, info) || key), info && info.email, info && info.address].concat(info && catOf(info) === 'entreprise' ? [info.company && info.company !== info.name ? info.company : '', info.ninea ? 'NINEA ' + info.ninea : '', info.rccm ? 'RCCM ' + info.rccm : '', info.contact ? 'contact : ' + info.contact : ''] : info && catOf(info) === 'garagiste' ? [info.garage, info.quartier, info.remise > 0 ? 'remise ' + info.remise + ' %' : ''] : []).filter(Boolean).join(' · ')) + (info && info.note ? ' · ' + esc(info.note) : '') + '</div>' +
        '<div class="cl-meta" style="margin-top:6px">' + catChip(info || { name: name }, catOf(info || { name: name })) + (cars.length ? chip('car', plur(cars.length, 'véhicule')) : '') + (nf ? chip('doc', plur(nf, 'facture')) : '') + (QL.length ? chip('doc', QL.length + ' devis') : '') + (RV.length ? chip('cal', RV.length + ' rendez-vous') : '') + (first ? chip('cal', 'client depuis ' + esc(sinceTxt(first))) : '') + '</div></div><div class="row">' +
        (due > 0 && !(info && info.relanceStop) ? '<button class="btn sm wa" id="cRel">Relancer</button>' : due > 0 ? '' : '<a class="btn sm wa" href="#/wamsg">Messages</a>') +
        (due > 0 ? '<button class="btn sm ghost" data-paylink data-co="' + esc(coOne) + '" data-amount="' + due + '" data-ref="' + esc(open.map(function (s) { return s.no; }).join(', ').slice(0, 60)) + '" data-name="' + esc(name) + '" data-phone="' + esc(key) + '">Lien de paiement</button>' : '') +
        (AVC && AVC.canNote() ? '<button class="btn sm ghost" id="cAvc">Avance du client</button>' : '') +
        (canPay() ? '<button class="btn sm ghost" id="cEd">Modifier</button>' : '') + '</div></div>' +
        /* Exception de relance choisie par Mandiaye (pause ou rythme à part). */
        (due > 0 && (relExceptText(info) || relCan()) ? '<div class="note" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="grow">' + (relExceptText(info) ? '<b>Exception de relance :</b> ' + esc(relExceptText(info)) + (info.relanceNote ? ' — ' + esc(info.relanceNote) : '') : 'Relances automatiques normales pour ce client.') + '</span>' + (relCan() ? '<button class="btn sm ghost" id="cExc">' + (relExceptText(info) ? 'Changer' : 'Exception de relance') + '</button>' : '') + '</div>' : '') +
        /* Client qui a contesté après un rappel : plus de relance jusqu'à la vérification de Mandiaye. */
        (info && info.relanceStop ? '<div class="note" style="display:block;border-color:#df403b"><b>Relances arrêtées : le client conteste</b> (' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(+info.relanceStopAt || Date.now()))) + ')<br>' + esc(info.contestSummary || '') + (info.contestText ? '<br><span class="muted">Son message : « ' + esc(String(info.contestText).slice(0, 300)) + ' »</span>' : '') +
          ((a.S.owner || (a.S.staff && a.S.staff.role === 'direction')) ? '<div class="small muted" style="margin:6px 0">Vérifiez le relevé ci-dessous. Si tout est juste, reprenez les relances.</div><button class="btn sm" id="cRelGo">Reprendre les relances</button>' : '') + '</div>' : '') +
        '<div class="grid4 cv-k"><div class="card kpi" data-kd="due"><div class="t">Me doit</div><div class="v ' + (due ? 'warn' : 'ok') + '">' + a.fmt(due) + ' F</div><div class="small muted">' + (open.length ? plur(open.length, 'facture') + ' à payer' : 'rien à payer') + (advOf(info) > 0.5 ? ' · net ' + a.fmt(Math.round(due - advOf(info))) + ' F' : '') + '</div></div>' +
        (advOf(info) > 0.5 ? '<div class="card kpi" data-kd="adv"><div class="t">Avance (payé en trop)</div><div class="v" style="color:#2c7a22">' + a.fmt(Math.round(advOf(info))) + ' F</div><div class="small muted">déjà versé avant</div></div>' : '') +
        (avcT > 0 ? '<div class="card kpi" data-kd="avc"><div class="t">Avance à utiliser</div><div class="v" style="color:#2c7a22">' + a.fmt(avcT) + ' F</div><div class="small muted">reçue, pas encore sur une facture</div></div>' : '') +
        (avD > 0 ? '<div class="card kpi" data-kd="avo"><div class="t">Avoir à utiliser</div><div class="v" style="color:#2c7a22">' + a.fmt(avD) + ' F</div><div class="small muted">retour d\'articles : on lui doit cet argent</div></div>' : '') +
        '<div class="card kpi" data-kd="ach"><div class="t">Achats</div><div class="v">' + a.fmt(ACH.tot) + ' F</div><div class="small muted">' + plur(nf, 'facture') + '</div></div>' +
        (orders.length ? '<div class="card kpi" data-kd="ord"><div class="t">Commandes sur le site</div><div class="v">' + orders.length + '</div><div class="small muted">' + a.fmt(orders.reduce(function (t, o) { return t + (o.total || 0); }, 0)) + ' F</div></div>' : '') + '</div>' +
        /* L'avoir d'un retour : il paie son prochain achat, ou on lui rend l'argent (Mandiaye, 24/12/2026, v995). */
        (avD > 0 ? '<div class="note cl-av"><span class="grow"><b>On lui doit ' + a.fmt(avD) + ' F</b> après un retour d\'articles. Il peut les dépenser au comptoir. Si vous lui avez déjà rendu l\'argent, dites-le ici.</span>' + (rendCan() ? '<button type="button" class="btn sm" id="cRend">J\'ai rendu l\'argent</button>' : '') + '</div>' : '') +
        (avcT > 0 && due > 0 && AVC.canUse() ? '<div class="note cl-av"><span class="grow"><b>Il a une avance de ' + a.fmt(avcT) + ' F</b> et il doit ' + a.fmt(due) + ' F. S\'il dit que c\'est pour ça, utilisez-la. En attendant, il ne reçoit pas de rappel.</span><button type="button" class="btn sm" id="cAvU">Utiliser son avance</button></div>' : '') +
        '<div id="cvAc"></div>' +
        /* Relevé de compte : toutes les factures qui restent à payer, la plus récente en haut, avec le total dû.
           Deux petits boutons : voir le PDF, ou l'envoyer au client sur WhatsApp depuis le numéro de l'entreprise (par le logiciel). */
        (due > 0 ? (function () {
          var rows = window.SU_NEUF(open, dateOf);
          /* même ligne dans la fenêtre de la case « Me doit » */
          return '<div class="card"><div class="card-h"><span>Relevé de compte <span class="muted small">au ' + esc(a.D_DAY.format(new Date())) + '</span></span><span class="row" style="gap:6px"><button type="button" class="btn sm ghost" id="cStV" title="Voir le relevé en PDF dans le logiciel (format A4)" style="height:28px;padding:0 10px;font-size:12.5px">Voir</button><button type="button" class="btn sm ghost" id="cStP" title="Télécharger le relevé en PDF" style="height:28px;padding:0 10px;font-size:12.5px">PDF</button><button type="button" class="btn sm ghost" id="cSt" title="Envoyer le relevé au client sur WhatsApp, depuis le numéro de l\'entreprise" style="height:28px;padding:0 10px;font-size:12.5px">Envoyer ›</button></span></div><div class="list">' +
            DUE +
            '<div class="item"><b class="grow">Total à payer · ' + plur(rows.length, 'facture') + '</b><b style="font-size:17px;color:#c1502a">' + a.fmt(Math.round(due)) + ' F</b></div></div></div>';
        })() : '') +
        '<div class="card"><div class="card-h">Véhicules <span class="muted small">' + cars.length + '</span>' + (a.can(['atelier', 'comptable']) ? '<button class="btn sm ghost" id="cVAdd" type="button">Ajouter un véhicule</button>' : '') + '</div><div class="list">' + (cars.length ? cars.map(function (c, ci) { var V = c.id ? vehs.filter(function (v) { return v.id === c.id; })[0] || {} : {}, edV = canVeh ? (c.off ? '' : '<span class="cl-ed" role="button" tabindex="0" data-ve="' + ci + '">Modifier</span>') + '<span class="cl-ed" role="button" tabindex="0" data-voff="' + ci + '">' + (c.off ? 'Réactiver' : 'Désactiver') + '</span>' : ''; var inner = '<span class="plate">' + esc(c.plate || '—') + '</span><span class="grow">' + esc(c.desc || '') + (c.off ? ' <span class="badge grey">' + esc(offTxt(c.v)) + '</span>' : '') + ([V.fuel, V.vin ? 'VIN ' + V.vin : '', V.driverName ? 'Chauffeur : ' + V.driverName + (V.driverPhone ? ' ' + V.driverPhone : '') : ''].filter(Boolean).length ? '<div class="small muted">' + esc([V.fuel, V.vin ? 'VIN ' + V.vin : '', V.driverName ? 'Chauffeur : ' + V.driverName + (V.driverPhone ? ' ' + V.driverPhone : '') : ''].filter(Boolean).join(' · ')) + '</div>' : '') + '</span>'; return c.id && !c.off ? '<a class="item" href="#/atelier/vehicules/' + encodeURIComponent(c.id) + '">' + inner + edV + '<span class="small">Voir ›</span></a>' : '<div class="item' + (c.off ? ' veh-off' : '') + '">' + inner + edV + '</div>'; }).join('') : '<div class="empty">Aucun véhicule noté.</div>') + '</div>' +
          (docs.length > 1 ? '<div class="small muted" style="padding:0 14px 12px">Fiches réunies : ' + esc(docs.map(function (c) { return c.name; }).join(' · ')) + '</div>' : '') + '</div>' +
        (a.S.owner ? habits(mine, pays, Object.assign({}, info || {}, { hist: HA }), sales) : '') +
        (due > 0 && canPay() ? '<button class="btn full" id="cPay">Encaisser un paiement</button>' : '') +
        '<div class="card"><div class="card-h">Factures à crédit</div><div class="list">' + (mine.length ? mine.map(function (s, i) {
          var t = s.oldAt ? new Date(s.oldAt) : a.toDate(s.at);
          return '<div class="item"><div class="grow" data-sale="m' + i + '" role="button" tabindex="0" style="cursor:pointer"><b>' + esc(s.no) + '</b> · ' + F1(s.total) + '<div class="small muted">' + (t ? esc(a.cap(a.D_DAY.format(t))) : '') + ' · payé ' + F1(s.paidSum + (s.rend || 0)) + (s.avoir ? ' · avoir ' + a.fmt(s.avoir) + ' F' : '') + (s.rend ? ' · argent rendu ' + a.fmt(s.rend) + ' F' : '') + '</div>' + retLines(debts && debts.rets, s.id, true) + '</div>' +
            (s.left > 0 ? '<span class="badge ' + (age(s) > 30 ? 'out' : 'warn') + '">reste ' + a.fmt(s.left) + ' F</span>' : s.over > 0 ? '<span class="badge out">on lui doit ' + a.fmt(s.over) + ' F</span>' : '<span class="badge">soldée</span>') + '</div>';
        }).join('') : '<div class="empty">Aucune vente à crédit.</div>') + '</div></div>' +
        '<div class="card"><div class="card-h">Achats · ' + plur(nf, 'facture') + ' · ' + a.fmt(ACH.tot) + ' F' + (nAn ? ' <span class="muted small">et ' + plur(nAn, 'annulée') + '</span>' : '') + '</div><div class="list">' + (ACH.rows.join('') || '<div class="empty">Aucun achat.</div>') + ACH.fin + '</div></div>' +
        '<div id="cvSv"></div>' + /* services confiés à un ouvrier extérieur (v989, js/services.js) */
        /* Devis et rendez-vous du client : tous gardés et montrés, comme les factures (v925). */
        (QL.length ? '<div class="card"><div class="card-h">Devis' + (QL.some(function (d) { return d.kind === 'cmd'; }) ? ' et commandes' : '') + ' · ' + QL.length + ' · ' + a.fmt(QL.reduce(function (t, d) { return t + (d.status === 'annule' || d.status === 'nonexec' || d.status === 'refuse' ? 0 : +d.total || 0); }, 0)) + ' F</div><div class="list">' + QL.map(function (d) {
          var t = qDate(d), s = QST[d.status] || [d.status || '—', 'grey']; if (d.kind === 'cmd' && window.SU_CCLI) s = window.SU_CCLI.st(d); /* commande d'une pièce (v1030) */ else if (window.SU_QUOTES && window.SU_QUOTES.isLate && window.SU_QUOTES.isLate(d)) s = ['Dépassé', 'warn'];
          return '<a class="item" href="#/devis/' + encodeURIComponent(d.id) + '"><div class="grow"><b>' + esc(d.no || 'Devis') + '</b> · ' + a.fmt(Math.round(+d.total || 0)) + ' F<div class="small muted">' + esc([t ? dmy2(t) : '', plur((d.items || []).length, 'article'), d.vehicle, d.status === 'vendu' && d.saleNo ? 'facture ' + d.saleNo : '', d.status === 'annule' && d.cancelReason ? 'annulé : ' + d.cancelReason : ''].filter(Boolean).join(' · ')) + '</div></div><span class="badge ' + s[1] + '">' + esc(s[0]) + '</span></a>';
        }).join('') + '</div></div>' : '') +
        (RV.length ? '<div class="card"><div class="card-h">Rendez-vous · ' + RV.length + ' <span class="muted small">' + RV.filter(function (x) { return x.status === 'arrive' || x.status === 'fini'; }).length + ' présent · ' + RV.filter(function (x) { return x.status === 'absent'; }).length + ' absent</span></div><div class="list">' + RV.map(function (x) {
          var R = window.SU_RDV, s = R ? R.st(x) : [x.status || '—', 'grey'], w = R ? R.who(x) : '', d = x.date ? x.date.slice(8, 10) + '/' + x.date.slice(5, 7) + '/' + x.date.slice(2, 4) : 'sans date';
          var inner = '<span class="time">' + esc(d) + (x.time ? '<br>' + esc(x.time) : '') + '</span><div class="grow"><b>' + esc(x.plate || x.vehicle || 'Véhicule') + '</b>' + (x.plate && x.vehicle ? ' · ' + esc(x.vehicle) : '') + '<div class="small muted">' + esc((x.items || []).join(', ') || x.motif || '') + '</div>' + (w ? '<div class="small muted">' + esc(w) + '</div>' : '') + '</div><span class="badge ' + s[1] + '">' + esc(s[0]) + '</span>';
          var href = (x.status === 'prevu' || x.status === 'attente') && a.can(['atelier']) ? '#/atelier/rdv/' + encodeURIComponent(x.id) : x.repairId ? '#/atelier/' + encodeURIComponent(x.repairId) : '';
          return href ? '<a class="item" href="' + href + '">' + inner + '</a>' : '<div class="item">' + inner + '</div>';
        }).join('') + '</div></div>' : '') +
        (info && info.oldReturns && info.oldReturns.length ? '<div class="card"><div class="card-h">Retours</div><div class="list">' + info.oldReturns.map(function (r) { return '<div class="item"><span class="grow"><b>' + esc(r.n) + '</b> · facture ' + esc(r.v) + '<div class="small muted">' + esc(r.d) + '</div></span><b>' + a.fmt(r.t) + ' F</b></div>'; }).join('') + '</div></div>' : '') +
        '<div id="cvPv"></div>' + /* paiements et reçus : tout ce qu'il a payé, avec les preuves (v1000, js/preuves.js) */
        (reps.length ? '<div class="card"><div class="card-h">Réparations à l\'atelier</div><div class="list">' + reps.map(function (r) {
          var ph = r.photos || [], t = r.createdAt ? new Date(r.createdAt) : null;
          return '<a class="item" href="#/atelier/' + esc(r.id) + '" style="display:block"><div class="row" style="gap:8px;align-items:center"><span class="plate">' + esc(r.plate || '') + '</span><b class="grow">' + esc([r.brand, r.model].filter(Boolean).join(' ') || 'Véhicule') + '</b><span class="small muted">' + esc(r.no) + (t ? ' · ' + esc(new Intl.DateTimeFormat('fr-FR').format(t)) : '') + '</span></div>' +
            (ph.length ? '<div style="display:flex;gap:6px;margin-top:6px;overflow:auto">' + ph.slice(0, 8).map(function (p) { return '<img src="' + esc(p.url) + '" alt="" loading="lazy" style="width:56px;height:56px;object-fit:cover;border-radius:6px;flex:none">'; }).join('') + '</div><div class="small muted">' + plur(ph.length, 'photo') + ' des pièces · ouvrez la réparation pour les envoyer</div>' : '') + '</a>';
        }).join('') + '</div></div>' : '') +
        (orders.length ? '<div class="card"><div class="card-h">Commandes sur le site</div><div class="list">' + ORD + '</div></div>' : '');
      if (AVC) { AVC.card(document.getElementById('cvAc'), avcO); var bA = el.querySelector('#cAvc'), bU = el.querySelector('#cAvU'); if (bA) bA.onclick = function () { AVC.note(avcO); }; if (bU) bU.onclick = function () { AVC.use(avcO); }; }
      if (window.SU_SERVICES) window.SU_SERVICES.card(document.getElementById('cvSv'), { keys: grp, phone: telV });
      if (window.SU_PREUVE) window.SU_PREUVE.client(document.getElementById('cvPv'), { pays: pays, sales: sales, orders: orders, key: waOf(key, info) || key }, pvSt);
      /* Une facture touchée : sa fiche, avec les boutons PDF, Imprimer, WhatsApp et Partager. */
      var wireF = function (el) {
      el.querySelectorAll('[data-sale]').forEach(function (n) { var go = function () { var k = n.dataset.sale, s = (k[0] === 'm' ? mine : sales)[+k.slice(1)], F = window.SU_FIND; if (!s || !F) return;
        if (s.legacy) { var t = s.oldAt ? new Date(s.oldAt) : null; return t ? F.oldSheet(s.no, new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Dakar' }).format(t)) : a.toast('Détail indisponible'); }
        F.saleSheet(s); }; n.onclick = go; n.onkeydown = function (e) { if (e.key === 'Enter') go(); }; });
      /* Une ancienne facture : on ouvre sa fiche complète (articles, paiements) telle qu'elle était dans l'ancien logiciel. */
      el.querySelectorAll('[data-oh]').forEach(function (b) { b.onclick = function () {
        var O = window.SU_OLD, d = String(b.dataset.od || '').split('/'), ref = b.dataset.oh; if (!O || d.length !== 3) return a.toast('Détail indisponible');
        var ym = d[2] + '-' + d[1], prev = function (m) { var y = +m.slice(0, 4), k = +m.slice(5, 7) - 1; if (k < 1) { k = 12; y--; } return y + '-' + (k < 10 ? '0' : '') + k; };
        var find = function (l) { return (l || []).filter(function (r) { return r.Ref === ref; })[0]; };
        O.month('sales', ym).then(function (l) { var r = find(l); return r || O.month('sales', prev(ym)).then(find); })
          .then(function (r) { if (r) O.sheet('sales', r); else a.toast('Détail de cette facture introuvable'); }).catch(function () { a.toast('Détail réservé au gérant'); });
      }; });
      el.querySelectorAll('[data-ret]').forEach(function (b) { b.onclick = function () { returnSheet(sales.filter(function (s) { return s.id === b.dataset.ret; })[0], debts); }; });
      };
      wireF(el);
      /* Chaque case du haut ouvre ce qu'elle compte (v1067 : avant, toutes montraient le véhicule du client). Toucher une ligne ouvre la facture par-dessus ;
         un paiement noté par-dessus change aussi la fenêtre (règle du Retour). */
      var kBody = { due: function () { return ['Me doit', a.fmt(due) + ' F', open.length ? plur(open.length, 'facture') + ' à payer, la plus récente en haut' : 'Ce client ne doit rien.', DUE]; },
        ach: function () { return ['Achats', a.fmt(ACH.tot) + ' F', plur(nf, 'facture') + (nAn ? ', et ' + plur(nAn, 'annulée') + ' (pas comptée' + (nAn > 1 ? 's' : '') + ')' : ''), (ACH.rows.join('') || '<div class="empty">Aucun achat.</div>') + ACH.fin]; },
        ord: function () { return ['Commandes sur le site', String(orders.length), 'Touchez une commande pour l\'ouvrir', ORD]; },
        adv: function () { return ['Avance (payé en trop)', a.fmt(Math.round(advOf(info))) + ' F', 'Il avait versé plus que ses factures avant décembre 2026. Cette somme est retirée de ce qu\'il doit.', '']; },
        avo: function () { return ['Avoir à utiliser', a.fmt(avD) + ' F', 'Articles rendus sur des factures déjà payées : on lui doit cet argent.', ((debts && debts.rets) || []).filter(function (r) { return r.refundMode === 'avoir' && window.SU_RET_OK(r) && inG(r.clientKey); }).map(function (r) { return '<div class="item"><div class="grow"><b>' + esc(r.no || 'Retour') + '</b>' + (r.saleNo ? ' · facture ' + esc(r.saleNo) : '') + '<div class="small muted">' + esc((r.items || []).map(function (i) { return i.name + ' ×' + a.qty(i.qty); }).join(', ')) + '</div></div><b>' + a.fmt(r.amount) + ' F</b></div>'; }).join('')]; } };
      var kPut = function (k, box) { var B = kBody[k](), q0 = box.querySelector('[data-ks]'), w0 = q0 ? q0.value : '';
        box.innerHTML = '<div class="muted small">' + esc(name) + '</div><div style="font-size:26px;font-weight:800;margin-top:8px">' + esc(B[1]) + '</div><div class="muted small">' + esc(B[2]) + '</div>' +
          (B[3] ? (B[3].split('class="item"').length > 13 ? '<input class="input" type="search" data-ks placeholder="Numéro, article, date…" style="margin-top:12px">' : '') + '<div class="card" style="margin-top:12px"><div class="list">' + B[3] + '</div></div>' : '');
        wireF(box); var q = box.querySelector('[data-ks]'), f = function () { var w = q.value.trim().toLowerCase(); box.querySelectorAll('.list>.item').forEach(function (x) { x.style.display = !w || x.textContent.toLowerCase().indexOf(w) >= 0 ? '' : 'none'; }); };
        if (q) { q.oninput = f; if (w0) { q.value = w0; f(); } } };
      if (KS && !document.body.contains(KS.box)) KS = null; if (KS && !KS.box.contains(document.activeElement)) kPut(KS.k, KS.box);
      el.querySelectorAll('[data-kd]').forEach(function (n) { n.onclick = function () { var k = n.dataset.kd, c = document.getElementById('cvAc');
        if (!kBody[k]) { if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
        a.sheet('<h2>' + esc(kBody[k]()[0]) + '</h2><div data-kb></div>', function (e2) { KS = { k: k, box: e2.querySelector('[data-kb]') }; kPut(k, KS.box); }); }; });
      var e = el.querySelector('#cEd'); if (e) e.onclick = function () { editClient(Object.assign({}, info || {}, { key: key, full: (info && info.name) || '', name: name, phone: (info && info.phone) || prettyPhone(key) })); };
      var av = el.querySelector('#cVAdd'); if (av) av.onclick = function () { vehSheet(key, name, telV); };
      /* « Modifier » sur un véhicule : sa fiche, ou la voiture écrite dans le nom de l'ancien logiciel (elle aura alors sa fiche). */
      var veEd = function (e) { var b = e.currentTarget, c0 = cars[+b.dataset.ve]; e.preventDefault(); e.stopPropagation(); if (!c0) return; var V = c0.id ? vehs.filter(function (v) { return v.id === c0.id; })[0] : null; vehSheet(key, name, telV, V || { plate: c0.plate, desc: c0.desc }); };
      var voff = function (e) { var b = e.currentTarget, c0 = cars[+b.dataset.voff]; e.preventDefault(); e.stopPropagation(); if (!c0) return; vehOff(c0.v || { plate: c0.plate, model: c0.desc, clientKey: key, clientName: name, phone: telV }); };
      [].forEach.call(el.querySelectorAll('[data-voff]'), function (b) { b.onclick = voff; b.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') voff(e); }; });
      [].forEach.call(el.querySelectorAll('[data-ve]'), function (b) { b.onclick = veEd; b.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') veEd(e); }; });
      var rdb = el.querySelector('#cRend'); if (rdb) rdb.onclick = function () { rendSheet({ keys: avKs, name: name, dispo: avD }, function () { avAsk = 0; avD = 0; draw(); }); };
      var p = el.querySelector('#cPay'); if (p) p.onclick = function () { paySheet(key, name, open); };
      /* Relancer : le rappel part du numéro de l'entreprise (par le logiciel). */
      var ce = el.querySelector('#cExc'); if (ce) ce.onclick = function () { relExcept(key, name, info); };
      var rg = el.querySelector('#cRelGo'); if (rg) rg.onclick = function () { rg.disabled = true; a.db.collection('clients').doc(key).set({ relanceStop: false, relanceCheckedBy: a.S.email, relanceCheckedAt: Date.now() }, { merge: true }).then(function () { a.log('relance', a.myName() + ' a vérifié la contestation de ' + name + ' et repris ses relances'); a.toast('Relances reprises'); }).catch(function () { rg.disabled = false; a.toast('Non enregistré'); }); };
      var rl = el.querySelector('#cRel'); if (rl) rl.onclick = function () { rl.disabled = true; waSendOne({ key: key, to: /^ancien-/.test(key) ? keyOf(info && info.waPhone) : key, name: name, due: due, n: info && info.reminders, log: (info && info.remindLog) || [] }, 'whatsapp').then(function () { a.log('relance', a.myName() + ' a relancé ' + name + ' (' + a.fmt(due) + ' F)'); a.toast('Rappel envoyé depuis le numéro de l\'entreprise'); }, function (e) { a.toast('Non envoyé : ' + ((e && e.error) || 'erreur')); }).then(function () { rl.disabled = false; }); };
      var stRun = function (b, pdfOnly) {
        var D = window.SU_DOCS; if (!D) return a.toast('Mettez le logiciel à jour');
        var items = open.slice().sort(function (x, y) { return dateOf(x) - dateOf(y); }).map(function (s) {
          var mp = pays.filter(function (p) { return p.saleId === s.id; }).sort(function (x, y) { return (a.toDate(x.at) || 0) - (a.toDate(y.at) || 0); });
          var od = s.legacy && info && info.oldDet && info.oldDet[s.no], lines;
          if (od) {
            lines = od.map(function (i) { return [i.n, String(i.q || '').replace(/\s+Par défaut$/i, '') + ' × ' + a.fmt(i.p), i.t]; });
            var diff = Math.round((s.oldTotal || s.total) - od.reduce(function (t, i) { return t + (i.t || 0); }, 0));
            if (diff) lines.push([diff < 0 ? 'Remise sur la facture' : 'Frais sur la facture', '', diff]);
          } else { lines = (s.items || []).map(function (i) { return [i.name + (i.ref ? ' · ' + i.ref : ''), a.qty(i.qty) + ' × ' + a.fmt(i.price), Math.round(i.qty * i.price)]; }); if (+s.discount > 0) lines.push(['Remise sur la facture', '', -Math.round(+s.discount)]); }
          return { no: s.no, date: dateOf(s), days: Math.floor((Date.now() - dateOf(s)) / 86400000), legacy: !!s.legacy && !od,
            lines: lines, company: s.company || 'SA',
            total: s.legacy ? (s.oldTotal || s.total) : s.total, paidBefore: s.legacy ? (s.oldPaid || 0) : 0,
            pays: mp.map(function (p) { return [a.toDate(p.at) || new Date(), D.PAYL[p.mode] || p.mode || '', p.amount || 0]; }), left: s.left };
        });
        var phone = (info && info.phone) || prettyPhone(key), veh = '';
        var msg = 'Bonjour ' + name + ', voici le relevé de vos factures à payer : il reste ' + a.fmt(due) + ' F au ' + a.cap(a.D_DAY.format(new Date())) + '. Vous pouvez payer par Wave ou Orange Money au ' + ((((window.SU_SHOP || {}).pay || {}).wave || {}).number || '77 948 36 90') + '. Merci de votre confiance.\n' + ((window.SU_COMPANY || {}).name || 'Saloum Univers Services Groupe');
        var fname = 'Releve-' + name.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 30), cl = { name: name, phone: /^ancien-/.test(key) ? '' : phone, vehicle: veh };
        /* Voir : le relevé s'ouvre dans le logiciel (A4, comme les factures), un par société ; on le ferme et la fiche est restée telle quelle.
           Dans l'aperçu : Télécharger, Imprimer, WhatsApp (envoi par le numéro de l'entreprise) et Partager. */
        if (pdfOnly === 'view') {
          if (!window.SU_FIND || !window.SU_FIND.viewPdf) return a.toast('Mettez le logiciel à jour');
          var byV = {}; items.forEach(function (x) { if (x.left > 0) { var k = x.company === 'SUNUS' ? 'SUNUS' : 'SA'; (byV[k] = byV[k] || []).push(x); } });
          var cosV = ['SA', 'SUNUS'].filter(function (k) { return byV[k]; }), toV = /^ancien-/.test(key) || String(key).length < 11 ? keyOf(info && info.waPhone) : key;
          if (!cosV.length) return a.toast('Ce client ne doit rien');
          var showV = function (k) { var dk = byV[k].reduce(function (t, x) { return t + x.left; }, 0);
            window.SU_FIND.viewPdf(function () { return D.statement({ client: cl, items: byV[k], company: k }); }, fname + (cosV.length > 1 ? '-' + (k === 'SA' ? 'Saloum-Automobile' : 'Saloum-Univers-Services-Groupe') : '') + '.pdf', coMsg(msg, k, dk), /^221\d{9}$/.test(toV) ? toV : ''); };
          if (cosV.length === 1) return showV(cosV[0]);
          return a.sheet('<h2>Relevé de ' + esc(name) + '</h2><div class="muted small">Ce client doit aux deux sociétés : un relevé pour chacune.</div><div class="grid2f" style="margin-top:10px">' + cosV.map(function (k) { return '<button class="btn ghost" data-co="' + k + '">' + (k === 'SA' ? 'Saloum Automobile' : 'Saloum Univers Services Groupe') + '<br><small>' + a.fmt(byV[k].reduce(function (t, x) { return t + x.left; }, 0)) + ' F</small></button>'; }).join('') + '</div>', function (e2, close) {
            e2.querySelectorAll('[data-co]').forEach(function (x) { x.onclick = function () { showV(x.dataset.co); }; }); }); /* par-dessus (règle du Retour, v956) : le Retour ramène au choix de la société */
        }
        /* PDF seulement : un fichier par société (SA, Saloum Univers Services Groupe), téléchargé pour le voir ou l'imprimer. */
        if (pdfOnly) return D.busy(b, function () { var by = {}; items.forEach(function (x) { if (x.left > 0) { var k = x.company === 'SUNUS' ? 'SUNUS' : 'SA'; (by[k] = by[k] || []).push(x); } }); var cos = Object.keys(by);
          return cos.reduce(function (pr, k) { return pr.then(function () { return D.statement({ client: cl, items: by[k], company: k }).then(function (blob) { D.saveBlob(blob, fname + (cos.length > 1 ? '-' + k : '') + '.pdf'); }); }); }, Promise.resolve()); });
        var to = /^ancien-/.test(key) || String(key).length < 11 ? keyOf(info && info.waPhone) : key;
        if (!/^221\d{9}$/.test(to)) return a.toast('Pas de numéro WhatsApp pour ce client : utilisez « PDF », ou ajoutez son numéro avec « Modifier ».');
        D.busy(b, function () { return D.statements({ client: cl, items: items }, fname, function (co, d2) { return coMsg(msg, co, d2); }, to).then(function () { a.log('vente', a.myName() + ' a envoyé le relevé de compte à ' + name + ' (' + a.fmt(due) + ' F)'); }); });
      };
      var st = el.querySelector('#cSt'); if (st) st.onclick = function () { stRun(this, false); };
      var stp = el.querySelector('#cStP'); if (stp) stp.onclick = function () { stRun(this, true); };
      var stv = el.querySelector('#cStV'); if (stv) stv.onclick = function () { stRun(this, 'view'); };
      el.querySelectorAll('[data-retv]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); var r0 = ((debts && debts.rets) || []).filter(function (x) { return x.id === b.dataset.retv; })[0]; if (r0) retView(Object.assign({ _id: r0.id }, r0)); }; });
    };
    /* Le client et ses fiches réunies (doublons fusionnés) ; une fiche réunie renvoie vers la fiche principale. */
    var subRest = function () {
      if (started) return; started = true; var G = grp.slice(0, 30);
      a.sub(a.db.collection('sales').where('clientKey', 'in', G).onSnapshot(function (q) { sales = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; if (!x.legacy) sales.push(x); }); sales.sort(function (x, y) { return (a.toDate(y.at) || 0) - (a.toDate(x.at) || 0); }); draw(); }, function () {}));
      if (a.can(['atelier', 'vendeur', 'magasinier', 'comptable'])) a.sub(a.db.collection('repairs').where('clientKey', 'in', G).onSnapshot(function (q) { reps = []; q.forEach(function (d) { var r = d.data(); r.id = d.id; if (r.status !== 'annulee') reps.push(r); }); reps.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); }); draw(); }, function () {}));
      /* Rendez-vous et devis du client, gardés et montrés comme les factures (demande du propriétaire, 19/12/2026, v925) : tous, même annulés ou absents.
         Trouvés par la fiche (clientKey) et par le numéro écrit de plusieurs façons (rendez-vous et devis d'avant sans fiche). */
      var V = []; G.forEach(function (k) { if (/^221\d{9}$/.test(k) && V.length < 25) { var n = k.slice(3), sp = n.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4'); V.push(n, k, '+' + k, sp, '+221 ' + sp); } });
      /* Deux clients au même numéro (une entreprise et un particulier) : le devis ou le rendez-vous de l'autre fiche n'est pas montré ici (v1006). */
      var other = function (x) { var ck = x.clientKey; return !!(ck && G.indexOf(ck) < 0 && cl[ck] && mainOf(cl, ck) !== key); };
      var keep = function (box) { return function (q) { q.forEach(function (d) { var x = d.data(); x.id = d.id; if (other(x)) delete box[x.id]; else box[x.id] = x; }); draw(); }; };
      if (a.can(['atelier', 'vendeur', 'magasinier', 'comptable'])) { a.sub(a.db.collection('appointments').where('clientKey', 'in', G).onSnapshot(keep(rdvs), function () {})); if (V.length) a.sub(a.db.collection('appointments').where('phone', 'in', V).onSnapshot(keep(rdvs), function () {})); }
      if (a.can(['vendeur', 'magasinier', 'agro', 'atelier', 'comptable'])) { a.sub(a.db.collection('quotes').where('clientKey', 'in', G).onSnapshot(keep(quos), function () {})); if (V.length) a.sub(a.db.collection('quotes').where('client.phone', 'in', V).onSnapshot(keep(quos), function () {})); }
    };
    a.sub(a.live('clients').onSnapshot(function (q) {
      cl = {}; q.forEach(function (d) { cl[d.id] = d.data(); }); LC.cl = cl;
      var m = mainOf(cl, key); if (m !== key) { location.replace('#/clients/' + encodeURIComponent(m)); return; }
      grp = Object.keys(cl).filter(function (k) { return mainOf(cl, k) === key; }); if (grp.indexOf(key) < 0) grp.unshift(key);
      docs = grp.map(function (k) { return cl[k]; }).filter(Boolean); info = cl[key] || null; subRest(); draw();
    }, function () {}));
    a.sub(a.live('vehicles').onSnapshot(function (q) { vehs = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; vehs.push(x); }); draw(); }, function () {}));
    a.sub(a.db.collection('orders').orderBy('createdAt', 'desc').limit(500).onSnapshot(function (q) { orders = []; q.forEach(function (d) { var o = d.data(); o.id = d.id; if (inG(keyOf(o.phone))) orders.push(o); }); draw(); }, function () {}));
    watchDebts(function (d) { debts = d; draw(); });
  }

  /* Modifier un client : nom, adresse, e-mail, note, et son numéro.
     Changer le numéro (ou en donner un à un client de l'ancien logiciel) : la fiche passe au nouveau numéro et l'ancienne fiche
     lui est réunie, comme pour les doublons. Rien n'est effacé : factures, dettes, paiements et véhicules suivent le client,
     et les rappels partent au nouveau numéro (le relais suit les fiches réunies). */
  /* Une correction du client s'applique partout où il figure (demande du propriétaire, 05/12/2026) : factures, réparations, devis,
     rendez-vous, véhicules. `keys` : toutes les fiches de la même personne (numéro d'avant, doublons réunis). Le numéro n'est recopié que s'il est donné.
     Chaque rubrique s'écrit à part : un refus dans l'une ne bloque pas les autres. */
  function spread(key, name, phone, more) {
    var a = A(), db = a.db, CL = LC.cl || {}, m = mainOf(CL, key) || key; name = String(name || '').trim(); if (!key || !name) return Promise.resolve(0);
    var keys = [key, m].concat(more || []).concat(Object.keys(CL).filter(function (k) { return mainOf(CL, k) === m; })).filter(function (k, i, l) { return k && l.indexOf(k) === i; }), n = 0;
    var same = function (x, y) { return keyOf(x) === keyOf(y); };
    var run = function (col, up) { return Promise.all(keys.map(function (k) { return db.collection(col).where('clientKey', '==', k).get().then(function (q) {
      var ops = []; q.forEach(function (d) { var u = up(d.data()); if (u) ops.push([d.ref, u]); }); var jobs = [];
      for (var i = 0; i < ops.length; i += 400) (function (part) { var b = db.batch(); part.forEach(function (o) { b.update(o[0], o[1]); }); jobs.push(b.commit().then(function () { n += part.length; }, function () {})); })(ops.slice(i, i + 400));
      return Promise.all(jobs); }, function () {}); })); };
    var sub = function (x) { var c = x.client || {}, u = {}; if (c.name !== name) u['client.name'] = name; if (phone && !same(c.phone, phone)) u['client.phone'] = phone; return Object.keys(u).length ? u : null; };
    var flat = function (x) { var u = {}; if (x.clientName !== name) u.clientName = name; if (phone && !same(x.phone, phone)) u.phone = phone; return Object.keys(u).length ? u : null; };
    /* Les factures d'avant décembre 2026 sont rangées par mois (`ownerData/old-sales-AAAA-MM`) : ce sont nos propres données, le client corrigé y est
       écrit aussi. On les retrouve par l'historique de la fiche (`hist` : numéro et date). La voiture écrite dans le nom d'origine reste affichée. */
    var arch = function () {
      return Promise.all(keys.map(function (k) { return CL[k] ? Promise.resolve(CL[k]) : db.collection('clients').doc(k).get().then(function (d) { return d.exists ? d.data() : null; }, function () { return null; }); })).then(function (docs) {
        var by = {}; docs.forEach(function (c) { ((c && c.hist) || []).forEach(function (h) { var p = String(h.d || '').split('/'); if (p.length === 3 && h.n) { var ym = p[2] + '-' + ('0' + p[1]).slice(-2); (by[ym] = by[ym] || {})[h.n] = 1; } }); });
        var O = db.collection('ownerData'), hasCar = !!parseName(name).car;
        return Object.keys(by).reduce(function (pr, ym) { return pr.then(function () { var ref = O.doc('old-sales-' + ym);
          return db.runTransaction(function (tx) { return tx.get(ref).then(function (d) { if (!d.exists) return 0; var ch = 0;
            var l = (d.data().list || []).map(function (r) { if (!by[ym][r.Ref]) return r; var car = hasCar ? '' : parseName(r._name0 || r.client_name || '').car, nn = name + (car ? ' ' + car : ''), u = {};
              if (r.client_name !== nn) { u.client_name = nn; if (!r._name0 && r.client_name) u._name0 = r.client_name; } if (phone && !same(r.client_tele, phone)) u.client_tele = phone;
              if (!Object.keys(u).length) return r; ch++; return Object.assign({}, r, u); });
            if (ch) tx.update(ref, { list: l }); return ch; }); }).then(function (c) { n += c || 0; }, function () {}); }); }, Promise.resolve());
      }).catch(function () {});
    };
    /* Ses chargements de Saloum Agro suivent son nouveau numéro (v974 ; l'assistant le faisait déjà) : la facture envoyée par « Terminer » part au bon numéro. L'ancien est gardé dans `edits`. */
    var lots = function () {
      var nk = keyOf(phone); if (!phone || nk.length < 11) return Promise.resolve();
      var hit = function (v) { return keyOf(v.tel) !== nk && (keys.indexOf(keyOf(v.tel)) >= 0 || (!!v.key && keys.indexOf(v.key) >= 0)); };
      return db.collection('cultures').where('kind', '==', 'lot').get().then(function (q) { var jobs = []; q.forEach(function (d) {
        if (!(d.data().vend || []).some(hit)) return;
        jobs.push(db.runTransaction(function (tx) { return tx.get(d.ref).then(function (f) { var D = f.data() || {}, ch = [], v2 = (D.vend || []).map(function (v) { if (!hit(v)) return v; ch.push(v.name + ' : téléphone ' + (v.tel || '—') + ' → ' + prettyPhone(nk)); return Object.assign({}, v, { tel: prettyPhone(nk), key: nk }); });
          if (ch.length) tx.update(d.ref, { vend: v2, edits: (D.edits || []).concat([{ at: Date.now(), byName: a.myName ? a.myName() : '', ch: ch.join(' ; ') }]).slice(-30) }); return ch.length; }); }).then(function (c) { if (c) n++; }, function () {})); });
        return Promise.all(jobs); }, function () {});
    };
    return Promise.all([run('sales', sub), run('quotes', sub), run('repairs', flat), run('appointments', flat), run('vehicles', flat), arch(), lots()]).then(function () { return n; }, function () { return n; });
  }
  /* Le numéro d'aujourd'hui d'un client, pour l'écrire sur ses anciennes factures (v974) : même règle que telNow() du relais (sa fiche est passée à un nouveau numéro : mergedAt = numAt).
     Deux fiches en double seulement réunies ne changent rien. Liste des clients pas encore lue : le numéro écrit sur la facture. */
  function telNow(phone) {
    var a = A(), k0 = keyOf(phone), k = k0, cl = LC.cl, s = !cl && a && a.liveSnap ? a.liveSnap('clients') : null; if (k0.length < 11) return phone;
    if (s) { cl = {}; s.forEach(function (d) { cl[d.id] = d.data(); }); } if (!cl) return phone;
    for (var i = 0; i < 5; i++) { var f = cl[k], g = f && f.mergedInto ? cl[f.mergedInto] : null; if (!g || !/^\d{11,15}(-[ep])?$/.test(f.mergedInto) || !+g.numAt || +g.numAt !== +f.mergedAt) break; k = f.mergedInto; }
    k = k.replace(/-[ep]$/, ''); return k === k0 ? phone : prettyPhone(k); /* -e / -p : deux clients au même numéro (v995) */
  }
  /* « Modifier le client » depuis n'importe quelle page (facture, réparation…) : la même fenêtre que sur la fiche du client. */
  function editKey(key, fb) {
    var a = A(); key = String(key || ''); fb = fb || {}; if (!key) return a.toast('Ce client n\'a pas encore de fiche : ajoutez son téléphone');
    var go = function () { var CL = LC.cl || {}, m = mainOf(CL, key) || key, c = CL[m] || CL[key]; if (!c) return a.toast('Fiche du client introuvable');
      editClient(Object.assign({}, c, { key: m, full: c.name || '', name: personOf(c) || fb.name || '', phone: c.phone || prettyPhone(m) })); };
    if (LC.cl && LC.cl[key]) return go();
    var done = false, un = a.live('clients').onSnapshot(function (q) { if (done) return; done = true; var cl = {}; q.forEach(function (d) { cl[d.id] = d.data(); }); LC.cl = cl; setTimeout(function () { try { if (un) un(); } catch (e) {} }, 0); go(); }, function () { a.toast('Lecture impossible'); });
  }
  function editClient(c, focusTel) {
    var a = A(), esc = a.esc, isNew = !c, dupAsk = ''; c = c || {};
    var anc = !isNew && /^ancien-/.test(c.key || ''), cur = isNew ? '' : waOf(c.key, c), okNum = isNew || canEdit();
    var kc = isNew ? 'particulier' : catOf({ cat: c.cat, name: c.full || c.name, oldName: c.oldName }), kTouch = false, pn = isNew ? null : pnOf(Object.assign({}, c, { name: c.full || c.name, company: '', cat: '' }));
    a.sheet('<h2>' + (isNew ? 'Nouveau client' : 'Modifier le client') + '</h2>' + (anc && !cur ? '<div class="note">Ce client n\'a pas encore de téléphone. Écrivez son numéro WhatsApp : les rappels et le relevé de compte lui seront envoyés.</div>' : '') +
      '<div class="field"><span>Catégorie</span><div class="chips" data-liste="1" id="kC" style="flex-wrap:wrap;overflow:visible">' + CATS.map(function (x) { return '<button type="button" class="chip' + (x[0] === kc ? ' on' : '') + '" data-c="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      (!isNew && !c.cat ? '<div class="small muted" style="margin-top:4px">Devinée d\'après le nom : touchez la bonne catégorie si ce n\'est pas celle-là.</div>' : '') + '</div>' +
      /* Catégorie en premier (demande de Mandiaye, 09/12/2026 : « la partie entreprise doit être en haut ; à la place de nom, c'est raison sociale ») ; ce qu'on note en plus selon la catégorie. */
      '<div class="grid2f"><label class="field" data-nopro="entreprise"' + (kc === 'entreprise' ? ' hidden' : '') + '><span>Prénom</span><input class="input" id="kF" maxlength="40" autocapitalize="words" value="' + esc(pn && !pn.co ? pn.first : c.firstName || '') + '"></label>' +
      '<label class="field"><span id="kNl">' + (kc === 'entreprise' ? 'Raison sociale *' : 'Nom') + '</span><input class="input" id="kN" maxlength="100"' + (kc === 'entreprise' ? ' style="text-transform:uppercase"' : ' autocapitalize="words"') + ' value="' + esc((kc === 'entreprise' ? c.company || c.name : pn && !pn.co ? pn.last : c.lastName || (c.firstName ? '' : c.name)) || '') + '"></label></div>' +
      '<div data-pro="entreprise"' + (kc === 'entreprise' ? '' : ' hidden') + '>' +
      '<div class="grid2f"><label class="field"><span>NINEA</span><input class="input" id="kNi" maxlength="30" value="' + esc(c.ninea || '') + '"></label>' +
      '<label class="field"><span>RCCM</span><input class="input" id="kRc" maxlength="40" placeholder="SN.DKR.…" value="' + esc(c.rccm || '') + '"></label></div>' +
      '<div class="grid2f"><label class="field"><span>Personne à contacter</span><input class="input" id="kCt" maxlength="80" value="' + esc(c.contact || '') + '"></label>' +
      '<label class="field"><span>Adresse de facturation (si différente)</span><input class="input" id="kBa" maxlength="120" value="' + esc(c.billAddr || '') + '"></label></div>' +
      '<div class="small muted" style="margin:-2px 0 8px">Le NINEA et le RCCM s\'écrivent tout seuls sur ses factures et ses devis.</div></div>' +
      '<div data-pro="garagiste"' + (kc === 'garagiste' ? '' : ' hidden') + '><div class="grid2f"><label class="field"><span>Nom du garage</span><input class="input" id="kGa" maxlength="80" value="' + esc(c.garage || '') + '"></label>' +
      '<label class="field"><span>Quartier</span><input class="input" id="kQu" maxlength="60" value="' + esc(c.quartier || '') + '"></label></div>' +
      '<label class="field"><span>Remise habituelle sur les pièces (%)</span><input class="input" id="kRe" type="number" inputmode="numeric" min="0" max="50" step="1" value="' + esc(c.remise > 0 ? String(c.remise) : '') + '" placeholder="ex. 10"></label>' +
      '<div class="small muted" style="margin:-2px 0 8px">Proposée toute seule au comptoir, jamais sous le prix en gros.</div></div>' +
      '<label class="field"><span>Adresse</span><input class="input" id="kA" maxlength="120" value="' + esc(c.address || '') + '"></label>' +
      '<div class="grid2f"><label class="field"><span>' + (anc && !cur ? 'Numéro WhatsApp' : 'Téléphone *') + '</span><input class="input" id="kP" type="tel" inputmode="tel" maxlength="25" value="' + esc(cur ? prettyPhone(cur) : '') + '"' + (okNum ? '' : ' disabled') + '></label>' +
      '<label class="field"><span>E-mail</span><input class="input" id="kE" type="email" maxlength="80" value="' + esc(c.email || '') + '"></label></div>' +
      (!isNew && cur && okNum ? '<div class="small muted" style="margin:-2px 0 8px">Si vous changez le numéro, toutes ses factures (même les anciennes), ses paiements et ses rappels suivent le client.</div>' : '') +
      '<label class="field"><span>Note (remarque)</span><input class="input" id="kT" maxlength="200" value="' + esc(c.note || '') + '"></label>' +
      '<div id="kTw" hidden></div><div class="note" id="kW" hidden></div><button class="btn full" id="kGo">Enregistrer</button>',
      function (el, close) {
        if (focusTel) setTimeout(function () { var i = el.querySelector('#kP'); if (i) { try { i.focus(); } catch (e) {} } }, 250);
        var warn = function (t) { var w = el.querySelector('#kW'); w.hidden = false; w.textContent = t; };
        el.querySelector('#kC').onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; kc = b.dataset.c; kTouch = true; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); el.querySelectorAll('[data-pro]').forEach(function (x) { x.hidden = x.dataset.pro !== kc; }); el.querySelectorAll('[data-nopro]').forEach(function (x) { x.hidden = x.dataset.nopro === kc; }); el.querySelector('#kNl').textContent = kc === 'entreprise' ? 'Raison sociale *' : 'Nom'; el.querySelector('#kN').style.textTransform = kc === 'entreprise' ? 'uppercase' : ''; };
        pnWire(el.querySelector('#kF'), el.querySelector('#kN'), { skip: function () { return kc === 'entreprise'; } });
        /* Est-ce le même client ? (v995) : même nom ou même numéro. Nouveau client : « Oui » ouvre sa fiche ; nouveau numéro sur une fiche : seulement le numéro est regardé. */
        var TW = twinWire(el.querySelector('#kTw'), { ask: isNew, all: function () { var m = LC.cl || {}; return Object.keys(m).map(function (k) { return Object.assign({ id: k }, m[k]); }); },
          read: function () { var f = kc === 'entreprise' ? '' : el.querySelector('#kF').value, ph = el.querySelector('#kP').value; if (!isNew && (!okNum || !ph.trim() || keyOf(ph) === cur)) return null; return { name: [f, el.querySelector('#kN').value].join(' ').trim(), phone: ph, co: kc === 'entreprise', self: isNew ? '' : c.key, onlyNum: !isNew }; },
          use: function (y) { if (isNew) { close(); setTimeout(function () { location.hash = '#/clients/' + encodeURIComponent(y.id); }, 260); return; } join = y.id; dupAsk = keyOf(el.querySelector('#kP').value); el.querySelector('#kGo').click(); } }), join = '', sep = '';
        if (isNew) ['#kF', '#kN', '#kP'].forEach(function (i) { el.querySelector(i).addEventListener('input', TW.see); });
        el.querySelector('#kGo').onclick = function () {
          if (kc !== 'entreprise' && (pnRun(el.querySelector('#kF'), el.querySelector('#kN'), {}) || pnHold(el.querySelector('#kN')))) return a.toast('Prénom et nom remis à leur place : vérifiez, puis touchez encore Enregistrer.');
          var btn = this, ln = kc === 'entreprise' ? el.querySelector('#kN').value.trim().toUpperCase() : wrN(el.querySelector('#kN').value, el.querySelector('#kF').value + ' ' + el.querySelector('#kN').value), fn = kc === 'entreprise' ? '' : wrN(el.querySelector('#kF').value, el.querySelector('#kF').value + ' ' + el.querySelector('#kN').value), n = [fn, ln].filter(Boolean).join(' '), ph = el.querySelector('#kP').value.trim(), nk = keyOf(ph), em = el.querySelector('#kE').value.trim();
          if ((kc === 'entreprise' ? ln : n).length < 2) return a.toast(kc === 'entreprise' ? 'Écrivez la raison sociale' : 'Écrivez le prénom ou le nom');
          if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return a.toast('E-mail incorrect (ou laissez vide)');
          var CL = LC.cl || {}, col = a.db.collection('clients'), now = Date.now(), numB = String(cur || '').replace(/-[ep]$/, '');
          /* La fiche d'une personne qui devient une entreprise (ou l'inverse) avec un autre nom : le même client, ou deux clients au même numéro ? (v1005) */
          var coN = kc === 'entreprise', c1 = Object.assign({}, c, { name: c.full || c.name }), old1 = personOf(c1) || c.name || '';
          if (!isNew && !sep && mixC(c1, n, coN) && numB.length >= 11 && (!ph || keyOf(ph) === cur)) {
            var w0 = el.querySelector('#kW'), did0 = numB + (coN ? '-e' : '-p'); w0.hidden = false; w0.className = 'note warn su-tw';
            w0.innerHTML = '<b>« ' + esc(n) + ' » et « ' + esc(old1) + ' » : est-ce le même client ?</b><div class="small">Deux clients (une entreprise et un particulier, par exemple) peuvent avoir le même numéro : chacun garde alors sa fiche et son compte.</div>' +
              (CL[did0] ? '' : '<button type="button" class="btn full su-twb" data-sep="2" style="margin-top:8px"><span>Non, deux clients différents<small>« ' + esc(old1) + ' » ne change pas ; « ' + esc(n) + ' » a sa propre fiche.</small></span></button>') +
              '<button type="button" class="btn ghost full su-twb" data-sep="1" style="margin-top:8px"><span>Oui, le même client : changer cette fiche</span></button>';
            w0.querySelectorAll('[data-sep]').forEach(function (b) { b.onclick = function () { sep = b.dataset.sep; w0.hidden = true; w0.innerHTML = ''; w0.className = 'note'; el.querySelector('#kGo').click(); sep = ''; }; });
            try { w0.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} return a.toast('Répondez d\'abord : est-ce le même client ?');
          }
          var base = { name: n, lastName: ln, firstName: fn, address: el.querySelector('#kA').value.trim(), email: em, note: el.querySelector('#kT').value.trim(), updatedAt: now, updatedBy: a.S.email };
          /* Catégorie : celle qu'on a touchée ; un nouveau client sans choix prend celle devinée d'après son nom. */
          base.cat = isNew && !kTouch ? catGuess(n) : kc; if (base.cat !== c.cat) { base.catAt = now; base.catBy = a.S.email; }
          var gv = function (id) { var i = el.querySelector(id); return i ? i.value.trim() : ''; }, rm = Math.round(+gv('#kRe') || 0);
          if (rm < 0 || rm > 50) return a.toast('Remise : entre 0 et 50 %');
          base.company = kc === 'entreprise' ? ln : ''; base.contact = gv('#kCt'); base.ninea = gv('#kNi').toUpperCase(); base.rccm = gv('#kRc').toUpperCase(); base.billAddr = gv('#kBa');
          base.garage = gv('#kGa'); base.quartier = gv('#kQu'); base.remise = rm;
          var fail = function (e) { btn.disabled = false; a.toast('Refusé (' + ((e && e.code) || 'erreur') + ')'); };
          /* 1. Nouveau client. Si le numéro est déjà celui de quelqu'un, on n'écrase pas sa fiche : on le dit. */
          if (isNew) {
            if (!nk || nk.length < 11) return a.toast('Écrivez un téléphone valable');
            /* Même nom ou même numéro : la question « Est-ce le même client ? » (v995 ; avant, refusé). Deux clients au même numéro (09/12/2026, une entreprise et un particulier ; depuis la v995, aussi deux
               personnes) : la 2e fiche prend le numéro suivi de -e (entreprise) ou -p (particulier, garagiste), avec le numéro dans waPhone (rappels, relevés). */
            var twq = TW.ok(); if (twq) return a.toast(twq);
            var did = TW.key() || nk; if (did !== nk) base.waPhone = nk;
            base.phone = ph; base.createdAt = now; btn.disabled = true;
            return col.doc(did).set(base, { merge: true }).then(function () { TW.link(did); close(); a.toast('Client enregistré'); location.hash = '#/clients/' + did; }).catch(fail);
          }
          if (sep === '2') { /* deux clients : la fiche d'avant ne change pas */
            var k2 = numB + (coN ? '-e' : '-p'); base.waPhone = numB; base.phone = prettyPhone(numB); base.createdAt = now; base.dupOk = [c.key]; btn.disabled = true;
            return col.doc(k2).set(base, { merge: true }).then(function () { col.doc(c.key).set({ dupOk: firebase.firestore.FieldValue.arrayUnion(k2) }, { merge: true }).catch(function () {}); close(); a.toast('Deux clients : « ' + old1 + ' » et « ' + n + ' »'); location.hash = '#/clients/' + k2; }).catch(fail);
          }
          if (okNum && !ph && cur) return a.toast('Écrivez le numéro de téléphone');
          /* 2. Le numéro ne change pas : le reste est enregistré sur la même fiche. */
          if (!(okNum && ph && nk !== cur)) {
            if (!anc) base.phone = c.phone || prettyPhone(c.key);
            /* Le nom de l'ancien logiciel portait la voiture (« DIOP X4 AA 552 MZ ») : il est gardé dans oldName, la voiture reste affichée. */
            if (c.full && !c.oldName && c.full !== n && parseName(c.full).car) base.oldName = c.full;
            /* Une fiche réunie (doublons) garde le nom de la personne à part : il suit la correction, sinon l'ancien nom resterait affiché. */
            if (c.person) base.person = n;
            btn.disabled = true;
            return col.doc(c.key).set(base, { merge: true }).then(function () { close(); a.toast('Client enregistré'); spread(c.key, n, '').then(function (k) { if (k) a.toast('Client corrigé partout : ' + k + ' document' + (k > 1 ? 's' : '') + ' mis à jour'); }); }).catch(function (e) {
              /* Compte qui ne peut pas écrire une fiche existante (Cheikh, 13/12/2026 : « je dois pouvoir modifier le nom des clients ») : le relais corrige le nom, partout. */
              if (!(e && e.code === 'permission-denied') || !n) return fail(e);
              return waCall('/wa/client/nom', { key: c.key, first: fn, last: ln }).then(function (r) { if (!r || !r.ok) throw r || {}; close(); a.toast('Nom corrigé : ' + (r.name || n) + ' (fiche et documents)'); }).catch(function () { fail(e); });
            });
          }
          /* 3. Nouveau numéro : la fiche passe à ce numéro, et les fiches d'avant lui sont réunies. */
          if (nk.length < 11) return a.toast('Écrivez un numéro à 9 chiffres (ex. 77 123 45 67)');
          var me = c.key, tgt = CL[nk] || null, tMain = tgt ? mainOf(CL, nk) : '', same = !!tgt && tMain === me;
          /* Ce numéro est déjà celui d'un autre client : « Oui, c'est lui » réunit les deux fiches ; « Non » garde les deux, chacune avec son compte (v995). */
          var two = '', num9 = nk; if (dupAsk !== nk) { var tq = TW.ok(); if (tq) return a.toast(tq); two = TW.key(); } else if (join && join !== nk && CL[join]) { if (/-[ep]$/.test(join)) { nk = join; tgt = CL[join]; base.waPhone = num9; } else tgt = CL[nk] || CL[join]; tMain = join; }
          if (two) { nk = two; tgt = null; tMain = ''; same = false; base.waPhone = num9; }
          var grp = function (m) { return Object.keys(CL).filter(function (k) { return mainOf(CL, k) === m; }); };
          var others = [me].concat(grp(me)).concat(tgt && !same ? [tMain].concat(grp(tMain)) : []).filter(function (k, i, l) { return k !== nk && l.indexOf(k) === i; });
          var FV = firebase.firestore.FieldValue, tg = tgt || {}, srcs = others.map(function (k) { return CL[k]; }).filter(Boolean);
          var d = Object.assign({}, base, { phone: prettyPhone(num9), merged: FV.arrayUnion.apply(null, others), mergedInto: FV.delete(), numFrom: cur || me, numAt: now });
          if (c.person || tg.person) d.person = n; if (!tgt) d.createdAt = (CL[me] && CL[me].createdAt) || now;
          /* Ce que Mandiaye a décidé pour les rappels suit le client (arrêt, pause, rythme), et les rappels déjà envoyés restent comptés. */
          var cp = function (x, l) { l.forEach(function (f) { if (x[f] != null) d[f] = x[f]; }); };
          var sd = tg.relanceStop ? null : srcs.filter(function (x) { return x.relanceStop; })[0]; if (sd) cp(sd, ['relanceStop', 'relanceStopAt', 'relanceStopWhy', 'contestSummary', 'contestText']);
          var mx = function (f) { return srcs.reduce(function (t, x) { return Math.max(t, +x[f] || 0); }, 0); };
          if (mx('relanceUntil') > (+tg.relanceUntil || 0)) d.relanceUntil = mx('relanceUntil'); if (mx('relanceEvery') > (+tg.relanceEvery || 0)) d.relanceEvery = mx('relanceEvery');
          var ed = tg.relanceNote || tg.relanceExceptAt ? null : srcs.filter(function (x) { return x.relanceNote || x.relanceExceptAt; })[0]; if (ed) cp(ed, ['relanceNote', 'relanceExceptBy', 'relanceExceptAt']);
          var lr = srcs.slice().sort(function (x, y) { return (+y.lastReminder || 0) - (+x.lastReminder || 0); })[0];
          if (lr && +lr.lastReminder > (+tg.lastReminder || 0)) cp(lr, ['lastReminder', 'lastReminderBy', 'lastReminderDue', 'lastReminderHow']);
          var rc = Math.max(mx('reminders'), +tg.reminders || 0); if (rc) d.reminders = rc;
          var rl = [].concat.apply(tg.remindLog || [], srcs.map(function (x) { return x.remindLog || []; })).map(Number).filter(Boolean).sort(function (x, y) { return x - y; }).filter(function (t, i, l) { return l.indexOf(t) === i; }).slice(-6); if (rl.length) d.remindLog = rl;
          var bt = a.db.batch(); bt.set(col.doc(nk), d, { merge: true });
          others.forEach(function (k) { var x = CL[k] || {}, u = { mergedInto: nk, mergedAt: now, mergedBy: a.S.email }; if (x.relanceStop || +x.relanceUntil || +x.relanceEvery) { u.relanceStop = false; u.relanceUntil = 0; u.relanceEvery = 0; } bt.set(col.doc(k), u, { merge: true }); });
          btn.disabled = true;
          bt.commit().then(function () {
            close(); a.toast(cur ? 'Numéro changé : les rappels iront au nouveau numéro' : 'Numéro enregistré : ce client entre dans les rappels');
            a.log('client', a.myName() + (cur ? ' a changé le numéro de ' + n + ' : ' + prettyPhone(cur) + ' → ' + prettyPhone(num9) : ' a ajouté le numéro de ' + n + ' : ' + prettyPhone(num9)) + (tgt && !same ? ' (fiches réunies)' : two ? ' (même numéro qu\'un autre client)' : '')); if (two) TW.link(nk);
            spread(nk, n, prettyPhone(num9), others);
          }).catch(fail);
        };
      });
  }

  /* Ajouter ou modifier un véhicule d'un client : matricule, marque, modèle, VIN, carburant, chauffeur.
     v = le véhicule à modifier : sa fiche (v.id), ou la voiture écrite dans le nom de l'ancien logiciel (pas encore de fiche). */
  /* Désactiver un véhicule (vendu, offert à quelqu'un d'autre) : il n'est plus proposé ni affiché nulle part, sauf sur la fiche du client,
     où il reste avec la mention « Désactivé » et la touche « Réactiver ». Rien n'est effacé : factures, réparations et chiffres ne changent pas. */
  var OFFW = [['vendu', 'Vendu'], ['offert', 'Offert à quelqu\'un'], ['autre', 'Autre raison']];
  function offTxt(v) { v = v || {}; var w = (OFFW.filter(function (x) { return x[0] === v.offWhy; })[0] || [0, 'Désactivé'])[1]; return 'Désactivé · ' + w.toLowerCase() + (v.offTo ? ' à ' + v.offTo : '') + (v.offAt ? ' le ' + new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Dakar' }).format(new Date(v.offAt)) : ''); }
  function vehOff(v, done) {
    var a = A(), esc = a.esc, plate = String(v.plate || v.id || '').toUpperCase(), id = v.id || plate.replace(/[^A-Z0-9]/g, '');
    if (id.length < 2) return a.toast('Ce véhicule n\'a pas de matricule');
    var fin = function () { if (window.SU_PICK && window.SU_PICK.reset) window.SU_PICK.reset(); if (done) done(); };
    if (v.off) return a.ask('Réactiver le véhicule ' + plate + ' ? Il sera de nouveau proposé partout.', 'Oui, réactiver').then(function (ok) {
      if (!ok) return; a.db.collection('vehicles').doc(id).set({ off: false, onAt: Date.now(), onBy: a.S.email }, { merge: true }).then(function () { a.log('atelier', a.myName() + ' a réactivé le véhicule ' + plate); a.toast('Véhicule réactivé'); fin(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
    });
    var why = 'vendu';
    a.sheet('<h2>Désactiver le véhicule</h2><div class="muted small"><span class="plate">' + esc(plate) + '</span> ' + esc([v.brand, v.model].filter(Boolean).join(' ')) + (v.clientName ? ' · ' + esc(v.clientName) : '') + '</div>' +
      '<div class="note">Il ne sera plus proposé ni affiché nulle part, sauf sur la fiche du client. Ses factures, ses réparations et les chiffres ne changent pas. On peut le réactiver à tout moment.</div>' +
      '<div class="field"><span>Pourquoi ?</span><div class="chips" data-liste="1" id="voW">' + OFFW.map(function (x) { return '<button type="button" class="chip' + (x[0] === why ? ' on' : '') + '" data-w="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
      '<label class="field"><span>À qui ? (facultatif)</span><input class="input" id="voT" maxlength="80" placeholder="Nom du nouveau propriétaire"></label>' +
      '<button class="btn full" id="voGo">Désactiver le véhicule</button>', function (el, close) {
        el.querySelector('#voW').onclick = function (e) { var b = e.target.closest('[data-w]'); if (!b) return; why = b.dataset.w; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); };
        el.querySelector('#voGo').onclick = function () {
          var b = this, to = el.querySelector('#voT').value.trim(); b.disabled = true;
          var d = { plate: plate, off: true, offWhy: why, offTo: to, offAt: Date.now(), offBy: a.S.email }; if (!v.id && v.clientKey) { d.clientKey = v.clientKey; d.clientName = v.clientName || ''; if (v.phone) d.phone = v.phone; if (v.model) d.model = v.model; } /* véhicule écrit seulement dans le nom du client : il reçoit sa fiche */
          a.db.collection('vehicles').doc(id).set(d, { merge: true })
            .then(function () { a.log('atelier', a.myName() + ' a désactivé le véhicule ' + plate + ' (' + why + (to ? ' à ' + to : '') + ')'); close(); a.toast('Véhicule désactivé'); fin(); })
            .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function vehSheet(key, name, phone, v) {
    var a = A(), esc = a.esc, ed = !!(v && v.id), old = !!(v && !v.id); v = v || {};
    var inp = function (id, l, val, x) { return '<label class="field"><span>' + l + '</span><input class="input" id="' + id + '" value="' + esc(val || '') + '"' + (x || '') + '></label>'; };
    a.sheet('<h2>' + (ed ? 'Modifier le véhicule' : old ? 'Enregistrer ce véhicule' : 'Nouveau véhicule') + '</h2><div class="muted small">Pour ' + esc(name) + '</div>' +
      (old ? '<div class="note">Ce véhicule vient du nom du client. Complétez, puis enregistrez : il aura sa fiche.</div>' : '') +
      '<div class="grid2f">' + inp('vP', ed ? 'Matricule (ne se change pas)' : 'Matricule *', ed ? (v.plate || v.id) : v.plate, ' maxlength="15" style="text-transform:uppercase" placeholder="DK-1234-AB"' + (ed ? ' disabled' : '')) + inp('vB', 'Marque', v.brand, ' maxlength="30" placeholder="BMW"') + '</div>' +
      '<div class="grid2f">' + inp('vM', 'Modèle', ed ? v.model : (v.model || v.desc), ' maxlength="60" placeholder="X5"') + '<label class="field"><span>Carburant</span><select class="input" id="vF"><option value="">Non précisé</option>' + ['Essence', 'Diesel', 'Hybride', 'Électrique'].map(function (f) { return '<option' + (v.fuel === f ? ' selected' : '') + '>' + f + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="row" style="gap:8px;align-items:center;margin:4px 0 8px"><button type="button" class="btn ghost sm" id="vCG">Photo de la carte grise</button><span class="small muted" id="vCGi">Remplit tout seul.</span></div>' +
      inp('vV', 'N° de châssis (VIN)', v.vin, ' maxlength="17" style="text-transform:uppercase"') +
      '<div class="small muted" style="margin-top:4px">Chauffeur (s\'il conduit la voiture à la place du propriétaire)</div><div class="grid2f">' + inp('vDn', 'Nom du chauffeur', v.driverName, ' maxlength="60"') + inp('vDp', 'Téléphone du chauffeur', v.driverPhone, ' type="tel" maxlength="25"') + '</div>' +
      '<button class="btn full" id="vGo">Enregistrer le véhicule</button>', function (el, close) {
        if (a.cgWire) a.cgWire(el.querySelector('#vCG'), { plate: ed ? null : el.querySelector('#vP'), brand: el.querySelector('#vB'), model: el.querySelector('#vM'), vin: el.querySelector('#vV'), fuel: el.querySelector('#vF') }, el.querySelector('#vCGi'));
        el.querySelector('#vGo').onclick = function () {
          var $ = function (i) { return el.querySelector('#' + i).value.trim(); }, plate = (ed ? String(v.plate || v.id) : $('vP')).toUpperCase(), id = ed ? v.id : plate.replace(/[^A-Z0-9]/g, ''), vin = $('vV').toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (id.length < 4) return a.toast('Écrivez le matricule'); if (vin && (vin.length < 7 || vin.length > 17)) return a.toast('Le VIN doit avoir de 7 à 17 lettres ou chiffres (ou laissez vide)');
          this.disabled = true; var b = this;
          a.db.collection('vehicles').doc(id).set({ plate: plate, brand: $('vB'), model: $('vM'), fuel: el.querySelector('#vF').value, vin: vin, driverName: $('vDn'), driverPhone: $('vDp'), clientKey: key, clientName: name, phone: phone || '', updatedAt: Date.now() }, { merge: true })
            .then(function () { a.log('atelier', a.myName() + (ed ? ' a modifié le véhicule ' + plate + ' de ' : ' a ajouté le véhicule ' + plate + ' à ') + name); close(); a.toast(ed ? 'Véhicule modifié' : 'Véhicule ajouté'); })
            .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Message du relevé d'une société : son nom et ce qui reste à lui payer. */
  function coMsg(msg, co, due) {
    var a = A(), N = co === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile';
    return String(msg || '').replace(/il reste [\d\s\u202f\u00a0]+ F/, 'il reste ' + a.fmt(due) + ' F à ' + N).replace(/\n[^\n]*$/, '\n' + (co === 'SUNUS' ? 'Saloum Univers Services Groupe' : 'Saloum Automobile'));
  }
  /* Encaisser : le montant est réparti sur les factures les plus anciennes d'abord. */
  function paySheet(key, name, open, opt) {
    opt = opt || {}; var a = A(), due = open.reduce(function (t, s) { return t + s.left; }, 0);
    a.sheet('<h2>Paiement de ' + a.esc(name) + '</h2><div class="card kpi" style="text-align:center"><div class="t">Reste à payer</div><div class="v warn">' + a.fmt(due) + ' F</div></div>' +
      '<label class="field"><span>Montant reçu (F)</span><input class="input" id="yA" type="number" inputmode="numeric" value="' + (opt.amount ? Math.min(opt.amount, due) : due) + '"></label>' + (opt.note ? '<div class="note">' + a.esc(opt.note) + '</div>' : '') +
      '<div class="field"><span>Payé par</span><div class="roles"' + (opt.mode ? ' data-modeok' : '') + '>' + ['especes', 'wave', 'om', 'virement', 'cheque'].map(function (k, i) { return '<label class="choice"><input type="radio" name="ym" value="' + k + '"' + ((opt.mode ? opt.mode === k : i === 0) ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') +
        '<label class="choice"><input type="radio" name="ym" value="echange"><b>Échange (véhicule, terrain…)</b></label><label class="choice"><input type="radio" name="ym" value="plus"><b>Plusieurs moyens</b></label></div></div><div id="yMulti" hidden></div>' + /* répartir l'argent sur plusieurs moyens */
      '<div id="yRecu" hidden></div>' + /* reçu du paiement (v1000) */ '<div data-acct></div>' +
      '<div class="small muted">Le paiement solde d\'abord les factures les plus anciennes.</div><button class="btn full" id="yGo">Enregistrer le paiement</button>',
      function (el, close) {
        var actOf = function (x) { return x.act || SU_ACT_OF(x.items); }, allAgro = open.length && open.every(function (x) { return actOf(x) === 'agro'; });
        if (window.SU_ACCT) window.SU_ACCT.mount(el, (open[0] || {}).site, allAgro ? 'agro' : 'fac');
        /* Plusieurs moyens : on écrit le montant de chaque moyen (Espèces, Wave…) ; chacun devient un paiement. */
        var MP = null, ymSel = function () { return el.querySelector('input[name=ym]:checked').value; };
        el.addEventListener('change', function (e) { if (!e.target || e.target.name !== 'ym') return; var xg = ymSel() === 'echange', on = ymSel() === 'plus' || xg; if (MP && MP.start !== (xg ? 'echange' : '')) MP = null; el.querySelector('#yMulti').hidden = !on; el.querySelector('#yA').closest('.field').hidden = on; if (on && !MP) { MP = a.multiPay(el.querySelector('#yMulti'), Math.min(due, Math.round(+el.querySelector('#yA').value || due)), null, xg ? 'echange' : ''); MP.start = xg ? 'echange' : ''; } });
        /* Le reçu du paiement (v1000) : gardé sur chaque paiement écrit ici, visible sur la facture et dans l'historique du client. */
        var RB = window.SU_PREUVE ? window.SU_PREUVE.box(el.querySelector('#yRecu'), { key: function () { return key; }, pre: opt.files, amt: function (k) { var m = ymSel(), mp = m === 'plus' || m === 'echange', l = mp && MP ? MP.get().filter(function (x) { return x.m === k; })[0] : null; return l ? l.a : mp ? 0 : Math.round(+el.querySelector('#yA').value || 0); } }) : null;
        var recSet = function () { var c = el.querySelector('input[name=ym]:checked'), m = c ? c.value : ''; if (RB) RB.set((m === 'plus' || m === 'echange') && MP ? MP.get().map(function (l) { return l.m; }) : [m]); };
        ['change', 'input', 'click'].forEach(function (ev) { el.addEventListener(ev, function (e) { if (e.target && e.target.closest && e.target.closest('#yRecu')) return; setTimeout(recSet, 0); }); }); recSet();
        if ((opt.files || []).length) el.querySelector('#yRecu').insertAdjacentHTML('beforebegin', '<div class="small" style="margin:4px 0">📎 ' + opt.files.length + ' pièce(s) déjà jointe(s) : elle(s) reste(nt) avec le paiement.</div>');
        el.querySelector('#yGo').onclick = function () {
          var mode = ymSel(), lines = mode === 'plus' || mode === 'echange' ? (MP ? MP.get() : []) : null, amt = lines ? lines.reduce(function (t, l) { return t + l.a; }, 0) : Math.round(+el.querySelector('#yA').value || 0), bad = lines ? a.mpBad(lines) : '';
          if (bad) return a.toast(bad);
          if (!(amt > 0)) return a.toast('Écrivez le montant');
          if (amt > due) return a.toast('Le montant dépasse ce que le client doit (' + a.fmt(due) + ' F)');
          if (RB && RB.busy()) return a.toast('Le reçu est en train de partir : attendez un instant');
          if (!lines) lines = [{ m: mode, a: amt }];
          /* Jamais de doublon : le même client a-t-il déjà payé ce montant aujourd'hui ? */
          if (a.dupGate(this, function () { var t0 = new Date(); t0.setHours(0, 0, 0, 0); var pq0 = a.db.collection('payments').where('clientKey', '==', key); if (allAgro && a.agroOnly && a.agroOnly()) pq0 = pq0.where('act', '==', 'agro'); return pq0.get().then(function (q) { var g = {}; q.forEach(function (d) { var x = d.data(), t = a.toDate(x.at); if (!t || t < t0) return; var k = Math.floor(t.getTime() / 6e4); g[k] = (g[k] || 0) + Math.round(+x.amount || 0); }); return Object.keys(g).filter(function (k) { return g[k] === amt; }).map(function (k) { return a.fmt(amt) + ' F déjà encaissés aujourd\'hui à ' + new Date(k * 6e4).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }) + ' pour ' + name; }); }); }, 'Ce paiement')) return;
          var b = a.db.batch(), acct = window.SU_ACCT ? window.SU_ACCT.read(el) : '', list = open.slice().sort(function (x, y) { return dateOf(x) - dateOf(y); }), lefts = list.map(function (s) { return s.left; }), PI = [], rec = RB ? RB.get() : {};
          /* Chaque moyen solde d'abord les factures les plus anciennes, puis le moyen suivant continue où le précédent s'est arrêté. */
          lines.forEach(function (ln) { var left = ln.a, mode = ln.m; list.forEach(function (s, si) { if (left <= 0 || lefts[si] <= 0) return; var part = Math.min(left, lefts[si]); left -= part; lefts[si] -= part; var pr = a.db.collection('payments').doc(); PI.push({ id: pr.id, m: mode }); b.set(pr, Object.assign(ln.d ? { detail: ln.d } : {}, { saleId: s.id, saleNo: s.no, clientKey: key, clientName: name, amount: part, mode: mode, acct: (s.act || SU_ACT_OF(s.items)) === 'agro' ? (window.SU_ACCT ? window.SU_ACCT.auto('agro') : 'acc-map') : (acct || (window.SU_ACCT ? window.SU_ACCT.auto('') : 'acc-sauto')), act: s.act || SU_ACT_OF(s.items), by: a.S.email, byName: a.myName(), at: a.TS() })); }); });
          var mode = lines.length > 1 ? 'plus' : lines[0].m;
          this.disabled = true;
          b.commit().then(function () { a.log('argent', a.myName() + ' a encaissé ' + a.fmt(amt) + ' F de ' + name + ' (' + (mode === 'plus' || lines[0].d ? lines.map(function (l) { return (l.d ? 'Échange (' + l.d + ')' : PAY[l.m]) + ' ' + a.fmt(l.a) + ' F'; }).join(' + ') : PAY[mode]) + ', crédit)'); close(); a.toast('Paiement enregistré'); if (window.SU_PREUVE) window.SU_PREUVE.send({ pays: PI, rec: rec, more: opt.files }).then(function (n) { if (n && opt.rec) opt.rec(); }); if (window.SU_TROC) window.SU_TROC.after(PI.filter(function (x) { return x.m === 'echange'; }).map(function (x) { return x.id; })); if (opt.done) opt.done(amt, mode); })
            .catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  /* Retour d'articles sur une vente (demande du propriétaire, 16/12/2026 : « le retour des ventes doit préciser les pièces exactes concernées », « un modèle plus efficace et plus juste »,
     puis « le remboursement ne doit pas être automatique : il faut la confirmation du remboursement par le vendeur avant de recalculer », v840).
     1) « Retour sur … » : chaque ligne de la facture compte à part (avant, deux lignes de main d'œuvre sans code de pièce se mélangeaient : la 2e montrait « déjà rendu »
        et ne pouvait plus être rendue) ; les pièces (elles reviennent au stock) et la main d'œuvre (pas de stock) sont séparées ; l'état de chaque pièce est demandé
        (bonne = remise en vente ; défectueuse = mise de côté, pas remise en vente) ; − / + pour la quantité ; « Le client rend » avec les pièces exactes ; motif obligatoire.
     2) Le retour est noté « Remboursement à confirmer » (st: 'attente', sans refundMode, le moyen prévu est dans plan) : ni la facture, ni la dette du client, ni la caisse
        ne bougent. Le gérant, le comptable ou la personne qui a noté le retour touche « Confirmer le remboursement » (refundMode, okBy, okAt) : alors seulement tout est recalculé.
        Un retour noté par erreur s'annule avec un motif (st: 'annule') : les pièces remises en stock en ressortent. Bon d'avoir « AV-<facture>-<n> » en PDF. */
  window.SU_RET_OK = function (r) { return !!r && r.st !== 'attente' && r.st !== 'annule'; };
  var RET_PAY = { avoir: 'Avoir', especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque' };
  var RET_WHY = ['Article défectueux', 'Ne correspond pas au véhicule', 'Le client a changé d\'avis', 'Erreur de vente', 'Travail à refaire', 'Autre'];
  /* Une pièce du stock (code et « piece ») reste une pièce, même si sa fiche dit « service ». */
  function retKind(it) { return !it.pid || it.kind === 'mo' || it.kind === 'diag' || (it.unit === 'service' && it.kind !== 'piece') || /main\s*d.?(oeuvre|œuvre)|diagnostic|programmation/i.test(it.name || '') ? 'mo' : 'piece'; }
  /* Ce qui est déjà rendu, ligne par ligne (un retour annulé ne compte pas ; un retour d'avant sans numéro de ligne retrouve sa ligne par le code de la pièce, sinon par le nom). */
  function retDone(s, rets) {
    var its = s.items || [], done = its.map(function () { return 0; });
    (rets || []).filter(function (r) { return r.st !== 'annule'; }).forEach(function (r) {
      (r.items || []).forEach(function (i) {
        var k = typeof i.li === 'number' && its[i.li] ? i.li : -1;
        if (k < 0) its.some(function (it, j) { var same = i.pid ? it.pid === i.pid : !it.pid && String(it.name || '') === String(i.name || ''); if (same && done[j] < (+it.qty || 0)) { k = j; return true; } return false; });
        if (k >= 0) done[k] += +i.qty || 0;
      });
    });
    return done;
  }
  function retWhat(r) { var a = A(); return (r.items || []).map(function (i) { return a.qty(i.qty) + ' × ' + prenom(i.name || '') + (i.bad ? ' (défectueuse)' : ''); }).join(', '); }
  function retCan(r) { var a = A(); return !!r && r.st === 'attente' && ((a.can(['comptable']) && !a.S.ro) || r.by === a.S.email); }
  function retBadge(r) { return r.st === 'attente' ? '<span class="badge warn">Remboursement à confirmer</span>' : r.st === 'annule' ? '<span class="badge grey">Retour annulé</span>' : '<span class="badge">' + (r.st === 'ok' ? 'Remboursement confirmé' : 'Retour') + '</span>'; }
  /* Les retours d'une facture, en lignes courtes avec les pièces exactes (fiche du client, fiche de la facture). */
  function retLines(rets, saleId, clickable) {
    var a = A(), esc = a.esc;
    return (rets || []).filter(function (r) { return r.saleId === saleId && r.st !== 'annule'; }).map(function (r) {
      var t = a.toDate(r.at);
      return '<div class="small" style="margin-top:3px' + (r.st === 'attente' ? ';color:#b3261e' : ';color:#24561c') + '"' + (clickable && (r._id || r.id) ? ' data-retv="' + esc(r._id || r.id) + '" role="button" tabindex="0"' : '') + '>↩ Rendu' + (t ? ' le ' + esc(new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Africa/Dakar' }).format(t)) : '') + ' : ' + esc(retWhat(r)) + ' (−' + a.fmt(r.amount) + ' F)' + (r.st === 'attente' ? ' · remboursement à confirmer' : '') + (r.no ? ' · ' + esc(r.no) : '') + '</div>';
    }).join('');
  }
  function returnSheet(s, debts) {
    if (!s) return;
    var a = A(), esc = a.esc;
    var payQ = s.pay === 'credit' && s.id ? a.db.collection('payments').where('saleId', '==', s.id).get().catch(function () { return null; }) : Promise.resolve(null);
    return Promise.all([s.id ? a.db.collection('returns').where('saleId', '==', s.id).get().catch(function () { return null; }) : Promise.resolve(null), payQ]).then(function (rr) {
      var rets = []; if (rr[0]) rr[0].forEach(function (d) { var x = d.data(); x._id = d.id; rets.push(x); });
      var paid = s.pay === 'credit' ? 0 : +s.total || 0; if (rr[1]) rr[1].forEach(function (d) { paid += +d.data().amount || 0; });
      var avOk = rets.filter(function (r) { return window.SU_RET_OK(r) && r.refundMode === 'avoir'; }).reduce(function (t, r) { return t + (+r.amount || 0); }, 0);
      var owes = Math.max(0, Math.round((+s.total || 0) - paid - avOk)), done = retDone(s, rets), its = s.items || [];
      var nq = its.map(function () { return 0; }), bad = its.map(function () { return false; });
      /* Le retour se compte en moins (demande du propriétaire, 16/12/2026 : « pour le retour d'un article déjà vendu, ça devrait être moins, pas plus ») :
         « − » rend une pièce de plus (la case montre −1, −2…), « + » en rend une de moins ; la case accepte 2 ou −2. */
      var num = function (inp) { return Math.abs(parseFloat(String(inp.value).replace(/[−–]/g, '-').replace(/\s/g, '').replace(',', '.'))) || 0; };
      var line = function (it, i) {
        var max = Math.max(0, (+it.qty || 0) - done[i]), pc = retKind(it) === 'piece';
        return '<div class="item" style="flex-wrap:wrap"><div class="grow" style="min-width:150px"><b>' + esc(prenom(it.name || '')) + '</b><div class="small muted">' + esc([it.ref, 'vendu ' + a.qty(it.qty) + ' × ' + a.fmt(it.price) + ' F'].filter(Boolean).join(' · ')) + '</div>' +
          (done[i] ? '<div class="small" style="color:#b3261e">Déjà rendu : ' + a.qty(done[i]) + '</div>' : '') + '</div>' +
          (max ? '<div class="row" style="gap:4px;align-items:center"><button type="button" class="btn sm ghost" data-p="' + i + '" aria-label="Rendre une de plus">−</button><input class="input" style="width:62px;text-align:center;font-weight:700" type="text" inputmode="decimal" data-max="' + max + '" value="0" data-i="' + i + '"><button type="button" class="btn sm ghost" data-m="' + i + '" aria-label="Une de moins">+</button>' + (max > 1 ? '<button type="button" class="btn sm ghost" data-all="' + i + '">Tout</button>' : '') + '</div>' : '<span class="badge grey">tout est rendu</span>') +
          (pc && max ? '<div data-bw="' + i + '" hidden style="width:100%;margin-top:6px"><div class="small muted">État de la pièce</div><div class="chips" data-liste="1" style="flex-wrap:wrap;overflow:visible"><button type="button" class="chip on" data-b="' + i + '" data-v="0">Bonne : remise en vente</button><button type="button" class="chip" data-b="' + i + '" data-v="1">Défectueuse : mise de côté</button></div></div>' : '') + '</div>';
      };
      var pcs = [], mos = []; its.forEach(function (it, i) { (retKind(it) === 'piece' ? pcs : mos).push(line(it, i)); });
      var no = 'AV-' + (s.no || '') + '-' + (rets.length + 1);
      var modes = ['avoir', 'especes', 'wave', 'om', 'virement', 'cheque'];
      var mLab = function (k) { return k === 'avoir' ? (owes > 0 ? 'Déduire de ce qu\'il doit (reste ' + a.fmt(owes) + ' F)' : 'Avoir pour un prochain achat') : RET_PAY[k]; };
      a.sheet('<h2>Retour sur ' + esc(s.no || '') + '</h2><div class="small muted">' + esc([(s.client && s.client.name) || 'Client au comptoir', s.day ? s.day.split('-').reverse().join('/') : '', 'total ' + a.fmt(s.total) + ' F', 'payé ' + a.fmt(paid) + ' F'].filter(Boolean).join(' · ')) + '</div>' +
        (pcs.length ? '<div class="small muted" style="margin:10px 0 4px"><b>Pièces</b> (elles reviennent au stock)</div><div class="card list">' + pcs.join('') + '</div>' : '') +
        (mos.length ? '<div class="small muted" style="margin:10px 0 4px"><b>Main d\'œuvre et services</b> (pas de stock)</div><div class="card list">' + mos.join('') + '</div>' : '') +
        '<div class="card" id="rSum" style="margin-top:10px;padding:10px 14px"></div>' +
        '<div class="field"><span>Comment on prévoit de le rembourser</span><div class="roles">' + modes.map(function (k, i) { return '<label class="choice"><input type="radio" name="rm" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + esc(mLab(k)) + '</b></label>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Motif *</span><select class="input" id="rW"><option value="">Choisir le motif</option>' + RET_WHY.map(function (w) { return '<option>' + esc(w) + '</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>Précision</span><input class="input" id="rN" maxlength="160" placeholder="Ce que le client a dit"></label>' +
        '<div class="note">Le remboursement sera confirmé ensuite : jusque-là, ni la facture, ni la dette du client, ni la caisse ne changent.</div>' +
        '<button class="btn full" id="rGo">Enregistrer le retour</button>',
        function (el, close) {
          var calc = function () {
            var t = 0, l = [];
            el.querySelectorAll('[data-i]').forEach(function (inp) { var i = +inp.dataset.i, it = its[i], n = num(inp); nq[i] = n; inp.style.color = n > 0 ? '#b3261e' : ''; var bw = el.querySelector('[data-bw="' + i + '"]'); if (bw) bw.hidden = !(n > 0); if (n > 0) { t += Math.round(n * (+it.price || 0)); l.push('<div class="row" style="justify-content:space-between;gap:8px;color:#b3261e"><span class="small">− ' + a.qty(n) + ' × ' + esc(prenom(it.name || '')) + (bad[i] ? ' (défectueuse)' : '') + '</span><span class="small">− ' + a.fmt(Math.round(n * (+it.price || 0))) + ' F</span></div>'); } });
            el.querySelector('#rSum').innerHTML = '<b>Le client rend</b>' + (l.length ? l.join('') : '<div class="small muted">Touchez − sur ce qu\'il rapporte.</div>') + '<div class="row" style="justify-content:space-between;margin-top:6px"><b>Total du retour</b><b style="color:' + (t ? '#b3261e' : 'inherit') + '">' + (t ? '− ' : '') + a.fmt(t) + ' F</b></div>' + (t ? '<div class="small muted">La facture baissera de ' + a.fmt(t) + ' F quand le remboursement sera confirmé.</div>' : '');
            return t;
          };
          var show = function (n) { return n > 0 ? '−' + String(n).replace('.', ',') : '0'; };
          var set = function (i, v) { var inp = el.querySelector('[data-i="' + i + '"]'); if (!inp) return; var mx = +inp.dataset.max || 0; inp.value = show(Math.max(0, Math.min(mx, Math.round(v * 1000) / 1000))); calc(); };
          el.querySelectorAll('[data-i]').forEach(function (inp) { inp.oninput = calc; inp.onblur = function () { set(+inp.dataset.i, num(inp)); }; });
          el.querySelectorAll('[data-m]').forEach(function (b) { b.onclick = function () { set(+b.dataset.m, (nq[+b.dataset.m] || 0) - 1); }; });
          el.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { set(+b.dataset.p, (nq[+b.dataset.p] || 0) + 1); }; });
          el.querySelectorAll('[data-all]').forEach(function (b) { b.onclick = function () { set(+b.dataset.all, 1e9); }; });
          el.querySelectorAll('[data-b]').forEach(function (b) { b.onclick = function () { var i = +b.dataset.b; bad[i] = b.dataset.v === '1'; el.querySelectorAll('[data-b="' + i + '"]').forEach(function (x) { x.classList.toggle('on', x === b); }); calc(); }; });
          calc();
          el.querySelector('#rGo').onclick = function () {
            var items = [], over = false;
            el.querySelectorAll('[data-i]').forEach(function (inp) {
              var i = +inp.dataset.i, it = its[i], n = num(inp), max = (+it.qty || 0) - done[i];
              if (n > max + 1e-9) over = true;
              if (n > 0) { var o = { li: i, name: it.name || '', qty: n, price: +it.price || 0, kind: retKind(it), cat: it.cat || '' }; if (it.pid) o.pid = it.pid; if (it.ref) o.ref = it.ref; if (o.kind === 'piece' && bad[i]) o.bad = true; items.push(o); }
            });
            if (over) return a.toast('Quantité plus grande que ce qui reste à rendre');
            if (!items.length) return a.toast('Touchez − sur ce que le client rapporte');
            var why = el.querySelector('#rW').value; if (!why) return a.toast('Choisissez le motif');
            var amt = calc(), plan = el.querySelector('input[name=rm]:checked').value, note = el.querySelector('#rN').value.trim(), btn = this; btn.disabled = true;
            var back = items.filter(function (x) { return x.kind === 'piece' && !x.bad && x.pid; });
            var doc0 = { saleId: s.id, saleNo: s.no || '', no: no, clientKey: s.clientKey || '', clientName: (s.client && s.client.name) || '', items: items, act: s.act || SU_ACT_OF(s.items), amount: amt, plan: plan, owesBefore: owes, reason: why, note: note, site: s.site || '', st: 'attente', by: a.S.email, byName: a.myName(), at: a.TS() };
            Promise.all(back.map(function (x) { return window.SU_STOCK.applyMove(x.pid, s.site, 'retour', x.qty, 'Retour client ' + (s.no || '') + ' · ' + why, s.no).catch(function () {}); }))
              .then(function () { return a.db.collection('returns').add(doc0); })
              .then(function (ref) {
                a.log('annulation', a.myName() + ' : retour client ' + no + ' sur ' + (s.no || '') + ' · ' + retWhat(doc0) + ' · ' + a.fmt(amt) + ' F (' + why + ', remboursement à confirmer)');
                close(); a.toast('Retour noté : remboursement à confirmer');
                doc0._id = ref.id; doc0.at = new Date(); retView(doc0, s);
              })
              .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + ((e && e.code) || 'erreur') + ')'); });
          };
        });
    });
  }
  /* Le bon d'avoir : pièces exactes, montant, état ; touches Confirmer / Annuler ; PDF (Voir, Imprimer, WhatsApp, Partager). */
  function retPdf(r, s) {
    var a = A(), D = window.SU_DOCS, cl = (s && s.client) || { name: r.clientName || '' }, t = a.toDate(r.at) || new Date(), rows = { p: [], m: [] };
    (r.items || []).forEach(function (i) { (i.kind === 'piece' ? rows.p : rows.m).push([i.name + (i.bad ? ' (défectueuse)' : ''), a.qty(i.qty) + ' × ' + a.fmt(i.price), Math.round((+i.qty || 0) * (+i.price || 0))]); });
    var CO = s && s.company && window.SU_COS ? window.SU_COS()[s.company] : undefined, ok = r.st !== 'attente' && r.st !== 'annule';
    var txt = 'Avoir sur la facture ' + (r.saleNo || '') + '. Motif : ' + (r.reason || '') + (r.note ? ' (' + r.note + ')' : '') + '. ' +
      (r.st === 'annule' ? 'Ce retour a été annulé' + (r.cancelReason ? ' : ' + r.cancelReason : '') + '.' : ok ? 'Remboursement confirmé' + (r.refundMode ? ' : ' + (RET_PAY[r.refundMode] || r.refundMode) : '') + (r.okByName ? ', par ' + r.okByName : '') + '.' : 'Le remboursement est à confirmer.');
    return D.invoice({ company: CO, title: 'AVOIR', no: r.no || ('Retour ' + (r.saleNo || '')), date: t, client: { name: cl.name || '', phone: cl.phone || '', address: cl.address || '' }, info: ['Facture ' + (r.saleNo || '')],
      sections: [['Pièces rendues', rows.p], ['Main d\'œuvre et services rendus', rows.m]].filter(function (x) { return x[1].length; }).map(function (x) { return { title: x[0], rows: x[1] }; }),
      total: +r.amount || 0, paid: 0, left: 0, avoir: { ok: ok, off: r.st === 'annule', text: txt } });
  }
  function retView(r, s) {
    var a = A(), esc = a.esc, t = a.toDate(r.at);
    var show = function (S) {
      var rows = (r.items || []).map(function (i) { return '<div class="item"><span class="grow"><b>' + esc(prenom(i.name || '')) + '</b><div class="small muted">' + esc([i.kind === 'piece' ? (i.bad ? 'pièce défectueuse, mise de côté' : 'pièce remise en vente') : 'main d\'œuvre', a.qty(i.qty) + ' × ' + a.fmt(i.price) + ' F'].join(' · ')) + '</div></span><b style="color:#b3261e">− ' + a.fmt(Math.round((+i.qty || 0) * (+i.price || 0))) + ' F</b></div>'; }).join('');
      a.sheet('<h2>Avoir ' + esc(r.no || '') + '</h2><div class="small muted">' + esc([t ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(t) : '', r.clientName || (S && S.client && S.client.name) || '', r.byName ? 'noté par ' + r.byName : ''].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;margin:8px 0">' + retBadge(r) + '<span class="badge grey">facture ' + esc(r.saleNo || '') + '</span><span class="badge out">' + esc(r.reason || '') + '</span></div>' +
        (window.SU_FIND && window.SU_FIND.docBar ? window.SU_FIND.docBar(null) : '') +
        '<div class="card list">' + rows + '<div class="item"><b class="grow">Total rendu</b><b style="font-size:18px;color:#b3261e">− ' + a.fmt(r.amount) + ' F</b></div>' +
        (r.st === 'attente' ? '<div class="item"><span class="grow small">Prévu : ' + esc(r.plan === 'avoir' ? (r.owesBefore > 0 ? 'déduire de ce qu\'il doit' : 'avoir pour un prochain achat') : (RET_PAY[r.plan] || '')) + '</span></div>' : '') +
        (r.st === 'annule' ? '<div class="item"><span class="grow small">Annulé' + (r.cancelByName ? ' par ' + esc(r.cancelByName) : '') + ' : ' + esc(r.cancelReason || '') + '</span></div>' : '') +
        (r.okByName ? '<div class="item"><span class="grow small">Remboursé (' + esc(RET_PAY[r.refundMode] || r.refundMode || '') + ') · confirmé par ' + esc(r.okByName) + (r.okAt ? ' le ' + esc(new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(new Date(r.okAt))) : '') + '</span></div>' : '') + '</div>' +
        (r.note ? '<div class="small muted">Précision : ' + esc(r.note) + '</div>' : '') + '<div id="rvAv"></div>' +
        (r.st === 'attente' ? '<div class="note" style="margin-top:8px">Rien n\'est encore recalculé : la facture, la dette du client et la caisse ne bougent pas avant la confirmation.</div>' : '') +
        (retCan(r) && r._id ? '<button class="btn full" id="rvOk" style="margin-top:8px">Confirmer le remboursement</button><button class="btn ghost full btn-retirer" id="rvX">Annuler le retour</button>' : r.st === 'attente' ? '<div class="small muted" style="margin-top:6px">Le remboursement sera confirmé par Mandiaye ou par ' + esc(r.byName || 'la personne qui a noté le retour') + '.</div>' : ''),
        function (el, close) {
          if (window.SU_FIND && window.SU_FIND.bindDocBar) window.SU_FIND.bindDocBar(el, function () { return retPdf(r, S); }, 'Avoir-' + (r.no || r.saleNo || '') + '.pdf', 'Bonjour' + (r.clientName ? ' ' + r.clientName : '') + ', voici votre avoir ' + (r.no || '') + ' (' + a.fmt(r.amount) + ' F) sur la facture ' + (r.saleNo || '') + '.', (S && S.client && S.client.phone) || '');
          /* Règle du Retour (v955) : « Confirmer » et « Annuler » s'ouvrent par-dessus le bon d'avoir ; le Retour y ramène. Une fois fait, le bon d'avoir se refait avec son nouvel état. */
          var redo = function (r2) { close(); retView(r2, S); };
          var ok = el.querySelector('#rvOk'); if (ok) ok.onclick = function () { retConfirm(r, S, redo); };
          var x = el.querySelector('#rvX'); if (x) x.onclick = function () { retCancel(r, S, redo); };
          /* Retour confirmé « Avoir » (v995) : ce qu'on lui doit encore, l'argent déjà rendu, et la touche « J'ai rendu l'argent ». */
          var avb = el.querySelector('#rvAv'), avGo = function () {
            if (!avb || r.refundMode !== 'avoir' || !window.SU_RET_OK(r) || !r.saleId || /^saau-/.test(r.saleId)) return; var Q0 = a.db.collection('payments').where('saleId', '==', r.saleId), FE = window.SU_FACTEDIT; if (FE && FE.agroQ && S) Q0 = FE.agroQ(a, Q0, S);
            Promise.all([waCall('/wa/avoir', { action: 'info', sale: r.saleId }).catch(function () { return null; }), Q0.get().then(function (q) { var l = []; q.forEach(function (d) { var y = d.data(); if (y.rend) l.push(y); }); return l; }, function () { return []; })]).then(function (z) {
              var due = z[0] ? Math.round(+z[0].dispo || 0) : -1, dy = function (y) { var t2 = a.toDate(y.at); return t2 ? ' le ' + new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Africa/Dakar' }).format(t2) : ''; };
              avb.innerHTML = (z[1].length ? '<div class="card list" style="margin-top:8px">' + z[1].map(function (y) { return '<div class="item"><span class="grow">Argent rendu au client' + esc(dy(y)) + ' (' + esc(RET_PAY[y.mode] || y.mode || '') + ')<div class="small muted">' + esc(y.byName || '') + '</div></span><b>' + a.fmt(-y.amount) + ' F</b></div>'; }).join('') + '</div>' : '') +
                (due > 0 ? '<div class="note" style="margin-top:8px"><div><b>On lui doit encore ' + a.fmt(due) + ' F</b> pour ce retour. Il peut les dépenser au comptoir, ou vous lui rendez l\'argent.</div></div>' + (rendCan(r.act) ? '<button class="btn full" id="rvRd" style="margin-top:8px">J\'ai rendu l\'argent au client</button>' : '') : due === 0 && !z[1].length ? '<div class="note" style="margin-top:8px">Cet avoir est déjà utilisé : on ne lui doit plus rien pour ce retour.</div>' : '');
              var g = avb.querySelector('#rvRd'); if (g) g.onclick = function () { rendSheet({ sale: r.saleId, act: (S && S.act) || '', co: (S && S.company) || '', name: r.clientName || (S && S.client && S.client.name) || '', dispo: due, no: r.no || ('retour sur ' + (r.saleNo || '')) }, avGo); };
            });
          }; avGo();
        });
    };
    if (s) return show(s);
    if (!r.saleId) return show(null);
    a.db.collection('sales').doc(r.saleId).get().then(function (d) { show(d.exists ? Object.assign({ id: d.id }, d.data()) : null); }).catch(function () { show(null); });
  }
  /* « Confirmer le remboursement » : seulement maintenant la facture, la dette du client et la caisse changent. */
  function retConfirm(r, s, done) {
    var a = A(), esc = a.esc, owes = +r.owesBefore || 0;
    var lab = function (k) { return k === 'avoir' ? (owes > 0 ? 'Déduit de ce qu\'il doit' : 'Avoir pour un prochain achat') : RET_PAY[k]; }, cmR = function (k) { return '<label class="choice"><input type="radio" name="cm" value="' + k + '"><b>' + esc(k === 'avoir' ? 'Pas d\'argent rendu' : lab(k)) + '</b>' + (k === 'avoir' ? ' <small>' + esc(lab(k)) + '</small>' : '') + '</label>'; };
    a.sheet('<h2>Confirmer le remboursement</h2><div class="small muted">' + esc((r.no || '') + ' · ' + retWhat(r)) + '</div>' +
      '<div class="card list" style="margin-top:8px"><div class="item"><b class="grow">Montant rendu au client</b><b style="font-size:18px">' + a.fmt(r.amount) + ' F</b></div></div>' +
      /* Rien n'est coché d'avance (Mandiaye, 24/12/2026, v995) : « Avoir » l'était, et des clients payés en argent restaient « on lui doit … ». */
      '<div class="field"><span>Le client a été remboursé en</span><div class="roles">' + ['especes', 'wave', 'om', 'virement', 'cheque', 'avoir'].map(cmR).join('') + '</div></div>' +
      (r.plan ? '<div class="small muted">Prévu quand le retour a été noté : ' + esc(lab(r.plan) || '') + '.</div>' : '') +
      '<button class="btn full" id="cmGo">Confirmer</button>',
      function (el, close) {
        var FE = window.SU_FRAIS(el, { sel: 'cm', amt: function () { return Math.round(+r.amount || 0); }, act: r.act === 'agro' || (s && s.act === 'agro') ? 'agro' : s && s.company === 'SUNUS' ? 'suns' : 'auto', what: 'remboursement ' + (r.no || '') + ((s && s.client && s.client.name) ? ', ' + s.client.name : '') }); /* frais de paiement (v1002) */
        el.querySelector('#cmGo').onclick = function () {
          var c0 = el.querySelector('input[name=cm]:checked'), btn = this; if (!c0) return a.toast('Touchez comment le client a été remboursé'); var m = c0.value; btn.disabled = true;
          var up = { st: 'ok', refundMode: m, okBy: a.S.email, okByName: a.myName(), okAt: Date.now() };
          a.db.collection('returns').doc(r._id).update(up).then(function () {
            a.log('annulation', a.myName() + ' a confirmé le remboursement ' + (r.no || '') + ' sur ' + (r.saleNo || '') + ' · ' + a.fmt(r.amount) + ' F (' + RET_PAY[m] + ')');
            close(); a.toast('Remboursement confirmé'); FE.save(); if (done) done(Object.assign({}, r, up)); else retView(Object.assign({}, r, up), s);
          }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + ((e && e.code) || 'erreur') + ')'); });
        };
      });
  }
  /* « J'ai rendu l'argent » (Mandiaye, 24/12/2026, vocal : « quand je fais un retour, même après avoir payé le client, il le compte toujours sur son compte », v995) : un avoir dont l'argent a été
     rendu au client. Le relais (/wa/avoir, action rendre) écrit un paiement en moins sur la facture du retour : on ne lui doit plus rien, l'argent sort du compte au jour où il a été rendu.
     o = { sale (un bon d'avoir) ou keys (tout l'avoir du client), name, dispo, no }. Le moyen et le jour ne sont jamais choisis d'avance. */
  function rendCan(act) { var a = A(); return !!(a.can(['comptable']) || a.S.owner || a.S.atRw || (act === 'agro' && (a.S.agroRw || (a.S.staff && a.S.staff.role === 'agro')))); }
  function rendSheet(o, done) {
    var a = A(), esc = a.esc, T = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()), D0 = '';
    a.sheet('<h2>Argent rendu au client</h2><div class="small muted">' + esc([o.name, o.no].filter(Boolean).join(' · ')) + '</div>' +
      '<div class="card list" style="margin-top:8px"><div class="item"><b class="grow">On lui doit</b><b style="font-size:18px">' + a.fmt(o.dispo) + ' F</b></div></div>' +
      '<label class="field"><span>Argent rendu (F)</span><input class="input" id="rdA" type="number" inputmode="numeric" min="1" value="' + Math.round(o.dispo) + '"></label>' +
      '<div class="field"><span>Rendu en</span><div class="roles">' + ['especes', 'wave', 'om', 'virement', 'cheque'].map(function (k) { return '<label class="choice"><input type="radio" name="rdm" value="' + k + '"><b>' + esc(RET_PAY[k]) + '</b></label>'; }).join('') + '</div></div>' +
      '<div class="field"><span>Quel jour ?</span><div class="chips" data-liste="1" id="rdJ" style="flex-wrap:wrap;overflow:visible"><button type="button" class="chip" data-j="0">Aujourd\'hui</button><button type="button" class="chip" data-j="1">Un jour d\'avant</button></div></div>' +
      '<label class="field" id="rdDl" hidden><span>Jour où l\'argent a été rendu</span><input class="input" id="rdD" type="date" max="' + T + '"></label>' +
      '<div class="note" id="rdN" hidden></div><button class="btn full" id="rdGo" style="margin-top:8px">Enregistrer</button>', function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, j = '', day = function () { return j === '0' ? T : j === '1' ? $('rdD').value : ''; };
        var note = function () { var d = day(); $('rdN').hidden = !d; if (d) $('rdN').textContent = D0 && d < D0 ? 'Les comptes ne changent pas : cet argent était déjà sorti quand vous avez compté les vrais soldes, le ' + D0.split('-').reverse().join('/') + '.' : 'L\'argent sort du compte à ce jour-là.'; };
        $('rdJ').onclick = function (e) { var b = e.target.closest('[data-j]'); if (!b) return; j = b.dataset.j; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); $('rdDl').hidden = j !== '1'; note(); }; $('rdD').onchange = note;
        if (window.SU_ACCT && window.SU_ACCT.cut) window.SU_ACCT.load().then(function () { var c = window.SU_ACCT.cut(); D0 = c ? new Date(c).toISOString().slice(0, 10) : ''; note(); }, function () {}); /* les vrais soldes comptés (v979) */
        var FE = window.SU_FRAIS(el, { sel: 'rdm', amt: function () { return Math.round(+$('rdA').value || 0); }, act: o.act === 'agro' ? 'agro' : o.co === 'SUNUS' ? 'suns' : 'auto', day: function () { return day() || T; }, what: 'argent rendu à ' + (o.name || 'un client') });
        $('rdGo').onclick = function () {
          var m = Math.round(+$('rdA').value || 0), r0 = el.querySelector('input[name=rdm]:checked'), d = day(), btn = this;
          if (!(m > 0)) return a.toast('Écrivez l\'argent rendu'); if (m > o.dispo) return a.toast('On lui doit seulement ' + a.fmt(o.dispo) + ' F'); if (!r0) return a.toast('Touchez comment l\'argent a été rendu'); if (!d) return a.toast(j === '1' ? 'Choisissez le jour' : 'Dites quel jour : aujourd\'hui, ou un jour d\'avant'); if (d > T) return a.toast('Ce jour n\'est pas encore arrivé');
          if (window.SU_VERIF && window.SU_VERIF.gate(btn, { lines: [{ m: r0.value, a: m }], noPlace: d < T, to: o.name || '', what: 'Argent rendu au client' })) return;
          var L = (o.keys || []).slice(), left = m, msg = '', one = function (q) { return waCall('/wa/avoir', Object.assign({ action: 'rendre', amount: left, mode: r0.value, day: d, name: a.myName() }, q)); }; btn.disabled = true;
          /* Un client avec plusieurs fiches réunies : chaque fiche rend sa part, l'une après l'autre. */
          var go = o.sale ? one({ sale: o.sale }).then(function (x) { msg = x.msg; }) : L.reduce(function (p, k) { return p.then(function () { if (left <= 0) return; return waCall('/wa/avoir', { action: 'info', key: k }).then(function (i) { var c = Math.min(left, Math.round(+(i && i.dispo) || 0)); if (!(c > 0)) return; var l0 = left; left = c; return one({ key: k }).then(function (x) { msg = x.msg; left = l0 - c; }, function (e) { left = l0; throw e; }); }); }); }, Promise.resolve());
          go.then(function () { if (!msg) throw { error: 'on ne lui doit plus rien' }; close(); a.toast(msg); FE.save(); if (done) done(); }).catch(function (e) { btn.disabled = false; a.toast('Pas enregistré : ' + ((e && e.error) || 'réseau, réessayez')); });
        };
      });
  }
  /* Retour noté par erreur : annulé avec un motif ; les pièces remises en stock en ressortent ; rien n'est effacé. */
  function retCancel(r, s, done) {
    var a = A(), esc = a.esc;
    a.sheet('<h2>Annuler le retour</h2><div class="small muted">' + esc((r.no || '') + ' · ' + retWhat(r) + ' · ' + a.fmt(r.amount) + ' F') + '</div>' +
      '<label class="field"><span>Motif (obligatoire)</span><input class="input" id="rxW" maxlength="160" placeholder="Retour noté par erreur"></label>' +
      '<div class="note">Les pièces remises en vente ressortent du stock. Rien n\'est effacé.</div><button class="btn full btn-retirer" id="rxGo">Annuler le retour</button>',
      function (el, close) {
        el.querySelector('#rxGo').onclick = function () {
          var why = el.querySelector('#rxW').value.trim(); if (why.length < 3) return a.toast('Écrivez le motif');
          var btn = this; btn.disabled = true;
          var upX = { st: 'annule', cancelReason: why, cancelBy: a.S.email, cancelByName: a.myName(), cancelAt: Date.now() };
          var back = (r.items || []).filter(function (x) { return x.kind === 'piece' && !x.bad && x.pid; });
          Promise.all(back.map(function (x) { return window.SU_STOCK.applyMove(x.pid, r.site, 'sortie', x.qty, 'Retour annulé ' + (r.no || '') + ' · ' + why, r.saleNo).catch(function () {}); }))
            .then(function () { return a.db.collection('returns').doc(r._id).update(upX); })
            .then(function () { a.log('annulation', a.myName() + ' a annulé le retour ' + (r.no || '') + ' sur ' + (r.saleNo || '') + ' (' + why + ')'); close(); a.toast('Retour annulé'); if (done) done(Object.assign({}, r, upX)); })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + ((e && e.code) || 'erreur') + ')'); });
        };
      });
  }
  /* Exception de relance pour un client (choisie par Mandiaye) : pause jusqu'à une date (« il paie dans 20 jours »), ou un rythme plus lent.
     L'envoi automatique et la relance en série respectent l'exception ; à la date dite, les relances reprennent toutes seules. */
  function relCan() { var a = A(); return a.S.owner || !!(a.S.staff && a.S.staff.role === 'direction'); }
  function relExceptText(info) {
    var t = [], now = Date.now(), D = function (ms) { return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Africa/Dakar' }).format(new Date(ms)); };
    if (info && +info.relanceUntil > now) t.push('Pas de relance jusqu\'au ' + D(+info.relanceUntil));
    if (info && +info.relanceEvery) t.push('Relance au plus tous les ' + info.relanceEvery + ' jours');
    return t.join(' · ');
  }
  function relExcept(key, name, info, done) {
    var a = A(), esc = a.esc; info = info || {}; if (!relCan()) return a.toast('Réservé au gérant');
    var dayIso = function (ms) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(ms)); };
    var until = +info.relanceUntil > Date.now() ? dayIso(+info.relanceUntil) : '';
    a.sheet('<h2>Exception de relance</h2><div class="muted small">' + esc(name) + '</div>' +
      '<div class="field"><span>Ne plus le relancer pendant</span><div class="chips" data-liste="1" id="exP">' + [[0, 'Normal'], [7, '7 jours'], [14, '14 jours'], [21, '21 jours'], [30, '30 jours'], [60, '60 jours']].map(function (o) { return '<button type="button" class="chip" data-d="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div></div>' +
      '<label class="field"><span>… ou jusqu\'au (date précise)</span><input class="input" type="date" id="exU" value="' + esc(until) + '"></label>' +
      '<label class="field"><span>Rythme des relances pour ce client</span><select class="input" id="exE">' + [[0, 'Comme tout le monde (2 par semaine au plus)'], [7, 'Une fois par semaine au plus'], [14, 'Une fois toutes les 2 semaines'], [30, 'Une fois par mois']].map(function (o) { return '<option value="' + o[0] + '"' + ((+info.relanceEvery || 0) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Pourquoi (ex. client fidèle, promet de payer dans 20 jours)</span><input class="input" id="exN" maxlength="140" value="' + esc(info.relanceNote || '') + '"></label>' +
      '<div class="row" style="gap:8px"><button class="btn" id="exGo">Enregistrer</button>' + (until || +info.relanceEvery ? '<button class="btn ghost" id="exDel">Enlever l\'exception</button>' : '') + '</div>', function (el, close) {
        el.querySelector('#exP').onclick = function (e) { var b = e.target.closest('[data-d]'); if (!b) return; var d = +b.dataset.d; el.querySelectorAll('#exP .chip').forEach(function (x) { x.classList.toggle('on', x === b); }); el.querySelector('#exU').value = d ? dayIso(Date.now() + d * 86400000) : ''; };
        var save = function (o, msg) {
          return a.db.collection('clients').doc(key).set(Object.assign({ relanceExceptBy: a.S.email, relanceExceptAt: Date.now() }, o), { merge: true })
            .then(function () { a.log('relance', a.myName() + ' · ' + name + ' : ' + msg); a.toast('Enregistré'); close(); if (done) done(); }).catch(function () { a.toast('Non enregistré'); });
        };
        el.querySelector('#exGo').onclick = function () {
          var u = el.querySelector('#exU').value, ms = u ? Date.parse(u + 'T23:59:00Z') : 0, ev = +el.querySelector('#exE').value || 0, note = el.querySelector('#exN').value.trim();
          if (u && !(ms > Date.now())) return a.toast('Choisissez une date à venir');
          this.disabled = true;
          save({ relanceUntil: ms || 0, relanceEvery: ev, relanceNote: note }, (ms ? 'pas de relance jusqu\'au ' + new Intl.DateTimeFormat('fr-FR').format(new Date(ms)) : 'relances normales') + (ev ? ', au plus tous les ' + ev + ' jours' : '') + (note ? ' (' + note + ')' : ''));
        };
        var dl = el.querySelector('#exDel'); if (dl) dl.onclick = function () { dl.disabled = true; save({ relanceUntil: 0, relanceEvery: 0, relanceNote: '' }, 'exception de relance enlevée'); };
      });
  }
  window.SU_NOM = prenom;
  window.SU_CLIENTS = { wrN: wrN, mixed: mixed, hasCar: function (t) { return hasCar(String(t || '').toUpperCase()); }, rec: function (k) { var m = clMap(); return m ? m[k] || null : undefined; }, twinWire: twinWire, twins: twins, telNow: telNow, returnView: retView, retLines: retLines, retWhat: retWhat, prenom: prenom, pnOf: pnOf, pnFix: pnFix, pnSplit: pnSplit, pnWire: pnWire, pnRun: pnRun, pnReset: pnReset, pnHold: pnHold, pnCo: pnCo, ready: ready, remPrice: remPrice, remToast: remToast, catOf: catOf, catTxt: catTxt, proLines: proLines, remiseOf: remiseOf, vehOff: vehOff, offTxt: offTxt, relExcept: relExcept, relExceptText: relExceptText, relCan: relCan, parseName: parseName, personOf: personOf, mainOf: mainOf, waCall: waCall, waRaw: waRaw, debts: debtsOnce, paySheet: paySheet, spread: spread, editKey: editKey, waAutoRun: waAutoRun, keyOf: keyOf, watchDebts: watchDebts, returnSheet: returnSheet, prettyPhone: prettyPhone, carOfDoc: carOfDoc, waOf: waOf };
})();
