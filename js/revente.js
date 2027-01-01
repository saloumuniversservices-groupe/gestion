/* Gestion SU — Véhicules à revendre : l'entreprise achète un véhicule, le répare puis le revend.
   Chaque véhicule a sa fiche : achat, frais, pièces sorties du stock (au prix d'achat, rempli tout seul),
   travaux faits dehors, travail de l'atelier (pour information), vente et bénéfice.
   Deux documents par véhicule : « resaleCars » (le véhicule, les pièces, le travail : l'atelier le voit)
   et « resaleCarsPrivate » (tout l'argent : seulement le gérant et ceux qui voient les chiffres). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function money() { var a = A(); return !!a.S.owner || a.can(['comptable']); }
  function canWork() { var a = A(); return money() || a.can(['atelier']); }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function frD(k) { return k ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : ''; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function num(v) { return Math.max(0, Math.round(parseFloat(String(v).replace(/\s/g, '').replace(',', '.')) || 0)); }
  /* Pour les comptes de caisse et la comptabilité : l'achat, les frais et les encaissements des véhicules à revendre. */
  function rlist(q) { return q.get().then(function (r) { var l = {}; r.forEach(function (d) { l[d.id] = d.data(); }); return l; }).catch(function () { return {}; }); }
  function rmid(d) { return d ? new Date(d + 'T12:00:00').getTime() : Date.now(); }
  window.SU_RESALE = {
    sums: sums, title: title, add: function (o) { carSheet(null, null, o); }, sell: sellOver, watch: watchCars, rows: carRows, ok: seeCars,
    load: function () {
      var db = A().db; if (!money()) return Promise.resolve([]);
      return Promise.all([rlist(db.collection('resaleCars')), rlist(db.collection('resaleCarsPrivate'))]).then(function (r) {
        return Object.keys(r[0]).filter(function (id) { return r[0][id].status !== 'annule'; }).map(function (id) { return { id: id, c: r[0][id], p: r[1][id] || {} }; });
      });
    },
    cash: function (D) {
      var mv = [];
      D.forEach(function (x) {
        var c = x.c, p = x.p, lab = (c.no || '') + ' · ' + title(c);
        /* Payé par échange (v1063) : seul l'argent ajouté sort. */
        if (p.buyPays) p.buyPays.forEach(function (y) { if (y.mode !== 'echange') mv.push({ at: y.at, acct: y.acct, site: c.site, t: rmid(y.date), mode: y.mode, amt: -(+y.amount || 0), label: 'Achat véhicule à revendre ' + lab }); });
        else if (p.buyMode && p.buyMode !== 'echange' && p.buyPrice) mv.push(/* reçu en échange (v1037) : aucun argent ne sort */ { at: p.buyAt, acct: p.buyAcct, site: c.site, t: rmid(p.buyDate), mode: p.buyMode, amt: -(+p.buyPrice || 0), label: 'Achat véhicule à revendre ' + lab });
        (p.fees || []).forEach(function (f) { if (f.mode) mv.push({ at: f.at, acct: f.acct, site: c.site, t: rmid(f.date), mode: f.mode, amt: -(+f.amount || 0), label: 'Frais véhicule ' + lab + ' · ' + (f.label || '') }); });
        (p.payments || []).forEach(function (y) { if (y.pour) return; /* donné pour acheter autre chose (v1063) : ce n'est pas de l'argent */ mv.push({ at: y.at, acct: y.acct, site: c.site, t: rmid(y.date), mode: y.mode, d: y.detail || '', bank: y.avcIn ? y.bank || '' : '', amt: +y.amount || 0, label: 'Vente véhicule ' + lab + (y.avcIn ? ' · payé avec l\'avance du client' : '') }); });
      });
      return mv;
    },
    entries: function (D, TRESO, inDay, E) {
      var tr = function (m) { return TRESO[m] || '571'; };
      D.forEach(function (x) {
        var c = x.c, p = x.p, lab = (c.no || '') + ' · ' + title(c);
        if (p.buyMode && p.buyPrice && inDay(p.buyDate)) E(p.buyDate, 'CA', c.no, 'Achat véhicule à revendre ' + lab, [{ acc: '6013', d: +p.buyPrice, c: 0 }].concat(p.buyPays ? p.buyPays.map(function (y) { return { acc: tr(y.mode), d: 0, c: +y.amount || 0 }; }) : [{ acc: tr(p.buyMode), d: 0, c: +p.buyPrice }]));
        (p.fees || []).forEach(function (f) { if (f.mode && inDay(f.date)) E(f.date, 'CA', c.no, 'Frais véhicule ' + lab + ' · ' + (f.label || ''), [{ acc: '6013', d: +f.amount || 0, c: 0 }, { acc: tr(f.mode), d: 0, c: +f.amount || 0 }]); });
        if (c.status === 'vendu' && p.sale && inDay(p.sale.date)) E(p.sale.date, 'VT', c.no, 'Vente véhicule ' + lab, [{ acc: '4113', d: +p.sale.price || 0, c: 0 }, { acc: '7013', d: 0, c: +p.sale.price || 0 }]);
        (p.payments || []).forEach(function (y) { if (inDay(y.date)) E(y.date, 'CA', c.no, 'Encaissement véhicule ' + lab, [{ acc: tr(y.mode), d: +y.amount || 0, c: 0 }, { acc: '4113', d: 0, c: +y.amount || 0 }]); });
      });
    }
  };
  var ST = { achete: ['Acheté', 'badge'], reparation: ['En réparation', 'badge warn'], pret: ['Prêt à vendre', 'badge info'], vendu: ['Vendu', 'badge ok'], annule: ['Annulé', 'badge'] };
  var MODES = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', cheque: 'Chèque', virement: 'Virement' };
  var SITES = function () { var S = window.SU_STOCK; return S && S.SITES.length ? S.SITES : ['Cité Keur Gorgui']; };
  var UP = 'https://saloum-envoi.mbow72816.workers.dev/o/', PUB = 'https://medias.saloumuniversservices-groupe.com/';
  function title(c) { return [c.brand, c.model, c.year].filter(Boolean).join(' ') || 'Véhicule'; }
  /* ---------- Les véhicules à revendre dans la liste des produits et à la Nouvelle vente (Mandiaye, 31/12/2026 : « ajouter véhicule sur la liste des produits », v1063) ---------- */
  /* Un véhicule garde sa seule fiche (prix de revient, photos, vente) : la liste le montre et l'ouvre, il n'est jamais recopié dans le stock. */
  function seeCars() { var a = A(); return canWork() && !(a.agroOnly && a.agroOnly()); }
  function watchCars(cb) {
    var a = A(), C = [], P = {}, out = function () { cb(C.filter(function (c) { return c.status !== 'vendu' && c.status !== 'annule'; }).map(function (c) { return { id: c.id, c: c, p: P[c.id] || {}, name: title(c), ref: c.plate || '', barcode: c.vin || '', aka: [c.no || '', c.color || ''], createdAt: c.createdAt || 0 }; })); };
    if (!seeCars()) return; a.sub(a.live('resaleCars').onSnapshot(function (q) { C = []; q.forEach(function (d) { C.push(Object.assign({ id: d.id }, d.data())); }); C = window.SU_NEUF(C, function (c) { return c.createdAt || 0; }); out(); }, function () {}));
    if (money()) a.sub(a.live('resaleCarsPrivate').onSnapshot(function (q) { P = {}; q.forEach(function (d) { P[d.id] = d.data(); }); out(); }, function () {}));
  }
  /* Les lignes : toutes, ou celles qui correspondent à ce qui est écrit (marque, modèle, matricule, VIN). sell = touche « Vendre ». */
  function carRows(L, q, sell) {
    var a = A(), esc = a.esc, l = q ? window.SU_CHERCHE(L, q) : L, M = money();
    return { n: l.length, h: l.map(function (x) {
      var c = x.c, ask = +x.p.askPrice || 0, ph = (c.photos || [])[0];
      return '<a class="item" href="#/revente/' + esc(x.id) + '"' + (sell ? ' data-rvs="' + esc(x.id) + '"' : '') + '>' + (ph ? '<img src="' + esc(ph.url) + '" alt="" loading="lazy" style="width:38px;height:38px;object-fit:cover;border-radius:8px;flex:0 0 auto">' : '') + '<div class="grow"><div class="ellipsis"><b>' + esc(x.name) + '</b></div><div class="small muted">' +
        esc(['Véhicule à revendre', c.plate, c.km ? a.fmt(c.km) + ' km' : '', c.color, M ? (ask ? a.fmt(ask) + ' F' : 'prix pas encore fixé') : ''].filter(Boolean).join(' · ')) + '</div></div>' + (sell && M && !a.S.ro ? '<span class="btn sm">Vendre</span>' : badge(c.status)) + '</a>';
    }).join('') };
  }
  function badge(s) { var x = ST[s] || ST.achete; return '<span class="' + x[1] + '">' + x[0] + '</span>'; }

  /* Tous les calculs d'une fiche, au même endroit. */
  function sums(c, p) {
    p = p || {}; var costs = p.costs || {}, o = { buy: +p.buyPrice || 0, fees: 0, out: 0, parts: 0, partsSale: 0, missing: 0, hours: 0, paid: 0 };
    (p.fees || []).forEach(function (f) { if (f.kind === 'dehors') o.out += +f.amount || 0; else o.fees += +f.amount || 0; });
    (c.parts || []).forEach(function (l) { var k = costs[l.id]; if (!k || !(k.cost > 0)) o.missing++; else { o.parts += l.qty * k.cost; o.partsSale += l.qty * (k.price || 0); } });
    (c.labor || []).forEach(function (l) { o.hours += +l.hours || 0; });
    (p.payments || []).forEach(function (x) { o.paid += +x.amount || 0; });
    o.total = o.buy + o.fees + o.out + o.parts;
    o.sale = (p.sale && +p.sale.price) || 0; o.ask = +p.askPrice || 0;
    o.left = Math.max(0, o.sale - o.paid);
    o.profit = c.status === 'vendu' ? o.sale - o.total : (o.ask ? o.ask - o.total : null);
    return o;
  }

  window.SU_VIEWS.revente = function (arg) {
    if (arg) return viewCar(arg);
    var a = A(), esc = a.esc, M = money(), f = 'cours', cars = [], priv = {};
    a.shell('revente', '<div class="stack"><div class="head"><div><h1>Véhicules à revendre</h1><div class="muted">Les véhicules que l\'entreprise achète, répare et revend. Chaque véhicule a son prix de revient et son bénéfice.</div></div>' +
      (M ? '<button class="btn" id="vN">' + 'Nouveau véhicule</button>' : '') + '</div>' +
      (M ? '<div class="hk" id="vK" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px"></div>' : '') +
      '<div class="chips" id="vF">' + [['cours', 'En cours'], ['vendu', 'Vendus'], ['tous', 'Tous']].map(function (x) { return '<button class="chip' + (f === x[0] ? ' on' : '') + '" data-f="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card list" id="vL"><div class="empty">Chargement…</div></div></div>');
    var draw = function () {
      var el = document.getElementById('vL'); if (!el) return;
      var rows = cars.filter(function (c) { return f === 'tous' ? c.status !== 'annule' : f === 'vendu' ? c.status === 'vendu' : (c.status !== 'vendu' && c.status !== 'annule'); });
      el.innerHTML = rows.length ? rows.map(function (c) {
        var s = M ? sums(c, priv[c.id]) : null;
        return '<a class="item" href="#/revente/' + esc(c.id) + '"><span class="plate">' + esc(c.plate || '—') + '</span><div class="grow"><b>' + esc(title(c)) + '</b><div class="small muted">' + esc(c.no || '') +
          (s ? ' · ' + (c.status === 'vendu' ? 'vendu ' + a.fmt(s.sale) + ' F' : 'prix de revient ' + a.fmt(s.total) + ' F') : ' · ' + (c.parts || []).length + ' pièce(s)') + '</div></div>' +
          (s && c.status === 'vendu' ? '<span class="badge ' + (s.profit < 0 ? 'out' : 'ok') + '">' + (s.profit < 0 ? '− ' : '+ ') + a.fmt(Math.abs(s.profit)) + ' F</span>' : '') +
          (s && s.missing ? '<span class="badge out">prix d\'achat manquant</span>' : '') + badge(c.status) + '</a>';
      }).join('') : '<div class="empty">' + (cars.length ? 'Aucun véhicule pour ce choix.' : 'Aucun véhicule pour le moment.' + (M ? ' Touchez « Nouveau véhicule » pour ajouter le premier.' : '')) + '</div>';
      var k = document.getElementById('vK'); if (!k) return;
      var eng = 0, n = 0, ben = 0, sold = 0, due = 0, y = today().slice(0, 4);
      cars.forEach(function (c) { if (c.status === 'annule') return; var s = sums(c, priv[c.id]); if (c.status === 'vendu') { due += s.left; if (((priv[c.id] || {}).sale || {}).date >= y + '-01-01') { ben += s.profit; sold++; } } else { eng += s.total; n++; } });
      k.innerHTML = '<div class="card kpi"><div class="t">Argent engagé</div><div class="v warn">' + a.fmt(eng) + ' F</div><div class="small muted">' + n + ' véhicule(s) pas encore vendu(s)</div></div>' +
        '<div class="card kpi"><div class="t">Bénéfice des véhicules vendus cette année</div><div class="v" style="color:' + (ben < 0 ? '#c1502a' : '#1f6f2a') + '">' + a.fmt(ben) + ' F</div><div class="small muted">' + sold + ' véhicule(s) vendu(s)</div></div>' +
        (due ? '<div class="card kpi"><div class="t">Reste à encaisser</div><div class="v warn">' + a.fmt(due) + ' F</div><div class="small muted">sur les véhicules vendus</div></div>' : '');
    };
    document.getElementById('vF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var nb = document.getElementById('vN'); if (nb) nb.onclick = function () { carSheet(null, null); };
    a.sub(a.live('resaleCars').onSnapshot(function (q) { cars = []; q.forEach(function (d) { cars.push(Object.assign({ id: d.id }, d.data())); }); cars.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); }); draw(); },
      function (e) { var el = document.getElementById('vL'); if (el) el.innerHTML = '<div class="empty">Lecture impossible (' + esc(e.code || 'erreur') + ').</div>'; }));
    if (M) a.sub(a.live('resaleCarsPrivate').onSnapshot(function (q) { priv = {}; q.forEach(function (d) { priv[d.id] = d.data(); }); draw(); }, function () {}));
  };

  /* Nouveau véhicule, ou changer ses informations. */
  /* o = { name: déjà écrit ailleurs, done: f() une fois enregistré (la fenêtre d'où l'on vient se ferme) } */
  function carSheet(c, p, o) {
    var a = A(), esc = a.esc, isNew = !c, XG = isNew && !!window.SU_DONNE; c = c || {}; p = p || {}; o = o || {};
    var inp = function (id, label, v, extra) { return '<label class="field"><span>' + label + '</span><input class="input" id="' + id + '" value="' + esc(v == null ? '' : v) + '" ' + (extra || 'maxlength="60"') + '></label>'; };
    a.sheet('<h2>' + (isNew ? 'Nouveau véhicule à revendre' : 'Modifier le véhicule') + '</h2>' +
      '<div class="grid2f">' + inp('cB', 'Marque *', c.brand || 'BMW') + inp('cM', 'Modèle *', c.model || String(o.name || '').replace(/^bmw\s+/i, '').slice(0, 40), 'maxlength="40" placeholder="X5 F15"') + '</div>' +
      '<div class="grid2f">' + inp('cY', 'Année', c.year, 'type="number" inputmode="numeric" min="1980" max="2100"') + inp('cP', 'Matricule', c.plate, 'maxlength="15" placeholder="AA 123 BC"') + '</div>' +
      '<div class="grid2f">' + inp('cV', 'Numéro de châssis (VIN)', c.vin, 'maxlength="17"') + inp('cK', 'Kilométrage', c.km, 'type="number" inputmode="numeric" min="0"') + '</div>' +
      '<div class="grid2f">' + inp('cC', 'Couleur', c.color, 'maxlength="30"') + '<label class="field"><span>Lieu (stock des pièces)</span><select class="input" id="cS">' + SITES().map(function (s) { return '<option' + (s === c.site ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="at-sec">Achat</div>' +
      '<div class="grid2f">' + inp('pS', 'Acheté à (vendeur)', p.seller, 'maxlength="80"') + inp('pT', 'Téléphone du vendeur', p.sellerPhone, 'maxlength="20" inputmode="tel"') + '</div>' +
      '<div class="grid2f">' + inp('pD', 'Date d\'achat', p.buyDate || today(), 'type="date"') + inp('pB', p.buyMode === 'echange' && !p.buyPays ? 'Valeur de l\'échange (F)' : 'Prix d\'achat (F) *', p.buyPrice || '', 'type="number" inputmode="numeric" min="0"' + (p.buyMode === 'echange' ? ' readonly' : '')) + '</div>' +
      (isNew ? '<label class="field"><span>Mode de paiement</span><select class="input" id="pM"><option value="">Choisir</option>' + Object.keys(MODES).map(function (k) { return '<option value="' + k + '">' + MODES[k] + '</option>'; }).join('') + (XG ? '<option value="echange">Échange (véhicule, terrain, autre)</option>' : '') + '</select></label>' + (XG ? window.SU_DONNE.box() : '') + '<div data-acct></div>' + '<div class="small muted" id="pMi" style="margin:-4px 0 8px">L\'achat sort du compte choisi, à la date d\'achat.</div>' : '') +
      '<label class="field"><span>Note</span><input class="input" id="cN" maxlength="200" value="' + esc(c.note || '') + '"></label>' +
      '<button class="btn full" id="cOk">' + (isNew ? 'Enregistrer le véhicule' : 'Enregistrer') + '</button>',
      function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); }, busy = false;
        if (isNew) { window.SU_ACCT.mount(el, $('cS').value, '', 'auto'); $('cS').onchange = function () { window.SU_ACCT.mount(el, this.value, '', 'auto'); }; }
        var FE = isNew ? window.SU_FRAIS(el, { sel: '#pM', amt: function () { return num($('pB').value); }, act: 'auto', acct: function () { return window.SU_ACCT.read(el); }, day: function () { return $('pD').value; }, what: function () { return 'achat du véhicule ' + [$('cB').value.trim(), $('cM').value.trim(), $('cP').value.trim()].filter(Boolean).join(' '); } }) : null;
        /* Payé par échange (Mandiaye, 31/12/2026, v1063) : ce qu'on donne sort de sa liste (js/donner.js). */
        var GV = XG ? window.SU_DONNE.mount(el, { price: function () { return num($('pB').value); }, seller: function () { return { name: $('pS').value, phone: $('pT').value }; }, day: function () { return $('pD').value; }, act: 'auto', what: function () { return 'achat du véhicule ' + [$('cB').value.trim(), $('cM').value.trim()].join(' '); } }) : null;
        if (GV) $('pM').addEventListener('change', function () { var x = this.value === 'echange'; GV.show(x); $('pMi').hidden = x; });
        $('cOk').onclick = function () {
          if (busy) return;
          var vn = $('cV').value.trim().replace(/[^A-Za-z0-9]/g, ''); if (vn && vn.length < 7) return a.toast('Le VIN doit avoir de 7 à 17 lettres ou chiffres (ou laissez vide)');
          var d = { brand: $('cB').value.trim().slice(0, 60), model: $('cM').value.trim().slice(0, 40), year: num($('cY').value) || '', plate: $('cP').value.trim().toUpperCase().slice(0, 15), vin: $('cV').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17), km: num($('cK').value), color: $('cC').value.trim().slice(0, 30), site: $('cS').value, note: $('cN').value.trim().slice(0, 200), updatedAt: Date.now(), updatedBy: a.S.email };
          var q = { seller: $('pS').value.trim().slice(0, 80), sellerPhone: $('pT').value.trim().slice(0, 20), buyDate: $('pD').value || today(), buyPrice: num($('pB').value), updatedAt: Date.now(), updatedBy: a.S.email };
          if (!d.brand || !d.model) return a.toast('Indiquez la marque et le modèle');
          if (!q.buyPrice) return a.toast('Indiquez le prix d\'achat');
          var xg = GV && $('pM').value === 'echange', xb = isNew && !$('pM').value ? 'Choisissez comment c\'est payé' : xg ? GV.bad() : ''; if (xb) return a.toast(xb);
          if (isNew) { var vl = xg ? GV.cash() : [{ m: $('pM').value, a: q.buyPrice }]; if (vl.length && window.SU_VERIF && window.SU_VERIF.gate(this, { lines: vl, acct: window.SU_ACCT.read(el), act: 'auto', to: q.seller, what: (xg ? 'Ajouté à l\'échange · ' : 'Achat du véhicule · ') + title(d) })) return; }
          busy = true;
          var save = function (ref, no) {
            return (xg ? GV.prep({ t: 'revente', id: ref.id, no: no, n: 'Véhicule : ' + title(d) + (d.plate ? ' ' + d.plate : ''), total: q.buyPrice, date: q.buyDate }) : Promise.resolve(null)).then(function (X) {
            var b = a.db.batch();
            if (isNew) { Object.assign(d, { no: no, status: 'achete', parts: [], labor: [], photos: [], createdAt: Date.now(), by: a.S.email, byName: a.myName() }); Object.assign(q, { fees: [], costs: {}, payments: [], askPrice: 0, buyMode: $('pM').value, buyAt: Date.now(), buyAcct: xg ? '' : window.SU_ACCT.read(el) }, X ? { buyPays: X.pays } : {}, X && X.troc ? { troc: X.troc } : {}); if (X) X.put(b); b.set(ref, d); b.set(a.db.collection('resaleCarsPrivate').doc(ref.id), q); }
            else { b.update(ref, d); b.set(a.db.collection('resaleCarsPrivate').doc(ref.id), q, { merge: true }); }
            return b.commit().then(function () { a.log('atelier', a.myName() + (isNew ? ' a ajouté le véhicule à revendre ' : ' a modifié le véhicule ') + (no || c.no) + ' (' + title(d) + ')'); close(); a.toast('Enregistré'); if (X) X.done(); else if (FE) FE.save(); if (!isNew) return; var go = function () { location.hash = '#/revente/' + ref.id; }; if (!o.done) return go(); o.done(); setTimeout(go, 400); });
            });
          };
          (isNew ? window.SU_NEXTNO('VR-', 'vr-' + new Date().getFullYear()).then(function (no) { return save(a.db.collection('resaleCars').doc(), no); }) : save(a.db.collection('resaleCars').doc(c.id)))
            .catch(function (e) { busy = false; a.toast('Enregistrement refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }

  /* ---------- Vendre un véhicule : depuis sa fiche, ou par-dessus la Nouvelle vente (v1063 ; le Retour y ramène, règle du Retour) ---------- */
  function useAvC(c, key, m, ac, buyer) { var a = A(); return window.SU_AVANCE.bien.pay({ key: key, coll: 'resaleCarsPrivate', id: c.id, amount: m, acct: ac }).then(function (j) { a.log('argent', a.myName() + ' a utilisé ' + a.fmt(m) + ' F de l\'avance de ' + (buyer || 'ce client') + ' pour le véhicule ' + c.no); return j; }); }
  function sellCar(c, p) {
  var a = A(), esc = a.esc, cref = a.db.collection('resaleCars').doc(c.id), pref = a.db.collection('resaleCarsPrivate').doc(c.id), fail = function (e) { a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); };
    var s = sums(c, p);
    if (s.missing) return a.toast(s.missing + ' pièce(s) sans prix d\'achat : remplissez-les avant de vendre');
    a.sheet('<h2>Vendre ' + esc(title(c)) + '</h2><div class="small muted">Prix de revient : ' + a.fmt(s.total) + ' F</div>' +
      '<div class="field"><span>Acheteur *</span><div id="sPk"></div></div>' +
      '<div class="grid2f"><label class="field"><span>Prix de vente (F) *</span><input class="input" id="sP" type="number" inputmode="numeric" min="0" value="' + (s.ask || '') + '"></label><label class="field"><span>Date de vente</span><input class="input" id="sD" type="date" value="' + today() + '"></label></div>' +
      window.SU_BIEN.box() +
      '<div class="item" style="padding:0 0 10px" id="sR"></div><button class="btn full" id="sOk">Enregistrer la vente</button>',
      function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); }, busy = false, V = null;
        var rec = function () { var pr = num($('sP').value), b = pr - s.total; $('sR').innerHTML = pr ? '<span class="grow"><b>Bénéfice</b></span><b style="font-size:17px;color:' + (b < 0 ? '#c1502a' : '#1f6f2a') + '">' + (b < 0 ? '− ' : '+ ') + a.fmt(Math.abs(b)) + ' F</b>' : ''; };
        var PK = window.SU_PICK.mount($('sPk'), { vehicle: 'none', ph: 'Chercher l\'acheteur : nom ou téléphone', onChange: function () { if (V) V.load(); }, onType: function () { if (V) V.load(); } }), keyB = function () { return window.SU_AVANCE ? window.SU_AVANCE.bien.key(PK.get()) : ''; };
        V = window.SU_BIEN.recv(el, { key: keyB, max: function () { return num($('sP').value); }, site: c.site, act: 'auto', day: function () { return $('sD').value; }, what: function () { return 'vente du véhicule ' + (c.no || '') + ', ' + ((PK.get().client || {}).name || ''); } });
        $('sP').oninput = function () { V.fit(); rec(); }; rec();
        $('sOk').onclick = function () {
          if (busy) return; var pr = num($('sP').value), ck = PK.check({ client: true }), g = PK.get(), buyer = String((g.client || {}).name || '').slice(0, 80), d = $('sD').value || today(), key = keyB(), vA = V.av(), ac = V.acct(), bad = V.bad();
          if (ck) return a.toast(ck.replace('Choisissez le client', 'Choisissez l\'acheteur')); if (!pr) return a.toast('Indiquez le prix de vente'); if (bad) return a.toast(bad);
          busy = true; PK.save().catch(function () {}); var PP = V.pays(d); var b = a.db.batch();
          b.set(pref, { sale: { price: pr, buyer: buyer, phone: String(g.client.phone || '').slice(0, 20), date: d, key: key, byName: a.myName() }, payments: (p.payments || []).concat(PP), updatedAt: Date.now() }, { merge: true });
          b.update(cref, { status: 'vendu', soldAt: Date.now(), updatedAt: Date.now(), updatedBy: a.S.email });
          b.commit().then(function () { a.log('argent', a.myName() + ' a vendu le véhicule ' + c.no + ' (' + title(c) + ') ' + a.fmt(pr) + ' F à ' + buyer); a.toast('Vente enregistrée'); close(); V.fees(); window.SU_BIEN.troc(PP); if (vA) useAvC(c, key, vA, ac, buyer).then(function () { a.toast('Vente enregistrée, ' + a.fmt(vA) + ' F pris sur son avance'); }, function (e) { a.toast('Vente enregistrée. L\'avance n\'est PAS utilisée (' + ((e && e.error) || 'pas de réseau') + ') : touchez « Encaisser un paiement » pour réessayer'); }); }).catch(function (e) { busy = false; fail(e); });
        };
      });
  }
  function sellOver(id) {
    var a = A(), db = a.db; Promise.all([db.collection('resaleCars').doc(id).get(), db.collection('resaleCarsPrivate').doc(id).get()]).then(function (q) {
      var c = q[0].exists ? Object.assign({ id: id }, q[0].data()) : null; if (!c || c.status === 'vendu' || c.status === 'annule') return a.toast('Ce véhicule est déjà vendu ou retiré'); sellCar(c, q[1].exists ? q[1].data() : {});
    }).catch(function () { a.toast('Pas de réseau : réessayez'); });
  }

  /* La fiche d'un véhicule. */
  function viewCar(id) {
    var a = A(), esc = a.esc, M = money(), W = canWork(), c = null, p = {}, prods = null, pcost = null, healing = false;
    a.shell('revente', '<div class="stack"><a class="small" href="#/revente">‹ Véhicules à revendre</a><div id="vC"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var cref = a.db.collection('resaleCars').doc(id), pref = a.db.collection('resaleCarsPrivate').doc(id);
    var fail = function (e) { a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); };
    var row = function (l, v, cls) { return '<div class="item"><span class="grow' + (cls === 'b' ? '' : ' muted') + '">' + (cls === 'b' ? '<b>' + l + '</b>' : l) + '</span>' + (cls === 'b' ? '<b style="font-size:17px">' + v + '</b>' : '<span>' + v + '</span>') + '</div>'; };
    /* Le prix d'achat de chaque pièce est pris tout seul dans la fiche du produit (jamais tapé à la main). */
    var heal = function () {
      if (!M || !c || healing || !pcost) return; var costs = Object.assign({}, p.costs || {}), ch = false;
      (c.parts || []).forEach(function (l) { var k = costs[l.id]; if (k && k.cost > 0) return; var pc = +pcost[l.pid] || 0, pr = ((prods || []).filter(function (x) { return x.id === l.pid; })[0] || {}).price || 0; if (pc > 0) { costs[l.id] = { cost: pc, price: pr }; ch = true; } });
      Object.keys(costs).forEach(function (k) { if (!(c.parts || []).some(function (l) { return l.id === k; })) { delete costs[k]; ch = true; } });
      if (!ch) return; healing = true; pref.set({ costs: costs, updatedAt: Date.now() }, { merge: true }).then(function () { healing = false; }, function () { healing = false; });
    };
    var draw = function () {
      var el = document.getElementById('vC'); if (!el) return;
      if (!c) { el.innerHTML = '<div class="card"><div class="empty">Véhicule introuvable.</div></div>'; return; }
      var s = sums(c, p), costs = p.costs || {}, live = c.status !== 'vendu' && c.status !== 'annule', h = '';
      h += '<div class="head"><div><h1>' + esc(title(c)) + ' ' + badge(c.status) + '</h1><div class="muted">' + esc(c.no || '') + (c.plate ? ' · <span class="plate">' + esc(c.plate) + '</span>' : '') + (c.site ? ' · ' + esc(c.site) : '') + '</div></div><div class="row" style="gap:8px;flex-wrap:wrap">' +
        (W && c.status === 'achete' ? '<button class="btn" data-st="reparation">Commencer la réparation</button>' : '') +
        (W && c.status === 'reparation' ? '<button class="btn" data-st="pret">Réparation terminée : prêt à vendre</button>' : '') +
        (W && c.status === 'pret' ? '<button class="btn ghost" data-st="reparation">Reprendre la réparation</button>' : '') +
        (M && live ? '<button class="btn" id="vSell">Vendre ce véhicule</button>' : '') + (M ? '<button class="btn ghost" id="vEd">Modifier</button>' : '') + '</div></div>';
      if (M && p.troc && c.status !== 'annule') h += '<div id="vTr"></div>';
      h += '<div class="card"><div class="card-h">Véhicule</div><div class="list">' + [['Marque et modèle', title(c)], ['Matricule', c.plate], ['Numéro de châssis', c.vin], ['Kilométrage', c.km ? a.fmt(c.km) + ' km' : ''], ['Couleur', c.color], ['Note', c.note]].filter(function (x) { return x[1]; }).map(function (x) { return row(x[0], esc(x[1])); }).join('') +
        (M ? row(p.buyMode === 'echange' && !p.buyPays ? 'Reçu en échange de' : 'Acheté à', esc(p.seller || '—') + (p.sellerPhone ? ' · ' + esc(p.sellerPhone) : '')) + row('Date d\'achat', frD(p.buyDate)) + (p.buyPays || []).map(function (y) { return row(y.mode === 'echange' && window.SU_DONNE ? window.SU_DONNE.txt(y) : 'Argent ajouté, en ' + (MODES[y.mode] || y.mode), a.fmt(y.amount) + ' F'); }).join('') : '') + '</div></div>';
      if (M) {
        h += '<div class="card"><div class="card-h">Prix de revient <span class="muted small">calculé tout seul</span></div><div class="list">' + row('Achat du véhicule', a.fmt(s.buy) + ' F') + row('Frais (transport, douane, mutation…)', a.fmt(s.fees) + ' F') + row('Pièces sorties du stock, au prix d\'achat', a.fmt(s.parts) + ' F') + row('Travaux faits dehors', a.fmt(s.out) + ' F') + row('Total', a.fmt(s.total) + ' F', 'b') +
          row('Travail de l\'atelier (pour information, déjà payé par les salaires)', a.fmt(s.hours) + ' h') + '</div>' +
          (s.missing ? '<div class="note" style="margin:0 14px 14px;background:#fdf6f1;color:#b3231e">' + s.missing + ' pièce(s) n\'ont pas de prix d\'achat : elles ne sont pas encore comptées. Remplissez le prix dans la fiche du produit, il sera repris ici tout seul.</div>' : '') + '</div>';
      }
      h += '<div class="card"><div class="card-h"><span>Pièces sorties du stock <span class="muted small">' + (c.parts || []).length + '</span></span>' + (W && live ? '<button class="btn sm" id="vPart">' + 'Sortir une pièce</button>' : '') + '</div><div class="list">' +
        ((c.parts || []).length ? window.SU_NEUF(c.parts, function (l) { return l.at; }).map(function (l) {
          var k = costs[l.id];
          return '<div class="item"><div class="grow"><b>' + a.fmt(l.qty) + ' × ' + esc(l.name) + '</b><div class="small muted">' + (l.ref ? 'Réf. ' + esc(l.ref) + ' · ' : '') + frD(new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(l.at || Date.now()))) + (l.byName ? ' · ' + esc(l.byName) : '') +
            (M ? (k && k.cost > 0 ? ' · prix d\'achat ' + a.fmt(k.cost) + ' F' + (k.price ? ' (en boutique : ' + a.fmt(k.price) + ' F)' : '') : ' · <a href="#/stock/' + encodeURIComponent(l.pid) + '" style="color:#b3231e">prix d\'achat manquant</a>') : '') + '</div></div>' +
            (M && k && k.cost > 0 ? '<b>' + a.fmt(l.qty * k.cost) + ' F</b>' : '') + (W && live ? '<button type="button" class="x-btn btn-retirer" data-back="' + esc(l.id) + '" title="Remettre en stock" aria-label="Remettre ' + esc(l.name) + ' en stock">Remettre</button>' : '') + '</div>';
        }).join('') : '<div class="empty">Aucune pièce sortie pour ce véhicule.</div>') + '</div></div>';
      if (M) h += '<div class="card"><div class="card-h"><span>Frais et travaux faits dehors</span>' + (live ? '<button class="btn sm" id="vFee">' + 'Ajouter un frais</button>' : '') + '</div><div class="list">' +
        ((p.fees || []).length ? window.SU_NEUF(p.fees).map(function (f) { return '<div class="item"><div class="grow"><b>' + esc(f.label) + '</b><div class="small muted">' + (f.kind === 'dehors' ? 'Travail fait dehors' : 'Frais') + ' · ' + frD(f.date) + '</div></div><b>' + a.fmt(f.amount) + ' F</b>' + (live ? '<button type="button" class="x-btn btn-retirer" data-fee="' + esc(f.id) + '" aria-label="Retirer ' + esc(f.label) + '">Retirer</button>' : '') + '</div>'; }).join('') : '<div class="empty">Aucun frais noté.</div>') + '</div></div>';
      h += '<div class="card"><div class="card-h"><span>Travail de l\'atelier <span class="muted small">' + a.fmt(s.hours) + ' h</span></span>' + (W && live ? '<button class="btn sm" id="vLab">' + 'Noter du travail</button>' : '') + '</div><div class="list">' +
        ((c.labor || []).length ? window.SU_NEUF(c.labor).map(function (l) { return '<div class="item"><div class="grow"><b>' + esc(l.label) + '</b><div class="small muted">' + frD(l.date) + (l.who ? ' · ' + esc(l.who) : '') + '</div></div><b>' + a.fmt(l.hours) + ' h</b>' + (W && live ? '<button type="button" class="x-btn btn-retirer" data-lab="' + esc(l.id) + '" aria-label="Retirer">Retirer</button>' : '') + '</div>'; }).join('') : '<div class="empty">Aucun travail noté.</div>') + '</div></div>';
      if (M && (p.cancelledSales || []).length) h += '<div class="card"><div class="card-h">Ventes annulées</div><div class="list">' + window.SU_NEUF(p.cancelledSales, function (x) { return x.at || (x.sale || {}).date; }).map(function (x) { var sl = x.sale || {}; return '<div class="item"><div class="grow"><b>' + a.fmt(sl.price || 0) + ' F · ' + esc(sl.buyer || '—') + '</b><div class="small muted">vendu le ' + frD(sl.date) + ' · annulé par ' + esc(x.byName || '') + ' · ' + esc(x.reason || '') + '</div></div></div>'; }).join('') + '</div></div>';
      if (M) {
        if (c.status === 'vendu') {
          h += '<div class="card"><div class="card-h"><span>Vente</span>' + '<span style="display:flex;gap:6px;flex-wrap:wrap">' + (s.left > 0 ? '<button class="btn sm" id="vPay">' + 'Encaisser un paiement</button>' + (!(p.sale || {}).key ? '<button class="btn ghost sm" id="vWho">Relier à sa fiche client</button>' : '') : '') + (a.S.owner || a.can(['patron']) ? '<button class="btn sm danger" id="vUnsell">Annuler la vente</button>' : '') + '</span></div><div class="list">' + row('Acheteur', ((p.sale || {}).key ? '<a href="#/clients/' + encodeURIComponent(p.sale.key) + '">' + esc(p.sale.buyer || '—') + '</a>' : esc((p.sale || {}).buyer || '—')) + ((p.sale || {}).phone ? ' · ' + esc(p.sale.phone) : '')) + row('Date de vente', frD((p.sale || {}).date)) + row('Prix de vente', a.fmt(s.sale) + ' F') + row('Prix de revient', a.fmt(s.total) + ' F') +
            row('Bénéfice', '<span style="color:' + (s.profit < 0 ? '#c1502a' : '#1f6f2a') + '">' + (s.profit < 0 ? '− ' : '+ ') + a.fmt(Math.abs(s.profit)) + ' F</span>', 'b') + row('Déjà encaissé', a.fmt(s.paid) + ' F') + row('Reste à encaisser', a.fmt(s.left) + ' F') +
            window.SU_NEUF(p.payments).map(function (x) { return '<div class="item small"><span class="grow muted">' + esc(window.SU_BIEN.txt(x)) + (x.byName ? ' · ' + esc(x.byName) : '') + '</span><span>' + a.fmt(x.amount) + ' F</span></div>'; }).join('') + '</div></div>';
        } else if (live) {
          h += '<div class="card"><div class="card-h">Vente</div><div style="padding:14px" class="stack"><label class="field"><span>Prix demandé (F)</span><div class="row" style="gap:8px"><input class="input" id="vAsk" type="number" inputmode="numeric" min="0" value="' + (s.ask || '') + '"><button class="btn ghost" id="vAskOk">Enregistrer</button></div></label>' +
            (s.ask ? '<div class="item" style="padding:0"><span class="grow"><b>Bénéfice prévu</b><div class="small muted">prix demandé − prix de revient</div></span><b style="font-size:17px;color:' + (s.profit < 0 ? '#c1502a' : '#1f6f2a') + '">' + (s.profit < 0 ? '− ' : '+ ') + a.fmt(Math.abs(s.profit)) + ' F</b></div>' : '') +
            (s.partsSale ? '<div class="small muted">Pour information : vendues en boutique, les pièces montées auraient rapporté ' + a.fmt(s.partsSale) + ' F.</div>' : '') + '</div></div>';
        }
      }
      var ph = c.photos || [];
      h += '<div class="card"><div class="card-h"><span>Photos et papiers <span class="muted small">' + ph.length + '</span></span>' + (W ? '<label class="btn sm" style="cursor:pointer">' + 'Ajouter des photos<input type="file" id="vPh" accept="image/*" multiple hidden></label>' : '') + '</div>' +
        (ph.length ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px;padding:12px">' + ph.map(function (x) { return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener"><img src="' + esc(x.url) + '" alt="Photo du véhicule" loading="lazy" style="width:100%;height:96px;object-fit:cover;border-radius:8px;display:block"></a>'; }).join('') + '</div>' : '<div class="empty">Aucune photo. Ajoutez le véhicule, la carte grise, l\'acte de vente.</div>') + '<div class="small muted" id="vPhS" style="padding:0 14px 10px"></div></div>';
      if (M && live && !(c.parts || []).length) h += '<button class="btn danger" id="vCancel" style="align-self:flex-start">Annuler ce véhicule</button>';
      el.innerHTML = '<div class="stack">' + h + '</div>';
      bind(el, s);
    };
    var bind = function (el, s) {
      var on = function (idd, f) { var x = el.querySelector('#' + idd); if (x) x.onclick = f; };
      el.querySelectorAll('[data-st]').forEach(function (b) { b.onclick = function () { cref.update({ status: b.dataset.st, updatedAt: Date.now(), updatedBy: a.S.email }).then(function () { a.log('atelier', a.myName() + ' : ' + c.no + ' → ' + ST[b.dataset.st][0]); }, fail); }; });
      on('vEd', function () { carSheet(c, p); });
      if (p.troc && window.SU_TROC) window.SU_TROC.banner(document.getElementById('vTr'), p.troc);
      on('vPart', partSheet); on('vFee', feeSheet); on('vLab', laborSheet); on('vSell', sellSheet); on('vPay', paySheet); on('vWho', function () { window.SU_BIEN.who(p.sale || {}, function (w) { return pref.set({ sale: Object.assign({}, p.sale, w), updatedAt: Date.now() }, { merge: true }); }); }); on('vUnsell', unsellSheet);
      on('vAskOk', function () { pref.set({ askPrice: num(el.querySelector('#vAsk').value), updatedAt: Date.now() }, { merge: true }).then(function () { a.toast('Prix demandé enregistré'); }, fail); });
      on('vCancel', function () { a.sheet('<h2>Annuler ce véhicule ?</h2><div class="small muted">Le véhicule sort de la liste. ' + (window.SU_DONNE && window.SU_DONNE.off(p.buyPays) ? window.SU_DONNE.off(p.buyPays) + ' Si vous l\'annulez seulement ici, il attend dans « Biens reçus en échange ».' : p.troc ? 'Il attend de nouveau dans « Biens reçus en échange ».' : 'Son achat et ses frais restent notés.') + '</div><button class="btn danger full" id="xOk">Oui, annuler</button><button class="btn ghost full" id="xNo">Non</button>', function (e2, close) { e2.querySelector('#xNo').onclick = close; e2.querySelector('#xOk').onclick = function () { cref.update({ status: 'annule', updatedAt: Date.now(), updatedBy: a.S.email }).then(function () { a.log('annulation', a.myName() + ' a annulé le véhicule ' + c.no); close(); location.hash = '#/revente'; }, fail); }; }); });
      el.querySelectorAll('[data-back]').forEach(function (b) { b.onclick = function () { backSheet(b.dataset.back); }; });
      el.querySelectorAll('[data-fee]').forEach(function (b) { b.onclick = function () { pref.set({ fees: (p.fees || []).filter(function (f) { return f.id !== b.dataset.fee; }), updatedAt: Date.now() }, { merge: true }).catch(fail); }; });
      el.querySelectorAll('[data-lab]').forEach(function (b) { b.onclick = function () { cref.update({ labor: (c.labor || []).filter(function (l) { return l.id !== b.dataset.lab; }), updatedAt: Date.now() }).catch(fail); }; });
      var f = el.querySelector('#vPh'); if (f) f.onchange = function () { photos([].slice.call(this.files || []).slice(0, 8), el.querySelector('#vPhS')); };
    };

    /* Sortir une pièce du stock pour ce véhicule : on choisit la pièce et la quantité, le prix d'achat vient tout seul. */
    function partSheet() {
      var site = c.site || SITES()[0], inS = function (x) { return ((x.stock || {})[site] || 0) > 0 ? 0 : 1; }, list = (prods || []).filter(function (x) { return x.unit !== 'service'; }).sort(function (x, y) { return inS(x) - inS(y); }), sel = null;
      a.sheet('<h2>Sortir une pièce pour ' + esc(c.no) + '</h2><div class="small muted">Stock de : ' + esc(site) + '. La pièce sort au prix d\'achat, sans passer par le comptoir.</div>' +
        '<label class="field"><span>Pièce (nom ou référence)</span><input class="input" id="pQ" type="search" autocomplete="off" placeholder="ex. bras F15, 6771894"></label><div class="card list" id="pR" style="max-height:230px;overflow:auto"></div>' +
        '<div id="pSel" hidden><div class="card" style="padding:12px;margin:10px 0"><b id="pName"></b><div class="small muted" id="pInfo"></div></div>' +
        '<div class="cd-q"><span class="grow">Quantité</span><div class="qty"><button type="button" class="icon-btn" id="pM" aria-label="Moins">−</button><input class="qv" id="pN" type="number" inputmode="decimal" step="any" min="0" value="1" aria-label="Quantité" style="width:64px;text-align:center;border:0;background:none;font:inherit"><button type="button" class="icon-btn" id="pP" aria-label="Plus">+</button></div></div>' +
        '<div class="item" style="padding:0 0 10px" id="pTot"></div><button class="btn full" id="pOk">Sortir du stock</button></div><button class="btn ghost full" id="pNo">Fermer</button>',
        function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, busy = false, val = function () { return parseFloat(String($('pN').value).replace(',', '.')) || 0; };
          var res = function () {
            var q = $('pQ').value.trim().toLowerCase(), l = window.SU_CHERCHE(list, q), pt = window.SU_CHERCHE.part($('pR'), q, l, 30, res); /* une pièce en rupture se voit aussi, sans pouvoir sortir (v1004) */
            $('pR').innerHTML = l.length ? pt.l.map(function (x) { return window.SU_STOCK.pickRow(x, 'data-id="' + esc(x.id) + '"', { site: site, noPrice: true, extra: '<span>' + (inS(x) ? 'en rupture ici' : 'en stock : ' + a.fmt((x.stock || {})[site] || 0)) + '</span>', btn: inS(x) ? 'En rupture' : 'Choisir' }); }).join('') + pt.h /* lignes horizontales (13/12/2026) */ : '<div class="empty">' + (prods ? 'Aucune pièce pour ce choix.' : 'Chargement…') + '</div>';
          };
          var sync = function (fix) {
            if (!sel) return; var max = (sel.stock || {})[site] || 0, q = val(); if (q > max) { if (fix) { $('pN').value = max; q = max; a.toast('Stock : seulement ' + a.fmt(max) + ' disponible'); } }
            $('pP').disabled = q >= max; $('pM').disabled = q <= 1;
            var pc = M && pcost ? +pcost[sel.id] || 0 : null;
            $('pInfo').innerHTML = (sel.ref ? 'Réf. ' + esc(sel.ref) + ' · ' : '') + 'en stock : ' + a.fmt(max) + (M ? ' · prix d\'achat : ' + (pc > 0 ? '<b>' + a.fmt(pc) + ' F</b> (rempli tout seul)' : '<b style="color:#c62828">manquant</b>') : '');
            $('pTot').innerHTML = M && pc > 0 ? '<span class="grow"><b>Ajouté au prix de revient</b></span><b style="font-size:17px">' + a.fmt(Math.round(q * pc)) + ' F</b>' : '';
            $('pOk').disabled = M && !(pc > 0);
            $('pOk').textContent = M && !(pc > 0) ? 'Remplissez d\'abord le prix d\'achat de cette pièce' : 'Sortir du stock';
          };
          res(); $('pQ').oninput = res; $('pNo').onclick = close;
          if (window.SU_STOCK && window.SU_STOCK.addBtn) window.SU_STOCK.addBtn($('pQ'), function (np) { list.push(np); $('pQ').value = np.ref || np.name; res(); });
          $('pR').onclick = function (e) { var b = e.target.closest('[data-id]'); if (!b) return; var s1 = list.filter(function (x) { return x.id === b.dataset.id; })[0]; if (!s1) return; if (inS(s1)) return a.toast('En rupture à ' + site + ' : cette pièce ne peut pas sortir'); sel = s1; $('pName').textContent = sel.name; $('pSel').hidden = false; $('pR').hidden = true; $('pN').value = 1; sync(); };
          $('pM').onclick = function () { $('pN').value = Math.max(1, val() - 1); sync(); };
          $('pP').onclick = function () { $('pN').value = val() + 1; sync(true); };
          $('pN').oninput = function () { sync(true); };
          $('pOk').onclick = function () {
            var q = Math.round(val() * 1000) / 1000; if (busy || !sel || q <= 0) return; busy = true;
            var line = { id: uid(), pid: sel.id, name: String(sel.name || '').slice(0, 120), ref: sel.ref || '', qty: q, at: Date.now(), by: a.S.email, byName: a.myName() };
            window.SU_STOCK.applyMove(sel.id, site, 'sortie', q, 'Pour le véhicule à revendre ' + c.no, c.no).then(function () {
              return cref.update({ parts: firebase.firestore.FieldValue.arrayUnion(line), updatedAt: Date.now(), updatedBy: a.S.email }).catch(function (e) {
                /* La fiche a refusé : la pièce retourne en stock, pour que rien ne disparaisse. */
                return window.SU_STOCK.applyMove(sel.id, site, 'retour', q, 'Annulation : sortie non enregistrée sur ' + c.no, c.no).then(function () { throw e; });
              });
            }).then(function () {
              var pc = M && pcost ? +pcost[sel.id] || 0 : 0; if (M && pc > 0) { var k = {}; k[line.id] = { cost: pc, price: +sel.price || 0 }; return pref.set({ costs: k, updatedAt: Date.now() }, { merge: true }); }
            }).then(function () { a.log('stock', a.myName() + ' a sorti ' + a.fmt(q) + ' × ' + line.name + ' pour le véhicule ' + c.no); a.toast('Pièce sortie du stock'); close(); })
              .catch(function (e) { busy = false; a.toast(e && e.message === 'NEG' ? 'Stock insuffisant' : 'Refusé (' + ((e && (e.code || e.message)) || 'erreur') + ')'); });
          };
        });
    }
    /* Pièce finalement pas montée : elle retourne en stock et sort du prix de revient. */
    function backSheet(lineId) {
      var l = (c.parts || []).filter(function (x) { return x.id === lineId; })[0]; if (!l) return; var site = c.site || SITES()[0];
      a.sheet('<h2>Remettre en stock ?</h2><div class="card" style="padding:12px"><b>' + a.fmt(l.qty) + ' × ' + esc(l.name) + '</b><div class="small muted">La pièce retourne dans le stock de ' + esc(site) + ' et sort du prix de revient du véhicule.</div></div><button class="btn full" id="bOk">Oui, remettre en stock</button><button class="btn ghost full" id="bNo">Non</button>',
        function (el, close) {
          var busy = false; el.querySelector('#bNo').onclick = close;
          el.querySelector('#bOk').onclick = function () {
            if (busy) return; busy = true;
            cref.update({ parts: (c.parts || []).filter(function (x) { return x.id !== lineId; }), updatedAt: Date.now(), updatedBy: a.S.email })
              .then(function () { return window.SU_STOCK.applyMove(l.pid, site, 'retour', l.qty, 'Retour du véhicule à revendre ' + c.no, c.no); })
              .then(function () { a.log('stock', a.myName() + ' a remis en stock ' + a.fmt(l.qty) + ' × ' + l.name + ' (véhicule ' + c.no + ')'); a.toast('Pièce remise en stock'); close(); })
              .catch(function (e) { busy = false; fail(e); });
          };
        });
    }
    function feeSheet() {
      a.sheet('<h2>Frais ou travail fait dehors</h2><div class="field"><span>C\'est</span><div class="seg" id="fK"><button type="button" data-m="frais" class="on">Un frais</button><button type="button" data-m="dehors">Un travail fait dehors</button></div></div>' +
        '<label class="field"><span>Quoi *</span><input class="input" id="fL" maxlength="80" placeholder="ex. transport, mutation carte grise, peinture"></label>' +
        '<div class="grid2f"><label class="field"><span>Montant (F) *</span><input class="input" id="fA" type="number" inputmode="numeric" min="0"></label><label class="field"><span>Date</span><input class="input" id="fD" type="date" value="' + today() + '"></label></div>' + '<label class="field"><span>Mode de paiement</span><select class="input" id="fM"><option value="">Choisir</option>' + Object.keys(MODES).map(function (k) { return '<option value="' + k + '">' + MODES[k] + '</option>'; }).join('') + '</select></label><div data-acct></div>' + '<button class="btn full" id="fOk">Ajouter</button>',
        function (el, close) {
          window.SU_ACCT.mount(el, c.site || '', '', 'auto');
          el.querySelector('#fK').onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b) return; this.querySelectorAll('[data-m]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
          var FE = window.SU_FRAIS(el, { sel: '#fM', amt: function () { return num(el.querySelector('#fA').value); }, act: 'auto', acct: function () { return window.SU_ACCT.read(el); }, day: function () { return el.querySelector('#fD').value; }, what: function () { return el.querySelector('#fL').value.trim() + ', véhicule ' + (c.no || ''); } });
          el.querySelector('#fOk').onclick = function () {
            var f = { id: uid(), kind: el.querySelector('#fK .on').dataset.m, label: el.querySelector('#fL').value.trim().slice(0, 80), amount: num(el.querySelector('#fA').value), date: el.querySelector('#fD').value || today(), mode: el.querySelector('#fM').value, acct: window.SU_ACCT.read(el), at: Date.now(), byName: a.myName() };
            if (!f.label) return a.toast('Indiquez de quoi il s\'agit'); if (!f.amount) return a.toast('Indiquez le montant'); if (!f.mode) return a.toast('Choisissez comment c\'est payé');
            pref.set({ fees: (p.fees || []).concat([f]), updatedAt: Date.now() }, { merge: true }).then(function () { a.log('argent', a.myName() + ' a noté ' + a.fmt(f.amount) + ' F (' + f.label + ') sur le véhicule ' + c.no); close(); FE.save(); }, fail);
          };
        });
    }
    function laborSheet() {
      a.sheet('<h2>Travail de l\'atelier</h2><div class="small muted">Pour information seulement : il n\'entre pas dans le prix de revient, parce que les salaires sont déjà comptés dans les dépenses.</div>' +
        '<label class="field"><span>Travail fait *</span><input class="input" id="lL" maxlength="80" placeholder="ex. remplacement des bras avant"></label>' +
        '<div class="grid2f"><label class="field"><span>Heures *</span><input class="input" id="lH" type="number" inputmode="decimal" step="0.5" min="0"></label><label class="field"><span>Date</span><input class="input" id="lD" type="date" value="' + today() + '"></label></div>' +
        '<label class="field"><span>Par qui</span><input class="input" id="lW" maxlength="60"></label><button class="btn full" id="lOk">Ajouter</button>',
        function (el, close) {
          el.querySelector('#lOk').onclick = function () {
            var l = { id: uid(), label: el.querySelector('#lL').value.trim().slice(0, 80), hours: Math.round((parseFloat(String(el.querySelector('#lH').value).replace(',', '.')) || 0) * 10) / 10, date: el.querySelector('#lD').value || today(), who: el.querySelector('#lW').value.trim().slice(0, 60), byName: a.myName() };
            if (!l.label) return a.toast('Indiquez le travail fait'); if (!(l.hours > 0)) return a.toast('Indiquez le nombre d\'heures');
            cref.update({ labor: firebase.firestore.FieldValue.arrayUnion(l), updatedAt: Date.now(), updatedBy: a.S.email }).then(close, fail);
          };
        });
    }
    function useAv(key, m, ac, buyer) { return useAvC(c, key, m, ac, buyer); }
    function sellSheet() { sellCar(c, p); }
    /* Annuler une vente (gérant seulement) : le véhicule revient « prêt à vendre », la vente et ses paiements sont gardés dans l'historique. */
    function unsellSheet() {
      var s = sums(c, p), sale = p.sale || {}, P0 = p.payments || [];
      a.sheet('<h2>Annuler la vente ?</h2><div class="small muted">' + esc(title(c)) + ' · vendu ' + a.fmt(s.sale) + ' F à ' + esc(sale.buyer || '—') + '. Le véhicule revient dans la liste « prêt à vendre ». La vente annulée reste notée dans l\'historique.</div>' +
        window.SU_BIEN.back(P0, 'du compte du véhicule') +
        '<label class="field"><span>Raison *</span><input class="input" id="uR" maxlength="120" placeholder="ex. erreur de saisie, acheteur désisté"></label>' +
        '<button class="btn danger full" id="uOk">Oui, annuler la vente</button><button class="btn ghost full" id="uNo">Non</button>',
        function (el, close) {
          var busy = false; el.querySelector('#uNo').onclick = close;
          el.querySelector('#uOk').onclick = function () {
            var why = el.querySelector('#uR').value.trim().slice(0, 120); if (!why) return a.toast('Indiquez la raison'); if (busy) return; busy = true;
            var b = a.db.batch();
            b.set(pref, { sale: firebase.firestore.FieldValue.delete(), payments: [], cancelledSales: (p.cancelledSales || []).concat([{ sale: sale, payments: P0, reason: why, at: Date.now(), byName: a.myName() }]), updatedAt: Date.now() }, { merge: true });
            b.update(cref, { status: 'pret', soldAt: firebase.firestore.FieldValue.delete(), updatedAt: Date.now(), updatedBy: a.S.email });
            (P0.some(function (x) { return x.avcIn; }) ? window.SU_AVANCE.bien.back({ coll: 'resaleCarsPrivate', id: pref.id, why: why }) : Promise.resolve()).then(function () { return b.commit(); }).then(function () { a.log('annulation', a.myName() + ' a annulé la vente du véhicule ' + c.no + ' (' + a.fmt(s.sale) + ' F à ' + (sale.buyer || '—') + ') : ' + why); a.toast('Vente annulée'); close(); if (window.SU_TROC) window.SU_TROC.paysOff(P0); }).catch(function (e) { busy = false; fail(e); });
          };
        });
    }
    function paySheet() {
      var s = sums(c, p), sl = p.sale || {};
      window.SU_BIEN.cash({ title: 'Encaisser un paiement', left: s.left, key: sl.key || '', site: c.site, act: 'auto', what: 'vente du véhicule ' + (c.no || '') + ', ' + (sl.buyer || ''),
        save: function (L) { return pref.set({ payments: (p.payments || []).concat(L), updatedAt: Date.now() }, { merge: true }).then(function () { a.log('argent', a.myName() + ' a encaissé ' + a.fmt(L.reduce(function (t, x) { return t + x.amount; }, 0)) + ' F sur le véhicule ' + c.no); }); },
        useA: function (m, ac) { return useAv(sl.key, m, ac, sl.buyer); } });
    }
    function shrink(file, max) {
      return new Promise(function (ok, ko) {
        var i = new Image(), u = URL.createObjectURL(file);
        i.onload = function () { var k = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(i.naturalWidth * k); cv.height = Math.round(i.naturalHeight * k); cv.getContext('2d').drawImage(i, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u); cv.toBlob(function (b) { b ? ok(b) : ko(new Error('image')); }, 'image/jpeg', 0.85); };
        i.onerror = function () { URL.revokeObjectURL(u); ko(new Error('image')); }; i.src = u;
      });
    }
    function photos(files, st) {
      if (!files.length) return; var done = 0; st.textContent = 'Envoi de ' + files.length + ' photo(s)…';
      firebase.auth().currentUser.getIdToken().then(function (tok) {
        return files.reduce(function (pr, f, k) {
          return pr.then(function () { return shrink(f, 1600); }).then(function (blob) {
            var path = 'photos/rev-' + id + '/' + Date.now() + '-' + k + '.jpg';
            return fetch(UP + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'image/jpeg' }, body: blob }).then(function (res) {
              if (!res.ok) throw new Error('envoi ' + res.status); done++;
              return cref.update({ photos: firebase.firestore.FieldValue.arrayUnion({ url: PUB + path, path: path, at: Date.now(), by: a.S.email, byName: a.myName() }) });
            });
          });
        }, Promise.resolve());
      }).then(function () { a.toast(done + ' photo(s) ajoutée(s)'); }).catch(function (e) { st.textContent = 'Envoi impossible (' + (e.message || 'erreur') + '). ' + done + ' photo(s) ajoutée(s).'; });
    }

    a.sub(cref.onSnapshot(function (d) { c = d.exists ? Object.assign({ id: d.id }, d.data()) : null; heal(); draw(); }, function (e) { var el = document.getElementById('vC'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture impossible (' + esc(e.code || 'erreur') + ').</div></div>'; }));
    if (M) a.sub(pref.onSnapshot(function (d) { p = d.exists ? d.data() : {}; heal(); draw(); }, function () {}));
    SU_DATA.products.get().then(function (q) { prods = []; q.forEach(function (d) { var x = d.data(); if (!x.hasVariants) prods.push(Object.assign({ id: d.id }, x)); }); prods.sort(function (x, y) { return String(x.name || '').localeCompare(String(y.name || ''), 'fr'); }); heal(); }, function () { prods = []; });
    if (M) SU_DATA.priv.get().then(function (q) { pcost = {}; q.forEach(function (d) { pcost[d.id] = +d.data().cost || 0; }); heal(); draw(); }, function () { pcost = {}; });
  }
})();
