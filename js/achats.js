/* Gestion SU — Achats, fournisseurs, dettes fournisseurs, retours fournisseurs, et dépenses.
   Achat : commandé → reçu (le stock monte, le prix d'achat se met à jour) ; dette = total − paiements − avoirs. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  var PAY = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Virement', cheque: 'Chèque' };
  var EXP = { loyer: 'Loyer', salaires: 'Salaires', carburant: 'Carburant et transport', electricite: 'Électricité et eau', telephone: 'Téléphone et internet', entretien: 'Entretien et réparations', aliment: 'Aliment poissons et intrants agricoles', taxes: 'Impôts et taxes', banque: 'Frais bancaires et mobile money', fournitures: 'Fournitures de bureau', publicite: 'Publicité', autres: 'Autres' };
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
      var paid = {}; d.pay.forEach(function (p) { paid[p.purchaseId] = (paid[p.purchaseId] || 0) + (p.amount || 0); });
      d.pur.forEach(function (p) { p.paidSum = paid[p.id] || 0; p.paidSum += p.oldPaid || 0; p.left = p.status === 'annulee' ? 0 : Math.max(0, (p.total || 0) - (p.avoir || 0) - p.paidSum); p.over = p.status === 'annulee' ? 0 : Math.max(0, p.paidSum - ((p.total || 0) - (p.avoir || 0))); });
      cb(d);
    };
    a.sub(a.live('purchases500', function () { return a.db.collection('purchases').orderBy('createdAt', 'desc').limit(500); }).onSnapshot(function (q) { d.pur = []; q.forEach(function (x) { var p = x.data(); p.id = x.id; d.pur.push(p); }); r.pur = 1; emit(); }, function () { r.pur = 1; emit(); }));
    a.sub(a.live('supplierPayments').onSnapshot(function (q) { d.pay = []; q.forEach(function (x) { var p = x.data(); p.id = x.id; d.pay.push(p); }); r.pay = 1; emit(); }, function () { r.pay = 1; emit(); }));
    a.sub(a.live('suppliers').onSnapshot(function (q) { d.sup = {}; q.forEach(function (x) { d.sup[x.id] = Object.assign({ id: x.id }, x.data()); }); r.sup = 1; emit(); }, function () { r.sup = 1; emit(); }));
  }
  window.SU_PURCH = { watch: watchPurchases, EXP: EXP };

  // ---------- Achats : liste ----------
  window.SU_VIEWS.achats = function (arg) {
    if (arg === 'fournisseurs') return viewSuppliers();
    if (arg === 'commander') return viewReorder();
    if (arg && arg.indexOf('f/') === 0) return viewSupplier(arg.slice(2));
    if (arg) return viewPurchase(arg);
    var a = A(), esc = a.esc, f = 'ouverts';
    a.shell('achats', '<div class="stack"><div class="head"><div><h1>Achats et fournisseurs</h1><div class="muted">Commandes aux fournisseurs, réceptions, dettes et paiements.</div></div><div class="row">' +
      '<a class="btn ghost" href="#/achats/fournisseurs">Fournisseurs</a>' + ((window.SU_OPTS || {}).reorder !== false ? '<a class="btn ghost" href="#/achats/commander">À commander</a>' : '') + (canBuy() ? '<button class="btn" id="aNew">' + 'Nouvel achat</button>' : '') + '</div></div>' +
      '<div class="grid4" id="aK"></div>' +
      '<div class="chips" id="aF">' + [['ouverts', 'À recevoir ou à payer'], ['commandee', 'À recevoir'], ['dette', 'À payer'], ['tous', 'Tous']].map(function (c) { return '<button class="chip' + (f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card list" id="aList"><div class="empty">Chargement…</div></div></div>');
    var D = null;
    var draw = function () {
      if (!D) return;
      var debt = D.pur.reduce(function (t, p) { return t + p.left; }, 0), wait = D.pur.filter(function (p) { return p.status === 'commandee'; });
      document.getElementById('aK').innerHTML = '<div class="card kpi"><div class="t">Je dois aux fournisseurs</div><div class="v warn">' + a.fmt(debt) + ' F</div><div class="small muted">' + D.pur.filter(function (p) { return p.left > 0; }).length + ' achat(s)</div></div>' +
        (function () { var ov = D.pur.filter(function (p) { return p.over > 0.5; }), tot = ov.reduce(function (t, p) { return t + p.over; }, 0); if (!ov.length) return '';
          /* Payé en trop à un fournisseur : c'est une avance, l'ancien logiciel la retirait du total dû. */
          return '<div class="card kpi"><div class="t">Avances aux fournisseurs</div><div class="v" style="color:#1f63c4">' + a.fmt(Math.round(tot)) + ' F</div><div class="small muted">payé en trop sur ' + ov.length + ' achat(s) · reste net ' + a.fmt(Math.round(debt - tot)) + ' F</div></div>'; })() +
        '<div class="card kpi"><div class="t">À recevoir</div><div class="v">' + wait.length + '</div><div class="small muted">' + a.fmt(wait.reduce(function (t, p) { return t + p.total; }, 0)) + ' F</div></div>';
      var rows = D.pur.filter(function (p) { return f === 'tous' || (f === 'ouverts' && (p.status === 'commandee' || p.left > 0)) || (f === 'commandee' && p.status === 'commandee') || (f === 'dette' && p.left > 0); });
      document.getElementById('aList').innerHTML = rows.length ? rows.map(function (p) {
        var s = D.sup[p.supplierId] || {};
        return '<a class="item" href="#/achats/' + encodeURIComponent(p.id) + '"><div class="grow"><b>' + esc(p.no) + '</b> · ' + esc(s.name || p.supplierName || 'Fournisseur') + '<div class="small muted">' + a.fmt(p.total) + ' F · ' + esc(a.cap(a.D_DAY.format(new Date(p.createdAt)))) + '</div></div>' +
          '<div class="row" style="gap:6px">' + (p.status === 'commandee' ? '<span class="badge warn">à recevoir</span>' : p.status === 'annulee' ? '<span class="badge grey">annulé</span>' : '<span class="badge grey">reçu</span>') + (p.left > 0 ? '<span class="badge out">doit ' + a.fmt(p.left) + '</span>' : '') + '</div></a>';
      }).join('') : '<div class="empty">Aucun achat pour ce choix.</div>';
    };
    document.getElementById('aF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('aNew'); if (n) n.onclick = function () { purchaseSheet(D); };
    watchPurchases(function (d) { D = d; draw(); });
  };

  function supplierOptions(D, cur) { return Object.keys(D ? D.sup : {}).map(function (k) { return D.sup[k]; }).sort(function (x, y) { return String(x.name).localeCompare(String(y.name), 'fr'); }).map(function (s) { return '<option value="' + A().esc(s.id) + '"' + (s.id === cur ? ' selected' : '') + '>' + A().esc(s.name) + '</option>'; }).join(''); }

  // ---------- Nouvel achat ----------
  function purchaseSheet(D) {
    var a = A(), esc = a.esc, lines = [], prods = (window.SU_STOCK && window.SU_STOCK._cache) || [];
    var S = window.SU_STOCK, sites = S && S.SITES.length ? S.SITES : ['Principal'];
    a.sheet('<h2>Nouvel achat</h2>' +
      '<label class="field"><span>Fournisseur</span><div class="row"><select class="input" id="pS"><option value="">— Choisir —</option>' + supplierOptions(D) + '</select><button class="btn ghost sm" type="button" id="pSN">Nouveau fournisseur</button></div></label>' +
      '<label class="field"><span>Ajouter un produit</span><input class="input" id="pQ" list="pDL" placeholder="Nom ou référence du produit"><datalist id="pDL"></datalist></label>' +
      '<div class="card list" id="pL"><div class="empty">Aucun article.</div></div>' +
      '<div class="grid2f"><label class="field"><span>Livré à</span><select class="input" id="pSite">' + sites.map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Référence facture fournisseur</span><input class="input" id="pRef" maxlength="40"></label></div>' +
      '<label class="row" style="gap:8px"><input type="checkbox" id="pRec" style="width:20px;height:20px;accent-color:var(--vert)"> Déjà reçu (le stock monte tout de suite)</label>' +
      '<div class="note" id="pTot">Total : 0 F</div><button class="btn full" id="pGo">Enregistrer l\'achat</button>',
      function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); };
        var plist = [];
        SU_DATA.products.get().then(function (q) { q.forEach(function (d) { if (!d.data().hasVariants) plist.push(Object.assign({ id: d.id }, d.data())); }); if (a.sortList) plist = a.sortList('pieces', plist, function (p) { return p.name; }, function (p) { return p.createdAt || p.updatedAt; }, function (p) { return p.id; }); $('pDL').innerHTML = plist.map(function (p) { return '<option value="' + esc(p.name + (p.ref ? ' · ' + p.ref : '')) + '">'; }).join(''); });
        var draw = function () {
          $('pL').innerHTML = lines.length ? lines.map(function (l, i) {
            return '<div class="item"><div class="grow ellipsis">' + esc(l.name) + '</div><input class="input" style="width:70px" type="number" inputmode="decimal" step="any" min="0" value="' + l.qty + '" data-q="' + i + '" aria-label="Quantité"><input class="input" style="width:100px" type="number" inputmode="numeric" min="0" value="' + l.cost + '" data-c="' + i + '" aria-label="Prix d\'achat unitaire"><button class="icon-btn btn-retirer" data-d="' + i + '" aria-label="Retirer">Retirer</button></div>';
          }).join('') : '<div class="empty">Aucun article.</div>';
          $('pTot').textContent = 'Total : ' + a.fmt(lines.reduce(function (t, l) { return t + Math.round(l.qty * l.cost); }, 0)) + ' F (quantité × prix d\'achat)';
          el.querySelectorAll('[data-q]').forEach(function (i) { i.oninput = function () { lines[+i.dataset.q].qty = parseFloat(i.value.replace(',', '.')) || 0; $('pTot').textContent = 'Total : ' + a.fmt(lines.reduce(function (t, l) { return t + Math.round(l.qty * l.cost); }, 0)) + ' F'; }; });
          el.querySelectorAll('[data-c]').forEach(function (i) { i.oninput = function () { lines[+i.dataset.c].cost = +i.value || 0; $('pTot').textContent = 'Total : ' + a.fmt(lines.reduce(function (t, l) { return t + Math.round(l.qty * l.cost); }, 0)) + ' F'; }; });
          el.querySelectorAll('[data-d]').forEach(function (b) { b.onclick = function () { lines.splice(+b.dataset.d, 1); draw(); }; });
        };
        $('pQ').onchange = function () {
          var v = this.value, p = plist.filter(function (x) { return (x.name + (x.ref ? ' · ' + x.ref : '')) === v; })[0];
          if (!p) return a.toast('Choisissez un produit de la liste (ou créez-le d\'abord dans Produits)');
          a.db.collection('productsPrivate').doc(p.id).get().then(function (d) { lines.push({ pid: p.id, name: p.name, cat: p.cat || '', qty: 1, cost: (d.exists && d.data().cost) || 0 }); draw(); }).catch(function () { lines.push({ pid: p.id, name: p.name, cat: p.cat || '', qty: 1, cost: 0 }); draw(); });
          this.value = '';
        };
        $('pSN').onclick = function () { supplierSheet(null, function (id, name) { var o = document.createElement('option'); o.value = id; o.textContent = name; o.selected = true; $('pS').appendChild(o); }); };
        $('pGo').onclick = function () {
          var sup = $('pS').value, btn = this;
          if (!sup) return a.toast('Choisissez le fournisseur');
          lines = lines.filter(function (l) { return l.qty > 0; });
          if (!lines.length) return a.toast('Ajoutez au moins un produit');
          if (lines.some(function (l) { return !(l.cost > 0); })) return a.toast('Écrivez le prix d\'achat de chaque produit');
          btn.disabled = true;
          var total = lines.reduce(function (t, l) { return t + Math.round(l.qty * l.cost); }, 0), supName = $('pS').selectedOptions[0].textContent;
          nextNo('A', 'achats-' + new Date().getFullYear()).then(function (no) {
            var d = { no: no, supplierId: sup, supplierName: supName, items: lines, act: SU_ACT_OF(lines.map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })), total: total, site: $('pSite').value, invoiceRef: $('pRef').value.trim(), status: 'commandee', createdAt: Date.now(), by: a.S.email, byName: a.myName(), at: a.TS() };
            return a.db.collection('purchases').add(d).then(function (ref) {
              a.log('achat', a.myName() + ' a enregistré l\'achat ' + no + ' chez ' + supName + ' · ' + a.fmt(total) + ' F');
              return $('pRec').checked ? receive(Object.assign({ id: ref.id }, d)).then(function () { return ref; }) : ref;
            });
          }).then(function (ref) { close(); a.toast('Achat enregistré'); location.hash = '#/achats/' + ref.id; })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); });
        };
      });
  }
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
      el.innerHTML = '<a href="#/achats" class="small">‹ Achats</a><div class="head"><div><h1 style="font-size:22px">' + esc(p.no) + '</h1><div class="muted small"><a href="#/achats/f/' + esc(p.supplierId) + '">' + esc(s.name || p.supplierName) + '</a>' + (p.invoiceRef ? ' · facture ' + esc(p.invoiceRef) : '') + ' · ' + esc(p.site) + '</div></div>' +
        (p.status === 'commandee' ? '<span class="badge warn">à recevoir</span>' : p.status === 'annulee' ? '<span class="badge grey">annulé</span>' : '<span class="badge">reçu</span>') + '</div>' +
        '<div class="card list">' + (oldLines(p) || p.items).map(function (it) { return '<div class="item"><span class="grow">' + esc(it.name) + ' × ' + a.fmt(it.qty) + (it.code ? '<div class="small muted">' + esc(it.code) + '</div>' : '') + '</span><span class="muted">' + a.fmt(it.cost) + ' F</span><b>' + a.fmt(Math.round(it.qty * it.cost)) + ' F</b></div>'; }).join('') +
        '<div class="item"><b class="grow">Total</b><b>' + a.fmt(p.total) + ' F</b></div>' + (p.avoir ? '<div class="item"><span class="grow muted">Avoir (retours)</span><span>− ' + a.fmt(p.avoir) + ' F</span></div>' : '') +
        (p.oldPaid ? '<div class="item"><span class="grow muted">Déjà payé avant</span><span>' + a.fmt(p.oldPaid) + ' F</span></div>' : '') + '<div class="item"><span class="grow muted">Déjà payé</span><span>' + a.fmt(p.paidSum) + ' F</span></div><div class="item"><b class="grow">Reste à payer</b><b style="color:' + (p.left ? 'var(--orange)' : 'var(--vert)') + '">' + a.fmt(p.left) + ' F</b></div></div>' +
        (pays.length ? '<div class="card"><div class="card-h">Paiements</div><div class="list">' + pays.map(function (x) { var t = a.toDate(x.at); return '<div class="item"><span class="grow">' + (t ? esc(a.cap(a.D_DAY.format(t))) : '') + ' · ' + esc(PAY[x.mode] || x.mode) + '</span><b>' + a.fmt(x.amount) + ' F</b></div>'; }).join('') + '</div></div>' : '') +
        (p.returns && p.returns.length ? '<div class="card"><div class="card-h">Retours au fournisseur</div><div class="list">' + p.returns.map(function (r) { return '<div class="item"><span class="grow">' + esc(r.name) + ' × ' + a.fmt(r.qty) + ' · ' + esc(r.reason || '') + '</span><b>− ' + a.fmt(Math.round(r.qty * r.cost)) + ' F</b></div>'; }).join('') + '</div></div>' : '') +
        (canRecv() && p.status === 'commandee' ? '<button class="btn full" id="aRec">Réceptionner (le stock monte)</button>' : '') +
        (canBuy() && p.left > 0 ? '<button class="btn ' + (p.status === 'commandee' ? 'ghost ' : '') + 'full" id="aPay">Payer le fournisseur</button>' : '') +
        (canBuy() && p.status === 'recue' && !p.legacy ? '<button class="btn ghost full" id="aRet">Retour au fournisseur</button>' : '') +
        (a.S.owner && p.status === 'commandee' ? '<button class="btn danger full" id="aX">Annuler l\'achat</button>' : '');
      var on = function (i, f) { var b = el.querySelector('#' + i); if (b) b.onclick = f; };
      on('aRec', function () { this.disabled = true; receive(p).then(function () { a.toast('Réceptionné : le stock a monté'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); });
      on('aPay', function () { payPurchase(p); });
      on('aRet', function () { returnSupplier(p); });
      on('aX', function () { var b = this; if (!b.dataset.s) { b.dataset.s = 1; b.textContent = 'Confirmer l\'annulation'; return; } a.db.collection('purchases').doc(p.id).update({ status: 'annulee' }).then(function () { a.log('annulation', a.myName() + ' a annulé l\'achat ' + p.no); }); });
    };
    watchPurchases(function (d) { D = d; draw(); });
    /* Achat repris de l'ancien logiciel : on montre toutes ses pièces, ligne par ligne, comme dans l'ancien logiciel
       (transport, remise et taxe compris). Les lignes viennent de la copie fidèle de l'ancien logiciel. */
    function oldLines(p) {
      if (!p.legacy || !window.SU_OLD) return null;
      if (OLDL[p.id] !== undefined) return OLDL[p.id];
      OLDL[p.id] = null;
      var ref = String(p.no || '').replace('↩', ''), t = p.createdAt ? new Date(p.createdAt) : null; if (!t) return null;
      var ym = function (d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d).slice(0, 7); };
      var ms = [ym(t), ym(new Date(t.getTime() - 20 * 86400000)), ym(new Date(t.getTime() + 20 * 86400000))].filter(function (m, i, l) { return l.indexOf(m) === i; });
      Promise.all(ms.map(function (m) { return window.SU_OLD.month('purchases', m); })).then(function (ls) {
        var r = null; ls.forEach(function (l) { l.forEach(function (x) { if (x.Ref === ref) r = x; }); }); if (!r || !(r.L || []).length || r.L.length <= (p.items || []).length) return;
        var L = r.L.map(function (l) { var q = +l.quantity || 0, tt = +l.total || 0; return { name: String(l.name || '').trim(), code: l.code || '', qty: q, cost: q ? Math.round(tt / q * 100) / 100 : tt }; });
        var sum = function () { return L.reduce(function (z, i) { return z + i.qty * i.cost; }, 0); };
        if (+r.shipping) L.push({ name: 'Frais de transport', qty: 1, cost: +r.shipping });
        if (+r.discount) L.push({ name: 'Remise', qty: 1, cost: -(+r.discount) });
        var rest = Math.round(((p.total || 0) - sum()) * 100) / 100; if (Math.abs(rest) >= 1) L.push({ name: rest > 0 ? 'Taxe et autres frais' : 'Ajustement', qty: 1, cost: rest });
        OLDL[p.id] = L; draw();
      }).catch(function () {});
      return null;
    }
  }
  function payPurchase(p) {
    var a = A();
    a.sheet('<h2>Payer ' + a.esc(p.supplierName || 'le fournisseur') + '</h2><div class="card kpi" style="text-align:center"><div class="t">Reste à payer sur ' + a.esc(p.no) + '</div><div class="v warn">' + a.fmt(p.left) + ' F</div></div>' +
      '<label class="field"><span>Montant payé (F)</span><input class="input" id="qA" type="number" inputmode="numeric" value="' + p.left + '"></label>' +
      '<div class="field"><span>Payé par</span><div class="roles">' + Object.keys(PAY).map(function (k, i) { return '<label class="choice"><input type="radio" name="qm" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<div data-acct></div>' +
      '<button class="btn full" id="qGo">Enregistrer le paiement</button>',
      function (el, close) {
        if (window.SU_ACCT) window.SU_ACCT.mount(el, p.site);
        el.querySelector('#qGo').onclick = function () {
          var amt = Math.round(+el.querySelector('#qA').value || 0), m = el.querySelector('input[name=qm]:checked').value;
          if (!(amt > 0) || amt > p.left) return a.toast('Montant entre 1 et ' + a.fmt(p.left) + ' F');
          this.disabled = true;
          a.db.collection('supplierPayments').add({ purchaseId: p.id, purchaseNo: p.no, supplierId: p.supplierId, supplierName: p.supplierName || '', act: p.act || SU_ACT_OF((p.items || []).map(function (l) { return { cat: l.cat, qty: l.qty, price: l.cost }; })), amount: amt, mode: m, acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', by: a.S.email, byName: a.myName(), at: a.TS() })
            .then(function () { a.log('argent', a.myName() + ' a payé ' + a.fmt(amt) + ' F à ' + (p.supplierName || 'un fournisseur') + ' (' + PAY[m] + ', ' + p.no + ')'); close(); a.toast('Paiement enregistré'); })
            .catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function returnSupplier(p) {
    var a = A(), esc = a.esc, back = {};
    (p.returns || []).forEach(function (r) { back[r.pid] = (back[r.pid] || 0) + r.qty; });
    a.sheet('<h2>Retour au fournisseur</h2><div class="small muted">' + esc(p.no) + ' · les articles sortent du stock et la dette baisse.</div>' +
      '<div class="card list">' + p.items.map(function (it, i) { var max = it.qty - (back[it.pid] || 0); return '<div class="item"><div class="grow">' + esc(it.name) + '<div class="small muted">reçu ' + a.fmt(it.qty) + (back[it.pid] ? ' · déjà rendu ' + a.fmt(back[it.pid]) : '') + '</div></div><input class="input" style="width:80px" type="number" inputmode="decimal" step="any" min="0" max="' + max + '" value="0" data-i="' + i + '"' + (max > 0 ? '' : ' disabled') + '></div>'; }).join('') + '</div>' +
      '<label class="field"><span>Motif</span><select class="input" id="tW"><option>Article défectueux</option><option>Mauvaise référence</option><option>En trop</option><option>Autre</option></select></label>' +
      '<button class="btn full" id="tGo">Enregistrer le retour</button>',
      function (el, close) {
        el.querySelector('#tGo').onclick = function () {
          var why = el.querySelector('#tW').value, list = [];
          el.querySelectorAll('[data-i]').forEach(function (inp) { var it = p.items[+inp.dataset.i], n = parseFloat(String(inp.value).replace(',', '.')) || 0; if (n > 0 && n <= it.qty - (back[it.pid] || 0)) list.push({ pid: it.pid, name: it.name, qty: n, cost: it.cost, reason: why }); });
          if (!list.length) return a.toast('Choisissez au moins un article');
          var amt = list.reduce(function (t, r) { return t + Math.round(r.qty * r.cost); }, 0), btn = this; btn.disabled = true;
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
    a.shell('achats', '<div class="stack"><a href="#/achats" class="small">‹ Achats</a><div class="head"><div><h1>À commander</h1><div class="muted">Préparé tout seul : produits sous le seuil d\'alerte ou qui vont manquer, d\'après les ventes des 30 derniers jours.</div></div></div>' +
      '<div id="rL"><div class="card"><div class="empty">Calcul…</div></div></div></div>');
    var since = firebase.firestore.Timestamp.fromMillis(Date.now() - 30 * 86400000), sold = {}, last = {}, D = null, prods = null, cost = {};
    var drawn = false, ready, gate0 = function () {
      if (!D || !prods || drawn) return; drawn = true;
      D.pur.forEach(function (p) { if (p.status === 'annulee') return; (p.items || []).forEach(function (it) { if (!last[it.pid] || (last[it.pid].at || 0) < (p.createdAt || 0)) last[it.pid] = { sup: p.supplierId, supName: p.supplierName, cost: it.cost, at: p.createdAt }; }); });
      var groups = {};
      prods.forEach(function (p) {
        if (p.cat === 'transport') return;
        var q = S.qtyAt(p, 'Tous les lieux'); if (q === null) return;
        var al = typeof p.alertAt === 'number' ? p.alertAt : (window.SU_DEFAULT_ALERT || 0), v = Math.round((sold[p.id] || 0) * 100) / 100;
        if (!(q <= al || (v > 0 && q < v / 2))) return;
        if (!v && !window.SU_IS_RECENT(p)) return; /* pas vendue depuis 6 mois : pas à commander */
        var want = Math.max(1, Math.ceil(Math.max(al * 2, v) - q)), L = last[p.id] || {}, k = L.sup || '';
        (groups[k] = groups[k] || []).push({ p: p, q: q, v: v, want: want, cost: L.cost || cost[p.id] || 0 });
      });
      var keys = Object.keys(groups).sort(function (x, y) { return (x ? 0 : 1) - (y ? 0 : 1) || groups[y].length - groups[x].length; });
      var el = document.getElementById('rL'); if (!el) return;
      if (!keys.length) { el.innerHTML = '<div class="card"><div class="empty">Rien à commander pour le moment : le stock suit les ventes.</div></div>'; return; }
      el.innerHTML = keys.map(function (k) {
        var sup = D.sup[k], list = groups[k].sort(function (x, y) { return x.q - y.q; });
        return '<div class="card" data-g="' + esc(k) + '"><div class="card-h"><span>' + (sup ? esc(sup.name) : 'Sans fournisseur habituel') + ' <span class="muted small">' + list.length + ' produit' + (list.length > 1 ? 's' : '') + '</span></span>' +
          (sup && sup.phone ? '<button class="btn sm wa" data-wa="' + esc(k) + '">Envoyer au fournisseur</button>' : '') + '</div>' +
          (sup ? '' : '<div class="item"><label class="field grow" style="margin:0"><span class="small muted">Fournisseur pour cette commande</span><select class="input" data-sel="1"><option value="">— Choisir —</option>' + Object.keys(D.sup).map(function (id) { return '<option value="' + esc(id) + '">' + esc(D.sup[id].name) + '</option>'; }).join('') + '</select></label></div>') +
          '<div class="list">' + list.map(function (x) {
            return '<div class="item"><div class="grow"><div class="ellipsis"><b>' + esc(x.p.name) + '</b></div><div class="small muted">' + (x.p.ref ? esc(x.p.ref) + ' · ' : '') + 'en stock ' + a.fmt(x.q) + ' · vendu 30 j : ' + a.fmt(x.v) + '</div></div>' +
              '<input class="input" style="width:70px" type="number" min="0" inputmode="decimal" value="' + x.want + '" data-q="' + esc(x.p.id) + '" aria-label="Quantité à commander">' +
              '<input class="input" style="width:96px" type="number" min="0" inputmode="numeric" value="' + (x.cost || '') + '" placeholder="Prix achat" data-c="' + esc(x.p.id) + '" aria-label="Prix d\'achat"></div>';
          }).join('') + '</div><div class="item" style="justify-content:flex-end">' + (canBuy() ? '<button class="btn sm" data-mk="' + esc(k) + '">Créer l\'achat</button>' : '') + '</div></div>';
      }).join('');
      var lines = function (card) {
        var out = []; card.querySelectorAll('[data-q]').forEach(function (i) { var id = i.dataset.q, n = parseFloat(String(i.value).replace(',', '.')) || 0, c = +card.querySelector('[data-c="' + id + '"]').value || 0, p = prods.filter(function (x) { return x.id === id; })[0]; if (n > 0 && p) out.push({ pid: id, name: p.name, cat: p.cat || '', qty: n, cost: c, ref: p.ref || '' }); });
        return out;
      };
      el.querySelectorAll('[data-wa]').forEach(function (b) { b.onclick = function () {
        var card = b.closest('[data-g]'), sup = D.sup[b.dataset.wa], l = lines(card), C = window.SU_COMPANY || {};
        if (!l.length) return a.toast('Mettez au moins une quantité');
        var t = 'Bonjour ' + sup.name + ',\nNous souhaitons commander :\n' + l.map(function (x) { return '• ' + a.fmt(x.qty) + ' × ' + x.name + (x.ref ? ' (' + x.ref + ')' : ''); }).join('\n') + '\nMerci de nous confirmer les prix et le délai.\n' + (C.name || '');
        var d = String(sup.phone).replace(/\D/g, ''); if (d.length === 9) d = '221' + d;
        window.SU_SUPPLIER = true; window.open('https://wa.me/' + d + '?text=' + encodeURIComponent(t), '_blank');
      }; });
      el.querySelectorAll('[data-mk]').forEach(function (b) { b.onclick = function () {
        var card = b.closest('[data-g]'), k = b.dataset.mk, sel = card.querySelector('[data-sel]'), supId = k || (sel && sel.value), l = lines(card);
        if (!supId) return a.toast('Choisissez le fournisseur');
        if (!l.length) return a.toast('Mettez au moins une quantité');
        if (l.some(function (x) { return !(x.cost > 0); })) return a.toast('Écrivez le prix d\'achat de chaque produit');
        b.disabled = true;
        var sup = D.sup[supId], total = l.reduce(function (t, x) { return t + Math.round(x.qty * x.cost); }, 0);
        nextNo('A', 'achats-' + new Date().getFullYear()).then(function (no) {
          var d = { no: no, supplierId: supId, supplierName: sup.name, items: l.map(function (x) { return { pid: x.pid, name: x.name, cat: x.cat, qty: x.qty, cost: x.cost }; }), act: SU_ACT_OF(l.map(function (x) { return { cat: x.cat, qty: x.qty, price: x.cost }; })), total: total, site: SITES[0], invoiceRef: '', status: 'commandee', createdAt: Date.now(), by: a.S.email, byName: a.myName(), at: a.TS(), fromReorder: true };
          return a.db.collection('purchases').add(d).then(function (ref) { a.log('achat', a.myName() + ' a créé l\'achat ' + no + ' chez ' + sup.name + ' depuis « À commander » · ' + a.fmt(total) + ' F'); location.hash = '#/achats/' + ref.id; });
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
  // ---------- Fournisseurs ----------
  function supplierSheet(s, done) {
    var a = A(), esc = a.esc, isNew = !s; s = s || {};
    a.sheet('<h2>' + (isNew ? 'Nouveau fournisseur' : 'Modifier le fournisseur') + '</h2>' +
      '<label class="field"><span>Nom</span><input class="input" id="sN" maxlength="80" value="' + esc(s.name || '') + '"></label>' +
      '<label class="field"><span>Téléphone</span><input class="input" id="sP" type="tel" maxlength="25" value="' + esc(s.phone || '') + '"></label>' +
      '<label class="field"><span>Ce qu\'il fournit, adresse, NINEA</span><input class="input" id="sT" maxlength="200" value="' + esc(s.note || '') + '"></label>' +
      '<button class="btn full" id="sGo">Enregistrer</button>',
      function (el, close) {
        el.querySelector('#sGo').onclick = function () {
          var n = el.querySelector('#sN').value.trim(); if (n.length < 2) return a.toast('Écrivez le nom');
          var ref = isNew ? a.db.collection('suppliers').doc() : a.db.collection('suppliers').doc(s.id);
          ref.set({ name: n, phone: el.querySelector('#sP').value.trim(), note: el.querySelector('#sT').value.trim(), updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true })
            .then(function () { close(); a.toast('Fournisseur enregistré'); if (done) done(ref.id, n); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
  function viewSuppliers() {
    var a = A(), esc = a.esc;
    a.shell('achats', '<div class="stack"><a href="#/achats" class="small">‹ Achats</a><div class="head"><h1>Fournisseurs</h1>' + (canBuy() ? '<button class="btn" id="fN">' + 'Nouveau fournisseur</button>' : '') + '</div><div class="card list" id="fL"><div class="empty">Chargement…</div></div></div>');
    var b = document.getElementById('fN'); if (b) b.onclick = function () { supplierSheet(null); };
    watchPurchases(function (D) {
      var due = {}; D.pur.forEach(function (p) { due[p.supplierId] = (due[p.supplierId] || 0) + p.left - (p.over || 0); }); /* payé en trop = avance : déduite, comme l'ancien logiciel */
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
      var l = D.pur.filter(function (p) { return p.supplierId === id; }), gross = l.reduce(function (t, p) { return t + p.left - (p.over || 0); }, 0), /* avance (payé en trop) déduite, comme l'ancien logiciel */ due = Math.max(0, gross - (s.oldCredit || 0)), owes = Math.max(0, (s.oldCredit || 0) - gross);
      el.innerHTML = '<a href="#/achats/fournisseurs" class="small">‹ Fournisseurs</a><div class="head"><div><h1 style="font-size:22px">' + esc(s.name) + '</h1><div class="muted small">' + esc(s.phone || '') + (s.note ? ' · ' + esc(s.note) : '') + '</div></div><div class="row">' +
        (s.phone ? '<a class="btn sm wa" data-sup="1" target="_blank" rel="noopener" href="https://wa.me/' + String(s.phone).replace(/\D/g, '').replace(/^(\d{9})$/, '221$1') + '">WhatsApp</a>' : '') + (canBuy() ? '<button class="btn sm ghost" id="fE">Modifier</button>' : '') + '</div></div>' +
        (s.oldCredit ? '<div class="note">' + esc(s.oldCreditNote || '') + (owes ? ' · <b>Il me doit ' + a.fmt(owes) + ' F</b>' : ' · déduit de ce que je lui dois') + '</div>' : '') + '<div class="grid4"><div class="card kpi"><div class="t">Je lui dois</div><div class="v ' + (due ? 'warn' : 'ok') + '">' + a.fmt(Math.round(due)) + ' F</div></div>' + (owes > 0.5 ? '<div class="card kpi"><div class="t">Il me doit (avance)</div><div class="v" style="color:#1f63c4">' + a.fmt(Math.round(owes)) + ' F</div><div class="small muted">payé en trop</div></div>' : '') + '<div class="card kpi"><div class="t">Achats</div><div class="v">' + l.length + '</div><div class="small muted">' + a.fmt(l.reduce(function (t, p) { return t + (p.status === 'annulee' ? 0 : p.total); }, 0)) + ' F</div></div></div>' +
        '<div class="card list">' + (l.length ? l.map(function (p) { return '<a class="item" href="#/achats/' + esc(p.id) + '"><span class="grow"><b>' + esc(p.no) + '</b> · ' + a.fmt(p.total) + ' F</span>' + (p.left ? '<span class="badge out">' + a.fmt(p.left) + ' F</span>' : p.over > 0.5 ? '<span class="badge">payé en trop ' + a.fmt(Math.round(p.over)) + ' F</span>' : '<span class="badge grey">' + (p.status === 'commandee' ? 'à recevoir' : 'soldé') + '</span>') + '</a>'; }).join('') : '<div class="empty">Aucun achat.</div>') + '</div>';
      var e = el.querySelector('#fE'); if (e) e.onclick = function () { supplierSheet(s); };
    });
  }

  // ---------- Dépenses ----------
  var expAct = 'tout';
  function myAct() { var a = A(); return a.can(['atelier']) && !a.can(['agro']) ? 'auto' : a.can(['agro']) && !a.can(['atelier']) ? 'agro' : ''; }
  window.SU_VIEWS.depenses = function () {
    var a = A(), esc = a.esc, month = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()).slice(0, 7);
    a.shell('depenses', '<div class="stack"><div class="head"><div><h1>Dépenses</h1><div class="muted">Loyer, carburant, électricité… avec la photo du reçu. Les salaires sont dans la rubrique Salaires.</div></div>' + (canExp() ? '<button class="btn" id="eN">' + 'Nouvelle dépense</button>' : '') + '</div>' +
      '<div class="chips" id="eA">' + [['tout', 'Toutes']].concat(Object.keys(SU_ACTS).map(function (k) { return [k, SU_ACTS[k]]; })).map(function (c) { return '<button class="chip' + (expAct === c[0] ? ' on' : '') + '" data-a="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<label class="row small muted">Mois : <input class="input sm-input" type="month" id="eM" value="' + month + '"></label>' +
      '<div class="grid4" id="eK"></div><div class="card list" id="eL"><div class="empty">Chargement…</div></div></div>');
    var all = [];
    var draw = function () {
      var m = document.getElementById('eM').value, inAct = function (x) { return expAct === 'tout' || (x.act || 'commun') === expAct; };
      var l = all.filter(function (x) { return String(x.date || '').slice(0, 7) === m && x.status !== 'annulee' && inAct(x); });
      var by = {}; l.forEach(function (x) { by[x.cat] = (by[x.cat] || 0) + x.amount; });
      var tot = l.reduce(function (t, x) { return t + x.amount; }, 0), top = Object.keys(by).sort(function (x, y) { return by[y] - by[x]; }).slice(0, 3);
      var byAct = {}; all.forEach(function (x) { if (String(x.date || '').slice(0, 7) === m && x.status !== 'annulee') { var k = x.act || 'commun'; byAct[k] = (byAct[k] || 0) + x.amount; } });
      document.getElementById('eK').innerHTML = '<div class="card kpi"><div class="t">Total du mois' + (expAct === 'tout' ? '' : ' · ' + esc(SU_ACTS[expAct])) + '</div><div class="v">' + a.fmt(tot) + ' F</div><div class="small muted">' + l.length + ' dépense(s)</div></div>' +
        (expAct === 'tout' ? Object.keys(SU_ACTS).map(function (k) { return '<div class="card kpi"><div class="t">' + esc(SU_ACTS[k]) + '</div><div class="v">' + a.fmt(byAct[k] || 0) + ' F</div></div>'; }).join('') : top.map(function (k) { return '<div class="card kpi"><div class="t">' + esc(EXP[k] || k) + '</div><div class="v">' + a.fmt(by[k]) + ' F</div></div>'; }).join(''));
      var rows = all.filter(function (x) { return String(x.date || '').slice(0, 7) === m && inAct(x); });
      document.getElementById('eL').innerHTML = rows.length ? rows.map(function (x) {
        return '<div class="item' + (x.status === 'annulee' ? ' alert' : '') + '">' + (x.photo ? '<a href="' + esc(x.photo) + '" target="_blank" rel="noopener"><img class="thumb" src="' + esc(x.photo) + '" alt="Reçu" style="width:40px;height:40px"></a>' : '<span class="thumb ph" style="width:40px;height:40px">' + a.I.doc + '</span>') +
          '<div class="grow"><b>' + esc(EXP[x.cat] || x.cat) + '</b> · ' + esc(x.date) + '<div class="small muted ellipsis">' + esc(SU_ACTS[x.act || 'commun']) + ' · ' + esc(x.note || '') + ' · ' + esc(PAY[x.mode] || x.mode) + ' · ' + esc(x.byName || x.by) + (x.status === 'annulee' ? ' · annulée : ' + esc(x.cancelReason || '') : '') + '</div></div><b>' + a.fmt(x.amount) + ' F</b>' +
          (a.S.owner && x.status !== 'annulee' ? '<button class="btn sm danger" data-x="' + esc(x.id) + '">Annuler</button>' : '') + '</div>';
      }).join('') : '<div class="empty">Aucune dépense ce mois-ci.</div>';
      document.querySelectorAll('#eL [data-x]').forEach(function (b) { b.onclick = function () {
        a.sheet('<h2>Annuler la dépense</h2><label class="field"><span>Motif</span><input class="input" id="zW" maxlength="120"></label><button class="btn danger full" id="zGo">Annuler la dépense</button>', function (el, close) {
          el.querySelector('#zGo').onclick = function () { var why = el.querySelector('#zW').value.trim(); if (why.length < 3) return a.toast('Écrivez le motif');
            a.db.collection('expenses').doc(b.dataset.x).update({ status: 'annulee', cancelReason: why, cancelBy: a.S.email }).then(function () { a.log('annulation', a.myName() + ' a annulé une dépense (' + why + ')'); close(); }); };
        }); }; });
    };
    document.getElementById('eM').onchange = draw;
    document.getElementById('eA').onclick = function (e) { var b = e.target.closest('[data-a]'); if (!b) return; expAct = b.dataset.a; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('eN'); if (n) n.onclick = expenseSheet;
    var eq = a.can(['comptable']) ? a.db.collection('expenses').orderBy('date', 'desc').limit(1000) : a.db.collection('expenses').where('by', '==', a.S.email);
    a.sub(eq.onSnapshot(function (q) { all = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; all.push(x); }); all.sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); }); draw(); }, function () { document.getElementById('eL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  };
  function expenseSheet() {
    var a = A(), today = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()), photo = '';
    var act0 = expAct !== 'tout' ? expAct : (myAct() || 'auto');
    a.sheet('<h2>Nouvelle dépense</h2>' +
      '<div class="field"><span>Pour quelle activité</span><div class="roles">' + Object.keys(SU_ACTS).map(function (k) { return '<label class="choice"><input type="radio" name="xa" value="' + k + '"' + (k === act0 ? ' checked' : '') + '><b>' + SU_ACTS[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<label class="field"><span>Catégorie</span><select class="input" id="xC">' + Object.keys(EXP).filter(function (k) { return k !== 'salaires'; }).map(function (k) { return '<option value="' + k + '">' + EXP[k] + '</option>'; }).join('') + '</select></label><div class="small muted" style="margin:-4px 0 8px">Les salaires et les avances se notent dans la rubrique Paie.</div>' +
      '<div class="grid2f"><label class="field"><span>Montant (F)</span><input class="input" id="xA" type="number" inputmode="numeric" min="0"></label><label class="field"><span>Date</span><input class="input" id="xD" type="date" value="' + today + '"></label></div>' +
      '<div class="field"><span>Payé par</span><div class="roles">' + ['especes', 'wave', 'om', 'virement'].map(function (k, i) { return '<label class="choice"><input type="radio" name="xm" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + PAY[k] + '</b></label>'; }).join('') + '</div></div>' +
      '<div data-acct></div>' +
      '<label class="field"><span>Détail</span><input class="input" id="xN" maxlength="160" placeholder="ex. Gasoil camion, facture Senelec novembre"></label>' +
      '<div class="field"><span>Photo du reçu</span><div class="row"><span id="xPh" class="muted small">Aucune photo.</span><label class="btn ghost sm">Prendre ou choisir<input type="file" id="xF" accept="image/*" capture="environment" hidden></label></div></div>' +
      '<button class="btn full" id="xGo">Enregistrer</button>',
      function (el, close) {
        if (window.SU_ACCT) window.SU_ACCT.mount(el, '');
        el.querySelector('#xF').onchange = function () {
          var f = this.files[0]; if (!f) return; var img = new Image(), url = URL.createObjectURL(f);
          img.onload = function () { var k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); photo = c.toDataURL('image/jpeg', 0.6); URL.revokeObjectURL(url); el.querySelector('#xPh').innerHTML = '<img src="' + photo + '" alt="Reçu" style="width:56px;height:56px;object-fit:cover;border-radius:8px">'; };
          img.src = url;
        };
        el.querySelector('#xGo').onclick = function () {
          var amt = Math.round(+el.querySelector('#xA').value || 0), cat = el.querySelector('#xC').value, btn = this;
          if (!(amt > 0)) return a.toast('Écrivez le montant');
          btn.disabled = true;
          a.db.collection('expenses').add({ cat: cat, act: el.querySelector('input[name=xa]:checked').value, amount: amt, date: el.querySelector('#xD').value || today, mode: el.querySelector('input[name=xm]:checked').value, note: el.querySelector('#xN').value.trim(), photo: photo, acct: window.SU_ACCT ? window.SU_ACCT.read(el) : '', status: 'ok', by: a.S.email, byName: a.myName(), at: a.TS() })
            .then(function () { a.log('argent', a.myName() + ' a noté une dépense (' + SU_ACTS[el.querySelector('input[name=xa]:checked').value] + ') : ' + EXP[cat] + ' · ' + a.fmt(amt) + ' F'); close(); a.toast('Dépense enregistrée'); })
            .catch(function (e) { btn.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
})();
