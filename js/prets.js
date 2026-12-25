/* Gestion SU — module Emprunts et prêts : l'argent que l'entreprise emprunte à la banque pour grandir, et l'argent que d'autres
   prennent à l'entreprise (prêts, avances). Ce ne sont ni des recettes ni des dépenses : ce sont des dettes, suivies à part.
   Tout est calculé seul : reste à rembourser, capital et intérêts de chaque remboursement, prochaine échéance, retards.
   L'argent entre ou sort du compte de caisse choisi (caisses.js) et la comptabilité range tout (compta.js : 162, 671, 274).
   Un emprunt ou un prêt « déjà en cours » (repris) ne touche pas à la caisse : son argent est déjà compté.
   Réservé au gérant et aux propriétaires. Les personnes qui doivent sont relancées comme les clients (relais : autoQueue). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var DK = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' });
  var today = function () { return DK.format(new Date()); };
  var frD = function (k) { return k ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : ''; };
  var addMonths = function (k, n) { var d = new Date(k + 'T12:00:00Z'), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); var last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return d.toISOString().slice(0, 10); };
  var days = function (a, b) { return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5); };
  var ms = function (x) { return x && x.toMillis ? x.toMillis() : (typeof x === 'number' ? x : 0); };
  function canSee() { return !!(A() && A().S.owner); }

  /* Mensualité d'un emprunt : celle de la banque si elle est écrite, sinon calculée (taux annuel, nombre de mois). */
  function monthly(l) {
    if (+l.monthly > 0) return Math.round(+l.monthly);
    var P = +l.amount || 0, n = +l.months || 0, i = (+l.rate || 0) / 1200;
    if (!n) return 0; if (!i) return Math.round(P / n);
    return Math.round(P * i / (1 - Math.pow(1 + i, -n)));
  }
  /* L'état d'un emprunt ou d'un prêt, calculé à partir de ses remboursements. */
  function state(l, pays) {
    var P = Math.round(+l.amount || 0), mine = (pays || []).filter(function (p) { return p.loanId === l.id; }).sort(function (x, y) { return String(x.date).localeCompare(String(y.date)) || ms(x.at) - ms(y.at); });
    var t = today(), o = { paid: 0, cap: 0, int: 0, list: mine };
    if (l.kind === 'emprunt') {
      var rest = Math.max(0, P - (+l.startPaid || 0)), i = (+l.rate || 0) / 1200;
      mine.forEach(function (p) {
        var amt = Math.round(+p.amount || 0), it = p.interest != null ? Math.round(+p.interest) : Math.min(amt, Math.round(rest * i)), cp = Math.min(rest, amt - it);
        p._int = it; p._cap = cp; rest -= cp; o.paid += amt; o.cap += cp; o.int += it;
      });
      o.left = Math.max(0, rest); o.monthly = monthly(l);
      var first = l.firstDue || addMonths(l.date || t, 1), done = (+l.startN || 0) + mine.length;
      o.next = o.left > 0 ? addMonths(first, done) : ''; o.end = (+l.months || 0) ? addMonths(first, (+l.months) - 1) : '';
      o.late = o.next && o.next < t ? days(o.next, t) : 0; o.soon = o.next && o.next >= t ? days(t, o.next) : null;
    } else {
      mine.forEach(function (p) { o.paid += Math.round(+p.amount || 0); });
      o.left = Math.max(0, P - (+l.startPaid || 0) - o.paid);
      o.next = o.left > 0 ? (l.dueDate || '') : ''; o.late = o.next && o.next < t ? days(o.next, t) : 0; o.soon = o.next && o.next >= t ? days(t, o.next) : null;
    }
    o.total = P; o.done = o.left <= 0; return o;
  }
  /* Lecture (une fois) : les emprunts, les prêts et leurs remboursements. */
  var cache = null;
  function load(fresh) {
    var a = A(); if (!a || !a.db || !canSee()) return Promise.resolve(null);
    if (cache && !fresh) return cache;
    var get = function (c) { return a.db.collection(c).get().then(function (q) { var l = []; q.forEach(function (d) { l.push(Object.assign({ id: d.id }, d.data())); }); return l; }).catch(function () { return []; }); };
    cache = Promise.all([get('loans'), get('loanPays')]).then(function (r) { return { loans: r[0], pays: r[1] }; });
    setTimeout(function () { cache = null; }, 60000);
    return cache;
  }
  var TRESO0 = { especes: '571', wave: '5221', om: '5222', virement: '521', cheque: '521' };
  var T = function (d) { return Date.parse((d || today()) + 'T12:00:00Z'); };
  /* Mouvements de caisse (caisses.js) : l'emprunt entre, ses remboursements sortent ; le prêt sort, ses remboursements entrent. */
  function cash(D) {
    var out = []; if (!D) return out;
    D.loans.forEach(function (l) {
      if (l.existing || l.status === 'annule') return; var e = l.kind === 'emprunt';
      out.push({ at: l.createdAt, t: T(l.date), mode: l.mode || (e ? 'virement' : 'especes'), acct: l.acct || '', amt: e ? +l.amount : -(+l.amount), label: (e ? 'Emprunt ' : 'Prêt à ') + l.name + ' · ' + l.no });
    });
    D.pays.forEach(function (p) {
      var l = D.loans.filter(function (x) { return x.id === p.loanId; })[0]; if (!l || l.status === 'annule') return; var e = l.kind === 'emprunt';
      out.push({ at: p.at, t: T(p.date), mode: p.mode || 'especes', acct: p.acct || '', amt: e ? -(+p.amount) : +p.amount, label: (e ? 'Remboursement emprunt ' : 'Remboursement prêt de ') + l.name + ' · ' + l.no });
    });
    return out;
  }
  /* Écritures comptables (compta.js) : 162 emprunts, 671 intérêts, 274 prêts et avances accordés. */
  function entries(D, inDay, E, TR) {
    if (!D) return; var TRESO = TR || TRESO0;
    D.loans.forEach(function (l) {
      if (l.status === 'annule') return; var e = l.kind === 'emprunt', tr = TRESO[l.mode || (e ? 'virement' : 'especes')] || '571', S = state(l, D.pays);
      if (!l.existing && inDay(l.date)) E(l.date, 'CA', l.no, (e ? 'Emprunt ' : 'Prêt à ') + l.name, e ? [{ acc: tr, d: +l.amount, c: 0 }, { acc: '162', d: 0, c: +l.amount }] : [{ acc: '274', d: +l.amount, c: 0 }, { acc: tr, d: 0, c: +l.amount }], 'commun');
      S.list.forEach(function (p) {
        if (!inDay(p.date)) return; var trp = TRESO[p.mode] || '571', amt = +p.amount || 0;
        if (e) E(p.date, 'CA', l.no, 'Remboursement emprunt ' + l.name, [{ acc: '162', d: p._cap || 0, c: 0 }, { acc: '671', d: p._int || 0, c: 0 }, { acc: trp, d: 0, c: amt }].filter(function (x) { return x.d || x.c; }), 'commun');
        else E(p.date, 'CA', l.no, 'Remboursement prêt de ' + l.name, [{ acc: trp, d: amt, c: 0 }, { acc: '274', d: 0, c: amt }], 'commun');
      });
    });
  }
  /* Relevé d'un prêt (même modèle que les factures) : une « facture » par prêt, avec chaque remboursement. */
  function items(l, pays) {
    var S = state(l, pays), PAYL = (window.SU_DOCS && window.SU_DOCS.PAYL) || {};
    var d = new Date((l.date || today()) + 'T12:00:00Z');
    return [{ pret: true, company: l.co === 'SUNUS' ? 'SUNUS' : 'SA', no: l.no, date: d, days: Math.max(0, days(l.dueDate || l.date || today(), today())), legacy: false,
      lines: [['Prêt' + (l.reason ? ' : ' + l.reason : '') + (l.dueDate ? ' · à rembourser le ' + frD(l.dueDate) : ''), '', Math.round(+l.amount || 0)]],
      total: Math.round(+l.amount || 0), paidBefore: Math.round(+l.startPaid || 0), pays: S.list.map(function (p) { return [new Date(p.date + 'T12:00:00Z'), PAYL[p.mode] || p.mode || '', +p.amount || 0]; }), left: S.left }];
  }
  window.SU_LOANS = { load: load, cash: cash, entries: entries, state: state, monthly: monthly, items: items, canSee: canSee };

  var tab = 'emprunts';
  window.SU_VIEWS.prets = function (arg) {
    var a = A(), esc = a.esc, F = function (n) { return a.fmt(Math.round(n || 0)) + ' F'; };
    if (arg === 'emprunts' || arg === 'prets') tab = arg;
    if (!canSee()) { a.shell('prets', '<div class="card"><div class="empty">Réservé au gérant et aux propriétaires.</div></div>'); return; }
    var E = tab === 'emprunts';
    a.shell('prets', '<div class="stack"><div class="head"><div><h1>' + (E ? 'Emprunts à la banque' : 'Prêts et avances') + '</h1><div class="muted">' + (E ? 'L\'argent que l\'entreprise emprunte pour grandir. Le reste à rembourser, la part d\'intérêts et la prochaine échéance se calculent tout seuls.' : 'L\'argent que d\'autres prennent à l\'entreprise. Le reste à rembourser se calcule tout seul ; ceux qui sont en retard sont relancés sur WhatsApp comme les clients, avec leur relevé.') + '</div></div>' +
      '<button class="btn" id="lnNew">' + (E ? 'Nouvel emprunt' : 'Nouveau prêt') + '</button></div>' +
      '<div class="chips"><a class="chip' + (E ? ' on' : '') + '" href="#/prets/emprunts">Emprunts (banque)</a><a class="chip' + (!E ? ' on' : '') + '" href="#/prets/prets">Prêts et avances</a></div>' +
      '<div id="lnK"></div><div id="lnL"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    var D = null;
    var draw = function () {
      if (!document.getElementById('lnL') || !D) return;
      var L = D.loans.filter(function (l) { return (l.kind === 'emprunt') === E && l.status !== 'annule'; }).map(function (l) { return { l: l, s: state(l, D.pays) }; })
        .sort(function (x, y) { return (x.s.done - y.s.done) || (y.s.late - x.s.late) || (y.s.left - x.s.left); });
      var open = L.filter(function (x) { return !x.s.done; }), left = open.reduce(function (t, x) { return t + x.s.left; }, 0), late = open.filter(function (x) { return x.s.late > 0; });
      var nx = open.filter(function (x) { return x.s.next; }).sort(function (x, y) { return x.s.next.localeCompare(y.s.next); })[0];
      document.getElementById('lnK').innerHTML = '<div class="grid3">' +
        '<div class="card kpi"><div class="t">' + (E ? 'Nous devons à la banque' : 'On nous doit') + '</div><div class="v ' + (E ? 'warn' : 'ok') + '">' + F(left) + '</div><div class="small muted">' + open.length + (E ? ' emprunt(s) en cours' : ' personne(s)') + '</div></div>' +
        (E ? '<div class="card kpi"><div class="t">À payer chaque mois</div><div class="v">' + F(open.reduce(function (t, x) { return t + (x.s.monthly || 0); }, 0)) + '</div><div class="small muted">intérêts payés : ' + F(L.reduce(function (t, x) { return t + x.s.int; }, 0)) + '</div></div>'
          : '<div class="card kpi"><div class="t">Déjà remboursé</div><div class="v">' + F(L.reduce(function (t, x) { return t + x.s.paid + (+x.l.startPaid || 0); }, 0)) + '</div><div class="small muted">sur ' + F(L.reduce(function (t, x) { return t + x.s.total; }, 0)) + ' prêtés</div></div>') +
        '<div class="card kpi"><div class="t">' + (late.length ? 'En retard' : 'Prochaine échéance') + '</div><div class="v ' + (late.length ? 'warn' : '') + '">' + (late.length ? late.length + ' · ' + F(late.reduce(function (t, x) { return t + (E ? x.s.monthly : x.s.left); }, 0)) : nx ? frD(nx.s.next) : '—') + '</div><div class="small muted">' + (late.length ? esc(late.map(function (x) { return x.l.name; }).slice(0, 3).join(', ')) : nx ? esc(nx.l.name) + (E ? ' · ' + F(nx.s.monthly) : '') : 'rien à venir') + '</div></div></div>';
      var row = function (x) {
        var l = x.l, s = x.s, pc = s.total ? Math.round(100 * (s.total - s.left) / s.total) : 0;
        var badge = s.done ? '<span class="badge">Soldé</span>' : s.late ? '<span class="badge warn">Retard ' + s.late + ' j</span>' : s.next ? '<span class="badge grey">' + (E ? 'Échéance ' : 'À rendre le ') + frD(s.next) + '</span>' : '';
        return '<div class="item" data-l="' + esc(l.id) + '" role="button" tabindex="0" style="cursor:pointer"><div class="grow"><b>' + esc(l.name) + '</b> <span class="small muted">' + esc(l.no) + (l.existing ? ' · repris' : '') + '</span>' +
          '<div class="small muted">' + (E ? F(l.amount) + ' le ' + frD(l.date) + (l.months ? ' · ' + l.months + ' mois' : '') + (l.rate ? ' · ' + l.rate + ' %' : '') + (s.monthly ? ' · ' + F(s.monthly) + ' / mois' : '') : F(l.amount) + ' le ' + frD(l.date) + (l.reason ? ' · ' + esc(l.reason) : '') + (l.phone ? ' · ' + esc(l.phone) : '')) + '</div>' +
          '<div class="cm-bar" style="margin-top:6px"><i style="width:' + pc + '%;background:var(--vert)"></i></div></div>' +
          '<div style="text-align:right;white-space:nowrap"><b>' + F(s.left) + '</b><div class="small muted">reste</div>' + badge + '</div></div>';
      };
      document.getElementById('lnL').innerHTML = L.length ? '<div class="tot-box"><div class="tot-list card list" style="max-height:none;border:0;margin:0">' + L.map(row).join('') + '</div>' +
        '<div class="tot-bar' + (E ? ' warn' : '') + '"><span class="tot-logo"><img src="img/logo-su.png" alt="Saloum Univers Services Groupe"></span><span class="grow"><span class="tot-l">' + (E ? 'Total dû à la banque' : 'Total qu\'on nous doit') + '</span><span class="tot-n">' + open.length + ' en cours · ' + L.length + ' en tout</span></span><b class="tot-v">' + F(left) + '</b></div></div>'
        : '<div class="card"><div class="empty">' + (E ? 'Aucun emprunt pour le moment. Touchez « Nouvel emprunt ».' : 'Aucun prêt pour le moment. Touchez « Nouveau prêt ».') + '</div></div>';
      document.getElementById('lnL').onclick = function (e) { var it = e.target.closest('[data-l]'); if (it) detail(D.loans.filter(function (l) { return l.id === it.dataset.l; })[0]); };
    };
    var refresh = function () { load(true).then(function (d) { D = d; draw(); }); };
    a.sub(a.db.collection('loans').onSnapshot(function () { refresh(); }, function () { document.getElementById('lnL').innerHTML = '<div class="card"><div class="empty">Lecture refusée : les règles de la base ne sont pas encore à jour.</div></div>'; }));
    a.sub(a.db.collection('loanPays').onSnapshot(function () { refresh(); }, function () {}));
    document.getElementById('lnNew').onclick = function () { editSheet(E ? 'emprunt' : 'pret', refresh); };

    /* Fiche d'un emprunt ou d'un prêt : remboursements, relevé, rembourser. */
    function detail(l) {
      if (!l) return; var s = state(l, D.pays), e = l.kind === 'emprunt';
      a.sheet('<h2>' + esc(l.name) + '</h2><div class="muted small">' + esc(l.no) + ' · ' + (e ? 'emprunt' : 'prêt') + ' du ' + frD(l.date) + (l.existing ? ' · repris (déjà en cours)' : '') + (window.SU_ACCT && l.acct ? ' · compte : ' + esc(window.SU_ACCT.name(l.acct)) : '') + '</div>' +
        '<div class="grid3"><div class="card kpi"><div class="t">' + (e ? 'Emprunté' : 'Prêté') + '</div><div class="v">' + F(s.total) + '</div></div><div class="card kpi"><div class="t">Remboursé</div><div class="v ok">' + F(s.total - s.left) + '</div></div><div class="card kpi"><div class="t">Reste</div><div class="v ' + (s.left ? 'warn' : 'ok') + '">' + F(s.left) + '</div></div></div>' +
        (e ? '<div class="note">' + (s.monthly ? 'Mensualité : <b>' + F(s.monthly) + '</b>' : '') + (s.next ? ' · prochaine échéance : <b>' + frD(s.next) + '</b>' + (s.late ? ' (retard ' + s.late + ' j)' : '') : '') + (s.end ? ' · dernière échéance : ' + frD(s.end) : '') + ' · intérêts déjà payés : ' + F(s.int) + '</div>'
          : (l.dueDate ? '<div class="note">À rembourser le <b>' + frD(l.dueDate) + '</b>' + (s.late ? ' · en retard de ' + s.late + ' jours' : '') + (l.phone ? ' · ' + esc(l.phone) : ' · <b>pas de numéro WhatsApp</b> : pas de relance') + '</div>' : '')) +
        '<div class="card list">' + (+l.startPaid ? '<div class="item"><span class="grow">Déjà remboursé avant le logiciel</span><b>' + F(l.startPaid) + '</b></div>' : '') + (s.list.length ? s.list.slice().reverse().map(function (p) { return '<div class="item"><span class="grow">' + frD(p.date) + ' · ' + esc(p.mode || '') + (e ? '<div class="small muted">capital ' + F(p._cap) + ' · intérêts ' + F(p._int) + '</div>' : '') + (p.note ? '<div class="small muted">' + esc(p.note) + '</div>' : '') + '</span><b>' + F(p.amount) + '</b></div>'; }).join('') : '<div class="empty">Aucun remboursement pour le moment.</div>') + '</div>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap">' + (!s.done ? '<button class="btn" id="lpPay">Enregistrer un remboursement</button>' : '') + (!e ? '<button class="btn ghost" id="lpSt">Voir le relevé</button>' : '') + '</div>', function (el, close) {
          var pb = el.querySelector('#lpPay'); if (pb) pb.onclick = function () { paySheet(l, s, function () { close(); }); }; /* par-dessus (règle du Retour, v956) : le Retour ramène à ce prêt ; remboursement enregistré, il se ferme */
          var sb = el.querySelector('#lpSt'); if (sb) sb.onclick = function () {
            var it = items(l, D.pays), ph = String(l.phone || '').replace(/\D/g, ''); if (ph.length === 9) ph = '221' + ph;
            /* Si la personne est aussi cliente (même numéro), ses factures impayées de la même société vont dans le même relevé. */
            window.SU_FIND.viewPdf(function () { return (/^221\d{9}$/.test(ph) ? window.SU_DOCS.openFor(ph) : Promise.resolve([])).then(function (cl) { var all = (cl || []).filter(function (x) { return x.company === it[0].company; }).concat(it).sort(function (x, y) { return x.date - y.date; }); return window.SU_DOCS.statement({ client: { name: l.name, phone: l.phone || '' }, items: all, company: it[0].company, detail: true }); }); }, 'Relevé-' + l.name.replace(/[^\wÀ-ÿ]+/g, '-') + '.pdf', 'Bonjour ' + l.name + ',\nVoici votre relevé : il reste ' + F(s.left) + ' à rembourser.', /^221\d{9}$/.test(ph) ? ph : '');
          };
        });
    }
    /* Enregistrer un remboursement : l'argent entre (prêt) ou sort (emprunt) du compte choisi. */
    function paySheet(l, s, done) {
      var e = l.kind === 'emprunt', i = (+l.rate || 0) / 1200, sug = e ? Math.min(s.left + Math.round(s.left * i), s.monthly || s.left) : s.left;
      a.sheet('<h2>Remboursement · ' + esc(l.name) + '</h2><div class="muted small">Reste : ' + F(s.left) + '</div>' +
        '<div class="grid2f"><label class="field"><span>Montant (F) *</span><input class="input" id="rpA" type="number" inputmode="numeric" min="1" value="' + (sug || '') + '"></label><label class="field"><span>Date *</span><input class="input" id="rpD" type="date" value="' + today() + '"></label></div>' +
        (e ? '<label class="field"><span>Dont intérêts (F) — calculé tout seul, à corriger si la banque dit autre chose</span><input class="input" id="rpI" type="number" inputmode="numeric" min="0" value="' + Math.round(s.left * i) + '"></label>' : '') +
        '<div class="grid2f"><label class="field"><span>Payé par</span><select class="input" id="rpM">' + [['virement', 'Virement'], ['especes', 'Espèces'], ['wave', 'Wave'], ['om', 'Orange Money'], ['cheque', 'Chèque']].map(function (m) { return '<option value="' + m[0] + '"' + (m[0] === (e ? 'virement' : 'especes') ? ' selected' : '') + '>' + m[1] + '</option>'; }).join('') + '</select></label><div id="rpAc"></div></div>' +
        '<label class="field"><span>Note</span><input class="input" id="rpN" maxlength="140"></label><button class="btn full" id="rpGo">Enregistrer</button>', function (el, close) {
          acctSelect(el.querySelector('#rpAc'), e ? 'Sorti du compte' : 'Entré dans le compte', l.acct);
          var FE = window.SU_FRAIS(el, { sel: '#rpM', dir: e ? 'out' : 'in', amt: function () { return Math.round(+el.querySelector('#rpA').value || 0); }, act: 'commun', acct: function () { return (el.querySelector('#acSel') || {}).value || ''; }, day: function () { return el.querySelector('#rpD').value; }, what: 'remboursement, ' + l.name });
          el.querySelector('#rpGo').onclick = function () {
            var amt = Math.round(+el.querySelector('#rpA').value || 0), d = el.querySelector('#rpD').value, it = e ? Math.max(0, Math.round(+el.querySelector('#rpI').value || 0)) : null;
            if (!(amt > 0)) return a.toast('Écrivez le montant'); if (!d) return a.toast('Choisissez la date');
            if (!e && amt > s.left) return a.toast('C\'est plus que le reste (' + F(s.left) + ')');
            if (e && it > amt) return a.toast('Les intérêts ne peuvent pas dépasser le montant');
            if (e && window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: el.querySelector('#rpM').value, a: amt }], acct: el.querySelector('#acSel').value, to: l.name, what: 'Remboursement de l\'emprunt' })) return;
            this.disabled = true;
            a.db.collection('loanPays').add(Object.assign({ loanId: l.id, kind: l.kind, amount: amt, date: d, mode: el.querySelector('#rpM').value, acct: el.querySelector('#acSel').value, note: el.querySelector('#rpN').value.trim(), by: a.S.email, byName: a.myName(), at: Date.now() }, e ? { interest: it } : {}))
              .then(function () { a.log('argent', a.myName() + ' : remboursement ' + (e ? 'de l\'emprunt ' : 'du prêt de ') + l.name + ' (' + l.no + ') · ' + F(amt)); a.toast('Remboursement enregistré'); close(); FE.save(); if (done) done(); })
              .catch(function (x) { this.disabled = false; a.toast('Refusé (' + (x.code || 'erreur') + ')'); }.bind(this));
          };
        });
    }
  };
  /* Le compte de caisse où l'argent entre ou d'où il sort (les comptes en service, sans TVA, main d'œuvre ni diagnostic). */
  function acctSelect(box, label, def) {
    var a = A(); if (!box || !window.SU_ACCT) return;
    window.SU_ACCT.load().then(function (L) {
      var l = (L || []).filter(function (c) { return !c.closed && !c.tva && !c.labor && !c.diag; }), d = def || (window.SU_ACCT.main && window.SU_ACCT.main()) || (l.filter(function (c) { return c.main; })[0] || l[0] || {}).id;
      box.innerHTML = '<label class="field"><span>' + label + '</span><select class="input" id="acSel">' + l.map(function (c) { return '<option value="' + a.esc(c.id) + '"' + (c.id === d ? ' selected' : '') + '>' + a.esc(c.name) + '</option>'; }).join('') + '</select></label>';
    });
  }
  /* Nouvel emprunt ou nouveau prêt. « Déjà en cours » : il existait avant le logiciel, l'argent est déjà compté dans la caisse. */
  function editSheet(kind, done) {
    var a = A(), esc = a.esc, e = kind === 'emprunt';
    a.sheet('<h2>' + (e ? 'Nouvel emprunt à la banque' : 'Nouveau prêt ou avance') + '</h2>' +
      '<div class="grid2f"><label class="field"><span>' + (e ? 'Banque *' : 'Nom de la personne *') + '</span><input class="input" id="lnN" maxlength="60" placeholder="' + (e ? 'ex. CBAO' : 'ex. Moussa Diop') + '"></label>' +
      (e ? '<label class="field"><span>Montant emprunté (F) *</span><input class="input" id="lnA" type="number" inputmode="numeric" min="1"></label>' : '<label class="field"><span>Téléphone WhatsApp (pour les rappels)</span><input class="input" id="lnP" type="tel" maxlength="20" placeholder="77 123 45 67"></label>') + '</div>' +
      (e ? '' : '<div class="grid2f"><label class="field"><span>Montant prêté (F) *</span><input class="input" id="lnA" type="number" inputmode="numeric" min="1"></label><label class="field"><span>Raison</span><input class="input" id="lnR" maxlength="100" placeholder="ex. avance sur salaire, dépannage"></label></div>') +
      '<div class="grid2f"><label class="field"><span>Date *</span><input class="input" id="lnD" type="date" value="' + today() + '"></label>' +
      (e ? '<label class="field"><span>Durée (mois)</span><input class="input" id="lnM" type="number" inputmode="numeric" min="1" max="360"></label></div>' +
        '<div class="grid2f"><label class="field"><span>Taux d\'intérêt par an (%)</span><input class="input" id="lnT" type="number" inputmode="decimal" min="0" step="0.01" placeholder="ex. 9"></label><label class="field"><span>Mensualité (F) — calculée si vide</span><input class="input" id="lnMo" type="number" inputmode="numeric" min="0"></label></div>' +
        '<label class="field"><span>Première échéance</span><input class="input" id="lnF" type="date"></label>'
        : '<label class="field"><span>À rembourser le</span><input class="input" id="lnDu" type="date"></label></div><label class="field"><span>Au nom de</span><select class="input" id="lnCo"><option value="SA">Saloum Automobile</option><option value="SUNUS">Saloum Univers Services Groupe</option></select></label>') +
      '<label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="lnX"> <span>' + (e ? 'Emprunt déjà en cours avant le logiciel (l\'argent est déjà compté dans la caisse)' : 'Prêt déjà fait avant le logiciel (l\'argent est déjà sorti de la caisse)') + '</span></label>' +
      '<div id="lnXb" hidden class="grid2f"><label class="field"><span>' + (e ? 'Capital déjà remboursé (F)' : 'Déjà remboursé (F)') + '</span><input class="input" id="lnSp" type="number" inputmode="numeric" min="0" value="0"></label>' + (e ? '<label class="field"><span>Échéances déjà payées (nombre)</span><input class="input" id="lnSn" type="number" inputmode="numeric" min="0" value="0"></label>' : '') + '</div>' +
      '<div class="grid2f"><label class="field"><span>Payé par</span><select class="input" id="lnMd">' + [['virement', 'Virement'], ['especes', 'Espèces'], ['wave', 'Wave'], ['om', 'Orange Money'], ['cheque', 'Chèque']].map(function (m) { return '<option value="' + m[0] + '"' + (m[0] === (e ? 'virement' : 'especes') ? ' selected' : '') + '>' + m[1] + '</option>'; }).join('') + '</select></label><div id="lnAc"></div></div>' +
      '<div class="note" id="lnSum">' + (e ? 'Écrivez le montant, la durée et le taux : la mensualité se calcule toute seule.' : 'L\'argent sort du compte choisi ; le reste à rembourser se calcule tout seul.') + '</div>' +
      '<button class="btn full" id="lnGo">Enregistrer</button>', function (el, close) {
        var $ = function (i) { return el.querySelector('#' + i); };
        acctSelect($('lnAc'), e ? 'Entré dans le compte' : 'Sorti du compte');
        $('lnX').onchange = function () { $('lnXb').hidden = !this.checked; };
        var sum = function () { if (!e) return; var l = { amount: +$('lnA').value, months: +$('lnM').value, rate: +$('lnT').value, monthly: +$('lnMo').value }, m = monthly(l); $('lnSum').innerHTML = m ? 'Mensualité : <b>' + a.fmt(m) + ' F</b> pendant ' + (l.months || '?') + ' mois · coût total des intérêts : <b>' + a.fmt(Math.max(0, m * (l.months || 0) - l.amount)) + ' F</b>' : 'Écrivez le montant, la durée et le taux : la mensualité se calcule toute seule.'; };
        ['lnA', 'lnM', 'lnT', 'lnMo'].forEach(function (i) { if ($(i)) $(i).oninput = sum; });
        var FE = window.SU_FRAIS(el, { sel: '#lnMd', dir: e ? 'in' : 'out', off: function () { return $('lnX').checked; }, amt: function () { return Math.round(+$('lnA').value || 0); }, act: 'commun', acct: function () { return $('acSel') ? $('acSel').value : ''; }, day: function () { return $('lnD').value; }, what: function () { return (e ? 'emprunt, ' : 'prêt à ') + $('lnN').value.trim(); } });
        $('lnGo').onclick = function () {
          var n = $('lnN').value.trim(), amt = Math.round(+$('lnA').value || 0), d = $('lnD').value, b = this;
          if (n.length < 2) return a.toast(e ? 'Écrivez le nom de la banque' : 'Écrivez le nom de la personne'); if (!(amt > 0)) return a.toast('Écrivez le montant'); if (!d) return a.toast('Choisissez la date');
          var ph = e ? '' : $('lnP').value.replace(/\D/g, ''); if (ph.length === 9) ph = '221' + ph; if (ph && !/^221\d{9}$/.test(ph)) return a.toast('Numéro du Sénégal à 9 chiffres (ou laissez vide)');
          var x = $('lnX').checked, sp = x ? Math.max(0, Math.round(+$('lnSp').value || 0)) : 0; if (sp >= amt) return a.toast('Le déjà remboursé doit être plus petit que le montant');
          var doc = { kind: kind, name: n, amount: amt, date: d, mode: $('lnMd').value, acct: $('acSel') ? $('acSel').value : '', existing: x, startPaid: sp, status: 'en_cours', by: a.S.email, byName: a.myName(), createdAt: Date.now() };
          if (e) Object.assign(doc, { months: Math.round(+$('lnM').value || 0), rate: +$('lnT').value || 0, monthly: Math.round(+$('lnMo').value || 0), firstDue: $('lnF').value || '', startN: x ? Math.max(0, Math.round(+$('lnSn').value || 0)) : 0 });
          else Object.assign(doc, { phone: ph, reason: $('lnR').value.trim(), dueDate: $('lnDu').value || '', co: $('lnCo').value });
          if (!e && !x && window.SU_VERIF && window.SU_VERIF.gate(b, { lines: [{ m: doc.mode, a: amt }], acct: doc.acct, to: n, what: 'Nouveau prêt' })) return;
          b.disabled = true;
          /* Numéro suivi : EMP-2026-1, PRT-2026-1… (compteur dans counters, comme les achats). */
          var cnt = a.db.collection('counters').doc((e ? 'emp-' : 'prt-') + d.slice(0, 4));
          a.db.runTransaction(function (tx) { return tx.get(cnt).then(function (c) { var v = ((c.exists && c.data().n) || 0) + 1; tx.set(cnt, { n: v }); doc.no = (e ? 'EMP-' : 'PRT-') + d.slice(0, 4) + '-' + v; tx.set(a.db.collection('loans').doc(), doc); }); })
            .then(function () { a.log('argent', a.myName() + ' a enregistré ' + (e ? 'l\'emprunt ' : 'le prêt ') + doc.no + ' · ' + n + ' · ' + a.fmt(amt) + ' F' + (x ? ' (déjà en cours)' : '')); a.toast('Enregistré'); close(); FE.save(); if (done) done(); })
            .catch(function (er) { b.disabled = false; a.toast('Refusé (' + (er.code || 'erreur') + ')'); });
        };
      });
  }
})();
