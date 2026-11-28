/* Gestion SU — Atelier : véhicules, rendez-vous, ordres de réparation (OR), pièces prises dans le stock, main d'œuvre, facture. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var ST = [['reception', 'Réception'], ['diagnostic', 'Diagnostic'], ['reparation', 'En réparation'], ['prete', 'Prête'], ['livree', 'Livrée'], ['annulee', 'Annulée']];
  var STL = {}; ST.forEach(function (s) { STL[s[0]] = s[1]; });
  var FLOW = ['reception', 'diagnostic', 'reparation', 'prete', 'livree'];
  var PAY = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', credit: 'À crédit' };
  function A() { return window.SU; }
  var canWork = function () { return A().can(['atelier', 'vendeur', 'magasinier']); };
  function keyOf(p) { return window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(p) : String(p || '').replace(/\D/g, ''); }
  function plateN(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function total(r) { return (r.parts || []).reduce(function (t, x) { return t + Math.round(x.qty * x.price); }, 0) + (r.labor || []).reduce(function (t, x) { return t + (x.amount || 0); }, 0); }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }

  window.SU_VIEWS.atelier = function (arg) {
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
        return '<a class="item" href="#/atelier/' + esc(r.id) + '"><span class="plate">' + esc(r.plate || '—') + '</span><div class="grow"><b>' + esc(r.model || 'Véhicule') + '</b> · ' + esc(r.clientName || '') + '<div class="small muted ellipsis">' + esc(r.no) + ' · ' + esc(r.complaint || '') + ' · ' + a.fmt(total(r)) + ' F</div></div><span class="badge' + (r.status === 'prete' ? '' : ' grey') + '">' + STL[r.status] + '</span></a>';
      }).join('') : '<div class="empty">' + (all.length ? 'Aucune réparation pour ce choix.' : 'Aucune réparation pour le moment.') + '</div>';
    };
    document.getElementById('rq').oninput = function (e) { q = e.target.value; draw(); };
    document.getElementById('rF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('rN'); if (n) n.onclick = newRepair;
    a.sub(a.db.collection('repairs').orderBy('createdAt', 'desc').limit(500).onSnapshot(function (s) { all = []; s.forEach(function (d) { var r = d.data(); r.id = d.id; all.push(r); }); draw(); }, function () { document.getElementById('rL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  };

  function newRepair(pref) {
    var a = A(), esc = a.esc; pref = pref || {};
    a.sheet('<h2>Nouvelle réparation</h2>' +
      '<div class="grid2f"><label class="field"><span>Plaque</span><input class="input" id="nP" maxlength="15" style="text-transform:uppercase" value="' + esc(pref.plate || '') + '" placeholder="DK-1234-AB"></label>' +
      '<label class="field"><span>Modèle</span><input class="input" id="nM" maxlength="60" value="' + esc(pref.model || '') + '" placeholder="BMW X5 2012"></label></div>' +
      '<div class="small muted" id="nFound"></div>' +
      '<div class="grid2f"><label class="field"><span>Client</span><input class="input" id="nC" maxlength="80" value="' + esc(pref.clientName || '') + '"></label>' +
      '<label class="field"><span>Téléphone</span><input class="input" id="nT" type="tel" maxlength="25" value="' + esc(pref.phone || '') + '"></label></div>' +
      '<label class="field"><span>Kilométrage</span><input class="input" id="nK" type="number" inputmode="numeric"></label>' +
      '<label class="field"><span>Problème décrit par le client</span><textarea class="input" id="nD" rows="3" maxlength="500" style="height:auto;padding:10px 12px">' + esc(pref.motif || '') + '</textarea></label>' +
      '<button class="btn full" id="nGo">Créer l\'ordre de réparation</button>',
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, veh = null;
        $('nP').onchange = function () {
          var p = plateN(this.value); if (p.length < 4) return;
          a.db.collection('vehicles').doc(p).get().then(function (d) {
            if (!d.exists) { veh = null; $('nFound').textContent = 'Nouveau véhicule.'; return; }
            veh = d.data(); $('nFound').textContent = 'Véhicule connu : ' + (veh.model || '') + ' · ' + (veh.clientName || '');
            if (!$('nM').value) $('nM').value = veh.model || ''; if (!$('nC').value) $('nC').value = veh.clientName || ''; if (!$('nT').value) $('nT').value = veh.phone || '';
          }).catch(function () {});
        };
        if (pref.plate) $('nP').onchange.call($('nP'));
        $('nGo').onclick = function () {
          var plate = $('nP').value.trim().toUpperCase(), pk = plateN(plate), cn = $('nC').value.trim(), ph = $('nT').value.trim(), btn = this;
          if (pk.length < 4) return a.toast('Écrivez la plaque');
          if (cn.length < 2) return a.toast('Écrivez le nom du client');
          btn.disabled = true;
          window.SU_NEXTNO('OR', 'or-' + new Date().getFullYear()).then(function (no) {
            var r = { no: no, plate: plate, vehicleId: pk, model: $('nM').value.trim(), clientName: cn, phone: ph, clientKey: keyOf(ph), km: +$('nK').value || 0, complaint: $('nD').value.trim(), status: 'reception', parts: [], labor: [], createdAt: Date.now(), by: a.S.email, byName: a.myName(), history: [{ st: 'reception', at: Date.now(), by: a.S.email }] };
            var b = a.db.batch(), ref = a.db.collection('repairs').doc();
            b.set(ref, r);
            b.set(a.db.collection('vehicles').doc(pk), { plate: plate, model: r.model, clientName: cn, phone: ph, clientKey: r.clientKey, km: r.km, updatedAt: Date.now() }, { merge: true });
            if (r.clientKey.length >= 11) b.set(a.db.collection('clients').doc(r.clientKey), { name: cn, phone: ph, updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true });
            if (pref.rdvId) b.update(a.db.collection('appointments').doc(pref.rdvId), { status: 'arrive', repairId: ref.id });
            return b.commit().then(function () { a.log('atelier', a.myName() + ' a ouvert ' + no + ' · ' + plate + ' (' + cn + ')'); return ref.id; });
          }).then(function (id) { close(); location.hash = '#/atelier/' + id; }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }

  function viewRepair(id) {
    var a = A(), esc = a.esc, r = null, hist = [];
    a.shell('atelier', '<div class="stack" id="rv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var draw = function () {
      var el = document.getElementById('rv'); if (!el) return;
      if (!r) { el.innerHTML = '<a href="#/atelier" class="small">‹ Atelier</a><div class="card"><div class="empty">Réparation introuvable.</div></div>'; return; }
      var idx = FLOW.indexOf(r.status), t = total(r), open = ['reception', 'diagnostic', 'reparation', 'prete'].indexOf(r.status) >= 0, wa = keyOf(r.phone);
      el.innerHTML = '<a href="#/atelier" class="small">‹ Atelier</a><div class="head"><div class="row" style="align-items:center"><span class="plate big">' + esc(r.plate) + '</span><div><h1 style="font-size:20px">' + esc(r.model || 'Véhicule') + '</h1><div class="muted small">' + esc(r.no) + (r.km ? ' · ' + a.fmt(r.km) + ' km' : '') + '</div></div></div><span class="badge' + (r.status === 'prete' ? '' : ' grey') + '">' + STL[r.status] + '</span></div>' +
        '<div class="card"><div class="item"><div class="grow"><b>' + esc(r.clientName) + '</b><div class="small muted">' + esc(r.phone || '') + '</div></div>' + (wa ? '<a class="btn sm wa" target="_blank" rel="noopener" href="https://wa.me/' + wa + '">WhatsApp</a>' : '') + '</div>' +
        '<div class="item" style="display:block"><div class="small muted">Problème décrit</div><div style="white-space:pre-line">' + esc(r.complaint || '—') + '</div></div>' +
        '<div class="item" style="display:block"><div class="row" style="justify-content:space-between"><span class="small muted">Diagnostic du mécanicien</span>' + (open && canWork() ? '<button class="btn sm ghost" id="rDg">Écrire</button>' : '') + '</div><div style="white-space:pre-line">' + esc(r.diagnosis || '—') + '</div></div></div>' +
        (r.status !== 'annulee' ? '<div class="card steps">' + FLOW.map(function (s, i) { return '<div class="step' + (i <= idx ? ' done' : '') + '"><span class="dot2"></span><span class="grow">' + STL[s] + '</span></div>'; }).join('') + '</div>' : '') +
        '<div class="card"><div class="card-h">Pièces <span class="muted small">sortent du stock</span>' + (open && canWork() ? '<button class="btn sm ghost" id="rAP">+ Pièce</button>' : '') + '</div><div class="list">' + ((r.parts || []).length ? r.parts.map(function (p, i) { return '<div class="item"><span class="grow">' + esc(p.name) + ' × ' + a.fmt(p.qty) + '</span><span class="muted">' + a.fmt(p.price) + ' F</span><b>' + a.fmt(Math.round(p.qty * p.price)) + ' F</b>' + (open && canWork() ? '<button class="icon-btn" data-rp="' + i + '" aria-label="Rendre la pièce au stock">' + a.I.close + '</button>' : '') + '</div>'; }).join('') : '<div class="empty">Aucune pièce.</div>') + '</div></div>' +
        '<div class="card"><div class="card-h">Main d\'œuvre' + (open && canWork() ? '<button class="btn sm ghost" id="rAL">+ Travail</button>' : '') + '</div><div class="list">' + ((r.labor || []).length ? r.labor.map(function (l, i) { return '<div class="item"><span class="grow">' + esc(l.desc) + (l.who ? ' <span class="muted small">· ' + esc(l.who) + '</span>' : '') + '</span><b>' + a.fmt(l.amount) + ' F</b>' + (open && canWork() ? '<button class="icon-btn" data-rl="' + i + '" aria-label="Retirer">' + a.I.close + '</button>' : '') + '</div>'; }).join('') : '<div class="empty">Aucun travail noté.</div>') + '</div></div>' +
        '<div class="card"><div class="item"><b class="grow">Total</b><b style="font-size:20px">' + a.fmt(t) + ' F</b></div>' + (r.saleNo ? '<div class="item"><span class="grow muted">Facture</span><b>' + esc(r.saleNo) + ' · ' + esc(PAY[r.paidWith] || '') + '</b></div>' : '') + '</div>' +
        (canWork() ? actions(r) : '');
      var on = function (i, f) { var b = el.querySelector('#' + i); if (b) b.onclick = f; };
      on('rDg', function () { textSheet('Diagnostic', r.diagnosis, function (v) { return a.db.collection('repairs').doc(id).update({ diagnosis: v }); }); });
      on('rAP', function () { partSheet(r); });
      on('rAL', function () { laborSheet(r); });
      on('rInv', function () { invoiceSheet(r); });
      on('rX', function () { cancelRepair(r); });
      el.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { setSt(r, b.dataset.go); }; });
      el.querySelectorAll('[data-rp]').forEach(function (b) { b.onclick = function () { removePart(r, +b.dataset.rp); }; });
      el.querySelectorAll('[data-rl]').forEach(function (b) { b.onclick = function () { var l = (r.labor || []).slice(); l.splice(+b.dataset.rl, 1); a.db.collection('repairs').doc(id).update({ labor: l }); }; });
    };
    a.sub(a.db.collection('repairs').doc(id).onSnapshot(function (d) { r = d.exists ? Object.assign({ id: d.id }, d.data()) : null; draw(); }, function () { r = null; draw(); }));
  }
  function actions(r) {
    var b = '', next = { reception: 'diagnostic', diagnostic: 'reparation', reparation: 'prete' }[r.status];
    if (next) b += '<button class="btn ' + (next === 'prete' ? '' : 'ghost ') + 'full" data-go="' + next + '">Passer à « ' + STL[next] + ' »</button>';
    if (r.status === 'prete' || r.status === 'reparation') b += '<button class="btn full" id="rInv">Facturer et livrer</button>';
    if (['reception', 'diagnostic', 'reparation', 'prete'].indexOf(r.status) >= 0) b += '<button class="btn danger full" id="rX">Annuler la réparation</button>';
    return b;
  }
  function setSt(r, s) {
    var a = A();
    a.db.collection('repairs').doc(r.id).update({ status: s, history: firebase.firestore.FieldValue.arrayUnion({ st: s, at: Date.now(), by: a.S.email }) }).then(function () {
      a.log('atelier', a.myName() + ' : ' + r.no + ' (' + r.plate + ') → ' + STL[s]);
      if (s === 'prete' && r.phone) {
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
      '<div class="small muted" id="pInfo"></div><div class="grid2f"><label class="field"><span>Quantité</span><input class="input" id="pN" type="number" inputmode="decimal" step="any" min="0" value="1"></label><label class="field"><span>Prix facturé (F)</span><input class="input" id="pP" type="number" inputmode="numeric" min="0"></label></div>' +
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
  function laborSheet(r) {
    var a = A();
    a.sheet('<h2>Main d\'œuvre</h2><label class="field"><span>Travail fait</span><input class="input" id="lD" maxlength="120" placeholder="ex. Remplacement plaquettes avant"></label>' +
      '<div class="grid2f"><label class="field"><span>Montant (F)</span><input class="input" id="lA" type="number" inputmode="numeric" min="0"></label><label class="field"><span>Mécanicien</span><input class="input" id="lW" maxlength="60" value="' + a.esc(a.myName()) + '"></label></div>' +
      '<button class="btn full" id="lGo">Ajouter</button>',
      function (el, close) {
        el.querySelector('#lGo').onclick = function () {
          var d = el.querySelector('#lD').value.trim(), amt = Math.round(+el.querySelector('#lA').value || 0);
          if (d.length < 3 || !(amt >= 0)) return a.toast('Écrivez le travail et le montant');
          a.db.collection('repairs').doc(r.id).update({ labor: firebase.firestore.FieldValue.arrayUnion({ desc: d, amount: amt, who: el.querySelector('#lW').value.trim(), k: Date.now() }) }).then(close).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Facture : crée une vente numérotée (pièces déjà sorties du stock + main d'œuvre). */
  function invoiceSheet(r) {
    var a = A(), t = total(r);
    if (!(t > 0)) return a.toast('Ajoutez des pièces ou de la main d\'œuvre avant de facturer');
    a.sheet('<h2>Facturer ' + a.esc(r.no) + '</h2><div class="card kpi" style="text-align:center"><div class="t">Total</div><div class="v">' + a.fmt(t) + ' F</div></div>' +
      '<div class="field"><span>Paiement</span><div class="roles">' + Object.keys(PAY).map(function (k, i) { return '<label class="choice"><input type="radio" name="im" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<button class="btn full" id="iGo">Facturer et livrer le véhicule</button>',
      function (el, close) {
        el.querySelector('#iGo').onclick = function () {
          var m = el.querySelector('input[name=im]:checked').value, btn = this;
          if (m === 'credit' && !(r.clientKey && r.clientKey.length >= 11)) return a.toast('Pour un crédit, il faut le téléphone du client');
          btn.disabled = true;
          var items = (r.parts || []).map(function (p) { return { pid: p.pid, name: p.name, ref: p.ref || '', unit: 'piece', qty: p.qty, price: p.price, fromRepair: true }; })
            .concat((r.labor || []).map(function (l) { return { pid: '', name: 'Main d\'œuvre : ' + l.desc, ref: '', unit: 'service', qty: 1, price: l.amount }; }));
          window.SU_NEXTNO('V', 'ventes-' + new Date().getFullYear()).then(function (no) {
            var site = (r.parts && r.parts[0] && r.parts[0].site) || (window.SU_STOCK.SITES[0] || 'Principal');
            var s = { no: no, items: items, total: t, pay: m, received: m === 'credit' ? 0 : t, change: 0, site: site, by: a.S.email, byName: a.myName(), status: 'validee', day: today(), at: a.TS(), source: 'atelier', repairId: r.id, repairNo: r.no, client: { name: r.clientName, phone: r.phone || '' } };
            if (r.clientKey && r.clientKey.length >= 11) s.clientKey = r.clientKey;
            var b = a.db.batch(), sref = a.db.collection('sales').doc();
            b.set(sref, s);
            b.update(a.db.collection('repairs').doc(r.id), { status: 'livree', saleId: sref.id, saleNo: no, paidWith: m, total: t, history: firebase.firestore.FieldValue.arrayUnion({ st: 'livree', at: Date.now(), by: a.S.email }) });
            return b.commit().then(function () { a.log(m === 'credit' ? 'vente' : 'argent', a.myName() + ' a facturé ' + r.no + ' (' + r.plate + ') : ' + no + ' · ' + a.fmt(t) + ' F (' + PAY[m] + ')'); });
          }).then(function () { close(); a.toast('Facturé et livré'); }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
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
      var el = document.getElementById('vL'); if (!el) return;
      el.innerHTML = l.length ? l.map(function (x) {
        return '<div class="item"><div class="time" style="width:auto;min-width:86px"><b>' + (x.date === today() ? 'Aujourd\'hui' : esc(x.date.slice(8) + '/' + x.date.slice(5, 7))) + '</b><br>' + esc(x.time || '') + '</div><div class="grow"><b>' + esc(x.clientName) + '</b> · <span class="plate">' + esc(x.plate || '') + '</span><div class="small muted ellipsis">' + esc(x.motif || '') + ' · ' + esc(x.phone || '') + '</div></div>' +
          (x.status === 'arrive' ? '<span class="badge grey">arrivé</span>' : canWork() ? '<button class="btn sm" data-in="' + esc(x.id) + '">Arrivé</button><button class="icon-btn" data-x="' + esc(x.id) + '" aria-label="Annuler le rendez-vous">' + a.I.close + '</button>' : '') + '</div>';
      }).join('') : '<div class="empty">Aucun rendez-vous à venir.</div>';
      el.querySelectorAll('[data-in]').forEach(function (b) { b.onclick = function () { var x = l.filter(function (y) { return y.id === b.dataset.in; })[0]; newRepair({ plate: x.plate, clientName: x.clientName, phone: x.phone, motif: x.motif, rdvId: x.id }); }; });
      el.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { a.db.collection('appointments').doc(b.dataset.x).update({ status: 'annule' }); }; });
    }, function () { document.getElementById('vL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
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
          a.db.collection('appointments').add({ date: el.querySelector('#dD').value, time: el.querySelector('#dH').value, clientName: c, phone: el.querySelector('#dT').value.trim(), plate: el.querySelector('#dP').value.trim().toUpperCase(), motif: el.querySelector('#dM').value.trim(), status: 'prevu', by: a.S.email, createdAt: Date.now() })
            .then(function () { a.log('atelier', a.myName() + ' a pris un rendez-vous pour ' + c); close(); a.toast('Rendez-vous enregistré'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
})();
