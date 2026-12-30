/* Gestion SU — module Avances des clients (Cheikh, 25/12/2026, v1007 : « enregistrer l'avance d'un client : si un client dit à Mandiaye j'ai quelque chose que je veux régler
   sans préciser de quoi il s'agit, et envoie à Mandiaye une somme »).
   L'argent est là, mais on ne sait pas encore pour quoi : il compte tout de suite dans Wave, Espèces…, et il attend dans la case à part « Avances des clients » (compte `acc-avc`, js/caisses.js).
   Ce n'est ni une vente ni un bénéfice. Ensuite : « Utiliser » sur une facture (toute ou une partie ; l'argent va alors dans les comptes de la société de cette facture), « Rendre » au client,
   ou « Annuler » (notée par erreur, motif obligatoire). Tout est écrit par le relais (/wa/avance) dans `payments` : l'avance (`avc`), ce qui en sort (`avcOf`, `toSale` ou `rendA`), ce qui entre sur la
   facture (`avcIn`). Ce qui reste se recompte à chaque fois : open() ici et avcList() du relais font le même calcul, ils changent ensemble. */
(function () {
  'use strict';
  var NM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque' }, MOD = ['especes', 'wave', 'om', 'virement', 'cheque'];
  var CO = { SA: 'Saloum Automobile', SUNUS: 'Saloum Univers Services Groupe' }, LOGO = { SA: 'img/saloum-automobile.png', SUNUS: 'img/logo-su.png' };
  function A() { return window.SU; }
  function low(m) { return m === 'wave' || m === 'om' ? NM[m] : String(NM[m] || m || '').toLowerCase(); }
  function R(n) { return Math.round(+n || 0); }
  function F(n) { return A().fmt(R(n)) + ' F'; }
  function ms(t) { var d = t ? A().toDate(t) : null; return d ? +d : Date.now(); }
  function dT(t) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t)); }
  function dD(t) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit' }).format(new Date(t)); }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function sum(L) { return (L || []).reduce(function (t, x) { return t + x.left; }, 0); }
  function call(b) { return window.SU_CLIENTS.waCall('/wa/avance', Object.assign({ name: A().myName() }, b)); }
  function why(e) { return (e && e.error) || 'pas de réseau, réessayez'; }
  /* Noter, rendre : le gérant, le compte de l'entreprise, Cheikh, le comptable. Abdoulaye peut l'utiliser sur une facture ; l'argent qu'il reçoit lui-même passe par « J'ai reçu de l'argent ». */
  function canNote() { var a = A(); return !!((a.can(['comptable']) || a.S.owner) && !a.S.atRw && !(a.agroOnly && a.agroOnly())); }
  function canUse() { return canNote() || !!A().S.atRw; }

  /* Les avances de ces paiements, la plus ancienne d'abord : { id, p, m (reçue), left (reste), t, out: [ce qui en est sorti] }. off(facture) : cette facture est annulée, l'avance lui revient. */
  function open(pays, off) {
    var by = {}, L = [];
    (pays || []).forEach(function (p) { if (!p.avc || p.off) return; by[p.id] = { id: p.id, p: p, m: R(p.amount), left: R(p.amount), t: ms(p.at), out: [] }; L.push(by[p.id]); });
    (pays || []).forEach(function (p) { var x = p.avcOf && by[p.avcOf]; if (!x) return; if (p.toSale && off && off(p.toSale)) return; x.left += R(p.amount); x.out.push(p); });
    return L.sort(function (x, y) { return x.t - y.t; });
  }
  /* Toutes les avances qui attendent, tous les clients ensemble (alertes, tableau de bord, Comptes de caisse). */
  function all() {
    var db = A().db;
    return db.collection('payments').where('acct', '==', 'acc-avc').get().then(function (q) {
      var P = [], S = {}; q.forEach(function (d) { P.push(Object.assign({ id: d.id }, d.data())); }); P.forEach(function (p) { if (p.toSale) S[p.toSale] = 0; });
      return Promise.all(Object.keys(S).map(function (id) { return db.collection('sales').doc(id).get().then(function (d) { S[id] = d.exists && d.data().status === 'annulee' ? 1 : 0; }, function () {}); }))
        .then(function () { return open(P, function (id) { return !!S[id]; }).filter(function (x) { return x.left > 0; }); });
    });
  }
  function alerts() { return all().then(function (L) { return L.map(function (x) { return { k: 'avc', t: x.t, title: x.p.clientName || 'Client', sub: 'reste ' + F(x.left) + ' reçus le ' + dD(x.t) + (x.p.note ? ' · « ' + x.p.note + ' »' : ''), href: '#/clients/' + encodeURIComponent(x.p.clientKey || ''), left: x.left }; }); }); }

  function radios(n) { return '<div class="field"><span>' + n[1] + '</span><div class="roles">' + MOD.map(function (k) { return '<label class="choice"><input type="radio" name="' + n[0] + '" value="' + k + '"><b>' + NM[k] + '</b></label>'; }).join('') + '</div></div>'; }
  function rad(el, n) { return (el.querySelector('input[name=' + n + ']:checked') || {}).value || ''; }

  /* ---------- « Avance du client » ---------- */
  /* o = { key, name, due, open: [ses factures à payer], L: [ses avances], tel }. S'il doit déjà de l'argent, on demande d'abord si c'est pour ses factures : le logiciel ne décide jamais. */
  function note(o, done) {
    var a = A(), esc = a.esc, due = R(o.due), co = '', ans = due > 0 ? '' : 'non';
    a.sheet('<h2>Avance du client</h2><div class="small muted">' + esc(o.name) + '</div><div class="note" style="margin-top:8px">Pour l\'argent qu\'il donne sans dire ce qu\'il veut régler. Il attend à part, ce n\'est pas une vente. Quand il vous dit pour quoi c\'est, vous l\'utilisez sur sa facture.</div>' +
      (due > 0 ? '<div class="field"><span>Il doit déjà ' + F(due) + '. Cet argent, est-ce pour ses factures ?</span><div class="chips" data-liste="1" id="avQ" style="flex-wrap:wrap;overflow:visible"><button type="button" class="chip" data-q="oui">Oui, pour ses factures</button><button type="button" class="chip" data-q="non">Non, il n\'a pas dit pour quoi</button></div></div>' : '') +
      '<div id="avB"' + (due > 0 ? ' hidden' : '') + '><label class="field"><span>Somme reçue (F)</span><input class="input" id="avA" type="number" inputmode="numeric" min="1"></label>' + radios(['avm', 'Reçu en']) + '<div id="avR" hidden></div>' +
      '<div class="field"><span>Arrivé chez quelle société</span><div class="seg co-seg" id="avC">' + ['SA', 'SUNUS'].map(function (k) { return '<button type="button" data-co="' + k + '" class="co-pick co-' + k + '" data-noic><img class="co-lg" src="' + LOGO[k] + '" alt=""><span class="co-tx">' + CO[k] + '</span></button>'; }).join('') + '</div></div><div class="small muted">C\'est le nom sur son reçu, et la banque d\'un virement. La facture pourra être de l\'autre société.</div>' +
      '<label class="field"><span>Ce qu\'il a dit (facultatif)</span><input class="input" id="avT" maxlength="150" placeholder="ex. il dira plus tard pour quoi"></label>' +
      (o.tel ? '<label class="choice" style="margin-top:6px"><input type="checkbox" id="avS" checked><b>Lui envoyer son reçu sur WhatsApp</b></label>' : '<div class="small muted">Pas de numéro WhatsApp : ajoutez-le avec « Modifier » pour lui envoyer son reçu.</div>') +
      '<button class="btn full" id="avGo" style="margin-top:10px">Enregistrer l\'avance</button></div>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, amt = function () { return R($('avA').value); };
      var q = $('avQ'); if (q) q.onclick = function (e) {
        var b = e.target.closest('[data-q]'); if (!b) return; ans = b.dataset.q; [].forEach.call(q.children, function (x) { x.classList.toggle('on', x === b); }); $('avB').hidden = ans !== 'non';
        if (ans === 'oui') window.SU_CLIENTS.paySheet(o.key, o.name, o.open, { done: function () { close(); if (done) done(); } }); /* par-dessus : le Retour revient ici */
      };
      $('avC').onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; co = b.dataset.co; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); };
      var RB = window.SU_PREUVE ? window.SU_PREUVE.box($('avR'), { key: function () { return o.key; }, amt: amt }) : null, see = function () { if (RB) RB.set([rad(el, 'avm')]); };
      [].forEach.call(el.querySelectorAll('input[name=avm]'), function (r) { r.addEventListener('change', see); });
      $('avGo').onclick = function () {
        var m = amt(), mode = rad(el, 'avm'), txt = $('avT').value.trim(), btn = this, rec = RB ? RB.get() : {};
        if (!(m > 0)) return a.toast('Écrivez la somme reçue'); if (!mode) return a.toast('Touchez comment l\'argent est arrivé'); if (!co) return a.toast('Touchez la société chez qui l\'argent est arrivé'); if (RB && RB.busy()) return a.toast('Le reçu est en train de partir : attendez un instant');
        if (a.dupGate(btn, function () { return Promise.resolve((o.L || []).filter(function (x) { return x.m === m && dD(x.t) === dD(Date.now()); }).map(function (x) { return 'Avance de ' + F(x.m) + ' déjà notée aujourd\'hui en ' + low(x.p.mode) + ' pour ' + o.name; })); }, 'Cette avance')) return;
        if (window.SU_VERIF && window.SU_VERIF.gate(btn, { lines: [{ m: mode, a: m }], noPlace: true, to: o.name, what: 'Avance reçue du client' })) return;
        btn.disabled = true;
        call({ action: 'noter', key: o.key, client: o.name, amount: m, mode: mode, co: co, note: txt, send: !!($('avS') && $('avS').checked) }).then(function (j) {
          close(); a.toast(j.msg || 'Avance enregistrée'); if (window.SU_PREUVE) window.SU_PREUVE.send({ pays: [{ id: j.id, m: mode }], rec: rec }); if (done) done();
        }, function (e) { btn.disabled = false; a.toast('Pas enregistré : ' + why(e)); });
      };
    });
  }

  /* ---------- « Utiliser » : il a dit pour quoi c'est ---------- */
  function use(o, done) {
    var a = A(), esc = a.esc, L = (o.L || []).filter(function (x) { return x.left > 0; }), tot = sum(L), O = (o.open || []).filter(function (s) { return s.left > 0; }), cur = O.length === 1 ? O[0] : null, id = L.length === 1 ? L[0].id : '';
    if (!O.length) return a.sheet('<h2>Utiliser son avance</h2><div class="card list"><div class="item"><b class="grow">Avance de ' + esc(o.name) + '</b><b>' + F(tot) + '</b></div></div><div class="note" style="margin-top:8px">Il n\'a pas de facture à payer. Faites sa vente : dans « Encaisser », le logiciel propose « Utiliser son avance ». Pour un véhicule à l\'atelier, faites sa facture à crédit, puis revenez ici.</div><a class="btn full" href="#/caisse" id="auV">Nouvelle vente</a>', function (el, close) { el.querySelector('#auV').onclick = function () { close(); }; });
    a.sheet('<h2>Utiliser son avance</h2><div class="card list"><div class="item"><b class="grow">Avance de ' + esc(o.name) + '</b><b style="font-size:18px">' + F(tot) + '</b></div></div>' +
      '<div class="field"><span>Pour quelle facture</span><div class="card list" data-liste="1" id="auL">' + window.SU_NEUF(O, function (s) { return s.oldAt || s.at; }).map(function (s) { var t = s.oldAt ? new Date(s.oldAt) : a.toDate(s.at); return '<label class="item" style="cursor:pointer"><input type="radio" name="auf" value="' + esc(s.id) + '"' + (cur === s ? ' checked' : '') + '><span class="grow"><b>' + esc(s.no) + '</b>' + (t ? ' <span class="small muted">' + dD(t) + '</span>' : '') + '<div class="small muted">' + esc((s.items || []).map(function (i) { return i.name; }).join(', ').slice(0, 110)) + '</div></span><b style="color:#b3261e">reste ' + F(s.left) + '</b></label>'; }).join('') + '</div></div>' +
      '<label class="field"><span>Somme prise sur l\'avance (F)</span><input class="input" id="auA" type="number" inputmode="numeric" min="1"></label><div class="note" id="auN" hidden></div><button class="btn full" id="auGo" style="margin-top:8px">Enregistrer</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, hand = false;
      var paint = function () { if (!cur) return; if (!hand) $('auA').value = Math.min(R(cur.left), tot); var v = R($('auA').value), n = $('auN'); n.hidden = !(v > 0); n.innerHTML = '<span>Il restera <b>' + F(Math.max(0, R(cur.left) - v)) + '</b> à payer sur ' + esc(cur.no) + ', et <b>' + F(Math.max(0, tot - v)) + '</b> d\'avance.</span>'; };
      $('auL').onchange = function () { var k = rad(el, 'auf'); cur = O.filter(function (s) { return s.id === k; })[0] || null; hand = false; paint(); }; $('auA').oninput = function () { hand = true; paint(); }; paint();
      $('auGo').onclick = function () {
        var v = R($('auA').value), btn = this; if (!cur) return a.toast('Touchez la facture à payer'); if (!(v > 0)) return a.toast('Écrivez la somme'); if (v > tot) return a.toast('Son avance est de ' + F(tot) + ' seulement'); if (v > R(cur.left)) return a.toast('Il reste seulement ' + F(cur.left) + ' à payer sur cette facture');
        btn.disabled = true; call({ action: 'utiliser', key: o.key, id: id, sale: cur.id, amount: v }).then(function (j) { close(); a.toast(j.msg || 'Avance utilisée'); if (done) done(); }, function (e) { btn.disabled = false; a.toast('Pas enregistré : ' + why(e)); });
      };
    });
  }

  /* ---------- Un bien de l'entreprise ou un véhicule à revendre payé avec l'avance du client (Cheikh, 30/12/2026, v1036) ---------- */
  /* L'avance est déjà chez nous (Wave, Espèces…) : elle sort de « Avances des clients » et entre dans le compte choisi pour la vente ; aucun endroit ne bouge. Le relais écrit les deux en un seul geste
     (/wa/avance, action `bien`) : l'avance (`payments` en moins, `avcOf`, `toBien`) et le paiement sur le bien (`salePays` ou `payments` du véhicule, avec `avcIn` = l'avance et `bank`). Vente annulée :
     `bienRetour` rend l'avance au client. Tant que le relais ne sait pas le faire (`caps`), la case ne se montre pas : sinon la même avance pourrait servir deux fois. */
  var CAP = false;
  function caps() { return CAP ? Promise.resolve(true) : call({ action: 'caps' }).then(function (j) { CAP = !!(j && j.bien); return CAP; }, function () { return false; }); }
  function mainK(k) { var CL = window.SU_CLIENTS || {}, g = 0, c = CL.rec ? CL.rec(k) : null; while (c && c.mergedInto && g++ < 5) { k = c.mergedInto; c = CL.rec(k); } return k; }
  function ofClient(k) { var K = mainK(k); return all().then(function (L) { return L.filter(function (x) { return mainK(x.p.clientKey || '') === K; }); }); }
  /* La fiche du client choisi dans SU_PICK : son numéro, sinon sa fiche sans numéro. */
  function pickKey(g) { var c = (g && g.picked && g.client) || null, k = c ? String(c.key || '') : ''; return !c ? '' : k.length >= 11 ? k : g.cid || ''; }
  /* La case « Utiliser son avance ». o = { key: f() la fiche, max: f() ce qui reste à payer sans l'avance, on: f() à chaque changement }. */
  function bienBox(box, o) {
    var a = A(), esc = a.esc, L = [], tot = 0, hand = false, K = '', n = 0, $ = function (i) { return box.querySelector('#' + i); };
    var amt = function () { var c = $('abU'); return tot > 0 && c && c.checked ? Math.max(0, R($('abA').value)) : 0; };
    var fit = function () { if (tot > 0 && $('abA') && !hand) $('abA').value = Math.max(0, Math.min(tot, R(o.max()))) || ''; };
    var draw = function () {
      box.hidden = !(tot > 0); if (box.hidden) { box.innerHTML = ''; if (o.on) o.on(); return; }
      box.innerHTML = '<div class="card" style="padding:10px 14px;border:1.5px solid var(--vert)"><label class="choice"><input type="checkbox" id="abU" checked><b>Utiliser son avance : ' + F(tot) + ' disponible</b></label><div class="small muted">' +
        window.SU_NEUF(L, function (x) { return x.t; }).map(function (x) { return (L.length > 1 ? F(x.left) + ' ' : '') + 'reçue le ' + dD(x.t) + ' en ' + esc(low(x.p.mode)) + (x.p.note ? ' (« ' + esc(x.p.note) + ' »)' : ''); }).join('<br>') + '</div>' +
        '<label class="field" id="abL"><span>Somme prise sur l\'avance (F)</span><input class="input" id="abA" type="number" inputmode="numeric" min="0"></label></div>';
      /* L'acompte d'une commande en cours est gardé pour elle : on ne le prend pas sans le vouloir. */
      if (L.some(function (x) { return /^acompte/i.test(x.p.note || ''); })) { $('abU').checked = false; $('abL').hidden = true; }
      $('abU').onchange = function () { $('abL').hidden = !this.checked; hand = false; fit(); if (o.on) o.on(); };
      $('abA').oninput = function () { hand = true; if (o.on) o.on(); };
      fit(); if (o.on) o.on();
    };
    var load = function () {
      var k = o.key() || ''; if (k === K) return; K = k; var i = ++n; if (tot) { L = []; tot = 0; draw(); } hand = false; if (!k || !canNote()) return;
      caps().then(function (y) { return y ? ofClient(k) : []; }).then(function (l) { if (i !== n || !box.isConnected) return; L = l; tot = sum(l); if (tot > 0) draw(); }, function () {});
    };
    return { load: load, amt: amt, fit: fit, tot: function () { return tot; }, bad: function () { return amt() > tot ? 'Son avance est de ' + F(tot) + ' seulement' : ''; } };
  }
  function bienPay(o) { return call({ action: 'bien', key: o.key, coll: o.coll, doc: o.id, amount: R(o.amount), acct: o.acct || '' }); }
  function bienBack(o) { return call({ action: 'bienRetour', coll: o.coll, doc: o.id, why: o.why || '' }); }

  /* ---------- « Rendre » : il a changé d'avis ---------- */
  function give(o, x, done) {
    var a = A(), esc = a.esc, T = today(), j = '';
    a.sheet('<h2>Rendre l\'avance</h2><div class="small muted">' + esc(o.name) + ' · avance reçue le ' + dD(x.t) + '</div><div class="card list" style="margin-top:8px"><div class="item"><b class="grow">Reste de son avance</b><b style="font-size:18px">' + F(x.left) + '</b></div></div>' +
      '<label class="field"><span>Argent rendu (F)</span><input class="input" id="agA" type="number" inputmode="numeric" min="1" value="' + x.left + '"></label>' + radios(['agm', 'Rendu en']) +
      '<div class="field"><span>Quel jour ?</span><div class="chips" data-liste="1" id="agJ" style="flex-wrap:wrap;overflow:visible"><button type="button" class="chip" data-j="0">Aujourd\'hui</button><button type="button" class="chip" data-j="1">Un jour d\'avant</button></div></div><label class="field" id="agL" hidden><span>Jour où l\'argent a été rendu</span><input class="input" id="agD" type="date" max="' + T + '"></label>' +
      '<button class="btn full" id="agGo" style="margin-top:8px">Enregistrer</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, day = function () { return j === '0' ? T : j === '1' ? $('agD').value : ''; };
      $('agJ').onclick = function (e) { var b = e.target.closest('[data-j]'); if (!b) return; j = b.dataset.j; [].forEach.call(this.children, function (y) { y.classList.toggle('on', y === b); }); $('agL').hidden = j !== '1'; };
      var FE = window.SU_FRAIS(el, { sel: 'agm', amt: function () { return R($('agA').value); }, act: x.p.co === 'SUNUS' ? 'suns' : 'auto', day: function () { return day() || T; }, what: 'avance rendue à ' + o.name });
      $('agGo').onclick = function () {
        var m = R($('agA').value), mode = rad(el, 'agm'), d = day(), btn = this;
        if (!(m > 0)) return a.toast('Écrivez l\'argent rendu'); if (m > x.left) return a.toast('Il reste ' + F(x.left) + ' de cette avance'); if (!mode) return a.toast('Touchez comment l\'argent a été rendu'); if (!d) return a.toast(j === '1' ? 'Choisissez le jour' : 'Dites quel jour : aujourd\'hui, ou un jour d\'avant'); if (d > T) return a.toast('Ce jour n\'est pas encore arrivé');
        if (window.SU_VERIF && window.SU_VERIF.gate(btn, { lines: [{ m: mode, a: m }], act: x.p.co === 'SUNUS' ? 'suns' : 'auto', noPlace: d < T, to: o.name, what: 'Avance rendue au client' })) return;
        btn.disabled = true; call({ action: 'rendre', key: o.key, id: x.id, amount: m, mode: mode, day: d }).then(function (r) { close(); a.toast(r.msg || 'Avance rendue'); FE.save(); if (done) done(); }, function (e) { btn.disabled = false; a.toast('Pas enregistré : ' + why(e)); });
      };
    });
  }

  /* ---------- « Annuler » : notée par erreur ---------- */
  function cancel(o, x, done) {
    var a = A(); a.sheet('<h2>Annuler cette avance</h2><div class="small muted">' + a.esc(o.name) + ' · ' + F(x.m) + ' en ' + a.esc(low(x.p.mode)) + ', le ' + dT(x.t) + '</div><div class="note" style="margin-top:8px">Seulement si elle a été notée par erreur. Si vous rendez l\'argent au client, touchez plutôt « Rendre ».</div><label class="field"><span>Motif (obligatoire)</span><input class="input" id="axW" maxlength="150" placeholder="ex. notée deux fois"></label><button class="btn danger full" id="axGo">Annuler l\'avance</button>', function (el, close) {
      el.querySelector('#axGo').onclick = function () { var w = el.querySelector('#axW').value.trim(), btn = this; if (w.length < 3) return a.toast('Écrivez le motif'); btn.disabled = true; call({ action: 'annuler', id: x.id, why: w }).then(function (r) { close(); a.toast(r.msg || 'Avance annulée'); if (done) done(); }, function (e) { btn.disabled = false; a.toast('Refusé : ' + why(e)); }); };
    });
  }

  function see(o, x) {
    if (!window.SU_FIND || !window.SU_FIND.viewPdf) return A().toast('Mettez le logiciel à jour');
    window.SU_FIND.viewPdf(function () { return call({ action: 'voir', id: x.id }).then(function (j) { var s = atob(j.pdf), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Blob([u], { type: 'application/pdf' }); }); },
      'Avance-' + (x.p.avNo || '') + '.pdf', 'Bonjour ' + o.name + ',\nVoici le reçu de votre avance de ' + F(x.m) + '. Elle est gardée à votre nom.\n' + (CO[x.p.co] || CO.SA), o.tel || '');
  }

  /* ---------- La carte « Avances » de la fiche du client ---------- */
  function outTxt(p) { return (p.toBien ? (p.amount > 0 ? 'Revenue à son nom, vente annulée : ' : 'Utilisée pour ') + (p.toBienNo || 'un bien') + (p.toBienName ? ' · ' + p.toBienName : '') : p.rendA ? 'Rendu au client en ' + low(p.mode) : 'Utilisé sur la facture ' + (p.toSaleNo || '')) + ' : ' + F(Math.abs(p.amount)) + ', le ' + dD(ms(p.at)) + (p.byName ? ', par ' + p.byName : ''); }
  function card(el, o) {
    if (!el) return; var a = A(), esc = a.esc, L = o.L || [], X = (o.pays || []).filter(function (p) { return p.avc && p.off; }), l = window.SU_NEUF(L.concat(X.map(function (p) { return { id: p.id, p: p, m: R(p.amount), left: 0, t: ms(p.at), out: [], off: true }; })), function (x) { return x.t; });
    if (!l.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="card"><div class="card-h"><span>Avances <span class="muted small">' + (sum(L) ? F(sum(L)) + ' à utiliser' : 'rien en attente') + '</span></span></div><div class="list">' + l.map(function (x, i) {
      if (x.off) return '<div class="item"><div class="grow small muted"><s>' + F(x.m) + ' · ' + esc(NM[x.p.mode] || '') + ' · ' + dD(x.t) + '</s><div>Annulée' + (x.p.offByName ? ' par ' + esc(x.p.offByName) : '') + ' : ' + esc(x.p.offWhy || '') + '</div></div></div>';
      var whole = x.left === x.m && !x.out.length;
      return '<div class="item pv-it"><div class="grow"><div><b>' + F(x.m) + '</b> · ' + esc(NM[x.p.mode] || x.p.mode) + ' <span class="badge ' + (x.left > 0 ? 'warn' : 'grey') + '">' + (x.left > 0 ? (whole ? 'à utiliser' : 'reste ' + F(x.left)) : 'terminée') + '</span></div><div class="small muted">' + esc(['reçue le ' + dT(x.t), CO[x.p.co] || '', x.p.avNo || '', x.p.byName ? 'notée par ' + x.p.byName : ''].filter(Boolean).join(' · ')) + '</div>' +
        (x.p.note ? '<div class="small">Il a dit : « ' + esc(x.p.note) + ' »</div>' : '') + x.out.map(function (p) { return '<div class="small muted">' + esc(outTxt(p)) + '</div>'; }).join('') +
        '<div class="pv-f">' + (x.left > 0 && canUse() ? '<button type="button" class="btn sm" data-av="use" data-i="' + i + '">Utiliser</button>' : '') + (x.left > 0 && canNote() ? '<button type="button" class="btn sm ghost" data-av="give" data-i="' + i + '">Rendre</button>' : '') + (canUse() ? '<button type="button" class="btn sm ghost" data-av="see" data-i="' + i + '">Voir le reçu</button>' : '') + (canNote() && o.tel ? '<button type="button" class="btn sm ghost" data-av="send" data-i="' + i + '">Renvoyer le reçu</button>' : '') + (whole && canNote() ? '<button type="button" class="btn sm ghost" data-av="off" data-i="' + i + '">Annuler</button>' : '') + '</div></div></div>';
    }).join('') + '</div></div>';
    [].forEach.call(el.querySelectorAll('[data-av]'), function (b) { b.onclick = function () {
      var x = l[+b.dataset.i], k = b.dataset.av; if (k === 'use') return use(Object.assign({}, o, { L: [x] }), o.done); if (k === 'give') return give(o, x, o.done); if (k === 'off') return cancel(o, x, o.done); if (k === 'see') return see(o, x);
      b.disabled = true; call({ action: 'recu', id: x.id }).then(function (j) { b.disabled = false; a.toast(j.msg || 'Reçu envoyé'); }, function (e) { b.disabled = false; a.toast('Pas envoyé : ' + why(e)); });
    }; });
  }
  /* Comptes de caisse › « Avances des clients » : à qui est cet argent ; toucher un client ouvre sa fiche. */
  function who(el, close) {
    if (!el) return; el.innerHTML = '<div class="empty">Chargement…</div>';
    all().then(function (L) { if (!el.isConnected) return; var a = A(); el.innerHTML = '<div class="note" style="margin-top:10px">Cet argent est déjà dans « Où est l\'argent », mais il est encore aux clients : il n\'est pas dans l\'argent de l\'entreprise tant qu\'il n\'est pas sur une facture.</div>' + (L.length ? '<div class="card list" style="margin-top:8px"><div class="card-h">À qui est cet argent</div>' + window.SU_NEUF(L, function (x) { return x.t; }).map(function (x) { return '<a class="item" href="#/clients/' + encodeURIComponent(x.p.clientKey || '') + '"><span class="grow"><b>' + a.esc(x.p.clientName || 'Client') + '</b><div class="small muted">' + a.esc('reçu le ' + dD(x.t) + ' en ' + low(x.p.mode) + (x.p.note ? ' · « ' + x.p.note + ' »' : '')) + '</div></span><b>' + F(x.left) + '</b></a>'; }).join('') + '</div>' : ''); if (close) [].forEach.call(el.querySelectorAll('a.item'), function (n) { n.addEventListener('click', function () { close(); }); }); }, function () { el.innerHTML = ''; });
  }
  window.SU_AVANCE = { open: open, all: all, alerts: alerts, sum: sum, note: note, use: use, give: give, cancel: cancel, card: card, who: who, bien: { box: bienBox, pay: bienPay, back: bienBack, key: pickKey, caps: caps }, canNote: canNote, canUse: canUse };
})();
