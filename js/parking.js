/* Gestion SU — module Parking (v1028) : les véhicules gardés au parking, comptés par jour (Mandiaye, 29/12/2026 : « Parking », « Date d'entrée et de sortie », « Tarif journalier »).
   La page n'écrit rien elle-même : tout passe par le relais /wa/parking (pkDo), la même fonction que l'assistant WhatsApp.
   - l'entrée : le client, son véhicule, la date et le tarif par jour ; le montant monte tout seul chaque jour ;
   - la sortie : la date, les jours comptés (modifiables), puis une vraie facture au nom du client, payée ou à crédit ;
   - rien n'est effacé : une erreur s'annule avec un motif. */
(function () {
  'use strict';
  function A() { return window.SU; }
  var D = null, ERR = '', AT = 0, BUSY = null, DRAW = null, LOADED = false, f = 'la';
  var CO = { SA: 'Saloum Automobile', SUNUS: 'Saloum Univers Services Groupe' }, LOGO = { SA: 'img/saloum-automobile.png', SUNUS: 'img/logo-su.png' };
  var PAYM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque' };
  function esc(x) { return A().esc(x); }
  function F(v) { v = Math.round(+v || 0); return ((v < 0 ? '− ' : '') + A().fmt(Math.abs(v)) + '\u00a0F').replace(/ /g, '\u00a0'); }
  function num(v) { return Math.round(+String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.') || 0); }
  function nrm(x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function plN(x) { return String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function nine(x) { return String(x || '').replace(/\D/g, '').slice(-9); }
  function day(t) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dakar' }).format(t ? new Date(t) : new Date()); }
  function dF(d) { return d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : ''; }
  function dT(t) { return t ? dF(day(t)) + ' à ' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : ''; }
  function errOf(e) { return (e && (e.error || e.message)) || 'pas de réseau'; }
  function put(el, h) { if (el && el.__h !== h) { el.__h = h; el.innerHTML = h; } }
  function fnd(l, g) { return (l || []).filter(g)[0] || null; }
  function jT(n) { return n + '\u00a0jour' + (n > 1 ? 's' : ''); }
  /* Les jours comptés : de la date d'entrée à la date de sortie (du 26 au 29 = 3 jours) ; sorti le jour même = 1 jour. Même calcul dans le relais (pkJours) : les deux changent ensemble. */
  function jours(a, b) { var n = Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5); return Math.max(1, n || 0); }
  function now(x) { return x.st === 'la' ? { n: jours(x.inD, day()), m: jours(x.inD, day()) * x.tarif } : { n: x.n, m: x.ht }; }
  function vis() { var S = A().S || {}; return !!(S.manager || S.owner || S.ro || A().can(['comptable', 'atelier'])); }
  function canW() { return !!(D && D.can); }
  function key() { return 'su_pk_' + (A().S.email || ''); }
  function call(b) { b.name = A().myName(); return window.SU_CLIENTS.waCall('/wa/parking', b); }
  function by(id) { return D && fnd(D.list, function (x) { return x.id === id; }); }
  function load() {
    if (!LOADED) { LOADED = true; try { var c = JSON.parse(localStorage.getItem(key()) || 'null'); if (c && c.list) D = c; } catch (e) {} }
    if (BUSY) return BUSY;
    BUSY = call({ action: 'liste' }).then(function (j) { if (!j || !j.list) throw { error: 'le serveur se met à jour, réessayez dans une minute' }; return j; }).then(function (j) { BUSY = null; D = j; ERR = ''; AT = Date.now(); try { localStorage.setItem(key(), JSON.stringify(Object.assign({}, j, { list: j.list.slice(0, 150) }))); } catch (e) {} if (DRAW) DRAW(); return j; }, function (e) { BUSY = null; ERR = errOf(e); if (DRAW) DRAW(); });
    return BUSY;
  }
  var lt = 0;
  function later(ms) { clearTimeout(lt); lt = setTimeout(function () { if (DRAW) load(); }, ms || 900); }
  window.addEventListener('su-facture', function () { if (DRAW) later(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && DRAW && Date.now() - AT > 20000) later(100); });
  function open(draw) { DRAW = draw; var t = setInterval(function () { if (!document.hidden && DRAW === draw) load(); }, 60000); A().sub(function () { clearInterval(t); if (DRAW === draw) DRAW = null; }); load(); draw(); }
  function go(btn, b, done) {
    if (btn._b) return; btn._b = 1; btn.disabled = true; if (btn._f) b.force = true;
    call(b).then(function (j) {
      btn._b = 0; btn.disabled = false; if (j.dup) { btn._f = 1; A().dupWarn(btn, [j.dup], 'Ce véhicule'); return; }
      if (window.SU_VERIF && window.SU_VERIF.fresh) window.SU_VERIF.fresh(); A().toast(j.msg || 'Enregistré'); AT = 0; if (BUSY) BUSY.then(function () { load(); }); else load(); if (done) done(j);
    }, function (e) { btn._b = 0; btn.disabled = false; A().toast('Pas enregistré : ' + errOf(e)); });
  }
  function rad(el, n) { return (el.querySelector('input[name=' + n + ']:checked') || {}).value || ''; }
  function coBox(cur) { return '<div class="field"><span>Société qui facture *</span><div class="seg co-seg" id="pkCo">' + ['SA', 'SUNUS'].map(function (k) { return '<button type="button" data-co="' + k + '" class="co-pick co-' + k + (cur === k ? ' on' : '') + '" data-noic><img class="co-lg" src="' + LOGO[k] + '" alt=""><span class="co-tx">' + CO[k] + '<small>' + (k === 'SA' ? 'sans TVA' : 'TVA ' + ((D && D.rate) || 18) + ' % en plus') + '</small></span></button>'; }).join('') + '</div></div>'; }
  function coWire(el, set) { var b = el.querySelector('#pkCo'); if (!b) return; b.onclick = function (e) { var t = e.target.closest('[data-co]'); if (!t) return; [].forEach.call(b.children, function (c) { c.classList.toggle('on', c === t); }); set(t.dataset.co); }; }
  function badge(x) { var s = x.st === 'annule' ? ['Annulé', 'grey'] : x.st === 'sorti' && x.off ? ['Facture annulée', 'warn'] : x.st === 'sorti' && !x.inv ? ['Sorti', 'grey'] : x.st === 'sorti' ? (x.left ? ['Reste ' + F(x.left), 'warn'] : ['Payé', '']) : x.outP && x.outP < day() ? ['En retard', 'warn'] : ['Au parking', '']; return '<span class="badge ' + s[1] + '">' + s[0] + '</span>'; }

  /* ---------- Un véhicule entre ---------- */
  function inSheet(x) {
    var a = A(); if (!window.SU_PICK) return a.toast('Le logiciel charge encore, réessayez.'); var N = !x; x = x || {}; var last = (D && D.last) || {}, co = N ? '' : x.co;
    a.sheet('<h2>' + (N ? 'Un véhicule entre' : 'Modifier') + '</h2>' + (N ? '<div id="pkP"></div>' : '<div class="card list"><div class="item"><span class="plate">' + esc(x.plate) + '</span><b class="grow">' + esc(x.client.name) + '</b></div></div>') +
      '<label class="field"><span>Date d\'entrée *</span><input class="input" id="pkD" type="date" max="' + day() + '" value="' + (x.inD || day()) + '"></label><label class="field"><span>Tarif par jour (F) *</span><input class="input" id="pkT" type="number" inputmode="numeric" min="0" value="' + (N ? last.tarif || '' : x.tarif) + '"></label>' + coBox(co) +
      '<details class="pk-more"' + (x.place || x.outP || x.note ? ' open' : '') + '><summary>Plus de détails</summary><label class="field"><span>Sortie prévue le</span><input class="input" id="pkO" type="date" value="' + (x.outP || '') + '"></label><label class="field"><span>Place</span><input class="input" id="pkL" maxlength="40" placeholder="Cour, fond à gauche…" value="' + esc(x.place || '') + '"></label><label class="field"><span>Remarque</span><textarea class="input" id="pkN" rows="2" maxlength="300" style="height:auto;padding:10px 12px" placeholder="Rayures, clés laissées…">' + esc(x.note || '') + '</textarea></label><div class="small muted">Photos du véhicule :</div><div id="pkA"></div></details>' +
      '<div class="small" id="pkS" style="margin:10px 0"></div><button class="btn full" id="pkGo">' + (N ? 'Enregistrer l\'entrée' : 'Enregistrer') + '</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, PK = N ? window.SU_PICK.mount($('pkP'), { vehicle: 'required', phone: true }) : null, AT0 = a.attach($('pkA'), 'services');
      var show = function () { var d = $('pkD').value, t = num($('pkT').value); $('pkS').innerHTML = !d || !t ? '' : 'Entré le <b>' + dF(d) + '</b>, <b>' + F(t) + '</b> par jour' + (co === 'SUNUS' ? ' + TVA' : '') + '. À ce jour : <b>' + jT(jours(d, day())) + ', ' + F(jours(d, day()) * t) + '</b>.'; };
      el.addEventListener('input', show); el.addEventListener('change', show); coWire(el, function (k) { co = k; show(); }); show();
      $('pkGo').onclick = function () {
        var btn = this, bad = PK ? PK.check({ client: true, phone: true }) : ''; if (bad) return a.toast(bad); if (!$('pkD').value) return a.toast('Écrivez la date d\'entrée.'); if ($('pkD').value > day()) return a.toast('La date d\'entrée est dans le futur.'); if ($('pkT').value === '') return a.toast('Écrivez le tarif par jour.'); if (!co) return a.toast('Choisissez la société qui facture.'); if (AT0.busy()) return a.toast('La photo part encore, attendez un instant.');
        var send = function (g) { var b = { action: N ? 'entree' : 'modifier', id: x.id, inD: $('pkD').value, tarif: num($('pkT').value), co: co, outP: $('pkO').value, place: $('pkL').value.trim(), note: $('pkN').value.trim(), files: AT0.get() }; if (g) { b.client = { name: g.client.name, phone: g.client.phone, key: g.client.key }; b.plate = g.vehicle.plate; b.veh = [g.vehicle.brand, g.vehicle.model].filter(Boolean).join(' '); } go(btn, b, close); };
        if (!PK) return send(); if (a.S.ro && !a.S.atRw) return send(PK.get()); btn.disabled = true; PK.save().then(function (g) { btn.disabled = false; send(g); }, function () { btn.disabled = false; send(PK.get()); });
      };
    });
  }

  /* ---------- Le véhicule sort ---------- */
  function outSheet(x) {
    var a = A(), n = jours(x.inD, day()), man = false, rate = x.co === 'SUNUS' ? (D && D.rate) || 18 : 0, MP = null;
    a.sheet('<h2>Le véhicule sort</h2><div class="card list"><div class="item"><span class="plate">' + esc(x.plate) + '</span><span class="grow"><b>' + esc(x.client.name) + '</b><div class="small muted">Entré le ' + dF(x.inD) + ' · ' + esc(CO[x.co]) + '</div></span></div></div>' +
      '<label class="field"><span>Date de sortie *</span><input class="input" id="poD" type="date" min="' + x.inD + '" max="' + day() + '" value="' + day() + '"></label><div class="field"><span>Jours comptés</span><div class="pk-n"><button type="button" class="btn sm ghost" id="poM" data-noic aria-label="Un jour de moins">−</button><b id="poN"></b><button type="button" class="btn sm ghost" id="poP" data-noic aria-label="Un jour de plus">+</button></div></div><label class="field"><span>Tarif par jour (F)</span><input class="input" id="poT" type="number" inputmode="numeric" min="0" value="' + x.tarif + '"></label><div class="card pk-tot" id="poS"></div>' +
      '<div id="poB"><div class="field"><span>Paiement *</span><div class="roles" data-lab="à choisir"><label class="choice"><input type="radio" name="poW" value="oui"><b>Le client a payé</b></label><label class="choice"><input type="radio" name="poW" value="non"><b>Il paiera après</b></label></div></div>' +
      '<div id="poY" hidden><div class="field" id="poR"><span>Payé par</span><div class="roles">' + Object.keys(PAYM).map(function (k, i) { return '<label class="choice"><input type="radio" name="poK" value="' + k + '"' + (i ? '' : ' checked') + '><b>' + PAYM[k] + '</b></label>'; }).join('') + '</div></div><div id="poV" hidden></div></div>' +
      '<label class="choice" style="margin-top:8px"><input type="checkbox" id="poF" checked><span><b>Envoyer sa facture sur son WhatsApp</b></span></label></div><button class="btn full" id="poGo" style="margin-top:10px">Enregistrer la sortie</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, ht = function () { return n * num($('poT').value); }, ttc = function () { return ht() + Math.round(ht() * rate / 100); };
      var show = function () { $('poN').textContent = jT(n); var h = ht(); $('poS').innerHTML = '<span>Parking du ' + dF(x.inD) + ' au ' + dF($('poD').value) + '<small>' + jT(n) + ' × ' + F(num($('poT').value)) + (rate && h ? ' + TVA ' + F(ttc() - h) : '') + '</small></span><b>' + F(ttc()) + '</b>'; $('poB').hidden = !h; if (MP) MP.setTotal(ttc()); $('poGo').textContent = h ? 'Enregistrer la sortie et faire la facture' : 'Enregistrer la sortie, sans rien facturer'; $('poY').hidden = rad(el, 'poW') !== 'oui'; };
      var RB = window.SU_PREUVE ? window.SU_PREUVE.box($('poV'), { key: function () { return x.key || ''; }, amt: function (k) { var mp = MP && MP.multi(), l = mp ? MP.get().filter(function (z) { return z.m === k; })[0] : null; return l ? l.a : mp ? 0 : ttc(); } }) : null, recSet = function () { if (RB) RB.set(rad(el, 'poW') !== 'oui' ? [] : MP && MP.multi() ? MP.get().map(function (l) { return l.m; }) : [rad(el, 'poK')]); };
      ['input', 'change', 'click'].forEach(function (ev) { el.addEventListener(ev, function (e) { if (e.target && e.target.closest && e.target.closest('#poV')) return; if (e.target.id === 'poD' && !man && $('poD').value) n = jours(x.inD, $('poD').value); show(); setTimeout(recSet, 0); }); });
      $('poM').onclick = function () { man = true; if (n > 0) n--; show(); }; $('poP').onclick = function () { man = true; n++; show(); };
      /* La somme et son moyen dans la même case, « + Un autre moyen » (js/moyens.js, v1075). */
      MP = window.SU_MOYENS.mount(el, { g: el.querySelector('input[name=poK]').closest('.roles'), total: ttc, full: true, one: true, rest: 'à crédit', t: 'Payé' }); show();
      $('poGo').onclick = function () {
        var d = $('poD').value, w = rad(el, 'poW'), B = { action: 'sortie', id: x.id, outD: d, n: n, tarif: num($('poT').value) }; if (!d) return a.toast('Écrivez la date de sortie.'); if (d < x.inD) return a.toast('La sortie est avant l\'entrée du ' + dF(x.inD) + '.'); if (d > day()) return a.toast('La date de sortie est dans le futur.');
        if (ht()) { if (!w) return a.toast('Dites si le client a payé.'); B.send = $('poF').checked; if (w === 'oui') { if (MP.multi()) { var mb = a.mpBad(MP.get()); if (mb) return a.toast(mb); if (MP.sum() > ttc()) return a.toast('C\'est plus que ' + F(ttc()) + '.'); B.paiements = MP.get().map(function (l) { return { m: l.m, a: l.a }; }); if (!B.paiements.length) return a.toast('Écrivez les sommes reçues.'); } else { B.m = ttc(); B.mode = rad(el, 'poK'); } if (RB) { if (RB.busy()) return a.toast('Le reçu est en train de partir : attendez un instant'); var rc = RB.get(); if (Object.keys(rc).length) B.recus = rc; } } }
        go(this, B, close);
      };
    });
  }
  function cancelSheet(x) {
    A().sheet('<h2>Annuler</h2><div class="card list"><div class="item"><span class="plate">' + esc(x.plate) + '</span><b class="grow">' + esc(x.client.name) + '</b></div></div><div class="small muted">' + (x.inv ? 'Sa facture ' + esc(x.inv.no) + ' est annulée aussi. ' : '') + 'Rien n\'est effacé : la ligne reste dans « Annulés ».</div><label class="field"><span>Motif (obligatoire)</span><input class="input" id="pxW" maxlength="200" placeholder="Noté par erreur…"></label><button class="btn full btn-retirer" id="pxGo">Annuler ce parking</button>', function (el, close) { el.querySelector('#pxGo').onclick = function () { var w = el.querySelector('#pxW').value.trim(); if (w.length < 3) return A().toast('Écrivez le motif.'); go(this, { action: 'annuler', id: x.id, why: w }, close); }; });
  }

  /* ---------- La page d'un véhicule ---------- */
  function one(id) {
    var a = A(); a.shell('parking', '<div id="pkPg"><div class="empty">Chargement…</div></div>'); var box = document.getElementById('pkPg');
    var draw = function () {
      if (!document.body.contains(box)) return; var x = by(id), W = canW(); if (!x) { put(box, '<div class="empty">' + (ERR ? 'Pas lu : ' + esc(ERR) : AT ? 'Ce parking n\'existe pas.' : 'Chargement…') + '</div>'); return; }
      var c = now(x), la = x.st === 'la', L = function (t, v) { return '<div class="item"><span class="grow muted">' + t + '</span><b>' + v + '</b></div>'; };
      put(box, '<div class="stack"><div class="head"><div><h1>' + esc(x.plate) + '</h1><div class="muted">' + esc([x.veh, x.client.name].filter(Boolean).join(' · ')) + '</div></div>' + badge(x) + '</div>' + (x.st === 'annule' ? '<div class="note warn"><div>Annulé le ' + dT(x.cancelAt) + ' par ' + esc(x.cancelByName || '') + ' : ' + esc(x.cancelReason || '') + '</div></div>' : '') +
        '<div class="card pk-tot"><span>' + (la ? 'À payer à ce jour' : 'Parking du ' + dF(x.inD) + ' au ' + dF(x.outD)) + '<small>' + jT(c.n) + ' × ' + F(x.tarif) + '</small></span><b>' + F(c.m) + '</b></div>' + (W && la ? '<button class="btn full" id="pkOut">Le véhicule sort</button>' : '') +
        '<div class="card list"><a class="item" href="#/clients/' + encodeURIComponent(x.key || '') + '"><span class="grow muted">Client</span><b>' + esc(x.client.name) + '</b></a>' + L('Date d\'entrée', dF(x.inD)) + (x.outD ? L('Date de sortie', dF(x.outD)) : x.outP ? L('Sortie prévue', dF(x.outP)) : '') + L('Tarif par jour', F(x.tarif)) + L('Société', esc(CO[x.co])) + (x.place ? L('Place', esc(x.place)) : '') + (x.note ? L('Remarque', esc(x.note)) : '') + (x.off ? L('Facture ' + esc(x.off.no), 'annulée') : '') + (x.inv ? '<button type="button" class="item" id="pkF" data-noic><span class="grow muted">Facture</span><b>' + esc(x.inv.no) + '</b><span class="db-go">›</span></button>' : '') + '</div>' +
        ((x.files || []).length ? '<div class="card"><div class="card-h">Photos</div><div style="padding:8px 14px 12px">' + a.filesHTML(x.files) + '</div></div>' : '') + '<div class="card"><div class="card-h">Historique</div><div class="sv-tl">' + (x.hist || []).slice().sort(function (p, q) { return q.at - p.at; }).map(function (h) { return '<div>' + esc(h.t) + '<small>' + esc([dT(h.at), h.byName].filter(Boolean).join(' · ')) + '</small></div>'; }).join('') + '</div></div>' +
        (W && x.st !== 'annule' ? (la ? '<button class="btn ghost full" id="pkM">Modifier</button>' : x.inv ? '' : '<button class="btn ghost full" id="pkB">Il est toujours au parking</button>') + (x.inv && x.inv.rep ? '<div class="note small"><div>Sur la facture de sortie ' + esc(x.inv.no) + ', avec la réparation : le client paie sur cette facture, et elle s\'annule d\'abord.</div></div>' : '<button class="btn ghost full btn-retirer" id="pkX">Annuler ce parking</button>') : '') + '</div>');
      var on = function (i, g) { var b = document.getElementById(i); if (b) b.onclick = g; };
      on('pkOut', function () { outSheet(by(id)); }); on('pkM', function () { inSheet(by(id)); }); on('pkX', function () { cancelSheet(by(id)); });
      /* Sortie notée par erreur (et facture annulée, s'il y en avait une) : il revient au parking, deux touches pour ne pas le faire sans le vouloir. */
      on('pkB', function () { if (!this._ok) { this._ok = 1; this.textContent = 'Touchez encore : sa sortie est effacée, les jours continuent'; return; } go(this, { action: 'remettre', id: id }); });
      on('pkF', function () { var y = by(id); a.db.collection('sales').doc(y.inv.id).get().then(function (d) { if (d.exists) window.SU_FIND.saleSheet(Object.assign({ id: d.id }, d.data())); else a.toast('Facture pas trouvée.'); }, function () { a.toast('Pas de connexion, réessayez.'); }); });
    };
    open(draw);
  }

  /* ---------- La liste ---------- */
  function row(x) {
    var c = now(x); return '<a class="sv-r" href="#/parking/' + esc(x.id) + '"><span class="r1"><span class="plate">' + esc(x.plate) + '</span><b>' + esc(x.client.name) + '</b>' + badge(x) + '</span>' + (x.veh || x.place ? '<span class="jb">' + esc([x.veh, x.place].filter(Boolean).join(' · ')) + '</span>' : '') + '<span class="ln"><span>Entré le ' + dF(x.inD) + (x.outD ? ', sorti le ' + dF(x.outD) : x.outP ? ', sortie prévue le ' + dF(x.outP) : '') + '</span></span><span class="ln"><span>' + jT(c.n) + ' × ' + F(x.tarif) + '</span><b>' + F(c.m) + '</b></span></a>';
  }
  function kSheet(t, l, val) { A().sheet('<h2>' + esc(t) + '</h2><div class="card list">' + (l.length ? l.map(function (x) { return '<a class="item" href="#/parking/' + esc(x.id) + '"><span class="plate">' + esc(x.plate) + '</span><span class="grow"><b>' + esc(x.client.name) + '</b><div class="small muted">entré le ' + dF(x.inD) + (x.outD ? ', sorti le ' + dF(x.outD) : '') + '</div></span><b>' + val(x) + '</b></a>'; }).join('') : '<div class="empty">Rien.</div>') + '</div>', function (el, close) { [].forEach.call(el.querySelectorAll('a.item'), function (n) { n.addEventListener('click', close); }); }); }
  window.SU_VIEWS = window.SU_VIEWS || {};
  window.SU_VIEWS.parking = function (arg) {
    if (!vis()) { location.hash = '#/accueil'; return; } if (arg && arg !== 'entree') return one(arg);
    var a = A(), q = '', n0 = 40; a.shell('parking', '<div class="stack"><div class="head"><div><h1>Parking</h1><div class="muted">Les véhicules gardés chez nous, comptés par jour.</div></div><button class="btn" id="pkNew" hidden>+ Un véhicule entre</button></div><div class="svx-k" id="pkK"></div><div class="chips" id="pkFi" data-lab="Afficher"></div><label class="search">' + a.I.search + '<input id="pkQ" type="search" placeholder="Matricule, client, téléphone…" aria-label="Chercher un véhicule"></label><div class="card" id="pkLi"><div class="empty">Chargement…</div></div></div>');
    var $ = function (i) { return document.getElementById(i); }, root = $('pkLi');
    var draw = function () {
      if (!document.body.contains(root)) return; if (!D) { put(root, '<div class="empty">' + (ERR ? 'Pas lu : ' + esc(ERR) : 'Chargement…') + '</div>'); return; }
      var L = D.list, S = function (l, g) { return l.reduce(function (t, x) { return t + g(x); }, 0); }, la = L.filter(function (x) { return x.st === 'la'; }), so = L.filter(function (x) { return x.st === 'sorti'; }), an = L.filter(function (x) { return x.st === 'annule'; }), du = so.filter(function (x) { return x.left; }), ym = day().slice(0, 7), mo = so.filter(function (x) { return !x.off && String(x.outD || '').slice(0, 7) === ym; }); $('pkNew').hidden = !canW();
      put($('pkK'), '<div class="card kpi"><div class="t">Au parking maintenant</div><div class="v">' + la.length + '</div><div class="small muted">' + F(S(la, function (x) { return now(x).m; })) + ' à ce jour</div></div><div class="card kpi"><div class="t">Sortis, pas encore payés</div><div class="v">' + F(S(du, function (x) { return x.left; })) + '</div><div class="small muted">' + du.length + ' véhicule' + (du.length > 1 ? 's' : '') + '</div></div><div class="card kpi"><div class="t">Parking de ce mois</div><div class="v">' + F(S(mo, function (x) { return x.ht; })) + '</div><div class="small muted">' + mo.length + ' sortie' + (mo.length > 1 ? 's' : '') + '</div></div>');
      var kk = $('pkK').querySelectorAll('.kpi'); kk[0].onclick = function () { kSheet('Au parking maintenant', la, function (x) { return F(now(x).m); }); }; kk[1].onclick = function () { kSheet('Sortis, pas encore payés', du, function (x) { return F(x.left); }); }; kk[2].onclick = function () { kSheet('Parking de ce mois', mo, function (x) { return F(x.ht); }); };
      put($('pkFi'), [['la', 'Au parking', la.length], ['sorti', 'Sortis', so.length], ['annule', 'Annulés', an.length]].map(function (t) { return '<button type="button" class="chip' + (f === t[0] ? ' on' : '') + '" data-f="' + t[0] + '">' + t[1] + (t[2] ? ' ' + t[2] : '') + '</button>'; }).join(''));
      var w = nrm(q).split(' ').filter(Boolean), pq = plN(q), l = (w.length ? L : f === 'la' ? la : f === 'sorti' ? so : an).filter(function (x) { var t = nrm([x.client.name, x.client.phone, nine(x.client.phone), x.veh, x.place, x.inv && x.inv.no].join(' ')); return !w.length || w.every(function (k) { return t.indexOf(k) >= 0; }) || (pq.length >= 3 && plN(x.plate).indexOf(pq) >= 0); });
      l = window.SU_NEUF ? window.SU_NEUF(l, function (x) { return (x.outD || x.inD) + String(x.at || 0); }) : l;
      put(root, l.length ? l.slice(0, n0).map(row).join('') + (l.length > n0 ? '<div style="padding:10px"><button class="btn ghost full" id="moreBtn">Afficher plus</button></div>' : '') : '<div class="empty">' + (w.length ? 'Aucun véhicule pour cette recherche.' : f === 'la' ? 'Aucun véhicule au parking.' + (canW() ? ' Touchez « + Un véhicule entre ».' : '') : 'Rien ici.') + '</div>'); var mb = $('moreBtn'); if (mb) mb.onclick = function () { n0 += 60; draw(); };
    };
    $('pkFi').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; n0 = 40; draw(); }; var tq = 0; $('pkQ').oninput = function (e) { q = this.value; clearTimeout(tq); if (e && e.suLate) draw(); else tq = setTimeout(draw, 170); }; $('pkNew').onclick = function () { inSheet(); };
    open(draw);
  };
  window.SU_PARKING = { vis: vis, jours: jours };
})();
