/* Gestion SU — module Modifier une facture (gérant, ou la personne à qui il a donné « Modifier les factures » dans Équipe).
   On peut changer : le client (nom, téléphone, véhicule), les articles (ajouter, enlever, quantité, prix), la date, la société,
   le mode de paiement, et les paiements notés ensuite. Tout le reste suit tout seul (dettes, comptes d'argent, tableau de bord),
   car ces pages se calculent à partir des factures et des paiements.
   Le stock suit aussi : chaque article changé fait un mouvement « correction » (les mouvements ne s'effacent jamais).
   Chaque modification est gardée dans la facture (champ « edits » : qui, quand, avant → après) et dans le Journal. */
(function () {
  'use strict';
  function A() { return window.SU; }
  var PAYN = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', cheque: 'Chèque', virement: 'Virement', credit: 'À crédit' };
  function can() { var a = A(); return !!a && (a.S.owner || (a.hasPerm && (a.hasPerm('factures') || a.hasPerm('patron')))); }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : 0; }
  function r3(n) { return Math.round(n * 1000) / 1000; }
  var PRODS = null;
  function products() {
    if (PRODS) return Promise.resolve(PRODS);
    return new Promise(function (ok) {
      var D = window.SU_DATA; if (!D || !D.products) return ok([]);
      var un = D.products.onSnapshot(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; if (!x.hasVariants) l.push(x); }); PRODS = l; try { un(); } catch (e) {} ok(l); }, function () { ok([]); });
    });
  }

  /* s : la facture (document « sales » avec son id). */
  function editSale(s, after) {
    var a = A(), esc = a.esc, db = a.db; if (!can()) return a.toast('Seul le gérant (ou une personne de confiance) peut modifier une facture');
    if (!s || !s.id) return; if (s.status === 'annulee') return a.toast('Facture annulée : elle ne se modifie plus');
    var cl = s.client || {}, veh = s.vehicle || {};
    var items = (s.items || []).map(function (i) { return Object.assign({}, i); });
    db.collection('payments').where('saleId', '==', s.id).get().then(function (q) {
      var pays = []; q.forEach(function (d) { var p = d.data(); p.id = d.id; pays.push(p); });
      var dayOfP = function (p) { var t = p.at && p.at.toDate ? p.at.toDate() : p.at ? new Date(p.at) : null; return t ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(t) : ''; };
      a.sheet('<h2>Modifier la facture ' + esc(s.no || '') + '</h2><div class="small muted">Tout ce qui change est gardé dans la facture et dans le Journal (qui, quand, avant → après).</div>' +
        '<div class="label">Client</div><div class="grid2f"><label class="field"><span>Nom</span><input class="input" id="eCn" maxlength="80" value="' + esc(cl.name || '') + '"></label><label class="field"><span>Téléphone</span><input class="input" id="eCp" inputmode="tel" maxlength="25" value="' + esc(cl.phone || '') + '"></label></div>' +
        '<div class="grid2f"><label class="field"><span>Véhicule (plaque)</span><input class="input" id="eVp" maxlength="15" style="text-transform:uppercase" value="' + esc(veh.plate || '') + '"></label><label class="field"><span>Modèle</span><input class="input" id="eVm" maxlength="60" value="' + esc([veh.brand, veh.model].filter(Boolean).join(' ')) + '"></label></div>' +
        '<div class="label">Date et société</div><div class="grid2f"><label class="field"><span>Date de la facture</span><input class="input" id="eD" type="date" value="' + esc(/^\d{4}-\d{2}-\d{2}$/.test(s.day || '') && s.day !== '0000-00-00' ? s.day : '') + '"></label>' +
        '<label class="field"><span>Société</span><select class="input" id="eCo"><option value="SA"' + (s.company !== 'SUNUS' ? ' selected' : '') + '>Saloum Auto (SA)</option><option value="SUNUS"' + (s.company === 'SUNUS' ? ' selected' : '') + '>SUNS Groupe (SUNUS)</option></select></label></div>' +
        '<div class="label">Articles</div><div class="card list" id="eL"></div><label class="search" style="margin-top:6px">' + a.I.search + '<input id="eQ" type="search" autocomplete="off" placeholder="Ajouter une pièce ou un service"></label><div class="card list" id="eR" hidden></div>' +
        '<div class="card list" id="eT" style="margin-top:8px"></div>' +
        '<div class="label">Paiement</div><div class="grid2f"><label class="field"><span>Mode</span><select class="input" id="eP">' + Object.keys(PAYN).map(function (k) { return '<option value="' + k + '"' + (s.pay === k ? ' selected' : '') + '>' + PAYN[k] + '</option>'; }).join('') + (PAYN[s.pay] ? '' : '<option value="' + esc(s.pay || '') + '" selected>' + esc(s.pay || '') + '</option>') + '</select></label>' +
        '<label class="field" id="ePdW"><span>Payé le jour de la vente (F)</span><input class="input" id="ePd" type="number" inputmode="numeric" min="0" value="' + Math.round(+s.paid || 0) + '"></label></div>' +
        (pays.length ? '<div class="label">Paiements notés ensuite <span class="muted small">' + pays.length + '</span></div><div class="card list">' + pays.map(function (p, i) {
          return '<div class="item" style="flex-wrap:wrap;gap:6px"><input class="input" data-pa="' + i + '" type="number" inputmode="numeric" min="0" value="' + Math.round(+p.amount || 0) + '" style="width:120px"><select class="input" data-pm="' + i + '" style="width:auto">' + ['especes', 'wave', 'om', 'cheque', 'virement'].map(function (k) { return '<option value="' + k + '"' + (p.mode === k ? ' selected' : '') + '>' + PAYN[k] + '</option>'; }).join('') + '</select><input class="input" data-pd="' + i + '" type="date" value="' + esc(dayOfP(p)) + '" style="width:auto"><span class="small muted grow">mettre 0 pour l\'annuler</span></div>';
        }).join('') + '</div>' : '') +
        '<label class="field"><span>Pourquoi cette modification ? *</span><input class="input" id="eW" maxlength="200" placeholder="ex. erreur de prix, mauvais client…"></label>' +
        '<button class="btn full" id="eOk">Enregistrer les modifications</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, busy = false;
          var total = function () { return Math.round(items.reduce(function (t, i) { return t + num(i.qty) * num(i.price); }, 0)); };
          var co = function () { var c = $('eCo').value, act = window.SU_ACT_OF ? window.SU_ACT_OF(items) : '', C = (window.SU_COS ? window.SU_COS() : {})[c] || {}; var rate = act === 'agro' ? 0 : (c === 'SUNUS' ? (C.tva != null ? +C.tva : 18) : 0), ht = total(), tva = Math.round(ht * rate / 100); return { co: c, rate: rate, ht: ht, tva: tva, ttc: ht + tva, act: act }; };
          var drawT = function () { var K = co(); $('eT').innerHTML = (K.rate ? '<div class="item"><span class="grow muted">Hors taxe</span><span>' + a.fmt(K.ht) + ' F</span></div><div class="item"><span class="grow muted">TVA ' + K.rate + ' %</span><span>' + a.fmt(K.tva) + ' F</span></div>' : '') + '<div class="item"><b class="grow">Nouveau total</b><b style="font-size:18px">' + a.fmt(K.ttc) + ' F</b></div>' + (K.ttc !== Math.round(+s.total || 0) ? '<div class="item"><span class="grow small muted">Avant</span><span class="small muted">' + a.fmt(Math.round(+s.total || 0)) + ' F</span></div>' : ''); };
          var drawL = function () {
            $('eL').innerHTML = items.length ? items.map(function (i, k) { return '<div class="item" style="flex-wrap:wrap;gap:6px"><span class="grow" style="min-width:150px">' + esc(i.name || '') + (i.ref ? '<div class="small muted">' + esc(i.ref) + '</div>' : '') + '</span><input class="input" data-q="' + k + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(String(i.qty)) + '" style="width:80px" aria-label="Quantité"><span class="muted">×</span><input class="input" data-pr="' + k + '" type="number" inputmode="numeric" min="0" value="' + Math.round(num(i.price)) + '" style="width:110px" aria-label="Prix"><button type="button" class="x-btn" data-rm="' + k + '" aria-label="Enlever cette ligne">✕</button></div>'; }).join('') : '<div class="empty small">Aucun article.</div>';
            $('eL').querySelectorAll('[data-q]').forEach(function (x) { x.oninput = function () { items[+x.dataset.q].qty = num(x.value); drawT(); }; });
            $('eL').querySelectorAll('[data-pr]').forEach(function (x) { x.oninput = function () { items[+x.dataset.pr].price = Math.round(num(x.value)); drawT(); }; });
            $('eL').querySelectorAll('[data-rm]').forEach(function (x) { x.onclick = function () { items.splice(+x.dataset.rm, 1); drawL(); }; });
            drawT();
          };
          drawL(); $('eCo').onchange = drawT;
          var payV = function () { $('ePdW').hidden = $('eP').value !== 'credit'; }; payV(); $('eP').onchange = payV;
          /* Ajouter une pièce du stock, ou une ligne libre (service). */
          $('eQ').oninput = function () {
            var q = this.value.trim().toLowerCase(), box = $('eR'); if (q.length < 2) { box.hidden = true; return; }
            products().then(function (P) {
              var hit = P.filter(function (p) { return [p.name, p.ref, p.barcode].join(' ').toLowerCase().indexOf(q) >= 0; }).slice(0, 8);
              box.hidden = false;
              box.innerHTML = hit.map(function (p, i) { return '<button type="button" class="item" data-h="' + i + '" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><span class="grow">' + esc(p.name || '') + '<div class="small muted">' + esc(p.ref || '') + '</div></span><b>' + a.fmt(p.promo || p.price || 0) + ' F</b></button>'; }).join('') +
                '<button type="button" class="item" data-free="1" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><span class="grow">➕ « ' + esc($('eQ').value.trim()) + ' »<div class="small muted">Ligne libre (service, main d\'œuvre…) : sans stock</div></span></button>';
              box.querySelectorAll('[data-h]').forEach(function (b) { b.onclick = function () { var p = hit[+b.dataset.h]; items.push({ pid: p.id, name: p.name || '', ref: p.ref || '', qty: 1, price: Math.round(+(p.promo || p.price) || 0), cat: p.cat || '', unit: p.unit || '', kind: 'piece' }); $('eQ').value = ''; box.hidden = true; drawL(); }; });
              box.querySelector('[data-free]').onclick = function () { items.push({ pid: '', name: $('eQ').value.trim().slice(0, 120), qty: 1, price: 0, cat: '', kind: 'mo' }); $('eQ').value = ''; box.hidden = true; drawL(); };
            });
          };
          $('eOk').onclick = function () {
            var why = $('eW').value.trim(); if (why.length < 3) return a.toast('Écrivez pourquoi vous modifiez la facture');
            if (!items.length) return a.toast('Une facture doit garder au moins un article. Pour tout retirer, annulez la facture.');
            if (items.some(function (i) { return !(num(i.qty) > 0); })) return a.toast('Chaque article doit avoir une quantité');
            if (!$('eD').value) return a.toast('Choisissez la date de la facture');
            if (busy) return; busy = true; var btn = this; btn.disabled = true;
            var K = co(), pay = $('eP').value, ck = window.SU_CLIENTS ? window.SU_CLIENTS.keyOf($('eCp').value) : '';
            var up = { items: items.map(function (i) { var x = Object.assign({}, i, { qty: r3(num(i.qty)), price: Math.round(num(i.price)) }); return x; }), total: K.ttc, company: K.co, act: K.act || s.act || '', day: $('eD').value, pay: pay,
              client: { name: $('eCn').value.trim().slice(0, 80), phone: $('eCp').value.trim().slice(0, 25) }, editedAt: Date.now(), editedBy: a.S.email };
            /* Le détail hors taxe / TVA (et pièces / main d'œuvre pour l'atelier) est recalculé, jamais perdu. */
            if (s.sub || K.rate) { up.sub = Object.assign({}, s.sub || {}, { ht: K.ht, tva: K.tva, rate: K.rate });
              if (s.sub && ('parts' in s.sub || 'mo' in s.sub)) { var mo = Math.round(up.items.filter(function (i) { return i.kind === 'mo' || i.unit === 'service'; }).reduce(function (t, i) { return t + i.qty * i.price; }, 0)); up.sub.mo = mo; up.sub.parts = K.ht - mo; } }
            up.clientKey = ck.length >= 11 ? ck : firebase.firestore.FieldValue.delete();
            var vp = $('eVp').value.trim().toUpperCase(); if (vp || s.vehicle) up.vehicle = vp ? Object.assign({}, veh, { plate: vp, model: $('eVm').value.trim() || veh.model || '' }) : firebase.firestore.FieldValue.delete();
            if (pay === 'credit') { var pd = Math.max(0, Math.min(K.ttc, Math.round(num($('ePd').value)))); up.paid = pd; up.due = K.ttc - pd; }
            else { if (s.pay === 'credit') { up.paid = firebase.firestore.FieldValue.delete(); up.due = firebase.firestore.FieldValue.delete(); } up.received = Math.max(+s.received || 0, K.ttc); up.change = Math.max(0, up.received - K.ttc); }
            var before = { total: Math.round(+s.total || 0), n: (s.items || []).length, client: cl.name || '', day: s.day || '', pay: s.pay || '', company: s.company || 'SA' };
            up.edits = firebase.firestore.FieldValue.arrayUnion({ at: Date.now(), by: a.S.email, byName: a.myName(), why: why, before: before, after: { total: K.ttc, n: items.length, client: up.client.name, day: up.day, pay: pay, company: K.co } });
            /* Stock : différence par pièce (nouvelle quantité − ancienne), au lieu de la vente. */
            var site = s.site || 'Cité Keur Gorgui', d = {};
            (s.items || []).forEach(function (i) { if (i.pid) d[i.pid] = (d[i.pid] || 0) - num(i.qty); });
            up.items.forEach(function (i) { if (i.pid) d[i.pid] = (d[i.pid] || 0) + num(i.qty); });
            var pids = Object.keys(d).filter(function (k) { return Math.abs(d[k]) > 1e-9; }), nameOf = function (pid) { var x = up.items.concat(s.items || []).filter(function (i) { return i.pid === pid; })[0]; return (x && x.name) || ''; };
            var sref = db.collection('sales').doc(s.id);
            db.runTransaction(function (tx) {
              var refs = pids.map(function (p) { return db.collection('products').doc(p); });
              return Promise.all(refs.map(function (r) { return tx.get(r); })).then(function (docs) {
                docs.forEach(function (doc, i) {
                  if (!doc.exists) return; var p = doc.data(), stock = Object.assign({}, p.stock || {}); if (typeof stock[site] !== 'number' && typeof p.qty !== 'number') return;
                  var after = r3((+stock[site] || 0) - d[pids[i]]); stock[site] = after;
                  var tot = Object.keys(stock).reduce(function (t, k) { return t + (+stock[k] || 0); }, 0);
                  tx.update(refs[i], { stock: stock, qty: tot, inStock: tot > 0, updatedAt: Date.now(), updatedBy: a.S.tag });
                  tx.set(db.collection('stockMoves').doc(), { productId: pids[i], name: nameOf(pids[i]).slice(0, 120), site: site, type: 'correction', delta: -d[pids[i]], after: after, reason: 'Facture ' + (s.no || '') + ' modifiée : ' + why.slice(0, 80), doc: s.no || '', by: a.S.email, byName: a.myName(), at: a.TS() });
                });
                tx.update(sref, up);
                /* Paiements notés ensuite : montant, mode, date. */
                pays.forEach(function (p, i) {
                  var am = Math.max(0, Math.round(num((el.querySelector('[data-pa="' + i + '"]') || {}).value))), md = (el.querySelector('[data-pm="' + i + '"]') || {}).value || p.mode, dd = (el.querySelector('[data-pd="' + i + '"]') || {}).value;
                  if (am === Math.round(+p.amount || 0) && md === p.mode && dd === dayOfP(p)) return;
                  var pu = { amount: am, mode: md, editedAt: Date.now(), editedBy: a.S.email, edits: firebase.firestore.FieldValue.arrayUnion({ at: Date.now(), byName: a.myName(), why: why, before: { amount: Math.round(+p.amount || 0), mode: p.mode, day: dayOfP(p) } }) };
                  if (dd && dd !== dayOfP(p)) pu.at = firebase.firestore.Timestamp.fromDate(new Date(dd + 'T12:00:00Z'));
                  tx.update(db.collection('payments').doc(p.id), pu);
                });
              });
            }).then(function () {
              a.log('vente', a.myName() + ' a modifié la facture ' + (s.no || '') + ' : ' + a.fmt(before.total) + ' F → ' + a.fmt(K.ttc) + ' F · ' + why);
              if (ck.length >= 11 && up.client.name && window.SU_SAVECLIENT) window.SU_SAVECLIENT(db, ck, { name: up.client.name, phone: up.client.phone });
              a.toast('Facture modifiée'); close(); if (after) after();
            }).catch(function (e) { busy = false; btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
          };
        });
    }).catch(function (e) { a.toast('Lecture impossible (' + (e.code || 'erreur') + ')'); });
  }
  window.SU_FACTEDIT = { can: can, editSale: editSale };
})();
