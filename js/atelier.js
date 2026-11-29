/* Gestion SU — Atelier : véhicules, rendez-vous, ordres de réparation (OR), pièces prises dans le stock, main d'œuvre, facture. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var ST = [['reception', 'Réception'], ['diagnostic', 'Diagnostic'], ['reparation', 'En réparation'], ['prete', 'Prête'], ['livree', 'Livrée'], ['annulee', 'Annulée']];
  var STL = {}; ST.forEach(function (s) { STL[s[0]] = s[1]; });
  var FLOW = ['reception', 'diagnostic', 'reparation', 'prete', 'livree'];
  var PAY = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', credit: 'À crédit' };
  function A() { return window.SU; }
  var canWork = function () { return A().can(['atelier']); };
  /* Les prix, la facture et les fiches clients : seulement les propriétaires et le comptable. */
  var money = function () { var a = A(); return a.S.owner || a.can(['comptable']); };
  var isOuvrier = function () { var a = A(); return !a.S.owner && a.S.staff && a.S.staff.role === 'ouvrier'; };
  function keyOf(p) { return window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(p) : String(p || '').replace(/\D/g, ''); }
  function plateN(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  /* Sous-totaux calculés tout seuls : pièces, main d'œuvre, diagnostic. */
  function sums(r) {
    var p = (r.parts || []).reduce(function (t, x) { return t + Math.round(x.qty * x.price); }, 0);
    var m = (r.labor || []).reduce(function (t, x) { return t + (x.amount || 0); }, 0);
    var d = (r.diag || []).reduce(function (t, x) { return t + (x.amount || 0); }, 0);
    return { parts: p, mo: m, diag: d, total: p + m + d };
  }
  function total(r) { return sums(r).total; }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }

  window.SU_VIEWS.atelier = function (arg) {
    if (isOuvrier()) return arg ? viewJob(arg) : viewJobs();
    if (arg === 'rdv') return viewRdv();
    if (arg) return viewRepair(arg);
    var a = A(), esc = a.esc, f = 'encours';
    a.shell('atelier', '<div class="stack"><div class="head"><div><h1>Atelier</h1><div class="muted">Réparations, véhicules et rendez-vous.</div></div><div class="row"><a class="btn ghost" href="#/atelier/rdv">Rendez-vous</a>' + (canWork() ? '<button class="btn" id="rN">' + a.I.plus + 'Nouvelle réparation</button>' : '') + '</div></div>' +
      '<label class="search">' + a.I.search + '<input id="rq" type="search" placeholder="Plaque, client, modèle, numéro…" aria-label="Chercher une réparation"></label>' +
      '<div class="chips" id="rF">' + [['encours', 'En cours']].concat(ST).concat([['tous', 'Toutes']]).map(function (c) { return '<button class="chip' + (f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '<span class="cnt" data-c="' + c[0] + '"></span></button>'; }).join('') + '</div>' +
      '<div class="card list" id="rL"><div class="empty">Chargement…</div></div></div>');
    var all = [], q = '';
    var draw = function () {
      var qq = q.trim().toLowerCase(), base = all.filter(function (r) { return !qq || [r.no, r.plate, r.model, r.clientName, r.phone].join(' ').toLowerCase().indexOf(qq) >= 0 || plateN(r.plate).indexOf(plateN(qq)) >= 0; });
      var cnt = { encours: 0, tous: base.length }; base.forEach(function (r) { cnt[r.status] = (cnt[r.status] || 0) + 1; if (['reception', 'diagnostic', 'reparation', 'prete'].indexOf(r.status) >= 0) cnt.encours++; });
      document.querySelectorAll('#rF .cnt').forEach(function (c) { var n = cnt[c.dataset.c]; c.textContent = n ? ' · ' + n : ''; });
      var rows = base.filter(function (r) { return f === 'tous' || (f === 'encours' ? ['reception', 'diagnostic', 'reparation', 'prete'].indexOf(r.status) >= 0 : r.status === f); });
      document.getElementById('rL').innerHTML = rows.length ? rows.map(function (r) {
        return '<a class="item" href="#/atelier/' + esc(r.id) + '"><span class="plate">' + esc(r.plate || '—') + '</span><div class="grow"><b>' + esc(r.model || 'Véhicule') + '</b> · ' + esc(r.clientName || '') + '<div class="small muted ellipsis">' + esc(r.no) + ' · ' + esc(r.complaint || '') + (money() ? ' · ' + a.fmt(total(r)) + ' F' : '') + '</div></div><span class="badge' + (r.status === 'prete' ? '' : ' grey') + '">' + STL[r.status] + '</span></a>';
      }).join('') : '<div class="empty">' + (all.length ? 'Aucune réparation pour ce choix.' : 'Aucune réparation pour le moment.') + '</div>';
    };
    document.getElementById('rq').oninput = function (e) { q = e.target.value; draw(); };
    document.getElementById('rF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('rN'); if (n) n.onclick = newRepair;
    a.sub(a.db.collection('repairs').orderBy('createdAt', 'desc').limit(500).onSnapshot(function (s) { all = []; s.forEach(function (d) { var r = d.data(); r.id = d.id; all.push(r); }); draw(); syncJobs(all); }, function () { document.getElementById('rL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  };

  /* Fiche « travail » de l'ouvrier : la voiture et le travail, sans client, sans téléphone, sans prix. */
  var ACTIVE = ['reception', 'diagnostic', 'reparation', 'prete'];
  function jobOf(r) { return clean({ no: r.no || '', plate: r.plate || '', brand: r.brand || '', model: r.model || '', status: r.status || 'reception', complaint: String(r.complaint || '').slice(0, 500), diagnosis: String(r.diagnosis || '').slice(0, 1000), createdAt: r.createdAt || Date.now(), updatedAt: Date.now() }); }
  var jobSeen = {};
  function syncJobs(list) {
    if (!(canWork() || money())) return; var a = A(), since = Date.now() - 120 * 864e5;
    list.forEach(function (r) {
      if (!r.id || (ACTIVE.indexOf(r.status) < 0 && !jobSeen[r.id] && (r.createdAt || 0) < since)) return;
      var j = jobOf(r), sig = [j.no, j.plate, j.brand, j.model, j.status, j.complaint, j.diagnosis].join('|');
      if (jobSeen[r.id] === sig) return; jobSeen[r.id] = sig;
      a.db.collection('jobs').doc(r.id).set(j, { merge: true }).catch(function () {});
    });
  }
  function viewJobs() {
    var a = A(), esc = a.esc;
    a.shell('atelier', '<div class="stack"><div class="head"><div><h1>Voitures à l\'atelier</h1><div class="muted">Touchez une voiture pour envoyer les photos des pièces au bureau.</div></div></div><div class="card list" id="jL"><div class="empty">Chargement…</div></div></div>');
    a.sub(a.db.collection('jobs').where('status', 'in', ACTIVE).onSnapshot(function (q) {
      var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); l.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); });
      document.getElementById('jL').innerHTML = l.length ? l.map(function (r) { return '<a class="item" href="#/atelier/' + esc(r.id) + '"><span class="plate">' + esc(r.plate || '—') + '</span><div class="grow"><b>' + esc([r.brand, r.model].filter(Boolean).join(' ') || 'Véhicule') + '</b><div class="small muted ellipsis">' + esc(r.complaint || '') + '</div></div><span class="badge grey">' + (r.photos || []).length + ' photo(s)</span></a>'; }).join('') : '<div class="empty">Aucune voiture à l\'atelier pour le moment.</div>';
    }, function () { document.getElementById('jL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  }
  function viewJob(id) {
    var a = A(), esc = a.esc;
    a.shell('atelier', '<div class="stack" id="jv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    a.sub(a.db.collection('jobs').doc(id).onSnapshot(function (d) {
      var el = document.getElementById('jv'); if (!el) return;
      if (!d.exists) { el.innerHTML = '<a href="#/atelier" class="small">‹ Voitures</a><div class="card"><div class="empty">Voiture introuvable.</div></div>'; return; }
      var r = Object.assign({ id: d.id }, d.data()), ph = r.photos || [];
      el.innerHTML = '<a href="#/atelier" class="small">‹ Voitures</a><div class="head"><div class="row" style="align-items:center"><span class="plate big">' + esc(r.plate) + '</span><div><h1 style="font-size:20px">' + esc([r.brand, r.model].filter(Boolean).join(' ') || 'Véhicule') + '</h1><div class="muted small">' + esc(r.no) + '</div></div></div><span class="badge grey">' + esc(STL[r.status] || '') + '</span></div>' +
        '<div class="card"><div class="item" style="display:block"><div class="small muted">Travail demandé</div><div style="white-space:pre-line">' + esc(r.complaint || '—') + '</div></div>' + (r.diagnosis ? '<div class="item" style="display:block"><div class="small muted">Diagnostic</div><div style="white-space:pre-line">' + esc(r.diagnosis) + '</div></div>' : '') + '</div>' +
        '<button class="btn full" id="jPh" style="height:52px;font-size:16px">' + a.I.plus + 'Prendre des photos et les envoyer au bureau</button>' +
        '<div class="card"><div class="card-h">Photos envoyées <span class="muted small">' + ph.length + '</span></div>' + (ph.length ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;padding:10px 12px">' + ph.map(function (p) { return '<div><img src="' + esc(p.url) + '" alt="' + esc(KIND[p.kind] || '') + '" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:8px;display:block;background:#f3f3f3"><span class="small" style="color:var(--' + (p.kind === 'ancienne' ? 'orange' : 'vert') + ')">' + esc(KIND[p.kind] || '') + '</span></div>'; }).join('') + '</div>' : '<div class="empty">Pas encore de photo. Photographiez l\'ancienne pièce puis la nouvelle.</div>') + '</div>' +
        '<div class="note small">Les photos arrivent tout de suite dans le dossier de la voiture, au bureau. C\'est le bureau qui les envoie au client.</div>';
      el.querySelector('#jPh').onclick = function () { photoAdd(r); };
    }, function () { var el = document.getElementById('jv'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture refusée.</div></div>'; }));
  }
  /* Ne remplace pas une information déjà connue par une case laissée vide. */
  function clean(o) { Object.keys(o).forEach(function (k) { if (o[k] === '' || o[k] == null) delete o[k]; }); return o; }
  function newRepair(pref) {
    var a = A(), esc = a.esc; pref = pref || {};
    var FUELS = ['', 'Essence', 'Diesel', 'Hybride', 'Électrique', 'GPL'];
    a.sheet('<h2>Nouvelle réparation</h2>' +
      '<div class="small muted" style="font-weight:600">Véhicule</div>' +
      '<div class="grid2f"><label class="field"><span>Matricule (plaque)</span><input class="input" id="nP" maxlength="15" style="text-transform:uppercase" value="' + esc(pref.plate || '') + '" placeholder="DK-1234-AB"></label>' +
      '<label class="field"><span>Marque</span><input class="input" id="nB" maxlength="30" placeholder="BMW"></label></div>' +
      '<div class="grid2f"><label class="field"><span>Modèle</span><input class="input" id="nM" maxlength="60" value="' + esc(pref.model || '') + '" placeholder="X5 2012"></label>' +
      '<label class="field"><span>Carburant</span><select class="input" id="nF">' + FUELS.map(function (f) { return '<option value="' + f + '">' + (f || '—') + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="field"><span>VIN (numéro de châssis, 17 caractères)</span><input class="input" id="nV" maxlength="17" style="text-transform:uppercase" placeholder="WBAFE41090LT12345"></label>' +
      '<div class="small muted" id="nFound"></div>' +
      '<div class="small muted" style="font-weight:600;margin-top:6px">Client</div>' +
      '<div class="grid2f"><label class="field"><span>Nom</span><input class="input" id="nC" maxlength="40" style="text-transform:uppercase" value="' + esc(pref.clientName || '') + '"></label>' +
      '<label class="field"><span>Prénom</span><input class="input" id="nC2" maxlength="40"></label></div>' +
      '<div class="grid2f"><label class="field"><span>Téléphone</span><input class="input" id="nT" type="tel" maxlength="25" value="' + esc(pref.phone || '') + '"></label>' +
      '<label class="field"><span>E-mail</span><input class="input" id="nE" type="email" maxlength="80" placeholder="facultatif"></label></div>' +
      '<label class="field"><span>Adresse</span><input class="input" id="nA" maxlength="120" placeholder="Quartier, ville"></label>' +
      '<label class="field"><span>Kilométrage</span><input class="input" id="nK" type="number" inputmode="numeric"></label>' +
      '<label class="field"><span>Problème décrit par le client</span><textarea class="input" id="nD" rows="3" maxlength="500" style="height:auto;padding:10px 12px">' + esc(pref.motif || '') + '</textarea></label>' +
      '<button class="btn full" id="nGo">Créer l\'ordre de réparation</button>',
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, veh = null;
        $('nP').onchange = function () {
          var p = plateN(this.value); if (p.length < 4) return;
          a.db.collection('vehicles').doc(p).get().then(function (d) {
            if (!d.exists) { veh = null; $('nFound').textContent = 'Nouveau véhicule.'; return; }
            veh = d.data(); $('nFound').textContent = 'Véhicule connu : ' + [veh.brand, veh.model].filter(Boolean).join(' ') + ' · ' + (veh.clientName || '');
            var fill = function (i, v) { if (v && !$(i).value) $(i).value = v; };
            fill('nM', veh.model); fill('nB', veh.brand); fill('nV', veh.vin); fill('nT', veh.phone); if (veh.fuel && !$('nF').value) $('nF').value = veh.fuel;
            if (!$('nC').value) { $('nC').value = veh.lastName || veh.clientName || ''; fill('nC2', veh.firstName); }
            $('nT').onchange();
          }).catch(function () {});
        };
        /* Téléphone connu : le logiciel remplit le nom, l'adresse et l'e-mail de la fiche client. */
        $('nT').onchange = function () {
          var k = keyOf($('nT').value); if (k.length < 11) return;
          a.db.collection('clients').doc(k).get().then(function (d) {
            if (!d.exists) return; var c = d.data(), fill = function (i, v) { if (v && !$(i).value) $(i).value = v; };
            if (c.lastName) { if (!$('nC').value || $('nC').value === c.name) $('nC').value = c.lastName; fill('nC2', c.firstName); } else fill('nC', c.name);
            fill('nA', c.address); fill('nE', c.email);
          }).catch(function () {});
        };
        if (pref.plate) $('nP').onchange.call($('nP'));
        $('nGo').onclick = function () {
          var plate = $('nP').value.trim().toUpperCase(), pk = plateN(plate), ln = $('nC').value.trim().toUpperCase(), fn = $('nC2').value.trim(), cn = [ln, fn].filter(Boolean).join(' '), ph = $('nT').value.trim(), btn = this;
          var vin = $('nV').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''), em = $('nE').value.trim(), ad = $('nA').value.trim();
          if (vin && vin.length !== 17) return a.toast('Le VIN doit avoir 17 caractères (ou laissez vide)');
          if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return a.toast('E-mail incorrect (ou laissez vide)');
          if (pk.length < 4) return a.toast('Écrivez la plaque');
          if (cn.length < 2) return a.toast('Écrivez le nom du client');
          btn.disabled = true;
          window.SU_NEXTNO('OR', 'or-' + new Date().getFullYear()).then(function (no) {
            var r = { no: no, plate: plate, vehicleId: pk, brand: $('nB').value.trim(), model: $('nM').value.trim(), vin: vin, fuel: $('nF').value, clientName: cn, lastName: ln, firstName: fn, address: ad, email: em, phone: ph, clientKey: keyOf(ph), km: +$('nK').value || 0, complaint: $('nD').value.trim(), status: 'reception', parts: [], labor: [], createdAt: Date.now(), by: a.S.email, byName: a.myName(), history: [{ st: 'reception', at: Date.now(), by: a.S.email }] };
            var b = a.db.batch(), ref = a.db.collection('repairs').doc();
            b.set(ref, r);
            b.set(a.db.collection('vehicles').doc(pk), { plate: plate, brand: r.brand, model: r.model, vin: vin, fuel: r.fuel, clientName: cn, lastName: ln, firstName: fn, phone: ph, clientKey: r.clientKey, km: r.km, updatedAt: Date.now() }, { merge: true });
            b.set(a.db.collection('jobs').doc(ref.id), jobOf(r));
            if (pref.rdvId) b.update(a.db.collection('appointments').doc(pref.rdvId), { status: 'arrive', repairId: ref.id });
            return b.commit().then(function () { if (r.clientKey.length >= 11 && window.SU_SAVECLIENT) window.SU_SAVECLIENT(a.db, r.clientKey, clean({ name: cn, lastName: ln, firstName: fn, address: ad, email: em, phone: ph })); a.log('atelier', a.myName() + ' a ouvert ' + no + ' · ' + plate + ' (' + cn + ')'); return ref.id; });
          }).then(function (id) { close(); location.hash = '#/atelier/' + id; }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }

  function viewRepair(id) {
    var a = A(), esc = a.esc, r = null, hist = [], debt = null, debtKey = '';
    a.shell('atelier', '<div class="stack" id="rv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var loadDebt = function () { var k = r && (r.clientKey || keyOf(r.phone)); if (!k || k === debtKey || !window.SU_DOCS || !money()) return; debtKey = k; window.SU_DOCS.openFor(k, r.saleId).then(function (l) { debt = l; draw(); }).catch(function () {}); };
    var draw = function () {
      var el = document.getElementById('rv'); if (!el) return;
      if (!r) { el.innerHTML = '<a href="#/atelier" class="small">‹ Atelier</a><div class="card"><div class="empty">Réparation introuvable.</div></div>'; return; }
      var idx = FLOW.indexOf(r.status), t = total(r), open = ['reception', 'diagnostic', 'reparation', 'prete'].indexOf(r.status) >= 0, wa = keyOf(r.phone);
      el.innerHTML = '<a href="#/atelier" class="small">‹ Atelier</a><div class="head"><div class="row" style="align-items:center"><span class="plate big">' + esc(r.plate) + '</span><div><h1 style="font-size:20px">' + esc([r.brand, r.model].filter(Boolean).join(' ') || 'Véhicule') + '</h1><div class="muted small">' + esc(r.no) + (r.km ? ' · ' + a.fmt(r.km) + ' km' : '') + (r.fuel ? ' · ' + esc(r.fuel) : '') + (r.vin ? ' · VIN ' + esc(r.vin) : '') + '</div></div></div><span class="badge' + (r.status === 'prete' ? '' : ' grey') + '">' + STL[r.status] + '</span></div>' +
        '<div class="card"><div class="item"><div class="grow"><b>' + esc(r.clientName) + '</b><div class="small muted">' + esc([r.phone, r.email, r.address].filter(Boolean).join(' · ')) + '</div></div>' + (money() ? '<button class="btn sm ghost" id="rInfo">Modifier</button>' : '') + (wa ? '<a class="btn sm wa" target="_blank" rel="noopener" href="https://wa.me/' + wa + '">WhatsApp</a>' : '') + '</div>' +
        (debt && debt.length ? '<div class="item" style="display:block;background:var(--orange-clair)"><b style="color:var(--orange)">Ce client doit déjà ' + a.fmt(debt.reduce(function (t, x) { return t + x.left; }, 0)) + ' F</b><div class="small muted">' + debt.length + ' facture(s) pas encore payée(s) : ' + esc(debt.map(function (x) { return x.no; }).slice(0, 6).join(', ')) + '. Elles seront ajoutées toutes seules sur sa facture.</div></div>' : '') +
        '<div class="item" style="display:block"><div class="small muted">Problème décrit</div><div style="white-space:pre-line">' + esc(r.complaint || '—') + '</div></div>' +
        '<div class="item" style="display:block"><div class="row" style="justify-content:space-between"><span class="small muted">Diagnostic du mécanicien</span>' + (open && canWork() ? '<button class="btn sm ghost" id="rDg">Écrire</button>' : '') + '</div><div style="white-space:pre-line">' + esc(r.diagnosis || '—') + '</div></div></div>' +
        photosCard(r, (canWork() || money()) && r.status !== 'annulee') +
        (r.status !== 'annulee' ? '<div class="card steps">' + FLOW.map(function (s, i) { return '<div class="step' + (i <= idx ? ' done' : '') + '"><span class="dot2"></span><span class="grow">' + STL[s] + '</span></div>'; }).join('') + '</div>' : '') +
        '<div class="card"><div class="card-h">Pièces <span class="muted small">sortent du stock</span>' + (open && canWork() ? '<button class="btn sm ghost" id="rAP">+ Pièce</button>' : '') + '</div><div class="list">' + ((r.parts || []).length ? r.parts.map(function (p, i) { return '<div class="item"><span class="grow">' + esc(p.name) + ' × ' + a.fmt(p.qty) + '</span>' + (money() ? '<span class="muted">' + a.fmt(p.price) + ' F</span><b>' + a.fmt(Math.round(p.qty * p.price)) + ' F</b>' : '') + (open && canWork() ? '<button class="icon-btn" data-rp="' + i + '" aria-label="Rendre la pièce au stock">' + a.I.close + '</button>' : '') + '</div>'; }).join('') : '<div class="empty">Aucune pièce.</div>') + '</div></div>' +
        (money() ? '<div class="card"><div class="card-h">Main d\'œuvre' + (open && money() ? '<button class="btn sm ghost" id="rAL">+ Travail</button>' : '') + '</div><div class="list">' + ((r.labor || []).length ? r.labor.map(function (l, i) { return '<div class="item"><span class="grow">' + esc(l.desc) + (l.who ? ' <span class="muted small">· ' + esc(l.who) + '</span>' : '') + '</span><b>' + a.fmt(l.amount) + ' F</b>' + (open && money() ? '<button class="icon-btn" data-rl="' + i + '" aria-label="Retirer">' + a.I.close + '</button>' : '') + '</div>'; }).join('') : '<div class="empty">Aucun travail noté.</div>') + '</div></div>' +
        '<div class="card"><div class="card-h">Diagnostic facturé <span class="muted small">prix convenu avec le client</span>' + (open && money() ? '<button class="btn sm ghost" id="rAD">+ Diagnostic</button>' : '') + '</div><div class="list">' + ((r.diag || []).length ? r.diag.map(function (l, i) { return '<div class="item"><span class="grow">' + esc(l.desc) + (l.who ? ' <span class="muted small">· ' + esc(l.who) + '</span>' : '') + '</span><b>' + a.fmt(l.amount) + ' F</b>' + (open && money() ? '<button class="icon-btn" data-rd="' + i + '" aria-label="Retirer">' + a.I.close + '</button>' : '') + '</div>'; }).join('') : '<div class="empty">Aucun diagnostic facturé.</div>') + '</div></div>' +
        (function () { var s = sums(r); return '<div class="card list"><div class="item"><span class="grow">Pièces</span><span>' + a.fmt(s.parts) + ' F</span></div><div class="item"><span class="grow">Main d\'œuvre</span><span>' + a.fmt(s.mo) + ' F</span></div><div class="item"><span class="grow">Diagnostic</span><span>' + a.fmt(s.diag) + ' F</span></div>' +
          '<div class="item"><b class="grow">Total</b><b style="font-size:20px">' + a.fmt(s.total) + ' F</b></div>' +
          (r.saleNo ? '<div class="item"><span class="grow muted">Facture ' + esc(r.saleNo) + '</span><span class="small">payé ' + a.fmt(r.paidNow != null ? r.paidNow : (r.paidWith === 'credit' ? 0 : s.total)) + ' F</span><button class="btn sm ghost" id="rSee">Voir la facture</button></div>' : '') + '</div>'; })() : '') +
        (canWork() || money() ? actions(r) : '');
      var on = function (i, f) { var b = el.querySelector('#' + i); if (b) b.onclick = f; };
      on('rDg', function () { textSheet('Diagnostic', r.diagnosis, function (v) { return a.db.collection('repairs').doc(id).update({ diagnosis: v }); }); });
      on('rAP', function () { partSheet(r); });
      on('rAL', function () { laborSheet(r); });
      on('rAD', function () { laborSheet(r, true); });
      on('rSee', function () { showInvoice(r); });
      on('rInfo', function () { infoSheet(r); });
      on('rPh', function () { photoAdd(r); });
      on('rPhS', function () { photoSend(r); });
      el.querySelectorAll('[data-ph]').forEach(function (b) { b.onclick = function () { photoView(r, +b.dataset.ph); }; });
      on('rInv', function () { invoiceSheet(r); });
      on('rX', function () { cancelRepair(r); });
      el.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { setSt(r, b.dataset.go); }; });
      el.querySelectorAll('[data-rp]').forEach(function (b) { b.onclick = function () { removePart(r, +b.dataset.rp); }; });
      el.querySelectorAll('[data-rd]').forEach(function (b) { b.onclick = function () { var l = (r.diag || []).slice(); l.splice(+b.dataset.rd, 1); a.db.collection('repairs').doc(id).update({ diag: l }); }; });
      el.querySelectorAll('[data-rl]').forEach(function (b) { b.onclick = function () { var l = (r.labor || []).slice(); l.splice(+b.dataset.rl, 1); a.db.collection('repairs').doc(id).update({ labor: l }); }; });
    };
    a.sub(a.db.collection('repairs').doc(id).onSnapshot(function (d) { r = d.exists ? Object.assign({ id: d.id }, d.data()) : null; draw(); loadDebt(); if (r) syncJobs([r]); }, function () { r = null; draw(); }));
  }
  /* ---------- Photos des pièces : prises par le personnel, gardées dans l'historique du client ---------- */
  var UP = 'https://saloum-envoi.mbow72816.workers.dev/o/', GETP = 'https://saloum-envoi.mbow72816.workers.dev/p/', PUB = 'https://medias.saloumuniversservices-groupe.com/';
  var KIND = { ancienne: 'Ancienne pièce', nouvelle: 'Nouvelle pièce', autre: 'Autre' };
  function photosCard(r, can) {
    var a = A(), esc = a.esc, ph = r.photos || [];
    return '<div class="card"><div class="card-h">Photos des pièces <span class="muted small">' + ph.length + '</span>' + (can ? '<button class="btn sm ghost" id="rPh">' + a.I.plus + 'Photo</button>' : '') + '</div>' +
      (ph.length ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;padding:10px 12px">' + ph.map(function (p, i) {
        return '<button type="button" data-ph="' + i + '" style="border:0;padding:0;background:none;text-align:left;cursor:pointer"><img src="' + esc(p.url) + '" alt="' + esc(KIND[p.kind] || '') + '" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:8px;display:block;background:#f3f3f3"><span class="small" style="color:var(--' + (p.kind === 'ancienne' ? 'orange' : 'vert') + ')">' + esc(KIND[p.kind] || '') + '</span>' + (p.note ? '<span class="small muted ellipsis" style="display:block">' + esc(p.note) + '</span>' : '') + '</button>';
      }).join('') + '</div>' + (money() ? '<div style="padding:0 12px 12px"><button class="btn ghost full" id="rPhS">Envoyer les photos au client</button></div>' : '') : '<div class="empty">Aucune photo. Photographiez l\'ancienne et la nouvelle pièce.</div>') + '</div>';
  }
  function shrink(file, max) {
    return new Promise(function (ok, ko) {
      var i = new Image(), u = URL.createObjectURL(file);
      i.onload = function () { var k = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob(function (b) { if (b) ok(b); else ko(new Error('image')); }, 'image/jpeg', 0.82); };
      i.onerror = function () { URL.revokeObjectURL(u); ko(new Error('image')); }; i.src = u;
    });
  }
  function photoAdd(r) {
    var a = A();
    a.sheet('<h2>Photo de pièce</h2><div class="field"><span>C\'est</span><div class="seg" id="kS"><button type="button" data-m="ancienne" class="on">Ancienne pièce</button><button type="button" data-m="nouvelle">Nouvelle pièce</button><button type="button" data-m="autre">Autre</button></div></div>' +
      '<label class="field"><span>Note (facultatif)</span><input class="input" id="kN" maxlength="60" placeholder="ex. plaquettes avant"></label>' +
      '<label class="btn full" style="cursor:pointer">' + a.I.plus + 'Prendre ou choisir les photos<input type="file" id="kF" accept="image/*" capture="environment" multiple hidden></label><div class="small muted" id="kSt"></div>',
      function (el, close) {
        el.querySelector('#kS').onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b) return; this.querySelectorAll('[data-m]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
        el.querySelector('#kF').onchange = function () {
          var files = [].slice.call(this.files || []).slice(0, 10); if (!files.length) return;
          var kind = el.querySelector('#kS .on').dataset.m, note = el.querySelector('#kN').value.trim(), st = el.querySelector('#kSt'), done = 0;
          st.textContent = 'Envoi de ' + files.length + ' photo(s)…';
          firebase.auth().currentUser.getIdToken().then(function (tok) {
            return files.reduce(function (pr, f, k) {
              return pr.then(function () { return shrink(f, 1600); }).then(function (blob) {
                var path = 'photos/rep-' + r.id + '/' + Date.now() + '-' + k + '.jpg';
                return fetch(UP + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'image/jpeg' }, body: blob }).then(function (res) {
                  if (!res.ok) throw new Error('envoi ' + res.status);
                  done++; st.textContent = done + ' / ' + files.length + ' envoyée(s)';
                  var ph = { url: PUB + path, path: path, kind: kind, note: note, at: Date.now(), by: a.S.email, byName: a.myName() }, U = firebase.firestore.FieldValue.arrayUnion(ph);
                  var b = a.db.batch(); b.update(a.db.collection('repairs').doc(r.id), { photos: U }); b.set(a.db.collection('jobs').doc(r.id), { photos: U }, { merge: true });
                  return b.commit();
                });
              });
            }, Promise.resolve());
          }).then(function () { a.log('atelier', a.myName() + ' a ajouté ' + done + ' photo(s) à ' + r.no + ' (' + r.plate + ')'); a.toast(isOuvrier() ? 'Photo(s) envoyée(s) au bureau' : 'Photo(s) enregistrée(s)'); close(); })
            .catch(function (e) { st.textContent = 'Envoi impossible (' + (e.message || 'erreur') + '). ' + done + ' photo(s) enregistrée(s).'; });
        };
      });
  }
  function photoView(r, i) {
    var a = A(), esc = a.esc, p = (r.photos || [])[i]; if (!p) return;
    a.sheet('<img src="' + esc(p.url) + '" alt="" style="width:100%;border-radius:10px;display:block"><div class="small muted" style="margin-top:6px"><b>' + esc(KIND[p.kind] || '') + '</b>' + (p.note ? ' · ' + esc(p.note) : '') + ' · ' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(p.at))) + (p.byName ? ' · ' + esc(p.byName) : '') + '</div>' +
      (a.S.owner ? '<button class="btn danger full" id="pDel" style="margin-top:10px">Retirer cette photo</button>' : '') + '<button class="btn ghost full" id="pOk">Fermer</button>',
      function (el, close) {
        el.querySelector('#pOk').onclick = close;
        var d = el.querySelector('#pDel'); if (d) d.onclick = function () {
          if (!confirm('Retirer cette photo de la réparation ?')) return;
          a.db.collection('repairs').doc(r.id).update({ photos: firebase.firestore.FieldValue.arrayRemove(p) }).then(function () { a.log('atelier', a.myName() + ' a retiré une photo de ' + r.no); close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Lit les photos par le relais (évite les blocages du navigateur), pour le PDF ou le partage. */
  function photoBlobs(r) {
    return Promise.all((r.photos || []).map(function (p) { return fetch(GETP + encodeURIComponent(p.path || p.url.replace(PUB, ''))).then(function (x) { if (!x.ok) throw 0; return x.blob(); }).then(function (b) { return { p: p, b: b }; }).catch(function () { return null; }); })).then(function (l) { return l.filter(Boolean); });
  }
  function photoData(r) {
    return photoBlobs(r).then(function (l) {
      return Promise.all(l.map(function (x) { return new Promise(function (ok) { var u = URL.createObjectURL(x.b), i = new Image(); i.onload = function () { var k = Math.min(1, 1000 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok({ d: c.toDataURL('image/jpeg', 0.78), w: c.width, h: c.height, kind: x.p.kind, note: x.p.note, at: x.p.at }); }; i.onerror = function () { ok(null); }; i.src = u; }); }));
    }).then(function (l) { return l.filter(Boolean); });
  }
  function photoSend(r) {
    var a = A(), C = window.SU_COMPANY || {}, wa = keyOf(r.phone), n = (r.photos || []).length;
    var msg = 'Bonjour ' + (r.clientName || '') + ', voici les photos des pièces de votre véhicule ' + (r.plate || '') + ' (réparation ' + r.no + ').\n' + (C.name || 'Saloum Univers Services Groupe');
    a.toast('Préparation des photos…');
    photoBlobs(r).then(function (l) {
      var files = l.map(function (x, k) { return new File([x.b], (r.plate || 'piece').replace(/[^A-Za-z0-9]+/g, '-') + '-' + (x.p.kind || 'photo') + '-' + (k + 1) + '.jpg', { type: 'image/jpeg' }); });
      if (files.length && navigator.canShare && navigator.canShare({ files: files })) return navigator.share({ files: files, text: msg }).catch(function () {});
      // Ordinateur : les liens des photos partent dans le message WhatsApp.
      var txt = msg + '\n\n' + (r.photos || []).map(function (p, k) { return (k + 1) + '. ' + (KIND[p.kind] || 'Photo') + (p.note ? ' (' + p.note + ')' : '') + ' : ' + p.url; }).join('\n');
      window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(txt), '_blank', 'noopener');
    }).then(function () { a.log('atelier', a.myName() + ' a envoyé ' + n + ' photo(s) de ' + r.no + ' au client'); });
  }
  /* Modifier les informations du client et du véhicule : réparation, véhicule et fiche client mis à jour ensemble. */
  function infoSheet(r) {
    var a = A(), esc = a.esc, FUELS = ['', 'Essence', 'Diesel', 'Hybride', 'Électrique', 'GPL'];
    var f = function (id, label, v, extra) { return '<label class="field"><span>' + label + '</span><input class="input" id="' + id + '" value="' + esc(v || '') + '"' + (extra || '') + '></label>'; };
    a.sheet('<h2>Client et véhicule</h2><div class="grid2f">' + f('iL', 'Nom', r.lastName || r.clientName, ' maxlength="40" style="text-transform:uppercase"') + f('iF', 'Prénom', r.firstName, ' maxlength="40"') + '</div>' +
      '<div class="grid2f">' + f('iT', 'Téléphone', r.phone, ' type="tel" maxlength="25"') + f('iE', 'E-mail', r.email, ' type="email" maxlength="80"') + '</div>' + f('iA', 'Adresse', r.address, ' maxlength="120"') +
      '<div class="grid2f">' + f('iB', 'Marque', r.brand, ' maxlength="30"') + f('iM', 'Modèle', r.model, ' maxlength="60"') + '</div>' +
      '<div class="grid2f">' + f('iV', 'VIN', r.vin, ' maxlength="17" style="text-transform:uppercase"') + '<label class="field"><span>Carburant</span><select class="input" id="iC">' + FUELS.map(function (x) { return '<option value="' + x + '"' + ((r.fuel || '') === x ? ' selected' : '') + '>' + (x || '—') + '</option>'; }).join('') + '</select></label></div>' +
      '<button class="btn full" id="iGo">Enregistrer</button>',
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i).value.trim(); };
        el.querySelector('#iGo').onclick = function () {
          var ln = $('iL').toUpperCase(), fn = $('iF'), vin = $('iV').toUpperCase().replace(/[^A-Z0-9]/g, ''), em = $('iE'), ph = $('iT');
          if (ln.length < 2) return a.toast('Écrivez le nom du client');
          if (vin && vin.length !== 17) return a.toast('Le VIN doit avoir 17 caractères (ou laissez vide)');
          if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return a.toast('E-mail incorrect (ou laissez vide)');
          var up = { lastName: ln, firstName: fn, clientName: [ln, fn].filter(Boolean).join(' '), phone: ph, clientKey: keyOf(ph), email: em, address: $('iA'), brand: $('iB'), model: $('iM'), vin: vin, fuel: el.querySelector('#iC').value };
          var b = a.db.batch();
          b.update(a.db.collection('repairs').doc(r.id), up);
          if (r.vehicleId) b.set(a.db.collection('vehicles').doc(r.vehicleId), { brand: up.brand, model: up.model, vin: vin, fuel: up.fuel, clientName: up.clientName, lastName: ln, firstName: fn, phone: ph, clientKey: up.clientKey, updatedAt: Date.now() }, { merge: true });
          b.set(a.db.collection('jobs').doc(r.id), jobOf(Object.assign({}, r, up)), { merge: true });
          b.commit().then(function () { if (up.clientKey.length >= 11 && window.SU_SAVECLIENT) window.SU_SAVECLIENT(a.db, up.clientKey, clean({ name: up.clientName, lastName: ln, firstName: fn, phone: ph, email: em, address: up.address })); a.log('atelier', a.myName() + ' a modifié les infos de ' + r.no); close(); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function actions(r) {
    var b = '', next = { reception: 'diagnostic', diagnostic: 'reparation', reparation: 'prete' }[r.status];
    if (next && canWork()) b += '<button class="btn ' + (next === 'prete' ? '' : 'ghost ') + 'full" data-go="' + next + '">Passer à « ' + STL[next] + ' »</button>';
    if (money() && (r.status === 'prete' || r.status === 'reparation')) b += '<button class="btn full" id="rInv">Facturer et livrer</button>';
    if (money() && ['reception', 'diagnostic', 'reparation', 'prete'].indexOf(r.status) >= 0) b += '<button class="btn danger full" id="rX">Annuler la réparation</button>';
    return b;
  }
  function setSt(r, s) {
    var a = A();
    a.db.collection('repairs').doc(r.id).update({ status: s, history: firebase.firestore.FieldValue.arrayUnion({ st: s, at: Date.now(), by: a.S.email }) }).then(function () {
      a.log('atelier', a.myName() + ' : ' + r.no + ' (' + r.plate + ') → ' + STL[s]);
      syncJobs([Object.assign({}, r, { status: s })]);
      if (s === 'prete' && r.phone && money()) {
        var txt = 'Bonjour ' + r.clientName + ', votre véhicule ' + r.plate + ' est prêt. Montant : ' + a.fmt(total(r)) + ' FCFA. Vous pouvez venir le récupérer.\n\nSaloum Automobile · ' + (window.SU_COMPANY || {}).name;
        a.sheet('<h2>Véhicule prêt</h2><div class="note" style="white-space:pre-line">' + a.esc(txt) + '</div><a class="btn full wa" target="_blank" rel="noopener" href="https://wa.me/' + keyOf(r.phone) + '?text=' + encodeURIComponent(txt) + '">Prévenir par WhatsApp</a><button class="btn ghost full" id="zNo">Plus tard</button>',
          function (el, close) { el.querySelector('#zNo').onclick = close; });
      }
    }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
  }
  function textSheet(title, val, save) {
    var a = A();
    a.sheet('<h2>' + title + '</h2><textarea class="input" id="tV" rows="6" maxlength="1500" style="height:auto;padding:10px 12px">' + a.esc(val || '') + '</textarea><button class="btn full" id="tGo">Enregistrer</button>',
      function (el, close) { el.querySelector('#tGo').onclick = function () { save(el.querySelector('#tV').value.trim()).then(close).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }; });
  }
  function partSheet(r) {
    var a = A(), esc = a.esc, S = window.SU_STOCK, plist = [], sites = S.SITES.length ? S.SITES : ['Principal'];
    a.sheet('<h2>Ajouter une pièce</h2><label class="field"><span>Pièce du stock</span><input class="input" id="pQ" list="pDL" placeholder="Nom ou référence"><datalist id="pDL"></datalist></label>' +
      '<div class="small muted" id="pInfo"></div><div class="grid2f"><label class="field"><span>Quantité</span><input class="input" id="pN" type="number" inputmode="decimal" step="any" min="0" value="1"></label><label class="field"' + (money() ? '' : ' hidden') + '><span>Prix facturé (F)</span><input class="input" id="pP" type="number" inputmode="numeric" min="0"></label></div>' +
      (sites.length > 1 ? '<label class="field"><span>Prise dans le stock de</span><select class="input" id="pS">' + sites.map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select></label>' : '') +
      '<button class="btn full" id="pGo">Ajouter (la pièce sort du stock)</button>',
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, sel = null;
        a.db.collection('products').get().then(function (q) { q.forEach(function (d) { plist.push(Object.assign({ id: d.id }, d.data())); }); $('pDL').innerHTML = plist.map(function (p) { return '<option value="' + esc(p.name + (p.ref ? ' · ' + p.ref : '')) + '">'; }).join(''); });
        $('pQ').onchange = function () { var v = this.value; sel = plist.filter(function (x) { return (x.name + (x.ref ? ' · ' + x.ref : '')) === v; })[0]; if (sel) { $('pP').value = sel.promo || sel.price || 0; var q = S.qtyAt(sel, 'Tous les lieux'); $('pInfo').textContent = q === null ? 'Stock non compté' : a.fmt(q) + ' en stock'; } };
        $('pGo').onclick = function () {
          if (!sel) return a.toast('Choisissez une pièce de la liste');
          var n = parseFloat(String($('pN').value).replace(',', '.')) || 0, price = +$('pP').value || 0, site = $('pS') ? $('pS').value : sites[0], btn = this;
          if (!(n > 0)) return a.toast('Écrivez la quantité');
          btn.disabled = true;
          S.applyMove(sel.id, site, 'sortie', n, 'Atelier ' + r.no + ' · ' + r.plate, r.no).then(function () {
            return a.db.collection('repairs').doc(r.id).update({ parts: firebase.firestore.FieldValue.arrayUnion({ pid: sel.id, name: sel.name, ref: sel.ref || '', qty: n, price: price, site: site, k: Date.now() }) });
          }).then(close).catch(function (e) { btn.disabled = false; a.toast(e && e.message === 'NEG' ? 'Stock insuffisant pour cette pièce' : 'Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }
  function removePart(r, i) {
    var a = A(), p = r.parts[i], list = r.parts.slice(); list.splice(i, 1);
    window.SU_STOCK.applyMove(p.pid, p.site || window.SU_STOCK.SITES[0], 'retour', p.qty, 'Pièce rendue · ' + r.no, r.no).catch(function () {}).then(function () { return a.db.collection('repairs').doc(r.id).update({ parts: list }); }).then(function () { a.toast('Pièce rendue au stock'); });
  }
  function laborSheet(r, isDiag) {
    var a = A();
    a.sheet('<h2>' + (isDiag ? 'Diagnostic facturé' : 'Main d\'œuvre') + '</h2><label class="field"><span>' + (isDiag ? 'Diagnostic fait' : 'Travail fait') + '</span><input class="input" id="lD" maxlength="120" ' + (isDiag ? 'value="Diagnostic" placeholder="ex. Diagnostic électronique"' : 'placeholder="ex. Remplacement plaquettes avant"') + '></label>' +
      '<div class="grid2f"><label class="field"><span>' + (isDiag ? 'Prix convenu (F)' : 'Montant (F)') + '</span><input class="input" id="lA" type="number" inputmode="numeric" min="0" placeholder="' + (isDiag ? 'fixé avec le client' : '') + '"></label><label class="field"><span>Mécanicien</span><input class="input" id="lW" maxlength="60" value="' + a.esc(a.myName()) + '"></label></div>' +
      '<button class="btn full" id="lGo">Ajouter</button>',
      function (el, close) {
        el.querySelector('#lGo').onclick = function () {
          var d = el.querySelector('#lD').value.trim(), amt = Math.round(+el.querySelector('#lA').value || 0);
          if (d.length < 3 || !(amt >= 0) || el.querySelector('#lA').value === '') return a.toast(isDiag ? 'Écrivez le diagnostic et le prix convenu' : 'Écrivez le travail et le montant');
          var upd = {}; upd[isDiag ? 'diag' : 'labor'] = firebase.firestore.FieldValue.arrayUnion({ desc: d, amount: amt, who: el.querySelector('#lW').value.trim(), k: Date.now() });
          a.db.collection('repairs').doc(r.id).update(upd).then(close).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Facture unique du client : pièces + main d'œuvre + diagnostic, calculée toute seule.
     Ce qui n'est pas payé tout de suite reste à payer (créance du client). */
  function invoiceSheet(r) {
    var a = A(), s = sums(r), t = s.total;
    if (!(t > 0)) return a.toast('Ajoutez des pièces, de la main d\'œuvre ou un diagnostic avant de facturer');
    var MODES = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money' };
    a.sheet('<h2>Facturer ' + a.esc(r.no) + '</h2>' +
      '<div class="card list"><div class="item"><span class="grow">Pièces</span><span>' + a.fmt(s.parts) + ' F</span></div><div class="item"><span class="grow">Main d\'œuvre</span><span>' + a.fmt(s.mo) + ' F</span></div><div class="item"><span class="grow">Diagnostic</span><span>' + a.fmt(s.diag) + ' F</span></div><div class="item"><b class="grow">Total de la facture</b><b style="font-size:20px">' + a.fmt(t) + ' F</b></div></div>' +
      '<label class="field"><span>Montant payé maintenant (F)</span><input class="input" id="iP" type="number" inputmode="numeric" min="0" max="' + t + '" value="' + t + '"></label>' +
      '<div class="field"><span>Payé par</span><div class="roles">' + Object.keys(MODES).map(function (k, i) { return '<label class="choice"><input type="radio" name="im" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + MODES[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<div class="note" id="iR"></div>' +
      '<button class="btn full" id="iGo">Facturer et livrer le véhicule</button>',
      function (el, close) {
        var paidOf = function () { return Math.max(0, Math.min(t, Math.round(+el.querySelector('#iP').value || 0))); };
        var show = function () { var p = paidOf(), l = t - p; el.querySelector('#iR').innerHTML = l > 0 ? 'Reste à payer : <b>' + a.fmt(l) + ' F</b> (noté dans les créances du client)' : 'Facture payée en entier.'; };
        el.querySelector('#iP').oninput = show; show();
        el.querySelector('#iGo').onclick = function () {
          var m = el.querySelector('input[name=im]:checked').value, paid = paidOf(), left = t - paid, btn = this;
          if (left > 0 && !(r.clientKey && r.clientKey.length >= 11)) return a.toast('Pour laisser un reste à payer, il faut le téléphone du client');
          btn.disabled = true;
          var items = (r.parts || []).map(function (p) { return { pid: p.pid, name: p.name, ref: p.ref || '', unit: 'piece', qty: p.qty, price: p.price, cat: 'bmw', kind: 'piece', fromRepair: true }; })
            .concat((r.labor || []).map(function (l) { return { pid: '', name: 'Main d\'œuvre : ' + l.desc, ref: '', unit: 'service', qty: 1, price: l.amount, kind: 'mo' }; }))
            .concat((r.diag || []).map(function (l) { return { pid: '', name: l.desc === 'Diagnostic' ? 'Diagnostic' : 'Diagnostic : ' + l.desc, ref: '', unit: 'service', qty: 1, price: l.amount, kind: 'diag' }; }));
          var pay = left > 0 ? 'credit' : m;
          window.SU_NEXTNO('V', 'ventes-' + new Date().getFullYear()).then(function (no) {
            var site = (r.parts && r.parts[0] && r.parts[0].site) || (window.SU_STOCK.SITES[0] || 'Principal');
            var sale = { no: no, items: items, total: t, sub: { parts: s.parts, mo: s.mo, diag: s.diag }, act: 'auto', pay: pay, received: paid, change: 0, site: site, by: a.S.email, byName: a.myName(), status: 'validee', day: today(), at: a.TS(), source: 'atelier', repairId: r.id, repairNo: r.no, plate: r.plate || '', client: { name: r.clientName, phone: r.phone || '' } };
            if (pay === 'credit') { sale.due = t; sale.paid = 0; }
            if (r.clientKey && r.clientKey.length >= 11) sale.clientKey = r.clientKey;
            var b = a.db.batch(), sref = a.db.collection('sales').doc();
            b.set(sref, sale);
            if (pay === 'credit' && paid > 0) b.set(a.db.collection('payments').doc(), { saleId: sref.id, saleNo: no, clientKey: r.clientKey, clientName: r.clientName, amount: paid, mode: m, act: 'auto', by: a.S.email, byName: a.myName(), at: a.TS() });
            b.update(a.db.collection('repairs').doc(r.id), { status: 'livree', saleId: sref.id, saleNo: no, paidWith: pay, payMode: m, paidNow: paid, total: t, history: firebase.firestore.FieldValue.arrayUnion({ st: 'livree', at: Date.now(), by: a.S.email }) });
            return b.commit().then(function () {
              a.log(left > 0 ? 'vente' : 'argent', a.myName() + ' a facturé ' + r.no + ' (' + r.plate + ') : ' + no + ' · ' + a.fmt(t) + ' F, payé ' + a.fmt(paid) + ' F (' + MODES[m] + ')' + (left > 0 ? ', reste ' + a.fmt(left) + ' F' : ''));
              return Object.assign({}, r, { saleId: sref.id, saleNo: no, paidNow: paid, payMode: m, paidWith: pay, status: 'livree' });
            });
          }).then(function (r2) { close(); a.toast('Facturé et livré'); setTimeout(function () { showInvoice(r2); }, 250); })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }
  /* Facture du client : affichage, envoi WhatsApp, impression. Le payé tient compte des règlements faits après. */
  function showInvoice(r) {
    var a = A(), esc = a.esc;
    var go = function (later) {
      var s = sums(r), paid = (r.paidWith === 'credit' ? (r.paidNow || 0) : s.total) + later, left = Math.max(0, s.total - paid);
      var C = window.SU_COMPANY || {}, d = new Date(), sec = function (title, rows) { return rows.length ? '<tr class="sh"><td colspan="3">' + title + '</td></tr>' + rows.join('') : ''; };
      var row = function (n, q, v) { return '<tr><td>' + esc(n) + '</td><td class="n">' + q + '</td><td class="n">' + a.fmt(v) + ' F</td></tr>'; };
      var html = '<div class="inv"><div class="inv-h"><img src="img/saloum-automobile.png" alt="Saloum Automobile" onerror="this.remove()"><div><b>Saloum Automobile</b><div class="small muted">' + esc(C.name || '') + '</div></div></div>' +
        '<div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><div><div class="small muted">Facture</div><b>' + esc(r.saleNo || '') + '</b><div class="small muted">' + esc(r.no) + ' · ' + esc(a.cap(a.D_DAY.format(d))) + '</div></div><div style="text-align:right"><div class="small muted">Client</div><b>' + esc(r.clientName || '') + '</b><div class="small muted">' + esc(r.phone || '') + '</div><div><span class="plate">' + esc(r.plate || '') + '</span> ' + esc(r.model || '') + '</div></div></div>' +
        '<table class="jt inv-t"><thead><tr><th>Désignation</th><th class="n">Qté</th><th class="n">Montant</th></tr></thead><tbody>' +
        sec('Pièces', (r.parts || []).map(function (p) { return row(p.name + (p.ref ? ' · ' + p.ref : ''), a.fmt(p.qty) + ' × ' + a.fmt(p.price), Math.round(p.qty * p.price)); })) +
        sec('Main d\'œuvre', (r.labor || []).map(function (l) { return row(l.desc, '', l.amount); })) +
        sec('Diagnostic', (r.diag || []).map(function (l) { return row(l.desc, '', l.amount); })) +
        '<tr class="st"><td colspan="2">Sous-total pièces</td><td class="n">' + a.fmt(s.parts) + ' F</td></tr><tr class="st"><td colspan="2">Sous-total main d\'œuvre</td><td class="n">' + a.fmt(s.mo) + ' F</td></tr><tr class="st"><td colspan="2">Sous-total diagnostic</td><td class="n">' + a.fmt(s.diag) + ' F</td></tr>' +
        '<tr class="tot"><td colspan="2">Total</td><td class="n">' + a.fmt(s.total) + ' F</td></tr><tr><td colspan="2">Payé</td><td class="n">' + a.fmt(paid) + ' F</td></tr><tr class="tot"><td colspan="2">Reste à payer</td><td class="n">' + a.fmt(left) + ' F</td></tr></tbody></table>' +
        '<div class="small muted" style="margin-top:8px">Merci de votre confiance. Saloum Automobile · ' + esc(C.name || '') + '</div></div>';
      var txt = 'Saloum Automobile · ' + (C.name || '') + '\nFacture ' + (r.saleNo || '') + ' · ' + r.no + '\nClient : ' + (r.clientName || '') + ' · ' + (r.plate || '') + '\n' +
        ((r.parts || []).length ? '\nPièces\n' + r.parts.map(function (p) { return '- ' + p.name + ' × ' + a.fmt(p.qty) + ' : ' + a.fmt(Math.round(p.qty * p.price)) + ' F'; }).join('\n') + '\n' : '') +
        ((r.labor || []).length ? '\nMain d\'œuvre\n' + r.labor.map(function (l) { return '- ' + l.desc + ' : ' + a.fmt(l.amount) + ' F'; }).join('\n') + '\n' : '') +
        ((r.diag || []).length ? '\nDiagnostic\n' + r.diag.map(function (l) { return '- ' + l.desc + ' : ' + a.fmt(l.amount) + ' F'; }).join('\n') + '\n' : '') +
        '\nPièces : ' + a.fmt(s.parts) + ' F\nMain d\'œuvre : ' + a.fmt(s.mo) + ' F\nDiagnostic : ' + a.fmt(s.diag) + ' F\nTotal : ' + a.fmt(s.total) + ' F\nPayé : ' + a.fmt(paid) + ' F\nReste à payer : ' + a.fmt(left) + ' F\n\nMerci de votre confiance.\nSaloum Automobile · ' + (C.name || '');
      var wa = keyOf(r.phone);
      a.sheet(html + (left > 0 && wa ? '<button class="btn full ghost" data-paylink data-amount="' + left + '" data-ref="' + esc(r.saleNo || r.no) + '" data-sale="' + esc(r.saleId || '') + '" data-name="' + esc(r.clientName || '') + '" data-phone="' + esc(r.phone || '') + '">Envoyer le lien de paiement (' + a.fmt(left) + ' F)</button>' : '') + ((r.photos || []).length ? '<label class="row small" style="gap:8px;margin:4px 0 8px;cursor:pointer"><input type="checkbox" id="ivPh"> Mettre les ' + r.photos.length + ' photo(s) des pièces dans le PDF</label>' : '') + '<button class="btn full wa" id="ivW">Envoyer la facture en PDF par WhatsApp</button><button class="btn ghost full" id="ivD">Télécharger le PDF</button><button class="btn ghost full" id="ivP">Imprimer la facture</button>' +
        (wa ? '<a class="small center" style="display:block" target="_blank" rel="noopener" href="https://wa.me/' + wa + '?text=' + encodeURIComponent(txt) + '">ou envoyer en simple message texte</a>' : ''),
        function (el) {
          var fname = 'Facture-' + (r.saleNo || r.no) + '.pdf', withPh = function () { var c = el.querySelector('#ivPh'); return !!(c && c.checked); };
          var busy = function (b, on, label) { b.disabled = on; if (label) b.textContent = label; };
          el.querySelector('#ivW').onclick = function () {
            var b = this, lab = b.textContent; busy(b, true, 'Préparation du PDF…');
            invoicePdf(r, s, paid, left, { especes: 'espèces', wave: 'Wave', om: 'Orange Money' }[r.payMode] || '', withPh()).then(function (blob) {
              busy(b, false, lab);
              var file = new File([blob], fname, { type: 'application/pdf' });
              var msg = 'Bonjour ' + (r.clientName || '') + ', voici votre facture ' + (r.saleNo || '') + ' (' + a.fmt(s.total) + ' F' + (left ? ', reste à payer ' + a.fmt(left) + ' F' : '') + ').\nSaloum Automobile · ' + (C.name || '');
              if (navigator.canShare && navigator.canShare({ files: [file] })) {
                return navigator.share({ files: [file], title: 'Facture ' + (r.saleNo || ''), text: msg }).catch(function () {});
              }
              // Ordinateur : le PDF est téléchargé, puis la discussion WhatsApp du client s'ouvre pour y joindre le fichier.
              saveBlob(blob, fname);
              a.toast('PDF téléchargé : joignez-le dans la discussion WhatsApp');
              if (wa) window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
            }).catch(function () { busy(b, false, lab); a.toast('PDF impossible pour le moment, réessayez'); });
          };
          el.querySelector('#ivD').onclick = function () {
            var b = this, lab = b.textContent; busy(b, true, 'Préparation du PDF…');
            invoicePdf(r, s, paid, left, { especes: 'espèces', wave: 'Wave', om: 'Orange Money' }[r.payMode] || '', withPh()).then(function (blob) { busy(b, false, lab); saveBlob(blob, fname); }).catch(function () { busy(b, false, lab); a.toast('PDF impossible pour le moment, réessayez'); });
          };
          el.querySelector('#ivP').onclick = function () {
            var w = window.open('', '_blank', 'width=720,height=900'); if (!w) return a.toast('Autorisez les fenêtres pour imprimer');
            w.document.write('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Facture ' + esc(r.saleNo || r.no) + '</title><base href="' + location.origin + '/"><style>body{font:14px system-ui,sans-serif;margin:28px;color:#141a12}.inv-h{display:flex;gap:12px;align-items:center;margin-bottom:16px}.inv-h img{height:46px}.small{font-size:12px}.muted{color:#666}.row{display:flex}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{padding:6px 8px;border-top:1px solid #ddd;text-align:left}.n{text-align:right;white-space:nowrap}.sh td{font-weight:700;background:#f6f6f6}.tot td{font-weight:700;border-top:2px solid #333}.st td{color:#555}.plate{border:1px solid #333;border-radius:4px;padding:1px 5px;font-weight:700}</style></head><body>' + html + '</body></html>');
            w.document.close(); w.focus(); setTimeout(function () { w.print(); }, 400);
          };
        });
    };
    if (r.paidWith !== 'credit' || !r.saleId) return go(0);
    a.db.collection('payments').where('saleId', '==', r.saleId).get().then(function (q) { var t = 0; q.forEach(function (d) { t += d.data().amount || 0; }); go(Math.max(0, t - (r.paidNow || 0))); }).catch(function () { go(0); });
  }

  /* ---------- Facture en PDF (fabriquée sur l'appareil, rien n'est envoyé ailleurs) ---------- */
  var pdfLib = null;
  function loadPdf() {
    if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
    if (pdfLib) return pdfLib;
    pdfLib = new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/jspdf.umd.min.js'; sc.onload = function () { ok(window.jspdf.jsPDF); }; sc.onerror = function () { pdfLib = null; ko(); }; document.head.appendChild(sc); });
    return pdfLib;
  }
  var qrLib = null;
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (qrLib) return qrLib;
    qrLib = new Promise(function (ok) { var sc = document.createElement('script'); sc.src = 'js/vendor/qrcode.js'; sc.onload = function () { ok(window.qrcode); }; sc.onerror = function () { qrLib = null; ok(null); }; document.head.appendChild(sc); });
    return qrLib;
  }
  function imgData(src) {
    return new Promise(function (ok) { var i = new Image(); i.onload = function () { var c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); try { ok({ d: c.toDataURL('image/png'), w: i.naturalWidth, h: i.naturalHeight }); } catch (e) { ok(null); } }; i.onerror = function () { ok(null); }; i.src = src; });
  }
  function saveBlob(blob, name) { var u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); }
  /* Facture d'atelier : même format partout, avec les anciennes factures pas encore payées du client et le total du jour. */
  function invoicePdf(r, s, paid, left, mode, withPhotos) {
    var D = window.SU_DOCS, a = A(); if (!D) return invoicePdfOld(r, s, paid, left, mode);
    return D.openFor(r.clientKey || keyOf(r.phone), r.saleId).then(function (prev) {
      return (withPhotos ? photoData(r) : Promise.resolve([])).then(function (pics) { return D.invoice({ no: r.saleNo || r.no, date: new Date(), client: { name: r.clientName || 'Client', phone: r.phone || '', address: r.address || '', email: r.email || '' }, info: ['Réparation ' + r.no + (!withPhotos && (r.photos || []).length ? ' · photos des pièces sur demande' : '')], vehicle: { plate: r.plate || '', brand: r.brand || '', model: r.model || '', km: r.km || 0, vin: r.vin || '', fuel: r.fuel || '' }, photos: pics, repairNo: r.no,
        sections: [{ title: 'Pièces', rows: (r.parts || []).map(function (p) { return [p.name, a.fmt(p.qty) + ' × ' + a.fmt(p.price), Math.round(p.qty * p.price), p.ref ? 'Réf. ' + p.ref : '']; }) },
          { title: "Main d'œuvre", rows: (r.labor || []).map(function (l) { return [l.desc, '', l.amount, l.who ? 'Mécanicien : ' + l.who : '']; }) },
          { title: 'Diagnostic', rows: (r.diag || []).map(function (l) { return [l.desc, '', l.amount, '']; }) }],
        total: s.total, paid: paid, mode: mode, left: left, previous: prev }); });
    });
  }
  function invoicePdfOld(r, s, paid, left, mode) {
    var a = A(), C = window.SU_COMPANY || {};
    var T = function (v) { return String(v == null ? '' : v).replace(/[  ]/g, ' ').replace(/[‘’]/g, "'"); };
    var F = function (n) { return T(a.fmt(n)) + ' F'; };
    return Promise.all([loadPdf(), imgData('img/saloum-automobile.png'), loadQr()]).then(function (res) {
      var J = res[0], logo = res[1], QR = res[2], doc = new J({ unit: 'mm', format: 'a4' }), L = 14, R = 196, W = R - L, y;
      var SITE = 'saloumuniversservices-groupe.com', SHOP = 'https://' + SITE + '/boutique-auto.html';
      var RED = [200, 16, 30], INK = [22, 22, 24], MID = [95, 98, 104], SOFT = [246, 246, 247], LINE = [226, 227, 230];
      var col = function (fn, c) { doc[fn](c[0], c[1], c[2]); };
      var txt = function (t, x, yy, o) { doc.text(Array.isArray(t) ? t.map(T) : T(t), x, yy, o || {}); };
      var font = function (st, sz, c) { doc.setFont('helvetica', st); doc.setFontSize(sz); col('setTextColor', c || INK); };
      // Bandeau haut : liseré rouge et noir
      col('setFillColor', RED); doc.rect(0, 0, 210, 4, 'F'); col('setFillColor', INK); doc.rect(0, 4, 210, 1.2, 'F');
      // Logo et titre
      y = 14;
      if (logo) { var lw = 58, lh = lw * logo.h / logo.w; if (lh > 24) { lh = 24; lw = lh * logo.w / logo.h; } doc.addImage(logo.d, 'PNG', L, y - 2, lw, lh); }
      else { font('bold', 18, INK); txt('SALOUM', L, y + 8); font('bold', 18, RED); txt('AUTOMOBILE', L + 34, y + 8); }
      font('bold', 9, RED); txt(SITE, L, y + 26); doc.link(L, y + 22.5, doc.getTextWidth(SITE), 5, { url: 'https://' + SITE });
      font('bold', 26, RED); txt('FACTURE', R, y + 8, { align: 'right' });
      font('normal', 9.5, MID); txt('N°', R - 30, y + 15, { align: 'right' }); font('bold', 10.5, INK); txt(r.saleNo || '', R, y + 15, { align: 'right' });
      font('normal', 9, MID); txt(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Africa/Dakar' }).format(new Date()), R, y + 20.5, { align: 'right' });
      // Statut
      var st = left > 0 ? (paid > 0 ? 'ACOMPTE REÇU' : 'À PAYER') : 'PAYÉE', stc = left > 0 ? RED : [22, 128, 61];
      font('bold', 8, [255, 255, 255]); var sw = doc.getTextWidth(T(st)) + 8;
      col('setFillColor', stc); doc.roundedRect(R - sw, y + 24, sw, 6.2, 3.1, 3.1, 'F'); txt(st, R - sw / 2, y + 28.3, { align: 'center' });
      y = 50;
      // Deux cartes : client et véhicule
      var card = function (x, w, title, lines, plate) {
        col('setFillColor', SOFT); col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(x, y, w, 30, 2.5, 2.5, 'FD');
        col('setFillColor', RED); doc.rect(x, y + 4, 1.2, 9, 'F');
        font('bold', 7.5, MID); txt(title.toUpperCase(), x + 5, y + 7);
        var yy = y + 13.5;
        if (plate) { font('bold', 11, INK); var pw = doc.getTextWidth(T(plate)) + 6; col('setFillColor', [255, 255, 255]); col('setDrawColor', INK); doc.setLineWidth(0.5); doc.roundedRect(x + 5, yy - 4.6, pw, 6.6, 1, 1, 'FD'); txt(plate, x + 8, yy); yy += 6.5; }
        lines.filter(function (l) { return l[0]; }).forEach(function (l, i) { font(l[1] ? 'bold' : 'normal', l[1] ? 11.5 : 9, l[1] ? INK : MID); txt(l[0], x + 5, yy); yy += l[1] ? 5.6 : 4.6; });
      };
      var half = (W - 6) / 2;
      card(L, half, 'Facturé à', [[r.clientName || 'Client', true], [r.phone ? 'Tél. ' + r.phone : ''], ['Réparation ' + r.no]]);
      card(L + half + 6, half, 'Véhicule', [[r.model || ''], [r.km ? a.fmt(r.km) + ' km' : '']], r.plate || '—');
      y += 40;
      // Tableau
      var cQ = 140, cM = R - 3;
      var head = function () {
        col('setFillColor', INK); doc.roundedRect(L, y - 5.5, W, 9, 1.5, 1.5, 'F');
        font('bold', 8.5, [255, 255, 255]); txt('DÉSIGNATION', L + 4, y); txt('QTÉ × PRIX', cQ, y, { align: 'right' }); txt('MONTANT', cM, y, { align: 'right' });
        y += 9;
      };
      var room = function (h) { if (y + h > 251) { doc.addPage(); col('setFillColor', RED); doc.rect(0, 0, 210, 4, 'F'); y = 18; head(); } };
      head();
      var section = function (title, rows, sub) {
        if (!rows.length) return; room(18);
        font('bold', 9.5, RED); txt(title.toUpperCase(), L + 4, y); col('setDrawColor', RED); doc.setLineWidth(0.4); doc.line(L + 4, y + 1.4, L + 4 + doc.getTextWidth(T(title.toUpperCase())), y + 1.4); y += 6.5;
        rows.forEach(function (x, k) {
          font('normal', 9.5, INK); var lines = doc.splitTextToSize(T(x[0]), cQ - L - 40), h = lines.length * 4.4 + 3.2 + (x[3] ? 3.6 : 0); room(h);
          if (k % 2 === 0) { col('setFillColor', SOFT); doc.rect(L, y - 4.4, W, h, 'F'); }
          txt(lines, L + 4, y); if (x[3]) { font('normal', 8, MID); txt(x[3], L + 4, y + lines.length * 4.4 - 0.2); font('normal', 9.5, INK); }
          font('normal', 9, MID); txt(x[1], cQ, y, { align: 'right' }); font('bold', 9.5, INK); txt(F(x[2]), cM, y, { align: 'right' });
          y += h;
        });
        font('normal', 9, MID); txt('Sous-total ' + title.toLowerCase(), cQ, y + 1, { align: 'right' }); font('bold', 10, INK); txt(F(sub), cM, y + 1, { align: 'right' });
        col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.line(L, y + 4, R, y + 4); y += 11;
      };
      section('Pièces', (r.parts || []).map(function (p) { return [p.name, a.fmt(p.qty) + ' × ' + a.fmt(p.price), Math.round(p.qty * p.price), p.ref ? 'Réf. ' + p.ref : '']; }), s.parts);
      section("Main d'œuvre", (r.labor || []).map(function (l) { return [l.desc, '', l.amount, l.who ? 'Mécanicien : ' + l.who : '']; }), s.mo);
      section('Diagnostic', (r.diag || []).map(function (l) { return [l.desc, '', l.amount, '']; }), s.diag);
      // Récapitulatif et totaux
      room(50); y += 1;
      var bx = 112, bw = R - bx;
      col('setFillColor', SOFT); col('setDrawColor', LINE); doc.setLineWidth(0.3); doc.roundedRect(bx, y, bw, 33, 2.5, 2.5, 'FD');
      var ln = function (k, v, yy, b) { font(b ? 'bold' : 'normal', b ? 11 : 9.5, b ? INK : MID); txt(k, bx + 5, yy); font('bold', b ? 12 : 10, INK); txt(F(v), R - 5, yy, { align: 'right' }); };
      ln('Pièces', s.parts, y + 7); ln("Main d'œuvre", s.mo, y + 12.5); ln('Diagnostic', s.diag, y + 18);
      col('setDrawColor', INK); doc.setLineWidth(0.4); doc.line(bx + 5, y + 21.5, R - 5, y + 21.5);
      ln('Total', s.total, y + 28, true);
      var yb = y + 37;
      font('normal', 9.5, MID); txt('Payé' + (mode ? ' (' + mode + ')' : ''), bx + 5, yb); font('bold', 10, INK); txt(F(paid), R - 5, yb, { align: 'right' });
      col('setFillColor', left > 0 ? RED : [22, 128, 61]); doc.roundedRect(bx, yb + 4, bw, 11, 2.5, 2.5, 'F');
      font('bold', 11, [255, 255, 255]); txt(left > 0 ? 'Reste à payer' : 'Facture soldée', bx + 5, yb + 11.3); font('bold', 13, [255, 255, 255]); txt(F(left), R - 5, yb + 11.5, { align: 'right' });
      // À gauche : remerciement et conditions
      font('bold', 12, INK); txt('Merci de votre confiance !', L, y + 7);
      font('normal', 8.8, MID);
      txt(doc.splitTextToSize(T('Paiement en espèces, Wave ou Orange Money. Les pièces remplacées peuvent être récupérées sur demande. Pour toute question sur cette facture : ' + (C.contacts || []).map(function (c) { return c[0] + ' ' + c[1]; }).join(' ou ') + '.'), bx - L - 10), L, y + 13);
      // Publicité : la boutique en ligne, avec un code QR à scanner
      var py = 252;
      col('setFillColor', [255, 245, 245]); col('setDrawColor', [245, 205, 208]); doc.setLineWidth(0.3); doc.roundedRect(L, py, W, 20.5, 2.5, 2.5, 'FD');
      col('setFillColor', RED); doc.rect(L, py + 4, 1.4, 14, 'F');
      var tx = L + 6;
      if (QR) {
        try {
          var q = QR(0, 'M'); q.addData(SHOP); q.make();
          var nm = q.getModuleCount(), sz = 15.5, cell = sz / nm, qx = R - sz - 3, qy = py + 2;
          col('setFillColor', [255, 255, 255]); doc.rect(qx - 0.8, qy - 0.8, sz + 1.6, sz + 1.6, 'F'); col('setFillColor', INK);
          for (var rr = 0; rr < nm; rr++) for (var cc = 0; cc < nm; cc++) if (q.isDark(rr, cc)) doc.rect(qx + cc * cell, qy + rr * cell, cell + 0.02, cell + 0.02, 'F');
          doc.link(qx, qy, sz, sz, { url: SHOP });
          font('normal', 7, MID); txt('Scannez-moi', qx - 2, py + 17, { align: 'right' });
        } catch (e) {}
      }
      font('bold', 10.5, INK); txt('Vos pièces BMW et l\'entretien de votre véhicule, aussi en ligne', tx, py + 7);
      font('bold', 13, RED); txt(SITE, tx, py + 13.5); doc.link(tx, py + 9.5, doc.getTextWidth(SITE), 5.5, { url: SHOP });
      font('normal', 8.3, MID); txt('Boutique Saloum Automobile · Boutique Agro : fruits, légumes et poissons · livraison à Dakar et en région', tx, py + 18.5);
      // Pied de page noir
      var n = doc.getNumberOfPages();
      for (var i = 1; i <= n; i++) {
        doc.setPage(i);
        col('setFillColor', INK); doc.rect(0, 276, 210, 21, 'F'); col('setFillColor', RED); doc.rect(0, 274.8, 210, 1.2, 'F');
        font('bold', 9, [255, 255, 255]); txt('Saloum Automobile · ' + (C.name || ''), L, 283);
        font('normal', 7.8, [205, 205, 210]);
        txt([C.address].concat((C.contacts || []).map(function (c) { return c[0] + ' ' + c[1]; })).concat(['saloumuniversservices-groupe.com']).filter(Boolean).join('   ·   '), L, 288);
        txt([C.rccm ? 'RCCM ' + C.rccm : '', C.ninea ? 'NINEA ' + C.ninea : ''].filter(Boolean).join('   ·   '), L, 292.5);
        txt((r.saleNo || r.no) + '  ·  page ' + i + '/' + n, R, 292.5, { align: 'right' });
      }
      return doc.output('blob');
    });
  }
  function cancelRepair(r) {
    var a = A();
    a.sheet('<h2>Annuler ' + a.esc(r.no) + '</h2><label class="field"><span>Motif</span><input class="input" id="cW" maxlength="120"></label>' + ((r.parts || []).length ? '<div class="note">Les pièces reviennent dans le stock.</div>' : '') + '<button class="btn danger full" id="cGo">Annuler la réparation</button>',
      function (el, close) {
        el.querySelector('#cGo').onclick = function () {
          var why = el.querySelector('#cW').value.trim(); if (why.length < 3) return a.toast('Écrivez le motif');
          this.disabled = true;
          Promise.all((r.parts || []).map(function (p) { return window.SU_STOCK.applyMove(p.pid, p.site || window.SU_STOCK.SITES[0], 'retour', p.qty, 'Annulation ' + r.no, r.no).catch(function () {}); }))
            .then(function () { return a.db.collection('repairs').doc(r.id).update({ status: 'annulee', parts: [], cancelReason: why }); })
            .then(function () { a.log('annulation', a.myName() + ' a annulé ' + r.no + ' (' + why + ')'); close(); });
        };
      });
  }

  // ---------- Rendez-vous ----------
  function viewRdv() {
    var a = A(), esc = a.esc;
    a.shell('atelier', '<div class="stack"><a href="#/atelier" class="small">‹ Atelier</a><div class="head"><h1>Rendez-vous</h1>' + (canWork() ? '<button class="btn" id="vN">' + a.I.plus + 'Nouveau rendez-vous</button>' : '') + '</div><div class="card list" id="vL"><div class="empty">Chargement…</div></div></div>');
    var n = document.getElementById('vN'); if (n) n.onclick = rdvSheet;
    a.sub(a.db.collection('appointments').where('date', '>=', today()).orderBy('date').limit(200).onSnapshot(function (q) {
      var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; if (x.status !== 'annule') l.push(x); });
      l.sort(function (x, y) { return (x.date + x.time).localeCompare(y.date + y.time); });
      var slot = {}; l.forEach(function (x) { var k = x.date + ' ' + x.time; slot[k] = (slot[k] || 0) + 1; });
      var el = document.getElementById('vL'); if (!el) return;
      el.innerHTML = l.length ? l.map(function (x) {
        return '<div class="item"><div class="time" style="width:auto;min-width:86px"><b>' + (x.date === today() ? 'Aujourd\'hui' : esc(x.date.slice(8) + '/' + x.date.slice(5, 7))) + '</b><br>' + esc(x.time || '') + (slot[x.date + ' ' + x.time] > 1 ? '<div class="small muted">' + slot[x.date + ' ' + x.time] + ' voitures</div>' : '') + '</div><div class="grow"><b>' + esc(x.clientName) + '</b> · <span class="plate">' + esc(x.plate || '') + '</span><div class="small muted ellipsis">' + esc(x.motif || '') + ' · ' + esc(x.phone || '') + '</div></div>' +
          (x.status === 'arrive' ? '<span class="badge grey">arrivé</span>' : canWork() ? (keyOf(x.phone).length >= 11 ? '<a class="btn sm wa" target="_blank" rel="noopener" href="https://wa.me/' + keyOf(x.phone) + '?text=' + encodeURIComponent(rdvMsg(x)) + '">Rappeler</a>' : '') + '<button class="btn sm" data-in="' + esc(x.id) + '">Arrivé</button><button class="icon-btn" data-x="' + esc(x.id) + '" aria-label="Annuler le rendez-vous">' + a.I.close + '</button>' : '') + '</div>';
      }).join('') : '<div class="empty">Aucun rendez-vous à venir.</div>';
      el.querySelectorAll('[data-in]').forEach(function (b) { b.onclick = function () { var x = l.filter(function (y) { return y.id === b.dataset.in; })[0]; newRepair({ plate: x.plate, clientName: x.clientName, phone: x.phone, motif: x.motif, rdvId: x.id }); }; });
      el.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { a.db.collection('appointments').doc(b.dataset.x).update({ status: 'annule' }); }; });
    }, function () { document.getElementById('vL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  }
  function rdvMsg(x) {
    var C = window.SU_COMPANY || {}, d = x.date === today() ? "aujourd'hui" : 'le ' + x.date.slice(8) + '/' + x.date.slice(5, 7);
    return 'Bonjour ' + (x.clientName || '') + ', nous vous rappelons votre rendez-vous à l\'atelier Saloum Automobile ' + d + ' à ' + (x.time || '') + (x.plate ? ' pour le véhicule ' + x.plate : '') + (x.motif ? ' (' + x.motif + ')' : '') + '. Adresse : ' + (C.address || 'Cité Keur Gorgui, Dakar') + '. Merci de votre confiance.\n' + (C.name || 'Saloum Univers Services Groupe');
  }
  function rdvSheet() {
    var a = A();
    a.sheet('<h2>Nouveau rendez-vous</h2><div class="grid2f"><label class="field"><span>Date</span><input class="input" id="dD" type="date" value="' + today() + '"></label><label class="field"><span>Heure</span><input class="input" id="dH" type="time" value="09:00"></label></div>' +
      '<div class="grid2f"><label class="field"><span>Client</span><input class="input" id="dC" maxlength="80"></label><label class="field"><span>Téléphone</span><input class="input" id="dT" type="tel" maxlength="25"></label></div>' +
      '<label class="field"><span>Plaque</span><input class="input" id="dP" maxlength="15" style="text-transform:uppercase"></label><label class="field"><span>Motif</span><input class="input" id="dM" maxlength="160" placeholder="Vidange, bruit au freinage…"></label>' +
      '<button class="btn full" id="dGo">Enregistrer</button>',
      function (el, close) {
        el.querySelector('#dGo').onclick = function () {
          var c = el.querySelector('#dC').value.trim(); if (c.length < 2) return a.toast('Écrivez le nom du client');
          var dd = el.querySelector('#dD').value, hh = el.querySelector('#dH').value, btn = this;
          if (!dd || dd < today()) return a.toast('Choisissez une date à partir d\'aujourd\'hui');
          var cap = +((window.SU_OPTS || {}).rdvCap) || 0;
          if (cap && !btn.dataset.ok) { btn.disabled = true; return a.db.collection('appointments').where('date', '==', dd).get().then(function (q) { var same = 0; q.forEach(function (d) { var x = d.data(); if (x.status !== 'annule' && x.time === hh) same++; }); btn.disabled = false; btn.dataset.ok = 1; if (same >= cap) { a.toast('Déjà ' + same + ' voiture(s) prévue(s) à ' + hh + ' (limite ' + cap + '). Appuyez encore pour confirmer quand même.'); } else btn.click(); }).catch(function () { btn.disabled = false; btn.dataset.ok = 1; btn.click(); }); }
          a.db.collection('appointments').add({ date: el.querySelector('#dD').value, time: el.querySelector('#dH').value, clientName: c, phone: el.querySelector('#dT').value.trim(), plate: el.querySelector('#dP').value.trim().toUpperCase(), motif: el.querySelector('#dM').value.trim(), status: 'prevu', by: a.S.email, createdAt: Date.now() })
            .then(function () { a.log('atelier', a.myName() + ' a pris un rendez-vous pour ' + c); close(); a.toast('Rendez-vous enregistré'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
})();
