/* Gestion SU — module Saloum Agro : tout ce qui concerne l'agro, sur une seule page (demande du propriétaire, 08/12/2026 :
   « Elhadji MBOW doit voir tout ce qui concerne l'agro : les dépenses, les comptes de versement, le compte principal Saloum Agro,
   les ventes, bref tous les détails » et « tout ce qui ne touche pas Saloum Agro, il ne doit pas le voir »).
   Onglets : Comptes (Saloum Agro, versements de Cheikh et d'Elhadji, avec chaque mouvement), Ventes, Dépenses, Versements à Mandiaye.
   Ventes, dépenses et versements sont lus avec des recherches limitées à l'agro (act == 'agro', vers == true), les seules que les règles ouvrent au rôle « agro » ;
   les soldes et mouvements des comptes viennent de agroView/ledger (même calcul que « Comptes de caisse », fait par ceux qui voient tout).
   Lecture seule : rien ne s'écrit ici. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var TABS = [['comptes', 'Comptes'], ['ventes', 'Ventes'], ['depenses', 'Dépenses'], ['versements', 'Versements'], ['rapport', 'Rapport']];
  /* Dépenses : Saloum Agro, ou Saloum Univers Services Groupe (demande du propriétaire, 12/12/2026 : Elhadji voit les deux dans Argent › Dépenses). */
  var ACTS = [['agro', 'Saloum Agro'], ['suns', 'Saloum Univers Services Groupe']];
  var PER = [['jour', "Aujourd'hui"], ['7j', '7 jours'], ['mois', 'Ce mois'], ['tout', 'Tout']];
  var MODE = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', banque: 'Banque BOA', cbao: 'Banque CBAO', virement: 'Virement', cheque: 'Chèque', credit: 'À crédit', echange: 'Échange' };
  var st = { tab: 'comptes', per: 'mois', q: '', acc: '', shown: 60, act: 'agro' };
  function ms(t) { var a = A(); return t ? (typeof t === 'number' ? t : (a.toDate(t) || new Date()).getTime()) : 0; }
  function day(t) { return t ? new Intl.DateTimeFormat('fr-FR', t % 864e5 === 432e5 ? { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: 'numeric' } /* rangé à midi pile : seul le jour est connu, pas d'heure inventée (v1041) */ : { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : ''; }
  function from() { var n = new Date(); return st.per === 'jour' ? new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() : st.per === '7j' ? Date.now() - 7 * 864e5 : st.per === 'mois' ? new Date(n.getFullYear(), n.getMonth(), 1).getTime() : 0; }
  function nrm(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  window.SU_VIEWS.agro = function (tab) {
    var a = A(), esc = a.esc, F = function (v) { return (v < 0 ? '− ' : '') + a.fmt(Math.abs(Math.round(v || 0))) + ' F'; };
    if (!(a.S.owner || a.can(['agro']))) { a.shell('agro', '<div class="card"><div class="empty">Réservé à l\'équipe Saloum Agro et au gérant.</div></div>'); return; }
    if (tab && TABS.some(function (t) { return t[0] === tab; })) st.tab = tab;
    /* Plus de rubrique « Saloum Agro » (demande du propriétaire, 12/12/2026) : chaque page s'ouvre depuis sa rubrique du menu (Ventes, Argent),
       avec son propre titre et sans les onglets des autres pages. */
    var TT = { comptes: ['Comptes de caisse', 'Saloum Agro et Versements Saloum Agro (touchez-le pour voir ses deux sous-comptes).'], ventes: ['Toutes les ventes', 'Les ventes de Saloum Agro.'], depenses: ['Dépenses', 'Saloum Agro et Saloum Univers Services Groupe.'], versements: ['Versements à Mandiaye', 'L\'argent de l\'agro remis à Mandiaye.'], rapport: ['Rapports', 'Le rapport de Saloum Agro.'] }[st.tab] || ['Saloum Agro', ''];
    a.shell('agro', '<div class="stack"><div class="head"><div><h1>' + esc(TT[0]) + '</h1><div class="muted">' + esc(TT[1]) + '</div></div></div>' +
      '<div class="chips" id="agT" hidden>' + TABS.map(function (t) { return '<button type="button" class="chip' + (st.tab === t[0] ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="chips" id="agP">' + PER.map(function (p) { return '<button type="button" class="chip' + (st.per === p[0] ? ' on' : '') + '" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      '<div id="agK" class="grid3"></div>' +
      '<label class="search">' + a.I.search + '<input id="agQ" type="search" autocomplete="off" placeholder="Chercher : client, numéro, article, dépense…" aria-label="Chercher" value="' + esc(st.q) + '"></label>' +
      '<div id="agB"><div class="card"><div class="empty">Chargement…</div></div></div><div id="agMore"></div></div>');
    var D = { sales: [], pays: [], exps: [], suns: null, sunsErr: false, vers: [], accs: [], at: 0, ok: false, err: false };
    var db = a.db, get = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }); };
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
        /* Soldes et mouvements : le même calcul que « Comptes de caisse », rangé dans agroView/ledger (voir agroSnap() dans caisses.js). */
        var accs = D.accs.filter(function (c) { return !c.closed || c.bal; });
        var H = accs.filter(function (c) { return c.holder; }), grpOn = st.acc === 'grp' || H.some(function (c) { return c.id === st.acc; });
        var short = function (c) { return String(c.name || c.id).replace(/^Versements Agro · /, ''); };
        var acard = function (c) { return '<button type="button" class="card kpi ag-acc' + (st.acc === c.id ? ' on' : '') + '" data-acc="' + esc(c.id) + '" style="text-align:left"><div class="t">' + esc(c.holder ? short(c) : (c.name || c.id)) + (c.closed ? ' · fermé' : '') + '</div><div class="v ' + (c.bal >= 0 ? 'ok' : 'warn') + '">' + F(c.bal) + '</div><div class="small muted">' + (c.holder ? 'Sous-compte : argent encore chez lui, pas encore reçu par Mandiaye' : c.agro ? 'Compte principal de Saloum Agro' : 'Ancien compte') + '</div></button>'; };
        var gcard = function () { var v = H.reduce(function (t, c) { return t + c.bal; }, 0); return '<button type="button" class="card kpi ag-acc' + (grpOn ? ' on' : '') + '" data-acc="grp" style="text-align:left"><div class="t">Versements Saloum Agro</div><div class="v ' + (v >= 0 ? 'ok' : 'warn') + '">' + F(v) + '</div><div class="small muted">Argent des ventes agro pas encore reçu par Mandiaye · touchez pour voir les ' + H.length + ' sous-comptes</div></button>'; };
        html = (D.at ? '<div class="small muted" style="margin:0 2px 6px">Comptes calculés le ' + esc(day(D.at)) + (D.live ? ', plus ' + D.live + ' mouvement' + (D.live > 1 ? 's' : '') + ' enregistré' + (D.live > 1 ? 's' : '') + ' depuis, comptés tout de suite' : '') + ' (tout l\'argent de chaque compte, comme dans Comptes de caisse).</div>' : '<div class="note">Les comptes ne sont pas encore calculés : ils le seront dès que le gérant ouvre le logiciel.</div>') +
          '<div class="cm-grid">' + accs.filter(function (c) { return !c.holder; }).map(acard).join('') + (H.length ? gcard() : '') + '</div>' +
          /* Les deux sous-comptes (Cheikh, Elhadji) ne se voient qu'en touchant « Versements Saloum Agro » (demande du propriétaire, 08/12/2026). */
          (grpOn ? '<div class="at-sec">Sous-comptes de Versements Saloum Agro</div><div class="cm-grid">' + H.map(acard).join('') + '</div>' : '');
        var M = []; accs.forEach(function (c) { if (st.acc === 'grp' ? !c.holder : (st.acc && c.id !== st.acc)) return; (c.moves || []).forEach(function (m) { if (m.src === 'base' || m.t < t0 || !hit(m.label + ' ' + (m.by || ''))) return; M.push(Object.assign({ acct: c.id }, m)); }); });
        M.sort(function (x, y) { return y.t - x.t; }); n = M.length;
        var inn = M.filter(function (m) { return m.amt > 0; }).reduce(function (t, m) { return t + m.amt; }, 0), out = M.filter(function (m) { return m.amt < 0; }).reduce(function (t, m) { return t - m.amt; }, 0);
        var nm = function (id) { if (id === 'grp') return 'Versements Saloum Agro'; var c = D.accs.filter(function (x) { return x.id === id; })[0]; return c ? (c.holder ? 'Versements Saloum Agro · ' + short(c) : c.name) : id; };
        html += '<div class="cm-ios"><div class="cm-io in"><span>Entré</span><b>+ ' + a.fmt(inn) + ' F</b></div><div class="cm-io out"><span>Sorti</span><b>− ' + a.fmt(out) + ' F</b></div></div>' +
          '<div class="card"><div class="card-h">Mouvements' + (st.acc ? ' · ' + esc(nm(st.acc)) : ' des comptes agro') + (st.acc ? ' <button type="button" class="btn sm ghost" data-acc="">Tous les comptes</button>' : '') + '</div><div class="list">' +
          (M.length ? M.slice(0, st.shown).map(function (m) { return '<div class="item"><div class="grow"><span class="ellipsis" style="display:block">' + esc(m.label) + '</span><div class="small muted">' + esc([day(m.t), nm(m.acct), MODE[m.acc] || '', m.by].filter(Boolean).join(' · ')) + '</div></div><b class="' + (m.amt >= 0 ? 'ok' : 'warn') + '" style="white-space:nowrap">' + (m.amt >= 0 ? '+ ' : '− ') + a.fmt(Math.abs(Math.round(m.amt))) + ' F</b></div>'; }).join('') : '<div class="empty">Aucun mouvement sur cette période.</div>') + '</div></div>';
      } else if (st.tab === 'ventes') {
        var L = S.filter(function (s) { return hit([s.no, (s.client || {}).name, (s.client || {}).phone, s.byName, s.site, (s.items || []).map(function (i) { return i.name; }).join(' ')].join(' ')); }).sort(function (x, y) { return ms(y.at) - ms(x.at); }); n = L.length;
        html = '<div class="card list">' + (L.length ? L.slice(0, st.shown).map(function (s) {
          var c = s.client || {}, pd = paidOf(s), rest = Math.max(0, Math.round((+s.total || 0) - pd));
          return '<div class="item" data-sale="' + esc(s.id || '') + '" style="display:block;cursor:pointer"><div class="row" style="gap:8px;align-items:baseline"><b class="grow">' + esc(s.no || '') + ' · ' + esc(c.name || 'Client au comptoir') + '</b><b>' + F(s.total) + '</b></div>' +
            '<div class="small muted">' + esc([day(ms(s.at)), s.site, s.byName ? 'vendu par ' + s.byName : '', c.phone || ''].filter(Boolean).join(' · ')) + '</div>' +
            '<div class="small">' + (s.items || []).map(function (i) { return esc(i.name || '') + ' × ' + esc(a.qty ? a.qty(+i.qty || 0) : i.qty) + (i.unit && i.unit !== 'piece' ? ' ' + esc(i.unit) : '') + ' à ' + a.fmt(+i.price || 0) + ' F'; }).join(' · ') + '</div>' +
            '<div class="small" style="margin-top:2px;font-weight:600;color:var(' + (rest ? '--rouge' : '--vert') + ')">' + (s.pay === 'credit' ? (a.payTxt && s.split && s.split.length ? 'Payé : ' + esc(a.payTxt(s)) + ' · ' : 'Payé : ' + F(pd) + ' · ') + (rest ? 'reste à payer ' + F(rest) : 'tout payé') : 'Payé · ' + esc(MODE[s.pay] || s.pay || '')) + '</div>' +
            '<div class="small" style="color:var(--vert);margin-top:2px">' + (s.status === 'annulee' ? 'Annulée' : rest ? 'Encaisser, modifier ou annuler ›' : 'Voir, modifier ou annuler ›') + '</div></div>';
        }).join('') : '<div class="empty">Aucune vente agro sur cette période.</div>') + '</div>';
      } else if (st.tab === 'depenses') {
        var EXP = (window.SU_PURCH || {}).EXP || {};
        var achips = '<div class="chips" data-liste="1" id="agA">' + ACTS.map(function (c) { return '<button type="button" class="chip' + (st.act === c[0] ? ' on' : '') + '" data-act="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>';
        if (st.act === 'suns') {
          /* Dépenses de Saloum Univers Services Groupe : lues seulement quand on les demande. */
          if (!D.suns && !D.sunsErr) { B.innerHTML = achips + '<div class="card"><div class="empty">Chargement…</div></div>'; more(0); get(db.collection('expenses').where('act', '==', 'suns')).then(function (l) { D.suns = l; draw(); }, function () { D.sunsErr = true; draw(); }); return; }
          if (D.sunsErr) { B.innerHTML = achips + '<div class="card"><div class="empty">Lecture refusée pour le moment (règles de la base).</div></div>'; more(0); return; }
          E = D.suns.filter(function (x) { return x.status !== 'annulee' && !x.legacy && (x.date ? new Date(x.date + 'T12:00:00').getTime() : ms(x.at)) >= t0; });
        }
        var L2 = E.filter(function (x) { return hit([EXP[x.cat] || x.cat, x.note, x.supplier, x.byName, x.ref, (x.lines || []).map(function (l) { return l.d; }).join(' ')].join(' ')); }).sort(function (x, y) { return (y.date || '').localeCompare(x.date || '') || ms(y.at) - ms(x.at); }); n = L2.length;
        html = achips + '<div class="note" style="margin:0 0 6px">' + ACTS.filter(function (c) { return c[0] === st.act; })[0][1] + ' · ' + L2.length + ' dépense(s) · total <b>' + F(L2.reduce(function (t, x) { return t + (+x.amount || 0); }, 0)) + '</b></div>' + '<div class="card list">' + (L2.length ? L2.slice(0, st.shown).map(function (x) {
          return '<div class="item" style="display:block"><div class="row" style="gap:8px;align-items:baseline"><b class="grow">' + esc(EXP[x.cat] || x.cat || 'Dépense') + (x.note ? ' · ' + esc(x.note) : '') + '</b><b class="warn">− ' + a.fmt(+x.amount || 0) + ' F</b></div>' +
            '<div class="small muted">' + esc([x.date ? x.date.split('-').reverse().join('/') : day(ms(x.at)), x.supplier, MODE[x.mode] || '', x.byName ? 'noté par ' + x.byName : ''].filter(Boolean).join(' · ')) + '</div>' +
            (window.SU_PURCH && window.SU_PURCH.cultLine ? window.SU_PURCH.cultLine(x) : '') + (window.SU_PURCH && window.SU_PURCH.amtLine ? window.SU_PURCH.amtLine(x) : '') + (window.SU_PURCH && window.SU_PURCH.recuHTML ? window.SU_PURCH.recuHTML(x) : '') + (a.filesHTML ? a.filesHTML(x.files) : '') +
            /* Annuler, motif obligatoire : ses propres dépenses (v835, SU_PURCH.expCanX / expCancel de achats.js) ; catégorie et culture (18/12/2026, SU_PURCH.chgSheet) */ (function () { var P = window.SU_PURCH || {}, cg = P.chgCan && P.chgCan(x), cx = P.expCanX && P.expCanX(x); return cg || cx ? '<div class="exp-act">' + (cg ? '<button type="button" class="btn sm ghost" data-cgexp="' + esc(x.id) + '">' + ((P.CULT || {})[x.cat] && !x.culture ? 'Relier à une culture' : x.act === 'agro' ? 'Catégorie et culture' : 'Changer la catégorie') + '</button>' : '') + (P.amtCan && P.amtCan(x) ? '<button type="button" class="btn sm ghost" data-amexp="' + esc(x.id) + '">Modifier le montant</button>' : '') + (cx ? '<button type="button" class="btn sm danger" data-xexp="' + esc(x.id) + '">Annuler</button>' : '') + '</div>' : ''; })() + '</div>';
        }).join('') : '<div class="empty">Aucune dépense sur cette période.</div>') + '</div>';
      } else if (st.tab === 'rapport') {
        /* Rapport de Saloum Agro (demande du propriétaire, 12/12/2026 : « dans Rapport, seulement ce qui concerne Saloum Agro ») :
           mois par mois, produits vendus et clients, d'après les ventes, paiements et dépenses de l'agro. */
        var MO = {}, mk = function (t) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(t)).slice(0, 7); };
        var mo = function (k) { return MO[k] = MO[k] || { v: 0, p: 0, e: 0, n: 0 }; };
        D.sales.forEach(function (s) { if (s.status === 'annulee' || !ms(s.at)) return; var o = mo(mk(ms(s.at))); o.v += +s.total || 0; o.n++; if (s.pay !== 'credit') o.p += +s.total || 0; });
        D.pays.forEach(function (x) { if (x.mode === 'echange' || !ms(x.at)) return; mo(mk(ms(x.at))).p += +x.amount || 0; });
        D.exps.forEach(function (x) { if (x.status === 'annulee' || x.legacy) return; var t = x.date ? new Date(x.date + 'T12:00:00').getTime() : ms(x.at); if (t) mo(mk(t)).e += +x.amount || 0; });
        var mName = function (k) { var s = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(k + '-15T12:00:00')); return s.charAt(0).toUpperCase() + s.slice(1); };
        var PR = {}, CL = {};
        S.forEach(function (s) { (s.items || []).forEach(function (i) { var k = i.name || '?', o = PR[k] = PR[k] || { q: 0, t: 0, u: i.unit }; o.q += +i.qty || 0; o.t += (+i.qty || 0) * (+i.price || 0); });
          var c = s.client || {}, ck = c.name || 'Client au comptoir', oc = CL[ck] = CL[ck] || { t: 0, r: 0, n: 0 }; oc.t += +s.total || 0; oc.r += Math.max(0, (+s.total || 0) - paidOf(s)); oc.n++; });
        var pr = Object.keys(PR).filter(hit).sort(function (x, y) { return PR[y].t - PR[x].t; }), cl = Object.keys(CL).filter(hit).sort(function (x, y) { return CL[y].t - CL[x].t; });
        html = '<div class="card"><div class="card-h">Mois par mois</div><div class="list">' + (Object.keys(MO).sort().reverse().map(function (k) { var o = MO[k], r = o.v - o.e;
            return '<div class="item" style="display:block"><div class="row" style="gap:8px;align-items:baseline"><b class="grow">' + esc(mName(k)) + '</b><b class="' + (r >= 0 ? 'ok' : 'warn') + '">' + F(r) + '</b></div><div class="small muted">Ventes ' + F(o.v) + ' (' + o.n + ') · encaissé ' + F(o.p) + ' · dépenses ' + F(o.e) + ' · ventes − dépenses</div></div>'; }).join('') || '<div class="empty">Rien pour l\'instant.</div>') + '</div></div>' +
          '<div class="card"><div class="card-h">Produits vendus (période choisie)</div><div class="list">' + (pr.map(function (k) { var o = PR[k]; return '<div class="item"><div class="grow">' + esc(k) + '<div class="small muted">' + esc(a.qty ? a.qty(o.q) : String(o.q)) + (o.u && o.u !== 'piece' ? ' ' + esc(o.u) : '') + '</div></div><b>' + F(o.t) + '</b></div>'; }).join('') || '<div class="empty">Aucune vente sur cette période.</div>') + '</div></div>' +
          '<div class="card"><div class="card-h">Clients (période choisie)</div><div class="list">' + (cl.map(function (k) { var o = CL[k]; return '<div class="item"><div class="grow">' + esc(k) + '<div class="small muted">' + o.n + ' achat(s)' + (o.r ? ' · reste à payer ' + F(o.r) : '') + '</div></div><b>' + F(o.t) + '</b></div>'; }).join('') || '<div class="empty">Aucun client sur cette période.</div>') + '</div></div>' +
          '<button type="button" class="btn ghost" id="agPr">Imprimer le rapport</button>';
      } else {
        var V = D.vers.filter(function (x) { return ms(x.at) >= t0 && hit([x.byName, x.text, x.status].join(' ')); }).sort(function (x, y) { return ms(y.at) - ms(x.at); }); n = V.length;
        var STT = { ouvert: ['En attente de Mandiaye', '--rouge'], confirme: ['Reçu par Mandiaye', '--vert'], refuse: ['Refusé', '--rouge'], annule: ['Annulé', '--rouge'] }, EC = window.SU_ECH;
        html = '<div class="card list">' + (V.length ? V.slice(0, st.shown).map(function (x) { var s2 = STT[x.status] || [x.status || '', '--encre'];
          return '<div class="item" style="display:block"><div class="row" style="gap:8px;align-items:baseline"><b class="grow">' + esc(x.byName || '') + ' → Mandiaye</b><b>' + F(x.amount) + '</b></div>' +
            '<div class="small muted">' + esc([day(ms(x.at)), MODE[x.pay] || x.pay || '', x.text || ''].filter(Boolean).join(' · ')) + '</div>' +
            '<div class="small" style="font-weight:600;color:var(' + s2[1] + ')">' + esc(s2[0]) + (x.status === 'annule' ? (x.cancelAt ? ' · ' + esc(day(+x.cancelAt)) : '') + (x.cancelByName ? ' par ' + esc(x.cancelByName) : '') : x.doneAt ? ' · ' + esc(day(+x.doneAt)) + (x.doneByName ? ' par ' + esc(x.doneByName) : '') : '') + (x.paidAmount && +x.paidAmount !== +x.amount ? ' · montant reçu ' + F(x.paidAmount) : '') + (x.status === 'annule' ? ' · motif : ' + esc(x.cancelReason || '') + (x.wasOk ? ' · l\'argent est revenu dans son compte' : '') : '') + '</div>' + (x.askX && x.status === 'confirme' ? '<div class="small" style="color:var(--rouge)">Annulation demandée à Mandiaye : ' + esc(x.askXWhy || '') + '</div>' : '') + (a.filesHTML ? a.filesHTML(x.files) : '') +
            (x.by === a.S.email && x.status !== 'refuse' && x.status !== 'annule' ? '<div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap"><button type="button" class="btn sm ghost" data-vrec="' + esc(x.id) + '">' + ((x.files || []).length ? 'Ajouter un reçu' : 'Joindre le reçu') + '</button>' + (EC && EC.canX && EC.canX(x) && !x.askX ? '<button type="button" class="btn sm ghost danger" data-vx="' + esc(x.id) + '">' + (x.status === 'confirme' ? 'Demander l\'annulation' : 'Annuler le versement') + '</button>' : '') + '</div>' : '') + '</div>'; }).join('') : '<div class="empty">Aucun versement sur cette période.</div>') + '</div>';
      }
      B.innerHTML = html; more(n);
      var pb = document.getElementById('agPr'); if (pb) pb.onclick = function () { window.print(); };
    };
    document.getElementById('agT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; st.tab = b.dataset.t; st.shown = 60; try { history.replaceState(null, '', '#/agro/' + st.tab); } catch (x) {} draw(); };
    document.getElementById('agP').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; st.per = b.dataset.p; st.shown = 60; draw(); };
    /* Reçu joint après l'envoi (demande du propriétaire, 08/12/2026) : photo ou PDF du reçu Wave, Orange Money…, et une mention. */
    var recSheet = function (x) {
      a.sheet('<h2>Reçu du versement</h2><div class="muted small">' + esc(F(x.amount) + ' · ' + (MODE[x.pay] || x.pay || '') + ' · ' + day(ms(x.at))) + '</div><div id="vrA" style="margin-top:8px"></div>' +
        '<label class="field"><span>Mention (facultatif)</span><input class="input" id="vrT" maxlength="300" placeholder="ex. référence Wave, remis en main propre…" value="' + esc(x.text || '') + '"></label><button class="btn full" id="vrGo">Enregistrer</button>', function (el, close) {
          var AT = a.attach(el.querySelector('#vrA'), 'versements');
          el.querySelector('#vrGo').onclick = function () {
            if (AT.busy()) return a.toast('Attendez la fin de l\'envoi'); var f = AT.get(), t = el.querySelector('#vrT').value.trim().slice(0, 300);
            if (!f.length && t === (x.text || '')) return a.toast('Joignez le reçu ou écrivez une mention');
            var b = this; b.disabled = true;
            db.collection('echanges').doc(x.id).update({ files: (x.files || []).concat(f), text: t, recAt: Date.now() }).then(function () { x.files = (x.files || []).concat(f); x.text = t; a.log('argent', a.myName() + ' a joint le reçu de son versement de ' + a.fmt(x.amount) + ' F'); close(); a.toast('Reçu enregistré'); draw(); }, function (er) { b.disabled = false; a.toast('Refusé (' + (er.code || 'erreur') + ')'); });
          };
        });
    };
    document.getElementById('agB').onclick = function (e) { var vx = e.target.closest('[data-vx]'); if (vx) { var vv = D.vers.filter(function (y) { return y.id === vx.dataset.vx; })[0]; if (vv && window.SU_ECH) window.SU_ECH.cancelVers(vv, function () { load(); }); return; } var ab = e.target.closest('[data-act]'); if (ab) { st.act = ab.dataset.act; st.shown = 60; draw(); return; } var sv = e.target.closest('[data-sale]'); if (sv) { var sx = D.sales.filter(function (y) { return y.id === sv.dataset.sale; })[0]; if (sx && window.SU_FIND && window.SU_FIND.saleSheet) window.SU_FIND.saleSheet(sx); return; } var cgx = e.target.closest('[data-cgexp]'); if (cgx) { var xg = [].concat(D.exps || [], D.suns || []).filter(function (y) { return y.id === cgx.dataset.cgexp; })[0]; if (xg) window.SU_PURCH.chgSheet(xg, function () { D.suns = null; load(); }); return; } var ame = e.target.closest('[data-amexp]'); if (ame) { var xa = [].concat(D.exps || [], D.suns || []).filter(function (y) { return y.id === ame.dataset.amexp; })[0]; if (xa) window.SU_PURCH.amtSheet(xa, function () { D.suns = null; load(); }); return; } var xe = e.target.closest('[data-xexp]'); if (xe) { var xx = [].concat(D.exps || [], D.suns || []).filter(function (y) { return y.id === xe.dataset.xexp; })[0]; if (xx) window.SU_PURCH.expCancel(xx, function () { D.suns = null; load(); }); return; } var rv = e.target.closest('[data-vrec]'); if (rv) { var vx = D.vers.filter(function (y) { return y.id === rv.dataset.vrec; })[0]; if (vx) recSheet(vx); return; } var b = e.target.closest('[data-acc]'); if (!b) return; st.acc = st.acc === b.dataset.acc ? '' : b.dataset.acc; st.shown = 60; draw(); };
    var tq; document.getElementById('agQ').oninput = function () { var v = this.value; clearTimeout(tq); tq = setTimeout(function () { st.q = v; st.shown = 60; draw(); }, 170); };
    /* Chaque lecture est limitée à l'agro : c'est ce que les règles de la base permettent au rôle « agro ». */
    var full = a.S.owner || a.can(['comptable']);
    var load = function () { Promise.all([
      get(db.collection('sales').where('act', '==', 'agro')), get(db.collection('payments').where('act', '==', 'agro')), get(db.collection('expenses').where('act', '==', 'agro')),
      get(db.collection('echanges').where('vers', '==', true)),
      /* Ceux qui voient tout recalculent les comptes tout de suite ; le responsable agro lit le dernier calcul. */
      full && window.SU_ACCT && window.SU_ACCT.agroSnap ? window.SU_ACCT.agroSnap(null, true).then(function (l) { return l ? { at: Date.now(), accs: l } : null; }) : window.SU_ACCT && window.SU_ACCT.agroLedger ? window.SU_ACCT.agroLedger() /* dernier calcul + ce qui a été enregistré depuis (v834) */ : db.collection('agroView').doc('ledger').get().then(function (d) { return d.exists ? d.data() : null; }, function () { return null; })
    ]).then(function (r) {
      var XS = {}; r[0].forEach(function (s) { if (s.status === 'annulee') XS[s.id] = 1; });
      D.sales = r[0]; D.pays = r[1].filter(function (p) { return !(p.saleId && XS[p.saleId]); }); /* facture annulée : ses paiements ne comptent plus */ D.exps = r[2]; D.vers = r[3]; D.accs = (r[4] && r[4].accs) || []; D.at = (r[4] && r[4].at) || 0; D.live = (r[4] && r[4].live) || 0; D.ok = true; draw();
    }, function () { if (!D.ok) { D.err = true; draw(); } }); };
    load();
    /* Une facture vient d'être modifiée (js/factedit.js) : la page relit ses ventes et ses paiements, pour montrer tout de suite le nouveau nom du client (v830). */
    var onEd = function () { setTimeout(function () { if (document.getElementById('agB')) load(); }, 250); };
    window.addEventListener('su-facture', onEd); if (a.sub) a.sub(function () { window.removeEventListener('su-facture', onEd); });
  };
})();
