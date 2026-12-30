/* Choisir le client, puis son véhicule : le même bloc dans Vente, Nouveau rendez-vous et Nouvelle réparation.
   1. On cherche le client (nom ou téléphone) : une ligne par client. Pas trouvé : « Nouveau client ».
   2. Ses véhicules s'affichent ; on en choisit un, ou « Nouveau véhicule ».
   Client : nom, prénom, adresse, téléphone, e-mail. Véhicule : marque, modèle, matricule, VIN, carburant. Tout figure sur la facture. */
(function () {
  'use strict';
  function A() { return window.SU; }
  var FUELS = ['', 'Essence', 'Diesel', 'Hybride', 'Électrique'];
  var CACHE = { c: null, v: null, t: 0 };
  /* Lecture rapide (v1026) : avant, la liste des clients et celle des véhicules étaient relues en entier au serveur, et encore une fois à chaque lettre écrite
     pendant l'attente : « Recherche… » restait parfois plus de 30 secondes. Maintenant : les clients viennent de live() (une seule liste pour tout le logiciel, toujours
     à jour), les véhicules de fastGet() (la copie de l'appareil tout de suite, le serveur en même temps), et une lecture en cours sert à tout le monde. */
  var BUSY = null, WATCH = false, SHOW = [];
  function arr(r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }
  function setC(l) { CACHE.all = l; CACHE.c = l.filter(function (c) { return !c.mergedInto && !c.team; }); /* team : une personne de l'équipe, pas un client */ }
  /* La liste change (nouveau client, liste complète qui arrive après la copie de l'appareil) : la recherche ouverte suit. */
  function again() { SHOW = SHOW.filter(function (x) { return document.body.contains(x.el); }); SHOW.forEach(function (x) { x.f(); }); }
  function clientsOf(a) {
    if (!a.live) return a.db.collection('clients').get().then(arr);
    var q = a.liveSnap && a.liveSnap('clients');
    return new Promise(function (ok) {
      if (q && !q.empty) ok(arr(q));
      if (WATCH) { if (!q || q.empty) a.db.collection('clients').get().then(function (r) { ok(arr(r)); }).catch(function () { ok([]); }); return; }
      WATCH = true;
      a.live('clients').onSnapshot(function (s) { if (s === q) return; var l = arr(s), n = CACHE.all ? CACHE.all.length : -1; if (CACHE.c) { setC(l); if (n !== l.length) again(); } ok(l); }, function () { WATCH = false; ok([]); });
    });
  }
  function load() {
    if (CACHE.c && Date.now() - CACHE.t < 120e3) return Promise.resolve(CACHE);
    if (BUSY) return BUSY;
    var a = A(), qv = a.db.collection('vehicles'), keepV = function (r) { var l = arr(r); if (CACHE.c) CACHE.v = l; return l; };
    BUSY = Promise.all([clientsOf(a).catch(function () { return []; }), (a.fastGet ? a.fastGet(qv, keepV) : qv.get()).then(arr).catch(function () { return []; })]).then(function (r) {
      var q = a.liveSnap && a.liveSnap('clients'); /* la liste complète est peut-être arrivée pendant la lecture des véhicules */
      BUSY = null; CACHE = { all: null, c: null, v: r[1], t: Date.now() }; setC(q && q.size > r[0].length ? arr(q) : r[0]); return CACHE;
    }, function () { BUSY = null; return CACHE; });
    return BUSY;
  }
  /* Ce matricule appartient-il à un véhicule désactivé ? (il revient chez nous : on le réactive au nouvel enregistrement) */
  function isOff(p) { var k = plateN(p); return !!k && (CACHE.v || []).some(function (v) { return v.off && plateN(v.plate || v.id) === k; }); }
  function keyOf(p) { return window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(p) : String(p || '').replace(/\D/g, ''); }
  function plateN(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function nameOf(c) { return (window.SU_CLIENTS && window.SU_CLIENTS.personOf ? window.SU_CLIENTS.personOf(c) : '') || [c.lastName, c.firstName].filter(Boolean).join(' ') || c.name || ''; }
  /* Véhicules d'un client : fiches véhicule enregistrées + voitures écrites dans le nom de ses fiches (ancien logiciel). */
  function vehiclesOf(key, name, all, id) {
    var C = all || CACHE, n = norm(name), out = [], seen = {};
    /* Un véhicule désactivé (vendu, offert) n'est plus proposé nulle part, même s'il est écrit dans le nom du client. */
    var off = {}; (C.v || []).forEach(function (v) { if (v.off) off[plateN(v.plate || v.id)] = 1; });
    var add = function (v) { var k = plateN(v.plate) || norm(v.model); if (!k || seen[k] || off[plateN(v.plate)]) return; seen[k] = 1; out.push(v); };
    (C.v || []).forEach(function (v) { if (v.off) return; if ((key && v.clientKey === key) || (!key && ((id && v.clientKey === id) || (n && norm(v.clientName) === n && (!id || !v.clientKey))))) add(v); }); /* id : fiche sans numéro ; jamais les voitures d'un autre client du même nom (v995) */
    var P = window.SU_CLIENTS && window.SU_CLIENTS.parseName;
    if (P && key) (C.all || C.c || []).forEach(function (c) { if (c.id !== key && c.mergedInto !== key) return; var car = window.SU_CLIENTS.carOfDoc ? window.SU_CLIENTS.carOfDoc(c) : P(c.name).car; if (car && (car.plate || car.desc)) add({ id: '', plate: car.plate || '', model: car.desc || '', fromName: true }); });
    return out;
  }
  function norm(x) { return String(x || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }

  /* opts : vehicle = 'none' | 'optional' | 'required' ; ph = texte de la case de recherche ; init = { name, phone, plate } (client déjà connu, ex. devis),
     ou tout ce qui a été écrit à l'étape d'avant, rendu par carry() (v1009) ; brief = montrer en une ligne ce qui est déjà rempli (Encaisser) ;
     onType = appelé à chaque lettre écrite dans une case (client, véhicule, chauffeur). */
  function mount(root, opts) {
    opts = opts || {};
    var a = A(), esc = a.esc, st = { client: null, isNew: false, veh: null, vehNew: false };
    var vmode = opts.vehicle || 'optional';
    var inp = function (id, label, extra) { return '<label class="field"><span>' + label + '</span><input class="input" data-k="' + id + '"' + (extra || '') + '></label>'; };
    root.innerHTML = '<div class="pk">' +
      '<div class="pk-s"><label class="search">' + a.I.search + '<input class="pk-q" type="search" autocomplete="off" placeholder="' + esc(opts.ph || 'Chercher le client : nom, téléphone ou matricule') + '"></label>' + (a.sortBar ? a.sortBar('clients') : '') + '<div class="card list pk-r"><div class="empty">Chargement…</div></div></div>' +
      '<div class="note pk-sel" hidden></div>' +
      '<div class="pk-cf" hidden><div class="grid2f">' + inp('firstName', 'Prénom', ' maxlength="40" autocapitalize="words"') + inp('lastName', 'Nom', ' maxlength="60" autocapitalize="words"') + '</div>' +
      '<div class="grid2f">' + inp('phone', opts.phone ? 'Téléphone *' : 'Téléphone', ' type="tel" inputmode="tel" maxlength="25" placeholder="77 000 00 00"') + inp('email', 'E-mail', ' type="email" maxlength="80"') + '</div>' + inp('address', 'Adresse', ' maxlength="120"') + '</div><div class="pk-tw" hidden></div><div class="note pk-bf" hidden></div>' +
      (vmode === 'none' ? '' : '<div class="pk-v" hidden><div class="field pk-vlw"><span>Véhicule' + (vmode === 'required' ? ' *' : ' (facultatif)') + '</span><div class="card list vh-list pk-vl" data-liste="1"></div></div><div class="pk-vsum" hidden></div>' +
        '<div class="pk-vf" hidden><div class="row pk-cgrow" style="gap:8px;align-items:center;margin:4px 0 8px"><button type="button" class="btn ghost sm pk-cg">Photo de la carte grise</button><span class="small muted pk-cgi">Remplit tout seul.</span></div><div class="grid2f">' + inp('plate', 'Matricule' + (vmode === 'required' ? ' *' : ''), ' maxlength="15" style="text-transform:uppercase" placeholder="DK-1234-AB"') + inp('brand', 'Marque', ' maxlength="30" placeholder="BMW"') + '</div>' +
        '<div class="grid2f">' + inp('model', 'Modèle', ' maxlength="60" placeholder="X5"') + '<label class="field"><span>Carburant</span><select class="input" data-k="fuel">' + FUELS.map(function (f) { return '<option value="' + f + '">' + (f || 'Non précisé') + '</option>'; }).join('') + '</select></label></div>' +
        inp('vin', 'N° de châssis (VIN)', ' maxlength="17" style="text-transform:uppercase"') + '</div>' +
        /* Chauffeur (demande de Mandiaye, 09/12/2026 : « la partie chauffeur n'est plus disponible sur la vente ») : facultatif, repris de la fiche du véhicule. */
        '<div class="pk-dr"><div class="small muted" style="margin:6px 0 2px">Chauffeur (facultatif : s\'il vient à la place du propriétaire)</div><div class="grid2f">' + inp('drName', 'Nom du chauffeur', ' maxlength="60"') + inp('drPhone', 'Téléphone du chauffeur', ' type="tel" inputmode="tel" maxlength="25" placeholder="77 000 00 00"') + '</div></div></div>') + '</div>';
    var $ = function (s) { return root.querySelector(s); }, F = function (k) { return root.querySelector('[data-k="' + k + '"]'); };
    var setF = function (o) { Object.keys(o).forEach(function (k) { var e = F(k); if (e && o[k] != null) e.value = o[k]; }); };
    /* Prénom et nom à leur place (demande du propriétaire, 16/12/2026 : « les prénoms ne doivent pas être enregistrés à la place des noms ») :
       un client choisi a son prénom dans Prénom et son nom dans Nom (avant : tout le nom dans Nom) ; une entreprise a une seule case « Raison sociale ». */
    var CL = function () { return window.SU_CLIENTS || {}; };
    var setCo = function (on) { st.co = !!on; var fl = F('firstName').closest('label'), sp = F('lastName').closest('label').querySelector('span'); fl.hidden = !!on; sp.textContent = on ? 'Raison sociale' : 'Nom'; };
    var pnClear = function () { st.touched = false; if (CL().pnReset) CL().pnReset(F('firstName'), F('lastName')); };
    if (CL().pnWire) CL().pnWire(F('firstName'), F('lastName'), { skip: function () { return st.co; } });
    ['firstName', 'lastName'].forEach(function (k) { F(k).addEventListener('input', function (e) { if (e.isTrusted) st.touched = true; }); });
    var vehsOf = function (key, name, id) { return vehiclesOf(key, name, null, id); };
    /* « Est-ce le même client ? » (v995, js/clients.js) : nouveau client, ou client choisi à qui l'on écrit un autre numéro. Rien n'est enregistré sans la réponse. */
    var ownK = function () { var c = st.client || {}; return /^\d{11,15}(-[ep])?$/.test(c.id || '') ? c.id.replace(/-[ep]$/, '') : keyOf(c.waPhone || c.phone); };
    var TW = CL().twinWire ? CL().twinWire($('.pk-tw'), { all: function () { return CACHE.all; },
      read: function () { var ph = F('phone').value; var n = [st.co ? '' : F('firstName').value, F('lastName').value].join(' ').trim(), mx = !!(st.client && !st.isNew && st.touched && keyOf(ph) === ownK() && CL().mixed && CL().mixed(st.client.id, n, st.co ? true : null)); /* une entreprise écrite sur la fiche d'une personne : deux clients au même numéro (v1005) */ if (!mx && !st.isNew && !(st.client && keyOf(ph).length >= 11 && keyOf(ph) !== ownK())) return null; if (mx) return { name: n, phone: ph, co: st.co || CL().catOf({ name: n }) === 'entreprise', onlyNum: true }; return { name: n, phone: ph, co: st.co || (CL().catOf && CL().catOf({ name: n }) === 'entreprise'), self: st.isNew ? '' : st.client.id, onlyNum: !st.isNew }; },
      use: function (c) { choose(c); }, known: function (c) { if (!st.isNew || (F('plate') && F('plate').value.trim())) return false; choose(c); a.toast('Client déjà connu : ' + nameOf(c)); return true; }, after: function () { if (opts.onChange) opts.onChange(get()); } }) : null;
    if (TW) ['firstName', 'lastName', 'phone'].forEach(function (k) { F(k).addEventListener('input', TW.see); });
    /* Photo de la carte grise (demande du propriétaire, 08/12/2026) : remplit le véhicule (et le nom du client s'il est vide). */
    if (a.cgWire && $('.pk-cg')) a.cgWire($('.pk-cg'), function () { return { plate: F('plate'), brand: F('brand'), model: F('model'), vin: F('vin'), fuel: F('fuel'), last: F('lastName'), first: F('firstName') }; }, $('.pk-cgi'));
    var showVeh = function () {
      if (vmode === 'none') return;
      var box = $('.pk-v'), key = st.client ? (st.client.id && /^221\d{9}(-[ep])?$/.test(st.client.id) ? st.client.id : keyOf(st.client.phone)) : '';
      var L = st.isNew ? [] : vehsOf(key, st.client && nameOf(st.client), st.client && st.client.id);
      box.hidden = false; st.nv = L.length; st.pickV = null;
      /* Nouveau client : il n'a pas encore de véhicule ; on écrit directement le sien (ou on laisse vide si facultatif). */
      $('.pk-vlw').hidden = !!st.isNew; $('.pk-vsum').hidden = true;
      if (st.isNew) { st.veh = null; st.vehNew = true; $('.pk-vf').hidden = false; setF({ plate: '', brand: '', model: '', vin: '', fuel: '' });
        var hd = box.querySelector('.pk-vh'); if (!hd) { hd = document.createElement('div'); hd.className = 'small pk-vh'; box.insertBefore(hd, box.firstChild); }
        hd.innerHTML = '<b>Son véhicule</b>' + (vmode === 'required' ? '' : ' (facultatif : laissez vide s\'il n\'en a pas)'); hd.hidden = false; return; }
      var hd0 = box.querySelector('.pk-vh'); if (hd0) hd0.hidden = true;
      /* Ses véhicules, une ligne chacun ; js/listes.js en fait une liste dans une case (v1025). Un client sans véhicule connu garde la ligne « Nouveau véhicule ». */
      var vl = $('.pk-vl');
      vl.innerHTML = (L.length ? '' : '<div class="empty">Aucun véhicule connu pour ce client.</div>') + L.map(function (v, i) {
        return '<button type="button" class="item tv-row vh-row" data-vh="' + i + '"><span class="plate">' + esc(v.plate || v.id) + '</span><div class="grow"><b>' + esc([v.brand, v.model, v.year].filter(Boolean).join(' ') || 'Véhicule') + '</b><div class="small muted">' + esc([v.fuel, v.vin ? 'VIN ' + v.vin : ''].filter(Boolean).join(' · ')) + '</div></div><span class="vh-ok">Choisir</span></button>';
      }).join('') + '<button type="button" class="item tv-row vh-row vh-new" data-vh="new"><div class="grow"><b>➕ Nouveau véhicule</b><div class="small muted">Un véhicule qui n\'est pas dans la liste</div></div></button>';
      var pickV = st.pickV = function (k, quiet) {
        st.veh = null; st.vehNew = false;
        vl.querySelectorAll('.vh-row').forEach(function (x) { var on = x.dataset.vh === String(k); x.classList.toggle('on', on); var t = x.querySelector('.vh-ok'); if (t) t.textContent = on ? '✓ Choisi' : 'Choisir'; });
        if (k === 'new') { st.vehNew = true; $('.pk-vf').hidden = false; $('.pk-vsum').hidden = true; setF({ plate: '', brand: '', model: '', vin: '', fuel: '' }); if (!quiet) F('plate').focus(); }
        else {
          var x = L[+k]; st.veh = x; setF({ plate: x.plate || x.id, brand: x.brand || '', model: x.model || '', vin: x.vin || '', fuel: x.fuel || '' });
          if (F('drName') && !F('drName').value && !F('drPhone').value) setF({ drName: x.driverName || '', drPhone: x.driverPhone || '' });
          $('.pk-vf').hidden = true; /* la liste reste visible : on peut toujours choisir « Nouveau véhicule » */
          var sm = $('.pk-vsum'); sm.hidden = false;
          sm.innerHTML = '<button type="button" class="btn sm ghost pk-vmod">✏️ Modifier les informations de ce véhicule</button>';
          sm.querySelector('.pk-vmod').onclick = function () { $('.pk-vf').hidden = false; };
          if (!x.plate) { $('.pk-vf').hidden = false; if (!quiet) F('plate').focus(); }
        }
        if (opts.onChange) opts.onChange(get());
      };
      vl.querySelectorAll('.vh-row').forEach(function (b) { b.onclick = function () { pickV(b.dataset.vh); }; });
      $('.pk-vf').hidden = true;
      /* Le véhicule n'est jamais choisi tout seul : on le touche soi-même (même s'il n'y en a qu'un). */
      if (!L.length && vmode === 'required') pickV('new');
    };
    var choose = function (c) {
      st.client = c; st.isNew = false; st.brief = false; $('.pk-bf').hidden = true; if (TW) TW.reset(); if (a.used) a.used('clients', c.id);
      pnClear(); st.pn = CL().pnOf ? CL().pnOf(c) : { first: c.lastName ? c.firstName || '' : '', last: c.lastName || nameOf(c) }; setCo(st.pn.co);
      setF({ lastName: st.pn.last, firstName: st.pn.first, phone: c.phone || '', email: c.email || '', address: c.address || '' });
      $('.pk-s').hidden = true; $('.pk-cf').hidden = true;
      var s = $('.pk-sel'); s.hidden = false;
      s.innerHTML = '<span class="grow"><b>' + esc(nameOf(c)) + '</b>' + (c.phone ? ' · ' + esc(c.phone) : '') + (c.address ? '<br><span class="small">' + esc(c.address) + '</span>' : '') + '</span><button type="button" class="btn sm ghost pk-ed">Compléter</button><button type="button" class="btn sm ghost pk-ch">Changer</button>';
      s.querySelector('.pk-ch').onclick = reset;
      s.querySelector('.pk-ed').onclick = function () { $('.pk-cf').hidden = !$('.pk-cf').hidden; };
      showVeh(); if (opts.onChange) opts.onChange(get());
    };
    /* Nom écrit dans la recherche (ou reçu d'un devis) : séparé en prénom et nom ; une entreprise garde tout son nom. */
    var putName = function (txt) { var C = CL(), co = C.pnCo && C.pnCo({ name: txt }); setCo(co); if (co || !C.pnSplit) { F('lastName').value = co ? String(txt).trim().toUpperCase() : (window.SU_NOM || String)(txt); return; } var r = C.pnSplit(txt); F('firstName').value = C.prenom(r.first); F('lastName').value = C.prenom(r.last); };
    var fresh = function (txt, quiet) {
      st.client = null; st.isNew = true; st.brief = false; $('.pk-bf').hidden = true; $('.pk-s').hidden = true; $('.pk-cf').hidden = false;
      var s = $('.pk-sel'); s.hidden = false; s.innerHTML = '<span class="grow"><b>Nouveau client</b> : écrivez son nom et son téléphone.</span><button type="button" class="btn sm ghost pk-ch">Chercher un client</button>';
      s.querySelector('.pk-ch').onclick = reset;
      if (TW) TW.reset(); setF({ lastName: '', firstName: '', phone: '', email: '', address: '' }); pnClear(); st.pn = null; setCo(false);
      var d = String(txt || '').replace(/\D/g, ''); if (d.length >= 7) F('phone').value = txt; else if (txt) putName(txt);
      if (!quiet) (d.length >= 7 ? F(st.co ? 'lastName' : 'firstName') : F('phone')).focus();
      showVeh(); if (TW) TW.see(); if (opts.onChange) opts.onChange(get());
    };
    var reset = function () {
      if (TW) TW.reset(); st.client = null; st.isNew = false; st.veh = null; st.vehNew = false; st.brief = false; $('.pk-bf').hidden = true; setF({ drName: '', drPhone: '' }); /* le chauffeur d'un client ne reste jamais pour le suivant */
      $('.pk-sel').hidden = true; $('.pk-cf').hidden = true; if ($('.pk-v')) $('.pk-v').hidden = true; $('.pk-s').hidden = false; $('.pk-q').value = ''; draw(); $('.pk-q').focus();
      if (opts.onChange) opts.onChange(get());
    };
    var draw = function () {
      var q = $('.pk-q').value.trim(), qn = norm(q), qd = q.replace(/\D/g, ''), box = $('.pk-r');
      if (!CACHE.c) { box.innerHTML = '<div class="empty">Recherche…</div>'; return load().then(draw); }
      /* Sans recherche : les clients rangés selon « Trier » (A → Z, plus récents, plus utilisés). */
      var empty = qn.length < 2 && qd.length < 3;
      /* Chercher par le matricule ou le modèle de la voiture (demande de Mandiaye, 09/12/2026 : « DK 7190 ») : la voiture mène à son propriétaire. */
      var qp = plateN(q), byCar = {};
      if (!empty && qp.length >= 3) (CACHE.v || []).forEach(function (v) { if (v.off || !v.clientKey) return; var pl = plateN(v.plate || v.id), md = plateN([v.brand, v.model].join(' ')); if ((/\d/.test(qp) && pl.indexOf(qp) >= 0) || (qp.length >= 3 && !/^\d+$/.test(qp) && md.indexOf(qp) >= 0)) byCar[v.clientKey] = v.plate || v.id; });
      var carHit = function (c) { if (byCar[c.id]) return byCar[c.id]; if (qp.length >= 4 && /\d/.test(qp) && /[A-Z]/.test(qp)) { var t = plateN(nameOf(c) + ' ' + (c.oldName || '')); if (t.indexOf(qp) >= 0) return q.toUpperCase(); } return ''; };
      /* Le plus conforme à ce qui est écrit d'abord (la règle de SU_CHERCHE, v1004) : nom, puis numéro (ses derniers chiffres d'abord), puis voiture. */
      var CH = window.SU_CHERCHE, LV = {}, lv = function (c) { var tl = String(c.phone || c.id).replace(/\D/g, '').replace(/^221(?=\d{9}$)/, ''); return CH.lvl({ n: nameOf(c), r: qd.length >= 3 ? [tl] : [], a: qd.length >= 3 ? [c.id] : [], b: [c.oldName, c.company] }, q); };
      var seen = {}, hit = CACHE.c.filter(function (c) {
        var n = norm(nameOf(c)), v = empty ? 0 : lv(c), cr = empty ? '' : carHit(c);
        var ok = empty ? !!n : v >= 0 || !!cr; LV[c.id] = v < 0 ? 20 : v; if (cr && plateN(cr) === qp) LV[c.id] = 0;
        var k = c.id + '|' + n; if (!ok || seen[k]) return false; seen[k] = 1; return true;
      });
      if (empty && a.sortList) hit = a.sortList('clients', hit, nameOf, function (c) { return c.lastSale || c.updatedAt || c.createdAt; }, function (c) { return c.id; });
      if (!empty) hit.sort(function (x, y) { return LV[x.id] - LV[y.id] || nameOf(x).localeCompare(nameOf(y), 'fr'); });
      var pt = CH.part(box, q, hit, empty ? 20 : 15, draw); hit = pt.l;
      var nw = '<button type="button" class="item tv-row pk-new"><div class="grow"><b>➕ Nouveau client</b><div class="small muted">' + (empty ? 'Un client qui n\'est pas encore dans le logiciel' : hit.length ? 'Ce n\'est aucun de ceux-là' : 'Aucun client trouvé pour « ' + esc(q) + ' »') + '</div></div></button>';
      box.innerHTML = nw + hit.map(function (c, i) {
        var nv = vehsOf(/^221\d{9}(-[ep])?$/.test(c.id) ? c.id : keyOf(c.phone), nameOf(c), c.id).length;
        var ch = empty ? '' : carHit(c);
        return '<button type="button" class="item tv-row" data-i="' + i + '"><div class="grow"><b>' + esc(nameOf(c)) + '</b><div class="small muted">' + (ch ? '<span class="plate">' + esc(ch) + '</span> ' : '') + esc([c.phone, nv ? nv + ' véhicule' + (nv > 1 ? 's' : '') : ''].filter(Boolean).join(' · ')) + '</div></div><span class="badge">Choisir</span></button>';
      }).join('') + pt.h;
      box.querySelectorAll('[data-i]').forEach(function (b) { b.onclick = function () { var c = hit[+b.dataset.i], ch = empty ? '' : carHit(c); choose(c);
        /* Trouvé par sa voiture : la voiture est choisie aussi. */
        if (ch) { var p0 = plateN(ch); [].some.call(root.querySelectorAll('.vh-row[data-vh]'), function (r) { var pl = r.querySelector('.plate'); if (pl && plateN(pl.textContent) === p0) { r.click(); return true; } }); } }; });
      box.querySelector('.pk-new').onclick = function () { fresh(q); };
    };
    $('.pk-q').oninput = draw;
    root.addEventListener('su-sort', function () { draw(); }); draw();
    if (SHOW.length > 12) SHOW = SHOW.slice(-12); SHOW.push({ el: root, f: function () { if (!$('.pk-s').hidden) draw(); } });
    if (F('plate')) F('plate').addEventListener('input', function () { if (opts.onChange) opts.onChange(get()); });
    if (F('lastName')) F('lastName').addEventListener('input', function () { if (opts.onChange) opts.onChange(get()); });
    if (opts.onType) ['input', 'change'].forEach(function (ev) { root.addEventListener(ev, function (e) { if (e.target.closest && e.target.closest('[data-k]')) opts.onType(); }); });
    load();
    /* init.key : sa fiche ; init.tw : la réponse déjà donnée à « Est-ce le même client ? » (v995). */
    /* Client déjà connu au départ (devis, demande d'Abdoulaye, rendez-vous) : on le retrouve par son téléphone, sinon on le met en nouveau client rempli. */
    if (opts.init && (opts.init.name || opts.init.phone)) fill(opts.init);
    /* Remet dans les cases ce qui est déjà connu : le client, et depuis la v1009 tout ce qui a été écrit à l'étape d'avant (nouveau véhicule, véhicule corrigé, chauffeur,
       adresse, e-mail…) : jamais demandé deux fois (Cheikh, 26/12/2026 : « pourquoi il demande deux fois l'information du véhicule »). */
    function fill(o) {
      st.wait = o;
      return load().then(function () {
        if (st.wait !== o) return; st.wait = null;
        /* La fiche exacte d'abord (key : deux clients peuvent avoir le même numéro), puis le numéro. Le nom tout seul ne choisit un client que s'il n'y a pas de numéro et qu'un seul client s'appelle ainsi
           (v995 : avant, le premier du même nom était pris, même avec un autre numéro). Un nouveau client dont le numéro est déjà celui d'un autre (« Est-ce le même client ? » pas encore répondu) reste nouveau. */
        var k = keyOf(o.phone), n = norm(o.name), nm1 = function (x) { return norm(nameOf(x)) === n; }, by = function (id) { return CACHE.c.filter(function (x) { return x.id === id; })[0] || null; }, c = o.id ? by(o.id) : null;
        if (!c && o.key && !(o.isNew && !o.hit)) c = by(o.key);
        if (!c && k.length >= 11) { var W0 = n && CL().twins ? CL().twins(CACHE.all, { name: o.name, phone: o.phone }) : null; c = W0 && W0.hit ? W0.by[W0.hit] : n && W0 ? null : by(k); }
        if (!c && k.length < 11 && n) { var L1 = CACHE.c.filter(nm1); if (L1.length === 1) c = L1[0]; }
        if (c) {
          choose(c);
          if (o.id && o.id === c.id) { setF({ phone: o.phone, email: o.email, address: o.address }); if (o.touched) { setCo(o.co); setF({ firstName: o.firstName, lastName: o.lastName }); st.touched = true; } if (TW) { TW.restore(o.tw); TW.see(); } }
          else ['email', 'address'].forEach(function (x) { if (o[x] && !F(x).value) F(x).value = o[x]; });
        } else {
          fresh('', !!o.phone); putName(o.name || ''); if (o.isNew) { setCo(o.co); setF({ firstName: o.firstName, lastName: o.lastName }); }
          setF({ phone: o.phone || '', email: o.email || '', address: o.address || '' }); if (TW) { TW.restore(o.tw); TW.see(); }
        }
        putVeh(o);
        if (opts.brief) { st.brief = true; brief(); }
        if (opts.onChange) opts.onChange(get());
      });
    }
    function putVeh(o) {
      if (!$('.pk-vl')) return; var V = o.veh || null, p = plateN(V ? V.plate : o.plate), hit = false;
      if (o.driver) setF({ drName: o.driver.name, drPhone: o.driver.phone });
      if (!st.isNew && st.pickV) [].some.call(root.querySelectorAll('.vh-row[data-vh]'), function (b) { var pl = b.querySelector('.plate'); if (b.dataset.vh === 'new' || !pl) return false; if (p ? plateN(pl.textContent) !== p : !(V && !V.isNew && norm(b.querySelector('b').textContent) === norm([V.brand, V.model].filter(Boolean).join(' ')))) return false; st.pickV(b.dataset.vh, true); return hit = true; });
      if (V) {
        if (!hit && !st.isNew && st.pickV) st.pickV('new', true);
        ['plate', 'brand', 'model', 'vin', 'fuel'].forEach(function (x) { if (V[x] || !(hit && V.isNew)) F(x).value = V[x] || ''; });
      }
      if (o.driver) setF({ drName: o.driver.name, drPhone: o.driver.phone });
    }
    /* Tout ce qui est écrit dans ce bloc, prêt à être remis dans un autre (init ou fill). Pendant que la liste des clients arrive : ce qu'on est en train de remettre. */
    function carry() {
      var g = get(), v = function (k) { var e = F(k); return e ? e.value.trim() : ''; }, V = null; if (!g.picked) return st.wait || null;
      if ($('.pk-vf') && (st.veh || st.vehNew)) { V = { plate: v('plate').toUpperCase(), brand: v('brand'), model: v('model'), vin: v('vin').toUpperCase(), fuel: v('fuel') }; if (!Object.keys(V).some(function (k) { return V[k]; })) V = null; else V.isNew = !!st.vehNew; }
      return { id: st.client && !st.isNew ? st.client.id : '', isNew: !!st.isNew, hit: !!(TW && TW.hit()), name: g.client.name || '', firstName: v('firstName'), lastName: v('lastName'), touched: !!st.touched, co: !!st.co, phone: v('phone'), email: v('email'), address: v('address'),
        key: g.client.key || '', tw: g.tw || null, plate: V ? V.plate : '', veh: V, driver: F('drName') ? { name: v('drName'), phone: v('drPhone') } : null };
    }
    /* Encaisser : ce qui est déjà rempli se lit en une ligne, sans être redemandé ; « Changer le véhicule » rouvre les cases. */
    function brief() {
      var g = carry(), b = $('.pk-bf'), bx = $('.pk-v'), s = $('.pk-sel'); if (!st.brief || !g) return;
      if (st.isNew && g.name.length >= 2) {
        $('.pk-cf').hidden = true;
        s.innerHTML = '<span class="grow"><b>' + esc(g.name) + '</b>' + (g.phone ? ' · ' + esc(g.phone) : '') + '<br><span class="small">Nouveau client</span></span><button type="button" class="btn sm ghost pk-ed">Modifier</button><button type="button" class="btn sm ghost pk-ch">Chercher un client</button>';
        s.querySelector('.pk-ch').onclick = reset; s.querySelector('.pk-ed').onclick = function () { $('.pk-cf').hidden = !$('.pk-cf').hidden; };
      }
      if (!bx) return; var V = g.veh, d = g.driver && (g.driver.name || g.driver.phone) ? g.driver : null;
      b.innerHTML = '<span class="grow">Véhicule : <b>' + (V ? esc([V.plate, [V.brand, V.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ')) : 'aucun') + '</b>' + (V && !V.plate ? '<br><span class="small" style="color:var(--orange)">Matricule pas écrit : ce véhicule ne sera pas sur la facture.</span>' : '') +
        (d ? '<br><span class="small">Chauffeur : ' + esc([d.name, d.phone].filter(Boolean).join(' · ')) + '</span>' : '') + '</span><button type="button" class="btn sm ghost pk-vch">' + (V && !V.plate ? 'Écrire le matricule' : V || d ? 'Changer le véhicule' : 'Ajouter un véhicule') + '</button>';
      b.hidden = false; bx.hidden = true; b.querySelector('.pk-vch').onclick = function () { unbrief(); if (!V && !st.nv && st.pickV) st.pickV('new'); else if (V && !V.plate) { $('.pk-vf').hidden = false; F('plate').focus(); } };
    }
    function unbrief() { if (!st.brief) return; st.brief = false; $('.pk-bf').hidden = true; if ($('.pk-v')) $('.pk-v').hidden = false; }
    function get() {
      var v = function (k) { var e = F(k); return e ? e.value.trim() : ''; };
      var N = window.SU_NOM || String, P = CL().prenom || String, c0 = st.client && !st.isNew ? st.client : null, pn = st.pn || {}, ln, fn, name;
      /* Client choisi, cases du nom pas touchées : son nom reste ; on n'enregistre que le prénom et le nom sûrs (séparés ou remis à leur place). */
      if (c0 && !st.touched) { name = nameOf(c0); if (!pn.co && !pn.guess && (pn.first || pn.last)) { fn = pn.first; ln = pn.last; } else { fn = c0.firstName || ''; ln = c0.lastName || ''; } }
      else if (st.co) { fn = ''; ln = v('lastName').toUpperCase(); name = c0 && ln === String(nameOf(c0)).toUpperCase() ? nameOf(c0) : ln; }
      else { var wA = v('firstName') + ' ' + v('lastName'); ln = CL().wrN ? CL().wrN(v('lastName'), wA) : N(v('lastName')); fn = CL().wrN ? CL().wrN(v('firstName'), wA) : P(v('firstName')); var keep = c0 && !c0.lastName && !fn && ln === N(nameOf(c0)); name = keep ? nameOf(c0) : [fn, ln].filter(Boolean).join(' '); } /* Prénom puis Nom */
      var picked = !!st.client || st.isNew, veh = null, hc = TW ? TW.hit() : null, tk = TW ? TW.key() : ''; if (hc) name = nameOf(hc); /* nouveau client qui existe déjà (même nom, même numéro) : sa fiche */
      if ($('.pk-vf') && (st.veh || !$('.pk-vf').hidden) && v('plate')) veh = { plate: v('plate').toUpperCase(), brand: v('brand'), model: v('model'), vin: v('vin').toUpperCase().replace(/[^A-Z0-9]/g, ''), fuel: v('fuel'), isNew: st.vehNew };
      var dn = v('drName'), dp = v('drPhone'), driver = dn || dp ? { name: dn.toUpperCase().slice(0, 60), phone: dp.slice(0, 25) } : null;
      return { tw: TW ? TW.ans() : null, driver: driver, picked: picked, isNew: st.isNew, cid: st.client && !st.isNew ? st.client.id : '', client: picked ? { name: name, lastName: ln, firstName: fn, phone: v('phone'), email: v('email'), address: v('address'), key: tk || (st.client && !st.isNew && /^\d{11,15}-[ep]$/.test(st.client.id || '') && ownK() === keyOf(v('phone')) ? st.client.id : keyOf(v('phone'))) } : null, vehicle: veh };
    }
    /* Vérifie et enregistre les nouvelles informations (client, véhicule) avant l'enregistrement principal. */
    function check(need) {
      var m = check0(need); if (!m || !get().picked) return m;
      /* Une case à corriger ne reste jamais cachée. */
      if (/véhicule|VIN/.test(m)) unbrief(); else if (/téléphone|nom|E-mail/.test(m)) $('.pk-cf').hidden = false;
      return m;
    }
    function check0(need) {
      var g = get(); need = need || {};
      if (need.client && !g.picked) return 'Choisissez le client, ou « Nouveau client ».';
      if (g.picked && (st.isNew || st.touched) && !st.co && CL().pnRun && (CL().pnRun(F('firstName'), F('lastName'), {}) || CL().pnHold(F('lastName')))) return 'Prénom et nom remis à leur place : vérifiez-les, puis touchez encore.';
      if (g.isNew && g.client.name.length < 2) return 'Écrivez le prénom ou le nom du client.';
      var twq = g.picked && TW ? TW.ok() : ''; if (twq) return twq;
      if (need.phone && g.client && g.client.phone.replace(/\D/g, '').length < 9) return 'Écrivez le téléphone du client.';
      if (g.client && g.client.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(g.client.email)) return 'E-mail incorrect (ou laissez vide).';
      if (vmode === 'required' && !g.vehicle) return 'Choisissez le véhicule, ou « Nouveau véhicule ».';
      if (g.vehicle && plateN(g.vehicle.plate).length < 4) return 'Écrivez le matricule du véhicule.';
      if (g.vehicle && g.vehicle.vin && (g.vehicle.vin.length < 7 || g.vehicle.vin.length > 17)) return 'Le VIN doit avoir de 7 à 17 lettres ou chiffres (ou laissez vide).';
      return '';
    }
    function save() {
      var g = get(), db = a.db, jobs = [], clean = function (o) { Object.keys(o).forEach(function (k) { if (o[k] === '' || o[k] == null) delete o[k]; }); return o; };
      if (!g.client) return Promise.resolve(g);
      if (g.client.key.length >= 11 && window.SU_SAVECLIENT) jobs.push(Promise.resolve(window.SU_SAVECLIENT(db, g.client.key, clean(Object.assign(TW && TW.hit() ? {} : { name: g.client.name, lastName: g.client.lastName, firstName: g.client.firstName }, { address: g.client.address, email: g.client.email, phone: g.client.phone }, TW && /-[ep]$/.test(g.client.key) ? TW.extra() : {})), st.isNew || st.touched)).then(function () { if (TW) TW.link(g.client.key); }).catch(function () {}));
      if (g.vehicle) jobs.push(db.collection('vehicles').doc(plateN(g.vehicle.plate)).set(Object.assign(isOff(g.vehicle.plate) ? { off: false, onAt: Date.now() } : {}, clean({ plate: g.vehicle.plate, brand: g.vehicle.brand, model: g.vehicle.model, vin: g.vehicle.vin, fuel: g.vehicle.fuel, clientName: g.client.name, lastName: g.client.lastName, firstName: g.client.firstName, phone: g.client.phone, clientKey: g.client.key, driverName: g.driver ? g.driver.name : '', driverPhone: g.driver ? g.driver.phone : '', updatedAt: Date.now() })), { merge: true }).catch(function () {}));
      /* Nom complété sur un client déjà choisi, par un compte qui ne peut pas écrire une fiche existante (Cheikh, 13/12/2026) : le relais corrige la fiche et ses documents. */
      if (st.client && !st.isNew && a.S.ro && g.client.name && g.client.name !== nameOf(st.client) && st.client.id && !(TW && TW.key()) && window.SU_CLIENTS && window.SU_CLIENTS.waCall) jobs.push(window.SU_CLIENTS.waCall('/wa/client/nom', { key: st.client.id, first: g.client.firstName, last: g.client.lastName }).catch(function () {}));
      CACHE.t = 0;
      return Promise.all(jobs).then(function () { return g; });
    }
    return { get: get, check: check, save: save, reset: function () { st.wait = null; reset(); }, carry: carry, fill: fill };
  }
  window.SU_PICK = { mount: mount, plateN: plateN, load: load, vehiclesOf: vehiclesOf, isOff: isOff, reset: function () { CACHE.t = 0; } };
})();
