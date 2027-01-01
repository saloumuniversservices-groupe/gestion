/* Gestion SU — Patrimoine de l'entreprise et Achats pour l'entreprise.
   « assets » : ce que l'entreprise possède pour travailler ou s'agrandir (terrains, bâtiments, matériel). Ce n'est pas du stock à vendre.
   « companyBuys » : les achats qui ne sont pas destinés à la revente (matériel durable, fournitures, aménagement, usage personnel).
   - Matériel durable : chaque ligne devient un bien du patrimoine.
   - Fournitures et aménagement : comptés dans les dépenses.
   - Usage personnel : compté à part, hors des dépenses de l'entreprise (le comptable décide).
   Tout l'argent (paiements, frais, ventes de biens) entre tout seul dans les comptes de caisse et la comptabilité.
   Achats pour l'entreprise : le gérant et le comptable. Patrimoine : seulement le gérant. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function allowed() { var a = A(); return !!a.S.owner || a.can(['comptable']); }
  /* Le patrimoine : seulement le gérant et la direction (pas le comptable). */
  function boss() { var a = A(); return !!a.S.owner || a.can(['patron']); }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function frD(k) { return k ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : ''; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function num(v) { return Math.max(0, Math.round(parseFloat(String(v).replace(/\s/g, '').replace(',', '.')) || 0)); }
  function sum(l, f) { return (l || []).reduce(function (t, x) { return t + (+f(x) || 0); }, 0); }
  var KIND = {
    durable: ['Matériel durable', 'Outils, caméras, ordinateurs, téléphones, machines'],
    fourniture: ['Fournitures', 'Tenues de travail, petit matériel, consommables'],
    amenagement: ['Aménagement', 'Travaux et matériaux de l\'atelier ou de la boutique'],
    perso: ['Usage personnel', 'Pour la maison : compté à part, hors des dépenses']
  };
  var AK = { terrain: 'Terrain', batiment: 'Bâtiment', vehicule: 'Véhicule', materiel: 'Matériel' }; /* Véhicule : demande de Mandiaye, 31/12/2026 (v1063) ; même liste dans le relais */
  var AKS = { terrain: 'Terrains', batiment: 'Bâtiments', vehicule: 'Véhicules', materiel: 'Matériel' };
  var MODES = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Banque' };
  var ORIGIN = { achat: 'Acheté', ancien: 'Déjà payé avant le logiciel', buy: 'Achat pour l\'entreprise', stock: 'Repris du stock', echange: 'Reçu en échange' };
  var UP = 'https://saloum-envoi.mbow72816.workers.dev/o/', PUB = 'https://medias.saloumuniversservices-groupe.com/';
  function sites() { return (window.SU_SITES || ['Cité Keur Gorgui']).filter(function (s) { return s !== 'Tous les lieux'; }); }
  function fail(e) { A().toast('Refusé (' + ((e && (e.code || e.message)) || 'erreur') + ')'); }
  function locked() { var a = A(); a.shell('patrimoine', '<div class="card"><div class="empty">Réservé au gérant.</div></div>'); }

  // ---------- Calculs ----------
  function buySum(b) { var paid = sum(b.pays, function (p) { return p.amount; }); return { total: +b.total || 0, paid: paid, left: Math.max(0, (+b.total || 0) - paid) }; }
  function assetSum(x) {
    var o = { buy: +x.buyPrice || 0, tva: +x.tva || 0, fees: sum(x.fees, function (f) { return f.amount; }), paid: sum(x.pays, function (p) { return p.amount; }) };
    o.cost = o.buy - o.tva + o.fees; /* la TVA récupérée n'est pas un coût (v997) */
    o.left = x.origin === 'achat' ? Math.max(0, o.buy - o.paid) : 0;
    o.sale = (x.sale && +x.sale.price) || 0; o.salePaid = sum(x.salePays, function (p) { return p.amount; });
    o.saleLeft = x.status === 'vendu' ? Math.max(0, o.sale - o.salePaid) : 0;
    o.gain = x.status === 'vendu' ? o.sale - o.cost : null;
    return o;
  }

  // ---------- Pour les comptes de caisse, le tableau de bord et la comptabilité ----------
  function list(q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { l.push(Object.assign({ id: d.id }, d.data())); }); return l; }).catch(function () { return []; }); }
  function mid(d) { return d ? new Date(d + 'T12:00:00').getTime() : Date.now(); }
  var ASSETACC = { terrain: '22', batiment: '23', vehicule: '245', materiel: '244' };
  var BUYACC = { durable: '244', fourniture: '605', amenagement: '624', perso: '4711' };
  window.SU_CORP = {
    sum: assetSum, KIND: AK,
    ACC: { '22': 'Terrains', '23': 'Bâtiments et aménagements', '244': 'Matériel et mobilier', '245': 'Matériel de transport', '4451': 'TVA récupérable sur immobilisations', '4452': 'TVA récupérable sur achats', '4711': 'Usage personnel à régulariser', '481': 'Fournisseurs d\'investissements', '485': 'Créances sur ventes de biens', '812': 'Valeur d\'achat des biens vendus', '822': 'Ventes de biens du patrimoine' },
    load: function () {
      var db = A().db;
      if (!allowed()) return Promise.resolve({ buys: [], assets: [] });
      return Promise.all([list(db.collection('companyBuys')), boss() ? list(db.collection('assets')) : []]).then(function (r) {
        return { buys: r[0].filter(function (b) { return b.status !== 'annulee'; }), assets: r[1].filter(function (x) { return x.status !== 'annule'; }) };
      });
    },
    /* Mouvements d'argent : { t, mode, amt, label }. */
    cash: function (D) {
      var mv = [];
      D.buys.forEach(function (b) { (b.pays || []).forEach(function (p) { mv.push({ at: p.at, acct: p.acct, site: b.site, t: mid(p.date), mode: p.mode, amt: -(+p.amount || 0), label: (b.kind === 'perso' ? 'Usage personnel ' : 'Achat pour l\'entreprise ') + (b.no || '') + (b.supplier ? ' · ' + b.supplier : '') }); }); });
      D.assets.forEach(function (x) {
        if (x.origin === 'achat') (x.pays || []).forEach(function (p) { if (p.old || p.mode === 'echange') return; /* payé avant le logiciel : déjà compté ; payé en échange (v1063) : aucun argent ne sort */ mv.push({ at: p.at, acct: p.acct, site: x.site, t: mid(p.date), mode: p.mode, amt: -(+p.amount || 0), label: 'Achat ' + (AK[x.kind] || 'bien').toLowerCase() + ' ' + (x.no || '') + ' · ' + (x.name || '') }); });
        (x.fees || []).forEach(function (f) { if (f.mode) mv.push({ at: f.at, acct: f.acct, site: x.site, t: mid(f.date), mode: f.mode, amt: -(+f.amount || 0), label: 'Frais ' + (x.no || '') + ' · ' + (f.label || '') }); });
        (x.salePays || []).forEach(function (p) { if (p.pour) return; /* donné pour acheter autre chose (v1063) : ce n'est pas de l'argent, et le bien reçu a déjà sa fiche */ mv.push({ at: p.at, acct: p.acct, site: x.site, t: mid(p.date), mode: p.mode, d: p.detail || '', bank: p.avcIn ? p.bank || '' : '', amt: +p.amount || 0, label: 'Vente du bien ' + (x.no || '') + ' · ' + (x.name || '') + (p.avcIn ? ' · payé avec l\'avance du client' : '') }); });
      });
      return mv;
    },
    /* Fournitures et aménagement : des dépenses de l'entreprise (le matériel durable et l'usage personnel n'en sont pas). */
    expenses: function (D) {
      return D.buys.filter(function (b) { return b.kind === 'fourniture' || b.kind === 'amenagement'; }).map(function (b) {
        return { id: 'ae-' + b.id, cat: b.kind === 'fourniture' ? 'fournitures' : 'entretien', act: 'commun', amount: (+b.total || 0) - (+b.tva || 0), date: b.date, mode: 'especes', note: (b.no || '') + ' · ' + (b.lines || []).map(function (l) { return l.label; }).join(', ').slice(0, 80), status: 'ok', corp: true };
      });
    },
    /* Écritures comptables : f(date, journal, pièce, libellé, lignes). */
    entries: function (D, TRESO, inDay, E) {
      var tr = function (m) { return TRESO[m] || '571'; };
      D.buys.forEach(function (b) {
        var acc = BUYACC[b.kind] || '658', sup = b.kind === 'durable' ? '481' : '401', lab = KIND[b.kind][0] + ' ' + (b.no || '') + (b.supplier ? ' · ' + b.supplier : '');
        if (inDay(b.date)) E(b.date, 'AC', b.no, lab, [{ acc: acc, d: (+b.total || 0) - (+b.tva || 0), c: 0 }].concat(+b.tva > 0 ? [{ acc: b.kind === 'durable' ? '4451' : '4452', d: +b.tva, c: 0 }] : [], [{ acc: sup, d: 0, c: +b.total || 0 }]));
        (b.pays || []).forEach(function (p) { if (inDay(p.date)) E(p.date, 'CA', b.no, 'Paiement ' + lab, [{ acc: sup, d: +p.amount || 0, c: 0 }, { acc: tr(p.mode), d: 0, c: +p.amount || 0 }]); });
      });
      D.assets.forEach(function (x) {
        var acc = ASSETACC[x.kind] || '244', lab = (AK[x.kind] || 'Bien') + ' ' + (x.no || '') + ' · ' + (x.name || ''), s = assetSum(x);
        if (x.origin === 'achat') {
          if (inDay(x.buyDate)) E(x.buyDate, 'AC', x.no, 'Achat ' + lab, [{ acc: acc, d: s.buy - s.tva, c: 0 }].concat(s.tva > 0 ? [{ acc: '4451', d: s.tva, c: 0 }] : [], [{ acc: '481', d: 0, c: s.buy }]));
          (x.pays || []).forEach(function (p) { if (!p.old && inDay(p.date)) E(p.date, 'CA', x.no, 'Paiement ' + lab, [{ acc: '481', d: +p.amount || 0, c: 0 }, { acc: tr(p.mode), d: 0, c: +p.amount || 0 }]); });
        }
        /* Reçu en échange (v1037) : payé par la vente d'autre chose, il sort du compte « biens reçus en paiement ». */
        if (x.origin === 'echange' && s.buy > 0 && inDay(x.buyDate)) E(x.buyDate, 'OD', x.no, 'Reçu en échange ' + lab, [{ acc: acc, d: s.buy, c: 0 }, { acc: '4718', d: 0, c: s.buy }]);
        (x.fees || []).forEach(function (f) { if (f.mode && inDay(f.date)) E(f.date, 'CA', x.no, 'Frais ' + lab + ' · ' + (f.label || ''), [{ acc: acc, d: +f.amount || 0, c: 0 }, { acc: tr(f.mode), d: 0, c: +f.amount || 0 }]); });
        if (x.status === 'vendu' && x.sale) {
          if (inDay(x.sale.date)) {
            E(x.sale.date, 'OD', x.no, 'Vente ' + lab, [{ acc: '485', d: s.sale, c: 0 }, { acc: '822', d: 0, c: s.sale }]);
            E(x.sale.date, 'OD', x.no, 'Sortie du patrimoine ' + lab, [{ acc: '812', d: s.cost, c: 0 }, { acc: acc, d: 0, c: s.cost }]);
          }
          (x.salePays || []).forEach(function (p) { if (inDay(p.date)) E(p.date, 'CA', x.no, 'Encaissement ' + lab, [{ acc: tr(p.mode), d: +p.amount || 0, c: 0 }, { acc: '485', d: 0, c: +p.amount || 0 }]); });
        }
      });
    }
  };

  // ---------- Morceaux d'écran partagés ----------
  function modeField(name, withLater, withOld, withX) {
    var l = Object.keys(MODES).map(function (k) { return [k, MODES[k]]; });
    if (withX) l.push(['echange', 'Échange (véhicule, terrain, autre)']);
    if (withLater) l.push(['credit', 'À crédit (payer plus tard)']);
    if (withOld) l.push(['ancien', 'Déjà payé avant le logiciel']);
    return '<div class="field"><span>Payé par</span><div class="roles">' + l.map(function (m, i) { return '<label class="choice"><input type="radio" name="' + name + '" value="' + m[0] + '"' + (i === 0 ? ' checked' : '') + '><b>' + m[1] + '</b></label>'; }).join('') + '</div></div>';
  }
  function inp(id, label, v, extra) { return '<label class="field"><span>' + label + '</span><input class="input" id="' + id + '" value="' + A().esc(v == null ? '' : v) + '" ' + (extra || 'maxlength="80"') + '></label>'; }
  function kpi(t, v, s, cls) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + v + '</div>' + (s ? '<div class="small muted">' + s + '</div>' : '') + '</div>'; }
  function row(l, v, strong) { return '<div class="item"><span class="grow' + (strong ? '' : ' muted') + '">' + (strong ? '<b>' + l + '</b>' : l) + '</span>' + (strong ? '<b style="font-size:17px">' + v + '</b>' : '<span>' + v + '</span>') + '</div>'; }
  function shrink(file, max) {
    return new Promise(function (ok, ko) {
      var i = new Image(), u = URL.createObjectURL(file);
      i.onload = function () { var k = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(i.naturalWidth * k); cv.height = Math.round(i.naturalHeight * k); cv.getContext('2d').drawImage(i, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u); cv.toBlob(function (b) { b ? ok(b) : ko(new Error('image')); }, 'image/jpeg', 0.85); };
      i.onerror = function () { URL.revokeObjectURL(u); ko(new Error('image')); }; i.src = u;
    });
  }
  function sendPhotos(files, ref, dir, st, after) {
    var a = A(), done = 0; if (!files.length) return; st.textContent = 'Envoi de ' + files.length + ' photo(s)…';
    firebase.auth().currentUser.getIdToken().then(function (tok) {
      return files.reduce(function (pr, f, k) {
        return pr.then(function () { return shrink(f, 1600); }).then(function (blob) {
          var path = 'photos/' + dir + '/' + Date.now() + '-' + k + '.jpg';
          return fetch(UP + path, { method: 'PUT', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'image/jpeg' }, body: blob }).then(function (res) {
            if (!res.ok) throw new Error('envoi ' + res.status); done++;
            return ref.update({ photos: firebase.firestore.FieldValue.arrayUnion({ url: PUB + path, path: path, at: Date.now(), by: a.S.email }), updatedAt: Date.now() });
          });
        });
      }, Promise.resolve());
    }).then(function () { st.textContent = ''; a.toast(done + ' photo(s) ajoutée(s)'); if (after) after(); }).catch(function (e) { st.textContent = 'Envoi impossible (' + (e.message || 'erreur') + '). ' + done + ' photo(s) ajoutée(s).'; });
  }
  function photoCard(ph, empty) {
    var a = A(), esc = a.esc; ph = ph || [];
    return '<div class="card"><div class="card-h"><span>Photos et papiers <span class="muted small">' + ph.length + '</span></span><label class="btn sm" style="cursor:pointer">' + 'Ajouter des photos<input type="file" id="phIn" accept="image/*" multiple hidden></label></div>' +
      (ph.length ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px;padding:12px">' + ph.map(function (x) { return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener"><img src="' + esc(x.url) + '" alt="Photo" loading="lazy" style="width:100%;height:96px;object-fit:cover;border-radius:8px;display:block"></a>'; }).join('') + '</div>' : '<div class="empty">' + empty + '</div>') +
      '<div class="small muted" id="phSt" style="padding:0 14px 10px"></div></div>';
  }
  /* Petite feuille « un paiement » : montant, mode, date. */
  function coAct(x) { return x.company === 'SA' ? 'auto' : x.company === 'SUNUS' ? 'suns' : ''; }
  function paySheet(title, max, hint, save, site, how, act) {
    var a = A();
    a.sheet('<h2>' + title + '</h2>' + (hint ? '<div class="small muted">' + hint + '</div>' : '') +
      '<div class="grid2f">' + inp('yA', 'Montant (F)', max || '', 'type="number" inputmode="numeric" min="0"') + inp('yD', 'Date', today(), 'type="date"') + '</div>' + modeField('ym') + '<div data-acct></div>' +
      '<button class="btn full" id="yOk">Enregistrer</button>', function (el, close) {
        var busy = false; window.SU_ACCT.mount(el, site || '', how, act || ''); var FE = window.SU_FRAIS(el, { sel: 'ym', dir: how ? 'in' : 'out', amt: function () { return num(el.querySelector('#yA').value); }, act: act || 'commun', acct: function () { return window.SU_ACCT.read(el); }, day: function () { return el.querySelector('#yD').value; }, what: String(title).replace(/<[^>]*>/g, '') });
        el.querySelector('#yOk').onclick = function () {
          var am = num(el.querySelector('#yA').value); if (!am) return a.toast('Écrivez le montant');
          if (max && am > max) return a.toast('Le reste est de ' + a.fmt(max) + ' F');
          if (busy) return; if (!how && window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: el.querySelector('input[name=ym]:checked').value, a: am }], acct: window.SU_ACCT.read(el), what: 'Payer' })) return; busy = true;
          save({ id: uid(), amount: am, mode: el.querySelector('input[name=ym]:checked').value, acct: window.SU_ACCT.read(el), at: Date.now(), date: el.querySelector('#yD').value || today(), by: a.S.email }).then(function () { close(); FE.save(); }).catch(function (e) { busy = false; fail(e); });
        };
      });
  }

  /* ---------- L'argent reçu pour un bien vendu (Cheikh, 30/12/2026, v1036), ici et dans js/revente.js ---------- */
  /* Un seul bloc pour « Vendre » et « Encaisser » : l'avance du client, un moyen, plusieurs moyens, ou un échange (il donne un véhicule, un terrain, une marchandise…).
     o = { key: f() sa fiche client, max: f() la somme à payer, full: true = remplir avec tout ce qui reste, site, act, day: f(), what: f(), on: f() à chaque changement }. */
  var RNM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque' };
  function recvBox() {
    var l = Object.keys(RNM).map(function (k) { return [k, RNM[k]]; }).concat([['echange', 'Échange (véhicule, terrain, marchandise…)'], ['plus', 'Plusieurs moyens']]);
    return '<div id="rvAv" hidden></div>' + inp('rvA', 'Il donne maintenant (F)', '', 'type="number" inputmode="numeric" min="0" placeholder="0 si rien"') +
      '<div class="field"><span>Payé par</span><div class="roles">' + l.map(function (m, i) { return '<label class="choice"><input type="radio" name="rvm" value="' + m[0] + '"' + (i === 0 ? ' checked' : '') + '><b>' + m[1] + '</b></label>'; }).join('') + '</div></div>' +
      '<div id="rvM" hidden></div><div data-acct></div><div class="card list" style="margin:8px 0"><div class="item"><span class="grow"><b>Reste à encaisser</b></span><b id="rvL">—</b></div></div>';
  }
  function recv(el, o) {
    var a = A(), $ = function (i) { return el.querySelector('#' + i); }, AV = window.SU_AVANCE && window.SU_AVANCE.bien, B = null, MP = null, MT = -1, hand = false;
    var mode = function () { var c = el.querySelector('input[name=rvm]:checked'); return c ? c.value : ''; }, multi = function () { var m = mode(); return m === 'echange' || m === 'plus'; }, max = function () { return Math.max(0, Math.round(+o.max() || 0)); };
    var lines = function () { return multi() ? (MP ? MP.get() : []) : num($('rvA').value) ? [{ m: mode(), a: num($('rvA').value) }] : []; }, cash = function () { return sum(lines(), function (l) { return l.a; }); }, av = function () { return B ? B.amt() : 0; }, left = function () { return max() - cash() - av(); };
    var paint = function () {
      if (o.full && !hand && !multi()) $('rvA').value = Math.max(0, max() - av()) || '';
      var T = Math.max(0, max() - av()); if (MP && MP.setTotal && T !== MT) { MT = T; MP.setTotal(T); }
      var l = left(), n = $('rvL'); n.textContent = !max() ? '—' : l < 0 ? a.fmt(-l) + ' F de trop' : l ? a.fmt(l) + ' F' : 'tout est payé'; n.style.color = l < 0 ? '#c1502a' : ''; if (o.on) o.on(l);
    };
    window.SU_ACCT.mount(el, o.site || '', 'in', o.act || '');
    var FE = window.SU_FRAIS(el, { sel: 'rvm', dir: 'in', amt: function () { return multi() ? 0 : num($('rvA').value); }, off: function () { return multi() || !num($('rvA').value); }, act: o.act || 'commun', acct: function () { return window.SU_ACCT.read(el); }, day: o.day, what: o.what });
    B = AV ? AV.box($('rvAv'), { key: o.key, max: function () { return max() - (o.full && !hand && !multi() ? 0 : cash()); }, on: paint }) : null;
    var fit = function () { if (B) B.fit(); paint(); };
    $('rvA').addEventListener('input', function () { hand = true; fit(); });
    ['input', 'change', 'click'].forEach(function (ev) { $('rvM').addEventListener(ev, function () { setTimeout(fit, 0); }); });
    el.addEventListener('change', function (e) {
      if (!e.target || e.target.name !== 'rvm') return; var xg = mode() === 'echange', on = multi(); if (MP && MP.start !== (xg ? 'echange' : '')) MP = null;
      $('rvM').hidden = !on; $('rvA').closest('.field').hidden = on; if (on && !MP) { MT = Math.max(0, max() - av()); MP = a.multiPay($('rvM'), MT, null, xg ? 'echange' : ''); MP.start = xg ? 'echange' : ''; } fit();
    });
    paint(); if (B) B.load();
    return {
      load: function () { if (B) B.load(); }, fit: fit, av: av, cash: cash, acct: function () { return window.SU_ACCT.read(el); }, fees: function () { FE.save(); },
      bad: function () {
        var L = lines(), b = B ? B.bad() : ''; if (b) return b; if (multi()) { if (!L.length) return mode() === 'echange' ? 'Écrivez ce qu\'il donne en échange et sa valeur' : 'Écrivez le montant de chaque moyen de paiement'; b = a.mpBad(L); if (b) return b; }
        else if (L.length && !L[0].m) return 'Choisissez comment c\'est payé'; return left() < 0 ? 'C\'est ' + a.fmt(-left()) + ' F de trop' : '';
      },
      pays: function (d) { var ac = window.SU_ACCT.read(el); return lines().map(function (l) { return Object.assign({ id: uid(), amount: l.a, mode: l.m, acct: ac, at: Date.now(), date: d || today(), by: a.S.email, byName: a.myName() }, l.d ? { detail: String(l.d).slice(0, 120) } : {}); }); }
    };
  }
  function payTxt(p) { var d = frD(p.date); return p.avcIn ? 'Payé avec son avance le ' + d + ' · reçue en ' + (RNM[p.mode] || p.mode) : p.mode === 'echange' ? 'Reçu en échange le ' + d + (p.detail ? ' · ' + p.detail : '') : 'Encaissé le ' + d + ' · ' + (RNM[p.mode] || p.mode); }
  /* « Encaisser » un bien déjà vendu : save(paiements) écrit, useA(somme, compte) prend le reste sur son avance. */
  function cashSheet(o) {
    var a = A(); a.sheet('<h2>' + o.title + '</h2><div class="small muted">Reste à encaisser : ' + a.fmt(o.left) + ' F</div>' + inp('rvD', 'Date', today(), 'type="date"') + recvBox() + '<button class="btn full" id="rvOk">Enregistrer</button>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); }, busy = false, V = recv(el, { key: function () { return o.key || ''; }, max: function () { return o.left; }, full: true, site: o.site, act: o.act, day: function () { return $('rvD').value; }, what: o.what });
      $('rvOk').onclick = function () {
        var vA = V.av(), ac = V.acct(), b = V.bad(), L; if (b) return a.toast(b); L = V.pays($('rvD').value); if (!L.length && !vA) return a.toast('Écrivez le montant'); if (busy) return; busy = true;
        (L.length ? o.save(L) : Promise.resolve()).then(function () { if (L.length) V.fees(); troc(L); if (!vA) { close(); a.toast('Encaissement enregistré'); return; } return o.useA(vA, ac).then(function (j) { close(); a.toast((j && j.msg) || 'Avance utilisée'); }, function (e) { busy = false; if (L.length) close(); a.toast((L.length ? 'Encaissement enregistré, mais l' : 'L') + '\'avance n\'est PAS utilisée (' + ((e && e.error) || 'pas de réseau') + ') : réessayez'); }); }).catch(function (e) { busy = false; fail(e); });
      };
    });
  }
  /* L'acheteur était écrit à la main (avant la v1036) : on le relie à sa fiche client. */
  function whoSheet(sale, save) {
    var a = A(); a.sheet('<h2>Relier à sa fiche client</h2><div class="small muted">Acheteur : ' + a.esc(sale.buyer || '—') + '. Il pourra alors payer avec son avance.</div><div class="field"><span>Quel client ?</span><div id="wPk"></div></div><button class="btn full" id="wOk">Enregistrer</button>', function (el, close) {
      var PK = window.SU_PICK.mount(el.querySelector('#wPk'), { vehicle: 'none' });
      el.querySelector('#wOk').onclick = function () {
        var btn = this, ck = PK.check({ client: true }), g = PK.get(), k = window.SU_AVANCE.bien.key(g); if (ck) return a.toast(ck); if (!k) return a.toast('Écrivez le téléphone du client');
        btn.disabled = true; PK.save().catch(function () {}).then(function () { return save({ buyer: String(g.client.name || sale.buyer || '').slice(0, 80), phone: String(g.client.phone || '').slice(0, 20), key: k }); }).then(function () { close(); a.toast('Vente reliée à sa fiche'); }).catch(function (e) { btn.disabled = false; fail(e); });
      };
    });
  }
  /* Ce qui revient au client quand la vente est annulée : son avance (toute seule), ce qu'il a donné en échange, l'argent. */
  function backHTML(L, where) {
    var a = A(), it = function (t, s, m, r) { return '<div class="item" style="padding:10px 0"><span class="grow"><b>' + t + '</b><div class="small muted">' + s + '</div></span><b' + (r ? ' style="color:#c1502a"' : '') + '>' + a.fmt(m) + ' F</b></div>'; }, S = function (f) { return sum(L.filter(f), function (p) { return p.amount; }); };
    var c = S(function (p) { return !p.avcIn && p.mode !== 'echange'; }), v = S(function (p) { return p.avcIn; });
    return (c > 0 ? it('Argent déjà encaissé', 'à rendre à l\'acheteur : il sort ' + where, c, 1) : '') + L.filter(function (p) { return p.mode === 'echange'; }).map(function (p) { return it('Reçu en échange', a.esc(p.detail || 'bien reçu') + ' : à lui rendre', p.amount, 1); }).join('') + (v > 0 ? it('Payé avec son avance', 'elle revient à son nom toute seule, dans « Avances des clients »', v) : '');
  }
  /* Payé en échange : on demande tout de suite où va le bien reçu (js/troc.js). */
  function troc(L) { if (window.SU_TROC) window.SU_TROC.after((L || []).filter(function (p) { return p.mode === 'echange'; }).map(function (p) { return p.id; })); }
  window.SU_BIEN = { troc: troc, box: recvBox, recv: recv, txt: payTxt, cash: cashSheet, who: whoSheet, back: backHTML };

  // =====================================================================
  //  ACHATS POUR L'ENTREPRISE
  // =====================================================================
  var bf = 'tous';
  window.SU_VIEWS.achatsent = function () {
    var a = A(), esc = a.esc, buys = [];
    if (!allowed()) return locked();
    a.shell('achatsent', '<div class="stack"><div class="head"><div><h1>Achats pour l\'entreprise</h1><div class="muted">Ce que l\'entreprise achète pour travailler, pas pour revendre : outils, caméras, ordinateurs, tenues, aménagement. Rien de tout cela n\'entre dans le stock à vendre.</div></div><button class="btn" id="bN">' + 'Nouvel achat</button></div>' +
      '<div id="bK" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px"></div>' +
      '<div class="chips" id="bF">' + [['tous', 'Tous']].concat(Object.keys(KIND).map(function (k) { return [k, KIND[k][0]]; })).map(function (x) { return '<button class="chip' + (bf === x[0] ? ' on' : '') + '" data-f="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card list" id="bL"><div class="empty">Chargement…</div></div></div>');
    var draw = function () {
      var el = document.getElementById('bL'); if (!el) return;
      var y = today().slice(0, 4), T = { durable: 0, dep: 0, perso: 0, left: 0 };
      buys.forEach(function (b) { if (b.status === 'annulee') return; var s = buySum(b), ht = s.total - (+b.tva || 0); T.left += s.left; if (String(b.date).slice(0, 4) !== y) return; if (b.kind === 'durable') T.durable += ht; else if (b.kind === 'perso') T.perso += s.total; else T.dep += ht; }); /* hors TVA quand elle se récupère (v997) */
      var bKE = document.getElementById('bK'); if (bKE) bKE.innerHTML = kpi('Matériel durable · ' + y, a.fmt(T.durable) + ' F', 'rangé dans le patrimoine') + kpi('Fournitures et aménagement · ' + y, a.fmt(T.dep) + ' F', 'compté dans les dépenses') +
        kpi('Usage personnel · ' + y, a.fmt(T.perso) + ' F', 'à part, hors des dépenses', T.perso ? 'warn' : '') + (T.left ? kpi('Reste à payer', a.fmt(T.left) + ' F', 'achats à crédit', 'warn') : '');
      var rows = buys.filter(function (b) { return bf === 'tous' || b.kind === bf; });
      el.innerHTML = rows.length ? rows.map(function (b) {
        var s = buySum(b), off = b.status === 'annulee';
        return '<a class="item' + (off ? ' alert' : '') + '" href="#" data-b="' + esc(b.id) + '"><div class="grow"><b>' + esc((b.lines || []).map(function (l) { return l.label; }).join(', ') || 'Achat') + '</b><div class="small muted">' + esc(b.no || '') + ' · ' + frD(b.date) + (b.supplier ? ' · ' + esc(b.supplier) : '') + (off ? ' · annulé : ' + esc(b.cancelReason || '') : '') + '</div></div>' +
          '<b>' + a.fmt(s.total) + ' F</b>' + (!off && s.left ? '<span class="badge out">reste ' + a.fmt(s.left) + ' F</span>' : '') + '<span class="badge ' + (b.kind === 'perso' ? 'warn' : b.kind === 'durable' ? 'info' : 'grey') + '">' + KIND[b.kind][0] + '</span></a>';
      }).join('') : '<div class="empty">' + (buys.length ? 'Aucun achat pour ce choix.' : 'Aucun achat pour le moment. Touchez « Nouvel achat » pour noter le premier.') + '</div>';
      el.querySelectorAll('[data-b]').forEach(function (n) { n.onclick = function (e) { e.preventDefault(); var b = buys.filter(function (x) { return x.id === n.dataset.b; })[0]; if (b) buyView(b); }; });
    };
    document.getElementById('bF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; bf = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    document.getElementById('bN').onclick = buySheet;
    a.sub(a.live('companyBuys').onSnapshot(function (q) { buys = []; q.forEach(function (d) { buys.push(Object.assign({ id: d.id }, d.data())); }); buys.sort(function (x, y) { return String(y.date).localeCompare(String(x.date)) || (y.createdAt || 0) - (x.createdAt || 0); }); draw(); },
      function (e) { var el = document.getElementById('bL'); if (el) el.innerHTML = '<div class="empty">Lecture impossible (' + esc(e.code || 'erreur') + ').</div>'; }));
  };

  function buySheet() {
    var a = A(), esc = a.esc, lines = [{ label: '', qty: 1, price: 0 }];
    a.sheet('<h2>Nouvel achat pour l\'entreprise</h2>' +
      '<div class="field"><span>Ce que c\'est</span><div class="roles">' + Object.keys(KIND).map(function (k, i) { return '<label class="choice"><input type="radio" name="bk" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + KIND[k][0] + '</b><span class="small muted" style="display:block">' + KIND[k][1] + '</span></label>'; }).join('') + '</div></div>' +
      '<div class="at-sec">Articles achetés</div><div id="bLi"></div><button class="btn ghost sm" id="bAdd" type="button">' + 'Ajouter une ligne</button>' +
      '<div class="item" style="margin-top:8px"><span class="grow"><b id="bTl">Total</b></span><b style="font-size:17px" id="bTot">0 F</b></div>' + (window.SU_TVA ? window.SU_TVA.box({}) : '') +
      '<div class="grid2f">' + inp('bS', 'Fournisseur', '') + '<label class="field"><span>Pour quel lieu</span><select class="input" id="bSi">' + sites().map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="grid2f">' + inp('bD', 'Date', today(), 'type="date"') + inp('bNo', 'Note', '', 'maxlength="160"') + '</div>' + modeField('bm', true) + '<div data-acct></div>' +
      '<div class="small muted">La photo de la facture s\'ajoute juste après, en ouvrant l\'achat.</div>' +
      '<button class="btn full" id="bOk">Enregistrer l\'achat</button>',
      function (el, close) {
        var $ = function (s) { return el.querySelector(s); }, busy = false;
        var read = function () { el.querySelectorAll('[data-i]').forEach(function (r) { var l = lines[+r.dataset.i]; l.label = r.querySelector('.bl').value.trim().slice(0, 80); l.qty = num(r.querySelector('.bq').value); l.price = num(r.querySelector('.bp').value); }); };
        var tot = function () { read(); var t = sum(lines, function (l) { return l.qty * l.price; }); $('#bTot').textContent = a.fmt(t) + ' F'; return t; }, I = null, co = '';
        var draw = function () {
          $('#bLi').innerHTML = lines.map(function (l, i) {
            return '<div data-i="' + i + '" style="border:1px solid #d9dfd6;border-radius:10px;padding:8px;margin-bottom:8px"><div class="row" style="gap:6px"><input class="input bl grow" placeholder="Désignation : perceuse, caméra, tenue…" maxlength="80" value="' + esc(l.label) + '">' + (lines.length > 1 ? '<button class="x-btn btn-retirer" type="button" data-x="' + i + '" aria-label="Enlever la ligne">Retirer</button>' : '') + '</div>' +
              '<div class="grid2f" style="margin-top:6px"><label class="field"><span>Quantité</span><input class="input bq" type="number" inputmode="numeric" min="1" value="' + (l.qty || 1) + '"></label><label class="field"><span>Prix unitaire (F)</span><input class="input bp" type="number" inputmode="numeric" min="0" value="' + (l.price || '') + '"></label></div></div>';
          }).join('');
          el.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { read(); lines.splice(+b.dataset.x, 1); draw(); }; });
          el.querySelectorAll('.bq,.bp').forEach(function (n) { n.oninput = function () { tot(); if (I) I.paint(); }; });
          tot(); if (I) I.paint();
        };
        draw();
        /* La société et la TVA (Cheikh, 25/12/2026, v997) : l'argent sort du compte de la société choisie. */
        var acc = function () { window.SU_ACCT.mount(el, $('#bSi') ? $('#bSi').value : '', '', co === 'SA' ? 'auto' : co === 'SUNUS' ? 'suns' : ''); };
        if (window.SU_TVA) { I = window.SU_TVA.bind(el, { base: tot, day: today(), no: function () { return $('input[name=bk]:checked').value === 'perso' ? 'Achat pour la maison : sa TVA ne se récupère pas.' : ''; }, onCo: function (c) { co = c; acc(); }, on: function (r) { $('#bTl').textContent = r.how === 'plus' ? 'Total hors TVA' : r.how === 'dans' ? 'Total, TVA comprise' : 'Total'; } });
          el.querySelectorAll('input[name=bk]').forEach(function (n) { n.addEventListener('change', I.paint); }); if ($('#tvJ')) { $('#tvJ').value = today(); $('#bD').addEventListener('change', function () { $('#tvJ').value = this.value; }); } }
        acc(); if ($('#bSi')) $('#bSi').onchange = acc;
        var FE = window.SU_FRAIS(el, { sel: 'bm', amt: function () { var v = I ? I.get() : null; return v && !v.err ? v.total : tot(); }, act: function () { return co === 'SA' ? 'auto' : 'suns'; }, acct: function () { return window.SU_ACCT.read(el); }, day: function () { return $('#bD').value; }, what: function () { return 'achat pour l\'entreprise' + ($('#bS').value.trim() ? ', ' + $('#bS').value.trim() : ''); } });
        $('#bAdd').onclick = function () { read(); lines.push({ label: '', qty: 1, price: 0 }); draw(); };
        $('#bOk').onclick = function () {
          var total = tot(), kind = $('input[name=bk]:checked').value, mode = $('input[name=bm]:checked').value, date = $('#bD').value || today();
          var L = lines.filter(function (l) { return l.label && l.qty > 0; });
          if (!L.length) return a.toast('Écrivez ce qui a été acheté');
          if (L.some(function (l) { return !(l.price > 0); })) return a.toast('Écrivez le prix de chaque ligne');
          var V = I ? I.get() : null, typed = total; if (V && V.err) return a.toast(V.err); if (V) total = V.total; var kH = V && V.tva && typed ? V.ht / typed : 1; /* le bien rangé dans le patrimoine vaut son prix hors TVA */
          if (busy) return; if (mode !== 'credit' && window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: mode, a: total }], acct: window.SU_ACCT.read(el), act: co === 'SA' ? 'auto' : 'suns', to: $('#bS').value.trim(), what: 'Achat pour l\'entreprise' })) return; busy = true;
          window.SU_NEXTNO('AE-', 'ae-' + new Date().getFullYear()).then(function (no) {
            var ref = a.db.collection('companyBuys').doc(), now = Date.now(), sup = $('#bS').value.trim().slice(0, 80), site = $('#bSi').value;
            var D = Object.assign(V ? window.SU_TVA.fields(V) : {}, { no: no, kind: kind, lines: L, total: total, supplier: sup, site: site, date: date, note: $('#bNo').value.trim().slice(0, 160), photos: [],
              pays: mode === 'credit' ? [] : [{ id: uid(), amount: total, mode: mode, acct: window.SU_ACCT.read(el), at: Date.now(), date: date, by: a.S.email }], status: 'ok', by: a.S.email, byName: a.myName(), createdAt: now, updatedAt: now });
            var write = function (o) { var b = a.db.batch(); b.set(ref, o); if (kind === 'durable') L.forEach(function (l, i) {
              b.set(a.db.collection('assets').doc(), { no: no + '-' + (i + 1), kind: 'materiel', name: l.label, qty: l.qty, place: '', area: '', site: site, note: '', buyDate: date, seller: sup, sellerPhone: '', buyPrice: Math.round(l.qty * l.price * kH),
                fees: [], pays: [], salePays: [], photos: [], origin: 'buy', srcBuy: ref.id, srcNo: no, status: 'garde', by: a.S.email, byName: a.myName(), createdAt: now, updatedAt: now });
            }); return b.commit(); };
            return (V ? window.SU_TVA.safe('companyBuys', ref.id, D, V, write) : write(D)).then(function () { if (window.SU_TVA) window.SU_TVA.again(); a.log('achat', a.myName() + ' a noté un achat pour l\'entreprise ' + no + ' (' + KIND[kind][0] + ') · ' + a.fmt(total) + ' F' + (V && V.tva ? ', dont TVA ' + a.fmt(V.tva) + ' F' : '')); close(); a.toast(kind === 'durable' ? 'Enregistré et rangé dans le patrimoine' : 'Achat enregistré'); FE.save(); });
          }).catch(function (e) { busy = false; fail(e); });
        };
      });
  }

  function buyView(b) {
    var a = A(), esc = a.esc, s = buySum(b), off = b.status === 'annulee', ref = a.db.collection('companyBuys').doc(b.id);
    a.sheet('<h2>' + esc(b.no || 'Achat') + ' · ' + KIND[b.kind][0] + '</h2>' +
      '<div class="small muted">' + frD(b.date) + (b.supplier ? ' · ' + esc(b.supplier) : '') + ' · ' + esc(b.site || '') + ' · noté par ' + esc(b.byName || b.by || '') + (b.note ? ' · ' + esc(b.note) : '') + '</div>' +
      (off ? '<div class="badge out" style="margin:8px 0">Annulé : ' + esc(b.cancelReason || '') + '</div>' : '') +
      '<div class="card list" style="margin-top:10px">' + (b.lines || []).map(function (l) { return '<div class="item"><span class="grow">' + esc(l.label) + '<div class="small muted">' + a.fmt(l.qty) + ' × ' + a.fmt(l.price) + ' F</div></span><b>' + a.fmt(l.qty * l.price) + ' F</b></div>'; }).join('') +
      (window.SU_TVA ? window.SU_TVA.rows(b, s.total) : '') + row(b.tva > 0 ? 'Total, TVA comprise' : 'Total', a.fmt(s.total) + ' F', true) + window.SU_NEUF(b.pays).map(function (p) { return row('Payé le ' + frD(p.date) + ' · ' + (MODES[p.mode] || p.mode), a.fmt(p.amount) + ' F'); }).join('') + (s.left && !off ? row('Reste à payer', '<b style="color:#c1502a">' + a.fmt(s.left) + ' F</b>') : '') + '</div>' +
      (b.kind === 'perso' ? '<div class="small muted" style="margin-top:8px">Usage personnel : cet argent est sorti de la caisse mais n\'est pas compté dans les dépenses de l\'entreprise. Le comptable décide comment le régulariser.</div>' : '') +
      (b.kind === 'durable' ? '<div class="small muted" style="margin-top:8px">Ce matériel est rangé dans le patrimoine de l\'entreprise' + (boss() ? ' : <a href="#/patrimoine">voir</a>' : '') + '.</div>' : '') +
      (off ? '' : photoCard(b.photos, 'Aucune photo. Ajoutez la facture ou le reçu.')) +
      (off ? '' : (s.left ? '<button class="btn full" id="bvPay">Payer le reste</button>' : '') + (window.SU_TVA && b.tvaHow !== 'plus' ? '<button class="btn ghost full" id="bvTv" style="margin-top:8px">Société et TVA de cet achat</button>' : '') + (a.S.owner ? '<button class="btn ghost danger full" id="bvX" style="margin-top:8px">Annuler cet achat</button>' : '')) +
      '<button class="btn ghost full" id="bvC" style="margin-top:8px">Fermer</button>',
      function (el, close) {
        var on = function (id, f) { var n = el.querySelector('#' + id); if (n) n.onclick = f; };
        on('bvC', close);
        on('bvTv', function () { window.SU_TVA.edit('companyBuys', b, function () { ref.get().then(function (d) { if (!d.exists) return; close(); buyView(Object.assign({ id: d.id }, d.data())); }); }); });
        /* Règle du Retour (v956) : « Payer » et « Annuler l'achat » s'ouvrent par-dessus ; le Retour ramène à cet achat ; payé, il se refait avec ce qui reste. */
        on('bvPay', function () { paySheet('Payer ' + (b.no || ''), s.left, 'Reste à payer : ' + a.fmt(s.left) + ' F', function (p) { return ref.update({ pays: firebase.firestore.FieldValue.arrayUnion(p), updatedAt: Date.now() }).then(function () { a.log('argent', a.myName() + ' a payé ' + a.fmt(p.amount) + ' F sur l\'achat ' + b.no); a.toast('Paiement enregistré');
          ref.get().then(function (d) { if (!d.exists) return; close(); buyView(Object.assign({ id: d.id }, d.data())); }).catch(function () { close(); }); }); }, b.site, '', coAct(b)); });
        on('bvX', function () {
          a.sheet('<h2>Annuler l\'achat ' + esc(b.no || '') + ' ?</h2><div class="small muted">L\'argent revient dans les comptes de caisse.' + (b.kind === 'durable' ? ' Le matériel sort du patrimoine.' : '') + '</div><label class="field"><span>Motif</span><input class="input" id="zW" maxlength="120"></label><button class="btn danger full" id="zGo">Annuler l\'achat</button>', function (e2, close2) {
            var busy = false;
            e2.querySelector('#zGo').onclick = function () {
              var why = e2.querySelector('#zW').value.trim(); if (why.length < 3) return a.toast('Écrivez le motif'); if (busy) return; busy = true;
              a.db.collection('assets').where('srcBuy', '==', b.id).get().then(function (q) {
                var bt = a.db.batch(), now = Date.now(); bt.update(ref, { status: 'annulee', cancelReason: why, cancelBy: a.S.email, updatedAt: now });
                q.forEach(function (d) { if (d.data().status !== 'vendu') bt.update(d.ref, { status: 'annule', cancelReason: 'Achat ' + b.no + ' annulé', updatedAt: now }); });
                return bt.commit();
              }).then(function () { a.log('annulation', a.myName() + ' a annulé l\'achat pour l\'entreprise ' + b.no + ' (' + why + ')'); close2(); close(); a.toast('Achat annulé'); }).catch(function (e) { busy = false; fail(e); });
            };
          });
        });
        var f = el.querySelector('#phIn'); if (f) f.onchange = function () { sendPhotos([].slice.call(this.files || []).slice(0, 6), ref, 'ae-' + b.id, el.querySelector('#phSt'), function () { ref.get().then(function (d) { if (!d.exists) return; close(); buyView(Object.assign({ id: d.id }, d.data())); }); }); };
      });
  }

  // =====================================================================
  //  PATRIMOINE
  // =====================================================================
  var af = 'tous';
  window.SU_VIEWS.patrimoine = function (arg) {
    if (!boss()) return locked();
    if (arg) return viewAsset(arg);
    var a = A(), esc = a.esc, L = [];
    a.shell('patrimoine', '<div class="stack"><div class="head"><div><h1>Patrimoine de l\'entreprise</h1><div class="muted">Ce que l\'entreprise possède pour travailler et s\'agrandir : terrains, bâtiments, véhicules, matériel. Ce n\'est pas du stock à vendre, mais un bien peut être vendu un jour.</div></div>' +
      '<div class="row">' + (a.S.owner ? '<button class="btn ghost" id="pMv">Reprendre les terrains du stock</button>' : '') + '<button class="btn" id="pN">' + 'Ajouter un bien</button></div></div>' +
      '<div id="pK" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px"></div>' +
      '<div class="chips" id="pF">' + [['tous', 'Tous les biens gardés'], ['terrain', 'Terrains'], ['batiment', 'Bâtiments'], ['vehicule', 'Véhicules'], ['materiel', 'Matériel'], ['vendu', 'Vendus']].map(function (x) { return '<button class="chip' + (af === x[0] ? ' on' : '') + '" data-f="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card list" id="pL"><div class="empty">Chargement…</div></div></div>');
    var draw = function () {
      var el = document.getElementById('pL'); if (!el) return;
      var y = today().slice(0, 4), T = { val: 0, n: 0, gain: 0, sold: 0, left: 0, due: 0 }, by = {};
      L.forEach(function (x) { if (x.status === 'annule') return; var s = assetSum(x); T.left += s.left; T.due += s.saleLeft; if (x.status === 'vendu') { if (String((x.sale || {}).date).slice(0, 4) === y) { T.gain += s.gain; T.sold++; } } else { T.val += s.cost; T.n++; by[x.kind] = (by[x.kind] || 0) + s.cost; } });
      var pKE = document.getElementById('pK'); if (pKE) pKE.innerHTML = kpi('Valeur d\'achat totale', a.fmt(T.val) + ' F', T.n + ' bien(s) gardé(s)') +
        Object.keys(AKS).filter(function (k) { return by[k]; }).map(function (k) { return kpi(AKS[k], a.fmt(by[k]) + ' F', ''); }).join('') +
        (T.sold ? kpi('Gain sur les biens vendus · ' + y, (T.gain < 0 ? '− ' : '') + a.fmt(Math.abs(T.gain)) + ' F', T.sold + ' bien(s) vendu(s)', T.gain < 0 ? 'warn' : 'ok') : '') +
        (T.left ? kpi('Reste à payer', a.fmt(T.left) + ' F', 'sur les biens achetés', 'warn') : '') + (T.due ? kpi('Reste à encaisser', a.fmt(T.due) + ' F', 'sur les biens vendus', 'warn') : '');
      var rows = L.filter(function (x) { return x.status !== 'annule' && (af === 'vendu' ? x.status === 'vendu' : x.status !== 'vendu' && (af === 'tous' || x.kind === af)); });
      el.innerHTML = rows.length ? rows.map(function (x) {
        var s = assetSum(x);
        return '<a class="item" href="#/patrimoine/' + esc(x.id) + '"><div class="grow"><b>' + esc(x.name || AK[x.kind]) + (x.qty > 1 ? ' × ' + a.qty(x.qty) : '') + '</b><div class="small muted">' + esc(x.no || '') + ' · ' + AK[x.kind] + (x.place ? ' · ' + esc(x.place) : '') + (x.area ? ' · ' + esc(x.area) : '') + (x.buyDate ? ' · acheté le ' + frD(x.buyDate) : '') + '</div></div>' +
          '<b>' + a.fmt(x.status === 'vendu' ? s.sale : s.cost) + ' F</b>' + (x.status === 'vendu' ? '<span class="badge ' + (s.gain < 0 ? 'out' : 'ok') + '">' + (s.gain < 0 ? '− ' : '+ ') + a.fmt(Math.abs(s.gain)) + ' F</span><span class="badge warn">Vendu</span>' : '<span class="badge ok">Gardé</span>') + '</a>';
      }).join('') : '<div class="empty">' + (L.length ? 'Aucun bien pour ce choix.' : 'Aucun bien pour le moment. Touchez « Ajouter un bien » pour noter le premier.') + '</div>';
    };
    document.getElementById('pF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; af = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    document.getElementById('pN').onclick = function () { assetSheet(null); };
    var mv = document.getElementById('pMv'); if (mv) mv.onclick = function () { fromStock(L); };
    a.sub(a.live('assets').onSnapshot(function (q) { L = []; q.forEach(function (d) { L.push(Object.assign({ id: d.id }, d.data())); }); L.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); }); draw(); },
      function (e) { var el = document.getElementById('pL'); if (el) el.innerHTML = '<div class="empty">Lecture impossible (' + esc(e.code || 'erreur') + ').</div>'; }));
  };

  function assetSheet(x) {
    var a = A(), esc = a.esc, isNew = !x; x = x || { kind: 'terrain', qty: 1 };
    var canPrice = isNew || x.origin === 'ancien' || x.origin === 'stock';
    a.sheet('<h2>' + (isNew ? 'Ajouter un bien' : 'Modifier le bien') + '</h2>' +
      '<div class="field"><span>Ce que c\'est</span><div class="roles">' + Object.keys(AK).map(function (k) { return '<label class="choice"><input type="radio" name="ak" value="' + k + '"' + (k === x.kind ? ' checked' : '') + '><b>' + AK[k] + '</b></label>'; }).join('') + '</div></div>' +
      inp('aN', 'Nom du bien *', x.name, 'maxlength="80" placeholder="Terrain de Keur Massar, groupe électrogène…"') +
      '<div class="grid2f">' + inp('aP', 'Lieu', x.place, 'maxlength="80" placeholder="Ville, quartier"') + inp('aA', 'Surface ou détail', x.area, 'maxlength="40" placeholder="300 m²"') + '</div>' +
      '<div class="grid2f">' + inp('aQ', 'Quantité', x.qty || 1, 'type="number" inputmode="numeric" min="1"') + '<label class="field"><span>Rattaché à</span><select class="input" id="aS">' + sites().map(function (s) { return '<option' + (s === x.site ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="at-sec">Achat</div>' +
      '<div class="grid2f">' + inp('aV', 'Acheté à (vendeur)', x.seller) + inp('aT', 'Téléphone du vendeur', x.sellerPhone, 'maxlength="20" inputmode="tel"') + '</div>' +
      '<div class="grid2f">' + inp('aD', 'Date d\'achat', x.buyDate || (isNew ? today() : ''), 'type="date"') + (canPrice ? inp('aB', 'Prix d\'achat total (F) *', x.buyPrice || '', 'type="number" inputmode="numeric" min="0"') : '') + '</div>' +
      (isNew ? (window.SU_TVA ? window.SU_TVA.box({}) : '') + modeField('am', true, true, !!window.SU_DONNE) + (window.SU_DONNE ? window.SU_DONNE.box() : '') + '<div data-acct></div>' : '') +
      '<label class="field"><span>Note</span><input class="input" id="aNo" maxlength="200" value="' + esc(x.note || '') + '"></label>' +
      '<button class="btn full" id="aOk">Enregistrer</button>',
      function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); }, busy = false, I = null, co = '', old = function () { return (el.querySelector('input[name=am]:checked') || {}).value === 'ancien'; }, acc = function () { window.SU_ACCT.mount(el, $('aS') ? $('aS').value : '', '', co === 'SA' ? 'auto' : co === 'SUNUS' ? 'suns' : ''); };
        if (isNew && window.SU_TVA) { I = window.SU_TVA.bind(el, { base: function () { return num($('aB').value); }, day: today(), onCo: function (c) { co = c; acc(); } });
          $('aB').addEventListener('input', I.paint); el.querySelectorAll('input[name=am]').forEach(function (n) { n.addEventListener('change', function () { el.querySelector('[data-tvi]').hidden = old(); }); }); /* déjà payé avant le logiciel : rien à choisir */ $('tvJ').value = $('aD').value; $('aD').addEventListener('change', function () { $('tvJ').value = this.value; }); }
        acc(); if ($('aS')) $('aS').onchange = acc;
        /* Un véhicule n'a pas de surface : la case demande son matricule et son année. */
        var kLook = function () { var v = (el.querySelector('input[name=ak]:checked') || {}).value === 'vehicule'; $('aA').closest('.field').querySelector('span').textContent = v ? 'Matricule, année' : 'Surface ou détail'; $('aA').placeholder = v ? 'AA 123 BC, 2015' : '300 m²'; $('aN').placeholder = v ? 'Toyota Hilux, camion Mercedes…' : 'Terrain de Keur Massar, groupe électrogène…'; };
        el.querySelectorAll('input[name=ak]').forEach(function (n) { n.addEventListener('change', kLook); }); kLook();
        /* Payé par échange (Mandiaye, 31/12/2026, v1063) : ce qu'on donne sort de sa liste (js/donner.js). */
        var GV = isNew && window.SU_DONNE ? window.SU_DONNE.mount(el, { credit: true, price: function () { var v = I ? I.get() : null; return v && !v.err ? v.total : num($('aB').value); }, seller: function () { return { name: $('aV').value, phone: $('aT').value }; }, day: function () { return $('aD').value; }, act: function () { return co === 'SA' ? 'auto' : 'suns'; }, what: function () { return 'achat du bien ' + $('aN').value.trim(); } }) : null;
        if (GV) el.querySelectorAll('input[name=am]').forEach(function (n) { n.addEventListener('change', function () { GV.show(el.querySelector('input[name=am]:checked').value === 'echange'); }); });
        var FE = window.SU_FRAIS(el, { sel: 'am', amt: function () { var v = I && !old() ? I.get() : null; return v && !v.err ? v.total : num(($('aB') || {}).value); }, act: function () { return co === 'SA' ? 'auto' : 'suns'; }, acct: function () { return window.SU_ACCT.read(el); }, day: function () { return $('aD').value; }, what: function () { return 'achat du bien ' + $('aN').value.trim(); } });
        $('aOk').onclick = function () {
          var d = { kind: el.querySelector('input[name=ak]:checked').value, name: $('aN').value.trim().slice(0, 80), place: $('aP').value.trim().slice(0, 80), area: $('aA').value.trim().slice(0, 40), qty: num($('aQ').value) || 1, site: $('aS').value,
            seller: $('aV').value.trim().slice(0, 80), sellerPhone: $('aT').value.trim().slice(0, 20), buyDate: $('aD').value || '', note: $('aNo').value.trim().slice(0, 200), updatedAt: Date.now(), updatedBy: a.S.email };
          if (d.name.length < 2) return a.toast('Écrivez le nom du bien');
          if (canPrice) { d.buyPrice = num($('aB').value); if (!d.buyPrice) return a.toast('Écrivez le prix d\'achat'); }
          var V = I && !old() ? I.get() : null; if (V && V.err) return a.toast(V.err); if (V) { d.buyPrice = V.total; Object.assign(d, window.SU_TVA.fields(V)); }
          if (isNew) { var md0 = el.querySelector('input[name=am]:checked').value, xg = md0 === 'echange' && GV, xb = xg ? GV.bad() : '', xl = xg ? GV.cash() : []; if (xb) return a.toast(xb); if (busy) return; if (xg ? xl.length && window.SU_VERIF && window.SU_VERIF.gate(this, { lines: xl, acct: window.SU_ACCT.read(el), act: co === 'SA' ? 'auto' : 'suns', to: d.seller, what: 'Ajouté à l\'échange · ' + d.name }) : md0 !== 'credit' && md0 !== 'ancien' && window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: md0, a: d.buyPrice }], acct: window.SU_ACCT.read(el), act: co === 'SA' ? 'auto' : 'suns', to: d.seller, what: 'Achat d\'un bien · ' + d.name })) return; }
          if (busy) return; busy = true;
          var p;
          if (isNew) {
            var mode = el.querySelector('input[name=am]:checked').value, date = d.buyDate || today();
            p = window.SU_NEXTNO('PA-', 'pa-' + new Date().getFullYear()).then(function (no) {
              var ref = a.db.collection('assets').doc();
              return (xg ? GV.prep({ t: 'garde', id: ref.id, no: no, n: AK[d.kind] + ' : ' + d.name, total: d.buyPrice, date: date }) : Promise.resolve(null)).then(function (X) {
              var write = function (o) { if (!X) return ref.set(o); var b = a.db.batch(); b.set(ref, o); X.put(b); return b.commit(); }; /* tout ou rien */
              Object.assign(d, { no: no, buyDate: date, origin: mode === 'ancien' ? 'ancien' : 'achat', pays: X ? X.pays : mode === 'ancien' || mode === 'credit' ? [] : [{ id: uid(), amount: d.buyPrice, mode: mode, acct: window.SU_ACCT.read(el), at: Date.now(), date: date, by: a.S.email }], fees: [], salePays: [], photos: [], status: 'garde', by: a.S.email, byName: a.myName(), createdAt: Date.now() }, X && X.troc ? { troc: X.troc } : {});
              return (V ? window.SU_TVA.safe('assets', ref.id, d, V, write) : write(d)).then(function () { if (X) X.done(); if (window.SU_TVA) window.SU_TVA.again(); a.log('achat', a.myName() + ' a ajouté au patrimoine ' + no + ' (' + AK[d.kind] + ' · ' + d.name + ') · ' + a.fmt(d.buyPrice) + ' F'); close(); a.toast('Bien enregistré'); FE.save(); location.hash = '#/patrimoine/' + ref.id; }); });
            });
          } else p = a.db.collection('assets').doc(x.id).update(d).then(function () { a.log('achat', a.myName() + ' a modifié le bien ' + x.no); close(); a.toast('Enregistré'); });
          p.catch(function (e) { busy = false; fail(e); });
        };
      });
  }

  /* Dossier complet d'un bien repris de l'ancien logiciel : l'achat (vendeur, date, prix), chaque paiement (quand, combien,
     comment, de quel compte), ce qui a été payé depuis dans le nouveau logiciel, ce qui reste, les dépenses notées pour ce bien
     et les références des papiers. Tout vient de ce qui est enregistré ; rien n'est recalculé autrement. */
  var OLDD = {};
  /* Réponses de Mandiaye (04/12/2026), gardées ici car elles ne changent plus :
     notes des anciens paiements (ce qui a vraiment été donné) et dépenses de l'ancien logiciel rangées par bien. */
  var OLDNOTES = { 'INV/PR_1517': 'Payé avec un véhicule FORD (équivalent)', 'INV/PR_1518': 'Payé avec un véhicule BMW X3 F25 N47 (équivalent)', 'INV/PR_1237': 'Mutation au nom de ABDOULAYE MBOW' };
  var OLDEXP = { hAQrEvv2GtdWXxtylrel: ['EXP_1437', 'EXP_1522', 'EXP_1710'], YFVmiok5BjqWTNgMydsG: ['EXP_1773', 'EXP_1774', 'EXP_1778', 'EXP_1779'], djN3RGkTwIH37eq1QsDp: [], '1adB7PiG7LAtDXa10GEg': [], sOojV1i1FQ0J1qPSy6QB: [] };
  /* Sangalkam : 5 parcelles à Saloum Univers Services Groupe (achat PR_1158), 2 parcelles au Docteur Momodou Lamine MBOW (achat PR_1159). */
  var OLDBUY = { hAQrEvv2GtdWXxtylrel: ['PR_1158'] }, OLDBUY_DOC = ['PR_1159'];
  /* Même argent noté 2 fois dans l'ancien logiciel (réponse de Mandiaye) : montré, mais pas compté une 2e fois. */
  var OLDDUP = { EXP_1437: 'déjà compté : c\'est le paiement INV/PR_1221 du 09/10/2024', EXP_1522: 'déjà compté : c\'est le paiement INV/PR_1237 du 02/12/2024' };
  var OLDEXP_TXT = /CELLOU/i; /* argent des terrains perdus (Cellou Diallo) : jamais rangé avec un autre terrain */
  var PLACES = /SANGALK|KAOLACK|GUEDIAW|MLK|RUFISQUE/i;
  var OMETH = { Cash: 'Espèces', cash: 'Espèces', 'bank transfer': 'Virement', 'Bank transfer': 'Virement', Check: 'Chèque', cheque: 'Chèque', '---': 'non précisé' };
  function oldDossier(x) {
    var a = A(), esc = a.esc, O = window.SU_OLD, F = function (n) { return a.fmt(Math.round(+n || 0)) + ' F'; };
    if (!O) return Promise.resolve('');
    var code = String(x.srcProduct || '').replace(/^sa-/, ''), place = (String(x.name || '').match(PLACES) || [''])[0].toUpperCase();
    var oldD = function (d) { d = String(d || ''); return d.length >= 10 ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : d; };
    return O.index().then(function (ix) {
      if (!ix || !ix.kinds) return '';
      var load = function (k) { return Promise.all(Object.keys((ix.kinds[k] || {}).months || {}).map(function (m) { return O.month(k, m); })).then(function (ls) { return [].concat.apply([], ls); }); };
      return Promise.all([code ? load('purchases') : Promise.resolve([]), place ? load('expenses') : Promise.resolve([])]).then(function (r) {
        var onlyBuy = OLDBUY[x.id] || (/DOCTEUR/i.test(x.name || '') ? OLDBUY_DOC : null);
        var buys = r[0].filter(function (p) { return (p.L || []).some(function (l) { return String(l.code || '').trim() === code; }) && (!onlyBuy || onlyBuy.indexOf(p.Ref) >= 0) && (onlyBuy || OLDBUY_DOC.indexOf(p.Ref) < 0); });
        /* Dépenses du bien : la liste choisie pour ce bien (oldExpRefs) si elle existe, sinon celles qui citent son lieu. */
        var want = x.oldExpRefs || OLDEXP[x.id] || (OLDEXP_TXT.test(x.name || '') ? ['EXP_1501', 'EXP_1569', 'EXP_1584', 'EXP_1675'] : null);
        var exps = want ? r[1].filter(function (e) { return want.indexOf(e.Ref) >= 0; }) : r[1].filter(function (e) { return !OLDEXP_TXT.test(e.details || '') && PLACES.test((e.details || '') + ' ' + (e.category_name || '')) && ((e.details || '') + ' ' + (e.category_name || '')).toUpperCase().indexOf(place) >= 0; });
        if (!buys.length && !exps.length) return '';
        var ids = buys.map(function (p) { return 'saau-' + p.Ref; });
        var live = ids.length ? Promise.all([Promise.all(ids.map(function (id) { return a.db.collection('purchases').doc(id).get().then(function (d) { return d.exists ? d.data() : null; }).catch(function () { return null; }); })),
          a.db.collection('supplierPayments').where('purchaseId', 'in', ids.slice(0, 10)).get().then(function (q) { var l = []; q.forEach(function (d) { l.push(d.data()); }); return l; }).catch(function () { return []; })]) : Promise.resolve([[], []]);
        return live.then(function (L) {
          var tot = 0, paid = 0, left = 0, h = '<div class="card"><div class="card-h"><span>Dossier du bien · tout ce qui est enregistré</span></div><div class="list">';
          var refs = String(x.name || '').match(/(NICAD|TF)\s*[\w\-]+/gi);
          if (refs) h += row('Références des papiers', esc(refs.join(' · ')));
          buys.forEach(function (p, i) {
            var cur = L[0][i] || {}, lines = (p.L || []).filter(function (l) { return String(l.code || '').trim() === code; });
            var newP = L[1].filter(function (y) { return y.purchaseId === ids[i]; }), np = newP.reduce(function (t, y) { return t + (+y.amount || 0); }, 0);
            var t = +p.GrandTotal || 0, pd = (cur.oldPaid != null ? +cur.oldPaid : (+p.paid_amount || 0)) + np, lf = Math.max(0, t - (+cur.avoir || 0) - pd);
            tot += t; paid += pd; left += lf;
            h += '<div class="item"><div class="grow"><b>Achat ' + esc(p.Ref) + ' · ' + esc(oldD(p.date)) + '</b><div class="small muted">Vendeur : ' + esc(p.provider_name || '') + (p.provider_tele ? ' · ' + esc(p.provider_tele) : '') + '</div>' +
              lines.map(function (l) { return '<div class="small">' + esc(l.name || '') + ' · ' + a.fmt(+l.quantity || 0) + ' × ' + F(l.pu) + ' = ' + F(l.total) + '</div>'; }).join('') + '</div><b>' + F(t) + '</b></div>';
            window.SU_NEUF(p.P).forEach(function (y) { var nt = (x.oldNotes || {})[y.Ref] || OLDNOTES[y.Ref]; h += row('Payé le ' + esc(oldD(y.date)) + ' · ' + esc(nt || OMETH[y.payment_method] || y.payment_method || '') + (y.account_name && y.account_name !== 'N/D' ? ' · compte ' + esc(y.account_name) : '') + (y.Ref ? ' · ' + esc(y.Ref) : ''), F(y.montant)); });
            window.SU_NEUF(newP, function (y) { return y.at; }).forEach(function (y) { var d = a.toDate(y.at); h += row('Payé le ' + (d ? esc(new Intl.DateTimeFormat('fr-FR').format(d)) : '') + ' · ' + esc(y.mode || '') + '', F(y.amount)); });
            h += row('Reste à payer sur ' + esc(p.Ref), lf ? '<b style="color:#c1502a">' + F(lf) + '</b>' : 'soldé') +
              (lf ? '<a class="item" href="#/achats/' + esc(ids[i]) + '"><span class="grow">Payer ce vendeur (l\'argent sort de la caisse)</span><span class="db-go">›</span></a>' : '');
          });
          if (buys.length) h += row('Prix total', F(tot), true) + row('Déjà payé', F(paid)) + row('Reste à payer', left ? '<b style="color:#c1502a">' + F(left) + '</b>' : 'tout est payé', true);
          if (exps.length) h += '<div class="item"><b class="grow">Dépenses notées pour ce bien</b><b>' + F(exps.reduce(function (t, e) { return t + (OLDDUP[e.Ref] ? 0 : (+e.amount || 0)); }, 0)) + '</b></div>' +
            window.SU_NEUF(exps, function (e) { return e.date; }).map(function (e) { var dup = OLDDUP[e.Ref]; return row(esc(oldD(e.date)) + ' · ' + esc(String(e.details || e.category_name || '').replace(/\s+/g, ' ')) + (e.Ref ? ' · ' + esc(e.Ref) : '') + (dup ? ' · <b>noté 2 fois</b> (' + esc(dup) + ')' : ''), dup ? '<s>' + F(e.amount) + '</s>' : F(e.amount)); }).join('');
          return h + '</div></div>';
        });
      });
    });
  }
  function useAv(x, key, m, ac, buyer) { var a = A(); return window.SU_AVANCE.bien.pay({ key: key, coll: 'assets', id: x.id, amount: m, acct: ac }).then(function (j) { a.log('argent', a.myName() + ' a utilisé ' + a.fmt(m) + ' F de l\'avance de ' + (buyer || 'ce client') + ' pour le bien ' + (x.no || '')); return j; }); }
  function viewAsset(id) {
    var a = A(), esc = a.esc, x = null, ref = a.db.collection('assets').doc(id);
    a.shell('patrimoine', '<div class="stack"><a class="small" href="#/patrimoine">‹ Patrimoine de l\'entreprise</a><div id="pC"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var draw = function () {
      var el = document.getElementById('pC'); if (!el) return;
      if (!x) { el.innerHTML = '<div class="card"><div class="empty">Ce bien n\'existe pas.</div></div>'; return; }
      var s = assetSum(x), sold = x.status === 'vendu', off = x.status === 'annule', F = function (n) { return a.fmt(n) + ' F'; };
      var h = '<div class="stack"><div class="head"><div><h1>' + esc(x.name || AK[x.kind]) + (x.qty > 1 ? ' × ' + a.qty(x.qty) : '') + '</h1><div class="muted">' + esc(x.no || '') + ' · ' + AK[x.kind] + (x.place ? ' · ' + esc(x.place) : '') + (x.area ? ' · ' + esc(x.area) : '') + ' · ' + esc(x.site || '') + '</div></div>' +
        '<div class="row"><span class="badge ' + (off ? 'out' : sold ? 'warn' : 'ok') + '">' + (off ? 'Annulé' : sold ? (x.sale && x.sale.debt ? (s.saleLeft ? 'À rembourser' : 'Remboursé') : 'Vendu') : 'Gardé') + '</span>' + (off ? '' : '<button class="btn ghost sm" id="pE">Modifier</button>') + '</div></div>';
      if (x.troc && !off) h += '<div id="pTr"></div>';
      if (x.note) h += '<div class="small muted">' + esc(x.note) + '</div>';
      h += '<div class="card"><div class="card-h"><span>Ce que le bien a coûté</span>' + (off || sold ? '' : '<button class="btn sm" id="pFee">' + 'Ajouter un frais</button>') + '</div><div class="list">' +
        row('Prix d\'achat' + (s.tva ? ', TVA comprise' : '') + (x.buyDate ? ' · ' + frD(x.buyDate) : '') + (x.seller ? ' · ' + esc(x.seller) : ''), F(s.buy)) + (window.SU_TVA ? window.SU_TVA.rows(x, s.buy) : '') +
        row('Origine', esc(ORIGIN[x.origin] || '') + (x.srcNo ? ' ' + esc(x.srcNo) : '')) +
        window.SU_NEUF(x.fees).map(function (f) { return '<div class="item"><span class="grow muted">' + esc(f.label) + ' · ' + frD(f.date) + ' · ' + (MODES[f.mode] || '') + '</span><span>' + F(f.amount) + '</span>' + (off || sold ? '' : '<button class="x-btn btn-retirer" data-fx="' + esc(f.id) + '" aria-label="Enlever ce frais">Retirer</button>') + '</div>'; }).join('') +
        row(s.tva ? 'Coût total, hors TVA' : 'Coût total', F(s.cost), true) +
        (x.origin === 'achat' ? window.SU_NEUF(x.pays).map(function (p) { return row(p.mode === 'echange' && window.SU_DONNE ? window.SU_DONNE.txt(p) + ' · ' + frD(p.date) : 'Payé le ' + frD(p.date) + ' · ' + (MODES[p.mode] || RNM[p.mode] || p.mode), F(p.amount)); }).join('') + (s.left ? row('Reste à payer au vendeur', '<b style="color:#c1502a">' + F(s.left) + '</b>') : '') : '') + '</div>' +
        (s.left && !off ? '<div style="padding:10px 14px"><button class="btn full" id="pPay">Payer le vendeur</button></div>' : '') + (window.SU_TVA && !off && !sold && x.origin === 'achat' ? '<div style="padding:0 14px 12px"><button class="btn ghost full" id="pTv">Société et TVA de cet achat</button></div>' : '') + '</div>';
      var DEBT = sold && x.sale && x.sale.debt; /* argent perdu qu'une personne doit rembourser (pas une vente) */
      if (sold) h += '<div class="card"><div class="card-h"><span>' + (DEBT ? 'Argent à rembourser' : 'Vente') + '</span></div><div class="list">' + row((DEBT ? esc(x.sale.buyer || '') + ' doit rembourser · depuis le ' : 'Vendu le ') + frD(x.sale.date) + (!DEBT && x.sale.buyer ? ' à ' + esc(x.sale.buyer) : '') + (x.sale.phone ? ' · ' + esc(x.sale.phone) : ''), F(s.sale)) + (DEBT && x.sale.why ? row(esc(x.sale.why), '') : '') +
        window.SU_NEUF(x.salePays).map(function (p) { return row(esc(payTxt(p)), F(p.amount)); }).join('') + (s.saleLeft ? row('Reste à encaisser', '<b style="color:#c1502a">' + F(s.saleLeft) + '</b>') : '') +
        (DEBT ? '' : row(s.gain < 0 ? 'Perte sur la vente' : 'Gain sur la vente', '<span style="color:' + (s.gain < 0 ? '#c1502a' : '#1f6f2a') + '">' + (s.gain < 0 ? '− ' : '+ ') + F(Math.abs(s.gain)) + '</span>', true)) + (!DEBT && x.sale.key ? '<a class="item" href="#/clients/' + encodeURIComponent(x.sale.key) + '"><span class="grow">Voir la fiche de ' + esc(x.sale.buyer || 'ce client') + '</span></a>' : '') + '</div>' +
        (s.saleLeft ? '<div style="padding:10px 14px"><button class="btn full" id="pCash">Encaisser</button></div>' : '') + (s.saleLeft && !DEBT && !x.sale.key ? '<div style="padding:0 14px 10px"><button class="btn ghost full" id="pWho">Relier à sa fiche client</button></div>' : '') + '<div style="padding:0 14px 12px"><button class="btn ghost danger full" id="pUnsell">Annuler la vente</button></div></div>';
      if ((x.cancelledSales || []).length) h += '<div class="card"><div class="card-h">Ventes annulées</div><div class="list">' + window.SU_NEUF(x.cancelledSales, function (c) { return c.at || (c.sale || {}).date; }).map(function (c) { var sl = c.sale || {}; return '<div class="item"><div class="grow"><b>' + F(sl.price || 0) + ' · ' + esc(sl.buyer || '—') + '</b><div class="small muted">vendu le ' + frD(sl.date) + ' · annulé par ' + esc(c.byName || '') + ' · ' + esc(c.reason || '') + '</div></div></div>'; }).join('') + '</div></div>';
      h += '<div id="pNotes"></div><div id="pOld">' + (OLDD[x.id] || '') + '</div>';
      if (!off) h += photoCard(x.photos, 'Aucune photo. Ajoutez l\'acte de vente, le titre, le plan, la facture.');
      if (!off && !sold) h += '<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="pSell">Vendre ce bien</button>' + (a.S.owner ? '<button class="btn ghost danger" id="pX">Retirer du patrimoine</button>' : '') + '</div>';
      if (off) h += '<div class="small muted">Retiré : ' + esc(x.cancelReason || '') + '</div>';
      el.innerHTML = h + '</div>';
      if (x.troc && window.SU_TROC) window.SU_TROC.banner(document.getElementById('pTr'), x.troc);
      if (window.SU_NOTES) window.SU_NOTES.mount(document.getElementById('pNotes'), { t: 'bien', id: x.id, label: 'Bien ' + (x.no || '') + ' · ' + (x.name || '') });
      if (OLDD[x.id] === undefined) { OLDD[x.id] = ''; oldDossier(x).then(function (html) { OLDD[x.id] = html; var o = document.getElementById('pOld'); if (o) o.innerHTML = html; }).catch(function () {}); }
      var on = function (i, f) { var n = el.querySelector('#' + i); if (n) n.onclick = f; }, up = function (d) { d.updatedAt = Date.now(); d.updatedBy = a.S.email; return ref.update(d); };
      on('pE', function () { assetSheet(x); }); on('pTv', function () { window.SU_TVA.edit('assets', x); });
      on('pFee', function () {
        a.sheet('<h2>Ajouter un frais</h2><div class="small muted">Notaire, bornage, enregistrement, transport, installation… Le frais s\'ajoute au coût du bien.</div>' + inp('fL', 'Quel frais *', '', 'maxlength="60"') +
          '<div class="grid2f">' + inp('fA', 'Montant (F) *', '', 'type="number" inputmode="numeric" min="0"') + inp('fD', 'Date', today(), 'type="date"') + '</div>' + modeField('fm') + '<div data-acct></div><button class="btn full" id="fOk">Enregistrer</button>', function (e2, close) {
            var busy = false; window.SU_ACCT.mount(e2, x.site || ''); var FE = window.SU_FRAIS(e2, { sel: 'fm', amt: function () { return num(e2.querySelector('#fA').value); }, act: coAct(x) || 'commun', acct: function () { return window.SU_ACCT.read(e2); }, day: function () { return e2.querySelector('#fD').value; }, what: function () { return e2.querySelector('#fL').value.trim() + ', bien ' + (x.no || ''); } });
            e2.querySelector('#fOk').onclick = function () {
              var f = { id: uid(), label: e2.querySelector('#fL').value.trim().slice(0, 60), amount: num(e2.querySelector('#fA').value), date: e2.querySelector('#fD').value || today(), mode: e2.querySelector('input[name=fm]:checked').value, acct: window.SU_ACCT.read(e2), at: Date.now(), by: a.S.email };
              if (!f.label) return a.toast('Écrivez quel frais'); if (!f.amount) return a.toast('Écrivez le montant'); if (busy) return; busy = true;
              up({ fees: (x.fees || []).concat([f]) }).then(function () { a.log('argent', a.myName() + ' a ajouté un frais de ' + a.fmt(f.amount) + ' F sur le bien ' + x.no + ' (' + f.label + ')'); close(); FE.save(); }).catch(function (e) { busy = false; fail(e); });
            };
          });
      });
      el.querySelectorAll('[data-fx]').forEach(function (b) { b.onclick = function () { if (!b.dataset.s) { b.dataset.s = 1; b.textContent = 'Sûr ?'; b.style.width = 'auto'; b.style.padding = '0 8px'; return; } up({ fees: (x.fees || []).filter(function (f) { return f.id !== b.dataset.fx; }) }).then(function () { a.log('annulation', a.myName() + ' a enlevé un frais du bien ' + x.no); }).catch(fail); }; });
      on('pPay', function () { paySheet('Payer le vendeur', s.left, 'Reste à payer : ' + F(s.left), function (p) { return up({ pays: firebase.firestore.FieldValue.arrayUnion(p) }).then(function () { a.log('argent', a.myName() + ' a payé ' + F(p.amount) + ' sur le bien ' + x.no); a.toast('Paiement enregistré'); }); }, x.site, '', coAct(x)); });
      on('pCash', function () { cashSheet({ title: 'Encaisser la vente', left: s.saleLeft, key: (x.sale || {}).key || '', site: x.site, what: 'vente du bien ' + (x.no || '') + ', ' + ((x.sale || {}).buyer || ''), save: function (L) { var FV = firebase.firestore.FieldValue; return up({ salePays: FV.arrayUnion.apply(FV, L) }).then(function () { a.log('argent', a.myName() + ' a encaissé ' + F(sum(L, function (p) { return p.amount; })) + ' sur la vente du bien ' + x.no); }); }, useA: function (m, ac) { return useAv(x, x.sale.key, m, ac, x.sale.buyer); } }); });
      on('pWho', function () { whoSheet(x.sale, function (w) { return up({ sale: Object.assign({}, x.sale, w) }); }); });
      on('pSell', function () {
        a.sheet('<h2>Vendre ce bien</h2><div class="small muted">Coût total du bien : ' + F(s.cost) + '. Le gain se calcule tout seul.</div>' +
          '<div class="grid2f">' + inp('sP', 'Prix de vente (F) *', '', 'type="number" inputmode="numeric" min="0"') + inp('sD', 'Date de la vente', today(), 'type="date"') + '</div>' +
          '<div class="field"><span>Acheteur *</span><div id="sPk"></div></div>' + recvBox() + '<div class="card list" style="margin:8px 0"><div class="item"><span class="grow"><b>Gain</b></span><b id="sG">—</b></div></div><button class="btn full" id="sOk">Enregistrer la vente</button>', function (e2, close) {
            var $ = function (i) { return e2.querySelector('#' + i); }, busy = false, V = null, PK = window.SU_PICK.mount($('sPk'), { vehicle: 'none', ph: 'Chercher l\'acheteur : nom ou téléphone', onChange: function () { if (V) V.load(); }, onType: function () { if (V) V.load(); } }), keyB = function () { return window.SU_AVANCE ? window.SU_AVANCE.bien.key(PK.get()) : ''; };
            V = recv(e2, { key: keyB, max: function () { return num($('sP').value); }, site: x.site, day: function () { return $('sD').value; }, what: function () { return 'vente du bien ' + (x.no || '') + ', ' + ((PK.get().client || {}).name || ''); } });
            $('sP').oninput = function () { var pr = num(this.value), g = pr - s.cost; $('sG').textContent = pr ? (g < 0 ? '− ' : '+ ') + F(Math.abs(g)) : '—'; $('sG').style.color = g < 0 ? '#c1502a' : '#1f6f2a'; V.fit(); };
            $('sOk').onclick = function () {
              var pr = num($('sP').value), ck = PK.check({ client: true }), g = PK.get(), buyer = String((g.client || {}).name || '').slice(0, 80), date = $('sD').value || today(), key = keyB(), vA = V.av(), ac = V.acct(), b = V.bad();
              if (!pr) return a.toast('Écrivez le prix de vente'); if (ck) return a.toast(ck.replace('Choisissez le client', 'Choisissez l\'acheteur')); if (b) return a.toast(b);
              if (busy) return; busy = true; PK.save().catch(function () {}); var PP = V.pays(date);
              up({ status: 'vendu', soldAt: Date.now(), sale: { price: pr, buyer: buyer, phone: String(g.client.phone || '').slice(0, 20), date: date, key: key }, salePays: PP })
                .then(function () { a.log('vente', a.myName() + ' a vendu le bien ' + x.no + ' (' + x.name + ') à ' + buyer + ' · ' + F(pr)); close(); a.toast('Vente enregistrée'); V.fees(); troc(PP);
                  if (vA) useAv(x, key, vA, ac, buyer).then(function () { a.toast('Vente enregistrée, ' + F(vA) + ' pris sur son avance'); }, function (e) { a.toast('Vente enregistrée. L\'avance n\'est PAS utilisée (' + ((e && e.error) || 'pas de réseau') + ') : touchez « Encaisser » pour réessayer'); }); }).catch(function (e) { busy = false; fail(e); });
            };
          });
      });
      on('pUnsell', function () {
        var P0 = x.salePays || [];
        a.sheet('<h2>Annuler la vente ?</h2><div class="small muted">' + esc(x.name || '') + ' · vendu ' + F(s.sale) + ' à ' + esc((x.sale || {}).buyer || '—') + '. Le bien revient dans le patrimoine. La vente annulée reste notée dans l\'historique.</div>' +
          backHTML(P0, 'des comptes de caisse') +
          '<label class="field"><span>Raison *</span><input class="input" id="uR" maxlength="120" placeholder="ex. erreur de saisie, acheteur désisté"></label><button class="btn danger full" id="uOk">Oui, annuler la vente</button><button class="btn ghost full" id="uNo">Non</button>', function (e2, close) {
            var busy = false; e2.querySelector('#uNo').onclick = close;
            e2.querySelector('#uOk').onclick = function () {
              var why = e2.querySelector('#uR').value.trim().slice(0, 120); if (!why) return a.toast('Écrivez la raison'); if (busy) return; busy = true;
              (P0.some(function (p) { return p.avcIn; }) ? window.SU_AVANCE.bien.back({ coll: 'assets', id: x.id, why: why }) : Promise.resolve()).then(function () { return up({ status: 'garde', sale: firebase.firestore.FieldValue.delete(), soldAt: firebase.firestore.FieldValue.delete(), salePays: [], cancelledSales: (x.cancelledSales || []).concat([{ sale: x.sale || {}, pays: P0, reason: why, at: Date.now(), byName: a.myName() }]) }); })
                .then(function () { a.log('annulation', a.myName() + ' a annulé la vente du bien ' + x.no + ' (' + F(s.sale) + ') : ' + why); close(); a.toast('Vente annulée'); if (window.SU_TROC) window.SU_TROC.paysOff(P0); }).catch(function (e) { busy = false; fail(e); });
            };
          });
      });
      on('pX', function () {
        a.sheet('<h2>Retirer ce bien du patrimoine ?</h2><div class="small muted">Le bien ne sera plus compté' + (window.SU_DONNE && window.SU_DONNE.off(x.pays) ? '. ' + window.SU_DONNE.off(x.pays) + ' Si vous le retirez seulement ici, il attend dans « Biens reçus en échange »' : x.troc ? '. Il attend de nouveau dans « Biens reçus en échange »' : ' et son argent revient dans les comptes de caisse') + '. Pour un bien vendu, utilisez « Vendre ce bien ».</div><label class="field"><span>Motif</span><input class="input" id="zW" maxlength="120"></label><button class="btn danger full" id="zGo">Retirer</button>', function (e2, close) {
          e2.querySelector('#zGo').onclick = function () { var why = e2.querySelector('#zW').value.trim(); if (why.length < 3) return a.toast('Écrivez le motif'); up({ status: 'annule', cancelReason: why, cancelBy: a.S.email }).then(function () { a.log('annulation', a.myName() + ' a retiré le bien ' + x.no + ' du patrimoine (' + why + ')'); close(); }).catch(fail); };
        });
      });
      var f = el.querySelector('#phIn'); if (f) f.onchange = function () { sendPhotos([].slice.call(this.files || []).slice(0, 8), ref, 'pat-' + id, el.querySelector('#phSt')); };
    };
    a.sub(ref.onSnapshot(function (d) { x = d.exists ? Object.assign({ id: d.id }, d.data()) : null; draw(); }, function (e) { var el = document.getElementById('pC'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture impossible (' + esc(e.code || 'erreur') + ').</div></div>'; }));
  }

  /* Les terrains rangés dans le stock à vendre passent au patrimoine. Rien n'est effacé : la fiche du stock est seulement cachée. */
  function fromStock(assets) {
    var a = A(), esc = a.esc, done = {}; (assets || []).forEach(function (x) { if (x.srcProduct && x.status !== 'annule') done[x.srcProduct] = 1; });
    a.sheet('<h2>Reprendre les terrains du stock</h2><div class="small muted">Les terrains et parcelles cochés quittent le stock à vendre et deviennent des biens du patrimoine, à leur prix d\'achat. Rien n\'est effacé : la fiche du stock est seulement cachée.</div><div id="mL" style="margin-top:10px"><div class="empty">Recherche…</div></div><button class="btn full" id="mOk" disabled>Passer au patrimoine</button>', function (el, close) {
      var C = [], cost = {}, busy = false;
      Promise.all([window.SU_DATA.products.get(), window.SU_DATA.priv.get().catch(function () { return { forEach: function () {} }; })]).then(function (r) {
        r[1].forEach(function (d) { cost[d.id] = +d.data().cost || 0; });
        r[0].forEach(function (d) { var p = d.data(); if (p.hasVariants || done[d.id] || p.unit === 'service') return; if (/terrain|parcelle/i.test((p.name || '') + ' ' + (p.cat || ''))) C.push(Object.assign({ id: d.id }, p)); });
        C.sort(function (x, y) { return String(x.name).localeCompare(String(y.name), 'fr'); });
        el.querySelector('#mL').innerHTML = C.length ? '<div class="card list">' + C.map(function (p, i) { var q = +p.qty || 1; return '<label class="item" style="cursor:pointer"><input type="checkbox" data-i="' + i + '" checked style="width:20px;height:20px"><span class="grow"><b>' + esc(p.name) + '</b><div class="small muted">' + a.fmt(q) + ' en stock · prix d\'achat ' + (cost[p.id] ? a.fmt(cost[p.id]) + ' F l\'unité' : 'non renseigné') + '</div></span><b>' + a.fmt(q * (cost[p.id] || 0)) + ' F</b></label>'; }).join('') + '</div>' : '<div class="empty">Aucun terrain ni parcelle dans le stock.</div>';
        el.querySelector('#mOk').disabled = !C.length;
      }).catch(function (e) { el.querySelector('#mL').innerHTML = '<div class="empty">Lecture impossible (' + esc((e && e.code) || 'erreur') + ').</div>'; });
      el.querySelector('#mOk').onclick = function () {
        var pick = [].slice.call(el.querySelectorAll('[data-i]:checked')).map(function (n) { return C[+n.dataset.i]; }), btn = this;
        if (!pick.length) return a.toast('Cochez au moins un terrain'); if (busy) return;
        if (!btn.dataset.s) { btn.dataset.s = 1; btn.textContent = 'Confirmer : ' + pick.length + ' bien(s) au patrimoine'; return; }
        busy = true; btn.disabled = true;
        pick.reduce(function (pr, p) {
          return pr.then(function () { return window.SU_NEXTNO('PA-', 'pa-' + new Date().getFullYear()); }).then(function (no) {
            var b = a.db.batch(), now = Date.now(), q = +p.qty || 1;
            b.set(a.db.collection('assets').doc(), { no: no, kind: 'terrain', name: String(p.name || '').slice(0, 80), qty: q, place: '', area: '', site: Object.keys(p.stock || {})[0] || sites()[0], note: '', buyDate: '', seller: '', sellerPhone: '', buyPrice: q * (cost[p.id] || 0),
              fees: [], pays: [], salePays: [], photos: [], origin: 'stock', srcProduct: p.id, status: 'garde', by: a.S.email, byName: a.myName(), createdAt: now, updatedAt: now });
            b.update(a.db.collection('products').doc(p.id), { hasVariants: true, movedTo: 'patrimoine', visible: false, updatedAt: now, updatedBy: a.S.tag });
            return b.commit();
          });
        }, Promise.resolve()).then(function () { a.log('stock', a.myName() + ' a passé ' + pick.length + ' terrain(s) du stock au patrimoine'); close(); a.toast(pick.length + ' bien(s) passé(s) au patrimoine'); })
          .catch(function (e) { busy = false; btn.disabled = false; fail(e); });
      };
    });
  }
  window.SU_PAT = { shrink: shrink, UP: UP, PUB: PUB };
})();
