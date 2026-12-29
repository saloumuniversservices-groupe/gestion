/* Gestion SU — module Commandes boutiques (commandes passées sur le site).
   Statuts : nouvelle → confirmee (le stock sort) → prete → livree → payee ; annulee (le stock revient).
   « Confier à un livreur » crée une mission dans Livraisons ; quand le livreur a livré, la commande passe « Livrée ». */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var ST = [['nouvelle', 'Nouvelle'], ['confirmee', 'Confirmée'], ['prete', 'Prête'], ['livree', 'Livrée'], ['payee', 'Payée'], ['annulee', 'Annulée']];
  var STL = {}; ST.forEach(function (s) { STL[s[0]] = s[1]; });
  var FLOW = ['nouvelle', 'confirmee', 'prete', 'livree', 'payee'];
  var PAY = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', livraison: 'À la livraison', virement: 'Virement', cheque: 'Chèque' };
  var st = { status: 'nouvelle', shop: 'toutes', q: '' };

  function A() { return window.SU; }
  function shopOf(o) { return o.cat === 'bmw' ? 'auto' : (SU_IS_AGRO(o.cat)) ? 'agro' : 'transport'; }
  function shopBadge(o) { var s = shopOf(o); return s === 'auto' ? '<span class="badge auto">Boutique Auto</span>' : s === 'agro' ? '<span class="badge">Boutique Agro</span>' : '<span class="badge grey">' + (o.type === 'devis' ? 'Devis' : 'Transport') + '</span>'; }
  function stBadge(s) { return '<span class="badge' + (s === 'nouvelle' ? '' : s === 'annulee' ? ' warn' : ' grey') + '">' + (STL[s] || s) + '</span>'; }
  function mine(o) { var a = A(); if (a.S.owner || a.can(['comptable'])) return true; return a.can(['agro']) && shopOf(o) === 'agro'; }
  function canAct() { return A().can(['agro']); }
  function when(o) { var a = A(), t = o.createdAt ? new Date(o.createdAt) : null; if (!t) return ''; var d = Math.round((Date.now() - t) / 60000); return d < 60 ? 'il y a ' + Math.max(1, d) + ' min' : d < 1440 ? 'il y a ' + Math.round(d / 60) + ' h' : a.cap(a.D_DAY.format(t)); }
  function phoneWa(p) { var d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d; }
  function waText(o, s) {
    var C = window.SU_COMPANY || {}, shop = shopOf(o) === 'auto' ? 'Saloum Automobile' : C.name;
    var m = {
      confirmee: 'Bonjour ' + o.name + ', votre commande ' + o.no + ' (' + A().fmt(o.total) + ' FCFA) est confirmée. Nous vous recontactons pour la ' + (o.zone && /retrait/i.test(o.zone) ? 'remise' : 'livraison') + (o.date ? ' le ' + o.date : '') + (o.slot ? ', ' + o.slot : '') + '.',
      prete: 'Bonjour ' + o.name + ', votre commande ' + o.no + ' est prête' + (o.zone && /retrait/i.test(o.zone) ? ' : vous pouvez venir la retirer.' : ' et part en livraison.'),
      livree: 'Bonjour ' + o.name + ', votre commande ' + o.no + ' a été livrée. Merci de votre confiance.',
      payee: 'Bonjour ' + o.name + ', nous avons bien reçu votre paiement pour la commande ' + o.no + ' (' + A().fmt(o.paidAmount || o.total) + ' FCFA). Merci.',
      annulee: 'Bonjour ' + o.name + ', votre commande ' + o.no + ' a été annulée. Contactez-nous pour toute question.'
    }[s] || ('Bonjour ' + o.name + ', au sujet de votre commande ' + o.no + '.');
    var track = (s === 'confirmee' || s === 'prete') && o.type !== 'devis' ? '\nSuivre votre commande : https://saloumuniversservices-groupe.com/suivi.html#' + o.no : '';
    return m + track + '\n\n' + shop + (shop !== C.name ? ' · ' + C.name : '');
  }

  // ---------- Liste ----------
  window.SU_VIEWS.commandes = function (arg) {
    if (arg) return viewOrder(arg);
    var a = A(), esc = a.esc, opf = null;
    a.shell('commandes', '<div class="stack"><div class="head"><div><h1>Commandes boutiques</h1><div class="muted">Les commandes des deux boutiques du site, au même endroit.</div></div></div>' +
      '<label class="search">' + a.I.search + '<input id="oq" type="search" placeholder="Numéro, nom, téléphone…" aria-label="Chercher une commande" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="oSt">' + [['toutes', 'Toutes']].concat(ST).map(function (s) { return '<button class="chip' + (st.status === s[0] ? ' on' : '') + '" data-s="' + s[0] + '">' + s[1] + '<span class="cnt" data-c="' + s[0] + '"></span></button>'; }).join('') + '</div>' +
      '<div class="chips" data-liste="1" id="oSh">' + [['toutes', 'Les deux boutiques'], ['auto', 'Auto'], ['agro', 'Agro'], ['transport', 'Transport et devis']].map(function (s) { return '<button class="chip' + (st.shop === s[0] ? ' on' : '') + '" data-h="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card list" id="oList"><div class="empty">Chargement…</div></div></div>');
    var all = [];
    var draw = function () {
      var el = document.getElementById('oList'); if (!el) return;
      var q = st.q.trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null; if (QR) q = ''; var qd = q.replace(/\D/g, '');
      var base = all.filter(function (o) { return mine(o) && (!window.SU_FIND || !window.SU_FIND.dateOk || window.SU_FIND.dateOk('commandes', o.createdAt, QR)) && (st.shop === 'toutes' || shopOf(o) === st.shop) && (!q || ((!opf || opf.on('no')) && String(o.no).toLowerCase().indexOf(q) >= 0) || ((!opf || opf.on('nom')) && String(o.name || '').toLowerCase().indexOf(q) >= 0) || ((!opf || opf.on('tel')) && qd.length >= 3 && String(o.phone || '').replace(/\D/g, '').indexOf(qd) >= 0)); });
      var cnt = {}; base.forEach(function (o) { cnt[o.status] = (cnt[o.status] || 0) + 1; }); cnt.toutes = base.length;
      document.querySelectorAll('#oSt .cnt').forEach(function (c) { var n = cnt[c.dataset.c]; c.textContent = n ? ' · ' + n : ''; });
      var rows = base.filter(function (o) { return st.status === 'toutes' || o.status === st.status; });
      el.innerHTML = rows.length ? rows.slice(0, 200).map(function (o) {
        return '<a class="item" href="#/commandes/' + encodeURIComponent(o.id) + '" style="align-items:flex-start"><div class="grow"><div class="row" style="gap:6px;flex-wrap:wrap"><b>' + esc(o.no) + '</b>' + shopBadge(o) + '</div>' +
          '<div class="small muted ellipsis" style="margin-top:2px">' + esc(o.name) + ' · ' + (o.type === 'devis' ? esc(o.service || 'Devis') : a.fmt(o.total) + ' F') + ' · ' + esc(when(o)) + '</div></div>' + stBadge(o.status) + '</a>';
      }).join('') : '<div class="empty">' + (all.length ? 'Aucune commande pour ce choix.' : 'Aucune commande pour le moment. Elles arrivent ici dès qu\'un client commande sur le site.') + '</div>';
    };
    document.getElementById('oq').oninput = function (e) { st.q = e.target.value; draw(); };
    /* Petit filtre avant d'écrire : numéro, nom ou téléphone. */
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('oq', 'commandes', function () { draw(); });
    opf = window.SU_FIND ? window.SU_FIND.pageFilter('oq', 'commandes', [['tout', 'Tout'], ['no', 'Numéro', 'Numéro de la commande'], ['nom', 'Nom', 'Nom du client'], ['tel', 'Téléphone', 'Téléphone du client']], function () { draw(); }) : null;
    document.getElementById('oSt').onclick = function (e) { var b = e.target.closest('[data-s]'); if (!b) return; st.status = b.dataset.s; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    document.getElementById('oSh').onclick = function (e) { var b = e.target.closest('[data-h]'); if (!b) return; st.shop = b.dataset.h; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    a.sub(a.db.collection('orders').orderBy('createdAt', 'desc').limit(500).onSnapshot(function (q) {
      all = []; q.forEach(function (d) { var o = d.data(); o.id = d.id; all.push(o); }); all.sort(function (x, y) { return (y.createdAt || 0) - (x.createdAt || 0); }); draw();
    }, function () { var el = document.getElementById('oList'); if (el) el.innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  };

  // ---------- Détail ----------
  function viewOrder(id) {
    var a = A(), esc = a.esc, o = null, prods = {};
    a.shell('commandes', '<div class="stack" id="ov"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var draw = function () {
      var el = document.getElementById('ov'); if (!el) return;
      if (!o || !mine(o)) { el.innerHTML = '<a href="#/commandes" class="small">‹ Commandes</a><div class="card"><div class="empty">Commande introuvable.</div></div>'; return; }
      var S = window.SU_STOCK, idx = FLOW.indexOf(o.status), hist = o.history || [];
      var stepAt = function (s) { var h = hist.filter(function (x) { return x.st === s; }).pop(); return h ? a.D_TIME.format(new Date(h.at)) + ' · ' + a.cap(a.D_DAY.format(new Date(h.at))) : (s === 'nouvelle' && o.createdAt ? a.D_TIME.format(new Date(o.createdAt)) + ' · ' + a.cap(a.D_DAY.format(new Date(o.createdAt))) : ''); };
      var items = (o.items || []).map(function (it) {
        var p = prods[it.pid], q = p && S ? S.qtyAt(p, 'Tous les lieux') : null, short = o.status === 'nouvelle' && q !== null && q < it.qty;
        return '<div class="item">' + (p && S ? S.thumb(p, 36) : '<span class="thumb ph" style="width:36px;height:36px">' + a.I.cube + '</span>') + '<div class="grow"><div>' + esc(it.name) + ' × ' + a.qty(it.qty) + '</div><div class="small muted">' + (it.ref ? esc(it.ref) + ' · ' : '') + a.fmt(it.price) + ' F' +
          (o.status === 'nouvelle' && q !== null ? ' · <span style="color:' + (short ? 'var(--orange)' : 'var(--vert)') + '">' + (short ? 'stock insuffisant (' + a.fmt(q) + ')' : a.fmt(q) + ' en stock') + '</span>' : '') +
          (o.status === 'nouvelle' && p && Math.round(p.promo || p.price || 0) !== Math.round(it.price) ? ' · <span style="color:var(--orange)">prix du catalogue : ' + a.fmt(p.promo || p.price || 0) + ' F</span>' : '') + '</div></div><b>' + a.fmt(it.qty * it.price) + ' F</b></div>';
      }).join('');
      var calc = (o.items || []).reduce(function (t, it) { return t + Math.round(it.qty * it.price); }, 0) + (o.fee || 0), bad = o.type !== 'devis' && o.total && Math.abs(calc - o.total) > 1;
      var wa = phoneWa(o.phone);
      el.innerHTML = '<a href="#/commandes" class="small">‹ Commandes</a>' +
        '<div class="head"><div><h1 style="font-size:22px">' + esc(o.no) + '</h1><div class="row" style="gap:6px;margin-top:4px">' + shopBadge(o) + stBadge(o.status) + '</div></div></div>' +
        '<div class="card"><div class="item it-solo"><div class="grow"><b>' + esc(o.name) + '</b><div class="small muted">' + esc(o.phone) + (o.zone ? ' · ' + esc(o.zone) : '') + (o.date ? ' · ' + esc(o.date) : '') + (o.slot ? ' · ' + esc(o.slot) : '') + '</div>' +
        (o.address ? '<div class="small">' + esc(o.address) + '</div>' : '') + (o.pay ? '<div class="small muted">Paiement prévu : ' + esc(PAY[o.pay] || o.pay) + '</div>' : '') + '</div>' +
        (o.type !== 'devis' && o.total > 0 && o.status !== 'annulee' ? '<button class="btn sm ghost" id="oInv">Facture PDF</button>' : '') + '<a class="btn sm wa" href="https://wa.me/' + wa + '?text=' + encodeURIComponent(waText(o, '')) + '" target="_blank" rel="noopener">WhatsApp</a><a class="btn sm ghost" href="tel:+' + wa + '">Appeler</a></div>' +
        (o.status !== 'annulee' && o.status !== 'payee' && !o.paidWith && o.total > 0 ? '<div class="item"><span class="grow small muted">Le client paie à distance' + (o.pay === 'wave' || o.pay === 'om' ? ' (il a choisi ' + esc(PAY[o.pay] || o.pay) + ')' : '') + '</span><button class="btn sm" data-paylink data-amount="' + o.total + '" data-ref="' + esc('commande ' + o.no) + '" data-order="' + esc(o.no) + '" data-name="' + esc(o.name) + '" data-phone="' + esc(o.phone) + '">Envoyer le lien de paiement</button></div>' : '') + '</div>' +
        (o.type === 'devis' ? '<div class="card"><div class="card-h">Demande de devis · ' + esc(o.service || '') + '</div><div style="padding:12px 14px;white-space:pre-line">' + esc(o.details || '') + '</div></div>'
          : '<div class="card"><div class="list">' + items + (o.fee ? '<div class="item"><span class="grow muted">Livraison</span><span>' + a.fmt(o.fee) + ' F</span></div>' : '') + '<div class="item"><b class="grow">Total</b><b>' + a.fmt(o.total) + ' F</b></div></div></div>') +
        (bad ? '<div class="note warn">Attention : le total envoyé (' + a.fmt(o.total) + ' F) ne correspond pas au calcul des articles (' + a.fmt(calc) + ' F). Vérifiez avant de confirmer.</div>' : '') +
        (o.note ? '<div class="note">' + esc(o.note) + '</div>' : '') +
        (o.status === 'annulee' ? '<div class="note warn">Annulée' + (o.cancelReason ? ' : ' + esc(o.cancelReason) : '') + (o.stockBack ? ' · le stock a été remis' : '') + '</div>'
          : '<div class="card steps">' + FLOW.map(function (s, i) { var done = i <= idx; return '<div class="step' + (done ? ' done' : '') + '"><span class="dot2"></span><span class="grow">' + STL[s] + '</span><span class="small muted">' + (done ? esc(stepAt(s)) : '') + '</span></div>'; }).join('') + '</div>') +
        (o.paidWith ? '<div class="small muted">Payée par ' + esc(PAY[o.paidWith] || o.paidWith) + (o.paidAmount ? ' · ' + a.fmt(o.paidAmount) + ' F' : '') + '</div>' : '') +
        (canAct() ? actions(o) : '');
      el.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { go(o, b.dataset.go); }; });
      waveCheck(o, el);
      var ib = el.querySelector('#oInv'); if (ib) ib.onclick = function () {
        var D = window.SU_DOCS; if (!D) return a.toast('Mettez le logiciel à jour');
        var msg = 'Bonjour ' + (o.name || '') + ', voici votre facture ' + o.no + ' (' + a.fmt(o.total) + ' F). Merci de votre confiance.\n' + ((window.SU_COMPANY || {}).name || 'Saloum Univers Services Groupe');
        D.pickCo(o.company || ((window.SU_IS_AGRO && window.SU_IS_AGRO(o.cat)) ? 'SUNUS' : 'SA'), function (co) {
          if (co !== o.company) a.db.collection('orders').doc(o.id).update({ company: co }).catch(function () {});
          var xOk = o.status !== 'annulee' && o.status !== 'payee' && !!el.querySelector('#oCancel');
          /* La facture : les quatre petits boutons PDF, Imprimer, WhatsApp, Partager. */
          if (window.SU_FIND) return a.sheet('<h2>Facture ' + esc(o.no) + '</h2><div class="small muted">' + esc([o.name, o.phone, a.fmt(o.total) + ' F'].filter(Boolean).join(' · ')) + '</div>' + window.SU_FIND.docBar(null, xOk), function (sh, close) { window.SU_FIND.bindDocBar(sh, function () { return D.orderInvoice(o, co); }, 'Facture-' + o.no + '.pdf', msg, o.phone, function () { cancelSheet(o, function () { close(); }); }); }); /* par-dessus (règle du Retour, v956) */ /* + Annuler (13/12/2026) */
          D.busy(ib, function () { return D.orderInvoice(o, co).then(function (blob) { return D.share(blob, 'Facture-' + o.no + '.pdf', msg, o.phone); }); });
        }, 'Facture ' + o.no + ' : au nom de quelle société ?');
      };
      var cb = el.querySelector('#oCancel'); if (cb) cb.onclick = function () { cancelSheet(o); };
      var lb = el.querySelector('#oLiv'); if (lb) lb.onclick = function () { window.SU_LIV.newMission({ order: o }); };
    };
    a.sub(a.db.collection('orders').doc(id).onSnapshot(function (d) {
      o = d.exists ? Object.assign({ id: d.id }, d.data()) : null; draw();
      (o && o.items || []).forEach(function (it) { if (it.pid && !prods[it.pid]) { prods[it.pid] = null; a.db.collection('products').doc(it.pid).get().then(function (p) { if (p.exists) { prods[it.pid] = Object.assign({ id: p.id }, p.data()); draw(); } }).catch(function () {}); } });
    }, function () { o = null; draw(); }));
  }
  function actions(o) {
    var s = o.status, b = '';
    if (s === 'nouvelle') b += '<button class="btn full" data-go="confirmee">Confirmer la commande</button><div class="small muted" style="text-align:center;margin-top:-6px">Confirmer fait sortir les articles du stock.</div>';
    if (s === 'confirmee') b += '<button class="btn full" data-go="prete">Marquer comme prête</button>';
    if ((s === 'confirmee' || s === 'prete') && window.SU_LIV && A().S.manager && !(o.zone && /retrait/i.test(o.zone))) b += '<button class="btn ghost full" id="oLiv">Confier à un livreur</button>';
    if (s === 'prete') b += '<button class="btn full" data-go="livree">Marquer comme livrée</button>';
    if (s === 'livree' || (s === 'prete' && o.zone && /retrait/i.test(o.zone))) b += '<button class="btn ' + (s === 'livree' ? '' : 'ghost ') + 'full" data-go="payee">Encaisser le paiement</button>';
    if (s !== 'annulee' && s !== 'payee') b += '<button class="btn danger full" id="oCancel">Annuler la commande</button>';
    return b;
  }
  /* Wave automatique : le logiciel demande à Wave si la commande est payée, et l'enregistre en un geste. */
  function waveCheck(o, el) {
    var a = A(), P = (window.SU_SHOP && window.SU_SHOP.pay) || {};
    if (o.pay !== 'wave' || !o.no || o.paidWith || o.status === 'annulee' || o.status === 'payee' || !P.wave || P.wave.mode !== 'auto') return;
    fetch('https://saloum-envoi.mbow72816.workers.dev/pay/wave/status?ref=' + encodeURIComponent(o.no)).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.paid || !el.isConnected) return;
      var box = document.createElement('div'); box.className = 'note';
      box.innerHTML = a.I.cash + '<span class="grow"><b>Wave confirme le paiement : ' + a.fmt(j.amount) + ' F</b></span>' + (canAct() ? '<button class="btn sm" id="wvOk">Enregistrer</button>' : '');
      var h = el.querySelector('.head'); h.parentNode.insertBefore(box, h.nextSibling);
      var b = box.querySelector('#wvOk'); if (b) b.onclick = function () { b.disabled = true; setStatus(o, 'payee', { paidWith: 'wave', paidAmount: Math.round(j.amount), paidAt: Date.now(), paidBy: a.S.email, paidAuto: true }).then(function () { a.toast('Paiement Wave enregistré'); }); };
    }).catch(function () {});
  }
  function setStatus(o, s, extra) {
    var a = A(), b = a.db.batch(), up = Object.assign({ status: s, statusAt: Date.now(), statusBy: a.S.email, history: firebase.firestore.FieldValue.arrayUnion({ st: s, at: Date.now(), by: a.S.email }) }, extra || {});
    b.update(a.db.collection('orders').doc(o.id), up);
    if (o.no) b.set(a.db.collection('track').doc(o.no), { status: s }, { merge: true });
    return b.commit();
  }
  function go(o, s) {
    var a = A();
    if (s === 'confirmee') return confirmSheet(o);
    if (s === 'payee') return paySheet(o);
    setStatus(o, s).then(function () {
      a.log('vente', a.myName() + ' : commande ' + o.no + ' → ' + STL[s]);
      notifySheet(o, s);
    }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
  }
  function notifySheet(o, s) {
    var a = A(), wa = phoneWa(o.phone);
    if ((window.SU_OPTS || {}).notify === false) return;
    a.sheet('<h2>Commande ' + (STL[s] || s).toLowerCase() + '</h2><p class="muted" style="margin:0">Prévenir ' + a.esc(o.name) + ' ?</p>' +
      '<div class="note" style="white-space:pre-line">' + a.esc(waText(o, s)) + '</div>' +
      '<a class="btn full wa" target="_blank" rel="noopener" href="https://wa.me/' + wa + '?text=' + encodeURIComponent(waText(o, s)) + '">Envoyer par WhatsApp</a><button class="btn ghost full" id="nNo">Plus tard</button>',
      function (el, close) { el.querySelector('#nNo').onclick = close; el.querySelector('.wa').addEventListener('click', function () { setTimeout(close, 300); }); });
  }
  function confirmSheet(o) {
    var a = A(), S = window.SU_STOCK, sites = (S && S.SITES.length) ? S.SITES : ['Principal'];
    var items = (o.items || []).filter(function (it) { return it.pid; });
    a.sheet('<h2>Confirmer ' + a.esc(o.no) + '</h2><p class="muted" style="margin:0">' + items.length + ' article' + (items.length > 1 ? 's' : '') + ' vont sortir du stock.</p>' +
      (sites.length > 1 ? '<label class="field"><span>Sortir du stock de</span><select class="input" id="cSite">' + sites.map(function (s) { return '<option>' + a.esc(s) + '</option>'; }).join('') + '</select></label>' : '') +
      '<div id="cRes" class="small"></div><button class="btn full" id="cGo">Confirmer</button>',
      function (el, close) {
        var force = false;
        el.querySelector('#cGo').onclick = function () {
          var btn = this; btn.disabled = true;
          var site = el.querySelector('#cSite') ? el.querySelector('#cSite').value : sites[0], taken = [], missing = [];
          var seq = items.reduce(function (p, it) {
            return p.then(function () {
              return S.applyMove(it.pid, site, 'vente', it.qty, 'Commande ' + o.no, o.no).then(function () { taken.push({ pid: it.pid, qty: it.qty, site: site }); })
                .catch(function (e) { missing.push(it.name + (e && e.message === 'NEG' ? ' (stock insuffisant)' : ' (produit introuvable)')); });
            });
          }, Promise.resolve());
          seq.then(function () {
            if (missing.length && !force) {
              // Rendre ce qui a été pris, puis demander.
              return Promise.all(taken.map(function (t) { return S.applyMove(t.pid, t.site, 'retour', t.qty, 'Annulation confirmation ' + o.no, o.no); })).then(function () {
                taken = []; force = true; btn.disabled = false; btn.textContent = 'Confirmer quand même (stock à régulariser)';
                el.querySelector('#cRes').innerHTML = '<div class="note warn">Impossible de sortir du stock : ' + a.esc(missing.join(', ')) + '. Vous pouvez confirmer quand même : ces articles seront à régulariser dans Produits.</div>';
                missing = [];
              });
            }
            return setStatus(o, 'confirmee', { stockTaken: taken, stockMissing: missing }).then(function () {
              a.log('vente', a.myName() + ' a confirmé la commande ' + o.no + ' (' + a.fmt(o.total) + ' F)' + (missing.length ? ' · sans stock : ' + missing.join(', ') : ''));
              close(); notifySheet(o, 'confirmee');
            });
          }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }
  function paySheet(o) {
    var a = A(), W = ['especes', 'wave', 'om', 'virement', 'cheque'], known = !o.pay || W.indexOf(o.pay) >= 0;
    a.sheet('<h2>Encaisser ' + a.esc(o.no) + '</h2><div class="card kpi" style="text-align:center"><div class="t">Montant de la commande</div><div class="v">' + a.fmt(o.total) + ' F</div></div>' +
      /* « À la livraison » ne dit pas le moyen : rien n'est coché d'avance, on le demande (avant, « Enregistrer le paiement » ne faisait rien, sans le dire : v957). */
      (known ? '' : '<div class="note warn small"><div>Le client avait choisi « ' + a.esc(PAY[o.pay] || o.pay) + ' ». Touchez comment il a payé : espèces, Wave, Orange Money, virement ou chèque.</div></div>') +
      '<div class="field"><span>Payé par</span><div class="roles" id="pWy"' + (o.pay ? ' data-modeok' : '') + '>' + W.map(function (k, i) { return '<label class="choice"><input type="radio" name="pw" value="' + k + '"' + ((o.pay === k || (!o.pay && i === 0)) ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<div id="pRv" hidden></div>' + /* reçu du paiement (v1000) */
      '<div class="note">Le montant est celui de la commande, calculé tout seul : ' + a.fmt(o.total || 0) + ' F.</div>' +
      '<button class="btn full" id="pGo">Enregistrer le paiement</button>',
      function (el, close) {
        var RB = window.SU_PREUVE ? window.SU_PREUVE.box(el.querySelector('#pRv'), { key: function () { return window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(o.phone) : ''; }, amt: function () { return Math.round(o.total || 0); } }) : null, recSet = function () { var c = el.querySelector('input[name=pw]:checked'); if (RB) RB.set([c ? c.value : '']); }; el.addEventListener('change', function (e) { if (e.target && e.target.name === 'pw') recSet(); }); recSet();
        el.querySelector('#pGo').onclick = function () {
          var btn = this, amt = Math.round(o.total || 0), pc = el.querySelector('input[name=pw]:checked'), pw = pc ? pc.value : '';
          if (!pw) { try { el.querySelector('#pWy').scrollIntoView({ block: 'center' }); } catch (e) {} return a.toast('Touchez d\'abord comment le client a payé : espèces, Wave, Orange Money, virement ou chèque.'); }
          if (!(amt > 0)) return a.toast('Écrivez le montant reçu');
          if (RB && RB.busy()) return a.toast('Le reçu est en train de partir : attendez un instant'); var rc = RB ? RB.get()[pw] : null;
          btn.disabled = true;
          setStatus(o, 'payee', { paidWith: pw, paidAmount: amt, paidAt: Date.now(), paidBy: a.S.email }).then(function () {
            a.log('argent', a.myName() + ' a encaissé la commande ' + o.no + ' : ' + a.fmt(amt) + ' F (' + PAY[pw] + ')');
            close(); a.toast('Paiement enregistré'); if (rc) window.SU_PREUVE.order(o.id, pw, rc); setTimeout(function () { notifySheet(Object.assign({}, o, { paidAmount: amt }), 'payee'); }, 300);
          }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function cancelSheet(o, done) {
    var a = A(), S = window.SU_STOCK, taken = o.stockTaken || [];
    a.sheet('<h2>Annuler ' + a.esc(o.no) + '</h2>' +
      '<label class="field"><span>Motif (obligatoire)</span><select class="input" id="xWhy"><option>Le client a annulé</option><option>Client injoignable</option><option>Article indisponible</option><option>Commande en double</option><option>Fausse commande</option><option>Autre</option></select></label>' +
      '<label class="field"><span>Précision</span><input class="input" id="xNote" maxlength="120"></label>' +
      (taken.length ? '<div class="note">Les ' + taken.length + ' article' + (taken.length > 1 ? 's' : '') + ' sortis du stock y seront remis.</div>' : '') +
      '<button class="btn danger full" id="xGo">Annuler la commande</button>',
      function (el, close) {
        el.querySelector('#xGo').onclick = function () {
          var btn = this; btn.disabled = true;
          var why = el.querySelector('#xWhy').value + (el.querySelector('#xNote').value.trim() ? ' · ' + el.querySelector('#xNote').value.trim() : '');
          Promise.all(taken.map(function (t) { return S.applyMove(t.pid, t.site, 'retour', t.qty, 'Annulation ' + o.no, o.no); }))
            .then(function () { return setStatus(o, 'annulee', { cancelReason: why, stockBack: taken.length > 0, stockTaken: [] }); })
            .then(function () { /* ses frais de paiement (v1002) */ var fr = a.db.collection('expenses').doc('fr-' + o.id); if (o.fee) fr.get().then(function (d) { if (d.exists && d.data().status !== 'annulee') return fr.update({ status: 'annulee', cancelReason: ('Commande ' + o.no + ' annulée : ' + why).slice(0, 160), cancelBy: a.S.email, cancelByName: a.myName(), cancelAt: Date.now() }); }).catch(function () {});
              a.log('annulation', a.myName() + ' a annulé la commande ' + o.no + ' (' + why + ')'); close(); if (done) done(); notifySheet(o, 'annulee'); })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }
})();
