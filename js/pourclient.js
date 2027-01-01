/* Gestion SU — module Commandes clients (Mandiaye, par le propriétaire, 29/12/2026, v1030 : « des clients ont besoin d'une pièce ; si on ne l'a pas, ils demandent de la commander pour eux »,
   puis « c'est à Mandiaye de décider la somme » et « dans la rubrique Ventes, et il peut apparaître sur réparation et caisse »).
   Une pièce qu'on n'a pas, commandée pour un client : demandée → commandée au fournisseur → arrivée et gardée pour lui → remise (sa vente, ou la facture de sortie de l'atelier).
   Où c'est écrit : dans `quotes` (kind 'cmd', numéro CC…), comme un devis, avec `cmd` { due, note, rep: { id, no }, sup: { sid, oid, name }, got: { pièce: reçues }, arr: { at, byName, how }, told, dep: [{ id, a, m, at }] } et `hist`.
   L'argent : l'acompte est une vraie avance du client (/wa/avance, js/avances.js) : il attend dans « Avances des clients », et il est déduit à la remise. La somme n'est jamais proposée : Mandiaye l'écrit.
   Le fournisseur : la ligne de la commande A… porte `cli` [{ id, no, name, q }] ; quand elle est reçue dans Achats, sync() note ici que la pièce est arrivée.
   La pièce gardée : le stock ne change pas, mais la caisse et l'atelier préviennent avant de la vendre à quelqu'un d'autre (gate()). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var NM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque' }, MOD = ['especes', 'wave', 'om', 'virement', 'cheque'];
  var CO = { SA: 'Saloum Automobile', SUNUS: 'Saloum Univers Services Groupe' }, LOGO = { SA: 'img/saloum-automobile.png', SUNUS: 'img/logo-su.png' };
  var ST = { demande: ['À commander', 'warn'], route: ['En route', 'grey'], arrivee: ['Arrivée, gardée', ''], remise: ['Remise au client', ''], annule: ['Annulée', 'grey'] };
  var URL0 = '#/devis/commandes', VS = { f: 'cours', q: '' };
  function A() { return window.SU; }
  function R(n) { return Math.round(+n || 0); }
  function F(n) { return A().fmt(R(n)) + ' F'; }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function ms(t) { var d = t ? A().toDate(t) : null; return d ? +d : 0; }
  function dT(t) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t)); }
  function dD(t) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit' }).format(new Date(t)); }
  function dK(k) { var m = /^20(\d\d)-(\d\d)-(\d\d)/.exec(k || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
  function err(e) { A().toast('Refusé (' + ((e && (e.error || e.code || e.message)) || 'erreur') + ')'); }
  function cm(d) { return (d && d.cmd) || {}; }
  function nameOf(d) { return (d.client && d.client.name) || 'Client'; }
  function pcs(d) { return (d.items || []).filter(function (i) { return i.pid; }); }
  function what(d) { return (d.items || []).map(function (i) { return i.name + (+i.qty === 1 ? '' : ' × ' + A().qty(i.qty)); }).join(', '); }
  function live(d) { return ['vendu', 'annule', 'refuse', 'nonexec'].indexOf(d.status) < 0; }
  function gotOf(d, pid) { return +((cm(d).got || {})[pid]) || 0; }
  function here(d) { return !!cm(d).arr; }
  function stOf(d) { return d.status === 'vendu' ? 'remise' : !live(d) ? 'annule' : here(d) ? 'arrivee' : cm(d).sup ? 'route' : 'demande'; }
  function late(d) { return live(d) && !here(d) && !!cm(d).due && cm(d).due < today(); }
  function dep(d) { return (cm(d).dep || []).reduce(function (t, x) { return t + (x.off ? 0 : R(x.a)); }, 0); }
  function badge(d) { var s = ST[stOf(d)]; return '<span class="badge ' + s[1] + '">' + s[0] + '</span>' + (late(d) ? ' <span class="badge out">en retard</span>' : ''); }
  /* Mêmes droits que les règles de la base sur les devis : le gérant, le comptable, et l'atelier (Abdoulaye). Les autres lisent. */
  function canMake() { var a = A(); return !!(a.can(['comptable']) || a.S.atRw) && !(a.S.ro && !a.S.atRw); }
  function canDep() { return !!(window.SU_AVANCE && window.SU_AVANCE.canNote()) && !A().S.ro; }
  function ref(id) { return A().db.collection('quotes').doc(id); }
  /* Une écriture sur la commande, avec sa ligne d'historique. */
  function put(d, up, t) { var a = A(); up.updatedAt = Date.now(); up.updatedBy = a.S.email; if (t) up.hist = firebase.firestore.FieldValue.arrayUnion({ at: Date.now(), by: a.S.email, byName: a.myName(), t: t }); return ref(d.id).update(up).then(function () { if (t) a.log('vente', a.myName() + ' · commande ' + (d.no || '') + ' (' + nameOf(d) + ') : ' + t); }); }

  /* ---------- La liste, lue une seule fois pour tout le logiciel (caisse, réparation, achats, alertes) ---------- */
  var L = [], ON = false, RDY = false, OFF = 0, CB = [];
  function start() {
    var a = A(); if (ON || !a || !a.db || !a.S || !a.S.email || Date.now() - OFF < 60e3) return; ON = true;
    a.db.collection('quotes').where('kind', '==', 'cmd').onSnapshot(function (q) { L = []; q.forEach(function (x) { L.push(Object.assign({ id: x.id }, x.data())); }); RDY = true; ring(); }, function () { ON = false; OFF = Date.now(); RDY = true; ring(); });
  }
  function ring() { CB = CB.filter(function (c) { return !c.el || document.body.contains(c.el); }); CB.slice().forEach(function (c) { try { c.f(L); } catch (e) { if (window.console) console.error(e); } }); }
  /* f(liste) tout de suite si elle est lue, puis à chaque changement, tant que el est dans la page. */
  function watch(el, f) { start(); CB.push({ el: el, f: f }); if (RDY) f(L); }
  function ready() { start(); return new Promise(function (ok) { var t0 = Date.now(), k = function () { if (RDY || Date.now() - t0 > 6000) return ok(L); setTimeout(k, 120); }; k(); }); }

  /* ---------- La pièce gardée ---------- */
  /* Combien de cette pièce sont gardées, et pour qui. ex : { id: cette commande, key: ce client, rep: cette réparation } ne compte pas. */
  function keptOf(pid, ex) {
    ex = ex || {}; var out = []; start();
    L.forEach(function (d) { if (!live(d) || d.id === ex.id || (ex.key && d.clientKey === ex.key) || (ex.rep && cm(d).rep && cm(d).rep.id === ex.rep)) return; var n = pcs(d).filter(function (i) { return i.pid === pid; }).reduce(function (t, i) { return t + (+i.qty || 0); }, 0); if (!here(d)) n = Math.min(n, gotOf(d, pid)); if (n > 0) out.push({ d: d, n: n }); });
    return out;
  }
  function keepTxt(pid) { var k = keptOf(pid); return k.length ? k.map(function (x) { return A().qty(x.n) + ' gardée' + (x.n > 1 ? 's' : '') + ' pour ' + nameOf(x.d); }).join(', ') : ''; }
  /* Les pièces de cette vente qui sont gardées pour quelqu'un d'autre. have(pid) : le stock de tous les lieux (null = pas compté). */
  function clash(items, ex, have) {
    var need = {}; (items || []).forEach(function (i) { if (i.pid) need[i.pid] = { n: ((need[i.pid] || {}).n || 0) + (+i.qty || 0), name: i.name }; });
    return Object.keys(need).map(function (pid) { var k = keptOf(pid, ex), q = k.length ? have(pid) : null, r = k.reduce(function (t, x) { return t + x.n; }, 0); return k.length && q !== null && need[pid].n > q - r ? need[pid].name + ' : gardée pour ' + k.map(function (x) { return nameOf(x.d) + ' (' + x.d.no + ')'; }).join(', ') : ''; }).filter(Boolean);
  }
  /* Au début d'un onclick : vrai = on s'arrête une fois pour prévenir ; une 2e touche continue. */
  function gate(btn, l) {
    if (!l || !l.length || btn._keep) return false; btn._keep = true;
    btn.insertAdjacentHTML('beforebegin', '<div class="note warn"><div><b>Pièce gardée pour un autre client</b><br>' + l.map(A().esc).join('<br>') + '<br>Si vous la vendez quand même, touchez encore une fois.</div></div>'); A().toast('Cette pièce est gardée pour un autre client'); return true;
  }

  /* ---------- « Commande pour un client » : la fiche ---------- */
  function radios(n, t) { return '<div class="field"><span>' + t + '</span><div class="roles">' + MOD.map(function (k) { return '<label class="choice"><input type="radio" name="' + n + '" value="' + k + '"><b>' + NM[k] + '</b></label>'; }).join('') + '</div></div>'; }
  function rad(el, n) { return (el.querySelector('input[name=' + n + ']:checked') || {}).value || ''; }
  /* L'acompte : la somme reste vide, c'est Mandiaye qui la décide (« c'est à Mandiaye de décider la somme », 29/12/2026). Le moyen se montre dès qu'il y a une somme ; jamais choisi d'avance. */
  function depBox() { return '<label class="field"><span>Acompte reçu (F)</span><input class="input" id="ccA" type="number" inputmode="numeric" min="0" placeholder="la somme décidée"></label><div id="ccAm" hidden>' + radios('ccm', 'Reçu en') + '<div id="ccAr" hidden></div></div>'; }
  function depBind(el, key) {
    var $ = function (i) { return el.querySelector('#' + i); }, amt = function () { return R($('ccA').value); };
    var RB = window.SU_PREUVE ? window.SU_PREUVE.box($('ccAr'), { key: key, amt: amt }) : null, see = function () { $('ccAm').hidden = !(amt() > 0); if (RB) RB.set(amt() > 0 ? [rad(el, 'ccm')] : []); };
    $('ccA').addEventListener('input', see); [].forEach.call(el.querySelectorAll('input[name=ccm]'), function (r) { r.addEventListener('change', see); });
    return { amt: amt, mode: function () { return rad(el, 'ccm'); }, rec: function () { return RB ? RB.get() : {}; }, busy: function () { return !!(RB && RB.busy()); } };
  }
  /* Ce qui empêche d'enregistrer l'acompte ('' = c'est bon). max : ce qui reste à payer sur la commande. */
  function depBad(D, max) { var m = D.amt(); if (!(m > 0)) return ''; if (m > max) return 'L\'acompte dépasse ce que le client doit payer (' + F(max) + ')'; if (!D.mode()) return 'Touchez comment l\'acompte a été reçu'; if (D.busy()) return 'Le reçu est en train de partir : attendez un instant'; return ''; }
  /* L'acompte enregistré comme une avance du client, puis relié à la commande. */
  function depSave(d, D, send) {
    var a = A(), m = D.amt(), mode = D.mode(), rec = D.rec();
    return window.SU_CLIENTS.waCall('/wa/avance', { name: a.myName(), action: 'noter', key: d.clientKey, client: nameOf(d), amount: m, mode: mode, co: d.company || 'SA', note: ('Acompte ' + d.no + ' : ' + what(d)).slice(0, 150), send: !!send }).then(function (j) {
      if (!j || !j.id) throw j || {}; var x = { id: j.id, a: m, m: mode, at: Date.now(), byName: a.myName() };
      if (window.SU_PREUVE) window.SU_PREUVE.send({ pays: [{ id: j.id, m: mode }], rec: rec });
      d.cmd = Object.assign({}, cm(d), { dep: (cm(d).dep || []).concat([x]) });
      return put(d, { 'cmd.dep': firebase.firestore.FieldValue.arrayUnion(x) }, 'acompte de ' + F(m) + ' reçu en ' + (mode === 'wave' || mode === 'om' ? NM[mode] : NM[mode].toLowerCase())).then(function () { return j; });
    });
  }
  /* o = { client: { name, phone, key, plate… }, items: [lignes], co, rep: { id, no }, d: commande à modifier, done(commande) } */
  function form(o) {
    o = o || {}; var a = A(), esc = a.esc, S = window.SU_STOCK, d = o.d || null, lock = !!d && (!!cm(d).sup || here(d)), lines = JSON.parse(JSON.stringify(d ? d.items || [] : o.items || [])), prods = [], co = d ? d.company : o.co || '', dc = d ? d.client || {} : null, tq = 0;
    if (!canMake()) return a.toast('Demandez à Mandiaye de noter cette commande');
    a.sheet('<h2>' + (d ? 'Modifier ' + esc(d.no) : 'Commande pour un client') + '</h2>' + (d ? '' : '<div class="small muted">Une pièce que nous n\'avons pas, commandée pour lui. Ce n\'est pas encore une vente.</div>') +
      '<div class="field"><span><b>1. Le client *</b></span><div id="ccP"></div></div>' +
      '<div id="ccR"' + (d || (o.client && (o.client.name || o.client.phone)) ? '' : ' hidden') + '><div class="small" style="margin:6px 0"><b>2. La pièce *</b></div>' +
      (lock ? '<div class="note small">La pièce est déjà commandée : ici, seuls le prix, la date et la remarque se changent.</div>' : '<label class="search">' + a.I.search + '<input id="ccQ" type="search" autocomplete="off" placeholder="Nom ou référence de la pièce"></label><div class="list card" id="ccS" hidden></div>') +
      '<div class="card list" id="ccL"></div><div class="card kpi" style="text-align:center"><div class="t">Prix pour le client</div><div class="v" id="ccT">0 F</div><div class="small muted" id="ccTx"></div></div>' +
      '<div class="field"><span>Quelle société vend *</span><div class="seg co-seg" id="ccC">' + ['SA', 'SUNUS'].map(function (k) { return '<button type="button" data-co="' + k + '" class="co-pick co-' + k + (co === k ? ' on' : '') + '" data-noic><img class="co-lg" src="' + LOGO[k] + '" alt=""><span class="co-tx">' + CO[k] + '<small>' + (k === 'SA' ? 'sans TVA' : 'TVA 18 %') + '</small></span></button>'; }).join('') + '</div></div>' +
      '<label class="field"><span>Arrivée prévue le (facultatif)</span><input class="input" id="ccD" type="date" value="' + esc(cm(d).due || '') + '"></label>' +
      '<label class="field"><span>Remarque (facultatif)</span><input class="input" id="ccN" maxlength="150" value="' + esc(cm(d).note || '') + '" placeholder="ex. couleur, côté, pièce d\'occasion acceptée"></label>' +
      (d ? '' : (canDep() ? '<div class="small" style="margin:6px 0"><b>3. L\'acompte</b> <span class="muted">· c\'est Mandiaye qui décide la somme ; laissez vide s\'il n\'y en a pas</span></div>' + depBox() : '<div class="note small">L\'acompte se note par Mandiaye, sur la page de la commande.</div>') +
        '<label class="choice" style="margin-top:6px"><input type="checkbox" id="ccW" checked><b>Envoyer le bon de commande au client sur WhatsApp</b></label>') +
      '<button class="btn full" id="ccGo" style="margin-top:10px">' + (d ? 'Enregistrer' : 'Enregistrer la commande') + '</button></div>', function (el, close) {
      var $ = function (i) { return el.querySelector('#' + i); };
      var i0 = dc ? { name: dc.name, phone: dc.phone, plate: d.vehicle ? String(d.vehicle).split(' · ').pop() : '', key: d.clientKey } : o.client && (o.client.name || o.client.phone) ? o.client : null;
      var PK = window.SU_PICK.mount($('ccP'), { vehicle: 'optional', phone: true, brief: !!i0, init: i0, onChange: function (g) { if (g.picked) $('ccR').hidden = false; } });
      var keyOf = function () { var c = (PK.get() || {}).client || {}, k = /^\d{11,15}-[ep]$/.test(c.key || '') ? c.key : window.SU_CLIENTS.keyOf(c.phone); return String(k || '').length >= 11 ? k : ''; };
      var ht = function () { return lines.reduce(function (t, l) { return t + Math.round((+l.qty || 0) * (+l.price || 0)); }, 0); }, X = function () { return co ? window.SU_DOCS.coTax(co, ht()) : { rate: 0, ht: ht(), tva: 0, ttc: ht() }; };
      var sum = function () { var x = X(); $('ccT').textContent = F(x.ttc); $('ccTx').textContent = x.rate ? 'dont TVA ' + x.rate + ' % : ' + F(x.tva) : co ? 'sans TVA' : 'choisissez la société'; };
      var draw = function () {
        $('ccL').innerHTML = lines.length ? lines.map(function (l, i) { var p = prods.filter(function (x) { return x.id === l.pid; })[0], q = p ? S.qtyAt(p, 'Tous les lieux') : null, free = q === null ? 0 : q - keptOf(l.pid).reduce(function (t, k) { return t + k.n; }, 0);
          return '<div class="item ln-row">' + (p && S.thumb ? S.thumb(p, 34) : '') + '<span class="grow">' + esc(l.name) + (l.ref ? '<div class="small muted">Réf. ' + esc(l.ref) + '</div>' : '') + (!d && !o.rep && free >= (+l.qty || 1) ? '<div class="small" style="color:var(--rouge)">Il y en a ' + a.qty(free) + ' en stock : vous pouvez la vendre tout de suite au comptoir.</div>' : '') + '</span>' +
            '<input class="input" style="width:64px" type="number" min="0" step="1" data-q="' + i + '" value="' + l.qty + '" aria-label="Quantité"' + (lock ? ' disabled' : '') + '><input class="input" style="width:110px" type="number" inputmode="numeric" min="0" data-p="' + i + '" value="' + (l.price || '') + '" placeholder="Prix" aria-label="Prix de vente pour 1"><b style="min-width:90px;text-align:right" data-t="' + i + '">' + F(l.qty * l.price) + '</b>' + (lock ? '' : '<button type="button" class="icon-btn btn-retirer" data-x="' + i + '" aria-label="Retirer">Retirer</button>') + '</div>'; }).join('') : '<div class="empty">Cherchez la pièce au-dessus. Si elle n\'est pas dans le logiciel, touchez « + Nouveau produit ».</div>';
        sum();
      };
      draw();
      $('ccL').addEventListener('input', function (e) { var q = e.target.dataset.q, p = e.target.dataset.p, i = q != null ? +q : p != null ? +p : -1; if (i < 0 || !lines[i]) return; if (q != null) lines[i].qty = Math.max(0, +e.target.value || 0); else lines[i].price = Math.max(0, R(e.target.value)); var t = el.querySelector('[data-t="' + i + '"]'); if (t) t.textContent = F(lines[i].qty * lines[i].price); sum(); });
      $('ccL').onclick = function (e) { var x = e.target.closest('[data-x]'); if (x) { lines.splice(+x.dataset.x, 1); draw(); } };
      $('ccC').onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; co = b.dataset.co; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); sum(); };
      var addP = function (p) { if (!p) return; var w = lines.filter(function (l) { return l.pid === p.id; })[0]; if (w) w.qty = (+w.qty || 0) + 1; else lines.push({ pid: p.id, name: p.name, ref: p.ref || '', unit: p.unit || 'piece', qty: 1, price: R(p.promo || p.price), cat: p.cat || 'bmw', kind: 'piece', warranty: p.warranty || '' }); draw(); };
      if (S.watchProducts) S.watchProducts(function (l) { if (!document.body.contains(el)) return; var n0 = prods.length; prods = l || []; if (!n0) draw(); });
      if (!lock) {
        if (S.addBtn) S.addBtn($('ccQ'), function (p) { prods.push(p); addP(p); $('ccQ').value = ''; $('ccS').hidden = true; });
        var res = function () { var q = $('ccQ').value.trim(), r = $('ccS'); if (q.length < 2) { r.hidden = true; return; } var m = window.SU_CHERCHE(prods.filter(function (p) { return p.unit !== 'service' && !window.SU_IS_AGRO(p.cat) && !p.hasVariants && !p.mergedInto; }), q.toLowerCase()), pt = window.SU_CHERCHE.part(r, q, m, 20, res); r.hidden = false; r.innerHTML = m.length ? pt.l.map(function (p) { return S.pickRow(p, 'data-add="' + esc(p.id) + '"'); }).join('') + pt.h : '<div class="empty">Aucune pièce pour « ' + esc(q) + ' ». Touchez « + Nouveau produit ».</div>'; };
        $('ccQ').oninput = function () { clearTimeout(tq); tq = setTimeout(res, 170); };
        $('ccS').onclick = function (e) { var b = e.target.closest('[data-add]'); if (!b) return; addP(prods.filter(function (x) { return x.id === b.dataset.add; })[0]); $('ccQ').value = ''; $('ccS').hidden = true; };
      }
      var D = $('ccA') ? depBind(el, keyOf) : null;
      $('ccGo').onclick = function () {
        var btn = this, Z = lines.filter(function (l) { return l.qty > 0; }), ck = PK.check({ client: true, phone: true }); if (ck) return a.toast(ck);
        if (!Z.length) return a.toast('Ajoutez la pièce à commander'); var z = Z.filter(function (l) { return !(l.price > 0); })[0]; if (z) return a.toast('Écrivez le prix de : ' + z.name);
        if (!co) return a.toast('Touchez la société qui vend'); var key = keyOf(); if (!key) return a.toast('Écrivez le téléphone du client');
        var x = X(), bad = D ? depBad(D, x.ttc) : ''; if (bad) return a.toast(bad);
        var P0 = d ? d.items || [] : []; if (S.pxGate && S.pxGate(btn, Z.filter(function (l) { return !P0.some(function (y) { return y.pid === l.pid && R(y.price) === R(l.price); }); }))) return;
        if (!d && a.dupGate(btn, function () { return ready().then(function (l) { return l.filter(function (y) { return live(y) && y.clientKey === key && pcs(y).some(function (i) { return Z.some(function (w) { return w.pid === i.pid; }); }); }).map(function (y) { return y.no + ' · ' + what(y) + ' · ' + ST[stOf(y)][0].toLowerCase() + ', du ' + dD(ms(y.at) || Date.now()); }); }); }, 'Cette commande')) return;
        if (D && D.amt() > 0 && window.SU_VERIF && window.SU_VERIF.gate(btn, { lines: [{ m: D.mode(), a: D.amt() }], noPlace: true, what: 'Acompte reçu du client' })) return;
        btn.disabled = true; var g = PK.get(), c = g.client, v = g.vehicle;
        var data = { kind: 'cmd', company: co, sub: { ht: x.ht, tva: x.tva, rate: x.rate }, client: { name: String(c.name || '').slice(0, 80), phone: String(c.phone || '').slice(0, 25) }, clientKey: key, vehicle: v ? [v.brand, v.model, v.plate].filter(Boolean).join(' · ').slice(0, 80) : d ? d.vehicle || '' : '', items: Z, total: x.ttc, validDays: 90 }, due = $('ccD').value || '', note = $('ccN').value.trim().slice(0, 150);
        PK.save().catch(function () {}).then(function () {
          if (d) return put(d, Object.assign(data, { 'cmd.due': due, 'cmd.note': note }), 'modifiée, ' + F(x.ttc)).then(function () { return Object.assign({}, d, data, { cmd: Object.assign({}, cm(d), { due: due, note: note }) }); });
          var yr = new Date().getFullYear(); data.cmd = { due: due, note: note }; if (o.rep) data.cmd.rep = { id: o.rep.id, no: o.rep.no || '' };
          return window.SU_NEXTNO('CC', 'cmdcli-' + yr).then(function (no) {
            Object.assign(data, { no: no, status: 'attente', by: a.S.email, byName: a.myName(), hist: [{ at: Date.now(), by: a.S.email, byName: a.myName(), t: 'demandée par le client, ' + F(x.ttc) }] });
            return a.db.collection('quotes').add(Object.assign({}, data, { at: a.TS() })).then(function (r) { a.log('vente', a.myName() + ' a noté la commande ' + no + ' pour ' + data.client.name + ' : ' + what(data) + ' · ' + F(x.ttc)); return Object.assign({ id: r.id }, data, { at: Date.now() }); });
          });
        }).then(function (y) {
          if (d) return y; var msg = 'Commande ' + y.no + ' enregistrée', snd = $('ccW') && $('ccW').checked;
          return (D && D.amt() > 0 ? depSave(y, D, false).then(function () { msg += ', acompte de ' + F(D.amt()) + ' noté'; }, function (e) { msg += '. L\'acompte n\'est PAS noté (' + ((e && e.error) || 'réseau') + ') : touchez « + Acompte » sur la commande'; }) : Promise.resolve()).then(function () { a.toast(msg); if (snd) tell(y, 'bon').catch(function () {}); return y; });
        }).then(function (y) { close(); if (d) a.toast('Commande modifiée'); if (o.done) o.done(y); }).catch(function (e) { btn.disabled = false; err(e); });
      };
    });
  }

  /* ---------- Le PDF et les messages ---------- */
  function pdf(d) { return window.SU_DOCS.clientOrder(d, { dep: dep(d), modes: (cm(d).dep || []).filter(function (x) { return !x.off; }).map(function (x) { return NM[x.m] || x.m; }).filter(function (x, i, l) { return l.indexOf(x) === i; }).join(', '), due: dK(cm(d).due), arr: here(d) }); }
  function money(d) { var k = dep(d); return 'Total ' + F(d.total) + (k ? ', acompte reçu ' + F(k) + ', reste ' + F(Math.max(0, d.total - k)) + ' à payer à la remise' : ' à payer à la remise') + '.'; }
  /* how : 'bon' = le bon de commande ; 'arrivee' = « votre pièce est arrivée ». Part du numéro de l'entreprise, seulement quand on touche la touche. */
  function tell(d, how) {
    var a = A(), t = 'votre commande ' + d.no + (how === 'arrivee' ? '. Elle est arrivée et nous la gardons pour vous : ' : ' : ') + what(d) + '. ' + (how === 'arrivee' ? '' : cm(d).due ? 'Arrivée prévue le ' + dK(cm(d).due) + '. ' : '') + money(d) + (how === 'arrivee' ? ' Vous pouvez passer la prendre.' : '');
    return pdf(d).then(function (b) { return a.notifyClient({ phone: d.client.phone, name: nameOf(d), title: t.slice(0, 680), file: 'Commande-' + d.no + '.pdf', long: 1 }, b); });
  }

  /* ---------- Chez le fournisseur ---------- */
  function orderAt(d, done) {
    var a = A(), esc = a.esc, D = null, sid = '', q = '', pick = '', P = window.SU_PURCH;
    if (!a.can(['comptable']) || !P || !P.saveOrd) return a.toast('Seul Mandiaye commande chez un fournisseur');
    a.sheet('<h2>Commander au fournisseur</h2><div class="small muted">' + esc(what(d)) + ' · pour ' + esc(nameOf(d)) + '</div><div id="coB"><div class="empty">Chargement des fournisseurs…</div></div>', function (el, close) {
      var box = el.querySelector('#coB'), first = true;
      var open = function (s) { var o = (s && s.orders) || {}; return window.SU_NEUF(Object.keys(o).map(function (k) { return { id: k, o: o[k] }; }).filter(function (x) { return x.o && !x.o.closed && !x.o.cancelled; }), function (x) { return x.o.createdAt; }); };
      var list = function () {
        var use = {}; D.pur.forEach(function (p) { use[p.supplierId] = (use[p.supplierId] || 0) + 1; });
        var l = Object.keys(D.sup).map(function (k) { return Object.assign({ id: k }, D.sup[k]); }).sort(function (x, y) { return (use[y.id] || 0) - (use[x.id] || 0) || String(x.name || '').localeCompare(String(y.name || ''), 'fr'); }); if (q) l = window.SU_CHERCHE(l, q.toLowerCase(), { doc: function (x) { return { n: x.name, r: [x.phone], m: [x.note] }; } });
        var bx = box.querySelector('#coS'); bx.innerHTML = l.length ? l.slice(0, 40).map(function (s) { return '<button type="button" class="item" data-s="' + esc(s.id) + '" data-noic><span class="grow" style="text-align:left"><b>' + esc(s.name || '') + '</b><div class="small muted">' + esc([s.phone || 'pas de numéro', open(s).length ? open(s).length + ' commande(s) en cours' : ''].filter(Boolean).join(' · ')) + '</div></span></button>'; }).join('') : '<div class="empty">Aucun fournisseur à ce nom.</div>';
      };
      var draw = function () {
        if (!sid) {
          box.innerHTML = '<label class="search">' + a.I.search + '<input id="coQ" type="search" autocomplete="off" placeholder="Nom du fournisseur"></label><div class="card list" id="coS"></div>' + (P.supplierSheet ? '<button type="button" class="btn ghost sm" id="coN">Nouveau fournisseur</button>' : '');
          box.querySelector('#coQ').value = q; box.querySelector('#coQ').oninput = function () { q = this.value.trim(); list(); };
          box.querySelector('#coS').onclick = function (e) { var b = e.target.closest('[data-s]'); if (b) { sid = b.dataset.s; pick = ''; draw(); } };
          var n = box.querySelector('#coN'); if (n) n.onclick = function () { P.supplierSheet(null, function (id, nm) { D.sup[id] = Object.assign({ id: id, name: nm }, D.sup[id] || {}); sid = id; draw(); }); };
          return list();
        }
        var s = D.sup[sid] || {}, O = open(s), sites = (window.SU_STOCK.SITES || []);
        box.innerHTML = '<div class="card list"><div class="item"><span class="grow"><b>' + esc(s.name || '') + '</b><div class="small muted">' + esc(s.phone || 'pas de numéro') + '</div></span><button type="button" class="btn sm ghost" id="coX">Changer</button></div></div>' +
          (O.length ? '<div class="field"><span>Sur quelle commande</span><div class="roles">' + O.map(function (x) { return '<label class="choice"><input type="radio" name="coO" value="' + esc(x.id) + '"><b>' + esc(x.o.no || x.id) + '</b> <span class="small muted">' + (x.o.items || []).length + ' produit(s) · du ' + dD(x.o.createdAt || Date.now()) + (x.o.sentAt ? ' · déjà envoyée' : '') + '</span></label>'; }).join('') + '<label class="choice"><input type="radio" name="coO" value="new"><b>Une nouvelle commande</b></label></div></div>' : '') +
          pcs(d).map(function (i) { var c = window.SU_STOCK.costOf ? R(window.SU_STOCK.costOf(i.pid)) : 0; return '<label class="field"><span>Prix du fournisseur pour 1 : ' + esc(i.name) + ' (facultatif)</span><input class="input" type="number" inputmode="numeric" min="0" data-c="' + esc(i.pid) + '" placeholder="' + (c ? 'dernier prix : ' + F(c) : 'plus tard') + '"></label>'; }).join('') +
          (sites.length > 1 && !O.length ? '<label class="field"><span>Livré à</span><select class="input" id="coL">' + sites.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') +
          '<button class="btn full" id="coGo" style="margin-top:8px">Mettre dans la commande du fournisseur</button><div class="small muted">Vous enverrez ensuite le bon de commande au fournisseur, sans le nom du client.</div>';
        box.querySelector('#coX').onclick = function () { sid = ''; draw(); };
        box.querySelector('#coGo').onclick = function () {
          var btn = this, oid = O.length ? rad(box, 'coO') : 'new'; if (!oid) return a.toast('Dites sur quelle commande'); btn.disabled = true;
          (oid === 'new' ? window.SU_NEXTNO('A', 'achats-' + new Date().getFullYear()).then(function (no) { var L0 = box.querySelector('#coL'); return { id: no, o: { no: no, site: L0 ? L0.value : sites[0] || 'Principal', createdAt: Date.now(), by: a.S.email, byName: a.myName(), items: [], ship: 0, discount: 0, invoiceRef: '' } }; }) : Promise.resolve({ id: oid, o: JSON.parse(JSON.stringify(((D.sup[sid] || {}).orders || {})[oid])) })).then(function (x) {
            pcs(d).forEach(function (i) {
              var n = Math.max(0, (+i.qty || 0) - gotOf(d, i.pid)), inp = box.querySelector('[data-c="' + i.pid + '"]'), c = inp ? R(inp.value) : 0, w = x.o.items.filter(function (y) { return y.pid === i.pid; })[0]; if (!(n > 0)) return;
              if (!w) x.o.items.push(w = { pid: i.pid, name: i.name, ref: i.ref || '', cat: i.cat || '', qty: 0, got: 0, bil: 0, cost: c }); else if (c) w.cost = c;
              w.qty = Math.round((w.qty + n) * 1000) / 1000; w.cli = (w.cli || []).concat([{ id: d.id, no: d.no, name: nameOf(d), q: n }]);
            });
            return P.saveOrd(sid, x.id, x.o, s.name || '').then(function () { a.log('achat', a.myName() + ' a mis ' + what(d) + ' dans la commande ' + x.id + ' (' + (s.name || '') + ') pour ' + nameOf(d)); close(); a.toast('Dans la commande ' + x.id + ' chez ' + (s.name || '')); if (done) done(sid, x.id); });
          }).catch(function (e) { btn.disabled = false; err(e); });
        };
      };
      P.watch(function (x) { D = x; if (first && document.body.contains(el)) { first = false; draw(); } });
    });
  }
  /* Une commande fournisseur vient d'être écrite (js/achats.js, saveOrd) : ici, chaque client qui attend une de ses pièces suit. Reçue = arrivée et gardée ; retirée ou annulée = à commander de nouveau. */
  function sync(sid, oid, o, sup) {
    var a = A(), by = {}; (o.items || []).forEach(function (i) { var g = +i.got || 0; (i.cli || []).forEach(function (c) { var n = Math.min(g, +c.q || 0); g -= n; if (!o.cancelled) (by[c.id] = by[c.id] || {})[i.pid] = n; }); });
    return ready().then(function (l) {
      return Promise.all(l.filter(live).map(function (d) {
        var s = cm(d).sup, mine = s && s.sid === sid && s.oid === oid, b = by[d.id], up = {}, t = []; if (!b && !mine) return null;
        if (!b) { up['cmd.sup'] = null; return put(d, up, 'retirée de la commande ' + oid + ' : à commander de nouveau'); }
        if (!mine) { up['cmd.sup'] = { sid: sid, oid: oid, name: sup || '', at: Date.now() }; t.push('commandée' + (sup ? ' chez ' + sup : '') + ' (' + oid + ')'); }
        var g = Object.assign({}, cm(d).got || {}), ch = false; Object.keys(b).forEach(function (p) { if ((+g[p] || 0) !== b[p]) { g[p] = b[p]; ch = true; } }); if (ch) up['cmd.got'] = g;
        var full = pcs(d).length > 0 && pcs(d).every(function (i) { return (+g[i.pid] || 0) >= (+i.qty || 0); });
        if (full && !here(d)) { up['cmd.arr'] = { at: Date.now(), byName: a.myName(), how: 'achat' }; t.push('arrivée, gardée pour le client'); } else if (!full && here(d) && cm(d).arr.how === 'achat') { up['cmd.arr'] = null; t.push('retour au fournisseur : plus en stock'); }
        return Object.keys(up).length ? put(d, up, t.join(', ')) : null;
      }));
    }).catch(function (e) { if (window.console) console.error(e); });
  }
  /* « Nouvel achat » : une pièce attendue par un client prend son nom toute seule. Rend les lignes complétées. */
  function attach(items) {
    var w = L.filter(function (d) { return live(d) && !here(d) && !cm(d).sup; }).sort(function (x, y) { return ms(x.at) - ms(y.at); });
    items.forEach(function (i) { var free = (+i.qty || 0) - (i.cli || []).reduce(function (t, c) { return t + (+c.q || 0); }, 0); w.forEach(function (d) { pcs(d).forEach(function (p) { var n = (+p.qty || 0) - gotOf(d, p.pid); if (p.pid !== i.pid || !(n > 0) || n > free || (i.cli || []).some(function (c) { return c.id === d.id; })) return; free -= n; i.cli = (i.cli || []).concat([{ id: d.id, no: d.no, name: nameOf(d), q: n }]); }); }); });
    return items;
  }
  /* Les pièces demandées par des clients et pas encore commandées : { pièce: { n, who } }. */
  function wanted() { var m = {}; start(); L.forEach(function (d) { if (!live(d) || here(d) || cm(d).sup) return; pcs(d).forEach(function (i) { var x = m[i.pid] = m[i.pid] || { n: 0, who: [] }; x.n += Math.max(0, (+i.qty || 0) - gotOf(d, i.pid)); x.who.push(nameOf(d)); }); }); return m; }
  function forTxt(i) { return i.cli && i.cli.length ? 'Pour ' + i.cli.map(function (c) { return c.name + ' (' + c.no + ')'; }).join(', ') : ''; }

  /* ---------- La remise ---------- */
  /* À la caisse : la vente s'ouvre remplie, l'acompte est déjà coché dans « Encaisser ». */
  function toCaisse(d) {
    var a = A(), S = window.SU_STOCK, sites = S.SITES || [], best = ''; if (!a.can(['vendeur'])) return a.toast('Votre compte ne vend pas au comptoir');
    Promise.all(pcs(d).map(function (i) { return a.db.collection('products').doc(i.pid).get().then(function (x) { return { i: i, p: x.exists ? x.data() : null }; }); })).then(function (l) {
      var ok = sites.filter(function (s) { return l.every(function (x) { var q = x.p ? S.qtyAt(x.p, s) : 0; return q === null || q >= x.i.qty; }); }); best = ok[0] || '';
      if (!best && l.length) return a.toast('La pièce n\'est pas en stock : notez d\'abord sa réception dans Achats');
      try { sessionStorage.setItem('su_cart', JSON.stringify((d.items || []).map(function (i) { return { pid: i.pid || '', name: i.name, ref: i.ref || '', unit: i.pid ? i.unit || 'piece' : 'service', qty: i.qty, price: i.price, cat: i.cat || 'bmw', kind: i.pid ? '' : i.kind || 'mo', warranty: i.warranty || '' }; })));
        sessionStorage.setItem('su_cartClient', JSON.stringify(Object.assign({}, d.client || {}, d.clientKey ? { key: d.clientKey } : {}, d.vehicle ? { plate: String(d.vehicle).split(' · ').pop() } : {}))); sessionStorage.setItem('su_cartQuote', d.id); sessionStorage.setItem('su_cartCo', d.company || 'SA'); sessionStorage.setItem('su_cartDisc', '0'); sessionStorage.setItem('su_cartSite', best); } catch (e) {}
      if (/^#\/caisse/.test(location.hash)) window.SU_VIEWS.caisse('nouvelle'); else location.hash = '#/caisse';
    }).catch(err);
  }
  /* Sur sa réparation : ni vente ni sortie de stock maintenant ; la facture de sortie prend tout, et l'acompte. */
  function toRep(d, r) {
    var a = A(); return window.SU_ATELIER.addCart(r.id, (d.items || []).map(function (i) { return Object.assign({}, i); }), 0).then(function (j) { return put(d, { 'cmd.rep': { id: r.id, no: r.no || j.no || '' } }, 'mise sur la réparation ' + (r.no || j.no || '')).then(function () { a.toast('Mise sur la réparation ' + (r.no || j.no || '') + ' : elle sera sur la facture de sortie' + (j.over ? '. Faites accepter l\'avenant au client' : '')); }); }).catch(function (e) { a.toast(e && e.message === 'CLOS' ? 'Cette réparation est déjà facturée ou fermée' : 'Refusé (' + ((e && (e.code || e.message)) || 'erreur') + ')'); });
  }
  /* Une vente vient d'être enregistrée (caisse ou facture de l'atelier) : la commande du client qui contient ces pièces est finie. */
  function sold(s) {
    if (!s || !s.id) return; ready().then(function (l) {
      var q = {}; (s.items || []).forEach(function (i) { if (i.pid) q[i.pid] = (q[i.pid] || 0) + (+i.qty || 0); });
      l.filter(live).forEach(function (d) { var r = cm(d).rep, mine = (r && s.repairId && r.id === s.repairId) || (d.clientKey && d.clientKey === s.clientKey); if (!mine || !pcs(d).length || !pcs(d).every(function (i) { return (q[i.pid] || 0) >= (+i.qty || 0); })) return; pcs(d).forEach(function (i) { q[i.pid] -= +i.qty || 0; }); put(d, { status: 'vendu', saleNo: s.no || '', saleId: s.id }, 'remise au client, facture ' + (s.no || '')).catch(function () {}); });
    });
  }

  /* ---------- L'acompte après coup, l'annulation ---------- */
  function addDep(d) {
    var a = A(), left = Math.max(0, d.total - dep(d)); if (!canDep()) return a.toast('L\'acompte se note par Mandiaye'); if (!d.clientKey) return a.toast('Cette commande n\'a pas de numéro de client');
    a.sheet('<h2>Acompte · ' + a.esc(d.no) + '</h2><div class="card list"><div class="item"><span class="grow">Prix</span><b>' + F(d.total) + '</b></div>' + (dep(d) ? '<div class="item"><span class="grow">Acompte déjà reçu</span><b>' + F(dep(d)) + '</b></div>' : '') + '</div><div class="small muted" style="margin:6px 0">C\'est Mandiaye qui décide la somme.</div>' + depBox() + '<label class="choice" style="margin-top:6px"><input type="checkbox" id="ccS2" checked><b>Lui envoyer son reçu sur WhatsApp</b></label><button class="btn full" id="ccOk" style="margin-top:10px">Enregistrer l\'acompte</button>', function (el, close) {
      var D = depBind(el, function () { return d.clientKey; });
      el.querySelector('#ccOk').onclick = function () { var btn = this; if (!(D.amt() > 0)) return a.toast('Écrivez la somme reçue'); var bad = depBad(D, left); if (bad) return a.toast(bad); if (window.SU_VERIF && window.SU_VERIF.gate(btn, { lines: [{ m: D.mode(), a: D.amt() }], noPlace: true, to: nameOf(d), what: 'Acompte reçu du client' })) return; btn.disabled = true; depSave(d, D, el.querySelector('#ccS2').checked).then(function (j) { close(); a.toast(j.msg || 'Acompte enregistré'); }).catch(function (e) { btn.disabled = false; a.toast('Pas enregistré : ' + ((e && e.error) || 'pas de réseau, réessayez')); }); };
    });
  }
  /* Ce qui reste vraiment de l'acompte (il peut avoir été rendu ou utilisé depuis la fiche du client). */
  function depLeft(d) {
    var ids = (cm(d).dep || []).map(function (x) { return x.id; }); if (!ids.length || !window.SU_AVANCE || !d.clientKey) return Promise.resolve([]);
    return A().db.collection('payments').where('clientKey', '==', d.clientKey).get().then(function (q) { var P = []; q.forEach(function (x) { P.push(Object.assign({ id: x.id }, x.data())); }); return window.SU_AVANCE.open(P).filter(function (x) { return ids.indexOf(x.id) >= 0; }); });
  }
  function cancel(d) {
    var a = A(), s = cm(d).sup;
    a.sheet('<h2>Annuler la commande ' + a.esc(d.no) + '</h2><div class="small muted">' + a.esc(nameOf(d) + ' · ' + what(d)) + '</div>' + (s ? '<div class="note" style="margin-top:8px">' + (here(d) ? 'La pièce est déjà chez nous : elle reste dans le stock, et on peut la vendre à un autre client.' : 'La pièce est dans la commande ' + a.esc(s.oid) + ' chez ' + a.esc(s.name || 'le fournisseur') + ' : si elle n\'est pas encore partie, retirez-la de cette commande.') + '</div>' : '') +
      '<label class="field"><span>Motif (obligatoire)</span><input class="input" id="cxW" maxlength="120" placeholder="ex. le client ne la veut plus"></label>' + (dep(d) ? '<div class="field"><span>Son acompte de ' + F(dep(d)) + '</span><div class="roles"><label class="choice"><input type="radio" name="cxd" value="rendre"><b>Le rendre maintenant</b></label><label class="choice"><input type="radio" name="cxd" value="garder"><b>Le garder à son nom</b> <span class="small muted">pour un prochain achat</span></label></div></div>' : '') + '<button class="btn danger full" id="cxGo">Annuler la commande</button>', function (el, close) {
      el.querySelector('#cxGo').onclick = function () {
        var w = el.querySelector('#cxW').value.trim(), k = rad(el, 'cxd'), btn = this; if (w.length < 3) return a.toast('Écrivez le motif'); if (dep(d) && !k) return a.toast('Dites ce que devient son acompte'); btn.disabled = true;
        put(d, { status: 'annule', cancelReason: w, cancelBy: a.S.email, cancelAt: Date.now() }, 'annulée : ' + w).then(function () {
          close(); a.toast('Commande annulée'); if (k !== 'rendre') return; return depLeft(d).then(function (l) { var x = l.filter(function (y) { return y.left > 0; })[0]; if (x && window.SU_AVANCE) window.SU_AVANCE.give({ key: d.clientKey, name: nameOf(d) }, x); else a.toast('Son acompte est déjà utilisé ou rendu : voir la fiche du client'); });
        }).catch(function (e) { btn.disabled = false; err(e); });
      };
    });
  }

  /* ---------- Ventes › Commandes clients ---------- */
  var FL = { cours: ['En cours', live], demande: ['À commander', function (d) { return stOf(d) === 'demande'; }], route: ['En route', function (d) { return stOf(d) === 'route'; }], arrivee: ['Arrivées', function (d) { return stOf(d) === 'arrivee'; }], remise: ['Remises', function (d) { return stOf(d) === 'remise'; }], annule: ['Annulées', function (d) { return stOf(d) === 'annule'; }], tout: ['Toutes', function () { return true; }] };
  function row(d) {
    var a = A(), esc = a.esc, k = dep(d), o = live(d);
    return '<a class="item" href="' + URL0 + '/' + encodeURIComponent(d.id) + '"><div class="grow"><b>' + esc(nameOf(d)) + '</b> · ' + esc(what(d)) + '<div class="small muted">' + esc([d.no, dD(ms(d.at) || Date.now()), d.vehicle, o && !here(d) && cm(d).due ? 'prévue le ' + dK(cm(d).due) : '', cm(d).sup && o && !here(d) ? 'chez ' + (cm(d).sup.name || 'fournisseur') : '', d.saleNo ? 'facture ' + d.saleNo : ''].filter(Boolean).join(' · ')) + '</div></div><span style="text-align:right"><b>' + F(d.total) + '</b>' + (k && o ? '<div class="small muted">acompte ' + F(k) + '</div>' : '') + '</span>' + badge(d) + '</a>';
  }
  function kSheet(t, l) { var a = A(); a.sheet('<h2>' + a.esc(t) + '</h2><div class="card list" id="kcL">' + (l.length ? window.SU_NEUF(l, function (d) { return ms(d.at); }).map(row).join('') : '<div class="empty">Rien pour le moment.</div>') + '</div>', function (el, close) { [].forEach.call(el.querySelectorAll('a.item'), function (n) { n.addEventListener('click', function () { close(); }); }); }); }
  function viewList(neuf) {
    var a = A(), esc = a.esc;
    a.shell('devis', '<div class="stack" id="ccV"><div class="head"><div><h1>Commandes clients</h1><div class="muted">Les pièces que nous n\'avons pas, commandées pour un client.</div></div></div>' + (canMake() ? '<button class="btn" id="ccNew" style="width:max-content">+ Commande pour un client</button>' : '') +
      '<div class="grid4" id="ccK"></div><label class="search">' + a.I.search + '<input id="ccF" type="search" autocomplete="off" placeholder="Client, pièce, numéro, véhicule" value="' + esc(VS.q) + '"></label><div class="chips" id="ccO" data-lab="Afficher"></div><div class="card list" id="ccB"><div class="empty">Chargement…</div></div></div>');
    var el = document.getElementById('ccV'); if (!el) return; var $ = function (i) { return document.getElementById(i); };
    var draw = function () {
      if (!$('ccB')) return; var cnt = function (k) { return L.filter(FL[k][1]); }, q = VS.q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(), on = L.filter(function (d) { return live(d); });
      $('ccK').innerHTML = [['À commander', cnt('demande').length, 'chez un fournisseur', cnt('demande').length ? 'warn' : ''], ['En route', cnt('route').length, 'chez les fournisseurs', ''], ['Arrivées', cnt('arrivee').length, 'gardées, à remettre', cnt('arrivee').length ? 'ok' : ''], ['Acomptes reçus', F(on.reduce(function (t, d) { return t + dep(d); }, 0)), 'pas encore une vente', '']].map(function (c, i) { return '<div class="card kpi" data-kc="' + i + '" role="button" tabindex="0"><div class="t">' + c[0] + '</div><div class="v ' + c[3] + '">' + c[1] + '</div><div class="small muted">' + c[2] + '</div></div>'; }).join('');
      [].forEach.call($('ccK').children, function (c, i) { c.onclick = function () { kSheet(['À commander', 'En route', 'Arrivées, gardées pour le client', 'Acomptes reçus'][i], i < 3 ? cnt(['demande', 'route', 'arrivee'][i]) : on.filter(function (d) { return dep(d) > 0; })); }; });
      $('ccO').innerHTML = Object.keys(FL).map(function (k) { return '<button type="button" class="chip' + (VS.f === k ? ' on' : '') + '" data-f="' + k + '">' + FL[k][0] + ' · ' + cnt(k).length + '</button>'; }).join('');
      var l = L.filter(function (d) { if (!q) return FL[VS.f][1](d); var h = [d.no, nameOf(d), (d.client || {}).phone, d.vehicle, what(d), (d.items || []).map(function (i) { return i.ref; }).join(' '), d.saleNo, (cm(d).sup || {}).name, (cm(d).sup || {}).oid].join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return q.split(/\s+/).every(function (w) { return h.indexOf(w) >= 0; }); });
      $('ccB').innerHTML = l.length ? window.SU_NEUF(l, function (d) { return ms(d.at); }).map(row).join('') : '<div class="empty">' + (q ? 'Aucune commande pour « ' + esc(VS.q.trim()) + ' ».' : L.length ? 'Aucune commande ici.' : 'Aucune commande pour le moment. Quand un client demande une pièce que nous n\'avons pas, touchez « + Commande pour un client ».') + '</div>';
    };
    $('ccF').oninput = function () { VS.q = this.value; draw(); }; $('ccO').onclick = function (e) { var b = e.target.closest('[data-f]'); if (b) { VS.f = b.dataset.f; draw(); } };
    var go = function (y) { location.hash = URL0 + '/' + encodeURIComponent(y.id); }; if ($('ccNew')) $('ccNew').onclick = function () { form({ done: go }); };
    watch(el, draw); if (neuf && canMake()) { try { history.replaceState(null, '', URL0); } catch (e) {} form({ done: go }); }
  }

  /* ---------- La page d'une commande ---------- */
  function viewOne(id) {
    var a = A(), esc = a.esc, rep = null, repK = '';
    a.shell('devis', '<div class="stack" id="cc1"><div class="card"><div class="empty">Chargement…</div></div></div>');
    a.sub(ref(id).onSnapshot(function (x) {
      var el = document.getElementById('cc1'); if (!el) return; if (!x.exists || x.data().kind !== 'cmd') { el.innerHTML = '<a href="' + URL0 + '" class="small">‹ Commandes clients</a><div class="card"><div class="empty">Commande introuvable.</div></div>'; return; }
      var d = Object.assign({ id: x.id }, x.data()), c = cm(d), s = stOf(d), o = live(d), M = canMake(), k = dep(d), left = Math.max(0, d.total - k), H = d.hist || [];
      var step = function (on, t, sub) { return '<div class="item"><span class="at-dot' + (on ? ' on' : '') + '"></span><div class="grow"><b>' + t + '</b>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div></div>'; };
      el.innerHTML = '<a href="' + URL0 + '" class="small">‹ Commandes clients</a><div class="head"><div><h1 style="font-size:22px">' + esc(d.no) + '</h1><div class="muted small">' + (d.clientKey ? '<a href="#/clients/' + encodeURIComponent(d.clientKey) + '">' + esc(nameOf(d)) + '</a>' : esc(nameOf(d))) + (d.client && d.client.phone ? ' · ' + esc(d.client.phone) : '') + (d.vehicle ? ' · ' + esc(d.vehicle) : '') + ' · ' + dD(ms(d.at) || Date.now()) + '</div></div><span>' + badge(d) + '</span></div>' +
        (s === 'annule' ? '<div class="note warn">Commande annulée' + (d.cancelReason ? ' : ' + esc(d.cancelReason) : '') + '</div>' : '') + (s === 'remise' && d.saleNo ? '<div class="note">Remise au client avec la facture <b>' + esc(d.saleNo) + '</b>.</div>' : '') + '<div id="c1R"></div>' +
        (M && s === 'demande' ? '<button class="btn full" id="c1O">Commander au fournisseur</button><button class="btn ghost full" id="c1A">La pièce est déjà chez nous</button>' : '') +
        (M && s === 'route' ? '<a class="btn full" href="#/achats/c/' + encodeURIComponent(c.sup.sid) + '/' + encodeURIComponent(c.sup.oid) + '">Ouvrir la commande ' + esc(c.sup.oid) + (c.sup.name ? ' (' + esc(c.sup.name) + ')' : '') + '</a><div class="small muted">Quand vous la réceptionnez dans Achats, la pièce est notée arrivée et gardée pour ce client.</div><button class="btn ghost full" id="c1A">La pièce est déjà chez nous</button>' : '') +
        (M && s === 'arrivee' ? '<button class="btn full wa" id="c1W">' + (c.told ? 'Prévenir encore le client' : 'Prévenir le client sur WhatsApp') + '</button>' + (c.told ? '<div class="small muted">Prévenu le ' + dT(c.told.at) + (c.told.byName ? ' par ' + esc(c.told.byName) : '') + '.</div>' : '') + (c.rep ? '' : '<button class="btn full" id="c1V">Remettre au client (comptoir)</button>') : '') +
        '<div class="card list"><div class="card-h">La pièce</div>' + (d.items || []).map(function (i) { return '<div class="item"><span class="grow">' + (i.pid ? '<a href="#/stock/' + encodeURIComponent(i.pid) + '">' + esc(i.name) + '</a>' : esc(i.name)) + ' × ' + a.qty(i.qty) + (i.ref ? '<div class="small muted">Réf. ' + esc(i.ref) + '</div>' : '') + '</span><b>' + F(i.qty * i.price) + '</b></div>'; }).join('') + (d.sub && d.sub.rate ? '<div class="item"><span class="grow muted">TVA ' + d.sub.rate + ' %</span><span>' + F(d.sub.tva) + '</span></div>' : '') + '<div class="item"><b class="grow">Prix pour le client</b><b>' + F(d.total) + '</b></div>' +
          (c.dep || []).map(function (y) { return '<div class="item"><span class="grow">Acompte · ' + esc(NM[y.m] || y.m) + '<div class="small muted">reçu le ' + dT(y.at) + (y.byName ? ', noté par ' + esc(y.byName) : '') + '<span data-dl="' + esc(y.id) + '"></span></div></span><b>− ' + F(y.a) + '</b></div>'; }).join('') + (o ? '<div class="item"><b class="grow">À payer à la remise</b><b style="font-size:20px">' + F(left) + '</b></div>' : '') + '</div>' +
        (o && canDep() && left > 0 ? '<button class="btn ghost full" id="c1D">+ Acompte</button>' : '') +
        '<div class="card list"><div class="card-h">Où elle en est</div>' + step(true, 'Demandée par le client', dT(ms(d.at) || Date.now()) + (d.byName ? ' · notée par ' + esc(d.byName) : '') + (k ? ' · acompte reçu' : '')) + step(!!c.sup || here(d), 'Commandée au fournisseur', c.sup ? esc([c.sup.name, c.sup.oid].filter(Boolean).join(' · ')) + (c.sup.at ? ' · ' + dT(c.sup.at) : '') : here(d) ? 'déjà chez nous' : c.due ? 'arrivée prévue le ' + dK(c.due) : '') + step(here(d), 'Arrivée, gardée pour lui', here(d) ? dT(c.arr.at) + (c.arr.byName ? ' · ' + esc(c.arr.byName) : '') : c.due ? 'prévue le ' + dK(c.due) : 'pas de date') + step(s === 'remise', 'Remise au client', d.saleNo && s === 'remise' ? 'facture ' + esc(d.saleNo) : '') + '</div>' +
        (c.note ? '<div class="note">Remarque : ' + esc(c.note) + '</div>' : '') + '<div id="c1B">' + window.SU_FIND.docBar(['pdf', 'print', 'wa', 'share'], M && o) + '</div>' + (M && o ? '<button class="btn ghost full" id="c1E">Modifier</button>' : '') + (M && s === 'annule' ? '<button class="btn ghost full" id="c1U">Reprendre cette commande</button>' : '') +
        (H.length ? '<div class="card list"><div class="card-h">Historique</div>' + window.SU_NEUF(H, function (y) { return y.at; }).map(function (y) { return '<div class="item"><span class="grow">' + esc(a.cap ? a.cap(y.t || '') : y.t || '') + '</span><span class="small muted">' + dT(y.at) + ' · ' + esc(y.byName || '') + '</span></div>'; }).join('') + '</div>' : '');
      var on = function (i, f) { var b = el.querySelector('#' + i); if (b) b.onclick = f; };
      on('c1O', function () { orderAt(d, function (sid, oid) { location.hash = '#/achats/c/' + encodeURIComponent(sid) + '/' + encodeURIComponent(oid); }); });
      on('c1A', function () {
        var b = this; b.disabled = true; Promise.all(pcs(d).map(function (i) { return a.db.collection('products').doc(i.pid).get().then(function (y) { var p = y.exists ? y.data() : null, q = p ? window.SU_STOCK.qtyAt(p, 'Tous les lieux') : 0, r = keptOf(i.pid, { id: d.id }).reduce(function (t, z) { return t + z.n; }, 0); return q === null || q - r >= (+i.qty || 0) ? '' : i.name; }); })).then(function (l) {
          b.disabled = false; l = l.filter(Boolean); if (l.length) return a.toast('Pas (assez) en stock : ' + l.join(', ') + '. Notez d\'abord sa réception dans Achats'); return a.ask('La pièce est chez nous ? Elle sera gardée pour ' + nameOf(d) + '.', 'Oui, la garder pour lui').then(function (y) { if (y) return put(d, { 'cmd.arr': { at: Date.now(), byName: a.myName(), how: 'main' } }, 'arrivée, gardée pour le client').then(function () { a.toast('Gardée pour ' + nameOf(d)); }); });
        }).catch(function (e) { b.disabled = false; err(e); });
      });
      on('c1W', function () { var b = this, t = b.textContent; b.disabled = true; b.textContent = 'Envoi…'; tell(d, 'arrivee').then(function () { return put(d, { 'cmd.told': { at: Date.now(), byName: a.myName() } }, 'client prévenu sur WhatsApp'); }).catch(function () {}).then(function () { if (document.body.contains(b)) { b.disabled = false; b.textContent = t; } }); });
      on('c1V', function () { toCaisse(d); }); on('c1D', function () { addDep(d); }); on('c1E', function () { form({ d: d }); }); on('c1U', function () { put(d, { status: 'attente', cancelReason: '' }, 'reprise').then(function () { a.toast('Commande reprise'); }).catch(err); });
      window.SU_FIND.bindDocBar(el.querySelector('#c1B'), function () { return pdf(d); }, 'Commande-' + d.no + '.pdf', 'Bonjour ' + nameOf(d) + ', voici votre commande ' + d.no + ' : ' + what(d) + '. ' + money(d) + '\n' + (CO[d.company] || CO.SA), d.client && d.client.phone, function () { cancel(d); });
      /* Sa voiture est à l'atelier : la pièce va sur la réparation, donc sur la facture unique de sortie. */
      var rb = el.querySelector('#c1R'), putR = function () { if (!rb || !document.body.contains(rb) || !o) return; if (c.rep) { rb.innerHTML = '<a class="btn ' + (s === 'arrivee' ? '' : 'ghost ') + 'full" href="#/atelier/' + encodeURIComponent(c.rep.id) + '">Ouvrir la réparation ' + esc(c.rep.no || '') + '</a><div class="small muted">La pièce est sur cette réparation : elle sera sur la facture de sortie, et l\'acompte y sera déduit.</div>'; return; } if (rep && M) { rb.innerHTML = '<div class="card pad" style="border:1.5px solid var(--vert)"><b>' + esc(rep.plate || 'Son véhicule') + ' est à l\'atelier</b> <span class="small muted">' + esc(rep.no || '') + '</span><div class="small muted" style="margin:4px 0 8px">Mettre cette pièce sur sa réparation : elle sera sur la facture de sortie, avec le reste.</div><button type="button" class="btn full" id="c1P">Mettre sur sa réparation</button></div>'; rb.querySelector('#c1P').onclick = function () { this.disabled = true; toRep(d, rep); }; } };
      putR(); var pl = String(d.vehicle || '').split(' · ').pop(), pk = pl + '|' + d.clientKey; if (o && !c.rep && repK !== pk && window.SU_ATELIER && window.SU_ATELIER.openRep) { repK = pk; window.SU_ATELIER.openRep(d.vehicle ? pl : '', d.clientKey).then(function (r) { rep = r; rb = document.querySelector('#cc1 #c1R'); putR(); }); }
      if (k && a.can(['comptable'])) depLeft(d).then(function (l) { (c.dep || []).forEach(function (y) { var n = el.querySelector('[data-dl="' + y.id + '"]'), z = l.filter(function (w) { return w.id === y.id; })[0]; if (n && o && (!z || z.left < y.a)) n.innerHTML = '<br><b style="color:var(--rouge)">' + (z ? 'il en reste ' + F(z.left) : 'rendu, annulé ou déjà utilisé') + ' : voir la fiche du client</b>'; }); }).catch(function () {});
    }, function () { var el = document.getElementById('cc1'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture refusée.</div></div>'; }));
  }
  /* Appelée par la page Devis (js/devis.js) : #/devis/commandes, #/devis/commandes/nouveau, #/devis/commandes/<id>. */
  function view(arg) { start(); var x = String(arg || ''); if (!x || x === 'nouveau') return viewList(x === 'nouveau'); return viewOne(decodeURIComponent(x)); }

  /* ---------- À la caisse et sur la réparation ---------- */
  /* Les commandes en cours de ce client, montrées à la caisse sous son nom. */
  function forCaisse(box, key, cur) { /* cur : la commande déjà dans cette vente */
    if (!box) return; var esc = A().esc, k = typeof key === 'function' ? key() : key, l = k ? L.filter(function (d) { return live(d) && d.clientKey === k; }) : [];
    box.innerHTML = l.length ? '<div class="card list">' + window.SU_NEUF(l, function (d) { return ms(d.at); }).map(function (d) { return '<div class="item"><span class="grow"><b>Sa commande ' + esc(d.no) + '</b> · ' + esc(what(d)) + '<div class="small muted">' + ST[stOf(d)][0] + (dep(d) ? ' · acompte ' + F(dep(d)) : '') + (cm(d).rep ? ' · sur la réparation ' + esc(cm(d).rep.no) : '') + '</div></span>' + (d.id === cur ? '<span class="badge">dans cette vente</span>' : stOf(d) === 'arrivee' && !cm(d).rep ? '<button type="button" class="btn sm" data-cc="' + esc(d.id) + '">La remettre</button>' : '<a class="btn sm ghost" href="' + URL0 + '/' + encodeURIComponent(d.id) + '">Voir</a>') + '</div>'; }).join('') + '</div>' : '';
    [].forEach.call(box.querySelectorAll('[data-cc]'), function (b) { b.onclick = function () { var d = L.filter(function (x) { return x.id === b.dataset.cc; })[0]; if (d) toCaisse(d); }; });
  }
  /* Sur une réparation : ses pièces commandées, ce qui manque encore (sh = [{ pid, name, need, have }]) avec « Commander pour ce client », et les commandes arrivées de ce client. */
  function forRep(box, r, sh, W) {
    if (!box) return; start(); var a = A(), esc = a.esc, key = r.clientKey || (window.SU_CLIENTS.keyOf ? window.SU_CLIENTS.keyOf(r.phone) : ''), P = (r.parts || []), mine = L.filter(function (d) { return live(d) && cm(d).rep && cm(d).rep.id === r.id; }), his = L.filter(function (d) { return stOf(d) === 'arrivee' && !cm(d).rep && key && d.clientKey === key; });
    var miss = (sh || []).filter(function (x) { return !mine.some(function (d) { return pcs(d).some(function (i) { return i.pid === x.pid; }); }); }), M = W && canMake();
    box.innerHTML = !mine.length && !his.length && !(miss.length && M) ? '' : '<div class="card list"><div class="card-h">Pièces commandées pour ce client</div>' +
      mine.map(function (d) { return '<a class="item" href="' + URL0 + '/' + encodeURIComponent(d.id) + '"><span class="grow"><b>' + esc(what(d)) + '</b><div class="small muted">' + esc(d.no) + (dep(d) ? ' · acompte ' + F(dep(d)) : '') + (!here(d) && cm(d).due ? ' · prévue le ' + dK(cm(d).due) : '') + '</div></span>' + badge(d) + '</a>'; }).join('') +
      his.map(function (d) { return '<div class="item"><span class="grow"><b>' + esc(what(d)) + '</b><div class="small muted">' + esc(d.no) + ' · arrivée, gardée pour lui' + (dep(d) ? ' · acompte ' + F(dep(d)) : '') + '</div></span>' + (M ? '<button type="button" class="btn sm" data-cr="' + esc(d.id) + '">Mettre sur la réparation</button>' : '') + '</div>'; }).join('') +
      (M ? miss.map(function (x, i) { return '<div class="item"><span class="grow"><b>' + esc(x.name) + '</b><div class="small muted">il en faut ' + a.qty(x.need) + ', ' + (x.have > 0 ? a.qty(x.have) + ' en stock' : 'en rupture') + '</div></span><button type="button" class="btn sm" data-cn="' + i + '">Commander pour ce client</button></div>'; }).join('') : '') + '</div>';
    [].forEach.call(box.querySelectorAll('[data-cr]'), function (b) { b.onclick = function () { var d = L.filter(function (x) { return x.id === b.dataset.cr; })[0]; if (d) { b.disabled = true; toRep(d, r); } }; });
    [].forEach.call(box.querySelectorAll('[data-cn]'), function (b) { b.onclick = function () { var x = miss[+b.dataset.cn], l = P.filter(function (p) { return p.pid === x.pid; })[0] || {}; form({ client: { name: r.clientName || '', phone: r.phone || '', key: key, plate: r.plate || '' }, co: r.company || 'SA', rep: { id: r.id, no: r.no || '' }, items: [{ pid: x.pid, name: l.name || x.name, ref: l.ref || '', unit: 'piece', qty: x.need, price: R(l.price), cat: 'bmw', kind: 'piece', warranty: l.warranty || '' }] }); }; });
  }
  /* Alertes et tableau de bord : ce qui demande un geste (pas ce qui est en route et à l'heure). */
  function alerts() {
    return ready().then(function (l) { return l.filter(function (d) { return live(d) && (stOf(d) !== 'route' || late(d)); }).map(function (d) { var s = stOf(d); return { k: 'cc', t: s === 'arrivee' ? cm(d).arr.at : ms(d.at), title: nameOf(d) + ' · ' + what(d), sub: (s === 'arrivee' ? (cm(d).told ? 'arrivée, client prévenu : à remettre' : 'arrivée : prévenez le client') : late(d) ? 'en retard, prévue le ' + dK(cm(d).due) : 'à commander au fournisseur') + ' · ' + d.no, href: URL0 + '/' + encodeURIComponent(d.id) }; }); });
  }

  /* La ligne « Commandes clients » de la rubrique Ventes, sous « Facture proforma ». Elle est posée ici, dans le menu déjà dessiné, avec les mêmes droits que « Facture proforma ». */
  function menu() {
    [].forEach.call(document.querySelectorAll('a[href="#/devis/proforma"]'), function (p) {
      if (p.closest('#main') || (p.nextElementSibling && p.nextElementSibling.getAttribute('data-ccm'))) return; var n = p.cloneNode(true), w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), t; n.setAttribute('href', URL0); n.setAttribute('data-ccm', '1'); n.removeAttribute('aria-current'); n.classList.remove('on', 'active');
      while ((t = w.nextNode())) if (/proforma/i.test(t.nodeValue)) t.nodeValue = 'Commandes clients'; if (location.hash.indexOf(URL0) === 0) n.classList.add('on'); p.parentNode.insertBefore(n, p.nextSibling);
    });
  }
  var MT = 0; new MutationObserver(function () { if (!MT) MT = setTimeout(function () { MT = 0; menu(); }, 60); }).observe(document.documentElement, { childList: true, subtree: true });

  window.SU_CCLI = { view: view, form: form, watch: watch, start: start, ready: ready, sync: sync, attach: attach, wanted: wanted, forTxt: forTxt, keptOf: keptOf, keepTxt: keepTxt, clash: clash, gate: gate, sold: sold, forCaisse: forCaisse, forRep: forRep, alerts: alerts, canMake: canMake, dep: function (id) { var d = L.filter(function (x) { return x.id === id; })[0]; return d ? dep(d) : 0; }, depRep: function (id) { return L.reduce(function (t, d) { return t + (live(d) && cm(d).rep && cm(d).rep.id === id ? dep(d) : 0); }, 0); }, st: function (d) { return ST[stOf(d)]; }, URL: URL0 };
})();
