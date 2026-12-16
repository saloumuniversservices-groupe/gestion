/* Gestion SU — Rapports de bénéfice : par produit, par client, produits qui ne se vendent pas, stock qui dort.
   Calcul automatique : prix de vente − prix d'achat enregistré (productsPrivate). Réservé au gérant et au comptable. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var per = '30', tab = 'produits';
  function dayKey(d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d); }

  window.SU_VIEWS.rapports = function (arg) {
    var a = A(), esc = a.esc; if (arg) tab = arg;
    if (a.agroOnly && a.agroOnly()) return agroRep();
    if (!a.can(['comptable'])) { a.shell('rapports', '<div class="card"><div class="empty">Réservé au gérant et au comptable.</div></div>'); return; }
    var T = [['produits', 'Bénéfice par produit'], ['clients', 'Bénéfice par client'], ['dormant', 'Ne se vendent pas']];
    a.shell('rapports', '<div class="stack"><div class="head"><div><h1>Rapports</h1><div class="muted">Calculés tout seuls avec les ventes et les prix d\'achat.</div></div></div>' +
      '<div class="chips">' + T.map(function (t) { return '<a class="chip' + (tab === t[0] ? ' on' : '') + '" href="#/rapports/' + t[0] + '">' + t[1] + '</a>'; }).join('') + '</div>' +
      '<label class="row small muted" style="gap:8px">Période : <select class="input sm-input" id="rP">' + [['7', '7 derniers jours'], ['30', '30 derniers jours'], ['90', '3 derniers mois'], ['365', '12 derniers mois']].map(function (p) { return '<option value="' + p[0] + '"' + (per === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label>' +
      '<div id="rDoc"></div><div class="grid4" id="rK"><div class="card"><div class="empty">Calcul…</div></div></div><div class="card" id="rB"></div></div>');
    /* Les quatre petits boutons du rapport (PDF, Imprimer, WhatsApp, Partager), prêts dès que le calcul est fini. */
    var rep = null, perL = { '7': '7 derniers jours', '30': '30 derniers jours', '90': '3 derniers mois', '365': '12 derniers mois' }[per] || '';
    var docs = function () { var b = document.getElementById('rDoc'), F = window.SU_FIND; if (!b || !F || !window.SU_DOCS || !rep) return; b.innerHTML = F.docBar(); var t = T.filter(function (x) { return x[0] === tab; })[0][1];
      F.bindDocBar(b, function () { return window.SU_DOCS.report(rep); }, 'Rapport-' + t.replace(/[^\wÀ-ÿ]+/g, '-') + '.pdf', 'Rapport : ' + t + ' (' + perL + ').\n' + ((window.SU_COMPANY || {}).name || 'Saloum Univers Services Groupe'), ''); };
    document.getElementById('rP').onchange = function () { per = this.value; window.SU_VIEWS.rapports(); };
    var since = dayKey(new Date(Date.now() - (+per) * 864e5)), db = a.db, get = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { return []; }); };
    /* Les ventes recopiées sont comptées comme les autres : un seul logiciel, les mêmes chiffres. */
    var oldP = window.SU_OLD ? window.SU_OLD.rows('sales', since, dayKey(new Date())).catch(function () { return []; }) : Promise.resolve([]);
    Promise.all([get(db.collection('sales').where('day', '>=', since)), get(SU_DATA.products), get(SU_DATA.priv), get(db.collection('returns')), oldP]).then(function (r) {
      if (!document.getElementById('rK')) return; /* on a déjà quitté la page */
      var sales = r[0].filter(function (s) { return s.status !== 'annulee' && !s.legacy; }), prods = {}, cost = {}, zero = {}; /* zero : « Sans prix d'achat », c'est normal (v815) */
      r[1].forEach(function (p) { prods[p.id] = p; }); r[2].forEach(function (p) { cost[p.id] = p.cost || 0; if (p.noCost || p.kind === 'service') zero[p.id] = 1; });
      var back = {}; r[3].forEach(function (x) { if ((!window.SU_RET_OK || window.SU_RET_OK(x)) && x.at && (a.toDate(x.at) || 0) >= new Date(since)) (x.items || []).forEach(function (i) { back[i.pid] = (back[i.pid] || 0) + i.qty; }); });
      var byP = {}, byC = {}, ca = 0, co = 0, noCost = {};
      /* Lignes recopiées : la pièce est retrouvée par sa référence pour avoir son prix d'achat. */
      var nref = function (x) { return String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }, byRef = {}; r[1].forEach(function (p) { var k = nref(p.ref); if (k && !byRef[k]) byRef[k] = p; });
      (r[4] || []).forEach(function (o) {
        var tel = String(o.client_tele || '').replace(/\D/g, ''), walk = /walk-?in/i.test(o.client_name || ''), K = window.SU_CLIENTS && tel ? window.SU_CLIENTS.keyOf(tel) : '';
        sales.push({ legacyRow: 1, clientKey: walk ? '' : K, client: { name: walk ? '' : o.client_name || '' }, items: (o.L || []).map(function (l) { var p = byRef[nref(l.code)], q = +l.quantity || 0, t = l.total != null ? +l.total : q * (+l.pu || 0); return { pid: p ? p.id : 'old:' + (nref(l.code) || String(l.name || 'article').toUpperCase()), name: l.name || (p && p.name) || 'Article', ref: l.code || '', qty: q, price: q ? t / q : 0 }; }).concat(+o.discount ? [{ pid: 'old:REMISE', name: 'Remises accordées', ref: '', qty: 1, price: -(+o.discount) }] : []) });
      });
      sales.forEach(function (s) {
        var ck = s.clientKey || (s.client && s.client.name ? 'n:' + s.client.name : 'comptoir');
        var c = byC[ck] = byC[ck] || { name: (s.client && s.client.name) || 'Clients au comptoir', key: s.clientKey || '', n: 0, ca: 0, cost: 0 }; c.n++;
        (s.items || []).forEach(function (i) {
          var v = Math.round(i.qty * i.price), p = prods[i.pid], svc = !i.pid || (p && p.unit === 'service') || i.kind === 'mo' || i.kind === 'diag';
          var k = svc ? 0 : (cost[i.pid] || 0), cc = Math.round(i.qty * k); if (!svc && !k && i.pid && i.pid !== 'old:REMISE' && !zero[i.pid] && !(p && p.own)) noCost[i.pid] = 1;
          var key = i.pid || ('libre:' + (i.kind || 'mo')), x = byP[key] = byP[key] || { name: i.pid ? i.name : (i.kind === 'diag' ? 'Diagnostic' : "Main d'œuvre"), ref: i.ref || '', qty: 0, ca: 0, cost: 0, svc: svc };
          x.qty += i.qty; x.ca += v; x.cost += cc; c.ca += v; c.cost += cc; ca += v; co += cc;
        });
        /* Remise sur la facture : retirée des ventes (une ligne « Remise »), pour que le total soit celui des factures. */
        var dv = Math.round(+s.discount || 0); if (dv > 0) { var xr = byP['remise'] = byP['remise'] || { name: 'Remises sur les factures', ref: '', qty: 0, ca: 0, cost: 0, svc: true }; xr.qty += 1; xr.ca -= dv; c.ca -= dv; ca -= dv; }
      });
      var marg = ca ? Math.round((ca - co) / ca * 100) : 0, nNo = Object.keys(noCost).length;
      document.getElementById('rK').innerHTML = '<div class="card kpi"><div class="t">Ventes</div><div class="v">' + a.fmt(ca) + ' F</div><div class="small muted">' + sales.length + ' vente(s)</div></div>' +
        '<div class="card kpi"><div class="t">Coût des pièces</div><div class="v">' + a.fmt(co) + ' F</div></div>' +
        '<div class="card kpi"><div class="t">Bénéfice</div><div class="v ok">' + a.fmt(ca - co) + ' F</div><div class="small muted">marge ' + marg + ' %</div></div>';
      var F0 = function (v) { return a.fmt(Math.round(v || 0)) + ' F'; }, tName = T.filter(function (x) { return x[0] === tab; })[0][1];
      rep = { name: tName, period: perL, kpis: [['Ventes', F0(ca)], ['Coût des pièces', F0(co)], ['Bénéfice', F0(ca - co) + ' · ' + marg + ' %']], head: [], rows: [] };
      var el = document.getElementById('rB'), row = function (cells, head) { return '<tr>' + cells.map(function (c, i) { return (head ? '<th' : '<td') + (i ? ' class="n"' : '') + '>' + c + (head ? '</th>' : '</td>'); }).join('') + '</tr>'; };
      if (tab === 'produits') {
        var l = Object.keys(byP).map(function (k) { return byP[k]; }).sort(function (x, y) { return (y.ca - y.cost) - (x.ca - x.cost); });
        rep.head = ['Produit', 'Qté', 'Ventes', 'Coût', 'Bénéfice']; rep.rows = l.slice(0, 300).map(function (x) { return [x.name + (x.ref ? ' · ' + x.ref : ''), a.qty(x.qty), F0(x.ca), F0(x.cost), F0(x.ca - x.cost)]; });
        el.innerHTML = (nNo ? '<div class="note warn">' + nNo + ' pièce(s) vendue(s) sans prix d\'achat enregistré : leur bénéfice est compté comme tout le prix. Ajoutez le prix d\'achat dans la fiche du produit.</div>' : '') +
          '<div style="overflow:auto"><table class="jt"><thead>' + row(['Produit', 'Qté', 'Ventes', 'Coût', 'Bénéfice'], true) + '</thead><tbody>' + (l.length ? l.slice(0, 200).map(function (x) { return row([esc(x.name) + (x.ref ? '<div class="small muted">' + esc(x.ref) + '</div>' : ''), a.qty(x.qty), a.fmt(x.ca), x.svc ? '—' : a.fmt(x.cost), '<b>' + a.fmt(x.ca - x.cost) + '</b>']); }).join('') : '<tr><td colspan="5" class="muted">Aucune vente sur cette période.</td></tr>') + '</tbody></table></div>';
      } else if (tab === 'clients') {
        var c2 = Object.keys(byC).map(function (k) { return byC[k]; }).sort(function (x, y) { return (y.ca - y.cost) - (x.ca - x.cost); });
        rep.head = ['Client', 'Ventes', 'Montant', 'Bénéfice']; rep.rows = c2.slice(0, 300).map(function (x) { return [x.name, a.fmt(x.n), F0(x.ca), F0(x.ca - x.cost)]; });
        el.innerHTML = '<div style="overflow:auto"><table class="jt"><thead>' + row(['Client', 'Ventes', 'Montant', 'Bénéfice'], true) + '</thead><tbody>' + (c2.length ? c2.slice(0, 200).map(function (x) { return row([x.key ? '<a href="#/clients/' + esc(x.key) + '">' + esc(x.name) + '</a>' : esc(x.name), x.n, a.fmt(x.ca), '<b>' + a.fmt(x.ca - x.cost) + '</b>']); }).join('') : '<tr><td colspan="4" class="muted">Aucune vente sur cette période.</td></tr>') + '</tbody></table></div>';
      } else {
        var sold = {}; sales.forEach(function (s) { (s.items || []).forEach(function (i) { if (i.pid) sold[i.pid] = 1; }); });
        var d = r[1].filter(function (p) { var q = Object.keys(p.stock || {}).reduce(function (t, k) { return t + (+p.stock[k] || 0); }, 0); p._q = q; p._v = q * (cost[p.id] || 0); return p.unit !== 'service' && q > 0 && !sold[p.id]; }).sort(function (x, y) { return y._v - x._v || y._q - x._q; });
        var val = d.reduce(function (t, p) { return t + p._v; }, 0);
        rep.kpis = [['Produits sans vente', a.fmt(d.length)], ['Valeur d\'achat', F0(val)]]; rep.head = ['Produit', 'En stock', 'Valeur d\'achat', 'Prix de vente']; rep.rows = d.slice(0, 300).map(function (p) { return [p.name, a.fmt(p._q), F0(p._v), p.price ? F0(p.price) : '—']; });
        el.innerHTML = '<div class="note">' + d.length + ' produit(s) en stock sans aucune vente sur la période · valeur d\'achat ' + a.fmt(val) + ' F (quand le prix d\'achat est connu). Pensez à une promotion ou à les mettre en avant sur la boutique.</div>' +
          '<div style="overflow:auto"><table class="jt"><thead>' + row(['Produit', 'En stock', 'Valeur d\'achat', 'Prix de vente'], true) + '</thead><tbody>' + d.slice(0, 300).map(function (p) { return row(['<a href="#/stock/' + esc(p.id) + '">' + esc(p.name) + '</a><div class="small muted">' + esc(p.ref || '') + '</div>', a.fmt(p._q), cost[p.id] ? a.fmt(p._v) : '—', a.fmt(p.price || 0)]); }).join('') + '</tbody></table></div>';
      }
      docs();
    });
  };
  /* Rapports du responsable agro (demande du propriétaire, 12/12/2026 : « la même page que nous, seulement ce qui le concerne ») : même page, même décor,
     seulement Saloum Agro. Il ne voit pas les prix d'achat : à la place du coût, les dépenses de Saloum Agro de la période. */
  function agroRep() {
    var a = A(), esc = a.esc, T = [['produits', 'Ventes par produit'], ['clients', 'Ventes par client'], ['dormant', 'Ne se vendent pas']]; if (!T.some(function (t) { return t[0] === tab; })) tab = 'produits';
    var perL = { '7': '7 derniers jours', '30': '30 derniers jours', '90': '3 derniers mois', '365': '12 derniers mois' }[per] || '', rep = null;
    a.shell('rapports', '<div class="stack"><div class="head"><div><h1>Rapports</h1><div class="muted">Calculés tout seuls avec les ventes et les dépenses de Saloum Agro.</div></div></div>' +
      '<div class="chips">' + T.map(function (t) { return '<a class="chip' + (tab === t[0] ? ' on' : '') + '" href="#/rapports/' + t[0] + '">' + t[1] + '</a>'; }).join('') + '</div>' +
      '<label class="row small muted" style="gap:8px">Période : <select class="input sm-input" id="rP">' + [['7', '7 derniers jours'], ['30', '30 derniers jours'], ['90', '3 derniers mois'], ['365', '12 derniers mois']].map(function (p) { return '<option value="' + p[0] + '"' + (per === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label>' +
      '<div id="rDoc"></div><div class="grid4" id="rK"><div class="card"><div class="empty">Calcul…</div></div></div><div class="card" id="rB"></div></div>');
    document.getElementById('rP').onchange = function () { per = this.value; window.SU_VIEWS.rapports(); };
    var since = dayKey(new Date(Date.now() - (+per) * 864e5)), db = a.db, get = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { return []; }); };
    Promise.all([get(db.collection('sales').where('act', '==', 'agro')), get(db.collection('expenses').where('act', '==', 'agro')), window.SU_DATA ? get(SU_DATA.products) : Promise.resolve([])]).then(function (r) {
      if (!document.getElementById('rK')) return;
      var sales = r[0].filter(function (s) { return s.status !== 'annulee' && !s.legacy && String(s.day || '') >= since; });
      var dep = r[1].filter(function (x) { return x.status !== 'annulee' && String(x.date || '') >= since; }).reduce(function (t, x) { return t + (+x.amount || 0); }, 0);
      var byP = {}, byC = {}, ca = 0;
      sales.forEach(function (s) {
        var ck = s.clientKey || (s.client && s.client.name ? 'n:' + s.client.name : 'comptoir'), c = byC[ck] = byC[ck] || { name: (s.client && s.client.name) || 'Clients au comptoir', key: s.clientKey || '', n: 0, ca: 0 }; c.n++;
        (s.items || []).forEach(function (i) { var v = Math.round(i.qty * i.price), k = i.pid || 'libre', x = byP[k] = byP[k] || { name: i.name || 'Article', ref: i.ref || '', qty: 0, ca: 0 }; x.qty += i.qty; x.ca += v; c.ca += v; ca += v; }); var dv = Math.round(+s.discount || 0); if (dv > 0) { var xr = byP.remise = byP.remise || { name: 'Remises sur les factures', ref: '', qty: 0, ca: 0 }; xr.qty += 1; xr.ca -= dv; c.ca -= dv; ca -= dv; }
      });
      var F0 = function (v) { return a.fmt(Math.round(v || 0)) + ' F'; };
      document.getElementById('rK').innerHTML = '<div class="card kpi"><div class="t">Ventes</div><div class="v">' + a.fmt(ca) + ' F</div><div class="small muted">' + sales.length + ' vente(s)</div></div>' +
        '<div class="card kpi"><div class="t">Dépenses</div><div class="v">' + a.fmt(dep) + ' F</div></div>' +
        '<div class="card kpi"><div class="t">Ventes − dépenses</div><div class="v ok">' + a.fmt(ca - dep) + ' F</div></div>';
      var tName = T.filter(function (x) { return x[0] === tab; })[0][1];
      rep = { name: tName + ' · Saloum Agro', period: perL, kpis: [['Ventes', F0(ca)], ['Dépenses', F0(dep)], ['Ventes − dépenses', F0(ca - dep)]], head: [], rows: [] };
      var el = document.getElementById('rB'), row = function (cells, head) { return '<tr>' + cells.map(function (c, i) { return (head ? '<th' : '<td') + (i ? ' class="n"' : '') + '>' + c + (head ? '</th>' : '</td>'); }).join('') + '</tr>'; };
      if (tab === 'produits') {
        var l = Object.keys(byP).map(function (k) { return byP[k]; }).sort(function (x, y) { return y.ca - x.ca; });
        rep.head = ['Produit', 'Qté', 'Ventes']; rep.rows = l.slice(0, 300).map(function (x) { return [x.name + (x.ref ? ' · ' + x.ref : ''), a.qty(x.qty), F0(x.ca)]; });
        el.innerHTML = '<div style="overflow:auto"><table class="jt"><thead>' + row(['Produit', 'Qté', 'Ventes'], true) + '</thead><tbody>' + (l.length ? l.slice(0, 200).map(function (x) { return row([esc(x.name) + (x.ref ? '<div class="small muted">' + esc(x.ref) + '</div>' : ''), a.qty(x.qty), '<b>' + a.fmt(x.ca) + '</b>']); }).join('') : '<tr><td colspan="3" class="muted">Aucune vente sur cette période.</td></tr>') + '</tbody></table></div>';
      } else if (tab === 'clients') {
        var c2 = Object.keys(byC).map(function (k) { return byC[k]; }).sort(function (x, y) { return y.ca - x.ca; });
        rep.head = ['Client', 'Ventes', 'Montant']; rep.rows = c2.slice(0, 300).map(function (x) { return [x.name, a.fmt(x.n), F0(x.ca)]; });
        el.innerHTML = '<div style="overflow:auto"><table class="jt"><thead>' + row(['Client', 'Ventes', 'Montant'], true) + '</thead><tbody>' + (c2.length ? c2.slice(0, 200).map(function (x) { return row([x.key ? '<a href="#/clients/' + esc(x.key) + '">' + esc(x.name) + '</a>' : esc(x.name), x.n, '<b>' + a.fmt(x.ca) + '</b>']); }).join('') : '<tr><td colspan="3" class="muted">Aucune vente sur cette période.</td></tr>') + '</tbody></table></div>';
      } else {
        var sold = {}; sales.forEach(function (s) { (s.items || []).forEach(function (i) { if (i.pid) sold[i.pid] = 1; }); });
        var d = r[2].filter(function (p) { if (!window.SU_IS_AGRO || !SU_IS_AGRO(p.cat)) return false; var q = Object.keys(p.stock || {}).reduce(function (t, k) { return t + (+p.stock[k] || 0); }, 0); p._q = q; return p.unit !== 'service' && q > 0 && !sold[p.id]; }).sort(function (x, y) { return y._q - x._q; });
        rep.kpis = [['Produits sans vente', a.fmt(d.length)]]; rep.head = ['Produit', 'En stock', 'Prix de vente']; rep.rows = d.slice(0, 300).map(function (p) { return [p.name, a.qty(p._q), p.price ? F0(p.price) : '—']; });
        el.innerHTML = '<div class="note">' + d.length + ' produit(s) de Saloum Agro en stock sans aucune vente sur la période.</div>' +
          '<div style="overflow:auto"><table class="jt"><thead>' + row(['Produit', 'En stock', 'Prix de vente'], true) + '</thead><tbody>' + d.slice(0, 300).map(function (p) { return row(['<a href="#/stock/' + esc(p.id) + '">' + esc(p.name) + '</a><div class="small muted">' + esc(p.ref || '') + '</div>', a.qty(p._q), a.fmt(p.price || 0)]); }).join('') + '</tbody></table></div>';
      }
      var b = document.getElementById('rDoc'), Fd = window.SU_FIND; if (b && Fd && window.SU_DOCS) { b.innerHTML = Fd.docBar(); Fd.bindDocBar(b, function () { return window.SU_DOCS.report(rep); }, 'Rapport-Saloum-Agro.pdf', 'Rapport Saloum Agro : ' + tName + ' (' + perL + ').', ''); }
    });
  }
})();
