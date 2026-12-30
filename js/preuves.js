/* Gestion SU — module Reçus de paiement (Cheikh, 25/12/2026, v1000 : « joindre les reçus des Wave, des Orange Money, des virements, des chèques,
   et tous doivent être gardés sur l'historique des clients, comme preuve si le client conteste un jour la somme versée »).
   Le fichier (photo ou PDF) part dans pieces/preuves/ (jamais public) ; le relais (/wa/preuve) l'écrit sur le paiement (`payments.files`, `ref`),
   ou sur la vente payée comptant, qui n'a pas de paiement à part (`sales.files`, `payRef`), ou sur la commande du site (`orders.files`, `payRef`).
   Un reçu n'est jamais effacé : joint par erreur, il est « retiré » avec un motif et reste visible (off, offWhy, offBy, offAt).
   box() : la partie « Joindre le reçu » d'une fenêtre de paiement, une par moyen ; send() : après l'enregistrement ; client() : la carte de la fiche
   du client ; sale() : la carte de la fiche d'une facture ; join() : joindre ou retirer un reçu plus tard.
   « Frais de paiement » (Cheikh, 25/12/2026, v1002 : « une touche frais de paiement ; si la photo est jointe, le calcul doit être automatique et enregistré directement dans Dépenses, sans faire
   deux activités l'une après l'autre ») : fee() est la touche ; dans box() pour l'argent qu'un client nous paie, out() pour l'argent que nous payons. */
(function () {
  'use strict';
  var NM = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque', echange: 'Échange', avoir: 'Avoir', credit: 'À crédit' };
  var TI = { wave: 'Reçu Wave', om: 'Reçu Orange Money', virement: 'Reçu du virement', cheque: 'Photo du chèque', echange: 'Papier de l\'échange', especes: 'Papier signé' };
  var ASK = ['wave', 'om', 'virement', 'cheque', 'echange']; /* les moyens qui laissent un reçu */
  function A() { return window.SU; }
  function F(n) { return A().fmt(Math.round(+n || 0)) + ' F'; }
  function when(t) { if (!t) return ''; var d = new Date(t); return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit' }).format(d) + ' à ' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit', hour12: false }).format(d); }
  function live(l) { return (l || []).filter(function (f) { return f && f.u && !f.off; }); }

  /* ---------- Frais de paiement (v1002) ---------- */
  var FEE = { wave: 'Wave', om: 'Orange Money', virement: 'de virement', cheque: 'de chèque' }; /* les moyens qui peuvent coûter des frais */
  /* Combien noter d'après le reçu (même calcul que feeCalc() du relais, ils changent ensemble). dir 'in' : un client nous paie, a = la somme comptée pour lui ; 'out' : nous payons, a = la somme écrite.
     r = { envoye (sorti de chez celui qui paie, frais compris), recu (arrivé chez l'autre), frais, montant }. k : ok (à noter), lui (payés par le client), dans (déjà dans la somme écrite), rien, voir (à vérifier). */
  function feeCalc(dir, a, r) {
    var n = function (v) { return Math.max(0, Math.round(+v || 0)); }, eq = function (x, y) { return Math.abs(x - y) <= 1; }, s = n(r.envoye), g = n(r.recu), f = n(r.frais); a = n(a);
    if (!f && g && s > g) f = s - g; if (!f) return { fee: 0, k: 'rien', got: g || s || n(r.montant) };
    if (!g && s) g = s - f; if (!s && g) s = g + f;
    if (!g) return { fee: f, k: a ? 'voir' : 'ok', got: 0, f: f }; if (!a) return { fee: f, k: 'ok', got: g, f: f };
    if (dir === 'out') return eq(a, g) ? { fee: f, k: 'ok', got: g, f: f } : eq(a, s) ? { fee: 0, k: 'dans', got: g, f: f } : { fee: f, k: 'voir', got: g, f: f };
    if (eq(a, g)) return { fee: 0, k: 'lui', got: g, f: f }; return eq(a, s) || eq(a - f, g) ? { fee: Math.max(0, a - g), k: 'ok', got: g, f: f } : { fee: f, k: 'voir', got: g, f: f };
  }
  /* fee(élément, { m: moyen, dir, amt(): la somme payée, ref(n): remplir le numéro du reçu, dans: true (dépense : la somme peut déjà contenir les frais) })
     → { look([fichiers]) : lire le dernier reçu joint, get() : { m, auto, u } ou null, paint() }. */
  function fee(el, o) {
    var a = A(), nm = FEE[o.m], st = { hand: false, rd: null, r: null, u: '', ok: 0 }, W = { wave: 1, om: 1 }[o.m], dir = function () { return typeof o.dir === 'function' ? o.dir() : o.dir; };
    el.className = 'fr'; el.innerHTML = '<button type="button" class="btn ghost sm fr-b">Frais de paiement</button><div class="fr-x" hidden><label class="field"><span>Frais ' + nm + ' (F)</span><input class="input" type="number" inputmode="numeric" min="0" placeholder="ex. 500" data-nogarde></label>' + (W ? '<button type="button" class="btn ghost sm fr-p"></button>' : '') + '<div class="small fr-t"></div></div>';
    var b = el.querySelector('.fr-b'), x = el.querySelector('.fr-x'), i = x.querySelector('input'), p = x.querySelector('.fr-p'), t = x.querySelector('.fr-t');
    var amt = function () { return Math.max(0, Math.round(+(o.amt ? o.amt() : 0) || 0)); }, val = function () { return Math.max(0, Math.round(+i.value || 0)); }, open = function () { x.hidden = false; b.hidden = true; };
    var paint = function () {
      var A0 = amt(), c = st.r ? feeCalc(dir(), A0, st.r) : null; if (c && !st.hand) { i.value = c.fee || ''; if (c.k !== 'rien') open(); }
      var v = val(), h = []; if (p) { var pc = Math.round(A0 / 100); p.hidden = !A0 || v > 0 || !!st.r || !!st.rd; if (+p.dataset.v !== pc) { p.textContent = '1 % : ' + F(pc); p.dataset.v = pc; } }
      if (st.rd) h.push('Calcul des frais sur le reçu…');
      if (c && c.k === 'rien') h.push('Pas de frais écrits sur ce reçu.');
      if (c && c.k === 'lui') h.push('Le client a payé les ' + F(c.f) + ' de frais lui-même : ' + (v ? 'rien à noter en plus.' : 'rien à noter.'));
      if (c && c.k === 'dans') h.push(o.dans ? 'Les ' + F(c.f) + ' de frais sont déjà dans les ' + F(A0) + ' : rien de plus à noter.' : '<b style="color:var(--rouge)">Les ' + F(c.f) + ' de frais sont déjà dans les ' + F(A0) + '.</b> La personne a reçu ' + F(c.got) + ' : écrivez cette somme en haut, les frais se noteront à part.');
      if (c && c.k === 'voir') h.push('<b style="color:var(--rouge)">Vérifiez.</b> ' + (c.got ? 'Le reçu montre ' + F(c.got) + (dir() === 'in' ? ' arrivés' : ' reçus') + ' et ' + F(c.f) + ' de frais ; vous avez écrit ' + F(A0) + '.' : 'Le reçu montre ' + F(c.f) + ' de frais, sans dire qui les a payés.'));
      if (st.err) h.push(st.err);
      if (v && A0 && v >= A0) h.push('<b style="color:var(--rouge)">Les frais ne peuvent pas dépasser la somme payée.</b>');
      else if (v) h.push('Notés tout seuls dans Dépenses avec ce paiement.' + (A0 ? dir() === 'in' ? ' Il entre vraiment <b>' + F(A0 - v) + '</b>.' : ' Il sort en tout <b>' + F(A0 + v) + '</b>.' : ''));
      t.innerHTML = h.join('<br>'); t.hidden = !h.length;
    };
    b.onclick = function () { open(); paint(); try { i.focus(); } catch (e) {} };
    if (p) p.onclick = function () { st.hand = true; i.value = p.dataset.v; paint(); };
    i.oninput = function () { st.hand = true; paint(); };
    /* La somme payée change ailleurs dans la fenêtre : le calcul suit. Une mauvaise somme de frais arrête « Enregistrer ». */
    setTimeout(function () {
      var R = el.closest('.sheet') || el.closest('main') || document.body, off = function () { return !el.isConnected || !el.offsetParent; }, late = function () { setTimeout(function () { if (!off()) paint(); }, 0); }; R.addEventListener('input', late); R.addEventListener('change', late); R.addEventListener('click', late);
      R.addEventListener('click', function (e) {
        var g = e.target && e.target.closest && e.target.closest('.btn.full'), v = val(), A0 = amt(); if (!g || off() || x.hidden || !v || !A0) return; var bad = v >= A0 ? 'Les frais ne peuvent pas dépasser la somme payée' : v > Math.max(1000, A0 * 0.05) && st.ok !== v ? 'Frais de ' + F(v) + ' pour ' + F(A0) + ' : c\'est beaucoup. Si c\'est juste, touchez encore.' : ''; if (!bad) return;
        st.ok = v; e.preventDefault(); e.stopImmediatePropagation(); a.toast(bad); try { el.scrollIntoView({ block: 'center' }); } catch (z) {}
      }, true);
    }, 0);
    paint();
    return {
      paint: paint,
      look: function (L) {
        var f = live(L).slice(-1)[0], C = window.SU_CLIENTS; if (!f || f.u === st.u || o.m === 'cheque' || !C || !C.waCall) return; st.u = f.u; st.r = null; st.err = ''; open();
        var u = f.u; st.rd = C.waCall('/wa/preuve', { action: 'lire', u: u, m: o.m, name: a.myName() }).then(function (j) { if (st.u !== u) return; st.rd = null; st.r = (j && j.r) || null; if (!st.r) st.err = 'Je n\'arrive pas à lire les frais sur ce reçu : écrivez-les s\'il y en a.'; else if (st.r.numero && o.ref) o.ref(st.r.numero); paint(); },
          function () { if (st.u !== u) return; st.rd = null; st.err = 'Frais pas lus (réseau) : écrivez-les s\'il y en a.'; paint(); }); paint();
      },
      give: function (r) { st.r = r; st.u = 'lu'; paint(); },
      /* auto : on enregistre avant la fin de la lecture ; le relais calcule alors les frais lui-même. */
      get: function () { var v = val(); return v ? { m: v } : st.rd && !st.hand ? { auto: true, u: st.u, w: st.rd } : null; }
    };
  }
  /* out(fenêtre, { sel: nom du choix rond, '#liste' ou '#touches', amt(): somme payée, lines(): « plusieurs moyens », what(): à qui et pourquoi, act, acct(), day(), files: true (la fenêtre a déjà ses pièces
     jointes : appeler look()), dans, dir: 'in' (argent reçu sans fiche client :
     bien ou véhicule vendu), put(D) : l'écrire ailleurs (service, chargement) }) : la touche « Frais de paiement » sous le choix du moyen, pour l'argent que NOUS payons (fournisseur, dépense, salaire…). save() après l'enregistrement : une vraie dépense
     « Frais bancaires et mobile money », même société, même compte, même moyen, même jour. */
  function out(root, o) {
    var a = A(), B = {}, cur = '', n = root && (o.sel.charAt(0) === '#' ? root.querySelector(o.sel) : root.querySelector('input[name=' + o.sel + ']')); if (!n) return { save: function () {}, look: function () {}, give: function () {} };
    var at = n.closest('.grid2f') || n.closest('.field') || n.closest('.roles') || n, d = document.createElement('div'); d.className = 'pv-box'; d.hidden = true; at.insertAdjacentElement('afterend', d);
    var norm = function (m) { return m === 'banque' || m === 'cbao' ? 'virement' : m; }, lines = function () { return (o.lines && o.lines()) || []; };
    var now = function () { var c = n.tagName === 'SELECT' ? n.value : o.sel.charAt(0) === '#' ? ((n.querySelector('.on') || {}).dataset || {}).m : (root.querySelector('input[name=' + o.sel + ']:checked') || {}).value; if (c === 'plus') c = (lines().filter(function (l) { return FEE[l.m] && l.m !== 'cheque'; })[0] || {}).m; c = norm(c || ''); return FEE[c] && !(n.closest('.su-nomode') && !n.closest('[data-modeok]')) ? c : ''; };
    var amt = function (m) { var l = lines().filter(function (z) { return z.m === m; })[0]; return l && now() === m && (root.querySelector('input[name=' + o.sel + ']:checked') || {}).value === 'plus' ? l.a : o.amt(); };
    var see = function () { var m = o.off && o.off() ? '' : now(); if (m === cur && (!m || B[m])) return; cur = m; if (m && !B[m]) { var e = document.createElement('div'); e.className = 'pv-m'; e.innerHTML = '<div class="fr"></div>' + (o.files ? '' : '<div class="pv-a" hidden></div>'); d.appendChild(e); var y = { el: e }; y.fee = fee(e.querySelector('.fr'), { m: m, dir: o.dir || 'out', dans: o.dans, amt: function () { return amt(m); } }); B[m] = y;
        if (!o.files) { var ab = e.querySelector('.pv-a'); y.at = a.attach(ab, 'depenses', { t: 'Le reçu : les frais se calculent tout seuls', b: 'Joindre le reçu', on: function () { setTimeout(function () { y.fee.look(y.at.get()); }, 0); } }); e.querySelector('.fr-b').addEventListener('click', function () { ab.hidden = false; }); }
        else if (B._g) y.fee.give(B._g); else if (B._l) y.fee.look(B._l); }
      Object.keys(B).forEach(function (k) { if (B[k] && B[k].el) B[k].el.hidden = k !== m; }); d.hidden = !m; };
    ['change', 'input', 'click'].forEach(function (ev) { root.addEventListener(ev, function () { setTimeout(see, 0); }); }); setTimeout(see, 0);
    root.addEventListener('click', function (e) { var y = B[cur]; if (!y || !y.at || !y.at.busy() || !e.target.closest('.btn.full')) return; e.preventDefault(); e.stopImmediatePropagation(); a.toast('Le reçu est en train de partir : attendez un instant'); }, true);
    return {
      look: function (L) { B._l = L; var y = B[cur]; if (y) y.fee.look(L); }, give: function (r) { B._g = r; var y = B[cur]; if (y) y.fee.give(r); }, /* give : déjà lu ailleurs (« Lire un reçu ») */
      /* x : ce qui change au moment d'enregistrer ({ what, act, acct, day }). */
      save: function (x) {
        var m = cur, y = B[m], g = y && y.fee.get(); if (!g) return; x = Object.assign({}, o, x || {}); var v = function (k) { return typeof x[k] === 'function' ? x[k]() : x[k] || ''; }, A0 = amt(m), D = { mode: m, act: v('act') || 'commun', acct: v('acct'), day: v('day') || new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()), what: String(v('what') || '').replace(/\s+/g, ' ').trim() + ' (' + F(A0) + ')', files: y.at ? y.at.get() : [], id: x.id || '' };
        var put = function (q) { if (q > 0) (x.put || free)(Object.assign(D, { m: q })); }; if (g.m) return put(g.m); if (g.w) g.w.then(function () { var h = y.fee.get(); put(h && h.m); });
      }
    };
  }
  /* Une dépense de frais que nous payons : écrite tout de suite (même sans réseau) ; refusée par la base (droits), elle passe par le relais. */
  function free(D) {
    var a = A(), n = 'Frais ' + FEE[D.mode], say = function () { setTimeout(function () { a.toast(n + ' : ' + F(D.m) + ' notés dans Dépenses'); }, 1300); }, col = a.db.collection('expenses');
    col.add({ files: D.files, cat: 'banque', act: D.act, amount: D.m, date: D.day, mode: D.mode, note: (n + ' · ' + D.what).slice(0, 160), photo: '', acct: D.acct, status: 'ok', by: a.S.email, byName: a.myName(), at: a.TS() })
      .then(function () { a.log('argent', a.myName() + ' a noté une dépense : ' + n + ' · ' + F(D.m) + ' (' + D.what + ')'); }, function (e) { if (!e || ['permission-denied', 'lecture-seule'].indexOf(e.code) < 0) throw e; return post({ action: 'frais', libre: { act: D.act, acct: D.acct, date: D.day, what: D.what, files: D.files }, mode: D.mode, m: D.m }); })
      .catch(function (e) { setTimeout(function () { a.toast(n + ' de ' + F(D.m) + ' pas notés (' + ((e && (e.error || e.code)) || 'réseau') + ') : notez-les dans Dépenses.'); }, 1500); });
    say();
  }

  /* ---------- Dans une fenêtre de paiement ---------- */
  /* box(élément, { key: function () { return numéro du client }, amt: function (moyen) { return somme payée par ce moyen }, pre: [pièces déjà jointes], paid: frais déjà notés })
     → { set([moyens]), get() : { wave: { f: [fichiers], ref, fee } }, busy() }. Une partie par moyen, montrée seulement quand ce moyen est choisi ; ce qu'on y a joint reste si on change d'avis. */
  function box(el, o) {
    o = o || {}; var B = {}, cur = [], a = A(); if (!el) return { set: function () {}, get: function () { return {}; }, busy: function () { return false; } };
    el.innerHTML = ''; el.classList.add('pv-box');
    var mk = function (m) {
      var d = document.createElement('div'); d.className = 'pv-m';
      d.innerHTML = '<div class="pv-a"></div>' + (a.cgWaOk && a.cgWaOk() ? '<button type="button" class="btn ghost sm pv-w">Reçu envoyé sur WhatsApp</button>' : '') +
        '<label class="field pv-n" hidden><span>' + (m === 'cheque' ? 'N° du chèque' : 'N° du reçu') + '</span><input class="input" maxlength="40" autocomplete="off" placeholder="facultatif"></label>' + (FEE[m] ? o.paid ? '<div class="small muted">Frais déjà notés dans Dépenses : ' + F(o.paid) + '</div>' : '<div class="fr"></div>' : '');
      el.appendChild(d);
      var x = { el: d, at: a.attach(d.querySelector('.pv-a'), 'preuves', { t: (TI[m] || 'Reçu') + ' (photo ou PDF)', b: m === 'cheque' ? 'Joindre la photo du chèque' : 'Joindre le reçu', on: function (n) { d.querySelector('.pv-n').hidden = !n; if (n && x.fee) setTimeout(function () { x.fee.look(x.at.get()); }, 0); } }) };
      var fr = d.querySelector('.fr'); if (fr) { x.fee = fee(fr, { m: m, dir: 'in', amt: function () { return o.amt ? o.amt(m) : 0; }, ref: function (n) { var i = d.querySelector('.pv-n input'); if (!i.value.trim()) i.value = String(n).replace(/[^\w-]/g, '').slice(0, 40); } }); if ((o.pre || []).length) x.fee.look(o.pre); }
      var w = d.querySelector('.pv-w'); if (w) w.onclick = function () {
        a.cgWa(null, null, { t: 'Reçu envoyé sur WhatsApp', s: 'Les photos envoyées au numéro de l\'entreprise : ouvrez le client, puis touchez son reçu.', key: o.key ? String(o.key() || '').replace(/-[ep]$/, '') : '', raw: function (b) { x.at.add(b, 'image/jpeg', (TI[m] || 'Reçu') + ' (WhatsApp).jpg'); } });
      };
      return x;
    };
    return {
      set: function (l) { cur = (l || []).filter(function (m, i, t) { return m && t.indexOf(m) === i && (o.all || ASK.indexOf(m) >= 0); }); cur.forEach(function (m) { if (!B[m]) B[m] = mk(m); }); Object.keys(B).forEach(function (m) { B[m].el.hidden = cur.indexOf(m) < 0; }); el.hidden = !cur.length; },
      get: function () { var r = {}; cur.forEach(function (m) { var f = B[m] ? B[m].at.get() : [], fe = B[m] && B[m].fee ? B[m].fee.get() : null; if (!f.length && !fe) return; r[m] = { f: f, ref: B[m].el.querySelector('.pv-n input').value.trim().slice(0, 40) }; if (fe) r[m].fee = fe.m ? { m: fe.m } : { auto: true, u: fe.u }; }); return r; },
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
    var R = o.rec || {}, P = o.pays || [], J = [], N = [], base = function (ids) { return o.order ? { o: o.order } : { p: ids, s: ids.length ? '' : (o.sale || '') }; }, ok1 = function (j) { return j.o || (j.p && j.p.length) || j.s; };
    Object.keys(R).forEach(function (m) {
      var ids = P.filter(function (p) { return p.m === m; }).map(function (p) { return p.id; }), g = R[m].fee; if ((R[m].f || []).length) J.push(Object.assign(base(ids), { files: R[m].f, ref: R[m].ref || '' }));
      if (g) N.push(Object.assign(base(ids), { action: 'frais', mode: m, m: g.m || 0, auto: !!g.auto, u: g.u || '' })); /* la dépense « Frais … », notée par le relais avec ce paiement (v1002) */
    });
    if ((o.more || []).length) J.push(Object.assign(base(P.map(function (p) { return p.id; })), { files: o.more, ref: '' }));
    J = J.concat(N).filter(ok1); if (!J.length) return Promise.resolve(0);
    var keep = 0, ok = 0, bad = '', fk = 0, ft = [], fb = '';
    return J.reduce(function (pr, j) { return pr.then(function () { var fe = j.action === 'frais'; return post(j).then(function (r) { if (!fe) ok++; else if (r && r.m) ft.push((r.nm || 'Frais') + ' : ' + F(r.m)); }, function (e) { if (hard(e)) { if (fe) fb = e.error || 'refusé'; else bad = e.error || 'refusé'; return; } if (fe) fk++; else keep++; keepJ(j); }); }); }, Promise.resolve()).then(function () {
      var T = [bad ? 'Paiement enregistré, mais reçu pas joint : ' + bad : keep ? 'Reçu gardé sur cet appareil : il sera joint dès que le réseau revient' : ok > 1 ? 'Reçus joints au paiement' : ok ? 'Reçu joint ' + (o.order ? 'à la commande' : 'au paiement') : '',
        fb ? 'Frais pas notés : ' + fb : fk ? 'Frais gardés sur cet appareil : ils seront notés dès que le réseau revient' : ft.length ? ft.join(' · ') + ' notés dans Dépenses' : ''].filter(Boolean); if (T.length) A().toast(T.join(' · ')); return ok;
    });
  }
  /* Commande du site : le reçu et les frais vont sur la commande. */
  function order(id, m, r) { var R = {}; R[m] = r; return send({ order: id, rec: R }); }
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
      if (p.off || (p.avcOf && (p.toSale || p.toBien))) return; /* avance annulée ; avance utilisée : la ligne de la facture suffit (v1007), ou la carte « Avances » pour un bien (v1036) */
      var d = a.toDate(p.at), t = d ? +d : 0, am = Math.round(+p.amount || 0), sp = p.rend || p.rendA ? 'rend' : p.avcIn ? 'avc' : p.fraisV ? 'frais' : p.avUse || p.fromAv ? 'av' : am < 0 ? 'neg' : '', k = [t ? '' : p.id, p.mode, p.by || '', sp, p.detail || ''].join('|'), g = out.filter(function (x) { return x.key0 === k && Math.abs(x.t - t) <= 3000; })[0];
      if (!g) { g = { k: 'p', key0: k, ids: [], m: p.mode, a: 0, t: t, nos: [], files: [], ref: '', by: p.byName || '', sp: sp, det: p.detail || '', ava: !!(p.avance || p.avc || p.rendA), chq: p.cheque || null, fee: 0 }; out.push(g); }
      if (+p.fee > g.fee) g.fee = Math.round(+p.fee); /* frais de paiement déjà notés (la même somme est écrite sur chaque paiement d'un même reçu) */
      g.a += am; g.ids.push(p.id); if (p.saleNo && g.nos.indexOf(p.saleNo) < 0) g.nos.push(p.saleNo); if (p.ref && !g.ref) g.ref = String(p.ref);
      (p.files || []).forEach(function (f) { if (f && f.u && !g.files.some(function (x) { return x.u === f.u; })) g.files.push(f); });
    });
    return out;
  }
  function fromSale(s) { var d = s.oldAt ? new Date(s.oldAt) : A().toDate(s.at), cr = s.pay === 'credit'; return { k: 's', ids: [s.id], m: cr ? '' : s.pay, a: cr ? 0 : Math.round(+s.total || 0), t: d ? +d : 0, nos: [s.no], files: s.files || [], ref: s.payRef || '', by: s.byName || '', sp: '', chq: s.cheque || null, one: cr, fee: Math.round(+s.fee || 0) }; }
  function fromOrder(o) { return { k: 'o', ids: [o.id], m: o.paidWith || '', a: Math.round(+o.paidAmount || 0), t: +o.paidAt || 0, nos: [o.no], files: o.files || [], ref: o.payRef || '', by: '', sp: '', cmd: true, fee: Math.round(+o.fee || 0) }; }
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
    var m = r.sp === 'rend' ? 'argent rendu au client, ' + (NM[r.m] || r.m) : r.sp === 'frais' ? 'frais payés par lui' : r.sp === 'av' ? 'avance utilisée' : r.sp === 'avc' ? 'payé avec son avance (' + (NM[r.m] || r.m) + ')' : r.m === 'avoir' ? r.det || 'Avoir' : r.m === 'echange' && r.det ? 'Échange (' + r.det + ')' : (NM[r.m] || r.m || '');
    var inf = [r.t ? when(r.t) : '', no ? (r.cmd ? 'commande ' : r.nos.length > 1 ? 'factures ' : 'facture ') + no : r.ava ? 'avance' : '', r.by ? 'noté par ' + r.by : '', r.ref ? 'N° ' + r.ref : c.no ? 'chèque N° ' + c.no + (c.bank ? ', ' + c.bank : '') : '', r.fee ? 'frais ' + F(r.fee) + ' (dans Dépenses)' : ''].filter(Boolean).join(' · ');
    return '<div class="item pv-it"><div class="grow"><div>' + (r.one ? '<b>Reçu de la vente</b>' : '<b' + (r.a < 0 ? ' style="color:#b3261e"' : '') + '>' + F(r.a) + '</b> · ' + esc(m)) + (!n && !r.sp && ASK.indexOf(r.m) >= 0 ? ' <span class="badge grey">sans reçu</span>' : '') + '</div><div class="small muted">' + esc(inf) + '</div>' +
      ((r.files || []).length || can(r) ? '<div class="pv-f">' + filesH(r) + (can(r) ? '<button type="button" class="btn sm ghost" data-pv="' + i + '">' + (n ? 'Ajouter ou retirer' : 'Joindre le reçu') + '</button>' + (FEE[r.m] && !r.fee ? '<button type="button" class="btn sm ghost" data-pv="' + i + '" data-fr="1">Frais de paiement</button>' : '') : '') + '</div>' : '') + '</div></div>';
  }
  function wire(el, R, done) { [].forEach.call(el.querySelectorAll('[data-pv]'), function (b) { b.onclick = function () { join(R[+b.dataset.pv], done, !!b.dataset.fr); }; }); }

  /* Joindre un reçu à un paiement déjà noté, ou en retirer un (motif obligatoire). S'ouvre par-dessus : le Retour ramène d'où l'on vient. */
  function join(r, done, fr) {
    var a = A(), esc = a.esc, body = { p: r.k === 'p' ? r.ids : [], s: r.k === 's' ? r.ids[0] : '', o: r.k === 'o' ? r.ids[0] : '' }, md = r.m || 'virement';
    a.sheet('<h2>' + (fr ? 'Frais de paiement' : 'Reçu du paiement') + '</h2><div class="card list"><div class="item"><span class="grow">' + esc(NM[r.m] || r.m || 'Vente') + '<div class="small muted">' + esc([when(r.t), r.nos.length ? (r.cmd ? 'commande ' : r.nos.length > 1 ? 'factures ' : 'facture ') + r.nos.join(', ') : ''].filter(Boolean).join(' · ')) + '</div></span>' + (r.a ? '<b>' + F(r.a) + '</b>' : '') + '</div></div>' +
      '<div id="pvL"></div><div id="pvB" class="pv-box"></div><button class="btn full" id="pvGo">Enregistrer</button><div class="small muted" style="text-align:center">Le reçu reste dans l\'historique du client, comme preuve. Il n\'est jamais effacé.</div>', function (el, close) {
      var B = box(el.querySelector('#pvB'), { all: true, key: function () { return r.key || ''; }, amt: function () { return r.a || 0; }, paid: r.fee, pre: fr ? live(r.files) : null }); B.set([md]); if (fr) { var fb = el.querySelector('.fr-b'); if (fb && !fb.hidden) fb.click(); }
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
        if (B.busy()) return a.toast('Attendez la fin de l\'envoi du reçu'); var g = B.get()[md], b = this; if (!g) return a.toast(fr ? 'Écrivez les frais, ou joignez le reçu' : 'Joignez d\'abord la photo ou le PDF du reçu');
        var fe = g.fee, L = (g.f || []).length; b.disabled = true;
        (L ? post(Object.assign({}, body, { files: g.f, ref: g.ref })) : Promise.resolve(null)).then(function (j) { if (j) upd(j); if (!fe) return ''; return post(Object.assign({}, body, { action: 'frais', mode: md, m: fe.m || 0, auto: !!fe.auto, u: fe.u || '' })).then(function (k) { if (k && k.m) { r.fee = k.m; if (done) done(r); } return k && k.m ? (k.nm || 'Frais') + ' : ' + F(k.m) + ' notés dans Dépenses' : 'Pas de frais à notre charge sur ce reçu'; }); })
          .then(function (t) { close(); a.toast([L ? 'Reçu joint au paiement' : '', t].filter(Boolean).join(' · ')); }, function (x) { b.disabled = false; a.toast('Pas enregistré : ' + ((x && x.error) || 'pas de réseau, réessayez')); });
      };
    });
  }

  /* Fiche d'une facture : ses paiements avec leur reçu. */
  function sale(el, s, pays, key) {
    if (!el) return; var R = fromPays(pays), done = function (r) { if (r.k === 's') { s.files = r.files; s.payRef = r.ref; s.fee = r.fee; } draw(); };
    if (s.pay !== 'credit' || (s.files || []).length) R.push(fromSale(s)); R.forEach(function (r) { r.key = key || ''; });
    var draw = function () { el.innerHTML = R.length ? '<div class="card" style="margin-top:6px"><div class="card-h">Paiements et reçus</div><div class="list">' + R.map(line).join('') + '</div></div>' : ''; wire(el, R, done); };
    R.sort(function (x, y) { return y.t - x.t; }); draw();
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
  /* Pour toutes les fenêtres : SU_FRAIS(fenêtre, options) = out(), sans rien casser si l'outil manque. */
  window.SU_FRAIS = function (el, o) { try { return out(el, o); } catch (e) { if (window.console) console.warn('frais', e); return { save: function () {}, look: function () {}, give: function () {} }; } };
  window.SU_PREUVE = { box: box, send: send, order: order, join: join, sale: sale, client: client, fromPays: fromPays, flush: flush, out: out, calc: feeCalc };
})();
