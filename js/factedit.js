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
  /* Le responsable agro (et le chef d'entreprise « lecture + agro ») modifie les ventes de Saloum Agro, et seulement elles (demande du propriétaire, 08/12/2026). */
  function canSale(s) { var a = A(); return can() || (!!a && !!s && s.act === 'agro' && (a.S.agroRw || (a.S.staff && a.S.staff.role === 'agro'))); }
  function agroQ(a, q, s) { return (s && s.act === 'agro' && !a.S.owner && !a.S.ro && !a.can(['comptable'])) ? q.where('act', '==', 'agro') : q; } /* la base ne laisse lire à l'agro que les paiements agro */
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : 0; }
  function r3(n) { return Math.round(n * 1000) / 1000; }
  /* Une valeur spéciale de la base (« effacer ce champ », « ajouter à la liste ») : elle ne se recopie pas telle quelle dans la facture gardée en mémoire. */
  function isFV(v) { var FV = window.firebase && firebase.firestore && firebase.firestore.FieldValue; return !!v && typeof v === 'object' && !Array.isArray(v) && ((!!FV && v instanceof FV) || (typeof v.isEqual === 'function' && Object.getPrototypeOf(v) !== Object.prototype)); }
  /* La base refuse les valeurs vides (undefined) : on les enlève avant d'écrire. */
  function clean(o) { if (Array.isArray(o)) return o.map(clean); if (o && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype) { var x = {}; Object.keys(o).forEach(function (k) { if (o[k] !== undefined) x[k] = clean(o[k]); }); return x; } return o; }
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
    var a = A(), esc = a.esc, db = a.db; if (!canSale(s)) return a.toast('Seul le gérant (ou une personne de confiance) peut modifier une facture');
    if (!s || !s.id) return; if (s.status === 'annulee') return a.toast('Facture annulée : elle ne se modifie plus');
    var cl = s.client || {}, veh = s.vehicle || {};
    var items = (s.items || []).map(function (i) { return Object.assign({}, i); });
    agroQ(a, db.collection('payments').where('saleId', '==', s.id), s).get().then(function (q) {
      var pays = []; q.forEach(function (d) { var p = d.data(); if (p.rend) return; /* avoir rendu en argent (v995) : pas un paiement de la facture */ p.id = d.id; pays.push(p); });
      var dayOfP = function (p) { var t = p.at && p.at.toDate ? p.at.toDate() : p.at ? new Date(p.at) : null; return t ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(t) : ''; };
      a.sheet('<h2>Modifier la facture ' + esc(s.no || '') + '</h2><div class="small muted">Tout ce qui change est gardé dans la facture et dans le Journal (qui, quand, avant → après).</div>' +
        '<div class="label">Client</div><div class="grid2f"><label class="field"><span>Nom</span><input class="input" id="eCn" maxlength="80" value="' + esc(cl.name || '') + '"></label><label class="field"><span>Téléphone</span><input class="input" id="eCp" inputmode="tel" maxlength="25" value="' + esc(cl.phone || '') + '"></label></div><div id="eTw" hidden></div>' +
        '<div class="grid2f"><label class="field"><span>Véhicule (plaque)</span><input class="input" id="eVp" maxlength="15" style="text-transform:uppercase" value="' + esc(veh.plate || '') + '"></label><label class="field"><span>Modèle</span><input class="input" id="eVm" maxlength="60" value="' + esc([veh.brand, veh.model].filter(Boolean).join(' ')) + '"></label></div>' +
        '<div class="label">Date et société</div><div class="grid2f"><label class="field"><span>Date de la facture</span><input class="input" id="eD" type="date" value="' + esc(/^\d{4}-\d{2}-\d{2}$/.test(s.day || '') && s.day !== '0000-00-00' ? s.day : '') + '"></label>' +
        '<label class="field"><span>Société</span><select class="input" id="eCo"><option value="SA"' + (s.company !== 'SUNUS' ? ' selected' : '') + '>Saloum Auto (SA)</option><option value="SUNUS"' + (s.company === 'SUNUS' ? ' selected' : '') + '>Saloum Univers Services Groupe (SUNUS)</option></select></label></div>' +
        '<div class="label">Articles</div><div class="card list" id="eL"></div><label class="search" style="margin-top:6px">' + a.I.search + '<input id="eQ" type="search" autocomplete="off" placeholder="Ajouter une pièce ou un service"></label><div class="card list" id="eR" hidden></div>' +
        /* Remise sur la facture (demande du propriétaire, 12/12/2026) : gardée quand on modifie, et modifiable. */
        '<label class="field" style="margin-top:8px"><span>Remise sur la facture (F)</span><input class="input" id="eRm" type="number" inputmode="numeric" min="0" value="' + (Math.round(+s.discount || 0) || '') + '" placeholder="0"></label>' +
        '<div class="card list" id="eT" style="margin-top:8px"></div><div class="card" id="eUp" style="margin-top:8px;border:2px solid #d9635f" hidden></div>' +
        '<div class="label">Paiement</div><div class="grid2f"><label class="field"><span>Mode</span><select class="input" id="eP">' + Object.keys(PAYN).map(function (k) { return '<option value="' + k + '"' + (s.pay === k ? ' selected' : '') + '>' + PAYN[k] + '</option>'; }).join('') + (PAYN[s.pay] ? '' : '<option value="' + esc(s.pay || '') + '" selected>' + esc(s.pay || '') + '</option>') + '</select></label>' +
        '<label class="field" id="ePdW"><span>Payé le jour de la vente (F)</span><input class="input" id="ePd" type="number" inputmode="numeric" min="0" value="' + Math.round(+s.paid || 0) + '"></label></div>' +
        (pays.length ? '<div class="label">Paiements notés ensuite <span class="muted small">' + pays.length + '</span></div><div class="card list">' + pays.map(function (p, i) {
          return '<div class="item" style="flex-wrap:wrap;gap:6px"><input class="input" data-pa="' + i + '" type="number" inputmode="numeric" min="0" value="' + Math.round(+p.amount || 0) + '" style="width:120px"><select class="input" data-pm="' + i + '" style="width:auto">' + ['especes', 'wave', 'om', 'cheque', 'virement', 'echange'].map(function (k) { return '<option value="' + k + '"' + (p.mode === k ? ' selected' : '') + '>' + (PAYN[k] || 'Échange') + '</option>'; }).join('') + '</select><input class="input" data-pd="' + i + '" type="date" value="' + esc(dayOfP(p)) + '" style="width:auto"><span class="small muted grow">mettre 0 pour l\'annuler</span></div>';
        }).join('') + '</div>' : '') +
        '<label class="field"><span>Pourquoi cette modification ? *</span><input class="input" id="eW" maxlength="200" placeholder="ex. erreur de prix, mauvais client…"></label>' +
        '<button class="btn full" id="eOk">Enregistrer les modifications</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, busy = false;
          var total = function () { return Math.round(items.reduce(function (t, i) { return t + num(i.qty) * num(i.price); }, 0)); };
          var discv = function () { return Math.min(total(), Math.max(0, Math.round(num($('eRm').value)))); };
          var co = function () { var c = $('eCo').value, act = window.SU_ACT_OF ? window.SU_ACT_OF(items) : '', C = (window.SU_COS ? window.SU_COS() : {})[c] || {}; var rate = act === 'agro' ? 0 : (c === 'SUNUS' ? (C.tva != null ? +C.tva : 18) : 0), ht = total() - discv(), tva = Math.round(ht * rate / 100); return { co: c, rate: rate, ht: ht, tva: tva, ttc: ht + tva, act: act }; };
          var isMo = function (i) { return i.kind === 'mo' || i.kind === 'diag' || i.unit === 'service'; };
          var part = function (mo) { return Math.round(items.filter(function (i) { return isMo(i) === mo; }).reduce(function (t, i) { return t + num(i.qty) * num(i.price); }, 0)); };
          var drawT = function () { var K = co(), lm = $('eL').querySelector('.card-h .small'); if (lm) lm.textContent = a.fmt(part(true)) + ' F'; $('eT').innerHTML = (part(true) ? '<div class="item"><span class="grow muted">Pièces</span><span>' + a.fmt(part(false)) + ' F</span></div><div class="item"><span class="grow muted">Main d\'œuvre</span><span>' + a.fmt(part(true)) + ' F</span></div>' : '') + (discv() ? '<div class="item"><span class="grow muted">Remise</span><span>− ' + a.fmt(discv()) + ' F</span></div>' : '') + (K.rate ? '<div class="item"><span class="grow muted">Hors taxe</span><span>' + a.fmt(K.ht) + ' F</span></div><div class="item"><span class="grow muted">TVA ' + K.rate + ' %</span><span>' + a.fmt(K.tva) + ' F</span></div>' : '') + '<div class="item"><b class="grow">Nouveau total</b><b style="font-size:18px">' + a.fmt(K.ttc) + ' F</b></div>' + (K.ttc !== Math.round(+s.total || 0) ? '<div class="item"><span class="grow small muted">Avant</span><span class="small muted">' + a.fmt(Math.round(+s.total || 0)) + ' F</span></div>' : ''); if (drawUp) drawUp(); };
          /* Facture déjà payée dont le total monte (le client revient ajouter des produits) : le logiciel ne décide jamais tout seul que le supplément
             est payé (signalé par le gérant, 05/12/2026). On le demande, et sans réponse rien ne s'enregistre. */
          var T0 = Math.round(+s.total || 0), upPaid = '';
          var needUp = function () { return s.pay !== 'credit' && $('eP').value !== 'credit' && co().ttc > T0; };
          var drawUp = function () {
            var box = $('eUp'), d = co().ttc - T0; if (!needUp()) { box.hidden = true; return; } box.hidden = false;
            box.innerHTML = '<div class="card-h">Le total monte de ' + a.fmt(d) + ' F</div><div style="padding:0 12px 12px"><div>Le client a déjà payé <b>' + a.fmt(T0) + ' F</b>. A-t-il payé aussi ces <b>' + a.fmt(d) + ' F</b> ?</div>' +
              '<div class="grid2f" style="margin-top:8px"><button type="button" class="btn' + (upPaid === 'oui' ? '' : ' ghost') + '" data-up="oui">Oui, il a payé</button><button type="button" class="btn' + (upPaid === 'non' ? '' : ' ghost') + '" data-up="non">Non, pas encore</button></div>' +
              (upPaid === 'non' ? '<div class="small" style="margin-top:8px"><b>Reste à payer : ' + a.fmt(d) + ' F.</b> Les ' + a.fmt(T0) + ' F déjà payés (' + esc(PAYN[s.pay] || s.pay || '') + ') sont gardés. Le reste s\'ajoute à ce que le client doit.</div>' : upPaid === 'oui' ? '<div class="small muted" style="margin-top:8px">La facture reste payée en entier : ' + a.fmt(co().ttc) + ' F.</div>' : '<div class="small muted" style="margin-top:8px">Choisissez une réponse pour pouvoir enregistrer.</div>') + '</div>';
          };
          $('eUp').onclick = function (e) { var b = e.target.closest('[data-up]'); if (!b) return; upPaid = b.dataset.up; drawUp(); };
          var drawL = function () {
            /* Les pièces, puis la main d'œuvre (demande du propriétaire, 06/12/2026) : le texte, la quantité et le prix de chaque main d'œuvre se changent,
               on en ajoute ou on en retire, et les totaux (pièces, main d'œuvre, TVA, total, comptes d'argent) suivent. */
            var row = function (i, k) { var mo = isMo(i); return '<div class="item ln-row">' + (mo ? '<input class="input grow" data-nm="' + k + '" maxlength="120" value="' + esc(i.name || '') + '" placeholder="Quel travail ?" style="min-width:150px" aria-label="Main d\'œuvre">' : '<span class="grow" style="min-width:150px">' + esc(i.name || '') + (i.ref ? '<div class="small muted">' + esc(i.ref) + '</div>' : '') + '</span>') + '<input class="input" data-q="' + k + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(String(i.qty)) + '" style="width:80px" aria-label="Quantité"><span class="muted">×</span><input class="input" data-pr="' + k + '" type="number" inputmode="numeric" min="0" value="' + Math.round(num(i.price)) + '" style="width:110px" aria-label="Prix"><button type="button" class="x-btn" data-rm="' + k + '" aria-label="Enlever cette ligne">✕</button><div style="flex-basis:100%">' + a.warBtn(i.warranty, 'data-wa="' + k + '"') + '</div></div>'; };
            var P = [], L = []; items.forEach(function (i, k) { (isMo(i) ? L : P).push(row(i, k)); });
            $('eL').innerHTML = (P.length ? P.join('') : '<div class="empty small">Aucune pièce.</div>') + '<div class="card-h" style="margin-top:4px">Main d\'œuvre' + (L.length ? ' <span class="small muted">' + a.fmt(part(true)) + ' F</span>' : '') + '</div>' + L.join('') + '<div class="item"><button type="button" class="btn sm ghost" id="eAddMo">Ajouter de la main d\'œuvre</button></div>';
            $('eAddMo').onclick = function () { items.push({ pid: '', name: '', ref: '', qty: 1, price: 0, cat: '', unit: 'service', kind: 'mo' }); drawL(); var n = $('eL').querySelectorAll('[data-nm]'); if (n.length) n[n.length - 1].focus(); };
            $('eL').querySelectorAll('[data-nm]').forEach(function (x) { x.oninput = function () { items[+x.dataset.nm].name = x.value.slice(0, 120); }; });
            $('eL').querySelectorAll('[data-q]').forEach(function (x) { x.oninput = function () { items[+x.dataset.q].qty = num(x.value); drawT(); }; });
            $('eL').querySelectorAll('[data-pr]').forEach(function (x) { x.oninput = function () { items[+x.dataset.pr].price = Math.round(num(x.value)); drawT(); }; });
            $('eL').querySelectorAll('[data-rm]').forEach(function (x) { x.onclick = function () { items.splice(+x.dataset.rm, 1); drawL(); }; });
            $('eL').querySelectorAll('[data-wa]').forEach(function (x) { x.onclick = function () { var it = items[+x.dataset.wa]; a.warSheet(it.warranty || '', function (v) { it.warranty = v; drawL(); }); }; });
            drawT();
          };
          drawL(); $('eCo').onchange = drawT; $('eRm').oninput = drawT;
          /* Client garagiste : sa remise habituelle sur chaque pièce ajoutée (12/12/2026), comme à la caisse. */
          var remAdd = function (it, p) { var C0 = window.SU_CLIENTS, k0 = s.clientKey || $('eCp').value; if (!C0 || !C0.remPrice || !k0) return; C0.remPrice(k0, p, it.price).then(function (x) { if (x.price < it.price && items.indexOf(it) >= 0) { var b0 = it.price; it.price = x.price; drawL(); C0.remToast(x, it.name, b0); } else if (x.ask) C0.remToast(x); }); };
          var payV = function () { $('ePdW').hidden = $('eP').value !== 'credit'; drawUp(); }; payV(); $('eP').onchange = payV;
          /* Ajouter une pièce du stock, ou une ligne libre (service). */
          if (window.SU_STOCK && window.SU_STOCK.addBtn) window.SU_STOCK.addBtn($('eQ'), function (np) { var it = { pid: np.id, name: np.name || '', ref: np.ref || '', qty: 1, price: Math.round(+(np.promo || np.price) || 0), cat: np.cat || '', unit: np.unit || '', kind: 'piece', warranty: np.warranty || '' }; items.push(it); $('eQ').value = ''; $('eR').hidden = true; drawL(); remAdd(it, np); }, function () { return { agro: s.act === 'agro' }; });
          $('eQ').oninput = function () {
            var q = $('eQ').value.trim().toLowerCase(), box = $('eR'); if (q.length < 2) { box.hidden = true; return; }
            products().then(function (P) {
              var pt = window.SU_CHERCHE.part(box, q, window.SU_CHERCHE(P, q), 12, function () { $('eQ').oninput(); }), hit = pt.l; /* le plus conforme d'abord (v1004) */
              box.hidden = false;
              box.innerHTML = hit.map(function (p, i) { return window.SU_STOCK.pickRow(p, 'data-h="' + i + '"'); }).join('') + pt.h +
                '<button type="button" class="pl-row" data-free="1"><span class="pl-m">➕ « ' + esc($('eQ').value.trim()) + ' »<div class="small muted">Ligne libre (service, main d\'œuvre…) : sans stock</div></span><span class="pl-cart"><span>+ Ajouter</span></span></button>';
              box.querySelectorAll('[data-h]').forEach(function (b) { b.onclick = function () { var p = hit[+b.dataset.h], it = { pid: p.id, name: p.name || '', ref: p.ref || '', qty: 1, price: Math.round(+(p.promo || p.price) || 0), cat: p.cat || '', unit: p.unit || '', kind: 'piece', warranty: p.warranty || '' }; items.push(it); $('eQ').value = ''; box.hidden = true; drawL(); remAdd(it, p); }; });
              box.querySelector('[data-free]').onclick = function () { items.push({ pid: '', name: $('eQ').value.trim().slice(0, 120), qty: 1, price: 0, cat: '', kind: 'mo' }); $('eQ').value = ''; box.hidden = true; drawL(); };
            });
          };
          /* Un autre numéro, déjà celui d'un autre client : « Est-ce le même client ? » (v995). Numéro inchangé : la facture garde sa fiche. */
          var CK = window.SU_CLIENTS || {}, own = function () { return CK.keyOf($('eCp').value) === CK.keyOf(cl.phone || ''); };
          var mixN = function () { return !!(own() && CK.mixed && s.clientKey && $('eCn').value.trim() !== (cl.name || '').trim() && CK.mixed(s.clientKey, $('eCn').value)); }; /* une entreprise à la place d'un particulier, ou l'inverse, au même numéro (v1005) */
          var TW = CK.twinWire ? CK.twinWire($('eTw'), { read: function () { return own() && !mixN() ? null : { name: $('eCn').value, phone: $('eCp').value, onlyNum: true, co: !!(CK.catOf && CK.catOf({ name: $('eCn').value }) === 'entreprise') }; }, use: function (c) { $('eCn').value = CK.personOf(c) || c.name || ''; $('eCp').value = c.phone || c.waPhone || $('eCp').value; TW.now(); } }) : null;
          if (TW) ['eCn', 'eCp'].forEach(function (i) { $(i).addEventListener('input', TW.see); });
          $('eOk').onclick = function () {
            var twq = TW ? TW.ok() : ''; if (twq) return a.toast(twq);
            var why = $('eW').value.trim(); if (why.length < 3) return a.toast('Écrivez pourquoi vous modifiez la facture');
            if (!items.length) return a.toast('Une facture doit garder au moins un article. Pour tout retirer, annulez la facture.');
            if (items.some(function (i) { return !(num(i.qty) > 0); })) return a.toast('Chaque article doit avoir une quantité');
            if (items.some(function (i) { return isMo(i) && !String(i.name || '').trim(); })) return a.toast('Écrivez le travail de chaque main d\'œuvre');
            if (!$('eD').value) return a.toast('Choisissez la date de la facture');
            /* Prix minimum (prix en gros, sinon plus que le prix d'achat) : seul Mandiaye descend plus bas. Seules les lignes au prix changé sont revues. */
            if (window.SU_STOCK && window.SU_STOCK.pxGate && window.SU_STOCK.pxGate(this, items.filter(function (i) { return !(s.items || []).some(function (o) { return o.pid === i.pid && num(o.price) === num(i.price); }); }))) return;
            var K = co(), pay = $('eP').value, ck = own() && s.clientKey && !(TW && mixN() && TW.key()) ? s.clientKey : (TW && TW.key()) || (CK.keyOf ? CK.keyOf($('eCp').value) : '');
            var rest = needUp() && upPaid === 'non', conv = 0; /* conv : ce qui était déjà payé et qu'on garde comme un paiement */
            if (needUp() && !upPaid) { $('eUp').scrollIntoView({ block: 'center' }); return a.toast('Dites d\'abord si le client a payé les ' + a.fmt(K.ttc - T0) + ' F en plus'); }
            if (rest && !(ck.length >= 11 && $('eCn').value.trim())) return a.toast('Pour laisser un reste à payer, écrivez le nom et le téléphone du client (en haut)');
            if (rest) pay = 'credit';
            if (busy) return; busy = true; var btn = this; btn.disabled = true;
            var up = { items: items.map(function (i) { var x = Object.assign({}, i, { qty: r3(num(i.qty)), price: Math.round(num(i.price)) }); return x; }), total: K.ttc, company: K.co, act: K.act || s.act || '', day: $('eD').value, pay: pay,
              client: { name: $('eCn').value.trim().slice(0, 80), phone: $('eCp').value.trim().slice(0, 25) }, editedAt: Date.now(), editedBy: a.S.email };
            /* Le détail hors taxe / TVA (et pièces / main d'œuvre pour l'atelier) est recalculé, jamais perdu. */
            if (s.sub || K.rate) { up.sub = Object.assign({}, s.sub || {}, { ht: K.ht, tva: K.tva, rate: K.rate });
              if ((s.sub && ('parts' in s.sub || 'mo' in s.sub)) || part(true)) { var mo = Math.round(up.items.filter(function (i) { return i.kind === 'mo' || i.kind === 'diag' || i.unit === 'service'; }).reduce(function (t, i) { return t + i.qty * i.price; }, 0)); up.sub.mo = mo; up.sub.parts = K.ht - mo; } }
            if (discv() > 0) up.discount = discv(); else if (s.discount) up.discount = firebase.firestore.FieldValue.delete();
            up.clientKey = ck.length >= 11 ? ck : firebase.firestore.FieldValue.delete();
            var vp = $('eVp').value.trim().toUpperCase(); if (vp || s.vehicle) up.vehicle = vp ? Object.assign({}, veh, { plate: vp, model: $('eVm').value.trim() || veh.model || '' }) : firebase.firestore.FieldValue.delete();
            if (rest) { conv = T0; up.paid = 0; up.due = K.ttc; up.received = firebase.firestore.FieldValue.delete(); up.change = firebase.firestore.FieldValue.delete(); }
            else if (pay === 'credit') { var pd = Math.max(0, Math.min(K.ttc, Math.round(num($('ePd').value))));
              /* Vente payée qui passe « à crédit » avec une somme déjà payée : la somme devient un vrai paiement, sinon aucune page ne la compterait. */
              if (s.pay !== 'credit' && pd > 0) { conv = pd; up.paid = 0; up.due = K.ttc; } else { up.paid = pd; up.due = K.ttc - pd; } }
            else { if (s.pay === 'credit') { up.paid = firebase.firestore.FieldValue.delete(); up.due = firebase.firestore.FieldValue.delete(); } up.received = Math.max(+s.received || 0, K.ttc); up.change = Math.max(0, up.received - K.ttc); }
            var before = { total: Math.round(+s.total || 0), n: (s.items || []).length, client: cl.name || '', day: s.day || '', pay: s.pay || '', company: s.company || 'SA' };
            var ed1 = { at: Date.now(), by: a.S.email, byName: a.myName(), why: why, before: before, after: { total: K.ttc, n: items.length, client: up.client.name, day: up.day, pay: pay, company: K.co } };
            if (window.SU_ACCT && window.SU_ACCT.parts) { before.x = window.SU_ACCT.parts(s); ed1.after.x = window.SU_ACCT.parts({ items: items, total: K.ttc, sub: { tva: K.tva } }); } /* main d'œuvre, diagnostic, TVA : pour ranger le supplément (v986) */
            up.edits = firebase.firestore.FieldValue.arrayUnion(ed1);
            /* Stock : différence par pièce (nouvelle quantité − ancienne), au lieu de la vente. */
            var site = s.site || 'Cité Keur Gorgui', d = {};
            (s.items || []).forEach(function (i) { if (i.pid) d[i.pid] = (d[i.pid] || 0) - num(i.qty); });
            up.items.forEach(function (i) { if (i.pid) d[i.pid] = (d[i.pid] || 0) + num(i.qty); });
            var pids = Object.keys(d).filter(function (k) { return !s.nostock && Math.abs(d[k]) > 1e-9; }), nameOf = function (pid) { var x = up.items.concat(s.items || []).filter(function (i) { return i.pid === pid; })[0]; return (x && x.name) || ''; };
            var sref = db.collection('sales').doc(s.id), pref = null;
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
                if (conv > 0) { pref = db.collection('payments').doc(); var actP = K.act || s.act || '', pdoc = { saleId: s.id, saleNo: s.no || '', clientName: up.client.name, amount: conv, mode: s.pay, acct: s.acct || (actP === 'agro' ? (window.SU_ACCT ? window.SU_ACCT.auto('agro') : 'acc-map') : (window.SU_ACCT ? window.SU_ACCT.auto('') : 'acc-sauto')), act: actP, by: a.S.email, byName: a.myName(), at: a.TS() }; if (ck.length >= 11) pdoc.clientKey = ck; tx.set(pref, pdoc); }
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
              a.log('vente', a.myName() + ' a modifié la facture ' + (s.no || '') + ' : ' + a.fmt(before.total) + ' F → ' + a.fmt(K.ttc) + ' F · ' + why + (conv > 0 ? ' · déjà payé ' + a.fmt(conv) + ' F, reste à payer ' + a.fmt(K.ttc - conv) + ' F' : ''));
              /* Le paiement gardé reste au jour de la vente (pas à aujourd'hui) dans les comptes d'argent. */
              if (pref) { var t0 = a.toDate ? a.toDate(s.at) : null, today = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); if (!t0 && /^\d{4}-\d{2}-\d{2}$/.test(s.day || '')) t0 = new Date(s.day + 'T12:00:00Z'); if (t0 && s.day !== today) pref.update({ at: firebase.firestore.Timestamp.fromDate(t0) }).catch(function () {}); }
              if (/^\d{11,15}(-[ep])?$/.test(ck) && up.client.name && window.SU_SAVECLIENT) window.SU_SAVECLIENT(db, ck, Object.assign({ name: up.client.name, phone: up.client.phone }, TW && ck !== s.clientKey && /-[ep]$/.test(ck) ? TW.extra() : {}), own() && up.client.name !== (cl.name || ''));
              /* Le nom corrigé ici suit le client partout (autres factures, réparations, devis, rendez-vous). */
              if (ck.length >= 11 && up.client.name && up.client.name !== (cl.name || '') && window.SU_CLIENTS && window.SU_CLIENTS.spread) window.SU_CLIENTS.spread(ck, up.client.name, '');
              /* La facture que la page garde en mémoire (liste, fiche) suit tout de suite ce qui vient d'être enregistré (le propriétaire, 16/12/2026 : « j'ai modifié la facture
                 pour ajouter le nom du client mais le logiciel ne le prend pas en compte », v830) : avant, la page gardait l'ancienne copie, et la facture rouverte (fiche, PDF)
                 montrait encore « Client au comptoir » ; une 2e modification repartait aussi de l'ancienne copie. Les pages qui listent des factures sont prévenues (su-facture). */
              Object.keys(up).forEach(function (k) { var v = up[k]; if (k === 'edits') return; if (isFV(v)) delete s[k]; else s[k] = v; });
              s.edits = (s.edits || []).concat([ed1]);
              try { window.dispatchEvent(new CustomEvent('su-facture', { detail: s })); } catch (e) {}
              /* Vendue par Awa et Fatima (v934) : leur commission suit la facture modifiée ; le relais annule l'ancienne dépense et refait la commission
                 sur les nouvelles lignes de papaya (jamais deux ; rien ne change si elle est la même). */
              if (s.vendeuse && s.vendeuse.id && s.id && window.SU_CLIENTS && SU_CLIENTS.waCall) { var vid = s.vendeuse.id; setTimeout(function () { SU_CLIENTS.waCall('/wa/vendeuse', { id: s.id, v: vid, name: a.myName() }).then(function (j) { if (j && !j.same) a.toast(j.msg || 'Commission refaite'); }, function (e) { a.toast('Commission d\'Awa et Fatima pas refaite (' + ((e && e.error) || 'réseau') + ') : notez la différence dans Dépenses.'); }); }, 1500); }
              a.toast(conv > 0 ? 'Facture modifiée : il reste ' + a.fmt(K.ttc - conv) + ' F à payer' : 'Facture modifiée'); close(); if (after) after(s);
            }).catch(function (e) { busy = false; btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
          };
        });
    }).catch(function (e) { a.toast('Lecture impossible (' + (e.code || 'erreur') + ')'); });
  }

  /* ---------- Factures de l'ancien logiciel ----------
     Une ancienne facture est rangée à plusieurs endroits ; la modification les corrige TOUS ensemble (une seule écriture) :
     1. l'archive du mois (ownerData/old-sales-AAAA-MM) et son index (nombre et total du mois) ;
     2. les chiffres par jour du tableau de bord (ownerData/legacy-AAAA, et legacy-wh pour les autres entrepôts) ;
     3. la copie « à crédit » (sales/saau-<Ref>) qui sert aux dettes des Clients et du tableau de bord ;
     4. l'historique du client (clients/<téléphone>.hist) ;
     5. le stock des pièces (produit sa-<code>), avec un mouvement « correction ».
     Ainsi la page Toutes les ventes, le tableau de bord, la page Clients et la fiche du client gardent le même chiffre. */
  var SITE_OF = { '3': 'SA BISNESS', '4': 'SA-MBOW-BABACAR' };
  var OLDPM = { especes: 'Cash', wave: 'WAVE', om: 'Orange Money', cheque: 'cheque', virement: 'bank transfer' };
  function frDay(k) { return k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4); }
  function rowTot(r) { return +r.GrandTotal || 0; }
  /* Ce qu'une facture ajoute aux chiffres de son jour. */
  function contrib(r, cost) {
    var tot = rowTot(r), c = 0, pd = {}, cu = {};
    (r.L || []).forEach(function (l) { var q = num(l.quantity), t = l.total != null ? num(l.total) : q * num(l.pu); if (l.code) { var x = pd[l.code] = pd[l.code] || [1, 0, 0]; x[1] += q; x[2] += t; c += q * (cost[l.code] || 0); } });
    cu[r.client_name || 'walk-in-customer'] = [1, tot];
    return { v: tot, f: 1, p: tot - c, c: c, dv: +r.due || 0, pd: pd, cu: cu };
  }
  /* Les pièces du tableau de bord sont rangées par le code du produit de l'ancien logiciel, qui n'est pas toujours celui de la ligne :
     on ne retire que ce qui existe, et le même jour on n'applique que la différence (une ligne inchangée ne bouge rien). */
  function applyDay(days, k, x, sg) {
    var d = days[k] = days[k] || {}; ['v', 'f', 'p', 'c', 'dv'].forEach(function (f) { d[f] = Math.round(((+d[f] || 0) + sg * x[f]) * 100) / 100; });
    ['pd', 'cu'].forEach(function (g) { d[g] = d[g] || {}; Object.keys(x[g]).forEach(function (n) { var dl = x[g][n].map(function (q) { return sg * q; }); if (!d[g][n] && dl.every(function (q) { return q <= 0; })) return; var v = (d[g][n] || dl.map(function () { return 0; })).map(function (a0, i) { return Math.round((a0 + dl[i]) * 1000) / 1000; }); if (v[0] > 0 || v[1] > 0) d[g][n] = v; else delete d[g][n]; }); });
  }
  function netOf(c1, c0) {
    var o = { v: c1.v - c0.v, f: c1.f - c0.f, p: c1.p - c0.p, c: c1.c - c0.c, dv: c1.dv - c0.dv, pd: {}, cu: {} };
    ['pd', 'cu'].forEach(function (g) { var ks = {}; Object.keys(c1[g]).concat(Object.keys(c0[g])).forEach(function (n) { ks[n] = 1; }); Object.keys(ks).forEach(function (n) { var a1 = c1[g][n] || [0, 0, 0], a0 = c0[g][n] || [0, 0, 0], dl = a1.map(function (q, i) { return q - (a0[i] || 0); }).slice(0, (c1[g][n] || c0[g][n]).length); if (dl.some(function (q) { return Math.abs(q) > 1e-9; })) o[g][n] = dl; }); });
    return o;
  }
  function payDay(days, k, method, amt) { if (!amt) return; var d = days[k] = days[k] || {}; d.pm = d.pm || {}; d.pm[method] = Math.round(((+d.pm[method] || 0) + amt) * 100) / 100; if (!(d.pm[method] > 0.01)) delete d.pm[method]; d.pr = (+d.pr || 0) + amt; }

  function editOld(r0, after) { /* after() : appelé quand la facture est modifiée */
    var a = A(), esc = a.esc, db = a.db, O = db.collection('ownerData'); if (!can()) return a.toast('Seul le gérant (ou une personne de confiance) peut modifier une facture');
    var ref = r0.Ref, ym0 = String(r0.date || '').slice(0, 7), C = window.SU_CLIENTS || {}, keyOf = C.keyOf || function (x) { return String(x || '').replace(/\D/g, ''); };
    a.toast('Ouverture de la facture ' + ref + '…');
    /* La copie à crédit en cours : deux factures ont une copie refaite le 03/12/2026 (« saau-<Ref>-0312 »), leur première copie est annulée (v1067). */
    var sid = 'saau-' + ref;
    db.collection('sales').doc(sid + '-0312').get().then(function (d) { if (d.exists && d.data().status !== 'annulee') sid += '-0312'; }, function () {}).then(function () {
      return Promise.all([O.doc('old-sales-' + ym0).get(), db.collection('sales').doc(sid).get(), db.collection('payments').where('saleId', '==', sid).get()]);
    }).then(function (res) {
      var raw = ((res[0].exists && res[0].data().list) || []).filter(function (x) { return x.Ref === ref; })[0]; if (!raw) return a.toast('Facture introuvable dans l\'archive');
      var sd = res[1].exists ? res[1].data() : null, pays = []; res[2].forEach(function (d) { var p = d.data(); p.id = d.id; pays.push(p); });
      /* Le total d'une ligne : celui de l'ancien logiciel (il compte les remises sur la ligne) tant que la quantité et le prix ne changent pas. */
      var lines = (raw.L || []).map(function (l) { var q = num(l.quantity), pu = Math.round(num(l.pu)); return { code: l.code || '', name: l.name || '', unit: l.unit || '', quantity: q, pu: pu, pid: l.pid || '', q0: q, pu0: pu, t0: l.total != null ? num(l.total) : null }; });
      var lineTot = function (l) { return l.t0 != null && l.quantity === l.q0 && l.pu === l.pu0 ? l.t0 : l.quantity * l.pu; };
      var day0 = String(raw.date || '').slice(0, 10), time0 = String(raw.date || '').slice(10);
      a.sheet('<h2>Modifier la facture ' + esc(ref) + '</h2><div class="small muted">La modification corrige ensemble : Toutes les ventes, le tableau de bord, les dettes des Clients, la fiche du client et le stock. L\'avant et l\'après sont gardés.</div>' +
        '<div class="label">Client</div><div class="grid2f"><label class="field"><span>Nom</span><input class="input" id="oCn" maxlength="80" value="' + esc(raw.client_name || '') + '"></label><label class="field"><span>Téléphone</span><input class="input" id="oCp" inputmode="tel" maxlength="25" value="' + esc(raw.client_tele || '') + '"></label></div>' +
        '<label class="field"><span>Date de la facture</span><input class="input" id="oD" type="date" value="' + esc(day0) + '"></label>' +
        '<div class="label">Articles</div><div class="card list" id="oL"></div><label class="search" style="margin-top:6px">' + a.I.search + '<input id="oQ" type="search" autocomplete="off" placeholder="Ajouter une pièce ou un service"></label><div class="card list" id="oR" hidden></div>' +
        '<div class="grid2f"><label class="field"><span>Remise (F)</span><input class="input" id="oDi" type="number" inputmode="numeric" min="0" value="' + Math.round(num(raw.discount)) + '"></label><label class="field"><span>Livraison (F)</span><input class="input" id="oSh" type="number" inputmode="numeric" min="0" value="' + Math.round(num(raw.shipping)) + '"></label></div>' +
        '<div class="card list" id="oT"></div>' +
        '<div class="label">Paiement</div><div class="grid2f"><label class="field"><span>Déjà payé (F)</span><input class="input" id="oPd" type="number" inputmode="numeric" min="0" value="' + Math.round(num(raw.paid_amount)) + '"></label>' +
        '<label class="field"><span>Mode (pour la différence)</span><select class="input" id="oPm">' + ['especes', 'wave', 'om', 'cheque', 'virement'].map(function (k) { return '<option value="' + k + '">' + PAYN[k] + '</option>'; }).join('') + '</select></label></div>' +
        (pays.length ? '<div class="label">Payé ensuite <span class="muted small">' + pays.length + '</span></div><div class="card list">' + pays.map(function (p, i) { return '<div class="item" style="flex-wrap:wrap;gap:6px"><input class="input" data-pa="' + i + '" type="number" inputmode="numeric" min="0" value="' + Math.round(+p.amount || 0) + '" style="width:120px"><select class="input" data-pm="' + i + '" style="width:auto">' + ['especes', 'wave', 'om', 'cheque', 'virement', 'echange'].map(function (k) { return '<option value="' + k + '"' + (p.mode === k ? ' selected' : '') + '>' + (PAYN[k] || 'Échange') + '</option>'; }).join('') + '</select><span class="small muted grow">mettre 0 pour l\'annuler</span></div>'; }).join('') + '</div>' : '') +
        '<label class="field"><span>Pourquoi cette modification ? *</span><input class="input" id="oW" maxlength="200" placeholder="ex. erreur de prix, mauvais client…"></label>' +
        '<button class="btn full" id="oOk2">Enregistrer les modifications</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, busy = false;
          var sum = function () { return Math.round(lines.reduce(function (t, l) { return t + lineTot(l); }, 0) - num($('oDi').value) + num($('oSh').value) + num(raw.TaxNet)); };
          var drawT = function () { var t = sum(), pd = Math.round(num($('oPd').value)); $('oT').innerHTML = '<div class="item"><b class="grow">Nouveau total</b><b style="font-size:18px">' + a.fmt(t) + ' F</b></div>' + (t !== Math.round(rowTot(raw)) ? '<div class="item"><span class="grow small muted">Avant</span><span class="small muted">' + a.fmt(Math.round(rowTot(raw))) + ' F</span></div>' : '') + '<div class="item"><span class="grow muted">Reste à payer</span><b' + (t - pd > 0 ? ' style="color:#c1502a"' : '') + '>' + a.fmt(t - pd) + ' F</b></div>'; };
          var drawL = function () {
            $('oL').innerHTML = lines.length ? lines.map(function (l, k) { return '<div class="item ln-row"><span class="grow">' + esc(l.name) + (l.code ? '<div class="small muted">' + esc(l.code) + '</div>' : '') + '</span><input class="input" data-q="' + k + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(String(l.quantity)) + '" style="width:80px" aria-label="Quantité"><span class="muted">×</span><input class="input" data-pr="' + k + '" type="number" inputmode="numeric" min="0" value="' + l.pu + '" style="width:110px" aria-label="Prix"><button type="button" class="x-btn" data-rm="' + k + '" aria-label="Enlever cette ligne">✕</button></div>'; }).join('') : '<div class="empty small">Aucun article.</div>';
            $('oL').querySelectorAll('[data-q]').forEach(function (x) { x.oninput = function () { lines[+x.dataset.q].quantity = num(x.value); drawT(); }; });
            $('oL').querySelectorAll('[data-pr]').forEach(function (x) { x.oninput = function () { lines[+x.dataset.pr].pu = Math.round(num(x.value)); drawT(); }; });
            $('oL').querySelectorAll('[data-rm]').forEach(function (x) { x.onclick = function () { lines.splice(+x.dataset.rm, 1); drawL(); }; });
            drawT();
          };
          drawL(); ['oDi', 'oSh', 'oPd'].forEach(function (i) { $(i).oninput = drawT; });
          $('oQ').oninput = function () {
            var q = $('oQ').value.trim().toLowerCase(), box = $('oR'); if (q.length < 2) { box.hidden = true; return; }
            products().then(function (P) {
              var pt = window.SU_CHERCHE.part(box, q, window.SU_CHERCHE(P, q), 12, function () { $('oQ').oninput(); }), hit = pt.l; /* le plus conforme d'abord (v1004) */ box.hidden = false;
              box.innerHTML = hit.map(function (p, i) { return window.SU_STOCK.pickRow(p, 'data-h="' + i + '"'); }).join('') + pt.h +
                '<button type="button" class="pl-row" data-free="1"><span class="pl-m">➕ « ' + esc($('oQ').value.trim()) + ' »<div class="small muted">Ligne libre : sans stock</div></span><span class="pl-cart"><span>+ Ajouter</span></span></button>';
              box.querySelectorAll('[data-h]').forEach(function (b) { b.onclick = function () { var p = hit[+b.dataset.h], sa = /^sa-/.test(p.id); lines.push({ code: sa ? p.id.slice(3) : '', pid: sa ? '' : p.id, name: p.name || '', unit: p.unit || '', quantity: 1, pu: Math.round(+(p.promo || p.price) || 0) }); $('oQ').value = ''; box.hidden = true; drawL(); }; });
              box.querySelector('[data-free]').onclick = function () { lines.push({ code: '', pid: '', name: $('oQ').value.trim().slice(0, 120), unit: '', quantity: 1, pu: 0 }); $('oQ').value = ''; box.hidden = true; drawL(); };
            });
          };
          $('oOk2').onclick = function () {
            var why = $('oW').value.trim(); if (why.length < 3) return a.toast('Écrivez pourquoi vous modifiez la facture');
            if (!lines.length) return a.toast('Une facture doit garder au moins un article');
            if (lines.some(function (l) { return !(l.quantity > 0); })) return a.toast('Chaque article doit avoir une quantité');
            var day1 = $('oD').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(day1)) return a.toast('Choisissez la date de la facture');
            if (!busy && window.SU_STOCK && window.SU_STOCK.pxGate && window.SU_STOCK.pxGate(this, lines.filter(function (l) { return l.pu !== l.pu0; }).map(function (l) { return { pid: l.pid || (l.code ? 'sa-' + l.code : ''), name: l.name, price: l.pu, unit: l.unit === 'service' ? 'service' : '' }; }))) return;
            if (busy) return; busy = true; var btn = this; btn.disabled = true;
            var ym1 = day1.slice(0, 7), y0 = day0.slice(0, 4), y1 = day1.slice(0, 4), tot1 = sum(), paid1 = Math.min(tot1, Math.max(0, Math.round(num($('oPd').value)))), dPaid = paid1 - Math.round(num(raw.paid_amount)), method = $('oPm').value;
            var row1 = {}; Object.keys(raw).forEach(function (k) { row1[k] = raw[k]; });
            row1.client_name = $('oCn').value.trim().slice(0, 80); row1.client_tele = $('oCp').value.trim().slice(0, 25); row1.date = day1 + time0; row1.discount = Math.round(num($('oDi').value)); row1.shipping = Math.round(num($('oSh').value));
            row1.L = lines.map(function (l) { var x = { code: l.code, name: l.name, quantity: r3(l.quantity), pu: l.pu, total: Math.round(lineTot(l)), unit: l.unit }; if (l.pid) x.pid = l.pid; return x; });
            row1.GrandTotal = tot1; row1.paid_amount = paid1; row1.due = tot1 - paid1; row1.payment_status = row1.due <= 0 ? 'paid' : paid1 > 0 ? 'partial' : 'unpaid';
            if (dPaid) { row1.P = (raw.P || []).concat([{ date: day1 + time0, amount: dPaid, payment_method: OLDPM[method] || method, note: 'Correction : ' + why.slice(0, 60) }]); }
            var edit = { at: Date.now(), by: a.S.email, byName: a.myName(), why: why, before: { total: rowTot(raw), paid: num(raw.paid_amount), client: raw.client_name || '', date: day0, n: (raw.L || []).length } };
            if (!raw._orig) row1._orig = { GrandTotal: raw.GrandTotal, paid_amount: raw.paid_amount, due: raw.due, client_name: raw.client_name, client_tele: raw.client_tele, date: raw.date, L: raw.L || [], discount: raw.discount || 0, shipping: raw.shipping || 0 };
            row1._edits = (raw._edits || []).concat([edit]); row1 = clean(row1);
            /* Coût des pièces (pour le bénéfice du tableau de bord) et stock : par code de l'ancien logiciel. */
            var codes = {}; (raw.L || []).concat(row1.L).forEach(function (l) { if (l.code) codes[l.code] = 1; });
            var dq = {}; (raw.L || []).forEach(function (l) { if (l.code) dq[l.code] = (dq[l.code] || 0) - num(l.quantity); }); row1.L.forEach(function (l) { if (l.code) dq[l.code] = (dq[l.code] || 0) + num(l.quantity); });
            var stockCodes = Object.keys(dq).filter(function (c) { return Math.abs(dq[c]) > 1e-9; }), site = SITE_OF[String(raw.warehouse_id)] || 'Cité Keur Gorgui';
            Promise.all(Object.keys(codes).map(function (c) { return db.collection('productsPrivate').doc('sa-' + c).get().then(function (d) { return [c, d.exists ? (+d.data().cost || 0) : 0]; }).catch(function () { return [c, 0]; }); })).then(function (cl) {
              var cost = {}; cl.forEach(function (x) { cost[x[0]] = x[1]; });
              /* Le client ne change de fiche que si son nom ou son téléphone a vraiment changé (les anciennes fiches ont parfois une clé « ancien-… »). */
              var k0 = keyOf(raw.client_tele), k1 = keyOf(row1.client_tele), ck0 = sd && sd.clientKey ? sd.clientKey : k0, moved = (row1.client_tele || '') !== (raw.client_tele || '') && k1.length >= 11 && k1 !== ck0;
              var refs = { m0: O.doc('old-sales-' + ym0), m1: O.doc('old-sales-' + ym1), ix: O.doc('old-index'), y0: O.doc('legacy-' + y0), y1: O.doc('legacy-' + y1), meta: O.doc('legacy-meta'), wh: O.doc('legacy-wh'), sale: db.collection('sales').doc(sid) };
              if (ck0 && ck0.length >= 3) refs.c0 = db.collection('clients').doc(ck0); if (moved) refs.c1 = db.collection('clients').doc(k1);
              stockCodes.forEach(function (c) { refs['p_' + c] = db.collection('products').doc('sa-' + c); });
              var names = Object.keys(refs).filter(function (n) { return !(n === 'm1' && ym1 === ym0) && !(n === 'y1' && y1 === y0); });
              return db.runTransaction(function (tx) {
                return Promise.all(names.map(function (n) { return tx.get(refs[n]); })).then(function (docs) {
                  var G = {}; names.forEach(function (n, i) { G[n] = docs[i]; });
                  /* 1. Archive du mois et index */
                  var l0 = (G.m0.data().list || []).slice(), i0 = -1; l0.forEach(function (x, i) { if (x.Ref === ref) i0 = i; }); if (i0 < 0) throw new Error('facture introuvable');
                  var ix = G.ix.exists ? G.ix.data() : {}, km = ((ix.kinds || {}).sales || {}).months || {};
                  if (ym1 === ym0) { l0[i0] = row1; tx.update(refs.m0, { list: l0 }); km[ym0] = { n: (km[ym0] || {}).n || l0.length, g: Math.round(((km[ym0] || {}).g || 0) - rowTot(raw) + tot1) }; }
                  else {
                    l0.splice(i0, 1); tx.update(refs.m0, { list: l0 }); km[ym0] = { n: Math.max(0, ((km[ym0] || {}).n || 1) - 1), g: Math.round(((km[ym0] || {}).g || 0) - rowTot(raw)) };
                    var l1 = G.m1.exists ? (G.m1.data().list || []).slice() : []; l1.push(row1); l1.sort(function (p, q) { return String(q.date).localeCompare(String(p.date)); });
                    tx.set(refs.m1, G.m1.exists ? Object.assign({}, G.m1.data(), { list: l1 }) : { kind: 'sales', ym: ym1, list: l1, copiedAt: Date.now(), by: a.S.email });
                    km[ym1] = { n: ((km[ym1] || {}).n || 0) + 1, g: Math.round(((km[ym1] || {}).g || 0) + tot1) };
                  }
                  if (G.ix.exists) tx.update(refs.ix, new firebase.firestore.FieldPath('kinds', 'sales', 'months'), km);
                  /* 2. Chiffres par jour du tableau de bord (et entrepôt) */
                  var Y0 = G.y0.exists ? G.y0.data() : { days: {} }, Y1 = y1 === y0 ? Y0 : (G.y1.exists ? G.y1.data() : { days: {} });
                  Y0.days = Y0.days || {}; Y1.days = Y1.days || {};
                  var C0 = contrib(raw, cost), C1 = contrib(row1, cost);
                  if (day1 === day0) applyDay(Y0.days, day0, netOf(C1, C0), 1); else { applyDay(Y0.days, day0, C0, -1); applyDay(Y1.days, day1, C1, 1); }
                  if (dPaid) payDay(Y1.days, day1, OLDPM[method] || method, dPaid);
                  Y0 = clean(Y0); if (y1 !== y0) Y1 = clean(Y1); tx.set(refs.y0, Y0); if (y1 !== y0) { tx.set(refs.y1, Y1); var meta = G.meta.exists ? G.meta.data() : {}; if ((meta.years || []).indexOf(y1) < 0) tx.set(refs.meta, Object.assign({}, meta, { years: (meta.years || []).concat([y1]).sort() })); }
                  var wid = String(raw.warehouse_id || ''); if (G.wh.exists && SITE_OF[wid]) { var W = G.wh.data(), wd = ((W.wh || {})[wid] || {}); if (wd.days) { if (day1 === day0) applyDay(wd.days, day0, netOf(C1, C0), 1); else { applyDay(wd.days, day0, C0, -1); applyDay(wd.days, day1, C1, 1); } if (dPaid) payDay(wd.days, day1, OLDPM[method] || method, dPaid); tx.set(refs.wh, W); } }
                  /* 3. Copie « à crédit » (dettes) */
                  var oldAt = new Date(day1 + 'T12:00:00Z').getTime(), cName = row1.client_name || 'Client', left1 = Math.max(0, tot1 - paid1), sItems = [{ pid: '', qty: 1, price: left1, name: 'Reste à payer, ancienne facture ' + ref + ' du ' + frDay(day1), kind: 'piece', cat: 'bmw' }];
                  /* La copie « à crédit » garde seulement ce qui RESTAIT à payer dans l'ancien logiciel (total = reste) ; oldTotal et oldPaid gardent la facture entière.
                     Les paiements faits ensuite dans le nouveau logiciel se retirent de ce reste, comme avant. */
                  if (G.sale.exists && G.sale.data().status === 'annulee') { /* copie annulée par le gérant : on n'y touche pas */ }
                  else if (G.sale.exists) tx.update(refs.sale, { total: left1, oldTotal: tot1, oldPaid: paid1, oldAt: oldAt, client: { name: cName, phone: row1.client_tele }, clientKey: moved ? k1 : (G.sale.data().clientKey || ''), items: sItems, editedAt: Date.now(), editedBy: a.S.email, edits: firebase.firestore.FieldValue.arrayUnion(edit) });
                  else if (row1.due > 0) tx.set(refs.sale, { legacy: 'saau', no: ref, day: '0000-00-00', pay: 'credit', status: 'validee', total: left1, oldTotal: tot1, oldPaid: paid1, oldAt: oldAt, client: { name: cName, phone: row1.client_tele }, clientKey: moved ? k1 : (ck0 || ''), items: sItems, act: 'auto', by: a.S.email, byName: a.myName(), at: firebase.firestore.FieldValue.serverTimestamp() });
                  /* 4. Historique du client */
                  var h1 = { n: ref, t: tot1, p: paid1, r: tot1 - paid1, d: frDay(day1), s: tot1 - paid1 <= 0 ? 'Payé' : paid1 > 0 ? 'Partiel' : 'Non payé' };
                  var fix = function (doc, rm, add) { if (!doc || !doc.exists) return null; var c = doc.data(), hist = (c.hist || []).slice(), j = -1; hist.forEach(function (h, i) { if (h.n === ref) j = i; }); var old = j >= 0 ? hist[j] : null;
                    if (rm && j >= 0) hist.splice(j, 1); else if (j >= 0) hist[j] = Object.assign({}, hist[j], h1); else if (add) hist.push(h1); else return null;
                    var dT = (j >= 0 && !rm ? tot1 - (+old.t || 0) : 0) + (rm && old ? -(+old.t || 0) : 0) + (j < 0 && add ? tot1 : 0);
                    return { hist: hist, histTotal: Math.round((+c.histTotal || 0) + dT), histN: hist.length, updatedAt: Date.now() }; };
                  if (refs.c1) { var u0 = fix(G.c0, true, false), u1 = fix(G.c1, false, true); if (u0) tx.update(refs.c0, u0); if (u1) tx.update(refs.c1, u1); else if (!G.c1.exists) tx.set(refs.c1, { name: cName, phone: row1.client_tele, hist: [h1], histTotal: tot1, histN: 1, createdAt: Date.now(), by: a.S.email }); }
                  else if (refs.c0) { var u = fix(G.c0, false, true); if (u) tx.update(refs.c0, u); }
                  /* 5. Stock */
                  stockCodes.forEach(function (c) {
                    var d = G['p_' + c]; if (!d || !d.exists) return; var p = d.data(), stock = Object.assign({}, p.stock || {}); if (typeof stock[site] !== 'number' && typeof p.qty !== 'number') return;
                    var after = r3((+stock[site] || 0) - dq[c]); stock[site] = after; var tq = Object.keys(stock).reduce(function (t, k) { return t + (+stock[k] || 0); }, 0);
                    tx.update(refs['p_' + c], { stock: stock, qty: tq, inStock: tq > 0, updatedAt: Date.now(), updatedBy: a.S.tag });
                    tx.set(db.collection('stockMoves').doc(), { productId: 'sa-' + c, name: String(p.name || '').slice(0, 120), site: site, type: 'correction', delta: -dq[c], after: after, reason: 'Ancienne facture ' + ref + ' modifiée : ' + why.slice(0, 80), doc: ref, by: a.S.email, byName: a.myName(), at: a.TS() });
                  });
                  /* Paiements faits ensuite dans le nouveau logiciel */
                  pays.forEach(function (p, i) {
                    var am = Math.max(0, Math.round(num((el.querySelector('[data-pa="' + i + '"]') || {}).value))), md = (el.querySelector('[data-pm="' + i + '"]') || {}).value || p.mode;
                    if (am === Math.round(+p.amount || 0) && md === p.mode) return;
                    tx.update(db.collection('payments').doc(p.id), { amount: am, mode: md, editedAt: Date.now(), editedBy: a.S.email, edits: firebase.firestore.FieldValue.arrayUnion({ at: Date.now(), byName: a.myName(), why: why, before: { amount: Math.round(+p.amount || 0), mode: p.mode } }) });
                  });
                });
              });
            }).then(function () {
              a.log('vente', a.myName() + ' a modifié l\'ancienne facture ' + ref + ' : ' + a.fmt(rowTot(raw)) + ' F → ' + a.fmt(tot1) + ' F · ' + why);
              if (window.SU_OLD && window.SU_OLD.clear) window.SU_OLD.clear(); if (window.SU_DASH && window.SU_DASH.load) window.SU_DASH.load(true).catch(function () {});
              a.toast('Facture ' + ref + ' modifiée partout'); close(); if (after) after();
            }).catch(function (e) { busy = false; btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
          };
        });
    }).catch(function (e) { a.toast('Lecture impossible (' + (e.code || 'erreur') + ')'); });
  }
  window.SU_FACTEDIT = { can: can, canSale: canSale, agroQ: agroQ, editSale: editSale, editOld: editOld };
})();
