/* Gestion SU — module Reçus de paiement (Cheikh, 25/12/2026, v1000 : « joindre les reçus des Wave, des Orange Money, des virements, des chèques,
   et tous doivent être gardés sur l'historique des clients, comme preuve si le client conteste un jour la somme versée »).
   Le fichier (photo ou PDF) part dans pieces/preuves/ (jamais public) ; le relais (/wa/preuve) l'écrit sur le paiement (`payments.files`, `ref`),
   ou sur la vente payée comptant, qui n'a pas de paiement à part (`sales.files`, `payRef`), ou sur la commande du site (`orders.files`, `payRef`).
   Un reçu n'est jamais effacé : joint par erreur, il est « retiré » avec un motif et reste visible (off, offWhy, offBy, offAt).
   box() : la partie « Joindre le reçu » d'une fenêtre de paiement, une par moyen ; send() : après l'enregistrement ; client() : la carte de la fiche
   du client ; sale() : la carte de la fiche d'une facture ; join() : joindre ou retirer un reçu plus tard. */
(function () {
  'use strict';
  var NM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque', echange: 'Échange', avoir: 'Avoir', credit: 'À crédit' };
  var TI = { wave: 'Reçu Wave', om: 'Reçu Orange Money', virement: 'Reçu du virement', cheque: 'Photo du chèque', echange: 'Papier de l\'échange', especes: 'Papier signé' };
  var ASK = ['wave', 'om', 'virement', 'cheque', 'echange']; /* les moyens qui laissent un reçu */
  function A() { return window.SU; }
  function F(n) { return A().fmt(Math.round(+n || 0)) + ' F'; }
  function when(t) { if (!t) return ''; var d = new Date(t); return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit' }).format(d) + ' à ' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit', hour12: false }).format(d); }
  function live(l) { return (l || []).filter(function (f) { return f && f.u && !f.off; }); }

  /* ---------- Dans une fenêtre de paiement ---------- */
  /* box(élément, { key: function () { return numéro du client } }) → { set([moyens]), get() : { wave: { f: [fichiers], ref } }, busy() }.
     Une partie par moyen, montrée seulement quand ce moyen est choisi ; ce qu'on y a joint reste si on change d'avis. */
  function box(el, o) {
    o = o || {}; var B = {}, cur = [], a = A(); if (!el) return { set: function () {}, get: function () { return {}; }, busy: function () { return false; } };
    el.innerHTML = ''; el.classList.add('pv-box');
    var mk = function (m) {
      var d = document.createElement('div'); d.className = 'pv-m';
      d.innerHTML = '<div class="pv-a"></div>' + (a.cgWaOk && a.cgWaOk() ? '<button type="button" class="btn ghost sm pv-w">Reçu envoyé sur WhatsApp</button>' : '') +
        '<label class="field pv-n" hidden><span>' + (m === 'cheque' ? 'N° du chèque' : 'N° du reçu') + '</span><input class="input" maxlength="40" autocomplete="off" placeholder="facultatif"></label>';
      el.appendChild(d);
      var x = { el: d, at: a.attach(d.querySelector('.pv-a'), 'preuves', { t: (TI[m] || 'Reçu') + ' (photo ou PDF)', b: m === 'cheque' ? 'Joindre la photo du chèque' : 'Joindre le reçu', on: function (n) { d.querySelector('.pv-n').hidden = !n; } }) };
      var w = d.querySelector('.pv-w'); if (w) w.onclick = function () {
        a.cgWa(null, null, { t: 'Reçu envoyé sur WhatsApp', s: 'Les photos envoyées au numéro de l\'entreprise : ouvrez le client, puis touchez son reçu.', key: o.key ? String(o.key() || '').replace(/-[ep]$/, '') : '', raw: function (b) { x.at.add(b, 'image/jpeg', (TI[m] || 'Reçu') + ' (WhatsApp).jpg'); } });
      };
      return x;
    };
    return {
      set: function (l) { cur = (l || []).filter(function (m, i, t) { return m && t.indexOf(m) === i && (o.all || ASK.indexOf(m) >= 0); }); cur.forEach(function (m) { if (!B[m]) B[m] = mk(m); }); Object.keys(B).forEach(function (m) { B[m].el.hidden = cur.indexOf(m) < 0; }); el.hidden = !cur.length; },
      get: function () { var r = {}; cur.forEach(function (m) { var f = B[m] ? B[m].at.get() : []; if (f.length) r[m] = { f: f, ref: B[m].el.querySelector('.pv-n input').value.trim().slice(0, 40) }; }); return r; },
      busy: function () { return cur.some(function (m) { return B[m] && B[m].at.busy(); }); }
    };
  }

  /* ---------- Écrire (toujours par le relais) ---------- */
  function qKey() { var a = A(); return 'su_preuves_' + ((a && a.S && a.S.email) || 'x'); }
  function qGet() { try { return JSON.parse(localStorage.getItem(qKey()) || '[]') || []; } catch (e) { return []; } }
  function qSet(l) { try { if (l.length) localStorage.setItem(qKey(), JSON.stringify(l.slice(-50))); else localStorage.removeItem(qKey()); } catch (e) {} }
  function post(j) { return window.SU_CLIENTS.waCall('/wa/preuve', Object.assign({ action: 'joindre', name: A().myName() }, j)); }
  /* Refusé pour une vraie raison (droit, reçu déjà noté ailleurs) : inutile de réessayer. 404 : le paiement n'est pas encore arrivé dans la base (réseau revenu à l'instant), on réessaie. */
  function hard(e) { return !!(e && e.status && e.status !== 401 && e.status !== 404 && e.status < 500); }
  function keepJ(j) { j.at = Date.now(); qSet(qGet().concat([j])); }
  /* send({ sale: id de la vente, pays: [{ id, m }], rec: box.get(), more: [fichiers déjà joints ailleurs] }) : chaque reçu va sur les paiements de son moyen,
     sinon sur la vente. Le paiement est déjà enregistré : un reçu qui ne part pas est gardé sur l'appareil et repart tout seul. */
  function send(o) {
    var R = o.rec || {}, P = o.pays || [], J = [];
    Object.keys(R).forEach(function (m) { var ids = P.filter(function (p) { return p.m === m; }).map(function (p) { return p.id; }); if ((R[m].f || []).length) J.push({ p: ids, s: ids.length ? '' : (o.sale || ''), files: R[m].f, ref: R[m].ref || '' }); });
    if ((o.more || []).length) J.push({ p: P.map(function (p) { return p.id; }), s: P.length ? '' : (o.sale || ''), files: o.more, ref: '' });
    J = J.filter(function (j) { return j.p.length || j.s; }); if (!J.length) return Promise.resolve(0);
    var keep = 0, ok = 0, bad = '';
    return J.reduce(function (pr, j) { return pr.then(function () { return post(j).then(function () { ok++; }, function (e) { if (hard(e)) { bad = e.error || 'refusé'; return; } keep++; keepJ(j); }); }); }, Promise.resolve()).then(function () {
      A().toast(bad ? 'Paiement enregistré, mais reçu pas joint : ' + bad : keep ? 'Reçu gardé sur cet appareil : il sera joint dès que le réseau revient' : ok > 1 ? 'Reçus joints au paiement' : 'Reçu joint au paiement'); return ok;
    });
  }
  /* Commande du site : le reçu va sur la commande. */
  function order(id, r) { var j = { o: id, files: r.f, ref: r.ref || '' }; return post(j).then(function () { A().toast('Reçu joint à la commande'); }, function (e) { if (hard(e)) return A().toast('Reçu pas joint : ' + (e.error || 'refusé')); keepJ(j); A().toast('Reçu gardé sur cet appareil : il sera joint dès que le réseau revient'); }); }
  var fl = false;
  function flush() {
    var a = A(), l; if (fl || !a || !a.S || !a.S.email || !navigator.onLine || !window.SU_CLIENTS) return; l = qGet(); if (!l.length) return; fl = true;
    /* Pas parti : il passe à la fin de la liste (il ne bloque pas les autres) ; abandonné seulement après 7 jours. */
    post(l[0]).then(function () { return true; }, hard).then(function (out) { fl = false; var q = qGet(), j = q.shift(); if (!out && j && Date.now() - (+j.at || 0) < 7 * 864e5) q.push(j); qSet(q); if (out && q.length) flush(); }, function () { fl = false; });
  }
  window.addEventListener('online', function () { setTimeout(flush, 3000); }); setInterval(flush, 60000);

  /* ---------- Montrer ---------- */
  /* Une ligne = un vrai paiement. Une somme qui a payé plusieurs factures est écrite en plusieurs paiements au même instant (à 3 secondes près) :
     on la montre en une seule ligne, avec la somme entière, celle qui est écrite sur le reçu. Même règle dans le relais (pvList, preuveDo). */
  function fromPays(L) {
    var out = [], a = A();
    (L || []).forEach(function (p) {
      var d = a.toDate(p.at), t = d ? +d : 0, am = Math.round(+p.amount || 0), sp = p.rend ? 'rend' : p.fraisV ? 'frais' : p.avUse || p.fromAv ? 'av' : am < 0 ? 'neg' : '', k = [t ? '' : p.id, p.mode, p.by || '', sp, p.detail || ''].join('|'), g = out.filter(function (x) { return x.key0 === k && Math.abs(x.t - t) <= 3000; })[0];
      if (!g) { g = { k: 'p', key0: k, ids: [], m: p.mode, a: 0, t: t, nos: [], files: [], ref: '', by: p.byName || '', sp: sp, det: p.detail || '', ava: !!p.avance, chq: p.cheque || null }; out.push(g); }
      g.a += am; g.ids.push(p.id); if (p.saleNo && g.nos.indexOf(p.saleNo) < 0) g.nos.push(p.saleNo); if (p.ref && !g.ref) g.ref = String(p.ref);
      (p.files || []).forEach(function (f) { if (f && f.u && !g.files.some(function (x) { return x.u === f.u; })) g.files.push(f); });
    });
    return out;
  }
  function fromSale(s) { var d = s.oldAt ? new Date(s.oldAt) : A().toDate(s.at), cr = s.pay === 'credit'; return { k: 's', ids: [s.id], m: cr ? '' : s.pay, a: cr ? 0 : Math.round(+s.total || 0), t: d ? +d : 0, nos: [s.no], files: s.files || [], ref: s.payRef || '', by: s.byName || '', sp: '', chq: s.cheque || null, one: cr }; }
  function fromOrder(o) { return { k: 'o', ids: [o.id], m: o.paidWith || '', a: Math.round(+o.paidAmount || 0), t: +o.paidAt || 0, nos: [o.no], files: o.files || [], ref: o.payRef || '', by: '', sp: '', cmd: true }; }
  function can(r) { return !r.sp && r.m !== 'avoir' && r.ids.length > 0 && !!(window.SU_CLIENTS && window.SU_CLIENTS.waCall) && A().can(['vendeur', 'atelier', 'magasinier', 'agro', 'comptable']); }
  function filesH(r) {
    var a = A(), n = live(r.files).length, i = 0;
    return (r.files || []).map(function (f) {
      if (f.off) return '<div class="small muted"><s>' + a.esc(f.n || 'Reçu') + '</s> retiré' + (f.offWhy ? ' : ' + a.esc(f.offWhy) : '') + (f.offBy ? ' (' + a.esc(f.offBy) + ')' : '') + '</div>';
      i++; return '<a class="btn sm ghost" href="#" data-piece="' + a.esc(f.u) + '" data-pt="' + a.esc(f.t || '') + '" data-pn="' + a.esc('Reçu de ' + (r.a ? F(r.a) : 'la vente') + (r.nos[0] ? ' · ' + r.nos[0] : '')) + '">Voir le reçu' + (n > 1 ? ' ' + i : '') + (f.t === 'pdf' ? ' (PDF)' : '') + '</a>';
    }).join('');
  }
  function line(r, i) {
    var a = A(), esc = a.esc, n = live(r.files).length, c = r.chq || {}, no = r.nos.length > 3 ? r.nos.slice(0, 3).join(', ') + ' et ' + (r.nos.length - 3) + ' autre(s)' : r.nos.join(', ');
    var m = r.sp === 'rend' ? 'argent rendu au client, ' + (NM[r.m] || r.m) : r.sp === 'frais' ? 'frais payés par lui' : r.sp === 'av' ? 'avance utilisée' : r.det ? 'Échange (' + r.det + ')' : (NM[r.m] || r.m || '');
    var inf = [r.t ? when(r.t) : '', no ? (r.cmd ? 'commande ' : r.nos.length > 1 ? 'factures ' : 'facture ') + no : r.ava ? 'avance' : '', r.by ? 'noté par ' + r.by : '', r.ref ? 'N° ' + r.ref : c.no ? 'chèque N° ' + c.no + (c.bank ? ', ' + c.bank : '') : ''].filter(Boolean).join(' · ');
    return '<div class="item pv-it"><div class="grow"><div>' + (r.one ? '<b>Reçu de la vente</b>' : '<b' + (r.a < 0 ? ' style="color:#b3261e"' : '') + '>' + F(r.a) + '</b> · ' + esc(m)) + (!n && !r.sp && ASK.indexOf(r.m) >= 0 ? ' <span class="badge grey">sans reçu</span>' : '') + '</div><div class="small muted">' + esc(inf) + '</div>' +
      ((r.files || []).length || can(r) ? '<div class="pv-f">' + filesH(r) + (can(r) ? '<button type="button" class="btn sm ghost" data-pv="' + i + '">' + (n ? 'Ajouter ou retirer' : 'Joindre le reçu') + '</button>' : '') + '</div>' : '') + '</div></div>';
  }
  function wire(el, R, done) { [].forEach.call(el.querySelectorAll('[data-pv]'), function (b) { b.onclick = function () { join(R[+b.dataset.pv], done); }; }); }

  /* Joindre un reçu à un paiement déjà noté, ou en retirer un (motif obligatoire). S'ouvre par-dessus : le Retour ramène d'où l'on vient. */
  function join(r, done) {
    var a = A(), esc = a.esc, body = { p: r.k === 'p' ? r.ids : [], s: r.k === 's' ? r.ids[0] : '', o: r.k === 'o' ? r.ids[0] : '' }, md = r.m || 'virement';
    a.sheet('<h2>Reçu du paiement</h2><div class="card list"><div class="item"><span class="grow">' + esc(NM[r.m] || r.m || 'Vente') + '<div class="small muted">' + esc([when(r.t), r.nos.length ? (r.cmd ? 'commande ' : r.nos.length > 1 ? 'factures ' : 'facture ') + r.nos.join(', ') : ''].filter(Boolean).join(' · ')) + '</div></span>' + (r.a ? '<b>' + F(r.a) + '</b>' : '') + '</div></div>' +
      '<div id="pvL"></div><div id="pvB" class="pv-box"></div><button class="btn full" id="pvGo">Enregistrer le reçu</button><div class="small muted" style="text-align:center">Le reçu reste dans l\'historique du client, comme preuve. Il n\'est jamais effacé.</div>', function (el, close) {
      var B = box(el.querySelector('#pvB'), { all: true, key: function () { return r.key || ''; } }); B.set([md]);
      var upd = function (j) { if (j && j.files) r.files = j.files; if (j && j.ref) r.ref = j.ref; if (done) done(r); };
      var draw = function () {
        var L = r.files || [], b = el.querySelector('#pvL');
        b.innerHTML = L.length ? '<div class="card list" style="margin-top:8px">' + L.map(function (f, i) { return '<div class="item"><span class="grow">' + (f.off ? '<s>' + esc(f.n || 'Reçu') + '</s><div class="small muted">retiré' + (f.offWhy ? ' : ' + esc(f.offWhy) : '') + '</div>' : '<a class="btn sm ghost" href="#" data-piece="' + esc(f.u) + '" data-pt="' + esc(f.t || '') + '" data-pn="' + esc(f.n || 'Reçu') + '">Voir le reçu' + (f.t === 'pdf' ? ' (PDF)' : '') + '</a>' + (f.byName ? '<div class="small muted">joint par ' + esc(f.byName) + (f.at ? ' le ' + esc(when(f.at)) : '') + '</div>' : '')) + '</span>' + (f.off ? '' : '<button type="button" class="btn sm ghost" data-off="' + i + '">Retirer</button>') + '</div>'; }).join('') + '</div>' : '';
        [].forEach.call(b.querySelectorAll('[data-off]'), function (x) { x.onclick = function () { off(L[+x.dataset.off]); }; });
      };
      var off = function (f) {
        a.sheet('<h2>Retirer ce reçu</h2><div class="small muted">Il a été joint par erreur ? Il ne comptera plus comme preuve, mais il reste visible, barré, avec le motif.</div><label class="field"><span>Motif *</span><input class="input" id="pvW" maxlength="150" placeholder="ex. reçu d\'un autre client"></label><button class="btn danger full" id="pvO">Retirer le reçu</button>', function (e2, c2) {
          e2.querySelector('#pvO').onclick = function () { var w = e2.querySelector('#pvW').value.trim(), b = this; if (w.length < 3) return a.toast('Écrivez le motif'); b.disabled = true;
            post(Object.assign({}, body, { action: 'retirer', u: f.u, why: w })).then(function (j) { c2(); upd(j); draw(); a.toast('Reçu retiré'); }, function (x) { b.disabled = false; a.toast('Refusé (' + ((x && x.error) || 'réseau') + ')'); }); };
        });
      };
      draw();
      el.querySelector('#pvGo').onclick = function () {
        if (B.busy()) return a.toast('Attendez la fin de l\'envoi du reçu'); var g = B.get()[md], b = this; if (!g) return a.toast('Joignez d\'abord la photo ou le PDF du reçu');
        b.disabled = true; post(Object.assign({}, body, { files: g.f, ref: g.ref })).then(function (j) { close(); upd(j); a.toast('Reçu joint au paiement'); }, function (x) { b.disabled = false; a.toast('Pas enregistré : ' + ((x && x.error) || 'pas de réseau, réessayez')); });
      };
    });
  }

  /* Fiche d'une facture : ses paiements avec leur reçu. */
  function sale(el, s, pays, key) {
    if (!el) return; var R = fromPays(pays), done = function (r) { if (r.k === 's') { s.files = r.files; s.payRef = r.ref; } draw(); };
    if (s.pay !== 'credit' || (s.files || []).length) R.push(fromSale(s)); R.forEach(function (r) { r.key = key || ''; });
    var draw = function () { el.innerHTML = R.length ? '<div class="card" style="margin-top:6px"><div class="card-h">Paiements et reçus</div><div class="list">' + R.map(line).join('') + '</div></div>' : ''; wire(el, R, done); };
    R.sort(function (x, y) { return x.t - y.t; }); draw();
  }
  /* Fiche du client : tout ce qu'il a payé, du plus récent au plus ancien, avec les preuves. st garde le choix et le nombre montré pendant que la page se redessine. */
  function client(el, o, st) {
    if (!el) return; var a = A(), R = fromPays(o.pays).concat((o.sales || []).filter(function (s) { return s.status !== 'annulee' && !s.legacy && (s.pay !== 'credit' || (s.files || []).length); }).map(fromSale), (o.orders || []).filter(function (x) { return x.paidWith && +x.paidAmount > 0 && x.status !== 'annulee'; }).map(fromOrder));
    R.sort(function (x, y) { return y.t - x.t; }); R.forEach(function (r) { r.key = o.key || ''; });
    var draw = function () {
      var w = R.filter(function (r) { return live(r.files).length; }), no = R.filter(function (r) { return !live(r.files).length && !r.sp && ASK.indexOf(r.m) >= 0; }), l = st.f === 'avec' ? w : st.f === 'sans' ? no : R, n = st.n || 30;
      el.innerHTML = R.length ? '<div class="card"><div class="card-h">Paiements et reçus <span class="muted small">' + w.length + ' reçu' + (w.length > 1 ? 's joints' : ' joint') + '</span></div>' +
        '<div class="seg pv-seg">' + [['', 'Tous', R.length], ['avec', 'Avec reçu', w.length], ['sans', 'Sans reçu', no.length]].map(function (x) { return '<button type="button" data-f="' + x[0] + '"' + ((st.f || '') === x[0] ? ' class="on"' : '') + '>' + x[1] + ' (' + x[2] + ')</button>'; }).join('') + '</div>' +
        '<div class="list">' + (l.length ? l.slice(0, n).map(function (r) { return line(r, R.indexOf(r)); }).join('') : '<div class="empty">' + (st.f === 'avec' ? 'Aucun reçu joint pour le moment.' : 'Tous ses paiements Wave, Orange Money, virement et chèque ont leur reçu.') + '</div>') + '</div>' +
        (l.length > n ? '<div style="padding:0 14px 12px"><button type="button" class="btn sm ghost" id="pvMore">Voir les ' + (l.length - n) + ' autres</button></div>' : '') + '</div>' : '';
      [].forEach.call(el.querySelectorAll('.pv-seg [data-f]'), function (b) { b.onclick = function () { st.f = b.dataset.f; st.n = 0; draw(); }; });
      var m = el.querySelector('#pvMore'); if (m) m.onclick = function () { st.n = n + 60; draw(); };
      wire(el, R, draw);
    };
    draw();
  }
  window.SU_PREUVE = { box: box, send: send, order: order, join: join, sale: sale, client: client, fromPays: fromPays, flush: flush };
})();
