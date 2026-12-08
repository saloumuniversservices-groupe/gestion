/* Gestion SU — module Saloum Agro : tout ce qui concerne l'agro, sur une seule page (demande du propriétaire, 08/12/2026 :
   « El Hadji MBOW doit voir tout ce qui concerne l'agro : les dépenses, les comptes de versement, le compte principal Saloum Agro,
   les ventes, bref tous les détails » et « tout ce qui ne touche pas Saloum Agro, il ne doit pas le voir »).
   Onglets : Comptes (Saloum Agro, versements de Cheikh et d'El Hadji, avec chaque mouvement), Ventes, Dépenses, Versements à Mandiaye.
   Tout est lu avec des recherches limitées à l'agro (act == 'agro', comptes agro), les seules que les règles ouvrent au rôle « agro ».
   Lecture seule : rien ne s'écrit ici. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var TABS = [['comptes', 'Comptes'], ['ventes', 'Ventes'], ['depenses', 'Dépenses'], ['versements', 'Versements']];
  var PER = [['jour', "Aujourd'hui"], ['7j', '7 jours'], ['mois', 'Ce mois'], ['tout', 'Tout']];
  var MODE = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', banque: 'Banque BOA', cbao: 'Banque CBAO', virement: 'Virement', cheque: 'Chèque', credit: 'À crédit', echange: 'Échange' };
  var st = { tab: 'comptes', per: 'mois', q: '', acc: '', shown: 60 };
  function ms(t) { var a = A(); return t ? (typeof t === 'number' ? t : (a.toDate(t) || new Date()).getTime()) : 0; }
  function day(t) { return t ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : ''; }
  function from() { var n = new Date(); return st.per === 'jour' ? new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() : st.per === '7j' ? Date.now() - 7 * 864e5 : st.per === 'mois' ? new Date(n.getFullYear(), n.getMonth(), 1).getTime() : 0; }
  function nrm(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  window.SU_VIEWS.agro = function (tab) {
    var a = A(), esc = a.esc, F = function (v) { return (v < 0 ? '− ' : '') + a.fmt(Math.abs(Math.round(v || 0))) + ' F'; };
    if (!(a.S.owner || a.can(['agro']))) { a.shell('agro', '<div class="card"><div class="empty">Réservé à l\'équipe Saloum Agro et au gérant.</div></div>'); return; }
    if (tab && TABS.some(function (t) { return t[0] === tab; })) st.tab = tab;
    a.shell('agro', '<div class="stack"><div class="head"><div><h1>Saloum Agro</h1><div class="muted">Tout l\'agro au même endroit : l\'argent des comptes, les ventes, les dépenses et les versements à Mandiaye. Lecture seule.</div></div></div>' +
      '<div class="chips" id="agT">' + TABS.map(function (t) { return '<button type="button" class="chip' + (st.tab === t[0] ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="chips" id="agP">' + PER.map(function (p) { return '<button type="button" class="chip' + (st.per === p[0] ? ' on' : '') + '" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      '<div id="agK" class="grid3"></div>' +
      '<label class="search">' + a.I.search + '<input id="agQ" type="search" autocomplete="off" placeholder="Chercher : client, numéro, article, dépense…" aria-label="Chercher" value="' + esc(st.q) + '"></label>' +
      '<div id="agB"><div class="card"><div class="empty">Chargement…</div></div></div><div id="agMore"></div></div>');
    var D = { sales: [], pays: [], exps: [], vers: [], accs: [], fixes: [], mv: [], ok: false, err: false };
    var db = a.db, get = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }); };
    var AG = (window.SU_ACCT && window.SU_ACCT.AGRO) || ['acc-map', 'acc-v-cheikh', 'acc-v-elhadji', 'old-12'];
    var bal = function (c) { return (+c.opening || 0) + (c.adjust && c.adjust.on ? (+c.adjust.amount || 0) : 0) + (c.startAdjust ? (+c.startAdjust.amount || 0) : 0) + D.fixes.filter(function (f) { return f.accId === c.id; }).reduce(function (t, f) { return t + (+f.amount || 0); }, 0) + D.mv.filter(function (m) { return m.acct === c.id; }).reduce(function (t, m) { return t + m.amt; }, 0); };
    var paidOf = function (s) { var p = D.pays.filter(function (x) { return x.saleId === s.id && x.mode !== 'echange'; }).reduce(function (t, x) { return t + (+x.amount || 0); }, 0); return s.pay === 'credit' ? p : Math.round(+s.total || 0); };
    var hit = function (txt) { var q = nrm(st.q).trim(); return !q || nrm(txt).indexOf(q) >= 0; };
    var kpi = function (t, v, sub, cls) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + v + '</div>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div>'; };
    var more = function (n) { var m = document.getElementById('agMore'); if (!m) return; m.innerHTML = n > st.shown ? '<button class="btn ghost full" id="moreBtn">Afficher plus (' + a.fmt(n - st.shown) + ' restants)</button>' : ''; var b = document.getElementById('moreBtn'); if (b) b.onclick = function () { st.shown += 60; draw(); }; };
    var draw = function () {
      var B = document.getElementById('agB'), K = document.getElementById('agK'); if (!B) return;
      [].forEach.call(document.querySelectorAll('#agT [data-t]'), function (x) { x.classList.toggle('on', x.dataset.t === st.tab); });
      [].forEach.call(document.querySelectorAll('#agP [data-p]'), function (x) { x.classList.toggle('on', x.dataset.p === st.per); });
      if (D.err) { K.innerHTML = ''; B.innerHTML = '<div class="card"><div class="empty">Lecture refusée pour le moment. Le gérant doit ouvrir l\'agro à ce compte (règles de la base).</div></div>'; more(0); return; }
      if (!D.ok) return;
      var t0 = from(), S = D.sales.filter(function (s) { return s.status !== 'annulee' && ms(s.at) >= t0; }), E = D.exps.filter(function (x) { return x.status !== 'annulee' && !x.legacy && (x.date ? new Date(x.date + 'T12:00:00').getTime() : ms(x.at)) >= t0; });
      var vt = S.reduce(function (t, s) { return t + (+s.total || 0); }, 0), et = E.reduce(function (t, x) { return t + (+x.amount || 0); }, 0), du = S.reduce(function (t, s) { return t + Math.max(0, (+s.total || 0) - paidOf(s)); }, 0);
      K.innerHTML = kpi('Ventes agro', F(vt), S.length + ' vente' + (S.length > 1 ? 's' : '')) + kpi('Dépenses agro', F(et), E.length + ' dépense' + (E.length > 1 ? 's' : '')) + kpi('Ventes − dépenses', F(vt - et), du ? 'reste à encaisser : ' + F(du) : 'tout est encaissé', vt - et >= 0 ? 'ok' : 'warn');
      var html = '', n = 0;
      if (st.tab === 'comptes') {
        var accs = D.accs.filter(function (c) { return !c.closed || Math.round(bal(c)); });
        html = '<div class="cm-grid">' + accs.map(function (c) { var v = bal(c); return '<button type="button" class="card kpi ag-acc' + (st.acc === c.id ? ' on' : '') + '" data-acc="' + esc(c.id) + '" style="text-align:left"><div class="t">' + esc(c.name || c.id) + (c.closed ? ' · fermé' : '') + '</div><div class="v ' + (v >= 0 ? 'ok' : 'warn') + '">' + F(v) + '</div><div class="small muted">' + (c.holder ? 'Argent encore chez la personne, pas encore versé à Mandiaye' : c.agro ? 'Compte principal de Saloum Agro' : 'Ancien compte') + '</div></button>'; }).join('') + '</div>';
        var M = D.mv.filter(function (m) { return AG.indexOf(m.acct) >= 0 && (!st.acc || m.acct === st.acc) && m.t >= t0 && hit(m.label + ' ' + (m.by || '')); });
        D.fixes.forEach(function (f) { if ((st.acc && f.accId !== st.acc) || ms(f.at) < t0) return; var l = (f.xfer ? 'Transfert' + (f.amount < 0 ? ' vers ' : ' depuis ') + (f.peerName || '') : 'Correction du solde') + (f.reason ? ' · ' + f.reason : ''); if (hit(l + ' ' + (f.byName || ''))) M.push({ t: ms(f.at), amt: +f.amount || 0, label: l, acct: f.accId, by: f.byName || '', acc: f.mode || '' }); });
        M.sort(function (x, y) { return y.t - x.t; }); n = M.length;
        var inn = M.filter(function (m) { return m.amt > 0; }).reduce(function (t, m) { return t + m.amt; }, 0), out = M.filter(function (m) { return m.amt < 0; }).reduce(function (t, m) { return t - m.amt; }, 0);
        var nm = function (id) { var c = D.accs.filter(function (x) { return x.id === id; })[0]; return c ? c.name : id; };
        html += '<div class="cm-ios"><div class="cm-io in"><span>Entré</span><b>+ ' + a.fmt(inn) + ' F</b></div><div class="cm-io out"><span>Sorti</span><b>− ' + a.fmt(out) + ' F</b></div></div>' +
          '<div class="card"><div class="card-h">Mouvements' + (st.acc ? ' · ' + esc(nm(st.acc)) : ' des comptes agro') + (st.acc ? ' <button type="button" class="btn sm ghost" data-acc="">Tous les comptes</button>' : '') + '</div><div class="list">' +
          (M.length ? M.slice(0, st.shown).map(function (m) { return '<div class="item"><div class="grow"><span class="ellipsis" style="display:block">' + esc(m.label) + '</span><div class="small muted">' + esc([day(m.t), nm(m.acct), MODE[m.acc] || '', m.by].filter(Boolean).join(' · ')) + '</div></div><b class="' + (m.amt >= 0 ? 'ok' : 'warn') + '" style="white-space:nowrap">' + (m.amt >= 0 ? '+ ' : '− ') + a.fmt(Math.abs(Math.round(m.amt))) + ' F</b></div>'; }).join('') : '<div class="empty">Aucun mouvement sur cette période.</div>') + '</div></div>';
      } else if (st.tab === 'ventes') {
        var L = S.filter(function (s) { return hit([s.no, (s.client || {}).name, (s.client || {}).phone, s.byName, s.site, (s.items || []).map(function (i) { return i.name; }).join(' ')].join(' ')); }).sort(function (x, y) { return ms(y.at) - ms(x.at); }); n = L.length;
        html = '<div class="card list">' + (L.length ? L.slice(0, st.shown).map(function (s) {
          var c = s.client || {}, pd = paidOf(s), rest = Math.max(0, Math.round((+s.total || 0) - pd));
          return '<div class="item" style="display:block"><div class="row" style="gap:8px;align-items:baseline"><b class="grow">' + esc(s.no || '') + ' · ' + esc(c.name || 'Client au comptoir') + '</b><b>' + F(s.total) + '</b></div>' +
            '<div class="small muted">' + esc([day(ms(s.at)), s.site, s.byName ? 'vendu par ' + s.byName : '', c.phone || ''].filter(Boolean).join(' · ')) + '</div>' +
            '<div class="small">' + (s.items || []).map(function (i) { return esc(i.name || '') + ' × ' + esc(a.qty ? a.qty(+i.qty || 0) : i.qty) + (i.unit && i.unit !== 'piece' ? ' ' + esc(i.unit) : '') + ' à ' + a.fmt(+i.price || 0) + ' F'; }).join(' · ') + '</div>' +
            '<div class="small" style="margin-top:2px;font-weight:600;color:var(' + (rest ? '--rouge' : '--vert') + ')">' + (s.pay === 'credit' ? (a.payTxt && s.split && s.split.length ? 'Payé : ' + esc(a.payTxt(s)) + ' · ' : 'Payé : ' + F(pd) + ' · ') + (rest ? 'reste à payer ' + F(rest) : 'tout payé') : 'Payé · ' + esc(MODE[s.pay] || s.pay || '')) + '</div></div>';
        }).join('') : '<div class="empty">Aucune vente agro sur cette période.</div>') + '</div>';
      } else if (st.tab === 'depenses') {
        var EXP = (window.SU_PURCH || {}).EXP || {}, L2 = E.filter(function (x) { return hit([EXP[x.cat] || x.cat, x.note, x.supplier, x.byName, x.ref, (x.lines || []).map(function (l) { return l.d; }).join(' ')].join(' ')); }).sort(function (x, y) { return (y.date || '').localeCompare(x.date || '') || ms(y.at) - ms(x.at); }); n = L2.length;
        html = '<div class="card list">' + (L2.length ? L2.slice(0, st.shown).map(function (x) {
          return '<div class="item" style="display:block"><div class="row" style="gap:8px;align-items:baseline"><b class="grow">' + esc(EXP[x.cat] || x.cat || 'Dépense') + (x.note ? ' · ' + esc(x.note) : '') + '</b><b class="warn">− ' + a.fmt(+x.amount || 0) + ' F</b></div>' +
            '<div class="small muted">' + esc([x.date ? x.date.split('-').reverse().join('/') : day(ms(x.at)), x.supplier, MODE[x.mode] || '', x.byName ? 'noté par ' + x.byName : ''].filter(Boolean).join(' · ')) + '</div>' +
            (window.SU_PURCH && window.SU_PURCH.recuHTML ? window.SU_PURCH.recuHTML(x) : '') + (a.filesHTML ? a.filesHTML(x.files) : '') + '</div>';
        }).join('') : '<div class="empty">Aucune dépense agro sur cette période.</div>') + '</div>';
      } else {
        var V = D.vers.filter(function (x) { return ms(x.at) >= t0 && hit([x.byName, x.text, x.status].join(' ')); }).sort(function (x, y) { return ms(y.at) - ms(x.at); }); n = V.length;
        var STT = { ouvert: ['En attente de Mandiaye', '--rouge'], confirme: ['Reçu par Mandiaye', '--vert'], refuse: ['Refusé', '--rouge'] };
        html = '<div class="card list">' + (V.length ? V.slice(0, st.shown).map(function (x) { var s2 = STT[x.status] || [x.status || '', '--encre'];
          return '<div class="item" style="display:block"><div class="row" style="gap:8px;align-items:baseline"><b class="grow">' + esc(x.byName || '') + ' → Mandiaye</b><b>' + F(x.amount) + '</b></div>' +
            '<div class="small muted">' + esc([day(ms(x.at)), MODE[x.pay] || x.pay || '', x.text || ''].filter(Boolean).join(' · ')) + '</div>' +
            '<div class="small" style="font-weight:600;color:var(' + s2[1] + ')">' + esc(s2[0]) + (x.doneAt ? ' · ' + esc(day(+x.doneAt)) : '') + (x.paidAmount && +x.paidAmount !== +x.amount ? ' · montant reçu ' + F(x.paidAmount) : '') + '</div>' + (a.filesHTML ? a.filesHTML(x.files) : '') + '</div>'; }).join('') : '<div class="empty">Aucun versement sur cette période.</div>') + '</div>';
      }
      B.innerHTML = html; more(n);
    };
    document.getElementById('agT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; st.tab = b.dataset.t; st.shown = 60; try { history.replaceState(null, '', '#/agro/' + st.tab); } catch (x) {} draw(); };
    document.getElementById('agP').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; st.per = b.dataset.p; st.shown = 60; draw(); };
    document.getElementById('agB').onclick = function (e) { var b = e.target.closest('[data-acc]'); if (!b) return; st.acc = st.acc === b.dataset.acc ? '' : b.dataset.acc; st.shown = 60; draw(); };
    var tq; document.getElementById('agQ').oninput = function () { var v = this.value; clearTimeout(tq); tq = setTimeout(function () { st.q = v; st.shown = 60; draw(); }, 170); };
    /* Chaque lecture est limitée à l'agro : c'est ce que les règles de la base permettent au rôle « agro ». */
    Promise.all([
      get(db.collection('sales').where('act', '==', 'agro')), get(db.collection('payments').where('act', '==', 'agro')), get(db.collection('expenses').where('act', '==', 'agro')),
      get(db.collection('echanges').where('vers', '==', true)), get(db.collection('accountFixes').where('accId', 'in', AG)),
      Promise.all(AG.map(function (id) { return db.collection('accounts').doc(id).get().then(function (d) { return d.exists ? Object.assign({ id: d.id }, d.data()) : null; }); })),
      window.SU_ACCT && window.SU_ACCT.all ? window.SU_ACCT.all('agro') : Promise.resolve([])
    ]).then(function (r) {
      D.sales = r[0]; D.pays = r[1]; D.exps = r[2]; D.vers = r[3]; D.fixes = r[4]; D.accs = r[5].filter(Boolean); D.mv = r[6] || []; D.ok = true; draw();
    }, function () { D.err = true; draw(); });
  };
})();
