/* Salaires (ancien nom : Paie) : les employés, leurs avances et leurs fiches de paie, dans leur propre rubrique (pas dans Dépenses).
   - Deux façons de payer : au mois (salaire fixe) ou à la tâche (lignes de travail).
   - Les avances sont retirées toutes seules de la fiche suivante.
   - Chaque paiement sort d'un des comptes de caisse.
   Accès : le gérant ; le comptable seulement si le gérant l'autorise (settings/options.payComptable). */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  function boss() { var a = A(); return !!a.S.owner || a.can(['patron']); }
  /* Un mécanicien ou un ouvrier de l'atelier : sa paie sort du compte Main d'œuvre. */
  function isMech(st) { return !!st && (st.type === 'tache' || /m[ée]can|atelier|[ée]lectric|t[ôo]lier|peintre|carross|diagnos|ouvrier/i.test(String(st.job || ''))); }
  function allowed() { var a = A(); return boss() || (a.can(['comptable']) && (window.SU_OPTS || {}).payComptable === true); }
  function today() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function frD(k) { return k ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : ''; }
  function frM(k) { var M = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']; return k ? M[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4) : ''; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function num(v) { return Math.max(0, Math.round(parseFloat(String(v).replace(/\s/g, '').replace(',', '.')) || 0)); }
  function sum(l, f) { return (l || []).reduce(function (t, x) { return t + (+f(x) || 0); }, 0); }
  function fail(e) { A().toast('Refusé (' + ((e && (e.code || e.message)) || 'erreur') + ')'); }
  function mid(d) { return d ? new Date(d + 'T12:00:00').getTime() : Date.now(); }
  function sites() { return (window.SU_SITES || ['Cité Keur Gorgui']).filter(function (s) { return s !== 'Tous les lieux'; }); }
  var MODES = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', virement: 'Banque' };
  var TYPES = { mois: 'Au mois', tache: 'À la tâche' };
  function modeField(name) { return '<div class="field"><span>Payé par</span><div class="roles">' + Object.keys(MODES).map(function (k, i) { return '<label class="choice"><input type="radio" name="' + name + '" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><b>' + MODES[k] + '</b></label>'; }).join('') + '</div></div><div data-acct></div>'; }
  function inp(id, label, v, extra) { return '<label class="field"><span>' + label + '</span><input class="input" id="' + id + '" value="' + A().esc(v == null ? '' : v) + '" ' + (extra || 'maxlength="80"') + '></label>'; }
  function kpi(t, v, s, cls) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v' + (cls ? ' ' + cls : '') + '">' + v + '</div>' + (s ? '<div class="small muted">' + s + '</div>' : '') + '</div>'; }
  function row(l, v, strong) { return '<div class="item"><span class="grow' + (strong ? '' : ' muted') + '">' + (strong ? '<b>' + l + '</b>' : l) + '</span>' + (strong ? '<b style="font-size:17px">' + v + '</b>' : '<span>' + v + '</span>') + '</div>'; }

  /* Fiche de paie : brut = base + travaux + prime − retenue ; net = brut − avances retirées. */
  function slipSum(s) {
    var o = { base: +s.base || 0, tasks: sum(s.tasks, function (t) { return t.amount; }), bonus: +s.bonus || 0, deduct: +s.deduct || 0, adv: +s.advances || 0 };
    o.gross = o.base + o.tasks + o.bonus - o.deduct; o.net = Math.max(0, o.gross - o.adv);
    o.paid = sum(s.pays, function (p) { return p.amount; }); o.left = Math.max(0, o.net - o.paid);
    return o;
  }
  function list(q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { l.push(Object.assign({ id: d.id }, d.data())); }); return l; }).catch(function () { return []; }); }

  // ---------- Pour les comptes de caisse, le tableau de bord et la comptabilité ----------
  window.SU_PAY = {
    ACC: { '422': 'Personnel, salaires à payer', '4211': 'Personnel, avances' },
    allowed: allowed,
    load: function () {
      var db = A().db; if (!allowed()) return Promise.resolve({ staff: [], slips: [], advs: [] });
      return Promise.all([list(db.collection('payStaff')), list(db.collection('paySlips')), list(db.collection('payAdvances'))]).then(function (r) {
        return { staff: r[0], slips: r[1].filter(function (s) { return s.status !== 'annulee'; }), advs: r[2].filter(function (x) { return x.status !== 'annulee'; }) };
      });
    },
    cash: function (D) {
      var mv = [], ST = {}; (D.staff || []).forEach(function (x) { ST[x.id] = x; }); var lab = function (id) { return isMech(ST[id]); };
      D.advs.forEach(function (x) { mv.push({ at: x.createdAt, labor: lab(x.staffId), acct: x.acct, site: x.site, t: mid(x.date), mode: x.mode, amt: -(+x.amount || 0), label: 'Avance sur salaire · ' + (x.staffName || '') }); });
      D.slips.forEach(function (s) { (s.pays || []).forEach(function (p) { mv.push({ at: p.at, labor: lab(s.staffId), acct: p.acct, site: s.site, t: mid(p.date), mode: p.mode, amt: -(+p.amount || 0), label: 'Salaire ' + (s.no || '') + ' · ' + (s.staffName || '') + ' · ' + frM(s.month) }); }); });
      return mv;
    },
    /* Les salaires comptent dans le résultat au moment où la fiche est faite (le brut), sur leur propre ligne « Salaires ». */
    expenses: function (D) {
      return D.slips.map(function (s) { return { id: 'py-' + s.id, cat: 'salaires', act: 'commun', amount: slipSum(s).gross, date: s.date, mode: 'especes', note: (s.no || '') + ' · ' + (s.staffName || '') + ' · ' + frM(s.month), status: 'ok', pay: true }; });
    },
    entries: function (D, TRESO, inDay, E) {
      var tr = function (m) { return TRESO[m] || '571'; };
      D.advs.forEach(function (x) { if (inDay(x.date)) E(x.date, 'CA', 'AV', 'Avance sur salaire · ' + (x.staffName || ''), [{ acc: '4211', d: +x.amount || 0, c: 0 }, { acc: tr(x.mode), d: 0, c: +x.amount || 0 }]); });
      D.slips.forEach(function (s) {
        var m = slipSum(s), lab = 'Salaire ' + (s.staffName || '') + ' · ' + frM(s.month);
        if (inDay(s.date)) { E(s.date, 'OD', s.no, lab, [{ acc: '661', d: m.gross, c: 0 }, { acc: '422', d: 0, c: m.gross }]); if (m.adv) E(s.date, 'OD', s.no, 'Avances retirées · ' + lab, [{ acc: '422', d: m.adv, c: 0 }, { acc: '4211', d: 0, c: m.adv }]); }
        (s.pays || []).forEach(function (p) { if (inDay(p.date)) E(p.date, 'CA', s.no, 'Paiement ' + lab, [{ acc: '422', d: +p.amount || 0, c: 0 }, { acc: tr(p.mode), d: 0, c: +p.amount || 0 }]); });
      });
    }
  };

  // ---------- La rubrique ----------
  var tab = 'mois';
  window.SU_VIEWS.paie = function () {
    var a = A(), esc = a.esc, db = a.db, staff = [], slips = [], advs = [], month = today().slice(0, 7), F = function (n) { return a.fmt(n) + ' F'; };
    if (!allowed()) return a.shell('paie', '<div class="card"><div class="empty">Réservé au gérant.</div></div>');
    a.shell('paie', '<div class="stack"><div class="head"><div><h1>Salaires</h1><div class="muted">Les employés, leurs avances et leurs salaires. Tout est calculé tout seul ; chaque paiement sort d\'un compte de caisse.</div></div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn ghost" id="pyAdv">' + 'Donner une avance</button><button class="btn" id="pyEmp">' + 'Nouvel employé</button></div></div>' +
      (a.S.owner ? '<label class="card" style="display:flex;gap:10px;align-items:center;padding:12px 14px;cursor:pointer"><input type="checkbox" id="pyOpt"' + ((window.SU_OPTS || {}).payComptable === true ? ' checked' : '') + '><span class="grow"><b>Le comptable peut voir et faire la paie</b><div class="small muted">Décoché : seul le gérant voit cette rubrique.</div></span></label>' : '') +
      '<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><label class="field" style="margin:0"><span>Mois</span><input class="input" type="month" id="pyM" value="' + month + '"></label></div>' +
      '<div id="pyK" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px"></div>' +
      '<div class="chips" id="pyT">' + [['mois', 'Paie du mois'], ['emp', 'Employés'], ['adv', 'Avances']].map(function (x) { return '<button class="chip' + (tab === x[0] ? ' on' : '') + '" data-t="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card list" id="pyL"><div class="empty">Chargement…</div></div></div>');
    var $ = function (i) { return document.getElementById(i); };
    var openAdv = function (st) { return advs.filter(function (x) { return x.staffId === st.id && x.status !== 'annulee' && !x.slipId; }); };
    var slipOf = function (st) { return slips.filter(function (s) { return s.staffId === st.id && s.month === month && s.status !== 'annulee'; })[0]; };
    var draw = function () {
      var el = $('pyL'); if (!el) return;
      var act = staff.filter(function (s) { return s.active !== false; }), ms = slips.filter(function (s) { return s.month === month && s.status !== 'annulee'; });
      var T = { gross: sum(ms, function (s) { return slipSum(s).gross; }), paid: sum(ms, function (s) { return slipSum(s).paid; }), left: sum(ms, function (s) { return slipSum(s).left; }), adv: sum(advs, function (x) { return x.status !== 'annulee' && !x.slipId ? x.amount : 0; }) };
      $('pyK').innerHTML = kpi('Salaires de ' + esc(frM(month)), F(T.gross), ms.length + ' fiche(s) sur ' + act.length + ' employé(s)') + kpi('Déjà payé', F(T.paid), '') + kpi('Reste à payer', F(T.left), '', T.left ? 'warn' : '') + kpi('Avances à retirer', F(T.adv), 'sur les prochaines fiches', T.adv ? 'warn' : '');
      if (tab === 'mois') {
        el.innerHTML = act.length ? act.map(function (st) {
          var s = slipOf(st), m = s && slipSum(s), oa = sum(openAdv(st), function (x) { return x.amount; });
          return '<button type="button" class="item" data-s="' + esc(st.id) + '" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><div class="grow"><b>' + esc(st.name) + '</b><div class="small muted">' + esc(st.job || '') + ' · ' + TYPES[st.type || 'mois'] + (st.type !== 'tache' ? ' · ' + F(+st.salary || 0) : '') + (oa ? ' · avances à retirer ' + F(oa) : '') + '</div></div>' +
            (s ? '<div style="text-align:right"><b>' + F(m.net) + '</b><div class="small">' + (m.left ? '<span class="badge out">reste ' + F(m.left) + '</span>' : '<span class="badge ok">payé</span>') + '</div></div>' : '<span class="badge warn">fiche à faire</span>') + '</button>';
        }).join('') : '<div class="empty">Aucun employé. Touchez « Employé » pour ajouter le premier.</div>';
        el.querySelectorAll('[data-s]').forEach(function (b) { b.onclick = function () { var st = staff.filter(function (x) { return x.id === b.dataset.s; })[0], s = slipOf(st); if (s) slipView(s); else slipSheet(st); }; });
      } else if (tab === 'emp') {
        el.innerHTML = staff.length ? staff.map(function (st) { return '<button type="button" class="item" data-e="' + esc(st.id) + '" style="width:100%;text-align:left;background:none;border:0;cursor:pointer"><div class="grow"><b>' + esc(st.name) + '</b><div class="small muted">' + esc(st.job || '') + (st.site ? ' · ' + esc(st.site) : '') + (st.phone ? ' · ' + esc(st.phone) : '') + '</div></div><div style="text-align:right">' + (st.type === 'tache' ? 'à la tâche' : F(+st.salary || 0) + ' / mois') + (st.active === false ? '<div><span class="badge out">parti</span></div>' : '') + '</div></button>'; }).join('') : '<div class="empty">Aucun employé.</div>';
        el.querySelectorAll('[data-e]').forEach(function (b) { b.onclick = function () { empSheet(staff.filter(function (x) { return x.id === b.dataset.e; })[0]); }; });
      } else {
        var L = advs.slice().sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); });
        el.innerHTML = L.length ? L.map(function (x) { var off = x.status === 'annulee'; return '<div class="item"><div class="grow"><b>' + esc(x.staffName || '') + '</b><div class="small muted">' + frD(x.date) + ' · ' + (MODES[x.mode] || '') + (x.note ? ' · ' + esc(x.note) : '') + (off ? ' · annulée : ' + esc(x.cancelReason || '') : x.slipId ? ' · retirée sur ' + esc(x.slipNo || 'une fiche') : ' · à retirer') + '</div></div><b' + (off ? ' style="text-decoration:line-through;opacity:.6"' : '') + '>' + F(x.amount) + '</b>' + (boss() && !off && !x.slipId ? '<button type="button" class="btn sm ghost danger" data-ax="' + esc(x.id) + '">Annuler</button>' : '') + '</div>'; }).join('') : '<div class="empty">Aucune avance notée.</div>';
        el.querySelectorAll('[data-ax]').forEach(function (b) { b.onclick = function () { var x = advs.filter(function (z) { return z.id === b.dataset.ax; })[0]; reason('Annuler cette avance ?', F(x.amount) + ' · ' + esc(x.staffName || '') + '. L\'argent revient dans le compte de caisse.', function (why) { return db.collection('payAdvances').doc(x.id).update({ status: 'annulee', cancelReason: why, cancelBy: a.S.email, updatedAt: Date.now() }).then(function () { a.log('annulation', a.myName() + ' a annulé une avance de ' + F(x.amount) + ' à ' + x.staffName + ' (' + why + ')'); a.toast('Avance annulée'); }); }); }; });
      }
    };
    var reason = function (title, hint, go) {
      a.sheet('<h2>' + title + '</h2><div class="small muted">' + hint + '</div><label class="field"><span>Raison *</span><input class="input" id="rW" maxlength="120"></label><button class="btn danger full" id="rGo">Oui, annuler</button><button class="btn ghost full" id="rNo" style="margin-top:8px">Non</button>', function (el, close) {
        var busy = false; el.querySelector('#rNo').onclick = close;
        el.querySelector('#rGo').onclick = function () { var why = el.querySelector('#rW').value.trim().slice(0, 120); if (why.length < 3) return a.toast('Écrivez la raison'); if (busy) return; busy = true; go(why).then(close).catch(function (e) { busy = false; fail(e); }); };
      });
    };
    var empSheet = function (st) {
      var isNew = !st; st = st || { type: 'mois', active: true };
      a.sheet('<h2>' + (isNew ? 'Nouvel employé' : esc(st.name)) + '</h2>' + inp('eN', 'Nom et prénom *', st.name) + '<div class="grid2f">' + inp('eJ', 'Poste', st.job, 'maxlength="60" placeholder="ex. mécanicien, vendeur"') + inp('eT', 'Téléphone', st.phone, 'maxlength="20" inputmode="tel"') + '</div>' +
        '<label class="field"><span>Lieu de travail</span><select class="input" id="eS">' + sites().map(function (s) { return '<option' + (s === st.site ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>' +
        '<div class="field"><span>Comment il est payé</span><div class="roles">' + Object.keys(TYPES).map(function (k) { return '<label class="choice"><input type="radio" name="et" value="' + k + '"' + ((st.type || 'mois') === k ? ' checked' : '') + '><b>' + TYPES[k] + '</b><span class="small muted">' + (k === 'mois' ? 'Un salaire fixe chaque mois' : 'Payé selon les travaux faits') + '</span></label>'; }).join('') + '</div></div>' +
        '<div id="eSal">' + inp('eA', 'Salaire du mois (F)', st.salary || '', 'type="number" inputmode="numeric" min="0"') + '</div>' +
        (isNew ? '' : '<label style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="eOff"' + (st.active === false ? ' checked' : '') + '><span>Il ne travaille plus ici</span></label>') +
        '<button class="btn full" id="eOk">Enregistrer</button>', function (el, close) {
          var q = function (i) { return el.querySelector('#' + i); }, busy = false, typ = function () { return el.querySelector('input[name=et]:checked').value; };
          var sh = function () { q('eSal').style.display = typ() === 'tache' ? 'none' : ''; }; el.querySelectorAll('input[name=et]').forEach(function (r) { r.onchange = sh; }); sh();
          q('eOk').onclick = function () {
            var d = { name: q('eN').value.trim().slice(0, 80), job: q('eJ').value.trim().slice(0, 60), phone: q('eT').value.trim().slice(0, 20), site: q('eS').value, type: typ(), salary: typ() === 'tache' ? 0 : num(q('eA').value), active: q('eOff') ? !q('eOff').checked : true, updatedAt: Date.now(), updatedBy: a.S.email };
            if (d.name.length < 2) return a.toast('Écrivez le nom'); if (d.type === 'mois' && !d.salary) return a.toast('Écrivez le salaire du mois'); if (busy) return; busy = true;
            var p = isNew ? db.collection('payStaff').add(Object.assign(d, { createdAt: Date.now(), by: a.S.email, byName: a.myName() })) : db.collection('payStaff').doc(st.id).update(d);
            p.then(function () { a.log('equipe', a.myName() + (isNew ? ' a ajouté à la paie ' : ' a modifié la fiche de paie de ') + d.name); close(); a.toast('Employé enregistré'); }).catch(function (e) { busy = false; fail(e); });
          };
        });
    };
    var advSheet = function () {
      var act = staff.filter(function (s) { return s.active !== false; }); if (!act.length) return a.toast('Ajoutez d\'abord un employé');
      a.sheet('<h2>Avance sur salaire</h2><div class="small muted">L\'avance sort de la caisse aujourd\'hui et sera retirée toute seule de la prochaine fiche de paie.</div>' +
        '<label class="field"><span>Employé</span><select class="input" id="aE">' + act.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>'; }).join('') + '</select></label>' +
        '<div class="grid2f">' + inp('aA', 'Montant (F) *', '', 'type="number" inputmode="numeric" min="0"') + inp('aD', 'Date', today(), 'type="date"') + '</div>' + modeField('am') + inp('aNo', 'Note', '', 'maxlength="120"') + '<button class="btn full" id="aOk">Enregistrer l\'avance</button>', function (el, close) {
          var q = function (i) { return el.querySelector('#' + i); }, busy = false, st = function () { return staff.filter(function (s) { return s.id === q('aE').value; })[0]; };
          window.SU_ACCT.mount(el, st().site || '', isMech(st()) ? 'mo' : ''); q('aE').onchange = function () { window.SU_ACCT.mount(el, st().site || '', isMech(st()) ? 'mo' : ''); };
          var FE = window.SU_FRAIS(el, { sel: 'am', amt: function () { return num(q('aA').value); }, act: function () { return isMech(st()) ? 'auto' : 'commun'; }, acct: function () { return window.SU_ACCT.read(el); }, day: function () { return q('aD').value; }, what: function () { return 'avance sur salaire, ' + st().name; } });
          q('aOk').onclick = function () {
            var am = num(q('aA').value), s = st(); if (!am) return a.toast('Écrivez le montant'); if (busy) return; if (window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: el.querySelector('input[name=am]:checked').value, a: am }], acct: window.SU_ACCT.read(el), to: s.name, what: 'Avance sur salaire' })) return; busy = true;
            db.collection('payAdvances').add({ staffId: s.id, staffName: s.name, site: s.site || '', amount: am, date: q('aD').value || today(), mode: el.querySelector('input[name=am]:checked').value, acct: window.SU_ACCT.read(el), note: q('aNo').value.trim().slice(0, 120), status: 'ok', by: a.S.email, byName: a.myName(), createdAt: Date.now() })
              .then(function () { a.log('argent', a.myName() + ' a donné une avance de ' + F(am) + ' à ' + s.name); close(); a.toast('Avance enregistrée'); FE.save(); }).catch(function (e) { busy = false; fail(e); });
          };
        });
    };
    /* Faire la fiche du mois : le logiciel propose le salaire, retire les avances et calcule le net. */
    var slipSheet = function (st) {
      var oa = openAdv(st), adv = sum(oa, function (x) { return x.amount; }), tasks = st.type === 'tache' ? [{ label: '', amount: 0 }] : [];
      a.sheet('<h2>Paie de ' + esc(st.name) + '</h2><div class="small muted">' + esc(frM(month)) + ' · ' + TYPES[st.type || 'mois'] + '</div>' +
        (st.type === 'tache' ? '<div class="field"><span>Travaux faits</span><div id="sT"></div><button type="button" class="btn sm ghost" id="sAdd">' + 'Ajouter un travail</button></div>' : inp('sB', 'Salaire du mois (F)', st.salary || 0, 'type="number" inputmode="numeric" min="0"')) +
        '<div class="grid2f">' + inp('sP', 'Prime (F)', '', 'type="number" inputmode="numeric" min="0" placeholder="0"') + inp('sR', 'Retenue (F)', '', 'type="number" inputmode="numeric" min="0" placeholder="0 · absence, casse…"') + '</div>' +
        inp('sN', 'Note', '', 'maxlength="120"') + '<div class="card list" id="sC"></div><button class="btn full" id="sOk" style="margin-top:10px">Enregistrer la fiche</button>', function (el, close) {
          var q = function (i) { return el.querySelector('#' + i); }, busy = false;
          var readT = function () { el.querySelectorAll('[data-i]').forEach(function (r) { var t = tasks[+r.dataset.i]; if (t) { t.label = r.querySelector('.tl').value.trim().slice(0, 80); t.amount = num(r.querySelector('.ta').value); } }); };
          var calc = function () { readT(); var o = slipSum({ base: q('sB') ? num(q('sB').value) : 0, tasks: tasks, bonus: num(q('sP').value), deduct: num(q('sR').value), advances: adv }); q('sC').innerHTML = row('Brut (salaire + prime − retenue)', F(o.gross)) + (adv ? row('Avances déjà prises (' + oa.length + ')', '− ' + F(Math.min(adv, o.gross))) : '') + row('Net à payer', F(o.net), true) + (adv > o.gross ? '<div class="small" style="padding:8px 14px;color:#c1502a">Les avances dépassent le salaire : seule la part du salaire est retirée, le reste des avances attendra la fiche suivante.</div>' : ''); return o; };
          var drawT = function () { if (!q('sT')) return; q('sT').innerHTML = tasks.map(function (t, i) { return '<div data-i="' + i + '" class="row" style="gap:6px;margin-bottom:6px"><input class="input tl grow" placeholder="Travail fait" maxlength="80" value="' + esc(t.label) + '"><input class="input ta" style="max-width:130px" type="number" inputmode="numeric" min="0" placeholder="Montant" value="' + (t.amount || '') + '">' + (tasks.length > 1 ? '<button type="button" class="x-btn btn-retirer" data-x="' + i + '" aria-label="Enlever">Retirer</button>' : '') + '</div>'; }).join(''); el.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { readT(); tasks.splice(+b.dataset.x, 1); drawT(); }; }); el.querySelectorAll('.ta').forEach(function (n) { n.oninput = calc; }); calc(); };
          if (q('sAdd')) q('sAdd').onclick = function () { readT(); tasks.push({ label: '', amount: 0 }); drawT(); };
          ['sB', 'sP', 'sR'].forEach(function (i) { if (q(i)) q(i).oninput = calc; }); drawT(); calc();
          q('sOk').onclick = function () {
            var o = calc(), T = tasks.filter(function (t) { return t.label && t.amount > 0; });
            if (st.type === 'tache' && !T.length) return a.toast('Écrivez au moins un travail avec son montant'); if (o.gross <= 0) return a.toast('Le salaire est à zéro'); if (busy) return; busy = true;
            /* Avances retirées : entières, dans l'ordre, tant que le salaire les couvre. */
            var used = [], room = o.gross; oa.slice().sort(function (x, y) { return String(x.date).localeCompare(String(y.date)); }).forEach(function (x) { if (x.amount <= room) { used.push(x); room -= x.amount; } });
            var advUsed = sum(used, function (x) { return x.amount; });
            window.SU_NEXTNO('PY-', 'py-' + new Date().getFullYear()).then(function (no) {
              var b = db.batch(), ref = db.collection('paySlips').doc(), now = Date.now();
              b.set(ref, { no: no, staffId: st.id, staffName: st.name, site: st.site || '', type: st.type || 'mois', month: month, date: today(), base: q('sB') ? num(q('sB').value) : 0, tasks: T, bonus: num(q('sP').value), deduct: num(q('sR').value), advances: advUsed, advIds: used.map(function (x) { return x.id; }), note: q('sN').value.trim().slice(0, 120), pays: [], status: 'ok', by: a.S.email, byName: a.myName(), createdAt: now, updatedAt: now });
              used.forEach(function (x) { b.update(db.collection('payAdvances').doc(x.id), { slipId: ref.id, slipNo: no, updatedAt: now }); });
              return b.commit().then(function () { a.log('argent', a.myName() + ' a fait la fiche de paie ' + no + ' de ' + st.name + ' (' + frM(month) + ') · net ' + F(o.gross - advUsed)); close(); a.toast('Fiche enregistrée'); });
            }).catch(function (e) { busy = false; fail(e); });
          };
        });
    };
    var slipView = function (s) {
      var m = slipSum(s), ref = db.collection('paySlips').doc(s.id);
      a.sheet('<h2>' + esc(s.no || '') + ' · ' + esc(s.staffName || '') + '</h2><div class="small muted">' + frM(s.month) + ' · fiche faite le ' + frD(s.date) + ' par ' + esc(s.byName || '') + (s.note ? ' · ' + esc(s.note) : '') + '</div><div class="card list" style="margin-top:10px">' +
        (m.base ? row('Salaire du mois', F(m.base)) : '') + (s.tasks || []).map(function (t) { return row(esc(t.label), F(t.amount)); }).join('') + (m.bonus ? row('Prime', '+ ' + F(m.bonus)) : '') + (m.deduct ? row('Retenue', '− ' + F(m.deduct)) : '') + (m.adv ? row('Avances déjà prises', '− ' + F(m.adv)) : '') + row('Net à payer', F(m.net), true) +
        window.SU_NEUF(s.pays).map(function (p) { return row('Payé le ' + frD(p.date) + ' · ' + (MODES[p.mode] || ''), F(p.amount)); }).join('') + (m.left ? row('Reste à payer', '<b style="color:#c1502a">' + F(m.left) + '</b>') : '') + '</div>' +
        (m.left ? '<button class="btn full" id="vPay" style="margin-top:10px">Payer</button>' : '') + (boss() ? '<button class="btn ghost danger full" id="vX" style="margin-top:8px">Annuler cette fiche</button>' : '') + '<button class="btn ghost full" id="vC" style="margin-top:8px">Fermer</button>', function (el, close) {
          var on = function (id, f) { var n = el.querySelector('#' + id); if (n) n.onclick = f; }; on('vC', close);
          /* Règle du Retour (v956) : « Payer » et « Annuler la fiche » s'ouvrent par-dessus la fiche de paie ; le Retour y ramène ; une fois fait, elle se ferme. */
          on('vPay', function () {
            a.sheet('<h2>Payer ' + esc(s.staffName || '') + '</h2><div class="small muted">Reste à payer : ' + F(m.left) + '</div><div class="grid2f">' + inp('yA', 'Montant (F)', m.left, 'type="number" inputmode="numeric" min="0"') + inp('yD', 'Date', today(), 'type="date"') + '</div>' + modeField('ym') + '<button class="btn full" id="yOk">Enregistrer le paiement</button>', function (e2, close2) {
              var busy = false; window.SU_ACCT.mount(e2, s.site || '', isMech(staff.filter(function (x) { return x.id === s.staffId; })[0] || { type: s.type }) ? 'mo' : '');
              var FE = window.SU_FRAIS(e2, { sel: 'ym', amt: function () { return num(e2.querySelector('#yA').value); }, act: isMech(staff.filter(function (x) { return x.id === s.staffId; })[0] || { type: s.type }) ? 'auto' : 'commun', acct: function () { return window.SU_ACCT.read(e2); }, day: function () { return e2.querySelector('#yD').value; }, what: 'salaire de ' + (s.staffName || '') });
              e2.querySelector('#yOk').onclick = function () {
                var am = num(e2.querySelector('#yA').value); if (!am) return a.toast('Écrivez le montant'); if (am > m.left) return a.toast('Le reste est de ' + F(m.left)); if (busy) return; if (window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: e2.querySelector('input[name=ym]:checked').value, a: am }], acct: window.SU_ACCT.read(e2), to: s.staffName || '', what: 'Payer le salaire' })) return; busy = true;
                ref.update({ pays: firebase.firestore.FieldValue.arrayUnion({ id: uid(), amount: am, mode: e2.querySelector('input[name=ym]:checked').value, acct: window.SU_ACCT.read(e2), at: Date.now(), date: e2.querySelector('#yD').value || today(), by: a.S.email }), updatedAt: Date.now() })
                  .then(function () { a.log('argent', a.myName() + ' a payé ' + F(am) + ' de salaire à ' + s.staffName + ' (' + s.no + ')'); close2(); close(); a.toast('Paiement enregistré'); FE.save(); }).catch(function (e) { busy = false; fail(e); });
              };
            });
          });
          on('vX', function () {
            reason('Annuler la fiche ' + esc(s.no || '') + ' ?', (m.paid ? 'L\'argent déjà payé (' + F(m.paid) + ') revient dans les comptes de caisse : il faut le reprendre à l\'employé. ' : '') + 'Les avances retirées redeviennent à retirer.', function (why) {
              var b = db.batch(), now = Date.now(); b.update(ref, { status: 'annulee', cancelReason: why, cancelBy: a.S.email, updatedAt: now });
              (s.advIds || []).forEach(function (id) { b.update(db.collection('payAdvances').doc(id), { slipId: firebase.firestore.FieldValue.delete(), slipNo: firebase.firestore.FieldValue.delete(), updatedAt: now }); });
              return b.commit().then(function () { a.log('annulation', a.myName() + ' a annulé la fiche de paie ' + s.no + ' de ' + s.staffName + ' (' + why + ')'); a.toast('Fiche annulée'); close(); });
            });
          });
        });
    };
    $('pyEmp').onclick = function () { empSheet(); }; $('pyAdv').onclick = advSheet;
    $('pyM').onchange = function () { month = /^\d{4}-\d{2}$/.test(this.value) ? this.value : today().slice(0, 7); draw(); };
    $('pyT').querySelectorAll('[data-t]').forEach(function (b) { b.onclick = function () { tab = b.dataset.t; $('pyT').querySelectorAll('.chip').forEach(function (c) { c.classList.toggle('on', c === b); }); draw(); }; });
    if ($('pyOpt')) $('pyOpt').onchange = function () { var v = this.checked, box = this; db.collection('settings').doc('options').set({ payComptable: v, updatedAt: Date.now(), updatedBy: a.S.email }, { merge: true }).then(function () { a.log('equipe', a.myName() + (v ? ' a ouvert la paie au comptable' : ' a fermé la paie au comptable')); a.toast(v ? 'Le comptable peut voir la paie' : 'Paie réservée au gérant'); }).catch(function (e) { box.checked = !v; fail(e); }); };
    var sub = function (col, set) { a.sub(db.collection(col).onSnapshot(function (q) { var l = []; q.forEach(function (d) { l.push(Object.assign({ id: d.id }, d.data())); }); set(l); draw(); }, function () { var el = $('pyL'); if (el) el.innerHTML = '<div class="empty">Accès refusé.</div>'; })); };
    sub('payStaff', function (l) { staff = l.sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); }); });
    sub('paySlips', function (l) { slips = l; }); sub('payAdvances', function (l) { advs = l; });
  };
})();
