/* Gestion SU — Devis : préparer un prix pour le client, l'envoyer en PDF sur WhatsApp, puis le transformer en vente d'un geste.
   Les totaux se calculent tout seuls. Les anciens devis de l'ancien logiciel sont gardés pour l'historique. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var st = { f: 'ouverts', q: '' };
  var ST = { attente: ['En attente', 'warn'], accepte: ['Accepté', ''], vendu: ['Transformé en vente', ''], refuse: ['Refusé', 'grey'], ancien: ['Ancien logiciel', 'grey'] };
  function totalOf(items) { return (items || []).reduce(function (t, i) { return t + Math.round((i.qty || 0) * (i.price || 0)); }, 0); }
  function canMake() { return A().can(['vendeur', 'magasinier', 'agro', 'atelier', 'comptable']); }

  window.SU_VIEWS.devis = function (arg) {
    if (arg) return viewOne(arg);
    var a = A(), esc = a.esc;
    a.shell('devis', '<div class="stack"><div class="head"><div><h1>Devis</h1><div class="muted" id="dvCount">Chargement…</div></div>' + (canMake() ? '<button class="btn" id="dvNew">' + a.I.plus + 'Nouveau devis</button>' : '') + '</div>' +
      '<label class="search">' + a.I.search + '<input id="dvQ" type="search" placeholder="Client, numéro" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="dvF">' + [['ouverts', 'En attente'], ['vendus', 'Transformés'], ['tous', 'Tous'], ['anciens', 'Ancien logiciel']].map(function (c) { return '<button class="chip' + (st.f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<div class="grid4" id="dvK"></div><div class="card list" id="dvL"><div class="empty">Chargement…</div></div></div>');
    var all = [];
    var draw = function () {
      var el = document.getElementById('dvL'); if (!el) return;
      var q = st.q.trim().toLowerCase();
      var l = all.filter(function (d) {
        if (st.f === 'ouverts' && !(d.status === 'attente' || d.status === 'accepte')) return false;
        if (st.f === 'vendus' && d.status !== 'vendu') return false;
        if (st.f === 'anciens' && d.status !== 'ancien') return false;
        if (st.f === 'tous' && d.status === 'ancien') return false;
        return !q || String(d.no).toLowerCase().indexOf(q) >= 0 || String((d.client && d.client.name) || '').toLowerCase().indexOf(q) >= 0;
      });
      var open = all.filter(function (d) { return d.status === 'attente' || d.status === 'accepte'; }), sold = all.filter(function (d) { return d.status === 'vendu'; });
      document.getElementById('dvCount').textContent = all.filter(function (d) { return d.status !== 'ancien'; }).length + ' devis · ' + all.filter(function (d) { return d.status === 'ancien'; }).length + ' anciens';
      document.getElementById('dvK').innerHTML = '<div class="card kpi"><div class="t">En attente</div><div class="v">' + a.fmt(open.reduce(function (t, d) { return t + d.total; }, 0)) + ' F</div><div class="small muted">' + open.length + ' devis</div></div>' +
        '<div class="card kpi"><div class="t">Transformés en vente</div><div class="v ok">' + a.fmt(sold.reduce(function (t, d) { return t + d.total; }, 0)) + ' F</div><div class="small muted">' + sold.length + ' devis</div></div>';
      el.innerHTML = l.length ? l.slice(0, 300).map(function (d) {
        var s = ST[d.status] || ST.attente, t = d.oldAt ? new Date(d.oldAt) : a.toDate(d.at);
        return '<a class="item" href="#/devis/' + encodeURIComponent(d.id) + '"><div class="grow"><b>' + esc(d.no) + '</b> · ' + esc((d.client && d.client.name) || 'Client') + '<div class="small muted">' + (t ? esc(new Intl.DateTimeFormat('fr-FR').format(t)) : '') + ' · ' + a.fmt(d.total) + ' F</div></div><span class="badge ' + s[1] + '">' + s[0] + '</span></a>';
      }).join('') : '<div class="empty">Aucun devis pour ce choix.</div>';
    };
    document.getElementById('dvQ').oninput = function (e) { st.q = e.target.value; draw(); };
    document.getElementById('dvF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; st.f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var nb = document.getElementById('dvNew'); if (nb) nb.onclick = function () { editSheet(null); };
    a.sub(a.db.collection('quotes').onSnapshot(function (q) { all = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; all.push(x); }); all.sort(function (x, y) { return ((y.oldAt || (a.toDate(y.at) || new Date()).getTime()) - (x.oldAt || (a.toDate(x.at) || new Date()).getTime())); }); draw(); }, function () { document.getElementById('dvL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  };

  /* Créer ou modifier un devis : produits du catalogue (pièces et services) et lignes libres. */
  function editSheet(d) {
    var a = A(), esc = a.esc, lines = d ? JSON.parse(JSON.stringify(d.items || [])) : [], products = [];
    a.sheet('<h2>' + (d ? 'Modifier ' + esc(d.no) : 'Nouveau devis') + '</h2>' +
      '<div class="grid2f"><label class="field"><span>Nom du client</span><input class="input" id="vN" maxlength="80" value="' + esc(d && d.client ? d.client.name : '') + '"></label>' +
      '<label class="field"><span>Téléphone</span><input class="input" id="vP" type="tel" maxlength="25" placeholder="77 000 00 00" value="' + esc(d && d.client ? d.client.phone : '') + '"></label></div>' +
      '<label class="field"><span>Véhicule (facultatif)</span><input class="input" id="vV" maxlength="80" placeholder="BMW X5 F15 · AA-123-BB" value="' + esc(d && d.vehicle || '') + '"></label>' +
      '<label class="search">' + a.I.search + '<input id="vQ" type="search" autocomplete="off" placeholder="Ajouter une pièce ou un service"></label><div class="list card" id="vR" hidden></div>' +
      '<button type="button" class="btn ghost sm" id="vFree" style="width:max-content">' + a.I.plus + 'Ligne libre (main d\'œuvre, diagnostic…)</button>' +
      '<div class="card list" id="vL"></div><div class="card kpi" style="text-align:center"><div class="t">Total du devis</div><div class="v" id="vT">0 F</div></div>' +
      '<label class="field"><span>Valable (jours)</span><input class="input" id="vD" type="number" min="1" max="90" value="' + (d && d.validDays || 15) + '"></label>' +
      '<button class="btn full" id="vGo">Enregistrer le devis</button>',
      function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); };
        var drawL = function () {
          $('vL').innerHTML = lines.length ? lines.map(function (l, i) {
            return '<div class="item" style="gap:6px;flex-wrap:wrap"><span class="grow" style="min-width:140px">' + esc(l.name) + (l.ref ? '<div class="small muted">' + esc(l.ref) + '</div>' : '') + '</span>' +
              '<input class="input" style="width:64px" type="number" min="0" step="1" data-q="' + i + '" value="' + l.qty + '" aria-label="Quantité">' +
              '<input class="input" style="width:110px" type="number" min="0" data-p="' + i + '" value="' + l.price + '" aria-label="Prix">' +
              '<b style="min-width:90px;text-align:right">' + a.fmt(Math.round(l.qty * l.price)) + ' F</b><button type="button" class="icon-btn" data-x="' + i + '" aria-label="Retirer">' + a.I.close + '</button></div>';
          }).join('') : '<div class="empty">Ajoutez des pièces ou des services.</div>';
          $('vT').textContent = a.fmt(totalOf(lines)) + ' F';
        };
        drawL();
        $('vL').oninput = function (e) { var q = e.target.dataset.q, p = e.target.dataset.p; if (q != null) lines[+q].qty = Math.max(0, +e.target.value || 0); if (p != null) lines[+p].price = Math.max(0, +e.target.value || 0); $('vT').textContent = a.fmt(totalOf(lines)) + ' F'; };
        $('vL').onchange = drawL;
        $('vL').onclick = function (e) { var x = e.target.closest('[data-x]'); if (x) { lines.splice(+x.dataset.x, 1); drawL(); } };
        window.SU_STOCK.watchProducts(function (l) { products = l || []; });
        $('vQ').oninput = function () {
          var q = this.value.trim().toLowerCase(), r = $('vR'); if (q.length < 2) { r.hidden = true; return; }
          var m = products.filter(function (p) { return String(p.name).toLowerCase().indexOf(q) >= 0 || String(p.ref || '').toLowerCase().indexOf(q) >= 0; }).slice(0, 8);
          r.hidden = !m.length; r.innerHTML = m.map(function (p) { return '<button type="button" class="item" data-add="' + esc(p.id) + '" style="width:100%;text-align:left"><span class="grow">' + esc(p.name) + '<div class="small muted">' + esc(p.ref || '') + (p.unit === 'service' ? ' · service' : '') + '</div></span><b>' + a.fmt(p.promo || p.price || 0) + ' F</b></button>'; }).join('');
        };
        $('vR').onclick = function (e) {
          var b = e.target.closest('[data-add]'); if (!b) return; var p = products.filter(function (x) { return x.id === b.dataset.add; })[0]; if (!p) return;
          lines.push({ pid: p.id, name: p.name, ref: p.ref || '', unit: p.unit || 'piece', qty: 1, price: p.promo || p.price || 0, cat: p.cat || 'bmw', kind: p.unit === 'service' ? 'mo' : 'piece' });
          $('vQ').value = ''; $('vR').hidden = true; drawL();
        };
        $('vFree').onclick = function () { var n = prompt('Désignation (ex. Main d\'œuvre : remplacement plaquettes)'); if (!n) return; lines.push({ pid: '', name: n.slice(0, 120), ref: '', unit: 'service', qty: 1, price: 0, cat: 'bmw', kind: /diag/i.test(n) ? 'diag' : 'mo' }); drawL(); };
        $('vGo').onclick = function () {
          var b = this; lines = lines.filter(function (l) { return l.qty > 0; });
          if (!lines.length) return a.toast('Ajoutez au moins une ligne');
          var z = lines.filter(function (l) { return !(l.price > 0); }); if (z.length) return a.toast('Écrivez le prix de : ' + z[0].name);
          var data = { client: { name: $('vN').value.trim().slice(0, 80), phone: $('vP').value.trim().slice(0, 25) }, vehicle: $('vV').value.trim().slice(0, 80), items: lines, total: totalOf(lines), validDays: Math.max(1, +$('vD').value || 15), updatedAt: Date.now(), updatedBy: a.S.email };
          var ck = window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(data.client.phone) : ''; if (ck.length >= 11) data.clientKey = ck;
          b.disabled = true;
          var p = d ? a.db.collection('quotes').doc(d.id).update(data).then(function () { return d.id; }) :
            window.SU_NEXTNO('D', 'devis-' + new Date().getFullYear()).then(function (no) { return a.db.collection('quotes').add(Object.assign(data, { no: no, status: 'attente', by: a.S.email, byName: a.myName(), at: a.TS() })).then(function (r) { a.log('devis', a.myName() + ' a fait le devis ' + no + ' · ' + a.fmt(data.total) + ' F'); return r.id; }); });
          p.then(function (id) { close(); location.hash = '#/devis/' + id; }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  function viewOne(id) {
    var a = A(), esc = a.esc;
    a.shell('devis', '<div class="stack" id="dv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    a.sub(a.db.collection('quotes').doc(id).onSnapshot(function (x) {
      var el = document.getElementById('dv'); if (!el) return;
      if (!x.exists) { el.innerHTML = '<a href="#/devis" class="small">‹ Devis</a><div class="card"><div class="empty">Devis introuvable.</div></div>'; return; }
      var d = x.data(); d.id = x.id; var s = ST[d.status] || ST.attente, t = d.oldAt ? new Date(d.oldAt) : a.toDate(d.at), open = d.status === 'attente' || d.status === 'accepte';
      el.innerHTML = '<a href="#/devis" class="small">‹ Devis</a><div class="head"><div><h1 style="font-size:22px">' + esc(d.no) + '</h1><div class="muted small">' + esc((d.client && d.client.name) || 'Client') + (d.client && d.client.phone ? ' · ' + esc(d.client.phone) : '') + (d.vehicle ? ' · ' + esc(d.vehicle) : '') + (t ? ' · ' + esc(new Intl.DateTimeFormat('fr-FR').format(t)) : '') + '</div></div><span class="badge ' + s[1] + '">' + s[0] + '</span></div>' +
        '<div class="card list">' + ((d.items || []).length ? d.items.map(function (i) { return '<div class="item"><span class="grow">' + esc(i.name) + ' × ' + a.fmt(i.qty) + '</span><span class="muted">' + a.fmt(i.price) + ' F</span><b>' + a.fmt(Math.round(i.qty * i.price)) + ' F</b></div>'; }).join('') : '<div class="item muted">Devis de l\'ancien logiciel : détail non repris.</div>') +
        '<div class="item"><b class="grow">Total</b><b>' + a.fmt(d.total) + ' F</b></div></div>' +
        (d.saleNo ? '<div class="note">Transformé en vente : ' + esc(d.saleNo) + '</div>' : '') +
        ((d.items || []).length ? '<button class="btn full wa" id="dPdf">Envoyer le devis en PDF</button>' : '') +
        (open && canMake() && (d.items || []).some(function (i) { return i.pid; }) && a.can(['vendeur', 'magasinier', 'agro']) ? '<button class="btn full" id="dSell">Transformer en vente (caisse)</button>' : '') +
        (open && canMake() ? '<div class="row" style="gap:8px"><button class="btn ghost grow" id="dEd">Modifier</button><button class="btn ghost grow" id="dNo">Refusé par le client</button></div>' : '');
      var on = function (k, f) { var b = el.querySelector('#' + k); if (b) b.onclick = f; };
      on('dPdf', function () {
        var D = window.SU_DOCS; if (!D) return a.toast('Mettez le logiciel à jour');
        var msg = 'Bonjour ' + ((d.client && d.client.name) || '') + ', voici votre devis ' + d.no + ' : ' + a.fmt(d.total) + ' F. Il est valable ' + (d.validDays || 15) + ' jours.\n' + ((window.SU_COMPANY || {}).name || 'Saloum Univers Services Groupe');
        var b = this; D.busy(b, function () { return D.quote(d).then(function (blob) { return D.share(blob, 'Devis-' + d.no + '.pdf', msg, d.client && d.client.phone); }); });
      });
      on('dEd', function () { editSheet(d); });
      on('dNo', function () { if (!confirm('Marquer ce devis comme refusé ?')) return; a.db.collection('quotes').doc(d.id).update({ status: 'refuse', updatedAt: Date.now(), updatedBy: a.S.email }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); });
      on('dSell', function () {
        var pieces = d.items.filter(function (i) { return i.pid; }), free = d.items.filter(function (i) { return !i.pid; });
        try { sessionStorage.setItem('su_cart', JSON.stringify(pieces.map(function (i) { return { pid: i.pid, name: i.name, ref: i.ref || '', unit: i.unit || 'piece', qty: i.qty, price: i.price, cat: i.cat || 'bmw' }; }))); sessionStorage.setItem('su_cartClient', JSON.stringify(d.client || {})); sessionStorage.setItem('su_cartQuote', d.id); } catch (e) {}
        if (free.length) a.toast(free.length + ' ligne(s) libre(s) à ajouter à la main dans la caisse');
        location.hash = '#/caisse';
      });
    }, function () { var el = document.getElementById('dv'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture refusée.</div></div>'; }));
  }
  window.SU_DEVIS = { totalOf: totalOf };
})();
