/* Gestion SU — Achats, fournisseurs, dettes fournisseurs, retours fournisseurs, et dépenses.
   Achat : commandé → reçu (le stock monte, le prix d'achat se met à jour) ; dette = total − paiements − avoirs.
   Une seule façon d'acheter (05/12/2026) : une commande (avec ou sans prix), gardée sur la fiche du fournisseur et modifiable ;
   on reçoit (en une ou plusieurs fois), on trie, puis on valide : ce qui est reçu avec ses prix devient un achat. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var PAY = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque' };
  /* Deux détails de dépense se ressemblent-ils ? Mots de 3 lettres et plus (« bec », « gaz » comptent), sans les petits mots ni les chiffres ;
     il faut la moitié des mots du plus court en commun. Un détail vide (ou sans vrai mot) : on ne peut pas dire, donc on compare. Même règle que dupLike() du relais. */
  var DSW = /^(depense|depenses|paiement|payer|paye|payee|pour|achat|achats|frais|avec|dans|chez|des|les|une|par|sur|aux|cette|notre|nous|fait|faite|est|pas|qui|que|son|ses|mes|leur|the|and)$/;
  function dKw(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(function (w) { return w.length >= 3 && !DSW.test(w) && !/^\d+$/.test(w); }); }
  function dLike(a, b) { var A = dKw(a), B = dKw(b); if (!A.length || !B.length) return true; var n = A.filter(function (w) { return B.indexOf(w) >= 0; }).length; return n * 2 >= Math.min(A.length, B.length); }
  var EXP = { quotidien: 'Dépense quotidienne', loyer: 'Loyer', salaires: 'Salaires', carburant: 'Carburant et transport', electricite: 'Électricité et eau', telephone: 'Téléphone et internet', entretien: 'Entretien et réparations', semences: 'Semences', engrais: 'Engrais', traitements: 'Traitements', journaliers: 'Journaliers', aliment: 'Aliment poissons et intrants agricoles', taxes: 'Impôts et taxes', banque: 'Frais bancaires et mobile money', fournitures: 'Fournitures de bureau', publicite: 'Publicité', autres: 'Autres' };
  /* Semences, engrais et traitements : chacun sa catégorie, et la dépense « parle » avec le Suivi des cultures (le propriétaire, 17-18/12/2026 : « tout ce qui est semences,
     engrais ou traitements doit avoir sa propre catégorie, et elles doivent parler directement avec le suivi des cultures », choix : 3 catégories).
     La dépense garde sa culture (culture = id dans `cultures`, cultureName) : elle compte dans les dépenses de cette culture et elle est toujours Saloum Agro. */
  var CULT = { semences: 1, engrais: 1, traitements: 1 };
  function A() { return window.SU; }
  var canBuy = function () { return A().can(['comptable']); };
  var canRecv = function () { return A().can(['comptable']); };
  var canExp = function () { return A().can(['comptable']); };
  function pad(n) { return ('0000' + n).slice(-5); }
  function nextNo(prefix, counterId) {
    var a = A(), ref = a.db.collection('counters').doc(counterId);
    return a.db.runTransaction(function (tx) { return tx.get(ref).then(function (d) { var n = (d.exists ? d.data().n : 0) + 1; tx.set(ref, { n: n }); return prefix + new Date().getFullYear() + '-' + pad(n); }); });
  }
  window.SU_NEXTNO = nextNo;

  /* Achats + paiements fournisseurs → ce qui reste dû par achat. */
  function watchPurchases(cb) {
    var a = A(), d = { pur: [], pay: [], sup: {} }, r = { pur: 0, pay: 0, sup: 0 };
    var emit = function () {
      if (!r.pur || !r.pay || !r.sup) return;
      var SP = window.SU_SPAID(d.pay, d.pur), paid = SP.paid; d.adv = SP.adv; /* avances payées sur les commandes, une seule façon de compter */
      d.pur.forEach(function (p) { p.paidSum = paid[p.id] || 0; p.paidSum += p.oldPaid || 0; p.left = p.status === 'annulee' ? 0 : Math.max(0, (p.total || 0) - (p.avoir || 0) - p.paidSum); p.over = p.status === 'annulee' ? 0 : Math.max(0, p.paidSum - ((p.total || 0) - (p.avoir || 0))); });
      cb(d);
    };
    a.sub(a.live('purchases500', function () { return a.db.collection('purchases').orderBy('createdAt', 'desc').limit(500); }).onSnapshot(function (q) { d.pur = []; q.forEach(function (x) { var p = x.data(); p.id = x.id; d.pur.push(p); }); r.pur = 1; emit(); }, function () { r.pur = 1; emit(); }));
    a.sub(a.live('supplierPayments').onSnapshot(function (q) { d.pay = []; q.forEach(function (x) { var p = x.data(); p.id = x.id; d.pay.push(p); }); r.pay = 1; emit(); }, function () { r.pay = 1; emit(); }));
    a.sub(a.live('suppliers').onSnapshot(function (q) { d.sup = {}; q.forEach(function (x) { d.sup[x.id] = Object.assign({ id: x.id }, x.data()); }); r.sup = 1; emit(); }, function () { r.sup = 1; emit(); }));
  }
  /* Ce qui est payé sur chaque achat, avances comprises (demande du propriétaire, 13/12/2026 : « payer les fournisseurs à l'avance ») :
     une avance est un paiement `supplierPayments` noté sur une commande (purchaseId = « avance:<fournisseur>:<n° de commande> »). Elle paie les achats
     validés depuis cette commande (flow 2, `order` = son numéro), du plus ancien au plus récent ; ce qui reste est une avance chez le fournisseur (adv).
     Un seul calcul pour toutes les pages (Achats, fiche du fournisseur, tableau de bord). */
  window.SU_SPAID = function (pays, purs) {
    var paid = {}, adv = {};
    (pays || []).forEach(function (p) { var id = String(p.purchaseId || ''), m = /^avance:([^:]+):(.+)$/.exec(id); if (m) { var k = m[1] + '|' + m[2]; adv[k] = (adv[k] || 0) + (+p.amount || 0); } else paid[id] = (paid[id] || 0) + (+p.amount || 0); });
    if (Object.keys(adv).length) (purs || []).filter(function (p) { return p.order && p.status !== 'annulee' && adv[p.supplierId + '|' + p.order] > 0; }).sort(function (x, y) { return (x.createdAt || 0) - (y.createdAt || 0); }).forEach(function (p) {
      var k = p.supplierId + '|' + p.order, due = Math.max(0, (+p.total || 0) - (+p.avoir || 0) - (paid[p.id] || 0) - (+p.oldPaid || 0)), use = Math.min(due, adv[k]);
      if (use > 0) { paid[p.id] = (paid[p.id] || 0) + use; adv[k] -= use; }
    });
    return { paid: paid, adv: adv };
  };
  /* La société d'un achat (Cheikh, 25/12/2026 : « dans Achats, si l'entreprise est Saloum Univers Services Groupe, il doit prendre la TVA en compte », v997) : choisie à la validation, avec la TVA de
     la facture du fournisseur (js/tva.js). Un achat de Saloum Univers Services Groupe a l'activité « suns » (Saloum Agro garde « agro ») : ses paiements sortent des comptes de cette société.
     Quand il y a de la TVA, `total` = ce qu'on paie, `cost` des lignes = hors TVA (la TVA se récupère, ce n'est pas un coût), `px` = le prix écrit si la TVA y était comprise. */
  /* Un article rendu au fournisseur : cost hors TVA, tva = sa part de TVA (elle n'est plus récupérée, au mois du retour). Un achat marqué après coup a ses lignes TVA comprise. Même calcul que ordRetL() du relais. */
  function retLine(p, it, n, why) {
    var o = { pid: it.pid, name: it.name, qty: n, cost: it.cost || 0, reason: why }, g = (p.items || []).reduce(function (t, i) { return t + (+i.qty || 0) * (+i.cost || 0); }, 0); if (!(+p.tva > 0) || !(g > 0)) return o;
    var ttc = p.tvaHow === 'dans' && !(p.items || []).some(function (i) { return i.px; }), v = Math.round(n * o.cost * Math.min(+p.tva / g, ttc ? 18 / 118 : 0.18));
    if (ttc) o.cost = Math.round((n * o.cost - v) / n * 100) / 100; o.tva = v; o.at = Date.now(); return o;
  }
  function retSum(l) { return l.reduce(function (t, r) { return t + Math.round(r.qty * r.cost) + (r.tva || 0); }, 0); }
  function payAct(p) { return p.act === 'agro' ? 'agro' : p.act === 'suns' ? 'suns' : 'auto'; }
  window.SU_PURCH = { watch: watchPurchases, saveOrd: function (sid, oid, o, sup) { return saveOrd(sid, oid, o, sup); }, supplierSheet: function (s, done) { supplierSheet(s, done); }, EXP: EXP, CULT: CULT, expense: function (o) { expenseSheet(o); }, recuHTML: function (x) { return recuHTML(x); }, retLine: function (p, it, n, why) { return retLine(p, it, n, why); } };

  // ---------- Achats : liste ----------
  window.SU_VIEWS.achats = function (arg) {
    if (arg === 'fournisseurs') return viewSuppliers();
    if (arg === 'commander') return viewReorder();
    if (arg && arg.indexOf('f/') === 0) return viewSupplier(arg.slice(2));
    if (arg === 'commandes') return viewOrders();
    if (arg && arg.indexOf('c/') === 0) return viewOrder(arg.slice(2));
    if (arg) return viewPurchase(arg);
    var a = A(), esc = a.esc, f = 'ouverts';
    a.shell('achats', '<div class="stack"><div class="head"><div><h1>Achats et fournisseurs</h1><div class="muted">Commandes aux fournisseurs, réceptions, dettes et paiements.</div></div><div class="row">' +
      '<a class="btn ghost" href="#/achats/commandes">Commandes</a><a class="btn ghost" href="#/achats/fournisseurs">Fournisseurs</a>' + ((window.SU_OPTS || {}).reorder !== false ? '<a class="btn ghost" href="#/achats/commander">À commander</a>' : '') + (canBuy() ? '<button class="btn" id="aNew">' + 'Nouvel achat</button>' : '') + '</div></div>' +
      '<div class="grid4" id="aK"></div>' +
      '<div class="chips" id="aF">' + [['ouverts', 'À recevoir ou à payer'], ['commandee', 'À recevoir'], ['prix', 'À valider, prix à mettre'], ['dette', 'À payer'], ['tous', 'Tous']].map(function (c) { return '<button class="chip' + (f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card list" id="aList"><div class="empty">Chargement…</div></div></div>');
    var D = null;
    var draw = function () {
      if (!D) return;
      var debt = D.pur.reduce(function (t, p) { return t + p.left; }, 0), wait = D.pur.filter(function (p) { return p.status === 'commandee'; });
      document.getElementById('aK').innerHTML = '<div class="card kpi"><div class="t">Je dois aux fournisseurs</div><div class="v warn">' + a.fmt(debt) + ' F</div><div class="small muted">' + D.pur.filter(function (p) { return p.left > 0; }).length + ' achat(s)</div></div>' +
        (function () { var ov = D.pur.filter(function (p) { return p.over > 0.5; }), tot = ov.reduce(function (t, p) { return t + p.over; }, 0), ak = Object.keys(D.adv || {}).filter(function (k) { return D.adv[k] > 0.5; }), at = ak.reduce(function (t, k) { return t + D.adv[k]; }, 0);
          /* Commandes payées avant d'être reçues (13/12/2026 : « Mandiaye paie souvent les fournisseurs avant même de recevoir la commande ») : ce n'est pas une dette, ni une avance ;
             l'argent est sorti, la marchandise est attendue. Payé en trop sur un achat : à part, retiré de ce qu'on doit. */
          return (ak.length ? '<div class="card kpi"><div class="t">Payé, marchandise pas encore reçue</div><div class="v" style="color:#2c7a22">' + a.fmt(Math.round(at)) + ' F</div><div class="small muted">' + ak.length + ' commande(s) payée(s) avant la réception</div></div>' : '') +
            (ov.length ? '<div class="card kpi"><div class="t">Payé en trop aux fournisseurs</div><div class="v" style="color:#2c7a22">' + a.fmt(Math.round(tot)) + ' F</div><div class="small muted">sur ' + ov.length + ' achat(s) · reste net ' + a.fmt(Math.round(debt - tot)) + ' F</div></div>' : ''); })() +
        '<div class="card kpi"><div class="t">À recevoir</div><div class="v">' + wait.length + '</div><div class="small muted">' + a.fmt(wait.reduce(function (t, p) { return t + p.total; }, 0)) + ' F</div></div>' + ordKpi(D);
      var rows = D.pur.filter(function (p) { return f === 'tous' || (f === 'ouverts' && (p.status === 'commandee' || p.left > 0)) || (f === 'commandee' && p.status === 'commandee') || (f === 'dette' && p.left > 0); });
      var oh = ordRows(D, f); /* les commandes sans prix, en premier */
      document.getElementById('aList').innerHTML = oh + (rows.length ? rows.map(function (p) {
        var s = D.sup[p.supplierId] || {};
        return '<a class="item" href="#/achats/' + encodeURIComponent(p.id) + '"><div class="grow"><b>' + esc(p.no) + '</b> · ' + esc(s.name || p.supplierName || 'Fournisseur') + '<div class="small muted">' + a.fmt(p.total) + ' F · ' + esc(a.cap(a.D_DAY.format(new Date(p.createdAt)))) + '</div></div>' +
          '<div class="row" style="gap:6px">' + (p.status === 'commandee' ? '<span class="badge warn">à recevoir</span>' : p.status === 'annulee' ? '<span class="badge grey">annulé</span>' : '<span class="badge grey">reçu</span>') + (p.left > 0 ? '<span class="badge out">doit ' + a.fmt(p.left) + '</span>' : '') + '</div></a>';
      }).join('') : (oh ? '' : '<div class="empty">Aucun achat pour ce choix.</div>'));
    };
    document.getElementById('aF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('aNew'); if (n) n.onclick = function () { buySheet(D); };
    watchPurchases(function (d) { D = d; draw(); });
  };


  /* Réception : le stock monte, le prix d'achat est mis à jour. */
  function receive(p) {
    var a = A(), S = window.SU_STOCK;
    return p.items.reduce(function (pr, it) {
      return pr.then(function () {
        return S.applyMove(it.pid, p.site, 'entree', it.qty, 'Achat ' + p.no + ' · ' + (p.supplierName || ''), p.no)
          .then(function () { return a.db.collection('productsPrivate').doc(it.pid).set({ cost: it.cost, updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true }); }).catch(function () {});
      });
    }, Promise.resolve()).then(function () {
      return a.db.collection('purchases').doc(p.id).update({ status: 'recue', receivedAt: Date.now(), receivedBy: a.S.email });
    }).then(function () { a.log('achat', a.myName() + ' a réceptionné l\'achat ' + p.no + ' (le stock a monté)'); });
  }

  // ---------- Fiche achat ----------
  var OLDL = {};
  function viewPurchase(id) {
    var a = A(), esc = a.esc, D = null;
    a.shell('achats', '<div class="stack" id="av"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var draw = function () {
      var el = document.getElementById('av'); if (!el || !D) return;
      var p = D.pur.filter(function (x) { return x.id === id; })[0];
      if (!p) { el.innerHTML = '<a href="#/achats" class="small">‹ Achats</a><div class="card"><div class="empty">Achat introuvable.</div></div>'; return; }
      var s = D.sup[p.supplierId] || {}, pays = D.pay.filter(function (x) { return x.purchaseId === id; });
      el.innerHTML = '<a href="#/achats" class="small">‹ Achats</a><div class="head"><div><h1 style="font-size:22px">' + esc(p.no) + '</h1><div class="muted small"><a href="#/achats/f/' + esc(p.supplierId) + '">' + esc(s.name || p.supplierName) + '</a>' + (p.invoiceRef ? ' · facture ' + esc(p.invoiceRef) : '') + ' · ' + esc(p.site) + (p.flow === 2 && p.order && p.order !== p.no ? ' · commande ' + esc(p.order) : '') + '</div></div>' +
        (p.status === 'commandee' ? '<span class="badge warn">à recevoir</span>' : p.status === 'annulee' ? '<span class="badge grey">annulé</span>' : '<span class="badge">reçu</span>') + '</div>' +
        '<div class="card list">' + (oldLines(p) || p.items).map(function (it) { return '<div class="item"><span class="grow">' + esc(it.name) + ' × ' + a.qty(it.qty) + (it.code ? '<div class="small muted">' + esc(it.code) + '</div>' : '') + '</span><span class="muted">' + a.fmt(it.px || it.cost) + ' F</span><b>' + a.fmt(Math.round(it.qty * (it.px || it.cost))) + ' F</b></div>'; }).join('') +
        (p.flow === 2 && p.ship ? '<div class="item"><span class="grow muted">Transport, douane, autres frais</span><span>' + a.fmt(p.ship) + ' F</span></div>' : '') + (p.flow === 2 && p.discount ? '<div class="item"><span class="grow muted">Remise du fournisseur</span><span>− ' + a.fmt(p.discount) + ' F</span></div>' : '') +
        (window.SU_TVA ? window.SU_TVA.rows(p, p.total) : '') + '<div class="item"><b class="grow">Total' + (p.tva > 0 ? ', TVA comprise' : '') + '</b><b>' + a.fmt(p.total) + ' F</b></div>' + (p.avoir ? '<div class="item"><span class="grow muted">Avoir (retours)</span><span>− ' + a.fmt(p.avoir) + ' F</span></div>' : '') +
        (p.oldPaid ? '<div class="item"><span class="grow muted">Déjà payé avant</span><span>' + a.fmt(p.oldPaid) + ' F</span></div>' : '') + '<div class="item"><span class="grow muted">Déjà payé</span><span>' + a.fmt(p.paidSum) + ' F</span></div><div class="item"><b class="grow">Reste à payer</b><b style="color:' + (p.left ? 'var(--orange)' : 'var(--vert)') + '">' + a.fmt(p.left) + ' F</b></div></div>' +
        (pays.length ? '<div class="card"><div class="card-h">Paiements</div><div class="list">' + window.SU_NEUF(pays, function (x) { return x.at; }).map(function (x) { var t = a.toDate(x.at); return '<div class="item"><span class="grow">' + (t ? esc(a.cap(a.D_DAY.format(t))) : '') + ' · ' + esc(PAY[x.mode] || x.mode) + '</span><b>' + a.fmt(x.amount) + ' F</b></div>'; }).join('') + '</div></div>' : '') +
        (p.returns && p.returns.length ? '<div class="card"><div class="card-h">Retours au fournisseur</div><div class="list">' + p.returns.map(function (r) { return '<div class="item"><span class="grow">' + esc(r.name) + ' × ' + a.fmt(r.qty) + ' · ' + esc(r.reason || '') + '</span><b>− ' + a.fmt(Math.round(r.qty * r.cost) + (+r.tva || 0)) + ' F</b></div>'; }).join('') + '</div></div>' : '') +
        (canRecv() && p.status === 'commandee' ? '<button class="btn full" id="aRec">Réceptionner (le stock monte)</button>' : '') +
        (canBuy() && p.left > 0 ? '<button class="btn ' + (p.status === 'commandee' ? 'ghost ' : '') + 'full" id="aPay">Payer le fournisseur</button>' : '') +
        (canBuy() && p.status === 'recue' && !p.legacy ? '<button class="btn ghost full" id="aRet">Retour au fournisseur</button>' : '') +
        (canBuy() && window.SU_TVA && !p.legacy && p.status !== 'annulee' && actOfP(p) !== 'agro' && p.tvaHow !== 'plus' && !(p.items || []).some(function (i) { return i.px; }) ? '<button class="btn ghost full" id="aTv">Société et TVA de cet achat</button>' : '') +
        (a.S.owner && p.status === 'commandee' ? '<button class="btn danger full" id="aX">Annuler l\'achat</button>' : '') +
        (a.S.owner && p.flow === 2 && p.order && p.status === 'recue' && !(p.paidSum > 0) && !(p.returns || []).length ? '<button class="btn ghost full" id="aFix">Annuler cet achat pour le corriger</button><div class="small muted">Le stock ne bouge pas : la marchandise revient sur la commande, vous corrigez, puis vous validez de nouveau.</div>' : '');
      var on = function (i, f) { var b = el.querySelector('#' + i); if (b) b.onclick = f; };
      on('aRec', function () { this.disabled = true; receive(p).then(function () { a.toast('Réceptionné : le stock a monté'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); });
      on('aPay', function () { payPurchase(p); });
      on('aRet', function () { returnSupplier(p); }); on('aTv', function () { window.SU_TVA.edit('purchases', p); });
      on('aFix', function () { var b = this; if (!b.dataset.s) { b.dataset.s = 1; b.textContent = 'Confirmer : annuler cet achat pour le corriger'; return; } b.disabled = true;
        reopenBuy(D, p).then(function (r) { a.toast('Achat annulé : corrigez la commande puis validez de nouveau'); location.hash = '#/achats/c/' + encodeURIComponent(r.sid) + '/' + encodeURIComponent(r.oid); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); }); });
      on('aX', function () { var b = this; if (!b.dataset.s) { b.dataset.s = 1; b.textContent = 'Confirmer l\'annulation'; return; } a.db.collection('purchases').doc(p.id).update({ status: 'annulee' }).then(function () { a.log('annulation', a.myName() + ' a annulé l\'achat ' + p.no); }); });
    };
    watchPurchases(function (d) { D = d; draw(); });
    /* Achat repris de l'ancien logiciel : on montre toutes ses pièces, ligne par ligne, comme dans l'ancien logiciel
       (transport, remise et taxe compris). Les lignes viennent de la copie fidèle de l'ancien logiciel. */
    function oldLines(p) {
      if (!p.legacy || !window.SU_OLD) return null;
      if (OLDL[p.id] !== undefined) return OLDL[p.id];
      oldFetch(p).then(function (L) { if (L) draw(); });
      return null;
    }
  }
  /* Lit une seule fois les lignes complètes d'un achat repris d'avant (OLDL) ; sert à la page de l'achat et au relevé du fournisseur. */
  var OLDP = {};
  function oldFetch(p) {
    if (!p.legacy || !window.SU_OLD) return Promise.resolve(null);
    if (OLDP[p.id]) return OLDP[p.id];
    if (OLDL[p.id] === undefined) OLDL[p.id] = null;
    var ref = String(p.no || '').replace('↩', ''), t = p.createdAt ? new Date(p.createdAt) : null; if (!t) return Promise.resolve(null);
    var ym = function (d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d).slice(0, 7); };
    var ms = [ym(t), ym(new Date(t.getTime() - 20 * 86400000)), ym(new Date(t.getTime() + 20 * 86400000))].filter(function (m, i, l) { return l.indexOf(m) === i; });
    return (OLDP[p.id] = Promise.all(ms.map(function (m) { return window.SU_OLD.month('purchases', m); })).then(function (ls) {
      var r = null; ls.forEach(function (l) { l.forEach(function (x) { if (x.Ref === ref) r = x; }); }); if (!r || !(r.L || []).length || r.L.length <= (p.items || []).length) return null;
      var L = r.L.map(function (l) { var q = +l.quantity || 0, tt = +l.total || 0; return { name: String(l.name || '').trim(), code: l.code || '', qty: q, cost: q ? Math.round(tt / q * 100) / 100 : tt }; });
      var sum = function () { return L.reduce(function (z, i) { return z + i.qty * i.cost; }, 0); };
      if (+r.shipping) L.push({ name: 'Frais de transport', qty: 1, cost: +r.shipping });
      if (+r.discount) L.push({ name: 'Remise', qty: 1, cost: -(+r.discount) });
      var rest = Math.round(((p.total || 0) - sum()) * 100) / 100; if (Math.abs(rest) >= 1) L.push({ name: rest > 0 ? 'Taxe et autres frais' : 'Ajustement', qty: 1, cost: rest });
      OLDL[p.id] = L; return L;
    }).catch(function () { return null; }));
  }
  /* Payer une commande avant de la recevoir (demande du propriétaire, 13/12/2026 : « c'est à lui de choisir les modes de paiement » ; « ce n'est pas une avance
     de créances : Mandiaye paie souvent les fournisseurs avant même de recevoir la commande ») : un vrai paiement fournisseur (l'argent sort du compte choisi
     tout de suite), noté sur la commande ; à la validation, l'achat est déjà payé (SU_SPAID). Montant libre, en une ou plusieurs fois ; moyen et compte au choix.
     (La clé « avance:… » reste le nom interne.) */
  function advTxt(o, ad) { var t = ordAmt(o); return !ad ? '' : t && ad >= t - 0.5 ? 'Commande payée au fournisseur : ' + A().fmt(ad) + ' F' : 'Déjà payé au fournisseur : ' + A().fmt(ad) + ' F' + (t > ad ? ' · reste ' + A().fmt(t - ad) + ' F aux prix connus' : ''); }
  function advKey(sid, o, oid) { return 'avance:' + sid + ':' + (o.no || oid); }
  function advPaid(D, sid, o, oid) { var k = advKey(sid, o, oid); return (D.pay || []).filter(function (p) { return p.purchaseId === k; }).reduce(function (t, p) { return t + (+p.amount || 0); }, 0); }
  function advSheet(D, sid, oid) {
    var a = A(), esc = a.esc, o = ordOf(D, sid, oid), s = D.sup[sid] || {}; if (!o) return a.toast('Commande introuvable');
    var amt = ordAmt(o), done = advPaid(D, sid, o, oid);
    a.sheet('<h2>Payer la commande ' + esc(o.no || oid) + '</h2><div class="small muted">' + esc(s.name || 'Fournisseur') + (amt ? ' · ' + a.fmt(amt) + ' F aux prix connus' : ' · sans prix pour le moment') + (done ? ' · déjà payé : ' + a.fmt(done) + ' F' : '') + '</div>' +
      '<label class="field"><span>Montant payé (F)</span><input class="input" id="avA" type="number" inputmode="numeric" min="1" value="' + (amt > done ? amt - done : '') + '"></label>' +
      '<div class="field"><span>Payé par</span><div class="roles">' + Object.keys(PAY).map(function (k, i) { return '<label class="choice"><input type="radio" name="avm" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<div data-acct></div><div class="note small">Payé avant de recevoir la marchandise : l\'argent sort du compte tout de suite. Quand la commande arrive et que l\'achat est validé, il est déjà payé : rien ne reste à devoir pour cette somme.</div>' +
      '<button class="btn full" id="avGo">Enregistrer le paiement</button>',
      function (el, close) {
        if (window.SU_ACCT) window.SU_ACCT.mount(el, o.site, '', SU_ACT_OF((o.items || []).map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })) === 'agro' ? 'agro' : 'auto');
        var FE = window.SU_FRAIS(el, { sel: 'avm', amt: function () { return Math.round(+el.querySelector('#avA').value || 0); }, act: SU_ACT_OF((o.items || []).map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })) === 'agro' ? 'agro' : 'auto', acct: function () { return window.SU_ACCT ? window.SU_ACCT.read(el) : ''; }, what: (s.name || 'fournisseur') + ', commande ' + (o.no || oid) }); /* frais de paiement (v1002) */
        el.querySelector('#avGo').onclick = function () {
          var v = Math.round(+el.querySelector('#avA').value || 0), m = el.querySelector('input[name=avm]:checked').value; if (!(v > 0)) return a.toast('Écrivez le montant payé');
          var btn = this; if (window.SU_VERIF && window.SU_VERIF.gate(btn, { lines: [{ m: m, a: v }], acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', act: 'auto', to: s.name || '', what: 'Payer la commande ' + (o.no || oid) })) return; if (a.dupGate && a.dupGate(btn, function () { return Promise.resolve((D.pay || []).filter(function (p) { return p.purchaseId === advKey(sid, o, oid) && Math.round(+p.amount || 0) === v; }).map(function (p) { return 'Paiement de ' + a.fmt(v) + ' F déjà noté sur cette commande (' + (PAY[p.mode] || p.mode || '') + ')'; })); }, 'Ce paiement')) return;
          btn.disabled = true;
          a.db.collection('supplierPayments').add({ purchaseId: advKey(sid, o, oid), purchaseNo: 'Commande ' + (o.no || oid), supplierId: sid, supplierName: s.name || '', act: SU_ACT_OF((o.items || []).map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })), amount: v, mode: m, acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', by: a.S.email, byName: a.myName(), at: a.TS() })
            .then(function () { a.log('argent', a.myName() + ' a payé ' + a.fmt(v) + ' F à ' + (s.name || 'un fournisseur') + ' pour la commande ' + (o.no || oid) + ', avant la réception (' + PAY[m] + ')'); close(); a.toast('Paiement enregistré'); FE.save(); })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function payPurchase(p) {
    var a = A();
    a.sheet('<h2>Payer ' + a.esc(p.supplierName || 'le fournisseur') + '</h2><div class="card kpi" style="text-align:center"><div class="t">Reste à payer sur ' + a.esc(p.no) + '</div><div class="v warn">' + a.fmt(p.left) + ' F</div></div>' +
      '<label class="field"><span>Montant payé (F)</span><input class="input" id="qA" type="number" inputmode="numeric" value="' + p.left + '"></label>' +
      '<div class="field"><span>Payé par</span><div class="roles">' + Object.keys(PAY).map(function (k, i) { return '<label class="choice"><input type="radio" name="qm" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<div data-acct></div>' +
      '<button class="btn full" id="qGo">Enregistrer le paiement</button>',
      function (el, close) {
        if (window.SU_ACCT) window.SU_ACCT.mount(el, p.site, '', payAct(p));
        var FE = window.SU_FRAIS(el, { sel: 'qm', amt: function () { return Math.round(+el.querySelector('#qA').value || 0); }, act: payAct(p), acct: function () { return window.SU_ACCT ? window.SU_ACCT.read(el) : ''; }, what: (p.supplierName || 'fournisseur') + ', achat ' + p.no });
        el.querySelector('#qGo').onclick = function () {
          var amt = Math.round(+el.querySelector('#qA').value || 0), m = el.querySelector('input[name=qm]:checked').value;
          if (!(amt > 0) || amt > p.left) return a.toast('Montant entre 1 et ' + a.fmt(p.left) + ' F');
          if (window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: m, a: amt }], acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', act: payAct(p), to: p.supplierName || '', what: 'Payer l\'achat ' + p.no })) return;
          this.disabled = true;
          a.db.collection('supplierPayments').add({ purchaseId: p.id, purchaseNo: p.no, supplierId: p.supplierId, supplierName: p.supplierName || '', act: p.act || SU_ACT_OF((p.items || []).map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })), amount: amt, mode: m, acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', by: a.S.email, byName: a.myName(), at: a.TS() })
            .then(function () { a.log('argent', a.myName() + ' a payé ' + a.fmt(amt) + ' F à ' + (p.supplierName || 'un fournisseur') + ' (' + PAY[m] + ', ' + p.no + ')'); close(); a.toast('Paiement enregistré'); FE.save(); })
            .catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* ---------- Relevé de compte et paiement en une fois d'un fournisseur ----------
     Demande de Mandiaye (16/12/2026, transmise par le propriétaire : « les fournisseurs doivent avoir des relevés de compte comme les clients, et lui permettre
     de tout payer ensemble pour chaque fournisseur »). Achats à payer = ceux du fournisseur qui ne sont pas annulés et dont il reste quelque chose (p.left,
     calculé par watchPurchases avec SU_SPAID : un seul calcul, le même que « Je lui dois »), du plus ancien au plus récent. */
  function supOpen(D, sid) { return D.pur.filter(function (p) { return p.supplierId === sid && p.status !== 'annulee' && p.left > 0.5; }).sort(function (x, y) { return (x.createdAt || 0) - (y.createdAt || 0); }); }
  function supDue(D, s) { var g = supOpen(D, s.id).reduce(function (t, p) { return t + p.left; }, 0); return Math.max(0, Math.round(g - (s.oldCredit || 0))); }
  function actOfP(p) { return p.act || SU_ACT_OF((p.items || []).map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })); }
  /* Répartit un montant sur les achats, les plus anciens d'abord : [{ p, part, fin }] (fin = l'achat est soldé). */
  function supSplit(open, amt) { var out = []; open.forEach(function (p) { if (amt <= 0) return; var part = Math.min(amt, Math.round(p.left)); if (part <= 0) return; amt -= part; out.push({ p: p, part: part, fin: part >= Math.round(p.left) }); }); return out; }
  function payAll(D, s) {
    var a = A(), esc = a.esc, open = supOpen(D, s.id), due = supDue(D, s);
    if (!(due > 0)) return a.toast('Vous ne devez rien à ce fournisseur');
    a.sheet('<h2>Payer ' + esc(s.name || 'le fournisseur') + '</h2><div class="card kpi" style="text-align:center"><div class="t">Je lui dois</div><div class="v warn">' + a.fmt(due) + ' F</div><div class="small muted">' + open.length + ' achat' + (open.length > 1 ? 's' : '') + ' à payer</div></div>' +
      '<label class="field"><span>Montant payé (F)</span><input class="input" id="pzA" type="number" inputmode="numeric" min="1" value="' + due + '"></label>' +
      '<div class="field"><span>Payé par</span><div class="roles">' + Object.keys(PAY).map(function (k, i) { return '<label class="choice"><input type="radio" name="pzm" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') +
        '<label class="choice"><input type="radio" name="pzm" value="plus"><b>Plusieurs moyens</b></label></div></div><div id="pzMulti" hidden></div>' +
      '<div data-acct></div>' +
      '<div class="card"><div class="card-h">Ce paiement règle</div><div class="list" id="pzL"></div></div>' +
      '<div class="small muted">Le paiement solde d\'abord les achats les plus anciens.</div><button class="btn full" id="pzGo">Enregistrer le paiement</button>',
      function (el, close) {
        /* Des achats de sociétés différentes : chaque part sort du compte de la société de son achat (v997). */
        var pa = open.map(payAct), one = pa.every(function (k) { return k === pa[0]; }) ? pa[0] || 'auto' : '', AC = window.SU_ACCT, mix = !one && AC && AC.cut && AC.cut() && pa.indexOf('suns') >= 0;
        if (mix) el.querySelector('[data-acct]').innerHTML = '<div class="field"><span>Dans quel compte</span><div class="note">Ces achats sont à des sociétés différentes : l\'argent de chaque achat sort du compte de sa société.</div></div>';
        else if (AC) AC.mount(el, (open[0] || {}).site, '', one || 'auto');
        var acOf = function (p) { var k = payAct(p); return AC.co(k === 'suns' ? 'SUNUS' : 'SA', k); };
        var MP = null, sel = function () { return el.querySelector('input[name=pzm]:checked').value; };
        var amtOf = function () { return sel() === 'plus' ? (MP ? MP.get().reduce(function (t, l) { return t + l.a; }, 0) : 0) : Math.round(+el.querySelector('#pzA').value || 0); };
        var show = function () {
          var v = amtOf(), sp = supSplit(open, Math.min(v, due));
          el.querySelector('#pzL').innerHTML = sp.length ? sp.slice().reverse().map(function (x) { var t = x.p.createdAt ? new Date(x.p.createdAt) : null; return '<div class="item"><div class="grow"><b>' + esc(x.p.no) + '</b> <span class="small muted">' + (t ? esc(a.D_DAY.format(t)) : '') + '</span><div class="small muted">' + (x.fin ? 'soldé' : 'en partie : reste ' + a.fmt(Math.round(x.p.left) - x.part) + ' F') + '</div></div><b>' + a.fmt(x.part) + ' F</b></div>'; }).join('') +
            (v > due ? '<div class="item"><b class="grow" style="color:var(--rouge)">' + a.fmt(v - due) + ' F de plus que ce que vous lui devez</b></div>' : '') : '<div class="empty">Écrivez le montant payé.</div>';
        };
        el.addEventListener('change', function (e) { if (!e.target || e.target.name !== 'pzm') return; var on = sel() === 'plus'; el.querySelector('#pzMulti').hidden = !on; el.querySelector('#pzA').closest('.field').hidden = on; if (on && !MP) MP = a.multiPay(el.querySelector('#pzMulti'), Math.min(due, Math.round(+el.querySelector('#pzA').value || due)), PAY); show(); });
        el.addEventListener('input', show); el.addEventListener('change', show); show();
        var FE = window.SU_FRAIS(el, { sel: 'pzm', amt: amtOf, lines: function () { return sel() === 'plus' && MP ? MP.get() : []; }, act: one || 'auto', acct: function () { return mix || !window.SU_ACCT ? '' : window.SU_ACCT.read(el); }, what: s.name || 'fournisseur' });
        el.querySelector('#pzGo').onclick = function () {
          var mode = sel(), lines = mode === 'plus' ? (MP ? MP.get() : []) : null, amt = amtOf();
          if (!(amt > 0)) return a.toast('Écrivez le montant payé');
          if (amt > due) return a.toast('Le montant dépasse ce que vous lui devez (' + a.fmt(due) + ' F)');
          if (!lines) lines = [{ m: mode, a: amt }];
          if (window.SU_VERIF && window.SU_VERIF.gate(this, { lines: lines, acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', act: one || 'auto', to: s.name || '', what: 'Payer le fournisseur' })) return;
          /* Jamais de doublon : ce fournisseur a-t-il déjà reçu ce montant aujourd'hui ? (paiements notés à la même minute = un seul paiement) */
          var btn = this; if (a.dupGate && a.dupGate(btn, function () { var t0 = new Date(); t0.setHours(0, 0, 0, 0); var g = {}; (D.pay || []).forEach(function (x) { var t = a.toDate(x.at); if (x.supplierId !== s.id || !t || t < t0) return; var k = Math.floor(t.getTime() / 6e4); g[k] = (g[k] || 0) + Math.round(+x.amount || 0); }); return Promise.resolve(Object.keys(g).filter(function (k) { return g[k] === amt; }).map(function (k) { return a.fmt(amt) + ' F déjà payés aujourd\'hui à ' + (s.name || 'ce fournisseur') + ' à ' + new Date(k * 6e4).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }); })); }, 'Ce paiement')) return;
          var b = a.db.batch(), acct = window.SU_ACCT ? window.SU_ACCT.read(el) : '', lefts = open.map(function (p) { return Math.round(p.left); }), nos = [];
          /* Chaque moyen solde d'abord les achats les plus anciens, puis le moyen suivant continue où le précédent s'est arrêté : un vrai paiement par achat et par moyen. */
          lines.forEach(function (ln) { var left = ln.a; open.forEach(function (p, i) { if (left <= 0 || lefts[i] <= 0) return; var part = Math.min(left, lefts[i]); left -= part; lefts[i] -= part; if (nos.indexOf(p.no) < 0) nos.push(p.no);
            b.set(a.db.collection('supplierPayments').doc(), { purchaseId: p.id, purchaseNo: p.no, supplierId: s.id, supplierName: s.name || p.supplierName || '', act: actOfP(p), amount: part, mode: ln.m, acct: mix ? acOf(p) : acct, by: a.S.email, byName: a.myName(), at: a.TS() }); }); });
          btn.disabled = true;
          b.commit().then(function () { a.log('argent', a.myName() + ' a payé ' + a.fmt(amt) + ' F à ' + (s.name || 'un fournisseur') + ' (' + lines.map(function (l) { return PAY[l.m] + (lines.length > 1 ? ' ' + a.fmt(l.a) + ' F' : ''); }).join(' + ') + ') : ' + nos.join(', ')); close(); a.toast('Paiement enregistré : ' + nos.length + ' achat' + (nos.length > 1 ? 's' : '') + ' réglé' + (nos.length > 1 ? 's' : '')); FE.save(); })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  /* Le relevé : même PDF que celui d'un client (SU_DOCS.statement avec o.sup) : chaque achat à payer avec ses lignes, chaque paiement et ce qui reste. */
  function supItems(D, s) {
    var a = A(), PL = PAY;
    return supOpen(D, s.id).map(function (p) {
      var t = p.createdAt ? new Date(p.createdAt) : new Date(), its = OLDL[p.id] || p.items || [], lines = its.map(function (it) { var c = +it.px || +it.cost || 0; return [it.name + (it.code ? ' · ' + it.code : ''), a.qty(it.qty) + ' × ' + a.fmt(c), Math.round((+it.qty || 0) * c)]; });
      if (!OLDL[p.id] && p.flow === 2 && p.ship) lines.push(['Transport, douane, autres frais', '', Math.round(p.ship)]);
      if (!OLDL[p.id] && p.flow === 2 && p.discount) lines.push(['Remise du fournisseur', '', -Math.round(p.discount)]);
      if (p.tva > 0 && p.tvaHow === 'plus') lines.push(['TVA', '', Math.round(p.tva)]);
      if (p.avoir) lines.push(['Retour au fournisseur (avoir)', '', -Math.round(p.avoir)]);
      var dir = (D.pay || []).filter(function (x) { return x.purchaseId === p.id; }).sort(function (x, y) { return (a.toDate(x.at) || 0) - (a.toDate(y.at) || 0); });
      var pays = dir.map(function (x) { return [a.toDate(x.at) || new Date(), PL[x.mode] || x.mode || '', +x.amount || 0]; });
      var viaOrd = Math.round((p.paidSum || 0) - (p.oldPaid || 0) - dir.reduce(function (z, x) { return z + (+x.amount || 0); }, 0));
      if (viaOrd > 0 && p.order) { var op = (D.pay || []).filter(function (x) { return x.purchaseId === 'avance:' + s.id + ':' + p.order; }).map(function (x) { return a.toDate(x.at); }).filter(Boolean).sort(function (x, y) { return x - y; })[0]; pays.push([op || t, 'avec la commande ' + p.order, viaOrd]); }
      return { no: p.no, lab: 'Achat', date: t, days: Math.max(0, Math.floor((Date.now() - t) / 864e5)), legacy: !lines.length, lines: lines, total: Math.round((p.total || 0) - (p.avoir || 0)), paidBefore: p.oldPaid || 0, pays: pays, left: Math.round(p.left) };
    });
  }
  function supStatement(D, s) {
    var open = supOpen(D, s.id), co = open.length && open.every(function (p) { var k = actOfP(p); return k === 'agro' || k === 'suns'; }) ? 'SUNUS' : 'SA';
    return Promise.all(open.map(oldFetch)).then(function () { return window.SU_DOCS.statement({ sup: true, client: { name: s.name || 'Fournisseur', phone: s.phone || '', vehicle: s.note || '' }, items: supItems(D, s), company: co, credit: Math.round(s.oldCredit || 0) }); });
  }
  function supStRun(D, s, b, how) {
    var a = A(), DOC = window.SU_DOCS; if (!DOC) return a.toast('Mettez le logiciel à jour');
    var due = supDue(D, s), name = s.name || 'Fournisseur', fname = 'Releve-fournisseur-' + name.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 30), phone = String(s.phone || '').replace(/\D/g, '');
    var msg = 'Bonjour ' + name + ', voici le relevé de nos achats chez vous au ' + a.cap(a.D_DAY.format(new Date())) + ' : il reste ' + a.fmt(due) + ' F à vous payer. Merci de votre confiance.\n' + ((window.SU_COMPANY || {}).name || 'Saloum Univers Services Groupe');
    if (how === 'view') { if (!window.SU_FIND || !window.SU_FIND.viewPdf) return a.toast('Mettez le logiciel à jour'); return window.SU_FIND.viewPdf(function () { return supStatement(D, s); }, fname + '.pdf', msg, phone); }
    if (how === 'pdf') return DOC.busy(b, function () { return supStatement(D, s).then(function (blob) { DOC.saveBlob(blob, fname + '.pdf'); }); });
    if (!(phone.length === 9 || phone.length >= 11)) return a.toast('Pas de numéro WhatsApp pour ce fournisseur : utilisez « PDF », ou ajoutez son numéro avec « Modifier ».');
    DOC.busy(b, function () { return supStatement(D, s).then(function (blob) { return DOC.share(blob, fname + '.pdf', msg, phone); }).then(function () { a.log('achat', a.myName() + ' a envoyé le relevé de compte au fournisseur ' + name + ' (' + a.fmt(due) + ' F)'); }); });
  }
  function returnSupplier(p) {
    var a = A(), esc = a.esc, back = {};
    (p.returns || []).forEach(function (r) { back[r.pid] = (back[r.pid] || 0) + r.qty; });
    a.sheet('<h2>Retour au fournisseur</h2><div class="small muted">' + esc(p.no) + ' · les articles sortent du stock et la dette baisse.</div>' +
      '<div class="card list">' + p.items.map(function (it, i) { var max = it.qty - (back[it.pid] || 0); return '<div class="item"><div class="grow">' + esc(it.name) + '<div class="small muted">reçu ' + a.qty(it.qty) + (back[it.pid] ? ' · déjà rendu ' + a.fmt(back[it.pid]) : '') + '</div></div><input class="input" style="width:80px" type="number" inputmode="decimal" step="any" min="0" max="' + max + '" value="0" data-i="' + i + '"' + (max > 0 ? '' : ' disabled') + '></div>'; }).join('') + '</div>' +
      '<label class="field"><span>Motif</span><select class="input" id="tW"><option>Article défectueux</option><option>Mauvaise référence</option><option>En trop</option><option>Autre</option></select></label>' +
      '<button class="btn full" id="tGo">Enregistrer le retour</button>',
      function (el, close) {
        el.querySelector('#tGo').onclick = function () {
          var why = el.querySelector('#tW').value, list = [];
          el.querySelectorAll('[data-i]').forEach(function (inp) { var it = p.items[+inp.dataset.i], n = parseFloat(String(inp.value).replace(',', '.')) || 0; if (n > 0 && n <= it.qty - (back[it.pid] || 0)) list.push(retLine(p, it, n, why)); });
          if (!list.length) return a.toast('Choisissez au moins un article');
          var amt = retSum(list), btn = this; btn.disabled = true;
          list.reduce(function (pr, r) { return pr.then(function () { return window.SU_STOCK.applyMove(r.pid, p.site, 'sortie', r.qty, 'Retour fournisseur ' + p.no + ' · ' + why, p.no); }); }, Promise.resolve())
            .then(function () { return a.db.collection('purchases').doc(p.id).update({ returns: firebase.firestore.FieldValue.arrayUnion.apply(null, list), avoir: (p.avoir || 0) + amt }); })
            .then(function () { a.log('achat', a.myName() + ' : retour au fournisseur sur ' + p.no + ' · ' + a.fmt(amt) + ' F (' + why + ')'); close(); a.toast('Retour enregistré'); })
            .catch(function (e) { btn.disabled = false; a.toast(e && e.message === 'NEG' ? 'Stock insuffisant pour ce retour' : 'Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }


  // ---------- À commander : liste préparée toute seule d'après les ventes et le stock ----------
  function viewReorder() {
    var a = A(), esc = a.esc, S = window.SU_STOCK, SITES = S && S.SITES.length ? S.SITES : ['Principal'];
    a.shell('achats', '<div class="stack"><a href="#/achats" class="small">‹ Achats</a><div class="head"><div><h1>À commander</h1><div class="muted">Préparé tout seul : produits sous le seuil d\'alerte ou qui vont manquer, d\'après les ventes des 30 derniers jours.</div></div>' + (a.S.owner && S && S.addSheet ? '<button class="btn" id="rNew">Nouveau produit</button>' : '') + '</div>' +
      '<div id="rCc"></div><div id="rFx"></div><div id="rFb"></div><div id="rL"><div class="card"><div class="empty">Calcul…</div></div></div></div>');
    /* Fiches à compléter ici aussi : le filtre cache seulement les lignes, la commande garde toutes ses lignes. */
    var rAll = [], FX = S && S.fixKit ? S.fixKit(function () { rFix(); }) : null, rFix = function () {
      if (!FX) return; var vis = {}; FX.apply(rAll).forEach(function (p) { vis[p.id] = 1; });
      document.getElementById('rFb').innerHTML = FX.banner() + (FX.on === 'dbl' ? FX.grps.map(function (g, i) { return FX.head(g.items[0]); }).join('') : '');
      [].forEach.call(document.querySelectorAll('#rL [data-pid]'), function (it) { it.hidden = !!FX.on && !vis[it.dataset.pid]; });
    };
    if (FX) { document.getElementById('rFx').innerHTML = FX.bar(); FX.wire(document.getElementById('rFb')); }
    var since = firebase.firestore.Timestamp.fromMillis(Date.now() - 30 * 86400000), sold = {}, last = {}, D = null, prods = null, cost = {};
    /* Demandées par des clients (v1030) : à commander en premier. */
    if (window.SU_CCLI) window.SU_CCLI.watch(document.getElementById('rCc'), function () { var bx = document.getElementById('rCc'), W = window.SU_CCLI.wanted(), k = Object.keys(W); if (bx) bx.innerHTML = k.length ? '<div class="note warn"><div><b>' + plural(k.length, 'pièce') + ' demandée' + (k.length > 1 ? 's' : '') + ' par des clients</b>, pas encore commandée' + (k.length > 1 ? 's' : '') + '. <a href="' + window.SU_CCLI.URL + '">Voir les commandes clients ›</a></div></div>' : ''; });
    var rn = document.getElementById('rNew'); if (rn) rn.onclick = function () { S.addSheet({ done: function (np) { a.toast('« ' + np.name + ' » est créé : il est connu partout'); } }); };
    var drawn = false, ready, gate0 = function () {
      if (!D || !prods || drawn) return; drawn = true;
      D.pur.forEach(function (p) { if (p.status === 'annulee') return; (p.items || []).forEach(function (it) { if (!last[it.pid] || (last[it.pid].at || 0) < (p.createdAt || 0)) last[it.pid] = { sup: p.supplierId, supName: p.supplierName, cost: it.cost, at: p.createdAt }; }); });
      var groups = {};
      prods.forEach(function (p) {
        if (p.cat === 'transport' || p.own) return; /* notre production ne se commande pas */
        var q = S.qtyAt(p, 'Tous les lieux'); if (q === null) return;
        var al = typeof p.alertAt === 'number' ? p.alertAt : (window.SU_DEFAULT_ALERT || 0), v = Math.round((sold[p.id] || 0) * 100) / 100;
        if (!(q <= al || (v > 0 && q < v / 2))) return;
        if (!v && !window.SU_IS_RECENT(p)) return; /* pas vendue depuis 6 mois : pas à commander */
        var want = Math.max(1, Math.ceil(Math.max(al * 2, v) - q)), L = last[p.id] || {}, k = L.sup || '';
        (groups[k] = groups[k] || []).push({ p: p, q: q, v: v, want: want, cost: L.cost || cost[p.id] || 0 });
      });
      var keys = Object.keys(groups).sort(function (x, y) { return (x ? 0 : 1) - (y ? 0 : 1) || groups[y].length - groups[x].length; });
      rAll = []; Object.keys(groups).forEach(function (k) { groups[k].forEach(function (x) { rAll.push(x.p); }); });
      var el = document.getElementById('rL'); if (!el) return;
      if (!keys.length) { el.innerHTML = '<div class="card"><div class="empty">Rien à commander pour le moment : le stock suit les ventes.</div></div>'; return; }
      el.innerHTML = keys.map(function (k) {
        var sup = D.sup[k], list = groups[k].sort(function (x, y) { return x.q - y.q; });
        return '<div class="card" data-g="' + esc(k) + '"><div class="card-h"><span>' + (sup ? esc(sup.name) : 'Sans fournisseur habituel') + ' <span class="muted small">' + list.length + ' produit' + (list.length > 1 ? 's' : '') + '</span></span>' +
          (sup && sup.phone ? '<button class="btn sm wa" data-wa="' + esc(k) + '">Envoyer au fournisseur</button>' : '') + '</div>' +
          (sup ? '' : '<div class="item"><label class="field grow" style="margin:0"><span class="small muted">Fournisseur pour cette commande</span><select class="input" data-sel="1"><option value="">— Choisir —</option>' + Object.keys(D.sup).map(function (id) { return '<option value="' + esc(id) + '">' + esc(D.sup[id].name) + '</option>'; }).join('') + '</select></label></div>') +
          '<div class="list">' + list.map(function (x) {
            return '<div class="item" data-pid="' + esc(x.p.id) + '"><div class="grow"><div class="ellipsis"><b>' + esc(x.p.name) + '</b></div><div class="small muted">' + (x.p.ref ? esc(x.p.ref) + ' · ' : '') + 'en stock ' + a.fmt(x.q) + ' · vendu 30 j : ' + a.fmt(x.v) + '</div></div>' +
              '<input class="input" style="width:70px" type="number" min="0" inputmode="decimal" value="' + x.want + '" data-q="' + esc(x.p.id) + '" aria-label="Quantité à commander">' +
              '<input class="input" style="width:96px" type="number" min="0" inputmode="numeric" value="' + (x.cost || '') + '" placeholder="Prix (facultatif)" data-c="' + esc(x.p.id) + '" aria-label="Prix d\'achat"></div>';
          }).join('') + '</div><div class="item" style="justify-content:flex-end">' + (canBuy() ? '<button class="btn sm" data-mk="' + esc(k) + '">Créer la commande</button>' : '') + '</div></div>';
      }).join('');
      rFix();
      var lines = function (card) {
        var out = []; card.querySelectorAll('[data-q]').forEach(function (i) { var id = i.dataset.q, n = parseFloat(String(i.value).replace(',', '.')) || 0, c = +card.querySelector('[data-c="' + id + '"]').value || 0, p = prods.filter(function (x) { return x.id === id; })[0]; if (n > 0 && p) out.push({ pid: id, name: p.name, cat: p.cat || '', qty: n, cost: c, ref: p.ref || '' }); });
        return out;
      };
      el.querySelectorAll('[data-wa]').forEach(function (b) { b.onclick = function () {
        var card = b.closest('[data-g]'), sup = D.sup[b.dataset.wa], l = lines(card), C = window.SU_COMPANY || {};
        if (!l.length) return a.toast('Mettez au moins une quantité');
        var t = 'Bonjour ' + sup.name + ',\nNous souhaitons commander :\n' + l.map(function (x) { return '• ' + a.qty(x.qty) + ' × ' + x.name + (x.ref ? ' (' + x.ref + ')' : ''); }).join('\n') + '\nMerci de nous confirmer les prix et le délai.\n' + (C.name || '');
        var d = String(sup.phone).replace(/\D/g, ''); if (d.length === 9) d = '221' + d;
        window.SU_SUPPLIER = true; window.open('https://wa.me/' + d + '?text=' + encodeURIComponent(t), '_blank');
      }; });
      el.querySelectorAll('[data-mk]').forEach(function (b) { b.onclick = function () {
        var card = b.closest('[data-g]'), k = b.dataset.mk, sel = card.querySelector('[data-sel]'), supId = k || (sel && sel.value), l = lines(card);
        if (!supId) return a.toast('Choisissez le fournisseur');
        if (!l.length) return a.toast('Mettez au moins une quantité');
        b.disabled = true;
        var sup = D.sup[supId];
        nextNo('A', 'achats-' + new Date().getFullYear()).then(function (no) {
          var o = { no: no, site: SITES[0], createdAt: Date.now(), by: a.S.email, byName: a.myName(), items: l.map(function (x) { return { pid: x.pid, name: x.name, ref: x.ref || '', cat: x.cat, qty: x.qty, got: 0, bil: 0, cost: Math.max(0, Math.round(x.cost || 0)) }; }), ship: 0, discount: 0, invoiceRef: '', fromReorder: true }; if (window.SU_CCLI) window.SU_CCLI.attach(o.items);
          return saveOrd(supId, no, o, sup.name || '').then(function () { a.log('achat', a.myName() + ' a créé la commande ' + no + ' chez ' + sup.name + ' depuis « À commander » · ' + plural(l.length, 'produit')); location.hash = '#/achats/c/' + encodeURIComponent(supId) + '/' + encodeURIComponent(no); });
        }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
      }; });
    };
    /* Rapide : les ventes des 30 jours sont gardées dans ce téléphone, jour par jour. On ne demande au serveur
       que les mouvements arrivés depuis la dernière fois (au lieu de tout recharger à chaque visite). */
    ready = gate0;
    var SK = 'su_sold30', M30 = 30 * 86400000, C = null;
    try { C = JSON.parse(localStorage.getItem(SK) || 'null'); } catch (e) {}
    if (!C || !(C.upto > Date.now() - M30) || C.v !== 1) C = { v: 1, upto: Date.now() - M30, days: {} };
    var dayOf = function (ms) { return new Date(ms).toISOString().slice(0, 10); };
    var sumSold = function () {
      var lim = dayOf(Date.now() - M30), tot = {};
      Object.keys(C.days).forEach(function (d) { if (d < lim) { delete C.days[d]; return; } var o = C.days[d]; Object.keys(o).forEach(function (pid) { tot[pid] = (tot[pid] || 0) + o[pid]; }); });
      sold = {}; Object.keys(tot).forEach(function (pid) { if (tot[pid] > 0) sold[pid] = tot[pid]; });
    };
    var movesOk = false, fresh = C.upto > Date.now() - M30 + 1000 && Object.keys(C.days).length > 0;
    if (fresh) { sumSold(); movesOk = true; }
    else { var e0 = document.querySelector('#rL .empty'); if (e0) e0.textContent = 'Calcul… La première fois sur ce téléphone, cela prend quelques secondes ; ensuite c\'est presque immédiat.'; }
    var privOk = false, gate = ready; ready = function () { if (movesOk && privOk) gate(); };
    a.db.collection('stockMoves').where('at', '>', firebase.firestore.Timestamp.fromMillis(C.upto)).get().then(function (q) {
      var mx = C.upto;
      q.forEach(function (d) {
        var m = d.data(), t = m.at && m.at.toMillis ? m.at.toMillis() : 0; if (!t) return; if (t > mx) mx = t;
        var k = dayOf(t), o = C.days[k] = C.days[k] || {};
        if ((m.type === 'vente' || m.type === 'sortie') && m.delta < 0) o[m.productId] = (o[m.productId] || 0) - m.delta;
        if (m.type === 'retour' && m.delta > 0) o[m.productId] = (o[m.productId] || 0) - m.delta;
      });
      C.upto = mx; sumSold(); try { localStorage.setItem(SK, JSON.stringify(C)); } catch (e) {}
    }).catch(function () {}).then(function () { var was = movesOk; movesOk = true; if (!was) ready(); });
    if (window.SU_STOCK && SU_STOCK.watchProducts) SU_STOCK.watchProducts(function (l) { prods = l || []; ready(); });
    SU_DATA.priv.get().then(function (q) { q.forEach(function (d) { cost[d.id] = d.data().cost || 0; }); }).catch(function () {}).then(function () { privOk = true; ready(); });
    watchPurchases(function (d) { D = d; ready(); });
  }

  // ---------- Nouvel achat, comme « Nouvelle vente » (demande du propriétaire, 05/12/2026) ----------
  /* UNE SEULE FAÇON D'ACHETER. On choisit le fournisseur, les produits arrivent dans l'ordre des alertes (rupture, sous le seuil,
     bientôt en manque, puis les autres), on cherche par nom ou référence, on ajoute et on retire librement, tout se calcule tout seul.
     Un seul choix pour toute la commande : « Avec les prix actuels » (le dernier prix d'achat de chaque produit) ou « Sans prix »
     (c'est le fournisseur qui les donne ensuite). Dans les deux cas elle reste toujours modifiable.
     1. Commande : gardée sur la fiche du fournisseur (suppliers/<id>.orders.<numéro>), modifiable à tout moment, elle ne compte dans aucun chiffre.
     2. Réception : en une ou plusieurs fois, le stock monte. On trie encore : produit en rupture chez le fournisseur, produit remplacé,
        quantité reçue corrigée (une partie repart : le stock suit).
     3. Validation : ce qui est reçu, avec ses prix, devient un achat normal (purchases, statut « recue ») : dette, tableau de bord, comptabilité.
        Un achat validé ne se modifie plus (règles de la base) : retour au fournisseur (avoir), ou le gérant l'annule pour le refaire (reopenBuy).
     Ligne d'une commande : qty (commandé), got (reçu), bil (déjà passé en achat), cost (prix du fournisseur, 0 tant qu'il n'est pas connu). */
  var ALLS = 'Tous les lieux', BUY = { sid: '', cart: [], site: '' }, SEND = '', VALID = '', RET = '', XC = '', OLDP = {};
  function nrm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function num(v) { return parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')) || 0; }
  function r3(n) { return Math.round(n * 1000) / 1000; }
  function qf(n) { n = r3(+n || 0); return n === Math.round(n) ? A().fmt(n) : String(n).replace('.', ','); } /* une quantité : 12, ou 2,5 pour des kilos */
  function plural(n, w) { return qf(n) + ' ' + w + (n > 1 ? 's' : ''); }
  /* Le stock d'un produit au moment de commander (demande de Mandiaye, 17/12/2026 : « affiche la valeur du stock quand on commande ») :
     la quantité en stock (tous les lieux) et sa valeur au prix d'achat, le même prix que « Valeur du stock » du tableau de bord (productsPrivate.cost).
     Rend { q, v, t, out } : q = quantité (null = pas compté), v = valeur (0 = prix d'achat inconnu), t = le texte, out = en rupture. */
  function stkOf(p, site) {
    var S = window.SU_STOCK, a = A(); if (!p || !S || p.unit === 'service') return null;
    var q = S.qtyAt(p, ALLS), c = canBuy() && S.costOf ? S.costOf(p.id) : 0, v = q > 0 && c > 0 ? Math.round(q * c) : 0, qs = site ? S.qtyAt(p, site) : null;
    if (q === null) return { q: null, v: 0, t: 'Stock non compté', out: false };
    if (q <= 0) return { q: 0, v: 0, t: p.own ? (S.cropT ? S.cropT(p) : 'En récolte') : 'En rupture : 0 en stock', out: !p.own };
    return { q: q, v: v, out: false, t: 'En stock : ' + qf(q) + (S.unitN ? ' ' + S.unitN(p, q) : '') + (site && qs !== null && qs !== q ? ' (' + qf(qs) + ' à ' + site + ')' : '') + (canBuy() ? (v ? ' · valeur ' + a.fmt(v) + ' F' : ' · pas de prix d\'achat') : '') };
  }
  /* Page d'une commande : le stock de chaque ligne et, en haut, le stock de tous ces produits (pièces et valeur au prix d'achat). */
  function stkPaint(el, o, prods) {
    if (!el || !o || !document.body.contains(el)) return; var a = A(), by = {}, n = 0, tq = 0, tv = 0, nv = 0, out = 0;
    (prods || []).forEach(function (p) { by[p.id] = p; }); if (!(prods || []).length) return;
    (o.items || []).forEach(function (i, k) {
      var x = el.querySelector('[data-s="' + k + '"]'), r = stkOf(by[i.pid], o.site); if (!x) return;
      x.textContent = r ? '📦 ' + r.t : ''; x.classList.toggle('out', !!(r && r.out));
      if (!r || r.q === null) return; n++; if (r.out) out++; tq += r.q || 0; tv += r.v; if (r.q > 0 && !r.v) nv++;
    });
    var h = el.querySelector('#oStk'); if (!h || !n) return; h.hidden = false;
    h.innerHTML = '<b>📦 En stock aujourd\'hui, pour ces ' + plural(n, 'produit') + ' : ' + plural(r3(tq), 'pièce') + (canBuy() ? ' · valeur ' + a.fmt(tv) + ' F' : '') + '</b>' +
      '<div class="small">' + [canBuy() ? 'au prix d\'achat' : '', out ? out + ' en rupture' : '', nv && canBuy() ? nv + ' sans prix d\'achat (pas comptés dans la valeur)' : ''].filter(Boolean).join(' · ') + '</div>'
    /* Tout le stock du magasin (demande de Mandiaye, 17/12/2026, « sur la page de commande oui ») : le même chiffre que « Valeur du stock » du tableau de bord (SU_STOCKVAL). */
    var S = window.SU_STOCK, V = canBuy() && S && S.stockValue ? S.stockValue() : null, Vs = V && o.site && S.stockValue ? S.stockValue(o.site) : null;
    if (V && V.c > 0) h.innerHTML += '<div class="ach-stv">🏬 Valeur de tout le stock : <b>' + a.fmt(Math.round(V.c)) + ' F</b> au prix d\'achat, tous les lieux' + (Vs && Vs.c > 0 && Math.round(Vs.c) !== Math.round(V.c) ? ' · dont ' + a.esc(o.site) + ' : <b>' + a.fmt(Math.round(Vs.c)) + ' F</b>' : '') + '<div class="small">Le même chiffre que « Valeur du stock » du tableau de bord.</div></div>';
  }
  function waNum(p) { var d = String(p || '').replace(/\D/g, ''); if (d.length === 9) d = '221' + d; return d.length >= 11 ? d : ''; }
  function sitesL() { var S = window.SU_STOCK; return S && S.SITES.length ? S.SITES : ['Principal']; }
  function ordList(D, all) { var l = []; Object.keys(D ? D.sup : {}).forEach(function (sid) { var m = D.sup[sid].orders || {}; Object.keys(m).forEach(function (oid) { var o = m[oid]; if (o && (all || !o.closed)) l.push({ sid: sid, oid: oid, o: o, sup: D.sup[sid] }); }); }); return l.sort(function (x, y) { return (y.o.createdAt || 0) - (x.o.createdAt || 0); }); }
  function ordOf(D, sid, oid) { var s = D && D.sup[sid]; return s && s.orders && s.orders[oid] ? JSON.parse(JSON.stringify(s.orders[oid])) : null; }
  function ordSt(o) { var it = o.items || [], s = { rest: 0, wait: 0, got: 0, noP: 0, n: it.length, pcs: 0 }; it.forEach(function (i) { s.rest += Math.max(0, (i.qty || 0) - (i.got || 0)); s.wait += Math.max(0, (i.got || 0) - (i.bil || 0)); s.got += i.got || 0; s.pcs += i.qty || 0; if (!(i.cost > 0)) s.noP++; }); s.rest = r3(s.rest); s.wait = r3(s.wait); s.got = r3(s.got); s.pcs = r3(s.pcs); return s; }
  function ordDone(o) { return (o.items || []).every(function (i) { return (i.got || 0) >= (i.qty || 0) && (i.bil || 0) >= (i.got || 0); }); }
  function ordBadges(o) { var s = ordSt(o); if (o.cancelled) return '<span class="badge grey">annulée</span>'; if (o.closed) return '<span class="badge grey">terminée</span>'; return (s.rest > 0 ? '<span class="badge warn">' + (s.got > 0 ? 'reçu en partie' : 'à recevoir') + '</span>' : '') + (ordReady(o) ? '<span class="badge out">à valider</span>' : s.wait > 0 || s.noP ? '<span class="badge out">prix à mettre</span>' : ''); }
  /* Où en est une commande : pas encore traitée (ni envoyée ni reçue), en cours (envoyée, ou reçue en partie), reçue (tout est arrivé), annulée. */
  function ordState(o) { var s = ordSt(o); return o.cancelled ? 'annulee' : o.closed || (s.rest <= 0 && s.got > 0) ? 'recue' : o.sentAt || s.got > 0 ? 'encours' : 'nouvelle'; }
  function ordAmt(o) { return (o.items || []).reduce(function (t, i) { return t + Math.round((i.qty || 0) * (i.cost || 0)); }, 0); }
  /* Le bon de commande part du numéro de l'entreprise, dans le logiciel, pour tout le monde (Sénégal ou étranger, avec l'indicatif du pays). */
  function supIn(sup) { var d = String((sup || {}).phone || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1'); return /^\d{10,15}$/.test(d) ? d : ''; }
  function markSent(D, sid, oid) { var o = ordOf(D, sid, oid); if (!o || o.sentAt || o.closed) return Promise.resolve(); o.sentAt = Date.now(); o.sentBy = A().S.email; return saveOrd(sid, oid, o).catch(function () {}); }
  function ordSend(D, sid, oid, btn) {
    var a = A(), o = ordOf(D, sid, oid), sup = (D && D.sup[sid]) || {}, tel = supIn(sup); if (!o) return;
    if (tel && a.notifyClient && window.SU_DOCS) { var lab = btn.textContent; btn.disabled = true; btn.textContent = 'Envoi du bon de commande…';
      return ordPdf(o, sup).then(function (pdf) { return a.notifyClient({ phone: tel, name: sup.name || '', title: 'Bon de commande ' + (o.no || oid) }, pdf); })
        .then(function () { a.log('achat', a.myName() + ' a envoyé le bon de commande ' + (o.no || oid) + ' à ' + (sup.name || '') + ', depuis le logiciel'); return markSent(D, sid, oid); })
        .catch(function () {}).then(function () { btn.disabled = false; btn.textContent = lab; }); }
    a.toast('Ce fournisseur n\'a pas de numéro WhatsApp valable : ajoutez-le sur sa fiche (avec l\'indicatif du pays), ou touchez « Partager »');
  }
  /* Une pièce commandée pour un client (`cli` sur la ligne) : sa commande suit toute seule (en route, arrivée, retirée ; js/pourclient.js, v1030). */
  function saveOrd(sid, oid, o, sup) { var up = {}; o.upAt = Date.now(); o.upBy = A().S.email; up['orders.' + oid] = o; return A().db.collection('suppliers').doc(sid).update(up).then(function (r) { if (window.SU_CCLI) window.SU_CCLI.sync(sid, oid, o, sup); return r; }); }
  function cliLine(i) { var t = window.SU_CCLI && window.SU_CCLI.forTxt(i); return t ? '<div class="small" style="color:var(--vert);font-weight:700">' + A().esc(t) + '</div>' : ''; }
  function ordRows(D, f, only) {
    var a = A(), esc = a.esc;
    return ordList(D).filter(function (x) { var s = ordSt(x.o); if (only && x.sid !== only) return false; return f === 'tous' || f === 'ouverts' || (f === 'commandee' && s.rest > 0) || (f === 'prix' && (s.wait > 0 || s.noP > 0)); }).map(function (x) {
      var s = ordSt(x.o);
      return '<a class="item" href="#/achats/c/' + encodeURIComponent(x.sid) + '/' + encodeURIComponent(x.oid) + '"><div class="grow"><b>' + esc(x.o.no || x.oid) + '</b> · ' + esc(x.sup.name || 'Fournisseur') + '<div class="small muted">Commande · ' + plural(s.n, 'produit') + ' · ' + plural(s.pcs, 'pièce') + (x.o.createdAt ? ' · ' + esc(a.cap(a.D_DAY.format(new Date(x.o.createdAt)))) : '') + '</div><div class="row ach-bd">' + ordBadges(x.o) + '</div></div></a>';
    }).join('');
  }
  function ordKpi(D) {
    var l = ordList(D), rest = 0, wait = 0, ok = 0; l.forEach(function (x) { var s = ordSt(x.o); if (s.rest > 0) rest++; if (s.wait > 0) { wait++; if (ordReady(x.o)) ok++; } });
    return (l.length ? '<div class="card kpi"><div class="t">Commandes en cours</div><div class="v">' + l.length + '</div><div class="small muted">' + rest + ' à recevoir</div></div>' : '') +
      (wait ? '<div class="card kpi"><div class="t">Reçu, pas encore en achat</div><div class="v warn">' + wait + '</div><div class="small muted">' + ok + ' à valider · ' + (wait - ok) + ' prix à mettre</div></div>' : '');
  }
  /* Ce qui est déjà commandé et pas encore arrivé, par produit (commandes sans prix + achats « à recevoir »). */
  function onOrderMap(D, skip) { var m = {}; ordList(D).forEach(function (x) { if (skip && x.oid === skip) return; (x.o.items || []).forEach(function (i) { var r = (i.qty || 0) - (i.got || 0); if (i.pid && r > 0) m[i.pid] = (m[i.pid] || 0) + r; }); }); (D ? D.pur : []).forEach(function (p) { if (p.status === 'commandee') (p.items || []).forEach(function (i) { if (i.pid) m[i.pid] = (m[i.pid] || 0) + (i.qty || 0); }); }); return m; }
  /* Dernier prix de chaque produit chez ce fournisseur (d'après ses achats). */
  function lastPriceMap(D, sid) { var m = {}; (D ? D.pur : []).forEach(function (p) { if (p.status === 'annulee' || p.supplierId !== sid) return; (p.items || []).forEach(function (i) { if (i.pid && i.cost > 0 && (!m[i.pid] || m[i.pid].at < (p.createdAt || 0))) m[i.pid] = { cost: i.cost, at: p.createdAt || 0 }; }); }); return m; }
  function supPids(D, sid) { var m = {}, s = D && D.sup[sid]; (D ? D.pur : []).forEach(function (p) { if (p.supplierId === sid && p.status !== 'annulee') (p.items || []).forEach(function (i) { if (i.pid) m[i.pid] = 1; }); }); Object.keys((s && s.orders) || {}).forEach(function (k) { ((s.orders[k] || {}).items || []).forEach(function (i) { if (i.pid) m[i.pid] = 1; }); }); return m; }
  /* « Ses produits » : les achats repris de l'ancien logiciel ne sont pas reliés aux produits ; on les relie par la référence. */
  function oldPids(D, sid, prods) {
    if (OLDP[sid]) return Promise.resolve(OLDP[sid]);
    if (!window.SU_OLD || !D || !prods || !prods.length) return Promise.resolve({}); /* produits pas encore chargés : on réessaiera, sans rien retenir */
    var refs = {}, months = {}, ym = function (t) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(t)).slice(0, 7); };
    D.pur.forEach(function (p) { if (p.supplierId !== sid || !p.legacy || !p.createdAt) return; refs[String(p.no || '').replace('↩', '')] = 1; months[ym(p.createdAt)] = 1; months[ym(p.createdAt - 20 * 86400000)] = 1; });
    var ms = Object.keys(months).sort().reverse().slice(0, 14); if (!ms.length) return Promise.resolve(OLDP[sid] = {});
    var byRef = {}; (prods || []).forEach(function (p) { if (p.ref) byRef[String(p.ref).trim().toUpperCase()] = p.id; byRef[String(p.id || '').replace(/^sa-/, '').split(' ')[0].trim().toUpperCase()] = p.id; });
    return Promise.all(ms.map(function (m) { return window.SU_OLD.month('purchases', m); })).then(function (ls) {
      var out = {}; ls.forEach(function (l) { (l || []).forEach(function (r) { if (!refs[r.Ref]) return; (r.L || []).forEach(function (x) { var id = byRef[String(x.code || '').trim().toUpperCase()]; if (id) out[id] = 1; }); }); });
      OLDP[sid] = out; return out;
    }).catch(function () { return {}; });
  }
  /* Ventes des 30 derniers jours par produit : la même copie gardée dans l'appareil que la page « À commander » (su_sold30). */
  function sold30(done) {
    var a = A(), SK = 'su_sold30', M30 = 30 * 86400000, C = null;
    try { C = JSON.parse(localStorage.getItem(SK) || 'null'); } catch (e) {}
    if (!C || !(C.upto > Date.now() - M30) || C.v !== 1) C = { v: 1, upto: Date.now() - M30, days: {} };
    var dayOf = function (ms) { return new Date(ms).toISOString().slice(0, 10); };
    var sum = function () { var lim = dayOf(Date.now() - M30), tot = {}, out = {}; Object.keys(C.days).forEach(function (d) { if (d < lim) { delete C.days[d]; return; } var o = C.days[d]; Object.keys(o).forEach(function (pid) { tot[pid] = (tot[pid] || 0) + o[pid]; }); }); Object.keys(tot).forEach(function (pid) { if (tot[pid] > 0) out[pid] = tot[pid]; }); return out; };
    if (Object.keys(C.days).length) done(sum());
    a.db.collection('stockMoves').where('at', '>', firebase.firestore.Timestamp.fromMillis(C.upto)).get().then(function (q) {
      var mx = C.upto;
      q.forEach(function (d) { var m = d.data(), t = m.at && m.at.toMillis ? m.at.toMillis() : 0; if (!t) return; if (t > mx) mx = t; var k = dayOf(t), o = C.days[k] = C.days[k] || {}; if ((m.type === 'vente' || m.type === 'sortie') && m.delta < 0) o[m.productId] = (o[m.productId] || 0) - m.delta; if (m.type === 'retour' && m.delta > 0) o[m.productId] = (o[m.productId] || 0) - m.delta; });
      C.upto = mx; try { localStorage.setItem(SK, JSON.stringify(C)); } catch (e) {}
      done(sum());
    }).catch(function () { done(sum()); });
  }
  /* Chaque produit avec son état : rupture, sous le seuil, bientôt en manque (d'après les ventes), ancien (plus vendu depuis 6 mois), ou normal.
     Quantité conseillée = ce qu'il faut pour tenir le délai du fournisseur + 30 jours (ou deux fois le seuil), moins le stock et ce qui est déjà commandé. */
  function buyRows(prods, sold, ord, delay) {
    var S = window.SU_STOCK, out = [];
    var CW = window.SU_CCLI ? window.SU_CCLI.wanted() : {}; /* pièces demandées par des clients, pas encore commandées (v1030) : toujours en tête */
    (prods || []).forEach(function (p) {
      if (p.cat === 'transport' || p.unit === 'service' || p.own) return; /* notre production (fruits, légumes…) ne s'achète pas */
      var q = S.qtyAt(p, ALLS), al = typeof p.alertAt === 'number' ? p.alertAt : (window.SU_DEFAULT_ALERT || 0), v = Math.round((sold[p.id] || 0) * 100) / 100, o = ord[p.id] || 0;
      var rec = v > 0 || !window.SU_IS_RECENT || window.SU_IS_RECENT(p), g = 'ok';
      if (q !== null) { if (q <= 0 && rec) g = 'rupt'; else if (q <= al && rec) g = 'low'; else if (v > 0 && q < v / 2) g = 'soon'; else if (q <= al) g = 'old'; }
      var need = q === null ? 0 : Math.max(al * 2, v * (30 + (delay || 0)) / 30) - q - o;
      var cw = CW[p.id], w0 = g === 'ok' || g === 'old' ? 0 : Math.max(0, Math.ceil(need)); if (cw && cw.n > 0) { g = 'cli'; w0 = Math.max(w0, Math.ceil(cw.n)); }
      out.push({ p: p, q: q, al: al, v: v, ord: o, g: g, want: w0, cw: g === 'cli' ? cw : null });
    });
    return out;
  }
  var BG = [['cli', 'Demandés par un client', '#1f5a22'], ['rupt', 'En rupture', '#b4491f'], ['low', 'Sous le seuil', '#d5312b'], ['soon', 'Bientôt en manque', '#d5312b'], ['ok', 'Les autres produits', '#6dbb4f'], ['old', 'Anciens produits (plus vendus depuis 6 mois)', '#9aa096']];
  function ordMsg(o, sup) { var a = A(), C = window.SU_COMPANY || {}; return 'Bonjour ' + (sup.name || '') + ',\nCommande ' + (o.no || '') + ' :\n' + (o.items || []).map(function (x) { return '• ' + qf(x.qty) + ' × ' + x.name + (x.ref ? ' (' + x.ref + ')' : ''); }).join('\n') + '\nMerci de nous donner vos prix et votre délai de livraison.\n' + (C.name || ''); }
  function ordWa(o, sup) { var d = waNum(sup.phone); if (!d) return A().toast('Ce fournisseur n\'a pas de numéro : ajoutez-le sur sa fiche'); window.SU_SUPPLIER = true; window.open('https://wa.me/' + d + '?text=' + encodeURIComponent(ordMsg(o, sup)), '_blank'); }
  /* Bon de commande en PDF : les produits, les références et les quantités, sans prix. */
  function ordPdf(o, sup) {
    var a = A(), st = ordSt(o);
    return window.SU_DOCS.report({ title: 'BON DE COMMANDE', no: o.no || '', name: 'Bon de commande' + (o.no ? ' ' + o.no : ''),
      period: 'Fournisseur : ' + (sup.name || '') + (sup.phone ? ' · ' + sup.phone : '') + ' · ' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar' }).format(new Date(o.createdAt || Date.now())) + (o.site ? ' · Livré à : ' + o.site : ''),
      kpis: [['Produits', String(st.n)], ['Pièces', qf(st.pcs)], ['Prix', 'à nous donner']], head: ['Produit', 'Référence', 'Quantité'], rows: (o.items || []).map(function (i) { return [i.name, i.ref || '', qf(i.qty)]; }) });
  }

  function buySheet(D, opt) {
    opt = opt || {};
    var a = A(), esc = a.esc, S = window.SU_STOCK, sites = sitesL(), ed = opt.edit || null;
    if (!D) return a.toast('Un instant, la liste charge…');
    var cur = ed ? { sid: ed.sid, cart: [], site: '' } : BUY, st = { q: '', f: 'alerte', shown: 60, sq: '' }, prods = [], sold = {}, rows = [], byId = {}, mine = {}, bpf = null, tq = 0;
    if (opt.sid && !ed) cur.sid = opt.sid;
    if (!ed && cur.sid && !D.sup[cur.sid]) cur.sid = '';
    if (ed) { var o0 = ordOf(D, ed.sid, ed.oid) || { items: [] }; cur.cart = (o0.items || []).map(function (i) { return { pid: i.pid, name: i.name, ref: i.ref || '', cat: i.cat || '', qty: i.qty || 0, got: i.got || 0, bil: i.bil || 0, cost: i.cost || 0, q0: i.q0, cli: i.cli }; }); cur.site = o0.site || ''; }
    if (!cur.site || sites.indexOf(cur.site) < 0) cur.site = sites[0];
    if (ed) cur.px = cur.cart.some(function (l) { return l.cost > 0; }) ? 'avec' : 'sans'; else if (cur.px !== 'avec') cur.px = 'sans';
    var FX = S.fixKit ? S.fixKit(function () { st.shown = 60; drawTiles(); }) : null, drawTiles = function () {};
    a.sheet('<h2>' + (ed ? 'Modifier la commande ' + esc(ed.oid) : 'Nouvel achat') + '</h2><div class="pos"><div class="pos-main stack">' +
      '<div class="card pad stack" style="gap:8px"><b>1. Le fournisseur *</b><div id="bSup"></div></div>' +
      '<div class="stack" id="bStep2" hidden><b>2. Les produits · dans l\'ordre des alertes</b>' +
      '<label class="search">' + a.I.search + '<input id="bq" type="search" autocomplete="off" placeholder="Nom ou référence du produit" aria-label="Chercher un produit"></label>' +
      '<div class="chips" data-liste="1" id="bF"></div>' + (FX ? FX.bar() : '') + '<div class="tiles as-list" id="bTiles"><div class="empty">Chargement des produits…</div></div><div id="bMore"></div></div></div>' +
      '<aside class="pos-cart card" id="bCart"></aside></div><div class="pos-bar" id="bBar" hidden></div>', function (el, close) {
      el.classList.add('pos-sheet'); el.parentNode.classList.add('pos-bg');
      var $ = function (id) { return el.querySelector('#' + id); }, alive = function () { return document.body.contains(el); };
      var inCart = function (pid) { return cur.cart.filter(function (x) { return x.pid === pid; })[0]; };
      var count = function () { return r3(cur.cart.reduce(function (t, l) { return t + (l.qty || 0); }, 0)); };
      /* Le prix actuel d'un produit : le dernier prix chez ce fournisseur, sinon le dernier prix d'achat connu. */
      var known = function (pid) { var lp = lastPriceMap(D, cur.sid)[pid]; return (lp && lp.cost) || (S.costOf ? S.costOf(pid) : 0) || 0; };
      var setPx = function (m) { cur.px = m; cur.cart.forEach(function (l) { if (m === 'sans') l.cost = 0; else if (!(l.cost > 0)) l.cost = known(l.pid); }); drawCart(); };
      var calc = function () { var s = D.sup[cur.sid] || {}; rows = buyRows(prods, sold, onOrderMap(D, ed && ed.oid), +s.delay || 0); byId = {}; rows.forEach(function (r) { byId[r.p.id] = r; }); mine = supPids(D, cur.sid); Object.keys(OLDP[cur.sid] || {}).forEach(function (k) { mine[k] = 1; }); };
      var supUse = function () { var n = {}; D.pur.forEach(function (p) { n[p.supplierId] = (n[p.supplierId] || 0) + 1; }); return n; };
      var drawSup = function () {
        var box = $('bSup'), s = D.sup[cur.sid]; if (!box) return;
        if (s) { box.innerHTML = '<div class="ach-sup"><span class="avatar">' + esc(String(s.name || '?').slice(0, 2).toUpperCase()) + '</span><div class="grow"><b>' + esc(s.name || '') + '</b><div class="small muted">' + esc([s.phone || 'pas de numéro', s.note || '', +s.delay ? 'livre en ' + s.delay + ' jour' + (+s.delay > 1 ? 's' : '') : ''].filter(Boolean).join(' · ')) + '</div></div>' + (ed ? '' : '<button type="button" class="btn sm ghost" id="bSupX">Changer</button>') + '</div>';
          var x = $('bSupX'); if (x) x.onclick = function () { cur.sid = ''; steps(); }; return; }
        if (!$('bSq')) { box.innerHTML = '<label class="search">' + a.I.search + '<input id="bSq" type="search" autocomplete="off" placeholder="Nom du fournisseur" aria-label="Chercher un fournisseur"></label><div class="list ach-supl" id="bSl"></div><button type="button" class="btn ghost sm" id="bSN">Nouveau fournisseur</button>';
          $('bSq').value = st.sq; $('bSq').oninput = function () { st.sq = this.value; drawSup(); };
          $('bSN').onclick = function () { supplierSheet(null, function (id, name) { if (!D.sup[id]) D.sup[id] = { id: id, name: name }; cur.sid = id; steps(); }); };
          $('bSl').onclick = function (e) { var b = e.target.closest('[data-s]'); if (!b) return; cur.sid = b.dataset.s; if (a.used) a.used('fournisseurs', cur.sid); steps(); }; }
        var q = nrm(st.sq), use = supUse(), l = Object.keys(D.sup).map(function (k) { return D.sup[k]; })
          .sort(function (x, y) { return (use[y.id] || 0) - (use[x.id] || 0) || String(x.name || '').localeCompare(String(y.name || ''), 'fr'); });
        l = window.SU_CHERCHE(l, q, { doc: function (x) { return { n: x.name, r: [x.phone], m: [x.note] }; } }); var pt = window.SU_CHERCHE.part($('bSl'), q, l, q ? 40 : 12, function () { drawSup(); });
        $('bSl').innerHTML = l.length ? pt.l.map(function (x) { return '<button type="button" class="item ach-row" data-s="' + esc(x.id) + '"><span class="avatar">' + esc(String(x.name || '?').slice(0, 2).toUpperCase()) + '</span><span class="grow"><b>' + esc(x.name || '') + '</b><span class="small muted" style="display:block">' + esc([x.phone || 'pas de numéro', use[x.id] ? plural(use[x.id], 'achat') : ''].filter(Boolean).join(' · ')) + '</span></span></button>'; }).join('') + pt.h : '<div class="empty">Aucun fournisseur à ce nom.</div>';
      };
      var tile = function (r) {
        var p = r.p, c = inCart(p.id), stt = r.q === null ? ['o', 'non compté'] : r.q <= 0 ? ['r', 'rupture'] : r.q <= r.al ? ['w', 'reste ' + qf(r.q)] : ['o', qf(r.q)];
        var cs = r.ord > 0 ? 'déjà commandé ' + qf(r.ord) : r.want > 0 ? 'conseillé ' + qf(r.want) : '';
        /* Une ligne horizontale par produit, comme Nouvelle vente (demande du propriétaire, 13/12/2026 : « toujours en horizontal comme dans caisse »). */
        var pl = window.SU_STOCK && window.SU_STOCK.placeTxt ? window.SU_STOCK.placeTxt(p) : '';
        return '<div class="tile card pl ach-t' + (c ? ' on' : '') + '" role="button" tabindex="0" data-id="' + esc(p.id) + '" aria-label="Choisir la quantité de ' + esc(p.name) + '">' + S.thumb(p, 38) +
          '<div class="pl-m"><div class="pl-n">' + esc(p.name) + '</div><div class="pl-d">' + (p.ref || p.refFrey ? '<span>' + (window.SU_STOCK && SU_STOCK.refHTML ? SU_STOCK.refHTML(p) : 'Réf. <b>' + esc(p.ref) + '</b>') + '</span>' : '') + (pl ? '<span>📍 ' + esc(pl) + '</span>' : '') + (cs ? '<span>' + esc(cs) + '</span>' : '') + (r.cw ? '<span style="color:var(--vert);font-weight:700">pour ' + esc(r.cw.who.join(', ')) + '</span>' : '') + '</div></div>' +
          '<div class="pl-p"><span class="ach-st ' + stt[0] + '">' + stt[1] + '</span></div>' + (FX ? FX.shot(p) : '') +
          '<button type="button" class="tile-add' + (c ? ' ach-n' : '') + '" data-add="' + esc(p.id) + '" aria-label="Ajouter ' + esc(p.name) + ' à la commande" title="Ajouter à la commande">' + (c ? qf(c.qty) : '+') + '</button></div>';
      };
      drawTiles = function () {
        var box = $('bTiles'); if (!box) return;
        var q = nrm(st.q), rank = {}, n = {}, html = '', last = '';
        BG.forEach(function (g, i) { rank[g[0]] = i; });
        var na = rows.filter(function (r) { return rank[r.g] < 4; }).length, ns = rows.filter(function (r) { return mine[r.p.id]; }).length;
        $('bF').innerHTML = [['alerte', 'En alerte · ' + na], ['siens', 'Ses produits · ' + ns], ['tout', 'Tout']].map(function (c) { return '<button type="button" class="chip' + (st.f === c[0] && !q ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('');
        var l = rows.filter(function (r) {
          var p = r.p;
          return !!q || st.f === 'tout' || (st.f === 'alerte' && rank[r.g] < 4) || (st.f === 'siens' && !!mine[p.id]);
        });
        /* En cherchant : le plus conforme à ce qui est écrit d'abord, sans les groupes d'alerte (v1004). */
        if (q) l = window.SU_CHERCHE(l, q, { get: function (r) { return r.p; }, f: bpf ? bpf.k() : 'tout', extra: function (p) { return [S.catOf(p.cat).label]; } });
        else l.sort(function (x, y) { return rank[x.g] - rank[y.g] || (rank[x.g] < 4 ? y.v - x.v : 0) || String(x.p.name || '').localeCompare(String(y.p.name || ''), 'fr'); });
        if (FX) l = FX.apply(l);
        l.forEach(function (r) { n[r.g] = (n[r.g] || 0) + 1; });
        if (FX && FX.on) html += FX.banner();
        l.slice(0, st.shown).forEach(function (r) { if (FX && FX.on) { html += FX.head(r) + tile(r); return; } if (!q && r.g !== last) { last = r.g; var g = BG[rank[r.g]]; html += '<div class="ach-gh"><i style="background:' + g[2] + '"></i>' + g[1] + ' · ' + n[r.g] + '</div>'; } html += tile(r); });
        box.innerHTML = html || '<div class="empty">' + (!prods.length ? 'Chargement des produits…' : q ? 'Aucun produit pour « ' + esc(st.q) + ' ».' : st.f === 'alerte' ? 'Aucun produit en alerte. Touchez « Tout » pour voir tous les produits.' : st.f === 'siens' ? 'Pas encore de produit acheté chez ce fournisseur. Touchez « Tout ».' : 'Aucun produit.') + '</div>';
        $('bMore').innerHTML = l.length > st.shown ? '<button type="button" class="btn ghost full" data-more="1" id="bMoreB">Afficher plus (' + a.fmt(l.length - st.shown) + ' restants)</button>' : '';
        var mb = $('bMoreB'); if (mb) mb.onclick = function () { st.shown += 60; drawTiles(); };
      };
      var setQty = function (pid, n, cost) {
        var r = byId[pid], c = inCart(pid); n = r3(n);
        if (c && c.got && n < c.got) { n = c.got; a.toast('Déjà reçu ' + qf(c.got) + ' : on ne peut pas mettre moins'); }
        if (!(n > 0)) { if (c) cur.cart.splice(cur.cart.indexOf(c), 1); }
        else if (c) c.qty = n;
        else if (r) cur.cart.push({ pid: pid, name: r.p.name, ref: r.p.ref || '', cat: r.p.cat || '', qty: n, got: 0, bil: 0, cost: cur.px === 'avec' ? known(pid) : 0 });
        c = inCart(pid); if (c && cost !== undefined) c.cost = cost;
        drawCart(); drawTiles();
      };
      var qtySheet = function (pid) {
        var r = byId[pid], c = inCart(pid), p = r ? r.p : null, name = p ? p.name : (c ? c.name : ''), lp = lastPriceMap(D, cur.sid)[pid], cost = canBuy() && S.costOf ? S.costOf(pid) : 0;
        var info = r ? [r.q === null ? 'Stock non compté' : (stkOf(r.p) || {}).t || 'En stock : ' + qf(r.q), 'seuil d\'alerte : ' + qf(r.al), 'vendu en 30 jours : ' + qf(r.v), r.ord > 0 ? 'déjà commandé : ' + qf(r.ord) : ''].filter(Boolean).join(' · ') : '';
        a.sheet('<h2>' + esc(name) + '</h2>' + (p && (p.ref || p.refFrey) ? '<div class="small muted">' + esc(window.SU_STOCK && SU_STOCK.refTxt ? SU_STOCK.refTxt(p) : 'Réf. ' + p.ref) + '</div>' : '') + (p && window.SU_STOCK && window.SU_STOCK.placeLine ? window.SU_STOCK.placeLine(p) : '') + (info ? '<div class="ach-np">' + esc(info) + (r && r.want > 0 ? ' · <b>conseillé : ' + qf(r.want) + '</b>' : '') + '</div>' : '') +
          (canBuy() && (lp || cost) ? '<div class="small muted">' + (lp ? 'Dernier prix chez ce fournisseur : ' + a.fmt(lp.cost) + ' F' : 'Dernier prix d\'achat : ' + a.fmt(cost) + ' F') + '</div>' : '') +
          '<label class="field"><span>Quantité à commander</span><input class="input" id="qN" type="number" inputmode="decimal" step="any" min="0" value="' + (c ? c.qty : (r && r.want) || 1) + '"></label>' +
          (canBuy() && cur.px === 'avec' ? '<label class="field"><span>Prix pour 1 (le prix actuel, à corriger si besoin)</span><input class="input" id="qP" type="number" inputmode="numeric" min="0" placeholder="Pas de prix connu" value="' + (c && c.cost ? c.cost : '') + '"></label>' : '') +
          '<button class="btn full" id="qOk">' + (c ? 'Valider' : 'Mettre dans la commande') + '</button>' + (c && !c.got ? '<button class="btn danger full" id="qDel">Retirer de la commande</button>' : ''),
          function (e2, close2) {
            e2.querySelector('#qOk').onclick = function () { var qp = e2.querySelector('#qP'); setQty(pid, num(e2.querySelector('#qN').value), qp ? Math.max(0, Math.round(num(qp.value))) : undefined); close2(); };
            var dl = e2.querySelector('#qDel'); if (dl) dl.onclick = function () { setQty(pid, 0); close2(); };
          });
      };
      var drawCart = function () {
        var box = $('bCart'), bar = $('bBar'); if (!box) return;
        var n = cur.cart.length, pcs = count(), np = cur.cart.filter(function (l) { return l.cost > 0; }).length, amt = cur.cart.reduce(function (t, l) { return t + Math.round((l.qty || 0) * (l.cost || 0)); }, 0);
        box.innerHTML = '<div class="card-h">' + (ed ? 'Commande ' + esc(ed.oid) : 'Commande') + ' <span class="muted small">' + plural(n, 'produit') + '</span></div><div class="list">' + (n ? cur.cart.map(function (l, i) {
          var r = byId[l.pid], info = [l.ref ? 'Réf. ' + l.ref : '', r ? (function () { var z = stkOf(r.p); return !z || z.q === null ? '' : z.t.charAt(0).toLowerCase() + z.t.slice(1); })() : '', l.got ? 'déjà reçu ' + qf(l.got) : ''].filter(Boolean).join(' · ');
          return '<div class="item cart-it ach-ci"><div class="grow"><div class="ellipsis"><b>' + esc(l.name) + '</b></div><div class="small muted">' + esc(info) + '</div></div>' +
            '<div class="qty"><button type="button" class="icon-btn" data-m="' + i + '" aria-label="Moins">−</button><button type="button" class="qv" data-e="' + i + '" aria-label="Changer la quantité">' + qf(l.qty) + '</button><button type="button" class="icon-btn" data-p="' + i + '" aria-label="Plus">+</button></div>' +
            (l.got ? '' : '<button type="button" class="x-btn btn-retirer" data-x="' + i + '" aria-label="Retirer ' + esc(l.name) + ' de la commande" title="Retirer de la commande">Retirer</button>') +
            (canBuy() && cur.px === 'avec' ? '<button type="button" class="ach-mini ach-px" data-e="' + i + '">' + (l.cost ? a.fmt(l.cost) + ' F' : 'pas de prix connu') + '</button>' : '') + '</div>';
        }).join('') : '<div class="empty">Touchez « + » sur un produit pour l\'ajouter.</div>') + '</div>' +
          (n ? '<div class="item ach-tot"><b class="grow">Total</b><b style="font-size:20px">' + plural(pcs, 'pièce') + '</b></div>' +
            (np ? '<div class="item ach-tot ach-amt"><span class="grow muted">Montant (' + np + ' prix sur ' + n + ')</span><b>' + a.fmt(amt) + ' F</b></div>' : '') + '<div class="ach-foot">' +
            (canBuy() && !ed ? '<div class="small muted">Enregistrer toute la commande</div><div class="seg ach-seg" id="bPx"><button type="button" data-px="avec" class="' + (cur.px === 'avec' ? 'on' : '') + '">Avec les prix actuels</button><button type="button" data-px="sans" class="' + (cur.px === 'avec' ? '' : 'on') + '">Sans prix</button></div>' : '') +
            '<div class="ach-np">' + (cur.px === 'avec' ? '<b>Avec les prix actuels</b> : le dernier prix d\'achat de chaque produit. Vous les corrigez quand vous voulez, avant ou après la réponse du fournisseur.' : '<b>Sans prix</b> : le fournisseur donne les siens et vous les mettez ensuite. La commande reste toujours modifiable.') + '</div>' +
            (sites.length > 1 ? '<div class="small muted">Livré à</div><div class="chips" data-liste="1" id="bSite">' + sites.map(function (x) { return '<button type="button" class="chip' + (x === cur.site ? ' on' : '') + '" data-site="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') + '</div>' : '') +
            (ed ? '' : '<label class="row ach-rec"><input type="checkbox" id="bRec"' + (cur.rec ? ' checked' : '') + '> Déjà reçu : le stock monte tout de suite</label>') +
            '<button type="button" class="btn full" id="bGo">' + (ed ? 'Enregistrer les changements' : 'Enregistrer la commande') + '</button>' +
            (ed ? '' : '<button type="button" class="btn full wa" id="bGoW">Enregistrer et envoyer au fournisseur</button><div class="row" style="gap:8px;justify-content:center"><button type="button" class="btn ghost sm" id="bSee" title="Voir le bon de commande en PDF, sans rien enregistrer">Voir en PDF</button><button type="button" class="btn ghost sm" id="bClr">Tout vider</button></div>') + '</div>' : '') +
          '';
        if (bar) { bar.innerHTML = n ? '<div class="grow"><div class="small muted">' + plural(n, 'produit') + '</div><b style="font-size:20px">' + plural(pcs, 'pièce') + '</b></div><button type="button" class="btn ghost" id="bShow">Commande</button><button type="button" class="btn" id="bGo2">Enregistrer</button>' : ''; bar.hidden = !n || !cur.sid; }
        var on = function (sel, f) { [].forEach.call(box.querySelectorAll(sel), function (b) { b.onclick = f; }); };
        on('[data-m]', function () { var l = cur.cart[+this.dataset.m]; if (l) setQty(l.pid, l.qty - 1); });
        on('[data-p]', function () { var l = cur.cart[+this.dataset.p]; if (l) setQty(l.pid, l.qty + 1); });
        on('[data-e]', function () { var l = cur.cart[+this.dataset.e]; if (l) qtySheet(l.pid); });
        on('[data-x]', function () { var l = cur.cart[+this.dataset.x]; if (l) setQty(l.pid, 0); });
        on('[data-site]', function () { cur.site = this.dataset.site; drawCart(); });
        on('[data-px]', function () { setPx(this.dataset.px); });
        var b1 = $('bGo'), b2 = $('bGo2'), bw = $('bGoW'), bs = $('bSee'), bc = $('bClr'), sh = $('bShow'), br = $('bRec');
        if (br) br.onchange = function () { cur.rec = br.checked; };
        if (b1) b1.onclick = function () { save(false); }; if (b2) b2.onclick = function () { save(false); }; if (bw) bw.onclick = function () { save(true); };
        if (bc) bc.onclick = function () { cur.cart = []; if (!ed) BUY.cart = cur.cart; drawCart(); drawTiles(); }; /* en modification, on ne touche jamais au panier de « Nouvel achat » (sinon une 2e commande pareille) */
        if (sh) sh.onclick = function () { box.scrollIntoView({ behavior: 'smooth' }); };
        if (bs) bs.onclick = function () { var s = D.sup[cur.sid]; if (!s || !window.SU_FIND || !window.SU_DOCS) return; var o = { no: '', site: cur.site, createdAt: Date.now(), items: cur.cart.filter(function (l) { return l.qty > 0; }) }; window.SU_FIND.viewPdf(function () { return ordPdf(o, s); }, 'Bon-de-commande.pdf', ordMsg(o, s), ''); };
      };
      var steps = function () { if (!alive()) return; var ok = !!D.sup[cur.sid]; drawSup(); $('bStep2').hidden = !ok; if (ok) { calc(); drawTiles(); oldTry(); } drawCart(); };
      var oldBusy = '', oldTry = function () { var sid = cur.sid; if (!sid || OLDP[sid] || !prods.length || oldBusy === sid) return; oldBusy = sid; oldPids(D, sid, prods).then(function (m) { if (oldBusy === sid) oldBusy = ''; if (alive() && cur.sid === sid && Object.keys(m).length) { calc(); drawTiles(); } }); };
      var lock = function (v) { ['bGo', 'bGo2', 'bGoW'].forEach(function (k) { var b = $(k); if (b) b.disabled = v; }); };
      var save = function (send) {
        var s = D.sup[cur.sid]; if (!s) return a.toast('Choisissez le fournisseur');
        var lines = cur.cart.filter(function (l) { return l.qty > 0; }); if (!lines.length) return a.toast('Ajoutez au moins un produit');
        var items = lines.map(function (l) { var it = { pid: l.pid, name: l.name, ref: l.ref || '', cat: l.cat || '', qty: l.qty, got: l.got || 0, bil: l.bil || 0, cost: l.cost || 0 }; if (l.q0 != null) it.q0 = l.q0; if (l.cli && l.cli.length) it.cli = l.cli; return it; }); if (window.SU_CCLI) window.SU_CCLI.attach(items); /* une pièce attendue par un client prend son nom */
        /* Jamais de doublon : la même commande (mêmes produits, mêmes quantités) attend déjà chez ce fournisseur depuis moins de 3 jours ? */
        var bb = $('bGo');
        if (!ed && bb && !bb._dupOk) { var sg = function (L) { return (L || []).map(function (i) { return i.pid + ':' + i.qty; }).sort().join('|'); }, mine = sg(items), OS = s.orders || {};
          var ex = Object.keys(OS).map(function (k) { return OS[k]; }).filter(function (o) { return o && !o.closed && Date.now() - (o.createdAt || 0) < 3 * 864e5 && sg(o.items) === mine; });
          if (a.dupWarn(bb, ex.map(function (o) { return 'Commande ' + (o.no || '') + ' · ' + plural((o.items || []).length, 'produit') + ' (créée le ' + new Date(o.createdAt).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' }) + ')'; }), 'Cette commande')) return; }
        lock(true);
        if (ed) { var o = ordOf(D, ed.sid, ed.oid); if (!o || o.closed) { lock(false); return a.toast('Cette commande est fermée'); }
          o.items = items; o.site = cur.site;
          return saveOrd(ed.sid, ed.oid, o, s.name || '').then(function () { a.log('achat', a.myName() + ' a modifié la commande ' + o.no + ' (' + (s.name || '') + ') : ' + plural(items.length, 'produit')); close(); a.toast('Commande mise à jour'); }).catch(function (e) { lock(false); a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); }); }
        nextNo('A', 'achats-' + new Date().getFullYear()).then(function (no) {
          var o = { no: no, site: cur.site, createdAt: Date.now(), by: a.S.email, byName: a.myName(), items: items, ship: 0, discount: 0, invoiceRef: '' }, sid = cur.sid, rec = !!cur.rec, npx = items.filter(function (i) { return i.cost > 0; }).length;
          return saveOrd(sid, no, o, s.name || '').then(function () {
            a.log('achat', a.myName() + ' a enregistré la commande ' + no + ' chez ' + (s.name || '') + ' · ' + plural(items.length, 'produit') + (npx === items.length ? ', avec les prix' : npx ? ', ' + npx + ' prix sur ' + items.length : ', sans prix'));
            /* « Déjà reçu » : la même réception que d'habitude, tout de suite. */
            if (!rec) return null;
            return receiveNow(no, o, s, items.map(function (i, k) { return { k: k, n: i.qty }; }), o.site, prods).then(function (r) { return saveOrd(sid, no, o).then(function () { if (r.okN) a.log('achat', a.myName() + ' a reçu ' + plural(r.okN, 'produit') + ' de la commande ' + no + ' (' + (s.name || '') + ') : le stock a monté'); if (r.fail) a.toast(r.fail + ' produit(s) n\'ont pas pu être reçus : recommencez pour eux'); }); });
          }).then(function () {
            BUY = { sid: '', cart: [], site: '' }; if (send) SEND = no; else if (rec && ordReady(o)) VALID = no; close(); a.toast('Commande enregistrée'); location.hash = '#/achats/c/' + encodeURIComponent(sid) + '/' + encodeURIComponent(no);
          });
        }).catch(function (e) { lock(false); a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
      };
      if (FX) FX.wire($('bTiles'));
      $('bTiles').onclick = function (e) { var p = e.target.closest('[data-add]'); if (p) { var r = byId[p.dataset.add], c = inCart(p.dataset.add); if (a.used) a.used('pieces', p.dataset.add); setQty(p.dataset.add, c ? c.qty + 1 : (r && r.want) || 1); return; } var b = e.target.closest('[data-id]'); if (b) qtySheet(b.dataset.id); };
      $('bTiles').onkeydown = function (e) { if (e.key !== 'Enter' && e.key !== ' ') return; var b = e.target.closest('.tile'); if (b && e.target === b) { e.preventDefault(); qtySheet(b.dataset.id); } };
      $('bF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; st.f = b.dataset.f; st.shown = 60; if (st.q) { st.q = ''; $('bq').value = ''; } drawTiles(); };
      if (S.addBtn) S.addBtn($('bq'));
      $('bq').oninput = function () { var v = this.value; clearTimeout(tq); tq = setTimeout(function () { st.q = v; st.shown = v.trim() ? window.SU_CHERCHE.N : 60; drawTiles(); }, 170); };
      bpf = window.SU_FIND && window.SU_FIND.pageFilter ? window.SU_FIND.pageFilter('bq', 'achat', [['tout', 'Tout'], ['nom', 'Nom', 'Nom du produit'], ['ref', 'Référence', 'Référence du produit'], ['code', 'Code-barres', 'Code-barres']], function () { drawTiles(); }) : null;
      S.watchProducts(function (l) { if (!alive()) return; prods = l || []; if (D.sup[cur.sid]) { calc(); drawTiles(); drawCart(); oldTry(); } });
      sold30(function (m) { if (!alive()) return; sold = m; if (D.sup[cur.sid]) { calc(); drawTiles(); } });
      steps();
    });
  }

  /* Prête à valider : ce qui est reçu et pas encore passé en achat a tous ses prix. */
  function ordSum(o) { var L = (o.items || []).filter(function (i) { return (i.got || 0) > (i.bil || 0); }), sum = L.reduce(function (t, i) { return t + Math.round(((i.got || 0) - (i.bil || 0)) * (i.cost || 0)); }, 0); return { L: L, sum: sum, total: Math.max(0, sum + (o.ship || 0) - (o.discount || 0)) }; }
  function ordReady(o) { var L = ordSum(o).L; return !o.closed && L.length > 0 && L.every(function (i) { return i.cost > 0; }); }
  /* Valider l'achat (un seul geste, voulu) : ce qui est reçu, avec ses prix, devient un achat normal : dette, comptabilité, prix d'achat des produits.
     Les frais (transport, douane…) et la remise sont partagés entre les pièces selon leur valeur : c'est le prix de revient (rev).
     La commande retient chaque achat créé (bills) avec les prix d'avant (prev), pour pouvoir le défaire proprement. */
  /* V : { company, how, tva, total, day, ref } de js/tva.js. TVA comprise dans les prix écrits : le prix d'achat gardé est hors TVA (kc). */
  function validateBuy(sid, oid, o, sup, V) {
    var a = A(), db = a.db, R = ordSum(o), L = R.L, tv = V && V.tva > 0 ? V.tva : 0, dans = tv && V.how === 'dans', vb = R.sum - (o.discount || 0), kb = tv > Math.round(vb * 18 / 118) + 1 ? R.total : vb /* ce qui porte la TVA */, kc = dans && kb > 0 ? (kb - tv) / kb : 1;
    if (!ordReady(o)) return Promise.resolve(null);
    if (tv && V.how === 'plus') R.total += tv; if (V && V.ref) o.invoiceRef = V.ref;
    var k = R.sum > 0 ? (R.total - tv) / R.sum : 1, q0 = {}; L.forEach(function (i) { q0[i.pid] = i.q0; });
    var items = L.map(function (i) { return { pid: i.pid, name: i.name, cat: i.cat || '', ref: i.ref || '', qty: r3((i.got || 0) - (i.bil || 0)), cost: Math.round(i.cost * kc), rev: Math.round(i.cost * k) }; });
    if (dans) items.forEach(function (it, n) { it.px = L[n].cost; });
    var first = !(o.bills || []).length;
    return Promise.all(items.map(function (it) { return db.collection('productsPrivate').doc(it.pid).get().then(function (d) { return d.exists ? d.data() : {}; }).catch(function () { return {}; }); })).then(function (privs) {
      var avgs = [], prev = items.map(function (it, n) { var x = privs[n] || {}, before = Math.max(0, +q0[it.pid] || 0), old = x.avg || x.cost || it.rev; avgs.push(before + it.qty > 0 ? Math.round((before * old + it.qty * it.rev) / (before + it.qty)) : it.rev); return { pid: it.pid, qty: it.qty, cost: x.cost || 0, avg: x.avg || 0, rev: x.rev || 0 }; });
      return (first ? Promise.resolve(o.no || oid) : nextNo('A', 'achats-' + new Date().getFullYear())).then(function (no) {
        var now = Date.now(), ref = db.collection('purchases').doc(), b = db.batch(), up = {};
        var d = { no: no, supplierId: sid, supplierName: sup.name || '', items: items, act: SU_ACT_OF(items.map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })), total: R.total, ship: o.ship || 0, discount: o.discount || 0, site: o.gotSite || o.site || '', invoiceRef: o.invoiceRef || '', status: 'recue', receivedAt: o.gotAt || now, receivedBy: o.gotBy || a.S.email, createdAt: now, by: a.S.email, byName: a.myName(), at: a.TS(), order: o.no || oid, flow: 2 };
        if (V && V.company) { Object.assign(d, window.SU_TVA.fields(V)); if (V.company === 'SUNUS' && d.act !== 'agro') d.act = 'suns'; }
        L.forEach(function (i) { i.bil = i.got || 0; delete i.q0; });
        o.bills = (o.bills || []).concat([{ id: ref.id, no: no, total: R.total, at: now, ship: d.ship, discount: d.discount, invoiceRef: d.invoiceRef, gotAt: d.receivedAt, prev: prev }]);
        o.ship = 0; o.discount = 0; o.invoiceRef = ''; o.gotAt = 0;
        if (ordDone(o)) { o.closed = true; o.closedAt = now; }
        o.upAt = now; o.upBy = a.S.email; up['orders.' + oid] = o;
        b.set(ref, d); b.update(db.collection('suppliers').doc(sid), up);
        /* Si la base refuse les cases de la TVA, l'achat s'enregistre sans elles et le relais les écrit juste après. */
        var late = null, go = b.commit().catch(function (e) { if (!e || e.code !== 'permission-denied' || !d.company) throw e; late = { kind: 'purchases', id: ref.id, company: d.company, tva: d.tva || 0, how: d.tvaHow || '', day: d.tvaDay || '', ref: d.invoiceRef || '', name: a.myName() };
          var d2 = Object.assign({}, d), b2 = db.batch(); ['company', 'tva', 'tvaHow', 'tvaDay'].forEach(function (x) { delete d2[x]; }); b2.set(ref, d2); b2.update(db.collection('suppliers').doc(sid), up); return b2.commit(); });
        return go.then(function () { return late ? window.SU_CLIENTS.waCall('/wa/achat/tva', late).catch(function () { a.toast('Achat validé, mais sa TVA n\'est pas notée : ouvrez l\'achat, « Société et TVA »'); }) : null; }).then(function () {
          if (window.SU_TVA) window.SU_TVA.again();
          a.log('achat', a.myName() + ' a validé l\'achat ' + no + ' chez ' + (sup.name || '') + ' · ' + a.fmt(R.total) + ' F' + (tv ? ', dont TVA ' + a.fmt(tv) + ' F' : '') + ' (commande ' + (o.no || oid) + ')');
          items.forEach(function (it, n) { var pr = db.collection('productsPrivate').doc(it.pid);
            pr.set({ cost: it.cost, updatedAt: now, updatedBy: a.S.email }, { merge: true }).catch(function () {});
            pr.set({ rev: it.rev, avg: avgs[n], lastSup: sid, lastSupName: sup.name || '', lastBuyAt: now, lastBill: ref.id }, { merge: true }).catch(function () {}); });
          return { id: ref.id, no: no, total: R.total };
        });
      });
    });
  }
  /* Le gérant défait un achat validé pour le corriger : l'achat est annulé (il reste dans la liste, barré de la dette),
     sa marchandise revient sur la commande, « reçue, à valider ». Le stock ne bouge pas. Les prix d'achat reviennent à ceux d'avant. */
  function reopenBuy(D, p) {
    var a = A(), db = a.db, sid = p.supplierId, oid = p.order, sup = D.sup[sid], o = ordOf(D, sid, oid);
    var bill = o && (o.bills || []).filter(function (x) { return x.id === p.id; })[0];
    if (!sup || !o || !bill || bill.cancelled) return Promise.reject({ message: 'commande introuvable' });
    (p.items || []).forEach(function (it) { var i = o.items.filter(function (x) { return x.pid === it.pid; })[0]; if (i) { i.bil = Math.max(0, r3((i.bil || 0) - it.qty)); i.cost = it.px || it.cost; } else o.items.push({ pid: it.pid, name: it.name, ref: it.ref || '', cat: it.cat || '', qty: it.qty, got: it.qty, bil: 0, cost: it.px || it.cost }); });
    o.ship = (o.ship || 0) + (bill.ship || 0); o.discount = (o.discount || 0) + (bill.discount || 0); o.invoiceRef = bill.invoiceRef || o.invoiceRef || ''; o.gotAt = bill.gotAt || p.receivedAt || Date.now();
    o.closed = false; delete o.closedAt; bill.cancelled = true; bill.cancelAt = Date.now();
    var b = db.batch(), up = {}; o.upAt = Date.now(); o.upBy = a.S.email; up['orders.' + oid] = o;
    b.update(db.collection('purchases').doc(p.id), { status: 'annulee' }); b.update(db.collection('suppliers').doc(sid), up);
    return b.commit().then(function () {
      if (window.SU_TVA) window.SU_TVA.again(); a.log('annulation', a.myName() + ' a annulé l\'achat ' + p.no + ' (' + (sup.name || '') + ') pour le corriger : il revient sur la commande ' + (o.no || oid));
      (bill.prev || []).forEach(function (x) { var pr = db.collection('productsPrivate').doc(x.pid); pr.get().then(function (d) { var cur = d.exists ? d.data() : {}; if (cur.lastBill !== p.id) return; return pr.set({ cost: x.cost || 0, avg: x.avg || 0, rev: x.rev || 0, lastBill: '', updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true }); }).catch(function () {}); });
      return { sid: sid, oid: oid };
    });
  }
  /* Faire entrer en stock ce qui est arrivé (list : [{ k: n° de ligne, n: quantité }]) et le noter sur la commande. Rien n'est enregistré ici. */
  function receiveNow(oid, o, sup, list, site, prods) {
    var a = A(), S = window.SU_STOCK, byId = {}, r = { okN: 0, fail: 0 }; (prods || []).forEach(function (p) { byId[p.id] = p; });
    var fresh = !o.items.some(function (i) { return (i.got || 0) > (i.bil || 0); });
    return list.reduce(function (pr, y) { return pr.then(function () {
      var i = o.items[y.k], p = byId[i.pid], q = p ? S.qtyAt(p, ALLS) : null;
      return S.applyMove(i.pid, site, 'entree', y.n, 'Achat ' + (o.no || oid) + ' · ' + (sup.name || ''), o.no || oid).then(function () { if (!((i.got || 0) > (i.bil || 0))) i.q0 = q === null ? 0 : Math.max(0, q); i.got = r3((i.got || 0) + y.n); r.okN++; }, function () { r.fail++; });
    }); }, Promise.resolve()).then(function () { if (r.okN) { if (fresh) { o.gotAt = Date.now(); o.gotBy = a.S.email; } o.gotSite = site; } return r; });
  }
  /* Réception : on écrit ce qui est vraiment arrivé (une livraison peut venir en plusieurs fois). Le stock monte tout de suite, même sans prix. */
  function recvSheet(D, sid, oid, prods, after) {
    var a = A(), esc = a.esc, sites = sitesL(), o = ordOf(D, sid, oid), sup = D.sup[sid] || {}; if (!o) return;
    var L = o.items.map(function (i, k) { return { i: i, k: k, rest: r3((i.qty || 0) - (i.got || 0)) }; }).filter(function (x) { return x.rest > 0 && x.i.pid; });
    a.sheet('<h2>Réception · ' + esc(o.no || oid) + '</h2><div class="small muted">' + esc(sup.name || '') + ' · écrivez ce qui est vraiment arrivé. Le stock monte tout de suite.</div>' +
      '<div class="card list">' + L.map(function (x) { return '<div class="item"><div class="grow"><div class="ellipsis"><b>' + esc(x.i.name) + '</b></div><div class="small muted">' + (x.i.ref ? 'Réf. ' + esc(x.i.ref) + ' · ' : '') + 'commandé ' + qf(x.i.qty) + (x.i.got ? ' · déjà reçu ' + qf(x.i.got) : '') + '</div>' + cliLine(x.i) + '</div><input class="input" style="width:84px" type="number" inputmode="decimal" step="any" min="0" max="' + x.rest + '" value="' + x.rest + '" data-r="' + x.k + '" aria-label="Quantité arrivée de ' + esc(x.i.name) + '"></div>'; }).join('') + '</div>' +
      '<label class="field"><span>Livré à</span><select class="input" id="rSite">' + sites.map(function (s) { return '<option' + (s === o.site ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>' +
      '<label class="row" style="gap:8px"><input type="checkbox" id="rEnd" style="width:20px;height:20px;accent-color:var(--vert)"> Le reste ne viendra pas (on ferme la commande)</label>' +
      '<button class="btn full" id="rGo">Valider la réception</button>',
      function (el, close) {
        el.querySelector('#rGo').onclick = function () {
          var btn = this, site = el.querySelector('#rSite').value, end = el.querySelector('#rEnd').checked, list = [], over = false, res = null;
          [].forEach.call(el.querySelectorAll('[data-r]'), function (inp) { var x = L.filter(function (y) { return y.k === +inp.dataset.r; })[0], n = r3(num(inp.value)); if (n > x.rest) over = true; if (n > 0) list.push({ k: x.k, n: n }); });
          if (over) return a.toast('Pas plus que ce qui reste à recevoir. Pour en recevoir plus, augmentez d\'abord la commande.');
          if (!list.length && !end) return a.toast('Écrivez au moins une quantité arrivée');
          btn.disabled = true;
          receiveNow(oid, o, sup, list, site, prods).then(function (r) {
            res = r;
            if (end && !r.fail) { o.items = o.items.filter(function (i) { return (i.got || 0) > 0; }); o.items.forEach(function (i) { i.qty = i.got; }); o.ended = true; if (!o.items.length) { o.closed = true; o.cancelled = true; } else if (ordDone(o)) { o.closed = true; o.closedAt = Date.now(); } }
            return saveOrd(sid, oid, o);
          }).then(function () {
            if (res.okN) a.log('achat', a.myName() + ' a reçu ' + plural(res.okN, 'produit') + ' de la commande ' + (o.no || oid) + ' (' + (sup.name || '') + ') : le stock a monté');
            else if (end) a.log('achat', a.myName() + ' a fermé la commande ' + (o.no || oid) + ' (' + (sup.name || '') + ') : le reste ne viendra pas');
            close(); a.toast(res.fail ? res.fail + ' produit(s) n\'ont pas pu être reçus : recommencez pour eux' : !res.okN ? 'Commande fermée' : ordReady(o) ? 'Réception faite : le stock a monté. Vérifiez puis validez l\'achat.' : 'Réception faite : le stock a monté. Il reste à mettre les prix du fournisseur.');
            if (after) after(o);
          }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }
  /* Retour au fournisseur, depuis la commande, une fois la marchandise reçue (demande du propriétaire, 05/12/2026).
     Ce qui n'est pas encore validé : le stock sort et la ligne baisse. Ce qui est déjà passé en achat : le stock sort et l'achat reçoit un avoir
     (la dette baisse), exactement comme « Retour au fournisseur » sur la fiche de l'achat. La ligne garde ce qui est rendu (`ret`). */
  function retSheet(D, sid, oid, after) {
    var a = A(), esc = a.esc, S = window.SU_STOCK, o = ordOf(D, sid, oid), sup = D.sup[sid] || {}; if (!o) return;
    var no = o.no || oid, purs = D.pur.filter(function (p) { return p.flow === 2 && p.order === no && p.supplierId === sid && p.status === 'recue'; });
    var back = function (p, pid) { return (p.returns || []).reduce(function (t, r) { return t + (r.pid === pid ? r.qty : 0); }, 0); };
    var L = o.items.map(function (i, k) { var unb = Math.max(0, r3((i.got || 0) - (i.bil || 0))), bil = 0; purs.forEach(function (p) { (p.items || []).forEach(function (it) { if (it.pid === i.pid) bil += Math.max(0, it.qty - back(p, i.pid)); }); }); return { i: i, k: k, unb: unb, bil: r3(bil), max: r3(unb + bil) }; }).filter(function (x) { return x.max > 0; });
    if (!L.length) return a.toast('Rien à rendre : rien n\'est reçu, ou tout est déjà rendu');
    a.sheet('<h2>Retour au fournisseur</h2><div class="small muted">' + esc(no) + ' · ' + esc(sup.name || '') + ' · écrivez ce qui repart chez lui. Le stock sort tout de suite.</div>' +
      '<div class="card list">' + L.map(function (x) { return '<div class="item"><div class="grow"><div class="ellipsis"><b>' + esc(x.i.name) + '</b></div><div class="small muted">' + (x.i.ref ? 'Réf. ' + esc(x.i.ref) + ' · ' : '') + 'on peut rendre ' + qf(x.max) + (x.i.ret ? ' · déjà rendu ' + qf(x.i.ret) : '') + '</div></div><input class="input ach-pi" style="width:84px" type="number" inputmode="decimal" step="any" min="0" max="' + x.max + '" value="0" data-b="' + x.k + '" aria-label="Quantité rendue de ' + esc(x.i.name) + '"></div>'; }).join('') + '</div>' +
      '<label class="field"><span>Motif</span><select class="input" id="bW"><option>Article défectueux</option><option>Mauvaise référence</option><option>En trop</option><option>Autre</option></select></label>' +
      '<div class="ach-np">Si l\'achat est déjà validé, la dette baisse du montant rendu (avoir). Si le fournisseur remplace la pièce, ajoutez-la de nouveau à la commande.</div>' +
      '<button class="btn full" id="bGoR">Enregistrer le retour</button>', function (el, close) {
      el.querySelector('#bGoR').onclick = function () {
        var btn = this, why = el.querySelector('#bW').value, list = [], over = false, fail = 0, okQ = 0, amt = 0, site0 = o.gotSite || o.site || sitesL()[0], recs = {};
        [].forEach.call(el.querySelectorAll('[data-b]'), function (inp) { var x = L.filter(function (y) { return y.k === +inp.dataset.b; })[0], n = r3(num(inp.value)); if (n > x.max) over = true; if (n > 0) list.push({ x: x, n: n }); });
        if (over) return a.toast('Pas plus que ce qui est reçu');
        if (!list.length) return a.toast('Écrivez au moins une quantité rendue');
        btn.disabled = true;
        var jobs = []; /* d'abord ce qui n'est pas encore validé, puis ce qui est déjà dans un achat */
        list.forEach(function (y) { var i = y.x.i, u = Math.min(y.n, y.x.unb), b = r3(y.n - u);
          if (u > 0) jobs.push({ i: i, n: u, site: site0, doc: no });
          purs.forEach(function (p) { (p.items || []).forEach(function (it) { if (it.pid !== i.pid || !(b > 0)) return; var t = Math.min(b, Math.max(0, it.qty - back(p, i.pid))); if (t > 0) { jobs.push({ i: i, n: t, site: p.site || site0, doc: p.no, p: p, cost: it.cost || 0 }); b = r3(b - t); } }); }); });
        jobs.reduce(function (pr, j) { return pr.then(function () {
          return S.applyMove(j.i.pid, j.site, 'sortie', j.n, 'Retour fournisseur ' + j.doc + ' · ' + why, j.doc).then(function () {
            okQ = r3(okQ + j.n); j.i.ret = r3((j.i.ret || 0) + j.n);
            if (j.p) { (recs[j.p.id] = recs[j.p.id] || { p: j.p, l: [] }).l.push(retLine(j.p, { pid: j.i.pid, name: j.i.name, cost: j.cost }, j.n, why)); amt += retSum(recs[j.p.id].l.slice(-1)); }
            else { j.i.got = r3((j.i.got || 0) - j.n); j.i.qty = Math.max(j.i.got, r3((j.i.qty || 0) - j.n)); }
          }, function () { fail++; });
        }); }, Promise.resolve()).then(function () {
          return Object.keys(recs).reduce(function (pr, id) { return pr.then(function () { var r = recs[id], sum = retSum(r.l); return a.db.collection('purchases').doc(id).update({ returns: firebase.firestore.FieldValue.arrayUnion.apply(null, r.l), avoir: (r.p.avoir || 0) + sum }); }); }, Promise.resolve());
        }).then(function () {
          if (!okQ) return;
          if (!o.closed && ordDone(o)) { o.closed = true; o.closedAt = Date.now(); }
          return saveOrd(sid, oid, o);
        }).then(function () {
          if (okQ) a.log('achat', a.myName() + ' : retour au fournisseur ' + (sup.name || '') + ' sur la commande ' + no + ' · ' + plural(okQ, 'pièce') + (amt ? ' · avoir ' + a.fmt(amt) + ' F' : '') + ' (' + why + ')');
          close(); a.toast(!okQ ? 'Stock insuffisant pour ce retour (déjà vendu ?)' : fail ? 'Une partie n\'a pas pu sortir du stock (déjà vendue ?) : vérifiez' : 'Retour enregistré : le stock a baissé' + (amt ? ', avoir de ' + a.fmt(amt) + ' F' : '')); if (after) after();
        }).catch(function (e) { btn.disabled = false; a.toast('Refusé (' + ((e && (e.code || e.message)) || 'erreur') + ')'); });
      };
    });
  }
  /* Choisir un produit (pour remplacer une ligne) : recherche par nom ou référence. */
  function pickProduct(prods, title, done) {
    var a = A(), esc = a.esc, S = window.SU_STOCK, tq = 0;
    a.sheet('<h2>' + esc(title) + '</h2><label class="search">' + a.I.search + '<input id="kQ" type="search" autocomplete="off" placeholder="Nom ou référence du produit" aria-label="Chercher un produit"></label><div class="card list" id="kL"></div>', function (el, close) {
      var draw = function () {
        var q = nrm(el.querySelector('#kQ').value), l = window.SU_CHERCHE((prods || []).filter(function (p) { return p.cat !== 'transport' && p.unit !== 'service'; }), q), pt = window.SU_CHERCHE.part(el.querySelector('#kL'), q, l, 40, draw);
        el.querySelector('#kL').innerHTML = l.length ? pt.l.map(function (p) { return S.pickRow(p, 'data-k="' + esc(p.id) + '"', { noPrice: true, btn: 'Choisir', extra: (function () { var qy = S.qtyAt(p, ALLS); return qy === null ? '' : '<span>' + (qy <= 0 ? 'en rupture' : 'en stock ' + qf(qy)) + '</span>'; })() }); }).join('') /* lignes horizontales comme Nouvelle vente (13/12/2026) ; jamais le prix de vente ici */ + pt.h : '<div class="empty">Aucun produit à ce nom.</div>';
      };
      el.querySelector('#kQ').oninput = function () { clearTimeout(tq); tq = setTimeout(draw, 170); };
      if (S.addBtn) S.addBtn(el.querySelector('#kQ'), function (np) { close(); done(np); });
      el.querySelector('#kL').onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; var p = (prods || []).filter(function (x) { return x.id === b.dataset.k; })[0]; close(); if (p) done(p); };
      draw();
    });
  }

  // ---------- Commandes : non traitées, en cours, reçues (demande du propriétaire, 05/12/2026) ----------
  var ordTab = 'nouvelle';
  function viewOrders() {
    var a = A(), esc = a.esc, D = null, shown = 30;
    var TABS = [['nouvelle', 'Non traitées', 'Aucune commande à traiter. Touchez « Nouvelle commande » pour en préparer une.'], ['encours', 'En cours', 'Aucune commande en cours : rien d\'envoyé ni de reçu en partie.'], ['recue', 'Reçues', 'Aucune commande reçue pour le moment.'], ['retour', 'Retours', 'Aucun retour au fournisseur pour le moment. Dans une commande reçue, touchez « Retour ».'], ['annulee', 'Annulées', 'Aucune commande annulée.']];
    a.shell('achats', '<div class="stack"><div class="head"><div><h1>Commandes</h1><div class="muted">Les commandes aux fournisseurs : à traiter, en cours, reçues. On les ouvre pour tout voir et tout modifier.</div></div>' + (canBuy() ? '<button class="btn ach-go" id="cNew">Nouvelle commande</button>' : '') + '</div><div class="chips ach-tabs" id="cF"></div><div class="stack" id="cL"><div class="card"><div class="empty">Chargement…</div></div></div><div id="cMore"></div></div>');
    var draw = function () {
      var box = document.getElementById('cL'), cf = document.getElementById('cF'); if (!box || !D) return;
      /* 4e onglet « Retours » (demande du propriétaire, 05/12/2026) : les commandes dont une partie est repartie chez le fournisseur. */
      var retP = function (x, pid) { var no = x.o.no || x.oid, t = 0; D.pur.forEach(function (p) { if (p.flow === 2 && p.order === no && p.supplierId === x.sid) (p.returns || []).forEach(function (r) { if (!pid || r.pid === pid) t += r.qty || 0; }); }); return t; };
      var retQ = function (x, i) { return Math.max(i.ret || 0, retP(x, i.pid)); }, hasRet = function (x) { return (x.o.items || []).some(function (i) { return i.ret > 0; }) || retP(x) > 0; };
      var all = ordList(D, true), n = {}; all.forEach(function (x) { var st = ordState(x.o); n[st] = (n[st] || 0) + 1; if (hasRet(x)) n.retour = (n.retour || 0) + 1; });
      cf.innerHTML = TABS.filter(function (t) { return t[0] !== 'annulee' || n.annulee; }).map(function (t) { return '<button type="button" class="chip' + (ordTab === t[0] ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + ' · ' + (n[t[0]] || 0) + '</button>'; }).join('');
      var l = all.filter(function (x) { return ordTab === 'retour' ? hasRet(x) : ordState(x.o) === ordTab; }), tab = TABS.filter(function (t) { return t[0] === ordTab; })[0];
      box.innerHTML = l.length ? l.slice(0, shown).map(function (x, k) {
        var o = x.o, st = ordSt(o), amt = ordAmt(o), href = '#/achats/c/' + encodeURIComponent(x.sid) + '/' + encodeURIComponent(x.oid), its = o.items || [];
        return '<div class="card ach-oc" data-oc="' + k + '"><a class="ach-och" href="' + href + '"><div class="grow"><b>' + esc(o.no || x.oid) + '</b> · ' + esc(x.sup.name || 'Fournisseur') + '<div class="small muted">' + (o.createdAt ? esc(a.cap(a.D_DAY.format(new Date(o.createdAt)))) + ' · ' : '') + plural(st.n, 'produit') + ' · ' + plural(st.pcs, 'pièce') + ' · ' + (amt ? a.fmt(amt) + ' F' : 'sans prix') + (o.sentAt ? ' · envoyée' : '') + '</div></div><div class="row ach-bd">' + ordBadges(o) + '</div></a>' +
          '<div class="ach-oi">' + its.slice(0, 4).map(function (i) { return '<div><b>' + qf(i.qty) + ' ×</b> ' + esc(i.name) + (i.ref ? ' <span class="muted">· ' + esc(i.ref) + '</span>' : '') + (i.got ? ' <span class="ach-got">reçu ' + qf(i.got) + '</span>' : '') + (retQ(x, i) ? ' <span class="ach-got ach-rt">rendu ' + qf(retQ(x, i)) + '</span>' : '') + (i.cost ? ' <span class="muted">· ' + a.fmt(i.cost) + ' F</span>' : '') + '</div>'; }).join('') + (its.length > 4 ? '<div class="muted">… et ' + (its.length - 4) + ' autre' + (its.length - 4 > 1 ? 's' : '') + '</div>' : '') + '</div>' +
          '<div class="ach-act"><a class="btn sm ach-open" href="' + href + '">' + (o.closed || !canBuy() ? 'Ouvrir' : 'Ouvrir et modifier') + '</a>' + (canBuy() && !o.cancelled && st.got > 0 ? '<a class="btn sm ghost ach-retb" href="' + href + '" data-ret="' + esc(x.oid) + '">Retour</a>' : '') + (window.SU_FIND ? window.SU_FIND.docBar(['pdf', 'print', 'wa', 'share'], { cancel: canBuy() && !o.cancelled && !o.closed && !(st.got > 0), pay: canBuy() && !o.cancelled && !o.closed }) : '') + '</div>' + (function () { var ad = advPaid(D, x.sid, o, x.oid); return ad ? '<div class="small" style="color:var(--vert);margin-top:4px">💰 ' + advTxt(x.o, ad) + (st.got > 0 ? '' : ' · pas encore reçue') + '</div>' : ''; })() + '</div>';
      }).join('') : '<div class="card"><div class="empty">' + tab[2] + '</div></div>';
      document.getElementById('cMore').innerHTML = l.length > shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(l.length - shown) + ' restantes)</button>' : '';
      var mb = document.getElementById('moreBtn'); if (mb) mb.onclick = function () { shown += 30; draw(); };
      [].forEach.call(box.querySelectorAll('[data-oc]'), function (c) { var x = l[+c.dataset.oc], bar = c.querySelector('.doc-bar'); if (!x || !bar || !window.SU_FIND) return;
        window.SU_FIND.bindDocBar(bar, function () { return ordPdf(x.o, x.sup); }, 'Bon-de-commande-' + (x.o.no || x.oid) + '.pdf', ordMsg(x.o, x.sup), supIn(x.sup), function () { XC = x.oid; location.hash = c.querySelector('.ach-och').getAttribute('href'); }, function () { advSheet(D, x.sid, x.oid); });
        bar.addEventListener('click', function (e) { var b = e.target.closest('[data-doc="wa"],[data-doc="share"]'); if (b && canBuy()) markSent(D, x.sid, x.oid); }); });
    };
    document.getElementById('cF').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; ordTab = b.dataset.t; shown = 30; draw(); };
    document.getElementById('cL').addEventListener('click', function (e) { var b = e.target.closest('[data-ret]'); if (b) RET = b.dataset.ret; });
    var nb = document.getElementById('cNew'); if (nb) nb.onclick = function () { buySheet(D); };
    watchPurchases(function (d) { D = d; draw(); });
  }

  // ---------- Page d'une commande : produits, prix du fournisseur, réception ----------
  function viewOrder(arg) {
    var a = A(), esc = a.esc, S = window.SU_STOCK, pp = String(arg).split('/'), sid = decodeURIComponent(pp[0] || ''), oid = decodeURIComponent(pp.slice(1).join('/')), D = null, prods = [], ED = null, busy = false, stkUp = function () {};
    a.shell('achats', '<div class="stack" id="ov"><div class="card"><div class="empty">Chargement…</div></div></div>');
    var sendSheet = function (o, sup) {
      a.sheet('<h2>Commande enregistrée</h2><div class="small muted">' + esc(o.no || oid) + ' · ' + esc(sup.name || '') + ' · ' + plural(ordSt(o).n, 'produit') + '</div>' +
        (supIn(sup) ? '<button class="btn full wa" id="sW">Envoyer au fournisseur</button><div class="small muted">' + 'Le bon de commande part du numéro de l\'entreprise, sans sortir du logiciel.' + '</div>' : '<div class="ach-np">Ce fournisseur n\'a pas de numéro WhatsApp. Envoyez-lui le bon de commande en PDF, ou ajoutez son numéro sur sa fiche.</div>') +
        '<div class="small muted">Ou le bon de commande en PDF :</div><div id="sDoc">' + (window.SU_FIND ? window.SU_FIND.docBar(['pdf', 'print', 'wa']) : '') + '</div>', function (el) {
        var w = el.querySelector('#sW'); if (w) w.onclick = function () { ordSend(D, sid, oid, w); };
        if (window.SU_FIND) window.SU_FIND.bindDocBar(el.querySelector('#sDoc'), function () { return ordPdf(o, sup); }, 'Bon-de-commande-' + (o.no || oid) + '.pdf', ordMsg(o, sup), supIn(sup));
      });
    };
    /* Valider l'achat : on montre le détail (reçu × prix, frais, remise, total), puis un seul bouton. */
    var validSheet = function () {
      var o = ordOf(D, sid, oid), sup = D && D.sup[sid]; if (!o || !sup || !ordReady(o) || !canBuy()) return;
      var R = ordSum(o), TV = window.SU_TVA, I = null, agro = SU_ACT_OF(R.L.map(function (i) { return { cat: i.cat, qty: r3((i.got || 0) - (i.bil || 0)), price: i.cost }; })) === 'agro';
      a.sheet('<h2>Valider l\'achat</h2><div class="small muted">' + esc(o.no || oid) + ' · ' + esc(sup.name || '') + ' · ce qui est reçu, avec ses prix.</div><div class="card list">' +
        R.L.map(function (i) { var n = r3((i.got || 0) - (i.bil || 0)); return '<div class="item"><span class="grow">' + esc(i.name) + '<div class="small muted">' + qf(n) + ' × ' + a.fmt(i.cost) + ' F</div></span><b>' + a.fmt(Math.round(n * i.cost)) + ' F</b></div>'; }).join('') +
        (o.ship ? '<div class="item"><span class="grow muted">Transport, douane, autres frais</span><span>' + a.fmt(o.ship) + ' F</span></div>' : '') + (o.discount ? '<div class="item"><span class="grow muted">Remise du fournisseur</span><span>− ' + a.fmt(o.discount) + ' F</span></div>' : '') +
        '<div class="item"><b class="grow" id="vTl">Total de l\'achat</b><b style="font-size:18px" id="vTot">' + a.fmt(R.total) + ' F</b></div></div>' + (TV ? TV.box({ agro: agro, ref: o.invoiceRef || '', day: '' }) : '') +
        '<div class="ach-np">Après la validation, cet achat compte dans ce que vous devez au fournisseur. Pour le corriger ensuite : « Retour au fournisseur », ou le gérant l\'annule pour le refaire.</div>' +
        '<button class="btn full" id="vGo">Valider l\'achat</button><button class="btn ghost full" id="vNo">Plus tard</button>', function (el, close) {
        el.querySelector('#vNo').onclick = close;
        /* La TVA porte sur les articles moins la remise ; le transport et la douane ont leurs propres papiers (le montant se corrige à la main). */
        if (TV) I = TV.bind(el, { agro: agro, ref: o.invoiceRef || '', base: function () { return R.total; }, vbase: function () { return R.sum - (o.discount || 0); }, on: function (r) { el.querySelector('#vTl').textContent = r.how === 'plus' ? 'Total hors TVA' : r.how === 'dans' ? 'Total, TVA comprise' : 'Total de l\'achat'; el.querySelector('#vGo').textContent = 'Valider l\'achat · ' + a.fmt(r.total) + ' F'; } });
        el.querySelector('#vGo').onclick = function () {
          var btn = this, o2 = ordOf(D, sid, oid), V = I ? I.get() : null; if (!o2 || !ordReady(o2)) { close(); return; } if (V && V.err) return a.toast(V.err); if (ordSum(o2).total !== R.total) { close(); return a.toast('La commande a changé : ouvrez de nouveau « Valider l\'achat »'); } btn.disabled = true;
          validateBuy(sid, oid, o2, sup, V).then(function (r) { close(); ED = null; a.toast(r ? 'Achat ' + r.no + ' validé : ' + a.fmt(r.total) + ' F' : 'Rien à valider'); draw(); })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
    };
    var draw = function () {
      var el = document.getElementById('ov'); if (!el || !D) return;
      var sup = D.sup[sid], o = ordOf(D, sid, oid);
      if (!sup || !o) { el.innerHTML = '<a href="#/achats" class="small">‹ Achats</a><div class="card"><div class="empty">Commande introuvable.</div></div>'; return; }
      var st = ordSt(o), open = !o.closed, canB = canBuy() && open, LP = lastPriceMap(D, sid), t = o.createdAt ? a.cap(a.D_DAY.format(new Date(o.createdAt))) : '';
      if (!ED) ED = { c: {}, ship: o.ship ? String(o.ship) : '', disc: o.discount ? String(o.discount) : '', ref: o.invoiceRef || '' };
      var costOf = function (i) { return ED.c[i.pid] !== undefined ? Math.max(0, Math.round(num(ED.c[i.pid]))) : (i.cost || 0); };
      var hint = function (i) { var lp = LP[i.pid], any = !lp && S && S.costOf ? S.costOf(i.pid) : 0, c = costOf(i), ref = lp ? lp.cost : any; if (!ref) return ['', 0]; var up = c > 0 && c > ref * 1.1 ? Math.round((c / ref - 1) * 100) : 0; return [(lp ? 'dernier prix chez lui : ' : 'dernier prix d\'achat : ') + a.fmt(ref) + ' F' + (up ? ' · + ' + up + ' % : à vérifier' : ''), up]; };
      el.innerHTML = '<a href="#/achats" class="small">‹ Achats</a><div class="head"><div><h1 style="font-size:22px">' + esc(o.no || oid) + '</h1><div class="muted small"><a href="#/achats/f/' + esc(sid) + '">' + esc(sup.name || 'Fournisseur') + '</a> · ' + esc(o.site || '') + (t ? ' · ' + esc(t) : '') + '</div></div><div class="row" style="gap:6px;flex-wrap:wrap">' + ordBadges(o) + '</div></div>' +
        (o.cancelled ? '<div class="note">Commande annulée : rien n\'a été reçu.</div>' : o.closed ? '<div class="note">Commande terminée : tout ce qui est arrivé est passé en achat.</div>' : '') +
        (canB && ordReady(o) ? '<div class="ach-val"><div><b>C\'est reçu et les prix sont là.</b> Vérifiez, puis validez : l\'achat comptera dans la dette.</div><button class="btn full" id="oVal">Valider l\'achat · ' + a.fmt(ordSum(o).total) + ' F</button></div>' : '') +
        '<div class="card"><div class="card-h"><span>Produits commandés<span class="muted small" style="display:block;font-weight:500">' + plural(st.n, 'produit') + ' · ' + plural(st.pcs, 'pièce') + '</span></span>' + (canB ? '<button type="button" class="ach-mini" id="oAdd">Ajouter un produit</button>' : '') + '</div>' + (open ? '<div class="ach-stt" id="oStk" hidden></div>' : '') + '<div class="list">' +
        o.items.map(function (i, k) {
          var c = costOf(i);
          return '<div class="item ach-ol"><div class="grow">' + (canB && !i.got ? '<button type="button" class="x-btn btn-retirer ach-rx" data-x="' + k + '" aria-label="Retirer ' + esc(i.name) + ' de la commande">Retirer</button>' : '') + '<div class="ellipsis"><b>' + esc(i.name) + '</b></div><div class="small muted">' + esc([i.ref ? 'Réf. ' + i.ref : '', i.got ? 'reçu ' + qf(i.got) + ' sur ' + qf(i.qty) : '', i.ret ? 'rendu au fournisseur ' + qf(i.ret) : ''].filter(Boolean).join(' · ')) + '</div>' + cliLine(i) + (open ? '<div class="ach-stk" data-s="' + k + '"></div>' : '') + (canBuy() ? '<div class="ach-hint" data-h="' + k + '"></div>' : '') + (canB ? '<button type="button" class="ach-mini" data-o="' + k + '">Rupture, changement, retour</button>' : '') + '</div>' +
            (canB ? '<div class="qty"><button type="button" class="icon-btn" data-m="' + k + '" aria-label="Moins">−</button><button type="button" class="qv" data-e="' + k + '" aria-label="Changer la quantité">' + qf(i.qty) + '</button><button type="button" class="icon-btn" data-p="' + k + '" aria-label="Plus">+</button></div>' : '<b>× ' + qf(i.qty) + '</b>') +
            (canBuy() ? (canB ? '<input class="input ach-pi" type="number" inputmode="numeric" min="0" placeholder="Prix" value="' + (ED.c[i.pid] !== undefined ? esc(ED.c[i.pid]) : (i.cost || '')) + '" data-c="' + esc(i.pid) + '" aria-label="Prix du fournisseur pour ' + esc(i.name) + '">' : '<span class="muted">' + (i.cost ? a.fmt(i.cost) + ' F' : '—') + '</span>') + '<b class="ach-lt" data-t="' + k + '">' + (c ? a.fmt(Math.round(i.qty * c)) + ' F' : '—') + '</b>' : '') +
            '</div>';
        }).join('') +
        (canB ? '<div class="item ach-fr"><span class="grow">Transport, douane, autres frais</span><input class="input ach-pi" id="oShip" type="number" inputmode="numeric" min="0" placeholder="0" value="' + esc(ED.ship) + '" aria-label="Transport, douane, autres frais"></div>' +
          '<div class="item ach-fr"><span class="grow">Remise du fournisseur</span><input class="input ach-pi" id="oDisc" type="number" inputmode="numeric" min="0" placeholder="0" value="' + esc(ED.disc) + '" aria-label="Remise du fournisseur"></div>' +
          '<div class="item ach-fr"><span class="grow">N° de sa facture</span><input class="input" id="oRef" style="width:150px" maxlength="40" value="' + esc(ED.ref) + '" aria-label="Numéro de la facture du fournisseur"></div>' : '') +
        (canBuy() && open ? '<div class="item"><b class="grow">Total (calculé tout seul)</b><b id="oTot" style="font-size:18px">—</b></div>' : '') + '</div></div>' +
        (canB ? '<div class="ach-np" id="oNote"></div>' + (o.items.some(function (i) { return !(costOf(i) > 0) && ((LP[i.pid] && LP[i.pid].cost) || (S && S.costOf && S.costOf(i.pid))); }) ? '<button type="button" class="btn ghost full" id="oFill">Mettre les prix actuels là où il n\'y en a pas</button>' : '') + '<button class="btn full" id="oSave">Enregistrer les prix</button>' : '') +
        (canRecv() && open && st.rest > 0 ? '<button class="btn ghost full" id="oRec">Réceptionner (le stock monte)</button>' : '') +
        (canBuy() && !o.cancelled && st.got > 0 ? '<button class="btn ghost full ach-retb" id="oRet">Retour au fournisseur</button>' : '') +
        (open ? (supIn(sup) ? '<button class="btn full wa" id="oWa">Envoyer au fournisseur</button><div class="small muted">' + 'Le bon de commande part du numéro de l\'entreprise, sans sortir du logiciel.' + (o.sentAt ? ' Déjà envoyée le ' + esc(a.cap(a.D_DAY.format(new Date(o.sentAt)))) + '.' : '') + '</div>' : (canBuy() ? '<div class="small muted">Pas de numéro WhatsApp pour ce fournisseur. <button type="button" class="ach-mini" id="oTel">Ajouter son numéro</button></div>' : '')) +
          '<div class="small muted">Bon de commande, sans prix : voir, imprimer, envoyer, partager, payer la commande' + (canB && !(st.got > 0) ? ', annuler' : '') + '</div><div id="oDoc">' + (window.SU_FIND ? window.SU_FIND.docBar(['pdf', 'print', 'wa', 'share'], { cancel: canB && !(st.got > 0), pay: canB }) : '') + '</div>' + (function () { var ad = advPaid(D, sid, o, oid); return ad ? '<div class="note small">💰 <b>' + advTxt(o, ad) + '</b>' + (st.got > 0 ? '' : ' · marchandise pas encore reçue') + '. À la validation de l\'achat, cette somme est déjà comptée comme payée.</div>' : ''; })() +
          (canBuy() && !o.sentAt ? '<button type="button" class="ach-mini" id="oSent">Noter : déjà envoyée au fournisseur</button>' : '') : '') +
        ((o.bills || []).length ? '<div class="card"><div class="card-h">Achats créés avec cette commande</div><div class="list">' + window.SU_NEUF(o.bills, function (b) { return b.at; }).map(function (b) { return '<a class="item" href="#/achats/' + encodeURIComponent(b.id) + '"><span class="grow"><b>' + esc(b.no) + '</b>' + (b.at ? ' · ' + esc(a.cap(a.D_DAY.format(new Date(b.at)))) : '') + '</span>' + (b.cancelled ? '<span class="badge grey">annulé pour correction</span>' : '<b>' + a.fmt(b.total) + ' F</b>') + '</a>'; }).join('') + '</div></div>' : '') +
        (o.cancelled && o.cancelReason ? '<div class="small muted">Motif de l\'annulation : ' + esc(o.cancelReason) + '</div>' : '') + ''; /* « Annuler » est la 5e touche de la barre (13/12/2026) */
      var on = function (id, f) { var b = el.querySelector('#' + id); if (b) b.onclick = f; };
      var sumUp = function () {
        var tot = 0, miss = 0; o.items.forEach(function (i, k) { var c = costOf(i), tx = el.querySelector('[data-t="' + k + '"]'), hx = el.querySelector('[data-h="' + k + '"]'), h = hx ? hint(i) : null; if (c > 0) tot += Math.round(i.qty * c); else miss++; if (tx) tx.textContent = c ? a.fmt(Math.round(i.qty * c)) + ' F' : '—'; if (hx) { hx.textContent = h[0]; hx.classList.toggle('up', !!h[1]); } });
        var ship = Math.max(0, Math.round(num(ED.ship))), disc = Math.max(0, Math.round(num(ED.disc))), tx2 = el.querySelector('#oTot'), nt = el.querySelector('#oNote');
        if (tx2) tx2.textContent = tot || ship ? a.fmt(Math.max(0, tot + ship - disc)) + ' F' : '—';
        if (nt) nt.innerHTML = (miss ? 'Il reste <b>' + miss + ' prix</b> à mettre. ' : 'Tous les prix sont là. ') + (st.wait > 0 ? 'Quand les prix de ce qui est reçu sont là, vous validez l\'achat : c\'est là qu\'il compte dans la dette.' : 'Tout reste modifiable. La dette ne compte qu\'une fois la marchandise reçue et l\'achat validé.');
      };
      sumUp(); stkUp = function () { stkPaint(el, o, prods); }; stkUp();
      [].forEach.call(el.querySelectorAll('[data-c]'), function (inp) { inp.oninput = function () { ED.c[inp.dataset.c] = inp.value; ED.dirty = true; sumUp(); }; });
      var bindIn = function (id, k) { var x = el.querySelector('#' + id); if (x) x.oninput = function () { ED[k] = x.value; ED.dirty = true; sumUp(); }; };
      bindIn('oShip', 'ship'); bindIn('oDisc', 'disc'); bindIn('oRef', 'ref');
      var mut = function (fn, msg) {
        if (busy) return; var o2 = ordOf(D, sid, oid); if (!o2 || o2.closed) return; if (fn(o2) === false) return; busy = true;
        saveOrd(sid, oid, o2).then(function () { busy = false; if (msg) a.toast(msg); }, function (e) { busy = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
      };
      var setQ = function (k, n) { mut(function (o2) { var i = o2.items[k]; if (!i) return false; n = r3(n); if (n < (i.got || 0)) { a.toast('Déjà reçu ' + qf(i.got) + ' : on ne peut pas mettre moins'); return false; } if (!(n > 0)) { if (o2.items.length < 2) { a.toast('Gardez au moins un produit, ou annulez la commande'); return false; } o2.items.splice(k, 1); } else i.qty = n; }); };
      [].forEach.call(el.querySelectorAll('[data-m]'), function (b) { b.onclick = function () { var i = o.items[+b.dataset.m]; if (i) setQ(+b.dataset.m, i.qty - 1); }; });
      [].forEach.call(el.querySelectorAll('[data-p]'), function (b) { b.onclick = function () { var i = o.items[+b.dataset.p]; if (i) setQ(+b.dataset.p, i.qty + 1); }; });
      [].forEach.call(el.querySelectorAll('[data-x]'), function (b) { b.onclick = function () { setQ(+b.dataset.x, 0); }; });
      [].forEach.call(el.querySelectorAll('[data-e]'), function (b) { b.onclick = function () { var k = +b.dataset.e, i = o.items[k]; if (!i) return;
        a.sheet('<h2>' + esc(i.name) + '</h2><label class="field"><span>Quantité commandée</span><input class="input" id="qN" type="number" inputmode="decimal" step="any" min="0" value="' + i.qty + '"></label><button class="btn full" id="qOk">Valider</button>', function (e2, c2) { e2.querySelector('#qOk').onclick = function () { setQ(k, num(e2.querySelector('#qN').value)); c2(); }; }); }; });
      on('oAdd', function () { buySheet(D, { edit: { sid: sid, oid: oid } }); });
      on('oFill', function () { o.items.forEach(function (i) { if (costOf(i) > 0) return; var c = (LP[i.pid] && LP[i.pid].cost) || (S && S.costOf ? S.costOf(i.pid) : 0); if (c > 0) ED.c[i.pid] = String(c); }); ED.dirty = true; draw(); a.toast('Prix actuels mis : vérifiez, puis « Enregistrer les prix »'); });
      on('oRec', function () { recvSheet(D, sid, oid, prods, function (o3) { ED = null; draw(); if (o3 && ordReady(o3)) validSheet(); }); });
      on('oVal', function () { if (ED && ED.dirty) return a.toast('Enregistrez d\'abord les prix que vous venez de changer'); validSheet(); });
      /* Trier une ligne : le fournisseur n'en a plus, un autre produit à la place, ou une quantité reçue à corriger (une partie repart). */
      var lineSheet = function (k) {
        var i = o.items[k]; if (!i) return; var rest = r3((i.qty || 0) - (i.got || 0)), unb = r3((i.got || 0) - (i.bil || 0)), site = o.gotSite || o.site || sitesL()[0];
        a.sheet('<h2>' + esc(i.name) + '</h2><div class="small muted">' + esc([i.ref ? 'Réf. ' + i.ref : '', 'commandé ' + qf(i.qty), 'reçu ' + qf(i.got || 0), i.bil ? 'déjà en achat ' + qf(i.bil) : ''].filter(Boolean).join(' · ')) + '</div>' +
          (rest > 0 ? '<div class="ach-box"><b>Il reste ' + qf(rest) + ' à recevoir</b><button class="btn ghost full" id="lOut">Le fournisseur n\'en a plus : ' + (i.got ? 'le reste ne viendra pas' : 'on retire ce produit') + '</button><button class="btn ghost full" id="lRep">Remplacer par un autre produit</button></div>' : '') +
          (unb > 0 ? '<div class="ach-box"><b>Reçu, pas encore en achat : ' + qf(unb) + '</b><label class="field"><span>Quantité vraiment gardée (mettez moins si une partie repart chez le fournisseur)</span><input class="input" id="lG" type="number" inputmode="decimal" step="any" min="' + (i.bil || 0) + '" value="' + (i.got || 0) + '"></label><button class="btn full" id="lGo">Corriger la quantité reçue</button><div class="small muted">Le stock est corrigé tout de suite (' + esc(site) + ').</div></div>' : '') +
          (i.bil ? '<div class="ach-np">Déjà passé en achat : ' + qf(i.bil) + '. Pour un retour, ouvrez l\'achat (en bas de la page) puis « Retour au fournisseur ».</div>' : '') +
          (!rest && !unb && !i.bil ? '<div class="ach-np">Rien à trier sur cette ligne.</div>' : ''),
          function (e2, c2) {
            var b1 = e2.querySelector('#lOut'), b2 = e2.querySelector('#lRep'), b3 = e2.querySelector('#lGo');
            if (b1) b1.onclick = function () { c2(); mut(function (o2) { var x = o2.items[k]; if (!x || x.pid !== i.pid) return false;
              if (!(x.got > 0)) { if (o2.items.length < 2) { a.toast('C\'est le seul produit : annulez plutôt la commande'); return false; } o2.items.splice(k, 1); } else x.qty = x.got;
              if (ordDone(o2)) { o2.closed = true; o2.closedAt = Date.now(); }
              a.log('achat', a.myName() + ' : ' + i.name + ' en rupture chez ' + (sup.name || '') + ', le reste ne viendra pas (commande ' + (o2.no || oid) + ')'); }, 'C\'est noté : ce produit ne viendra pas'); };
            if (b2) b2.onclick = function () { pickProduct(prods, 'Remplacer ' + i.name, function (p) { c2(); mut(function (o2) { /* par-dessus (règle du Retour, v956) : le Retour ramène à la ligne ; le produit choisi, elle se ferme */ var x = o2.items[k]; if (!x || x.pid !== i.pid) return false; var n = r3((x.qty || 0) - (x.got || 0));
              if (!(n > 0)) return false; if (p.id === x.pid) { a.toast('C\'est le même produit'); return false; }
              if (x.got > 0) x.qty = x.got; else o2.items.splice(k, 1);
              var y = o2.items.filter(function (z) { return z.pid === p.id; })[0]; if (y) y.qty = r3((y.qty || 0) + n); else o2.items.push({ pid: p.id, name: p.name, ref: p.ref || '', cat: p.cat || '', qty: n, got: 0, bil: 0, cost: 0 });
              a.log('achat', a.myName() + ' a remplacé ' + i.name + ' par ' + p.name + ' (' + qf(n) + ') sur la commande ' + (o2.no || oid)); }, 'Produit remplacé : mettez son prix'); }); };
            if (b3) b3.onclick = function () {
              var n = r3(num(e2.querySelector('#lG').value)), btn = this, delta = r3(n - (i.got || 0));
              if (n < (i.bil || 0)) return a.toast('Pas moins que ce qui est déjà en achat (' + qf(i.bil) + ')');
              if (!delta) { c2(); return; }
              btn.disabled = true;
              S.applyMove(i.pid, site, delta > 0 ? 'entree' : 'sortie', Math.abs(delta), (delta > 0 ? 'Achat ' : 'Retour au fournisseur avant validation · ') + (o.no || oid) + ' · ' + (sup.name || ''), o.no || oid).then(function () {
                var o2 = ordOf(D, sid, oid), x = o2 && o2.items[k]; if (!x || x.pid !== i.pid) throw { message: 'la ligne a changé, rouvrez-la' };
                x.got = n; if (n > (x.qty || 0)) x.qty = n; if (ordDone(o2)) { o2.closed = true; o2.closedAt = Date.now(); }
                return saveOrd(sid, oid, o2);
              }).then(function () { a.log('achat', a.myName() + ' a corrigé la quantité reçue de ' + i.name + ' : ' + qf(i.got || 0) + ' → ' + qf(n) + ' (commande ' + (o.no || oid) + '), le stock suit'); c2(); a.toast('Quantité reçue corrigée : le stock suit'); })
                .catch(function (e) { btn.disabled = false; a.toast(e && e.message === 'NEG' ? 'Stock insuffisant : une partie est déjà vendue' : 'Refusé (' + (e.code || e.message || 'erreur') + ')'); });
            };
          });
      };
      [].forEach.call(el.querySelectorAll('[data-o]'), function (b) { b.onclick = function () { lineSheet(+b.dataset.o); }; });
      on('oWa', function () { ordSend(D, sid, oid, this); });
      on('oRet', function () { retSheet(D, sid, oid, function () { ED = null; draw(); }); });
      on('oSent', function () { markSent(D, sid, oid).then(function () { a.toast('Noté : commande envoyée'); }); });
      on('oTel', function () { supplierSheet(sup); });
      on('oSave', function () {
        var btn = this, o2 = ordOf(D, sid, oid); if (!o2 || busy) return;
        o2.items.forEach(function (i) { if (ED.c[i.pid] !== undefined) i.cost = Math.max(0, Math.round(num(ED.c[i.pid]))); });
        var ship = Math.max(0, Math.round(num(ED.ship))), disc = Math.max(0, Math.round(num(ED.disc))), sum = o2.items.reduce(function (t2, i) { return t2 + Math.round((i.qty || 0) * (i.cost || 0)); }, 0);
        if (disc > sum + ship) return a.toast('La remise est plus grande que le total');
        o2.ship = ship; o2.discount = disc; o2.invoiceRef = String(ED.ref || '').trim().slice(0, 40);
        btn.disabled = true; busy = true;
        saveOrd(sid, oid, o2).then(function () { a.log('achat', a.myName() + ' a écrit les prix du fournisseur sur la commande ' + (o2.no || oid) + ' (' + (sup.name || '') + ')'); })
          .then(function () { ED = null; busy = false; a.toast('Prix enregistrés'); draw(); if (ordReady(o2)) validSheet(); })
          .catch(function (e) { busy = false; btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
      });
      /* Annuler la commande : motif obligatoire (demande du propriétaire, 13/12/2026) ; seulement si rien n'est encore reçu. */
      var ordX = function () { a.sheet('<h2>Annuler la commande ' + esc(o.no || oid) + '</h2><p class="muted" style="margin:0">' + esc(sup.name || 'Fournisseur') + ' · rien n\'a encore été reçu.' + (advPaid(D, sid, o, oid) ? ' Attention : ' + a.fmt(advPaid(D, sid, o, oid)) + ' F ont déjà été payés pour cette commande ; ils restent notés chez ce fournisseur (à récupérer ou à reporter sur une prochaine commande).' : '') + '</p><label class="field"><span>Motif (obligatoire)</span><input class="input" id="oxW" maxlength="120" placeholder="Erreur, fournisseur n\'en a plus, commande refaite…"></label><button class="btn danger full" id="oxGo">Annuler la commande</button>', function (e2, c2) {
        e2.querySelector('#oxGo').onclick = function () { var why = e2.querySelector('#oxW').value.trim(); if (why.length < 3) { e2.querySelector('#oxW').focus(); return a.toast('Écrivez le motif : sans motif, la commande n\'est pas annulée'); } c2();
          mut(function (o2) { if (ordSt(o2).got > 0) { a.toast('Une partie est déjà reçue : on ne peut plus annuler'); return false; } o2.closed = true; o2.cancelled = true; o2.cancelReason = why; o2.cancelAt = Date.now(); o2.cancelBy = a.S.email; a.log('annulation', a.myName() + ' a annulé la commande ' + (o2.no || oid) + ' (' + (sup.name || '') + ') : ' + why); }, 'Commande annulée'); };
      }); };
      var dc = el.querySelector('#oDoc'); if (dc && window.SU_FIND) { window.SU_FIND.bindDocBar(dc, function () { return ordPdf(o, sup); }, 'Bon-de-commande-' + (o.no || oid) + '.pdf', ordMsg(o, sup), supIn(sup), ordX, function () { advSheet(D, sid, oid); }); dc.addEventListener('click', function (e) { var b = e.target.closest('[data-doc="wa"],[data-doc="share"]'); if (b && canBuy()) markSent(D, sid, oid); }); }
      if (SEND && SEND === oid) { SEND = ''; sendSheet(o, sup); }
      if (VALID && VALID === oid) { VALID = ''; if (ordReady(o)) validSheet(); }
      if (XC && XC === oid) { XC = ''; if (canB && !(st.got > 0) && !o.cancelled) ordX(); }
      if (RET && RET === oid) { RET = ''; if (canBuy() && !o.cancelled && st.got > 0) retSheet(D, sid, oid, function () { ED = null; draw(); }); }
    };
    if (S && S.watchProducts) S.watchProducts(function (l) { prods = l || []; stkUp(); });
    watchPurchases(function (d) { D = d; draw(); });
  }

  // ---------- Fournisseurs ----------
  function supplierSheet(s, done) {
    var a = A(), esc = a.esc, isNew = !s; s = s || {};
    a.sheet('<h2>' + (isNew ? 'Nouveau fournisseur' : 'Modifier le fournisseur') + '</h2>' +
      '<label class="field"><span>Nom</span><input class="input" id="sN" maxlength="80" value="' + esc(s.name || '') + '"></label>' +
      '<label class="field"><span>Téléphone</span><input class="input" id="sP" type="tel" maxlength="25" value="' + esc(s.phone || '') + '"></label>' +
      '<label class="field"><span>Ce qu\'il fournit, adresse, NINEA</span><input class="input" id="sT" maxlength="200" value="' + esc(s.note || '') + '"></label>' +
      '<label class="field"><span>Délai de livraison habituel, en jours (pour conseiller les quantités)</span><input class="input" id="sD" type="number" inputmode="numeric" min="0" max="365" value="' + (+s.delay || '') + '"></label>' +
      '<button class="btn full" id="sGo">Enregistrer</button>',
      function (el, close) {
        el.querySelector('#sGo').onclick = function () {
          var n = el.querySelector('#sN').value.trim(); if (n.length < 2) return a.toast('Écrivez le nom');
          var ref = isNew ? a.db.collection('suppliers').doc() : a.db.collection('suppliers').doc(s.id);
          ref.set({ name: n, phone: el.querySelector('#sP').value.trim(), note: el.querySelector('#sT').value.trim(), delay: Math.max(0, Math.min(365, Math.round(+el.querySelector('#sD').value || 0))), updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true })
            .then(function () { close(); a.toast('Fournisseur enregistré'); if (done) done(ref.id, n); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function viewSuppliers() {
    var a = A(), esc = a.esc;
    a.shell('achats', '<div class="stack"><a href="#/achats" class="small">‹ Achats</a><div class="head"><h1>Fournisseurs</h1>' + (canBuy() ? '<button class="btn" id="fN">' + 'Nouveau fournisseur</button>' : '') + '</div><div class="card list" id="fL"><div class="empty">Chargement…</div></div></div>');
    var b = document.getElementById('fN'); if (b) b.onclick = function () { supplierSheet(null); };
    watchPurchases(function (D) {
      var due = {}; D.pur.forEach(function (p) { due[p.supplierId] = (due[p.supplierId] || 0) + p.left; }); /* l'avance (payé en trop dans l'ancien logiciel) est déjà dans oldCredit, déduite juste après */
      Object.keys(D.sup).forEach(function (k) { if (D.sup[k].oldCredit) due[k] = (due[k] || 0) - D.sup[k].oldCredit; });
      var l = Object.keys(D.sup).map(function (k) { return D.sup[k]; }).sort(function (x, y) { return (due[y.id] || 0) - (due[x.id] || 0) || String(x.name).localeCompare(String(y.name), 'fr'); });
      var el = document.getElementById('fL'); if (!el) return;
      el.innerHTML = l.length ? l.map(function (s) { return '<a class="item" href="#/achats/f/' + esc(s.id) + '"><span class="avatar">' + esc(String(s.name).slice(0, 2).toUpperCase()) + '</span><div class="grow"><b>' + esc(s.name) + '</b><div class="small muted">' + esc(s.phone || '') + (s.note ? ' · ' + esc(s.note) : '') + '</div></div>' + (due[s.id] > 0 ? '<span class="badge out">je dois ' + a.fmt(due[s.id]) + '</span>' : due[s.id] < 0 ? '<span class="badge">il me doit ' + a.fmt(-due[s.id]) + '</span>' : '<span class="badge grey">à jour</span>') + '</a>'; }).join('') : '<div class="empty">Aucun fournisseur.</div>';
    });
  }
  function viewSupplier(id) {
    var a = A(), esc = a.esc;
    a.shell('achats', '<div class="stack" id="fv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    watchPurchases(function (D) {
      var el = document.getElementById('fv'); if (!el) return;
      var s = D.sup[id]; if (!s) { el.innerHTML = '<a href="#/achats/fournisseurs" class="small">‹ Fournisseurs</a><div class="card"><div class="empty">Fournisseur introuvable.</div></div>'; return; }
      var l = D.pur.filter(function (p) { return p.supplierId === id; }), gross = l.reduce(function (t, p) { return t + p.left; }, 0), /* l'avance (oldCredit) est déduite ci-dessous */ due = Math.max(0, gross - (s.oldCredit || 0)), owes = Math.max(0, (s.oldCredit || 0) - gross);
      el.innerHTML = '<a href="#/achats/fournisseurs" class="small">‹ Fournisseurs</a><div class="head"><div><h1 style="font-size:22px">' + esc(s.name) + '</h1><div class="muted small">' + esc(s.phone || '') + (s.note ? ' · ' + esc(s.note) : '') + '</div></div><div class="row">' +
        (s.phone ? '<a class="btn sm wa" data-sup="1" target="_blank" rel="noopener" href="https://wa.me/' + String(s.phone).replace(/\D/g, '').replace(/^(\d{9})$/, '221$1') + '">WhatsApp</a>' : '') + (canBuy() ? '<button class="btn sm" id="fB">Nouvel achat</button><button class="btn sm ghost" id="fE">Modifier</button>' : '') + '</div></div>' +
        (s.oldCredit ? '<div class="note">' + esc(s.oldCreditNote || '') + (owes ? ' · <b>Il me doit ' + a.fmt(owes) + ' F</b>' : ' · déduit de ce que je lui dois') + '</div>' : '') + '<div class="grid4"><div class="card kpi"><div class="t">Je lui dois</div><div class="v ' + (due ? 'warn' : 'ok') + '">' + a.fmt(Math.round(due)) + ' F</div></div>' + (owes > 0.5 ? '<div class="card kpi"><div class="t">Il me doit (avance)</div><div class="v" style="color:#2c7a22">' + a.fmt(Math.round(owes)) + ' F</div><div class="small muted">payé en trop</div></div>' : '') + '<div class="card kpi"><div class="t">Achats</div><div class="v">' + l.length + '</div><div class="small muted">' + a.fmt(l.reduce(function (t, p) { return t + (p.status === 'annulee' ? 0 : p.total); }, 0)) + ' F</div></div></div>' +
        (ordRows(D, 'tous', id) ? '<div class="card"><div class="card-h">Commandes en cours</div><div class="list">' + ordRows(D, 'tous', id) + '</div></div>' : '') +
        /* Relevé de compte (comme celui d'un client) : les achats à payer, le plus récent en haut ; Voir (visionneuse : Télécharger, Imprimer, WhatsApp,
           Partager), PDF, Envoyer (au fournisseur, depuis le numéro de l'entreprise). Puis « Payer le fournisseur » : un seul paiement pour tout (payAll). */
        (function () {
          var op = supOpen(D, id); if (!op.length) return '';
          var bs = 'height:28px;padding:0 10px;font-size:12.5px', dd = function (t) { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: 'numeric' }).format(t); };
          return '<div class="card"><div class="card-h"><span>Relevé de compte <span class="muted small">au ' + esc(a.D_DAY.format(new Date())) + '</span></span><span class="row" style="gap:6px"><button type="button" class="btn sm ghost" id="fStV" title="Voir le relevé en PDF dans le logiciel (format A4)" style="' + bs + '">Voir</button><button type="button" class="btn sm ghost" id="fStP" title="Télécharger le relevé en PDF" style="' + bs + '">PDF</button><button type="button" class="btn sm ghost" id="fSt" title="Envoyer le relevé au fournisseur sur WhatsApp, depuis le numéro de l\'entreprise" style="' + bs + '">Envoyer ›</button></span></div><div class="list">' +
            op.slice().reverse().map(function (p) { var t = p.createdAt ? new Date(p.createdAt) : null, tot = (p.total || 0) - (p.avoir || 0); return '<a class="item" href="#/achats/' + esc(p.id) + '"><div class="grow"><b>' + esc(p.no) + '</b> <span class="small muted">' + (t ? esc(dd(t)) : '') + '</span><div class="small muted">montant ' + a.fmt(Math.round(tot)) + ' F · payé ' + a.fmt(Math.round(tot - p.left)) + ' F' + (t ? ' · ' + Math.max(0, Math.floor((Date.now() - t) / 864e5)) + ' jour(s)' : '') + '</div></div><b style="color:#c1502a">' + a.fmt(Math.round(p.left)) + ' F</b></a>'; }).join('') +
            (s.oldCredit ? '<div class="item"><span class="grow muted">Avance déjà versée</span><b>− ' + a.fmt(Math.round(Math.min(s.oldCredit, gross))) + ' F</b></div>' : '') +
            '<div class="item"><b class="grow">Total à payer · ' + op.length + ' achat' + (op.length > 1 ? 's' : '') + '</b><b style="font-size:17px;color:#c1502a">' + a.fmt(Math.round(due)) + ' F</b></div></div></div>' +
            (canBuy() && due > 0.5 ? '<button class="btn full" id="fPay">Payer le fournisseur</button><div class="small muted" style="margin-top:-6px">Un seul paiement pour tout : il solde d\'abord les achats les plus anciens.</div>' : '');
        })() +
        '<div class="card list">' + (l.length ? l.map(function (p) { return '<a class="item" href="#/achats/' + esc(p.id) + '"><span class="grow"><b>' + esc(p.no) + '</b> · ' + a.fmt(p.total) + ' F</span>' + (p.left ? '<span class="badge out">' + a.fmt(p.left) + ' F</span>' : p.over > 0.5 ? '<span class="badge">payé en trop ' + a.fmt(Math.round(p.over)) + ' F</span>' : '<span class="badge grey">' + (p.status === 'commandee' ? 'à recevoir' : 'soldé') + '</span>') + '</a>'; }).join('') : '<div class="empty">Aucun achat.</div>') + '</div>';
      var e = el.querySelector('#fE'); if (e) e.onclick = function () { supplierSheet(s); };
      var fb = el.querySelector('#fB'); if (fb) fb.onclick = function () { buySheet(D, { sid: id }); };
      var fp = el.querySelector('#fPay'); if (fp) fp.onclick = function () { payAll(D, s); };
      [['fStV', 'view'], ['fStP', 'pdf'], ['fSt', 'send']].forEach(function (x) { var b = el.querySelector('#' + x[0]); if (b) b.onclick = function () { supStRun(D, s, this, x[1]); }; });
    });
  }

  // ---------- Dépenses ----------
  var expAct = 'tout';
  function myAct() { var a = A(); return a.can(['atelier']) && !a.can(['agro']) ? 'auto' : a.can(['agro']) && !a.can(['atelier']) ? 'agro' : ''; }
  /* « Nouvelle catégorie » pour les 4 responsables (demande du propriétaire, 14/12/2026 : avec son propre compte « je ne la vois plus » ; avant : seulement le gérant) :
     Mandiaye, Cheikh, Ablaye et Elhadji. La dépense garde le nom de la catégorie. Un compte qui ne peut pas écrire la liste commune (settings/options.expCats)
     garde le nom sur son appareil (catMine) ; dès qu'une dépense porte ce nom, tout le monde le retrouve dans la liste (seenCats) et le compte du gérant
     le range dans la liste commune (catSeen), celle que lit aussi l'assistant WhatsApp. */
  var seenCats = {}, catSent = {};
  function catCan() { var a = A(); return !!(a.S.manager || a.S.agroRw || a.S.atRw || a.can(['agro'])); }
  function catMine(add) { var k = 'su_expcats_' + (A().S.email || ''), l = []; try { l = JSON.parse(localStorage.getItem(k) || '[]') || []; } catch (e) { l = []; } if (add && l.indexOf(add) < 0) { l.push(add); try { localStorage.setItem(k, JSON.stringify(l.slice(-40))); } catch (e2) {} } return l; }
  /* Le cœur d'un nom de catégorie (comme expCore() du relais) : sans accents, sans « dépenses », « frais », « de »…, au singulier ; « Dépenses récolte », « Récolte » et « RECOLTE »
     sont la même catégorie (le propriétaire, 17/12/2026 : « Récolte existait déjà, ne crée pas une autre »). */
  function catCore(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\b(depenses?|frais|achats?|categories?|de|des|du|d|la|le|les|l|pour|et|en)\b/g, ' ').split(/\s+/).filter(Boolean).map(function (w) { return w.length > 3 ? w.replace(/s$/, '') : w; }).sort().join(' '); }
  function catList() { var out = [], low = {}; Object.keys(EXP).forEach(function (k) { low[k.toLowerCase()] = 1; low[EXP[k].toLowerCase()] = 1; low['c:' + catCore(k)] = 1; low['c:' + catCore(EXP[k])] = 1; });
    [].concat((window.SU_OPTS || {}).expCats || [], Object.keys(seenCats), catMine()).forEach(function (n) { n = String(n || '').trim(); var l = n.toLowerCase(), c = 'c:' + catCore(n); if (n && !low[l] && (c === 'c:' || !low[c])) { low[l] = 1; low[c] = 1; out.push(n); } }); return out; }
  function catSeen(L) { var a = A(), o = ((window.SU_OPTS || {}).expCats || []).map(function (n) { return String(n).toLowerCase(); }), add = [];
    (L || []).forEach(function (x) { var c = String(x.cat || '').trim(); if (!c || EXP[c] || x.status === 'annulee') return; seenCats[c] = 1; if (o.indexOf(c.toLowerCase()) < 0 && !catSent[c]) { catSent[c] = 1; add.push(c); } });
    if (add.length && a.S.manager && window.SU_OPTS) a.db.collection('settings').doc('options').set({ expCats: firebase.firestore.FieldValue.arrayUnion.apply(firebase.firestore.FieldValue, add) }, { merge: true }).catch(function () {}); }
  /* Date et mois écrits en français, quelle que soit la langue du téléphone. */
  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  function dFr(d) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : (d || ''); }
  function moisOpts(cur) { var y = +cur.slice(0, 4), mo = +cur.slice(5, 7) - 1, h = ''; for (var i = 0; i < 36; i++) { var v = y + '-' + ('0' + (mo + 1)).slice(-2); h += '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + MOIS[mo].charAt(0).toUpperCase() + MOIS[mo].slice(1) + ' ' + y + '</option>'; if (--mo < 0) { mo = 11; y--; } } return h; }
  /* Le détail d'une case : le total, la part de chaque catégorie (touchez-la pour ne voir qu'elle), et chaque dépense avec son détail, son reçu et ses lignes. */
  function expDetail(title, L, m) {
    var a = A(), esc = a.esc, cat = '';
    var mm = /^(\d{4})-(\d{2})/.exec(m || ''), mt = mm ? MOIS[+mm[2] - 1] + ' ' + mm[1] : '';
    a.sheet('<h2>' + esc(title) + '</h2><div class="small muted" style="margin:-6px 0 8px">' + esc(mt) + '</div><div id="xdB"></div>', function (el) {
      var draw = function () {
        var by = {}; L.forEach(function (x) { by[x.cat] = (by[x.cat] || 0) + (+x.amount || 0); });
        var cats = Object.keys(by).sort(function (x, y) { return by[y] - by[x]; }), V = cat ? L.filter(function (x) { return x.cat === cat; }) : L, tot = V.reduce(function (t, x) { return t + (+x.amount || 0); }, 0);
        el.querySelector('#xdB').innerHTML = '<div class="card kpi"><div class="t">' + (cat ? esc(EXP[cat] || cat) : 'Total') + '</div><div class="v">' + a.fmt(tot) + ' F</div><div class="small muted">' + V.length + ' dépense(s)</div></div>' +
          (cats.length > 1 ? '<div class="chips" data-liste="1" style="margin:8px 0"><button class="chip' + (cat ? '' : ' on') + '" data-c="">Toutes les catégories</button>' + cats.map(function (c) { return '<button class="chip' + (cat === c ? ' on' : '') + '" data-c="' + esc(c) + '">' + esc(EXP[c] || c) + ' · ' + a.fmt(by[c]) + ' F</button>'; }).join('') + '</div>' : '') +
          '<div class="card list">' + (V.length ? V.map(function (x) {
            return '<div class="item exp-row"><div class="grow"><div class="exp-top"><b>' + esc(EXP[x.cat] || x.cat) + '</b><b class="exp-amt">' + a.fmt(x.amount) + ' F</b></div>' +
              (x.note ? '<div class="exp-note">' + esc(x.note) + '</div>' : '') + cultLine(x) + amtLine(x) + recuHTML(x) +
              '<div class="small muted">' + esc(dFr(x.date)) + (x.time ? ' à ' + esc(x.time) : '') + ' · ' + esc(SU_ACTS[x.act || 'commun'] || '') + ' · ' + esc(PAY[x.mode] || x.mode || '') + ' · ' + esc(x.byName || x.by || '') + '</div>' + a.filesHTML(x.files) + (chgCan(x) || expCanX(x) ? '<div class="exp-act">' + (chgCan(x) ? '<button type="button" class="btn sm ghost" data-cg="' + esc(x.id) + '">' + (CULT[x.cat] && !x.culture ? 'Relier à une culture' : x.act === 'agro' ? 'Catégorie et culture' : 'Changer la catégorie') + '</button>' : '') + (amtCan(x) ? '<button type="button" class="btn sm ghost" data-am="' + esc(x.id) + '">Modifier le montant</button>' : '') + (expCanX(x) ? '<button type="button" class="btn sm danger" data-xd="' + esc(x.id) + '">Annuler</button>' : '') + '</div>' : '') + '</div></div>';
          }).join('') : '<div class="empty">Aucune dépense.</div>') + '</div>';
        el.querySelectorAll('#xdB [data-c]').forEach(function (c) { c.onclick = function () { cat = c.dataset.c; draw(); }; });
        el.querySelectorAll('#xdB [data-xd]').forEach(function (b) { b.onclick = function () { var x = L.filter(function (y) { return y.id === b.dataset.xd; })[0]; expCancel(x); }; });
        el.querySelectorAll('#xdB [data-cg]').forEach(function (b) { b.onclick = function () { chgSheet(L.filter(function (y) { return y.id === b.dataset.cg; })[0]); }; });
        el.querySelectorAll('#xdB [data-am]').forEach(function (b) { b.onclick = function () { amtSheet(L.filter(function (y) { return y.id === b.dataset.am; })[0], draw); }; });
      };
      draw();
    });
  }
  /* Annuler une dépense, motif obligatoire (demande du propriétaire, 16/12/2026 : « il faut lui permettre d'annuler ses dépenses enregistrées, motif obligatoire », pour Elhadji, v835).
     Qui : le patron (propriétaires, chef d'entreprise « patron », comme la règle isBoss()) pour toutes ; l'équipe agro (Elhadji, Cheikh) pour les dépenses qu'elle a notée elle-même (by = son compte).
     Rien n'est effacé : la dépense garde tout et reçoit status 'annulee', cancelReason, cancelBy, cancelByName, cancelAt ; elle ne compte plus nulle part (Dépenses, Comptes de caisse,
     tableau de bord, comptabilité, rapports) et l'argent revient dans le compte d'où elle sortait. Règle Firestore (match /expenses/{id}, publiée le 16/12/2026) : même chose, motif d'au moins 3 lettres.
     Tous les droits côté agro (le propriétaire, 16/12/2026 : « son compte doit avoir tous les droits côté agro », v836) : l'équipe agro annule aussi toute dépense de Saloum Agro (act 'agro'),
     même notée par Mandiaye ; une dépense d'une autre activité seulement si elle l'a notée elle-même. Règle Firestore changée le même jour (by == me() || act == 'agro'). */
  function expBoss() { var a = A(), d = a.S.staff || {}; return !!(a.S.manager || (d.role === 'direction' && (d.perms || []).indexOf('patron') >= 0)); }
  function expAgro() { var a = A(), d = a.S.staff || {}; return !!(a.S.agroRw || d.role === 'agro'); }
  function expCanX(x) { var a = A(); return !!x && x.status !== 'annulee' && !x.legacy && (expBoss() || (expAgro() && (x.act === 'agro' || String(x.by || '').toLowerCase() === a.S.email))); }
  function expCancel(x, done) {
    var a = A(), esc = a.esc; if (!expCanX(x)) return a.toast('Vous pouvez annuler les dépenses de Saloum Agro et celles que vous avez notées vous-même.');
    a.sheet('<h2>Annuler la dépense</h2><div class="card list"><div class="item"><div class="grow"><b>' + esc(EXP[x.cat] || x.cat || 'Dépense') + '</b>' + (x.note ? '<div class="small">' + esc(x.note) + '</div>' : '') + '<div class="small muted">' + esc(dFr(x.date)) + ' · ' + esc(SU_ACTS[x.act || 'commun'] || '') + ' · ' + esc(PAY[x.mode] || x.mode || '') + ' · ' + esc(x.byName || x.by || '') + '</div></div><b>' + a.fmt(x.amount) + ' F</b></div></div>' +
      '<label class="field"><span>Motif (obligatoire)</span><textarea class="input" id="zW" rows="2" maxlength="160" placeholder="ex. notée deux fois, mauvais montant…"></textarea></label>' +
      '<div class="small muted">La dépense reste visible, marquée « annulée » avec le motif ; elle ne compte plus et l\'argent revient dans le compte d\'où elle sortait.</div>' +
      '<button class="btn danger full" id="zGo">Annuler la dépense</button>', function (el, close) {
      el.querySelector('#zGo').onclick = function () {
        var why = el.querySelector('#zW').value.replace(/\s+/g, ' ').trim(); if (why.length < 3) { el.querySelector('#zW').focus(); return a.toast('Écrivez le motif de l\'annulation'); }
        var b = this; b.disabled = true;
        a.db.collection('expenses').doc(x.id).update({ status: 'annulee', cancelReason: why, cancelBy: a.S.email, cancelByName: a.myName(), cancelAt: Date.now() })
          .then(function () { a.log('annulation', a.myName() + ' a annulé une dépense de ' + a.fmt(x.amount) + ' F (' + (EXP[x.cat] || x.cat || '') + (x.note ? ' · ' + x.note : '') + ') · motif : ' + why); close(); a.toast('Dépense annulée'); if (done) done(); })
          .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    });
  }
  window.SU_PURCH.expCancel = expCancel; window.SU_PURCH.expCanX = expCanX; window.SU_PURCH.expShow = function (t, L, m) { expDetail(t, L, m); };
  /* Les cultures du Suivi des cultures, pour relier une dépense de semences, d'engrais ou de traitements (18/12/2026). Lues une fois par minute au plus ;
     un compte qui ne peut pas les lire n'a simplement pas le choix. */
  var CUL = null, CULat = 0;
  function cultName(c) { return [c.cropL, c.variety].filter(Boolean).join(' · ') + (c.champName ? ' (' + c.champName + ')' : ''); }
  function cultList() { var a = A(); if (CUL && Date.now() - CULat < 60000) return Promise.resolve(CUL);
    return a.db.collection('cultures').where('kind', '==', 'culture').get().then(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); l.push({ id: d.id, name: cultName(x), fin: x.status === 'fin', sow: x.sow || x.sowP || '' }); });
      l.sort(function (x, y) { return (x.fin ? 1 : 0) - (y.fin ? 1 : 0) || String(y.sow).localeCompare(String(x.sow)); }); CUL = l; CULat = Date.now(); return l; }).catch(function () { return []; }); }
  function cultOpts(l, cur) { return '<option value="">— plusieurs cultures, ou aucune —</option>' + l.filter(function (c) { return !c.fin || c.id === cur; }).map(function (c) { return '<option value="' + A().esc(c.id) + '"' + (c.id === cur ? ' selected' : '') + '>' + A().esc(c.name) + (c.fin ? ' (terminée)' : '') + '</option>'; }).join(''); }
  /* Dépense d'un service confié à un ouvrier extérieur (v989) : elle ouvre ce service. */
  function cultLine(x) { return (x.cultureName ? '<div class="small" style="color:var(--vert);margin-top:2px">🌱 Culture : ' + A().esc(x.cultureName) + '</div>' : '') + (x.service && x.serviceNo ? '<div class="small" style="margin-top:2px"><a href="#/services/' + A().esc(x.service) + '" style="color:var(--vert);font-weight:700">Service ' + A().esc(x.serviceNo) + ' ›</a></div>' : ''); }
  /* Changer la catégorie ou la culture d'une dépense déjà notée (le relais l'écrit : /wa/depense/categorie, mêmes droits : propriétaires et Cheikh pour toutes,
     l'équipe agro pour les siennes et celles de Saloum Agro). Le montant, le jour et le compte ne changent pas. */
  function chgCan(x) { var a = A(), em = a.S.email || ''; if (!x || x.status === 'annulee') return false; if ((window.SU_OWNERS || {})[em] || em === 'mbow72816@gmail.com') return true;
    return !!((a.S.agroRw || a.can(['agro'])) && (x.act === 'agro' || String(x.by || '').toLowerCase() === em)); }
  function chgSheet(x, done) {
    var a = A(), esc = a.esc;
    a.sheet('<h2>Catégorie et culture</h2><div class="card list"><div class="item"><div class="grow"><b>' + esc(EXP[x.cat] || x.cat || 'Dépense') + '</b>' + (x.note ? '<div class="small">' + esc(x.note) + '</div>' : '') + '<div class="small muted">' + esc(dFr(x.date)) + ' · ' + esc(SU_ACTS[x.act || 'commun'] || '') + ' · ' + esc(x.byName || x.by || '') + '</div></div><b>' + a.fmt(x.amount) + ' F</b></div></div>' +
      '<label class="field"><span>Catégorie</span><select class="input" id="cgC">' + Object.keys(EXP).filter(function (k) { return k !== 'salaires'; }).map(function (k) { return '<option value="' + k + '"' + (k === x.cat ? ' selected' : '') + '>' + EXP[k] + '</option>'; }).join('') +
        catList().concat(EXP[x.cat] || !x.cat || catList().indexOf(x.cat) >= 0 ? [] : [x.cat]).map(function (n) { return '<option value="' + esc(n) + '"' + (n === x.cat ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field" id="cgUw"><span>Pour quelle culture (Suivi des cultures)</span><select class="input" id="cgU"><option value="">Chargement…</option></select><small class="muted">La dépense compte dans les dépenses de cette culture (elle passe Saloum Agro).</small></label>' +
      '<div class="small muted">Le montant, le jour et le compte ne changent pas.</div><button class="btn full" id="cgGo">Enregistrer</button>', function (el, close) {
      var sel = el.querySelector('#cgC'), cu = el.querySelector('#cgU'), cuOk = function () { return !!(CULT[sel.value] || x.act === 'agro' || x.culture); }, sh = function () { el.querySelector('#cgUw').hidden = !cuOk(); };
      sel.onchange = sh; sh(); cultList().then(function (l) { cu.innerHTML = cultOpts(l, x.culture || ''); if (!l.length) el.querySelector('#cgUw').hidden = true; });
      el.querySelector('#cgGo').onclick = function () {
        var b = this, cat = sel.value, cid = cuOk() ? cu.value : '', body = { ids: [x.id] };
        if (cat !== x.cat) body.cat = cat; if (cid !== (x.culture || '')) body.culture = cid || '-';
        if (!body.cat && !body.culture) return close();
        b.disabled = true; b.textContent = 'Enregistrement…';
        window.SU_CLIENTS.waCall('/wa/depense/categorie', body).then(function (j) { if (!j || !j.ok) throw j || {}; close(); a.toast(j.msg || 'Enregistré'); if (done) done(); })
          .catch(function (e) { b.disabled = false; b.textContent = 'Enregistrer'; a.toast('Refusé (' + ((e && (e.error || e.status)) || 'réseau') + ')'); });
      };
    });
  }
  window.SU_PURCH.chgSheet = chgSheet; window.SU_PURCH.chgCan = chgCan; window.SU_PURCH.cultLine = cultLine;
  /* Modifier le montant d'une dépense, motif obligatoire (le propriétaire, 20/12/2026 : « Oui mais avec motif », v942). Le relais l'écrit (/wa/depense/montant :
     les règles Firestore n'acceptent pas « amount » sur une dépense) ; mêmes droits que « Changer la catégorie ». L'ancien montant est gardé (amountOld, amountEdits) ;
     le compte d'où elle est sortie suit tout seul. Pas pour un frais de chargement (Chargements › Modifier le frais) ni la commission d'Awa et Fatima (refaite avec la facture). */
  function amtCan(x) { return chgCan(x) && !x.legacy && !x.lot && !x.vendeuse; }
  function amtLine(x) { var e = (x.amountEdits || []).slice(-1)[0]; if (!e) return ''; var a = A();
    return '<div class="small" style="color:var(--rouge);margin-top:2px">✏️ Montant changé de ' + a.fmt(e.from) + ' F à ' + a.fmt(e.to) + ' F' + (e.at ? ' le ' + new Date(e.at).toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '') + (e.byName ? ' par ' + a.esc(e.byName) : '') + ' · motif : ' + a.esc(e.why || '') + '</div>'; }
  function amtSheet(x, done) {
    var a = A(), esc = a.esc; if (!amtCan(x)) return a.toast(x && x.lot ? 'C\'est un frais d\'un chargement : changez-le dans Chargements › « Modifier le frais ».' : x && x.vendeuse ? 'C\'est la commission d\'Awa et Fatima : elle se refait quand on modifie la facture.' : 'Vous pouvez modifier les dépenses de Saloum Agro et celles que vous avez notées vous-même.');
    a.sheet('<h2>Modifier le montant</h2><div class="card list"><div class="item"><div class="grow"><b>' + esc(EXP[x.cat] || x.cat || 'Dépense') + '</b>' + (x.note ? '<div class="small">' + esc(x.note) + '</div>' : '') + '<div class="small muted">' + esc(dFr(x.date)) + ' · ' + esc(SU_ACTS[x.act || 'commun'] || '') + ' · ' + esc(PAY[x.mode] || x.mode || '') + ' · ' + esc(x.byName || x.by || '') + '</div></div><b>' + a.fmt(x.amount) + ' F</b></div></div>' +
      '<label class="field"><span>Nouveau montant (F)</span><input class="input" id="amV" type="number" inputmode="numeric" min="1" placeholder="Montant"></label>' +
      '<label class="field"><span>Motif (obligatoire)</span><textarea class="input" id="amW" rows="2" maxlength="160" placeholder="ex. le vrai prix était 1 500 F, erreur de saisie…"></textarea></label>' +
      '<div class="small muted" id="amT">L\'ancien montant reste écrit sur la dépense, avec le motif. Le compte d\'où elle est sortie suit tout seul. Le jour et la catégorie ne changent pas.</div>' +
      '<button class="btn full" id="amGo">Enregistrer le nouveau montant</button>', function (el, close) {
      var inp = el.querySelector('#amV'), tip = el.querySelector('#amT'), base = tip.textContent;
      inp.oninput = function () { var v = Math.round(+inp.value || 0), d = v - (+x.amount || 0); tip.textContent = v > 0 && d ? (+x.amount || 0).toLocaleString('fr-FR') + ' F → ' + v.toLocaleString('fr-FR') + ' F : ' + (d < 0 ? Math.abs(d).toLocaleString('fr-FR') + ' F reviennent dans le compte. ' : d.toLocaleString('fr-FR') + ' F de plus sortent du compte. ') + base : base; };
      el.querySelector('#amGo').onclick = function () {
        var v = Math.round(+inp.value || 0), why = el.querySelector('#amW').value.replace(/\s+/g, ' ').trim();
        if (!(v > 0)) { inp.focus(); return a.toast('Écrivez le nouveau montant (pour l\'enlever entièrement : « Annuler »)'); }
        if (v === Math.round(+x.amount || 0)) { inp.focus(); return a.toast('C\'est déjà le montant de la dépense'); }
        if (why.length < 3) { el.querySelector('#amW').focus(); return a.toast('Écrivez le motif'); }
        var b = this; b.disabled = true; b.textContent = 'Enregistrement…';
        window.SU_CLIENTS.waCall('/wa/depense/montant', { id: x.id, amount: v, why: why, was: +x.amount || 0, name: a.myName() }).then(function (j) {
          if (!j || !j.ok) throw j || {};
          x.amountEdits = (x.amountEdits || []).concat([{ from: +x.amount || 0, to: v, why: why, at: Date.now(), byName: a.myName() }]); x.amountOld = x.amount; x.amount = v;
          close(); a.toast('Montant changé : ' + a.fmt(v) + ' F'); if (done) done(); })
          .catch(function (e) { b.disabled = false; b.textContent = 'Enregistrer le nouveau montant'; a.toast((e && e.error) ? 'Pas fait : ' + e.error : 'Refusé (' + ((e && e.status) || 'réseau') + ')'); });
      };
    });
  }
  window.SU_PURCH.amtSheet = amtSheet; window.SU_PURCH.amtCan = amtCan; window.SU_PURCH.amtLine = amtLine;
  window.SU_VIEWS.depenses = function () {
    var a = A(), esc = a.esc, month = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()).slice(0, 7);
    /* Responsable agro (demande du propriétaire, 12/12/2026 : « la même page que nous, seulement ce qui le concerne ») : même page, avec Saloum Agro et
       Saloum Univers Services Groupe seulement (choix du propriétaire) ; ses nouvelles dépenses sont pour Saloum Agro. */
    var AG = !!(a.agroOnly && a.agroOnly()), ACTK = AG ? ['agro', 'suns'] : Object.keys(SU_ACTS); if (AG && expAct !== 'tout' && ACTK.indexOf(expAct) < 0) expAct = 'tout';
    a.shell('depenses', '<div class="stack"><div class="head"><div><h1>Dépenses</h1><div class="muted">Loyer, carburant, électricité… avec la photo du reçu. Les salaires sont dans la rubrique Salaires.</div></div>' + (canExp() || AG ? '<button class="btn" id="eN">' + 'Nouvelle dépense</button>' : '') + '</div>' +
      '<div class="chips" id="eA">' + [['tout', 'Toutes']].concat(ACTK.map(function (k) { return [k, SU_ACTS[k]]; })).map(function (c) { return '<button class="chip' + (expAct === c[0] ? ' on' : '') + '" data-a="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<label class="row small muted">Mois : <select class="input sm-input" id="eM">' + moisOpts(month) + '</select></label>' +
      '<div class="grid4" id="eK"></div><div class="card list" id="eL"><div class="empty">Chargement…</div></div></div>');
    var all = [];
    var draw = function () {
      catSeen(all);
      var m = document.getElementById('eM').value, inAct = function (x) { return expAct === 'tout' || (x.act || 'commun') === expAct; };
      var l = all.filter(function (x) { return String(x.date || '').slice(0, 7) === m && x.status !== 'annulee' && inAct(x); });
      var by = {}; l.forEach(function (x) { by[x.cat] = (by[x.cat] || 0) + x.amount; });
      var tot = l.reduce(function (t, x) { return t + x.amount; }, 0), top = Object.keys(by).sort(function (x, y) { return by[y] - by[x]; }).slice(0, 3);
      var byAct = {}; all.forEach(function (x) { if (String(x.date || '').slice(0, 7) === m && x.status !== 'annulee') { var k = x.act || 'commun'; byAct[k] = (byAct[k] || 0) + x.amount; } });
      /* Les cases du haut sont des touches (demande du propriétaire, 07/12/2026) : une fois touchée, chacune montre tout ce qu'elle compte. */
      var kp = function (k, t, v, sub) { return '<button type="button" class="card kpi kpi-tap" data-k="' + esc(k) + '"><div class="t">' + t + '</div><div class="v">' + a.fmt(v) + ' F</div>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '<div class="kpi-more">Voir le détail ›</div></button>'; };
      document.getElementById('eK').innerHTML = kp('tot', 'Total du mois' + (expAct === 'tout' ? '' : ' · ' + esc(SU_ACTS[expAct])), tot, l.length + ' dépense(s)') +
        (expAct === 'tout' ? ACTK.map(function (k) { return kp('act:' + k, esc(SU_ACTS[k]), byAct[k] || 0); }).join('') : top.map(function (k) { return kp('cat:' + k, esc(EXP[k] || k), by[k]); }).join(''));
      document.querySelectorAll('#eK [data-k]').forEach(function (b) { b.onclick = function () {
        var k = b.dataset.k, mo = all.filter(function (x) { return String(x.date || '').slice(0, 7) === m && x.status !== 'annulee'; }), L2, tt;
        if (k === 'tot') { L2 = l; tt = 'Total du mois' + (expAct === 'tout' ? '' : ' · ' + SU_ACTS[expAct]); }
        else if (k.indexOf('act:') === 0) { var ak = k.slice(4); L2 = mo.filter(function (x) { return (x.act || 'commun') === ak; }); tt = SU_ACTS[ak]; }
        else { var ck = k.slice(4); L2 = l.filter(function (x) { return x.cat === ck; }); tt = EXP[ck] || ck; }
        expDetail(tt, L2, m);
      }; });
      var rows = all.filter(function (x) { return String(x.date || '').slice(0, 7) === m && inAct(x); });
      document.getElementById('eL').innerHTML = rows.length ? rows.map(function (x) {
        /* Ligne lisible sur téléphone (demande du propriétaire, 06/12/2026) : catégorie et montant en haut, le détail écrit en entier, puis date, activité, moyen et qui ; « Annuler » en bas. */
        var off = x.status === 'annulee';
        return '<div class="item exp-row' + (off ? ' alert' : '') + '">' + (x.photo ? '<a href="' + esc(x.photo) + '" target="_blank" rel="noopener"><img class="thumb" src="' + esc(x.photo) + '" alt="Reçu" style="width:40px;height:40px"></a>' : '<span class="thumb ph" style="width:40px;height:40px">' + a.I.doc + '</span>') +
          '<div class="grow"><div class="exp-top"><b>' + esc(EXP[x.cat] || x.cat) + '</b><b class="exp-amt">' + a.fmt(x.amount) + ' F</b></div>' +
          (x.note ? '<div class="exp-note">' + esc(x.note) + '</div>' : '') + cultLine(x) + amtLine(x) + recuHTML(x) +
          '<div class="small muted">' + esc(dFr(x.date)) + ' · ' + esc(SU_ACTS[x.act || 'commun']) + ' · ' + esc(PAY[x.mode] || x.mode) + ' · ' + esc(x.byName || x.by) + (off ? ' · annulée : ' + esc(x.cancelReason || '') : '') + '</div>' + a.filesHTML(x.files) +
          (!off && !x.lines && (x.files || []).length && (a.S.owner || x.by === a.S.email) ? '<div class="exp-act"><button class="btn sm ghost" data-rl="' + esc(x.id) + '">Ranger les lignes du reçu</button></div>' : '') +
          (chgCan(x) || expCanX(x) ? '<div class="exp-act">' + (chgCan(x) ? '<button class="btn sm ghost" data-cg="' + esc(x.id) + '">' + (CULT[x.cat] && !x.culture ? 'Relier à une culture' : x.act === 'agro' ? 'Catégorie et culture' : 'Changer la catégorie') + '</button>' : '') + (amtCan(x) ? '<button class="btn sm ghost" data-am="' + esc(x.id) + '">Modifier le montant</button>' : '') + (expCanX(x) ? '<button class="btn sm danger" data-x="' + esc(x.id) + '">Annuler</button>' : '') + '</div>' : '') + '</div></div>';
      }).join('') : '<div class="empty">Aucune dépense ce mois-ci.</div>';
      /* Relire un reçu déjà joint et ranger ses lignes exactes (le montant ne change pas). */
      document.querySelectorAll('#eL [data-rl]').forEach(function (b) { b.onclick = function () { b.disabled = true; b.textContent = 'Lecture du reçu…';
        window.SU_CLIENTS.waCall('/wa/recu', { exp: b.dataset.rl, force: !!b._ven }).then(function (j) { if (j && j.vente) { b._ven = true; b.disabled = false; b.textContent = 'Ranger quand même'; a.toast(j.vente + ' Vérifiez cette dépense.'); return; } a.toast(j && j.ok ? 'Lignes du reçu rangées' + (j.d && j.d.gap ? ' (écart de ' + a.fmt(j.d.gap) + ' F avec le montant noté)' : '') : 'Lecture impossible'); })
          .catch(function (e) { b.disabled = false; b.textContent = 'Ranger les lignes du reçu'; a.toast('Lecture impossible (' + ((e && (e.error || e.status)) || 'réseau') + ')'); }); }; });
      document.querySelectorAll('#eL [data-x]').forEach(function (b) { b.onclick = function () { expCancel(all.filter(function (x) { return x.id === b.dataset.x; })[0]); }; });
      document.querySelectorAll('#eL [data-cg]').forEach(function (b) { b.onclick = function () { chgSheet(all.filter(function (x) { return x.id === b.dataset.cg; })[0]); }; });
      document.querySelectorAll('#eL [data-am]').forEach(function (b) { b.onclick = function () { amtSheet(all.filter(function (x) { return x.id === b.dataset.am; })[0]); }; });
    };
    document.getElementById('eM').onchange = draw;
    document.getElementById('eA').onclick = function (e) { var b = e.target.closest('[data-a]'); if (!b) return; expAct = b.dataset.a; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('eN'); if (n) n.onclick = AG ? function () { expenseSheet({ agro: true }); } : expenseSheet;
    /* Même jour : la dépense notée en dernier en haut (le propriétaire, 19/12/2026, v893). */
    var tms = function (x) { var d = a.toDate(x.at); return d ? +d : 0; }, srt = function (x, y) { return String(y.date).localeCompare(String(x.date)) || tms(y) - tms(x); };
    if (AG) { var got = {}, err = 0, put = function () { all = [].concat(got.agro || [], got.suns || []); all.sort(srt); draw(); };
      ACTK.forEach(function (k) { a.sub(a.db.collection('expenses').where('act', '==', k).onSnapshot(function (q) { var l = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); got[k] = l; put(); }, function () { if (++err === ACTK.length) document.getElementById('eL').innerHTML = '<div class="empty">Lecture refusée.</div>'; })); });
      return; }
    var eq = a.can(['comptable']) ? a.db.collection('expenses').orderBy('date', 'desc').limit(1000) : a.db.collection('expenses').where('by', '==', a.S.email);
    a.sub(eq.onSnapshot(function (q) { all = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; all.push(x); }); all.sort(srt); draw(); }, function () { document.getElementById('eL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  };
  /* Le reçu tel qu'il est écrit (demande du propriétaire, 07/12/2026) : fournisseur, numéro, heure et chaque ligne, sans aucune différence. */
  function recuHTML(x) {
    var a = A(), esc = a.esc, L = x.lines || [];
    if (!L.length && !x.supplier && !x.ref) return '';
    var q = function (v) { return String(v).replace('.', ','); };
    return '<details class="exp-recu"><summary>' + esc([x.supplier, x.ref ? 'n° ' + x.ref : '', x.time || ''].filter(Boolean).join(' · ') || 'Reçu') + (L.length ? ' · ' + L.length + ' ligne' + (L.length > 1 ? 's' : '') : '') + '</summary>' +
      (L.length ? '<table class="exp-lines"><tr>' + (L.some(function (l) { return l.r; }) ? '<th>Réf.</th>' : '') + '<th>Désignation</th><th>Qté</th><th>P.U.</th><th>Montant</th></tr>' + L.map(function (l) { return '<tr>' + (L.some(function (y) { return y.r; }) ? '<td>' + esc(l.r || '') + '</td>' : '') + '<td>' + esc(l.d) + '</td><td>' + esc(q(l.q) + (l.u ? ' ' + l.u : '')) + '</td><td>' + (l.pu ? a.fmt(l.pu) : '') + '</td><td>' + a.fmt(l.m) + '</td></tr>'; }).join('') +
        '<tr class="tot"><td colspan="' + (L.some(function (l) { return l.r; }) ? 4 : 3) + '">Total</td><td>' + a.fmt(L.reduce(function (t, l) { return t + (+l.m || 0); }, 0)) + '</td></tr></table>' : '') +
      (x.gap ? '<div class="small" style="color:var(--rouge)">Le montant noté et le total des lignes ne sont pas pareils (écart de ' + a.fmt(x.gap) + ' F).</div>' : '') + '</details>';
  }
  /* o.agro : dépense de l'agro seulement (responsable agro, depuis Échanges) : l'activité Saloum Agro est la seule proposée.
     Depuis le Suivi des cultures (18/12/2026) : o.cat, o.amount, o.note, o.date et o.culture { id, name } remplissent la fiche ; o.done(id) après l'enregistrement. */
  function expenseSheet(o) {
    o = o || {};
    var a = A(), today = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()), photo = '', AT = null, RD = null, cuCan = function () { return false; };
    var act0 = o.agro ? 'agro' : expAct !== 'tout' ? expAct : (myAct() || 'auto');
    a.sheet('<h2>Nouvelle dépense</h2>' +
      /* Lire un reçu (demande du propriétaire, 06/12/2026) : une photo ou un PDF, l'assistant le lit, remplit la fiche et l'enregistre si la lecture est sûre. */
      '<div class="field"><label class="btn full" id="xRd">Lire un reçu (photo ou PDF)<input type="file" id="xRf" accept="image/*,application/pdf" hidden></label><small class="muted" id="xRs">Prenez le reçu en photo ou choisissez-le : le logiciel le lit, remplit la dépense et l\'enregistre.</small></div>' +
      '<div class="field"><span>Pour quelle activité</span><div class="roles">' + Object.keys(SU_ACTS).filter(function (k) { return !o.agro || k === 'agro'; }).map(function (k) { return '<label class="choice"><input type="radio" name="xa" value="' + k + '"' + (k === act0 ? ' checked' : '') + '><b>' + SU_ACTS[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<label class="field"><span>Catégorie</span><select class="input" id="xC">' + Object.keys(EXP).filter(function (k) { return k !== 'salaires'; }).map(function (k) { return '<option value="' + k + '">' + EXP[k] + '</option>'; }).join('') +
        /* Catégories ajoutées par les responsables (demande du propriétaire, 06/12/2026, puis 14/12/2026) : liste commune settings/options.expCats, plus celles déjà portées par une dépense et celles gardées sur l'appareil (catList) ; la dépense garde le nom. */
        catList().map(function (n) { return '<option value="' + a.esc(n) + '">' + a.esc(n) + '</option>'; }).join('') + '</select></label>' +
        (catCan() ? '<div id="xNcW" class="row" style="gap:6px;margin:-4px 0 8px" hidden><input class="input grow" id="xNc" maxlength="60" placeholder="Nom de la catégorie, ex. Gardiennage"><button type="button" class="btn sm" id="xNcOk">Ajouter</button></div><button type="button" class="btn sm ghost" id="xNcB" style="margin:-4px 0 8px">Nouvelle catégorie</button>' : '') + '<div class="small muted" style="margin:-4px 0 8px">Les salaires et les avances se notent dans la rubrique Paie.</div>' +
      /* La culture (Suivi des cultures) : semences, engrais, traitements, et toute dépense de Saloum Agro (v949). */
      '<label class="field" id="xCuW" hidden><span>Pour quelle culture (Suivi des cultures)</span><select class="input" id="xCu">' + (o.culture ? '<option value="' + a.esc(o.culture.id) + '" selected>' + a.esc(o.culture.name || '') + '</option>' : '<option value="">Chargement…</option>') + '</select><small class="muted">La dépense comptera dans les dépenses de cette culture.</small></label>' +
      '<div class="grid2f"><label class="field"><span>Montant (F)</span><input class="input" id="xA" type="number" inputmode="numeric" min="0"></label><label class="field"><span>Date</span><input class="input" id="xD" type="date" value="' + today + '"><small class="muted" id="xDf"></small></label></div>' +
      '<div class="field"><span>Payé par</span><div class="roles">' + ['especes', 'wave', 'om', 'virement'].map(function (k, i) { return '<label class="choice"><input type="radio" name="xm" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<div data-acct></div>' +
      '<label class="field"><span>Détail</span><input class="input" id="xN" maxlength="160" placeholder="ex. Gasoil camion, facture Senelec novembre"></label>' +
      '<div class="field"><span>Photo du reçu</span><div class="row"><span id="xPh" class="muted small">Aucune photo.</span><label class="btn ghost sm">Prendre ou choisir<input type="file" id="xF" accept="image/*" capture="environment" hidden></label></div></div>' +
      '<div id="xAtt"></div>' +
      '<button class="btn full" id="xGo">Enregistrer</button>',
      function (el, close) {
        if (window.SU_ACCT) window.SU_ACCT.mount(el, ''); AT = a.attach(el.querySelector('#xAtt'), 'depenses', { on: function (n) { if (n && !LR) setTimeout(function () { FE.look(AT.get()); }, 0); } });
        /* Frais de paiement (v1002) : une 2e dépense, notée en même temps ; « dans » : la somme lue sur une capture Wave contient déjà ses frais. LR : « Lire un reçu » lit déjà la photo. */
        var LR = false, FE = window.SU_FRAIS(el, { sel: 'xm', files: true, dans: true, amt: function () { return Math.round(+el.querySelector('#xA').value || 0); }, act: function () { return (el.querySelector('input[name=xa]:checked') || {}).value || ''; }, acct: function () { return window.SU_ACCT ? window.SU_ACCT.read(el) : ''; }, day: function () { return el.querySelector('#xD').value; }, what: function () { var c = el.querySelector('#xC'), n = el.querySelector('#xN').value.trim(); return n || (c.options[c.selectedIndex] || {}).text || 'dépense'; } });
        /* Remplie d'avance (Suivi des cultures) ; une culture choisie pour Semences, Engrais ou Traitements met l'activité sur Saloum Agro. */
        var xC = el.querySelector('#xC'), xCu = el.querySelector('#xCu'), cuW = el.querySelector('#xCuW'), CL0 = [];
        if (o.cat && [].some.call(xC.options, function (op) { return op.value === o.cat; })) xC.value = o.cat;
        /* Une catégorie de l'équipe (« Matériel agricole », depuis le Suivi des cultures, v1023) : celle qui existe déjà, quelle que soit sa façon d'être écrite ; sinon son nom est ajouté ici. */
        else if (o.cat && o.catNew) { var ex = [].filter.call(xC.options, function (op) { return op.value && catCore(op.value) === catCore(o.cat); })[0]; if (!ex) xC.insertAdjacentHTML('beforeend', '<option value="' + a.esc(o.cat) + '">' + a.esc(o.cat) + '</option>'); xC.value = ex ? ex.value : o.cat; }
        if (o.amount) el.querySelector('#xA').value = Math.round(o.amount); if (o.note) el.querySelector('#xN').value = String(o.note).slice(0, 160); if (/^\d{4}-\d{2}-\d{2}$/.test(o.date || '') && o.date <= today) el.querySelector('#xD').value = o.date;
        /* Toute dépense de Saloum Agro peut être reliée à une culture (le propriétaire, 21/12/2026 : engrais, traitement, journaliers… « tout synchroniser avec les dépenses et les comptes », v949) :
           la case se montre pour Semences, Engrais, Traitements, ou dès que l'activité est Saloum Agro, ou quand on vient du Suivi des cultures. */
        var actNow = function () { return (el.querySelector('input[name=xa]:checked') || {}).value || ''; };
        cuCan = function () { return !!(CULT[xC.value] || o.culture || actNow() === 'agro'); };
        var cuShow = function () { cuW.hidden = !cuCan() || (!CL0.length && !o.culture); };
        var cuAgro = function () { if (CULT[xC.value] && xCu.value) { var r = el.querySelector('input[name=xa][value=agro]'); if (r) r.checked = true; } };
        xC.addEventListener('change', function () { cuShow(); cuAgro(); }); xCu.onchange = cuAgro;
        [].forEach.call(el.querySelectorAll('input[name=xa]'), function (r) { r.addEventListener('change', function () { if (!cuCan()) xCu.value = ''; cuShow(); }); });
        cultList().then(function (l) { CL0 = l; xCu.innerHTML = cultOpts(l, o.culture ? o.culture.id : ''); if (o.culture && !l.some(function (c) { return c.id === o.culture.id; })) xCu.insertAdjacentHTML('beforeend', '<option value="' + a.esc(o.culture.id) + '" selected>' + a.esc(o.culture.name || '') + '</option>'); cuShow(); });
        cuShow(); cuAgro();
        /* La date écrite en français sous la case (le téléphone peut l'afficher à l'anglaise : 12/06 pour le 6 décembre). */
        var xD = el.querySelector('#xD'), xDf = function () { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(xD.value); el.querySelector('#xDf').textContent = m ? 'Le ' + (+m[3]) + ' ' + MOIS[+m[2] - 1] + ' ' + m[1] : ''; }; xD.addEventListener('change', xDf); xD.addEventListener('input', xDf); xDf();
        var nb = el.querySelector('#xNcB'); if (nb) {
          nb.onclick = function () { el.querySelector('#xNcW').hidden = false; nb.hidden = true; el.querySelector('#xNc').focus(); };
          el.querySelector('#xNcOk').onclick = function () {
            var n = el.querySelector('#xNc').value.trim().replace(/\s+/g, ' '), sel = el.querySelector('#xC'), b = this; if (n.length < 2) return a.toast('Écrivez le nom de la catégorie');
            var cn = catCore(n), have = [].filter.call(sel.options, function (o) { return o.value && (o.text.toLowerCase() === n.toLowerCase() || (cn && catCore(o.text) === cn) || (cn && catCore(o.value) === cn)); })[0]; if (have) { sel.value = have.value; el.querySelector('#xNcW').hidden = true; nb.hidden = false; return a.toast('La catégorie « ' + have.text + ' » existe déjà : elle est choisie'); }
            var put = function () { sel.insertAdjacentHTML('beforeend', '<option value="' + a.esc(n) + '">' + a.esc(n) + '</option>'); sel.value = n; el.querySelector('#xNc').value = ''; el.querySelector('#xNcW').hidden = true; nb.hidden = false; b.disabled = false; a.toast('Catégorie ajoutée'); };
            var com = function () { return a.db.collection('settings').doc('options').set({ expCats: firebase.firestore.FieldValue.arrayUnion(n), updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true }); };
            /* Un responsable qui n'est pas le gérant : le nom est gardé sur son appareil et choisi tout de suite ; la liste commune est essayée sans attendre
               (refusée par la base : rien de grave, la dépense garde le nom et le compte du gérant le rangera dans la liste commune). */
            if (!a.S.manager) { catMine(n); put(); com().then(function () { a.log('argent', a.myName() + ' a ajouté la catégorie de dépense « ' + n + ' »'); }).catch(function () {}); return; }
            b.disabled = true;
            com().then(function () { put(); a.log('argent', a.myName() + ' a ajouté la catégorie de dépense « ' + n + ' »'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        }
        /* Le papier lu montre des ventes : où les noter, ou « C'est bien une dépense » (alors la fiche se remplit comme pour un reçu). « Enregistrer » attend ce choix. */
        var venAsk = function (j, dep) {
          var go = el.querySelector('#xGo'), old = el.querySelector('#xVen'), ag = !!(a.S.owner || a.S.manager || a.S.agroRw || a.can(['agro', 'comptable'])), d = document.createElement('div'); if (old) old.remove();
          d.id = 'xVen'; d.className = 'note'; d.style.cssText = 'display:block;margin-top:8px'; go.disabled = true; el.querySelector('#xRs').textContent = '';
          d.innerHTML = '<b>' + a.esc(j.vente.txt) + '</b><div class="small" style="margin-top:4px">Une vente ne se note pas dans Dépenses : rien n\'est enregistré.' + (j.vente.own ? '' : ' Notez-la dans ' + (ag ? 'Chargements (« A vendu ») si c\'est le vendeur d\'un chargement, sinon dans ' : '') + 'Nouvelle vente.') + '</div>' +
            '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">' + (j.vente.own ? '' : (ag ? '<button class="btn sm" type="button" data-vg="#/chargements">Chargements</button>' : '') + '<button class="btn sm" type="button" data-vg="#/caisse">Nouvelle vente</button>') +
            '<button class="btn sm ghost" type="button" data-vd="1">C\'est bien une dépense</button></div>';
          el.querySelector('#xRs').insertAdjacentElement('afterend', d);
          d.querySelectorAll('[data-vg]').forEach(function (b) { b.onclick = function () { var h = b.dataset.vg; close(); setTimeout(function () { location.hash = h; }, 250); }; });
          d.querySelector('[data-vd]').onclick = function () { d.remove(); go.disabled = false; dep(); };
        };
        el.querySelector('#xRf').onchange = function () {
          var vo = el.querySelector('#xVen'); if (vo) { vo.remove(); el.querySelector('#xGo').disabled = false; }
          var f = this.files[0], st = el.querySelector('#xRs'), lab = el.querySelector('#xRd'); this.value = ''; if (!f) return;
          var pdf = f.type === 'application/pdf'; if (!pdf && !/^image\//.test(f.type)) return a.toast('Seulement une photo ou un PDF');
          if (pdf && f.size > 10e6) return a.toast('PDF trop lourd (10 Mo au plus)');
          var say = function (t) { st.textContent = t; }; LR = true; lab.classList.add('disabled'); say('Lecture du reçu…');
          var blobP = pdf ? Promise.resolve(f) : new Promise(function (ok, ko) { var img = new Image(), url = URL.createObjectURL(f);
            img.onload = function () { var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob(function (b) { b ? ok(b) : ko('photo'); }, 'image/jpeg', 0.8); };
            img.onerror = function () { ko('photo'); }; img.src = url; });
          blobP.then(function (blob) {
            var type = pdf ? 'application/pdf' : 'image/jpeg';
            var up = AT ? AT.add(blob, type, f.name || (pdf ? 'reçu.pdf' : 'reçu.jpg')) : Promise.resolve();
            var b64 = new Promise(function (ok) { var fr = new FileReader(); fr.onload = function () { ok(String(fr.result).split(',')[1] || ''); }; fr.readAsDataURL(blob); });
            var cats = [].map.call(el.querySelector('#xC').options, function (op) { return { k: op.value, n: op.text }; });
            /* Le reçu est d'abord joint, puis lu : la fiche part sur le WhatsApp de la personne, qui confirme par « oui » (demande du propriétaire, 06/12/2026).
               Si on ne peut pas la joindre sur WhatsApp, on remplit ici et on enregistre comme avant. */
            var act = (el.querySelector('input[name=xa]:checked') || {}).value || '';
            var cuOn = !!(cuCan() && xCu.value) || !!o.culture; /* une culture choisie : la fiche se remplit ici, pour garder la culture */
            return Promise.all([b64, up]).then(function (res) { return window.SU_CLIENTS.waCall('/wa/recu', { type: type, data: res[0], cats: cats, confirm: !cuOn, act: act, files: AT ? AT.get() : [] }); }).then(function suite(j) {
              var r = (j || {}).r || {}; lab.classList.remove('disabled'); LR = false; if (r.transfert && +r.transfert.frais > 0) FE.give(r.transfert);
              /* Un papier de ventes n'est jamais une dépense (le propriétaire, 24/12/2026 : « pour tout le logiciel il doit toujours distinguer les papiers de vente et dépense », v967) :
                 rien n'est rempli ni enregistré ; la page le dit, et la personne choisit. */
              if (j && j.vente && !j.vente.non) { venAsk(j, function () { j.vente.non = true; suite(j); }); return; }
              /* Jamais de doublon (demande du propriétaire, 07/12/2026) : un reçu déjà noté n'est pas enregistré une 2e fois. */
              if (j && j.dup && j.dup.sure) { lab.classList.remove('disabled'); say(j.dup.txt + ' Rien n\'est enregistré.'); el.querySelector('#xGo').disabled = true; return; }
              if (j && j.sent) { close(); a.toast('Reçu lu (' + a.fmt(Math.round(+r.montant || 0)) + ' F). Vérification envoyée sur votre WhatsApp : répondez « oui » pour l\'enregistrer.'); return; }
              if (!r.lisible) return say('Je n\'arrive pas à lire ce reçu. Le reçu est joint : remplissez la dépense à la main.');
              var amt = Math.round(+r.montant || 0); if (amt > 0) el.querySelector('#xA').value = amt;
              RD = j.d && (j.d.lines || j.d.supplier || j.d.ref) ? j.d : null; if (RD) { delete RD.gap; el.querySelector('#xRs').insertAdjacentHTML('afterend', recuHTML(RD)); }
              if (RD && RD.supplier && !r.detail) r.detail = RD.supplier + (RD.ref ? ' · n° ' + RD.ref : '');
              if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '') && r.date <= today) { var xd = el.querySelector('#xD'); xd.value = r.date; xd.dispatchEvent(new Event('change')); }
              var sel = el.querySelector('#xC'); if (r.categorie && [].some.call(sel.options, function (op) { return op.value === r.categorie; }) && !(o.culture && (o.cat || (CULT[sel.value] && !CULT[r.categorie])))) { sel.value = r.categorie; cuShow(); cuAgro(); }
              var nt = el.querySelector('#xN'); if (r.detail && !nt.value.trim()) nt.value = String(r.detail).slice(0, 160);
              var md = r.mode && el.querySelector('input[name=xm][value="' + r.mode + '"]'); if (md) { md.checked = true; if (window.SU_VERIF) { window.SU_VERIF.scan(); window.SU_VERIF.chosen(md); } }
              if (j && j.dup) say('⚠️ ' + j.dup.txt + ' Vérifiez, puis touchez « Enregistrer » si c\'est bien une autre dépense.');
              else if (amt > 0 && el.querySelector('.su-nomode input[name=xm]')) say('Reçu lu : ' + a.fmt(amt) + ' F. Touchez comment vous avez payé, puis « Enregistrer ».');
              else if (r.sur && amt > 0) { say('Reçu lu : ' + a.fmt(amt) + ' F. Enregistrement…'); el.querySelector('#xGo').click(); }
              else say('Reçu lu en partie : vérifiez le montant et la date, puis touchez « Enregistrer ».');
            });
          }).catch(function (e) { lab.classList.remove('disabled'); say('Lecture impossible (' + ((e && (e.error || e.status)) || e || 'réseau') + '). Remplissez la dépense à la main.'); });
        };
        el.querySelector('#xF').onchange = function () {
          var f = this.files[0]; if (!f) return; var img = new Image(), url = URL.createObjectURL(f);
          img.onload = function () { var k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); photo = c.toDataURL('image/jpeg', 0.6); URL.revokeObjectURL(url); el.querySelector('#xPh').innerHTML = '<img src="' + photo + '" alt="Reçu" style="width:56px;height:56px;object-fit:cover;border-radius:8px">'; };
          img.src = url;
        };
        el.querySelector('#xGo').onclick = function () {
          var amt = Math.round(+el.querySelector('#xA').value || 0), cat = el.querySelector('#xC').value, btn = this;
          if (!(amt > 0)) return a.toast('Écrivez le montant');
          if (AT && AT.busy()) return a.toast('Attendez la fin de l\'envoi des pièces jointes');
          /* Un détail qui commence par « vente » : on le dit une fois, une 2e touche enregistre (v967). « Commission sur ventes », « transport vente manioc »… ne préviennent pas. */
          if (!btn._venOk && /^\s*(ventes?|vendus?|vendues?)(?![a-zà-ÿ])/i.test(el.querySelector('#xN').value)) { btn._venOk = true; return a.toast('Le détail parle d\'une vente : une vente se note dans Nouvelle vente, pas dans Dépenses. Si c\'est bien une dépense, touchez encore « Enregistrer ».'); }
          /* Vérifiez avant d'enregistrer (v987) : argent à cet endroit, grosse somme, bien plus que d'habitude, fournisseur payé comme une dépense. */
          if (window.SU_VERIF && window.SU_VERIF.gate(btn, { lines: [{ m: (el.querySelector('input[name=xm]:checked') || {}).value || 'especes', a: amt }], acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', act: (el.querySelector('input[name=xa]:checked') || {}).value || '', what: 'Dépense · ' + (EXP[cat] || cat), exp: { cat: cat, label: EXP[cat] || cat, note: el.querySelector('#xN').value.trim() } })) return;
          /* Jamais de doublon (demande du propriétaire, 07/12/2026) : une dépense du même montant à 2 jours près existe déjà ? On la montre ; il faut toucher une 2e fois pour enregistrer quand même. */
          var day = el.querySelector('#xD').value || today;
          var save = function () {
            btn.disabled = true;
            /* Les lignes du reçu lu sont gardées telles quelles ; l'écart avec le montant écrit est noté (gap). */
            var rec = {}; if (RD) { ['lines', 'supplier', 'ref', 'time'].forEach(function (k) { if (RD[k]) rec[k] = RD[k]; }); if (RD.lines) { var sm = RD.lines.reduce(function (t, l) { return t + (+l.m || 0); }, 0); if (sm !== amt) rec.gap = amt - sm; } }
            var cid = cuCan() ? xCu.value : '', cnm = cid ? ((xCu.options[xCu.selectedIndex] || {}).text || '').replace(/ \(terminée\)$/, '') : '';
            if (cid) { var ra = el.querySelector('input[name=xa][value=agro]'); if (ra) ra.checked = true; } /* reliée à une culture = Saloum Agro */
            var act = el.querySelector('input[name=xa]:checked').value, base = Object.assign(rec, { files: AT ? AT.get() : [], cat: cat, act: act, amount: amt, date: day, mode: el.querySelector('input[name=xm]:checked').value, note: el.querySelector('#xN').value.trim(), photo: photo, acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', status: 'ok', by: a.S.email, byName: a.myName(), at: a.TS() });
            var col = a.db.collection('expenses'), ok = function (ref, linked) { a.log('argent', a.myName() + ' a noté une dépense (' + SU_ACTS[act] + ') : ' + (EXP[cat] || cat) + ' · ' + a.fmt(amt) + ' F' + (cid ? ' · culture ' + cnm : '')); close(); a.toast('Dépense enregistrée : ' + (EXP[cat] || cat) + ' · ' + a.fmt(amt) + ' F' + (cid && linked !== false ? ' · comptée dans la culture' : '')); FE.save(); if (o.done) o.done(ref && ref.id); };
            col.add(cid ? Object.assign({}, base, { culture: cid, cultureName: cnm }) : base).then(function (ref) { ok(ref); })
              .catch(function (e) {
                /* Si la base refusait les deux nouvelles cases, la dépense s'enregistre sans elles, puis le relais la relie à la culture. */
                if (!cid || e.code !== 'permission-denied') { btn.disabled = false; return a.toast('Refusé (' + (e.code || 'erreur') + ')'); }
                col.add(base).then(function (ref) { return window.SU_CLIENTS.waCall('/wa/depense/categorie', { ids: [ref.id], culture: cid }).then(function () { ok(ref); }, function () { ok(ref, false); a.toast('Dépense enregistrée, mais pas encore reliée à la culture : touchez « Relier à une culture » dans Dépenses.'); }); })
                  .catch(function (e2) { btn.disabled = false; a.toast('Refusé (' + (e2.code || 'erreur') + ')'); });
              });
          };
          if (btn._dupOk) return save();
          btn.disabled = true;
          /* Détail différent = pas un doublon (le propriétaire, 20/12/2026 : « si les détails sont différents, ce n'est pas important de le mentionner ») :
             on prévient seulement si les deux détails se ressemblent (ou si l'un n'en a pas) et si le moyen de paiement est le même. */
          var myTxt = [el.querySelector('#xN').value, RD && RD.supplier].filter(Boolean).join(' '), myMode = (el.querySelector('input[name=xm]:checked') || {}).value || '';
          a.db.collection('expenses').where('amount', '==', amt).get().then(function (q) {
            var same = []; q.forEach(function (d) { var x = d.data(); if (x.status !== 'annulee' && Math.abs(Date.parse(String(x.date) + 'T12:00:00Z') - Date.parse(day + 'T12:00:00Z')) <= 2 * 864e5 && !(myMode && x.mode && myMode !== x.mode) && dLike(myTxt, [x.note, x.supplier].filter(Boolean).join(' '))) same.push(a.fmt(amt) + ' F le ' + dFr(x.date) + ' · ' + (EXP[x.cat] || x.cat || '') + (x.supplier ? ' · ' + x.supplier : '') + (x.note ? ' · ' + x.note : '') + (x.byName ? ' (' + x.byName + ')' : '')); });
            btn.disabled = false; if (a.dupWarn(btn, same, 'Cette dépense')) return; save();
          }).catch(function () { btn.disabled = false; save(); });
        };
      });
  }
})();
