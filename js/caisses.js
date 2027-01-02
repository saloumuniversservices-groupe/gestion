/* Gestion SU — Comptes de caisse : combien d'argent il y a en espèces, sur Wave, sur Orange Money et à la banque.
   Tout se calcule tout seul à partir des ventes, des paiements de clients, des commandes payées, des retours,
   des paiements aux fournisseurs et des dépenses. On ajoute seulement à la main les apports, retraits, dépôts en banque et transferts. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  /* Deux comptes en banque (demande de Mandiaye, 07/12/2026) : BOA (« banque », comme avant) et CBAO. */
  var ACC = [['especes', 'Espèces'], ['wave', 'Wave'], ['om', 'Orange Money'], ['banque', 'Banque BOA'], ['cbao', 'Banque CBAO']], BKCO = { banque: 'Saloum Automobile', cbao: 'Saloum Univers Services Groupe' };
  var ACQ = ['cheque', 'Chèques'];
  var NAME = { especes: 'Espèces', wave: 'Wave', om: 'Orange Money', banque: 'Banque BOA', cbao: 'Banque CBAO', cheque: 'Chèques', virement: 'Banque BOA' };
  /* Nouveau départ (Cheikh et Mandiaye, 25/12/2026, v979 : « on va repartir des vrais soldes », « on garde seulement ces comptes : Saloum Univers Services Groupe comme compte principal
     avec ses sous-comptes TVA, Saloum Agro, main d'œuvre et diagnostic ; Saloum Automobile avec main d'œuvre et diagnostic ; les comptes de versement, on n'y touche pas »,
     « on ajoute une carte pour les chèques »). Chaque compte garde restart { at, bal } : son vrai solde au jour du comptage. Tant qu'il n'y en a pas, tout se calcule comme avant.
     Après : 1) un compte = son vrai solde + ce qui a été enregistré ensuite (CUT) ; une pièce d'avant le comptage ne bouge plus aucun solde, même modifiée ou annulée, car l'argent
     a été compté à la main ; une dépense notée après mais datée d'un jour d'avant est déjà dans le comptage ; 2) les comptes de versement gardent leur calcul de toujours, et leur argent
     n'est pas dans « Où est l'argent » (il est encore chez la personne) ; 3) le compte principal (top) est Saloum Univers Services Groupe : ce qui est commun en sort ; ce qui est à
     Saloum Automobile (sa) va dans ses comptes ; chaque société a sa main d'œuvre et son diagnostic (co) ; 4) un chèque reçu attend dans « Chèques » jusqu'au dépôt à la banque. */
  function CUT() { return AC.list.reduce(function (t, c) { return Math.max(t, c.restart ? +c.restart.at || 0 : 0); }, 0); }
  function NX() { return CUT() > 0; }
  /* La carte « Chèques » est toujours là (Cheikh, 25/12/2026, photo de « Où est l'argent » : « Où est l'argent doit avoir une carte chèques », v984 ; avant, elle attendait le nouveau départ).
     Un chèque reçu depuis ce jour (CHQ0) y attend le dépôt à la banque ; avant le nouveau départ, un chèque plus ancien reste compté dans la banque, comme avant. */
  var CHQ0 = Date.UTC(2026, 11, 25);
  function accL() { return ACC.concat([ACQ]); }
  function isTva(id) { return !!id && AC.list.some(function (c) { return c.id === id && c.tva; }); }
  function isHold(id) { return !!id && AC.list.some(function (c) { return c.id === id && c.holder; }); }
  var GOODS = [];
  var MOVE = { ouverture: 'Solde de départ', apport: 'Apport', retrait: 'Retrait', banque: 'Dépôt en banque', transfert: 'Transfert', ecart: 'Écart de comptage' };
  var per = 'mois';
  /* Chaque société a sa banque (Cheikh, 25/12/2026 : « pour les comptes, CBAO pour Saloum Univers Services Groupe, BOA pour Saloum Automobile », v978 ; avant, tout virement
     allait à la BOA). Un virement ou un chèque reste « bq » jusqu'à push(), qui choisit la banque : celle de la société de la facture quand un client paie (c'est son compte qui est
     écrit dessus), sinon celle du compte d'où l'argent sort ou dans lequel il entre. Saloum Agro et la TVA sont à Saloum Univers Services Groupe, donc CBAO.
     Une banque choisie à la main (dépôt, apport, retrait, comptage, transfert) reste celle qu'on a choisie. */
  function accOf(m) { return m === 'cheque' ? 'chq' : m === 'virement' || m === 'cheque' ? 'bq' : (NAME[m] ? m : 'especes'); }
  function bankOf(acct) { var c = AC.list.filter(function (x) { return x.id === acct; })[0] || {}, h = window.SU_HOLDERS || {}; return c.suns || c.agro || c.tva || c.co === 'SUNUS' || /^(acc-suns|acc-map|acc-tva|old-12)$/.test(acct || '') || Object.keys(h).some(function (k) { return h[k].agro && h[k].acct === acct; }) ? 'cbao' : 'banque'; }
  function coBank(co) { return co === 'SUNUS' ? 'cbao' : co === 'SA' ? 'banque' : ''; }
  function ms(t) { var a = A(); return t ? (typeof t === 'number' ? t : (a.toDate(t) || new Date()).getTime()) : Date.now(); }
  /* L'heure d'un mouvement (Cheikh, 30/12/2026, photo de « Versements Saloum Agro », v1041) : une dépense garde seulement son jour ; elle était rangée à midi, et montrait « 12:00 » : la commission
     d'une vente de 20 h 17 se lisait sous une vente de 16 h. Maintenant : notée le jour même, elle prend l'heure où elle a été enregistrée (vrT), donc elle se range à sa vraie place ; notée un autre
     jour, on écrit seulement la date (quand), jamais une heure inventée. Aucun montant ni aucun solde ne change. */
  function midi(t) { return t % 864e5 === 432e5; }
  function vrT(t, c) { return midi(t) && c && Math.floor(c / 864e5) === Math.floor(t / 864e5) ? c : t; }
  function quand(t) { return new Intl.DateTimeFormat('fr-FR', midi(t) ? { dateStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' }).format(new Date(t)); }
  /* « Dépense quotidienne · … », jamais « Dépense Dépense quotidienne · … ». */
  function depN(l) { return /^d[ée]pense/i.test(l) ? l : 'Dépense ' + l; }

  /* Les comptes de l'entreprise (repris de l'ancien logiciel). Chaque mouvement d'argent va dans un compte :
     celui qu'on a choisi, sinon celui du lieu de la vente, sinon le compte principal. Jamais « sans compte ». */
  /* Les comptes de Saloum Agro (demande du propriétaire, 08/12/2026 : le responsable agro voit tout l'agro et rien d'autre) :
     Saloum Agro, les comptes de versement agro et l'ancien compte MAP. Les règles de la base n'ouvrent que ceux-là au rôle « agro ». */
  var AGRO_ACC = ['acc-map', 'acc-v-cheikh', 'acc-v-elhadji', 'old-12'];
  /* « Avances des clients » (Cheikh, 25/12/2026, v1007) : l'argent qu'un client a donné sans dire pour quoi (js/avances.js). Une case à part, comme la TVA : dans « Où est l'argent », mais pas dans
     l'argent de l'entreprise tant qu'il n'est pas sur une facture. Ce compte n'est pas écrit dans la base : il se calcule seulement avec les avances. Jamais proposé comme compte, jamais transféré. */
  var AVC = { id: 'acc-avc', name: 'Avances des clients', full: 'Argent des clients, pas encore sur une facture', avc: true, order: 900 };
  function withAvc(l) { return l.length && !l.some(function (c) { return c.id === AVC.id; }) ? l.concat([Object.assign({}, AVC)]) : l; }
  var AC = { p: null, list: [] };
  function accounts(force) {
    if (AC.p && !force) return AC.p;
    AC.p = A().db.collection('accounts').get().then(function (q) { var l = []; q.forEach(function (d) { l.push(Object.assign({ id: d.id }, d.data())); }); l.sort(function (x, y) { return (x.order || 0) - (y.order || 0); }); l = withAvc(l); AC.list = l; return l; }).catch(function () { AC.p = null; AC.list = []; return []; });
    return AC.p;
  }
  /* Trois comptes : Saloum Univers Services Groupe, Saloum Auto (le compte principal) et MAP (fruits, légumes, poisson).
     Les anciens comptes sont fermés : on garde leur histoire, mais plus rien de nouveau n'y entre.
     Sans choix du gérant : ce qui vient de l'agro entre dans MAP, tout le reste va dans le compte principal. */
  function openList() { return AC.list.filter(function (c) { return !c.closed; }); }
  /* Comptes de versement (SU_HOLDERS dans config.js) : l'argent qu'une personne a reçu et que Mandiaye n'a pas encore reçu.
     Ils ne sont jamais proposés comme compte ni pris comme compte principal. since : rien d'avant leur création n'y entre. */
  function hold(email) { var h = (window.SU_HOLDERS || {})[String(email || '').toLowerCase()]; if (!h) return null; var c = AC.list.filter(function (x) { return x.id === h.acct; })[0]; return c && !c.closed ? { id: c.id, agro: !!h.agro, atelier: !!h.atelier, since: +c.since || 0, name: c.name } : null; }
  /* LIM : calcul fait sur l'appareil du responsable agro avec seulement les comptes agro (agroLedger) ; tout ce qui irait dans un autre compte est mis de côté ('-'). */
  var LIM = 0;
  function mainAcct() { if (LIM) return '-'; if (NX()) { var tp = AC.list.filter(function (c) { return c.top; })[0]; if (tp) return tp.id; } var o = openList().filter(function (c) { return !c.holder; }), m = o.filter(function (c) { return c.main; })[0] || o[0] || AC.list.filter(function (c) { return c.main; })[0] || AC.list[0]; return m ? m.id : ''; }
  function flagAcct(k, co) { var l = openList().filter(function (c) { return c[k]; }), m = (NX() && l.filter(function (c) { return (c.co || 'SA') === (co === 'SUNUS' ? 'SUNUS' : 'SA'); })[0]) || l[0]; return m ? m.id : ''; }
  function moAcct(co) { return flagAcct('labor', co); }
  /* Le compte de Saloum Automobile : le compte principal jusqu'au nouveau départ, son propre compte ensuite. */
  function saAcct() { if (LIM) return '-'; var m = NX() && AC.list.filter(function (c) { return c.sa; })[0]; return m ? m.id : mainAcct(); }
  /* Compte TVA : la TVA encaissée par Saloum Univers Services Groupe y est mise à part ; elle appartient à l'État jusqu'au paiement au Trésor. */
  function tvaAcct() { return flagAcct('tva'); }
  /* La société qui facture décide du compte : Saloum Univers Services Groupe → son compte, Saloum Auto → le compte principal. */
  function sunsAcct() { var m = openList().filter(function (c) { return c.suns || c.id === 'acc-suns'; })[0]; return m ? m.id : ''; }
  function coAcct(co, act) { if (act === 'agro') return agroAcct() || 'acc-map'; if (co === 'SUNUS') return sunsAcct() || 'acc-suns'; return saAcct() || 'acc-sauto'; }
  function diagAcct(co) { return flagAcct('diag', co); }
  /* Le compte d'où sort (ou dans lequel entre) l'argent d'une activité : Saloum Agro, Saloum Automobile, sinon le compte principal (commun). */
  function actAcct(act) { return act === 'agro' ? (agroAcct() || mainAcct()) : act === 'auto' ? saAcct() : mainAcct(); }
  /* Une ligne de facture : diagnostic et programmation, autre main d'œuvre, ou pièce. */
  function isDiagLine(i) { return i.kind === 'diag' || /^(diagnostic|programmation)$/i.test(String(i.cat || '').trim()) || /diagnos|programm|codage/i.test(String(i.name || '')); }
  function splitOf(s) {
    var p = 0, m = 0, d = 0;
    (s.items || []).forEach(function (i) { var v = Math.round((+i.qty || 0) * (+i.price || 0)); if (!v) return; var lab = i.kind === 'mo' || i.kind === 'diag' || i.unit === 'service'; if (!lab) p += v; else if (isDiagLine(i)) d += v; else m += v; });
    var t = p + m + d; return t > 0 ? { m: m / t, d: d / t } : { m: 0, d: 0 };
  }
  /* Le partage d'une facture : pièces, main d'œuvre, diagnostic, TVA (sur ce que le client paie vraiment, remise comprise). */
  function partsOf(s) { var T = Math.round(+s.total || 0), v = Math.max(0, Math.round(+((s.sub || {}).tva) || 0)), H = T - v, sh = splitOf(s), m = Math.round(H * sh.m), d = Math.round(H * sh.d); return { p: H - m - d, m: m, d: d, v: v, v0: v, T: T }; }
  /* L'argent qu'Ablaye encaisse reste entier dans son compte. Quand il arrive chez Mandiaye (« Transférer » depuis son compte vers une société, ou son versement confirmé), la main d'œuvre,
     le diagnostic et la TVA de ses factures vont tout seuls dans les sous-comptes de la société de chaque facture (Cheikh, 25/12/2026 : « toutes les factures faites sur une entreprise, la main
     d'œuvre et le diagnostic doivent aller à son sous-compte », v986). Ses factures les plus anciennes d'abord. HP : ce qu'il a encaissé, facture par facture ; VW : ses versements confirmés (calc).
     Ce qui est écrit ne change pas : c'est partagé à la lecture. sim : { acct, peer, amt }, pour montrer le partage avant d'enregistrer. */
  var HP = [], VW = [], VP = {};
  function isAtel(id) { var h = window.SU_HOLDERS || {}; return !!id && Object.keys(h).some(function (k) { return h[k].atelier && h[k].acct === id; }); }
  function coOfAcct(id) { var c = AC.list.filter(function (x) { return x.id === id; })[0] || {}; return c.holder || c.labor || c.diag || c.tva || c.agro ? '' : c.sa || id === saAcct() ? 'SA' : c.suns || c.top || id === sunsAcct() ? 'SUNUS' : ''; }
  function partFix(raw, sim) {
    var T = CUT(); if (!NX() || !T) { VP = {}; return sim ? [] : raw; }
    var off = {}, P = {}, W = VW.slice(), Q = HP.map(function (r) { return Object.assign({}, r); }).sort(function (x, y) { return x.t - y.t; });
    raw.forEach(function (f) { if (f.cancelOf) off[f.cancelOf] = off[f.xfer] = 1; });
    raw.forEach(function (f) { if (isAtel(f.accId) && +f.amount < 0 && !(f.xfer && off[f.xfer])) W.push({ x: f.xfer || '', a: f.accId, co: coOfAcct(f.peer), amt: -f.amount, t: +f.at || 0 }); });
    W.sort(function (x, y) { return x.t - y.t; }); if (sim) W.push({ x: 'sim', a: sim.acct, co: coOfAcct(sim.peer), amt: sim.amt, t: Date.now() });
    W.forEach(function (w) {
      var o = {}, left = w.amt, add = function (id, k, v) { if (id && v) { o[id] = o[id] || { id: id, k: k, amt: 0 }; o[id].amt += v; } };
      [1, 0].forEach(function (same) { Q.forEach(function (r) { /* d'abord les factures de la société choisie, puis les autres */
        var co = r.co === 'SUNUS' ? 'SUNUS' : 'SA'; if (!(left > 0) || !(r.x > 0) || r.a !== w.a || r.t > w.t || (co === (w.co || 'SA')) !== !!same) return;
        var k = Math.min(left, r.x), q = k / r.x, m = Math.round(r.m * q), d = Math.round(r.d * q), v = Math.round(r.v * q); r.x -= k; r.m -= m; r.d -= d; r.v -= v; left -= k;
        add(moAcct(co), 'main d\'œuvre de ses factures', m); add(diagAcct(co), 'diagnostic de ses factures', d); add(tvaAcct(), 'TVA de ses factures', v);
      }); });
      if (w.x && w.co) P[w.x] = Object.keys(o).map(function (k) { return o[k]; });
    });
    if (sim) return P.sim || [];
    VP = P;
    return raw.reduce(function (l, f) {
      var p = +f.amount > 0 && +f.at > T && isAtel(f.peer) && coOfAcct(f.accId) && f.xfer && P[f.xfer], rest = +f.amount || 0; if (!p || !p.length) { l.push(f); return l; }
      p.forEach(function (x) { rest -= x.amt; l.push(Object.assign({}, f, { accId: x.id, amount: x.amt, reason: (f.reason || '') + ' · ' + x.k })); });
      if (rest) l.push(Object.assign({}, f, { amount: rest })); return l;
    }, []);
  }
  function partMv(mv) { return mv.reduce(function (l, m) { var p = m.w && VP[m.w], rest = m.amt; if (!p || !p.length) { l.push(m); return l; }
    p.forEach(function (x) { rest -= x.amt; l.push(Object.assign({}, m, { acct: x.id, amt: x.amt, label: m.label + ' · ' + x.k })); }); if (rest) l.push(Object.assign({}, m, { amt: rest })); return l; }, []); }
  function agroAcct() { var m = openList().filter(function (c) { return c.agro; })[0]; return m ? m.id : ''; }
  function acctOf(acct, site, act, amt, src) {
    if (acct && AC.list.some(function (c) { return c.id === acct; })) return acct;
    if (LIM && acct) return '-';
    if (act === 'agro' && (amt > 0 || src === 'retour' || NX()) && agroAcct()) return agroAcct();
    if (src === 'paie-mo' && moAcct('SA')) return moAcct('SA');
    if (NX() && act === 'suns' && src === 'fournisseur') return mainAcct(); /* achat de Saloum Univers Services Groupe (v997) */
    if (NX() && (act === 'auto' || /^(vente|client|boutique|retour|fournisseur|revente)$/.test(src || ''))) return saAcct();
    return mainAcct();
  }
  window.SU_ACCT = {
    parts: function (s) { var q = partsOf(s); return { m: q.m, d: q.d, v: q.v }; }, mv: partMv, bank: function (id, act) { return bankOf(id || actAcct(act)); }, places: placesNow, lastXfer: lastXfer, cut: CUT, load: accounts, of: acctOf, hold: hold, co: coAcct, tva: tvaAcct, tvaBal: tvaBalNow, main: mainAcct,
    /* Le compte d'une entrée d'argent quand personne ne choisit : MAP pour l'agro, Saloum Auto pour le reste. Écrit dans chaque vente. */
    auto: function (act) { return act === 'agro' ? (agroAcct() || 'acc-map') : (openList().length ? saAcct() : 'acc-sauto'); }, name: function (id) { var c = AC.list.filter(function (x) { return x.id === id; })[0]; return c ? c.name : ''; },
    /* Dans une fiche de paiement : le compte est déjà choisi d'après le lieu ; seul le gérant peut le changer. */
    /* how : 'agro' = argent de l'agro qui entre (toujours MAP, pas de choix) ; 'in' = autre argent qui entre (jamais MAP) ; rien = argent qui sort (les trois comptes). */
    /* act : l'activité, pour proposer le bon compte après le nouveau départ (Saloum Agro, Saloum Automobile, sinon le compte principal). 'fac' = paiement d'une facture : le compte est celui de sa société. */
    mount: function (root, site, how, act) {
      var box = root.querySelector('[data-acct]'); if (!box) return;
      /* Seul le gérant décide dans quel compte va l'argent. Pour les autres, le logiciel range tout seul. */
      var me = A(); if (!me.S.manager) { box.innerHTML = ''; return; }
      accounts().then(function () {
        var l = openList().filter(function (c) { return !c.holder && !c.avc; }); if (!l.length || !box.isConnected) return; var a = A();
        if (how === 'agro' && agroAcct()) { var g = l.filter(function (c) { return c.id === agroAcct(); })[0]; box.innerHTML = '<div class="field"><span>Dans quel compte</span><div class="note">' + a.esc(g.name) + ' : l\'argent des fruits, légumes et poissons va toujours dans ce compte.</div></div>'; return; }
        /* Main d'œuvre et Diagnostic se remplissent tout seuls depuis les factures : on ne les propose pas pour de l'argent qui entre. */
        if (how === 'fac' && NX()) { box.innerHTML = '<div class="field"><span>Dans quel compte</span><div class="note">L\'argent va tout seul dans les comptes de la société de chaque facture.</div></div>'; return; }
        if (how === 'in' || how === 'fac') l = l.filter(function (c) { return !c.agro && !c.labor && !c.diag && !c.tva; });
        else l = l.filter(function (c) { return !c.tva; }); /* le compte TVA ne sert qu'à la TVA */
        var xa = NX() && root.querySelector('input[name=xa]'), actN = function () { return (root.querySelector('input[name=xa]:checked') || {}).value || ''; };
        var def = how === 'mo' && moAcct('SA') ? moAcct('SA') : NX() ? actAcct(xa ? actN() : act || '') : mainAcct();
        box.innerHTML = '<label class="field"><span>Dans quel compte</span><select class="input" data-acct-v>' + l.map(function (c) { return '<option value="' + a.esc(c.id) + '"' + (c.id === def ? ' selected' : '') + '>' + a.esc(c.name) + '</option>'; }).join('') + '</select></label>';
        /* Nouvelle dépense : le compte suit l'activité choisie, tant qu'on ne l'a pas changé à la main. */
        if (xa && !root._acW) { root._acW = 1; root.addEventListener('change', function (e) { var sl = root.querySelector('[data-acct-v]'); if (!sl) return; if (e.target === sl) root._acM = 1; else if (e.target.name === 'xa' && !root._acM) sl.value = actAcct(actN()); }); }
      });
    },
    read: function (root) { var v = root.querySelector('[data-acct-v]'); return v ? v.value : ''; }
  };

  /* Gardé dans ownerData/caisse (au plus toutes les 30 secondes, et une fois par heure sans changement) : l'assistant WhatsApp prévient lui aussi « pas assez d'argent en … ». */
  var KP = { t: 0, s: '' };
  function keepPlaces(o) { var a = A(), s = JSON.stringify(o), d = Date.now() - KP.t; if (!a.S.manager || d < 3e4 || (s === KP.s && d < 36e5)) return; KP.t = Date.now(); KP.s = s; try { a.db.collection('ownerData').doc('caisse').set({ places: o, at: Date.now(), by: a.S.email }, { merge: true }).catch(function () {}); } catch (e) {} }
  /* L'argent à chaque endroit maintenant, avec le même calcul que « Où est l'argent » (v987, js/verifie.js : « pas assez d'argent en espèces »). Gérant seulement, après les vrais soldes ; sinon rien. */
  function placesNow() {
    var a = A(); if (!a.S.manager) return Promise.resolve(null);
    return Promise.all([accounts(), a.db.collection('accountFixes').get()]).then(function (r) {
      var T = CUT(), tp = AC.list.filter(function (c) { return c.top && c.restart; })[0]; if (!T || !tp) return null;
      return load().then(function (mv) {
        var o = {}; accL().forEach(function (c) { o[c[0]] = +((tp.restart.places || {})[c[0]]) || 0; });
        partMv(mv).forEach(function (m) { if (!isHold(m.acct) && !isTva(m.acct)) o[m.acc] = (o[m.acc] || 0) + m.amt; });
        var raw = []; r[1].forEach(function (d) { raw.push(d.data()); });
        partFix(raw).forEach(function (f) { if (!(+f.at > T) || !f.xfer || isHold(f.accId) || !(isHold(f.peer) || isTva(f.peer)) || isTva(f.accId)) return; /* isTva(f.peer) : la TVA des achats qui revient à l'entreprise (v997) */ var k = NAME[f.mode] && f.mode !== 'virement' ? f.mode : 'especes'; o[k] = (o[k] || 0) + (+f.amount || 0); });
        Object.keys(o).forEach(function (k) { o[k] = Math.round(o[k]); }); keepPlaces(o); return o;
      });
    });
  }
  /* L'argent de la TVA mis de côté : le solde du compte TVA, le même que sa case (page « TVA à verser », v996). Seulement après les vrais soldes ; sinon rien. */
  function tvaBalNow() {
    return accounts().then(function () {
      var id = tvaAcct(), c = AC.list.filter(function (x) { return x.id === id; })[0], T = CUT(); if (!T || !c) return null;
      return Promise.all([load(), A().db.collection('accountFixes').where('accId', '==', id).get()]).then(function (r) {
        var b = c.restart ? +c.restart.bal || 0 : 0; r[1].forEach(function (d) { var f = d.data(); if (+f.at > T) b += +f.amount || 0; });
        b = Math.round(partMv(r[0]).reduce(function (t, m) { return t + (m.acct === id ? m.amt : 0); }, b));
        if (A().S.manager && b !== KP.tva) { KP.tva = b; try { A().db.collection('ownerData').doc('caisse').set({ tva: b, tvaAt: Date.now() }, { merge: true }).catch(function () {}); } catch (e) {} } /* gardé pour l'assistant WhatsApp (versement au Trésor, v997) */
        return b;
      });
    });
  }
  /* La même somme est-elle déjà sortie de ce compte par « Transférer » ces 3 derniers jours ? Rend le moment, sinon 0. Un transfert annulé ne compte pas. */
  function lastXfer(id, amt) {
    if (!id || !A().S.manager) return Promise.resolve(0);
    return A().db.collection('accountFixes').where('accId', '==', id).get().then(function (q) { var l = [], off = {}, t = 0; q.forEach(function (d) { l.push(d.data()); }); l.forEach(function (f) { if (f.cancelOf) off[f.cancelOf] = off[f.xfer] = 1; }); l.forEach(function (f) { if (f.xfer && !off[f.xfer] && Math.round(+f.amount) === -amt && Date.now() - (+f.at || 0) < 3 * 864e5) t = Math.max(t, +f.at); }); return t; });
  }

  /* Tous les mouvements d'argent, calculés depuis les données du logiciel. */
  /* Le détail d'un versement agro (demande du propriétaire, 08/12/2026 : « par qui, quand et comment ») : moyen, jour et heure de l'envoi,
     confirmation de Mandiaye, mention (référence Wave…) et reçu joint. */
  function vDet(x, mo) {
    var d = function (t) { return t ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t)) : ''; };
    return [NAME[mo] || mo, 'envoyé le ' + d(ms(x.at)), x.doneAt ? 'reçu par ' + (x.doneByName || 'Mandiaye') + ' le ' + d(+x.doneAt) : '', x.text || '', (x.files || []).length ? 'reçu joint' : ''].filter(Boolean).join(' · ');
  }
  /* lim (liste des comptes agro) : le même calcul, sur l'appareil du responsable agro, avec seulement ce qu'il peut lire (ventes, paiements et dépenses de l'agro). */
  function load(lim) {
    var a = A(), db = a.db, get = function (q) { return q.get().then(function (r) { var l = []; r.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l; }).catch(function () { return []; }); }, P0 = Promise.resolve([]);
    if (lim) return Promise.all([get(db.collection('sales').where('act', '==', 'agro')), get(db.collection('payments').where('act', '==', 'agro')), P0, P0, P0, Promise.all([get(db.collection('expenses').where('act', '==', 'agro')), get(db.collection('expenses').where('act', '==', 'suns'))]).then(function (e) { return e[0].concat(e[1]); }), P0, null, null, null, null, P0]).then(function (r) {
      var keep = AC.list, keepG = GOODS; AC.list = lim; LIM = 1;
      var K = {}; r[0].forEach(function (x) { K['s:' + x.id] = 1; }); r[1].forEach(function (x) { K['p:' + x.id] = 1; }); r[5].forEach(function (x) { K['e:' + x.id] = 1; });
      try { var out = calc(r); out.keys = K; return out; } finally { AC.list = keep; GOODS = keepG; LIM = 0; }
    });
    return accounts().then(function () { return Promise.all([get(db.collection('sales').where('day', '>=', '2020-01-01')), get(db.collection('payments')), get(db.collection('orders').where('status', '==', 'payee')), get(db.collection('returns')), get(db.collection('supplierPayments')), get(db.collection('expenses')), get(db.collection('cashMoves')), window.SU_CORP ? window.SU_CORP.load() : null, window.SU_PAY ? window.SU_PAY.load() : null, window.SU_RESALE ? window.SU_RESALE.load() : null, window.SU_LOANS ? window.SU_LOANS.load() : null, get(db.collection('echanges').where('k', '==', 'argent'))]).then(calc); });
  }
  function calc(r) {
      if (!LIM) { HP = []; VW = []; DEP = r[6]; }
      var a = A(), mv = [], nx = NX(), T = CUT(), cur = { acct: '', site: '', act: '' }, oldChq = function (t) { return !nx && (cur.r || cur.c || t) < CHQ0; }, push = function (t, acc, amt, label, src) { t = vrT(t, cur.c); var ac = acctOf(cur.acct, cur.site, cur.act, amt, src); if (acc === 'chq' && oldChq(t)) acc = 'bq'; /* chq : un chèque reçu attend dans « Chèques » ; un chèque que nous faisons sort de la banque */ if (acc === 'chq') acc = amt > 0 || src === 'client' ? 'cheque' : 'bq'; if (amt) mv.push({ r: cur.r || cur.c || 0, /* r : quand la pièce a été enregistrée (nouveau départ) */ t: t, acc: acc === 'bq' ? (cur.bk || bankOf(ac)) : acc, amt: amt, label: label, src: src, acct: ac, by: cur.by, c: cur.c || 0, c0: cur.c0 || 0, sid: cur.sid || '', k: cur.k || '', v: cur.v || '' }); }, at = function (x) { cur = { by: (x && (x.byName || x.by)) || '', acct: (x && x.acct) || '', site: (x && x.site) || '', act: (x && (x.act || (x.items && window.SU_ACT_OF ? window.SU_ACT_OF(x.items) : ''))) || '', c: x && (x.at || x.createdAt) ? ms(x.at || x.createdAt) : 0 }; /* c : quand la pièce a été enregistrée (agroLedger) */
        /* Vente agro faite par une personne qui a un compte de versement : l'argent est chez elle, donc dans son compte, jusqu'au versement à Mandiaye. */
        var h = x && hold(x.by); if (h && h.agro && cur.act === 'agro' && ms(x.at || x.createdAt) >= h.since) cur.acct = h.id;
        /* Atelier (Ablaye, 07/12/2026) : l'argent des factures et paiements qu'il encaisse lui-même est chez lui, donc dans son compte, jusqu'au versement à Mandiaye. */
        if (h && h.atelier && (x.saleId || x.items) && ms(x.at || x.createdAt) >= h.since) cur.acct = h.id; };
      /* L'argent d'une facture est partagé tout seul : la main d'œuvre dans son compte, le diagnostic et la programmation dans le leur,
         le reste (pièces) dans le compte de la vente. Si le client paie en plusieurs fois : on remplit d'abord les pièces, ensuite le diagnostic, et la main d'œuvre en dernier. */
      var Q = {}, pushParts = function (t, acc, amt, label, src, am, ad, av) {
        /* Argent encore chez une personne (compte de versement) : tout reste dans son compte ; on ne le partage pas. */
        var keep = cur.acct; if (acc === 'chq' && oldChq(t)) acc = 'bq'; if (acc === 'bq' && !cur.bk) cur.bk = bankOf(acctOf(cur.acct, cur.site, cur.act, amt, src)); /* une seule banque pour tout le paiement, même partagé (main d'œuvre, TVA) */ if (AC.list.some(function (c) { return c.id === keep && c.holder; })) { if (!LIM && amt > 0 && isAtel(keep)) HP.push({ a: keep, t: t, co: cur.co || '', x: amt, m: cur.sid ? 0 : am || 0, d: cur.sid ? 0 : ad || 0, v: cur.sid ? 0 : av || 0 }); am = ad = av = 0; }
        am = moAcct(cur.co) ? am : 0; ad = diagAcct(cur.co) ? ad : 0; av = tvaAcct() ? (av || 0) : 0;
        push(t, acc, amt - am - ad - av, label, src);
        if (av) { cur.acct = tvaAcct(); push(t, acc, av, label + ' · TVA', src); }
        if (am) { cur.acct = moAcct(cur.co); push(t, acc, am, label + ' · main d\'œuvre', src); }
        if (ad) { cur.acct = diagAcct(cur.co); push(t, acc, ad, label + ' · diagnostic et programmation', src); }
        cur.acct = keep;
      };
      /* Après le nouveau départ, l'argent d'une facture va dans les comptes de sa société (sauf s'il est encore chez une personne). */
      var byCo = function (co) { cur.co = co || ''; if (!nx || isHold(cur.acct)) return; if (cur.act === 'agro') { if (agroAcct()) cur.acct = agroAcct(); } else if (co === 'SUNUS' || co === 'SA') cur.acct = coAcct(co, cur.act); };
      /* TVA d'une vente Saloum Univers Services Groupe : elle part dans le compte TVA ; le reste (hors TVA) se partage comme avant. */
      r[0].forEach(function (s) { Q[s.id] = partsOf(s); });
      /* Échange (véhicule, terrain…) : ce n'est pas de l'argent, il ne va dans aucune caisse. On le montre à part : « Biens reçus en échange ». */
      GOODS = [];
      r[0].forEach(function (s) { var off = s.status === 'annulee'; if (s.legacy || s.pay === 'credit' || s.offline) return; if (s.pay === 'echange') { if (off) return; GOODS.push({ t: ms(s.at), amt: Math.round(+s.total || 0), label: 'Vente ' + (s.no || '') + ((s.client || {}).name ? ' · ' + s.client.name : ''), d: '' }); return; } at(s); byCo(s.company); cur.bk = coBank(s.company); cur.k = 's:' + s.id; if (off) cur.sid = s.id; var q = Q[s.id] || { m: 0, d: 0, v: 0 }; pushParts(ms(s.at), accOf(s.pay), s.total || 0, 'Vente ' + (s.no || ''), 'vente', q.m, q.d, q.v); });
      /* Facture annulée (avec son motif) : son argent ne compte plus, comme une vente payée comptant qu'on annule (demande du propriétaire, 13/12/2026).
         Mais la trace reste dans le détail du compte (demande du propriétaire, 19/12/2026 : « quand on annule une facture, la trace doit rester sur les détails
         du compte avec le motif de l'annulation », v888) : la vente et ses paiements restent à leur date, et le jour de l'annulation une ligne
         « Facture annulée (motif) » rend le même montant dans le même compte. Le solde est le même qu'avant ; seul le détail montre ce qui s'est passé. */
      var XS = {}, CO = {}, CS = {}, CV = {}; r[0].forEach(function (s) { if (s.status === 'annulee') XS[s.id] = s; CO[s.id] = coBank(s.company); CS[s.id] = s; });
      /* Facture d'avant le nouveau départ modifiée après : le supplément payé entre ce jour-là ; et une facture payée qui passe « à crédit » a un paiement écrit ce jour-là pour de l'argent déjà compté (CV). */
      if (T) r[0].forEach(function (s) { if (s.legacy || s.offline || ms(s.at) > T) return; (s.edits || []).forEach(function (e) {
        var b = (e && e.before) || {}, f = (e && e.after) || {}; if (!(e && +e.at > T)) return;
        if (b.pay && b.pay !== 'credit' && f.pay === 'credit') { CV[s.id] = +e.at; return; }
        if (s.status === 'annulee' || !b.pay || b.pay === 'credit' || f.pay === 'credit' || b.pay === 'echange' || f.pay === 'echange') return; var d = Math.round(+f.total || 0) - Math.round(+b.total || 0); if (!d) return;
        at(s); byCo(s.company); cur.r = +e.at; cur.bk = coBank(s.company); cur.k = 's:' + s.id; var X = b.x && f.x ? [f.x.m - b.x.m, f.x.d - b.x.d, f.x.v - b.x.v] : (function (q) { var k = q.T ? d / q.T : 0; return [Math.round(q.m * k), Math.round(q.d * k), Math.round(q.v * k)]; })(partsOf(s)); /* le supplément suit la même règle : main d'œuvre, diagnostic et TVA dans leurs comptes (v986) */ pushParts(+e.at, accOf(f.pay), d, 'Facture ' + (s.no || '') + ' modifiée', 'vente', X[0], X[1], X[2]); }); });
      r[1].slice().sort(function (x, y) { return ms(x.at) - ms(y.at); }).forEach(function (p) {
        if (p.mode === 'avoir') return; /* avoir du client (retour) dépensé sur une autre facture : pas de l'argent, il ne passe par aucun compte (v934) */
        if (p.mode === 'echange') { if (p.saleId && XS[p.saleId]) return; GOODS.push({ t: ms(p.at), amt: Math.round(+p.amount || 0), label: (p.clientName || '') + (p.saleNo ? ' · ' + p.saleNo : ''), d: p.detail || '' }); return; }
        /* Avance d'un client (v1007) : reçue, utilisée ou rendue, toujours dans « Avances des clients », au moyen où l'argent est vraiment. Utilisée : la même somme sort d'ici et entre dans les comptes
           de la facture (avcIn, juste dessous). Notée par erreur : elle ressort le jour de l'annulation. */
        if (p.avc || p.avcOf) {
          at(p); cur.acct = AVC.id; cur.act = ''; cur.bk = p.bank || 'banque'; cur.k = 'p:' + p.id; if (p.toSale && XS[p.toSale]) cur.sid = p.toSale; var n0 = mv.length, rA = !!p.rendA;
          push(ms(p.at), accOf(p.mode), Math.round(+p.amount || 0), (p.avc ? 'Avance de ' : rA ? 'Avance rendue à ' : p.toBien && +p.amount > 0 ? 'Avance revenue, vente annulée · ' : 'Avance utilisée · ') + (p.clientName || 'client') + (p.toSaleNo ? ' · ' + p.toSaleNo : p.toBienNo ? ' · ' + p.toBienNo : ''), rA ? 'retour' : 'client');
          if (p.off) mv.slice(n0).forEach(function (m) { var tO = Math.max(+p.offAt || m.t, m.t); mv.push({ r: tO, t: tO, acc: m.acc, amt: -m.amt, label: 'Avance annulée' + (p.offWhy ? ' (' + p.offWhy + ')' : '') + ' · ' + m.label, src: 'annul', acct: m.acct, by: p.offByName || '', c: tO, c0: 0, k: m.k, of: m }); m.label += ' · annulée ensuite'; });
          return;
        }
        at(p); if (p.avcIn) cur.acct = ''; /* l'argent est chez nous, jamais dans le compte de la personne qui a touché « Utiliser » */ if (p.saleId && CS[p.saleId]) { if (nx && !cur.act) cur.act = CS[p.saleId].act || ''; byCo(CS[p.saleId].company); if (CV[p.saleId] && Math.abs(ms(p.at) - CV[p.saleId]) < 12e4) cur.r = 1; } cur.bk = (p.avcIn && p.bank) || CO[p.saleId] || ''; cur.k = 'p:' + p.id; if (p.saleId && XS[p.saleId]) cur.sid = p.saleId;
        /* L'avoir rendu en argent (v995) : comme un remboursement confirmé en espèces, Wave… ; une main d'œuvre rendue sort de son compte. Au jour où l'argent a été rendu : un jour d'avant les vrais soldes ne change rien. */
        if (p.rend) { var its = []; r[3].forEach(function (x) { if (x.saleId === p.saleId && x.refundMode === 'avoir' && x.st !== 'attente' && x.st !== 'annule') its = its.concat(x.items || []); }); var R0 = Math.round(+p.amount || 0), z = nx ? splitOf({ items: its }) : { m: 0, d: 0 };
          return pushParts(ms(p.at), accOf(p.mode), R0, 'Argent rendu au client ' + (p.clientName || '') + (p.saleNo ? ' · retour sur ' + p.saleNo : ''), 'retour', Math.round(R0 * z.m), Math.round(R0 * z.d), 0); }
        var amt = Math.round(+p.amount || 0), q = Q[p.saleId], am = 0, ad = 0, av = 0;
        /* Paiement d'une vente Saloum Univers Services Groupe : la part de TVA (au prorata) va au compte TVA ; le reste : pièces, diagnostic, main d'œuvre. */
        if (q && amt > 0 && q.v > 0) { av = Math.min(q.v, Math.round(amt * q.v0 / (q.T || amt))); q.v -= av; amt -= av; }
        if (q && amt > 0) { var ap = Math.min(amt, q.p), rest = amt - ap; q.p -= ap; ad = Math.min(rest, q.d); q.d -= ad; rest -= ad; am = Math.min(rest, q.m); q.m -= am; }
        pushParts(ms(p.at), accOf(p.mode), p.amount || 0, 'Paiement client ' + (p.clientName || '') + (p.saleNo ? ' · ' + p.saleNo : ''), 'client', am, ad, av);
      });
      Object.keys(XS).forEach(function (id) {
        var s = XS[id], h = (s.history || []).filter(function (x) { return x && x.st === 'annulee'; }).pop(), t = +s.cancelAt || (h && +h.at) || (s.updatedAt && ms(s.updatedAt)) || ms(s.at), who = s.cancelByName || s.cancelBy || (h && h.by) || '';
        mv.filter(function (m) { return m.sid === id; }).forEach(function (m) {
          mv.push({ t: Math.max(t, m.t), acc: m.acc, amt: -m.amt, label: 'Facture annulée' + (s.cancelReason ? ' (' + s.cancelReason + ')' : '') + ' · ' + m.label, src: 'annul', acct: m.acct, by: who, c: Math.max(t, m.t), c0: 0, k: m.k, of: m });
          m.label += ' · annulée ensuite';
        });
      });
      r[2].forEach(function (o) { if (!o.paidWith) return; at(o); byCo(o.company); if (o.paidAt) cur.r = ms(o.paidAt); cur.bk = coBank(o.company); push(o.paidAt || o.createdAt, accOf(o.paidWith), o.paidAmount || o.total || 0, 'Commande ' + (o.no || '') + ' · ' + (o.name || ''), 'boutique'); });
      r[3].forEach(function (x) { if (!x.refundMode || x.refundMode === 'avoir') return; at(x); if (x.okAt) cur.r = ms(x.okAt); if (CS[x.saleId]) { if (nx && !cur.act) cur.act = CS[x.saleId].act || ''; byCo(CS[x.saleId].company); } cur.bk = CO[x.saleId] || ''; var A0 = Math.round(+x.amount || 0), rs = nx ? splitOf({ items: x.items }) : { m: 0, d: 0 }; /* une main d'œuvre remboursée sort de son compte (v986) */ pushParts(ms(x.okAt || x.at), accOf(x.refundMode), -A0, 'Remboursement retour ' + (x.saleNo || ''), 'retour', -Math.round(A0 * rs.m), -Math.round(A0 * rs.d), 0); });
      r[4].forEach(function (p) { at(p); push(ms(p.at), accOf(p.mode), -(p.amount || 0), 'Paiement fournisseur ' + (p.supplierName || '') + ' · ' + (p.purchaseNo || ''), 'fournisseur'); });
      /* Dépense annulée (v888, même règle que les factures) : la dépense reste à sa date, et le jour de l'annulation une ligne « Dépense annulée (motif) »
         rend l'argent dans le compte d'où elle était sortie. Le solde ne change pas ; le détail garde la trace. */
      r[5].forEach(function (x) { if (x.legacy) return; var undo = x.status === 'annulee'; at(x); /* Toute dépense notée par Cheikh ou Elhadji sort de Versements Saloum Agro (son sous-compte), quelle que soit l'activité (demande du propriétaire, 08/12/2026). */ var hx = hold(x.by); if (hx && hx.agro && !x.feeOf && (!x.service || x.svlie) && ms(x.at || x.createdAt) >= hx.since) cur.acct = hx.id; if (x.feeAt) cur.r = +x.feeAt; /* frais ajoutés plus tard : ils suivent leur paiement, d'avant ou d'après les vrais soldes (v1002) ; service : l'ouvrier extérieur et les frais d'un service sortent des comptes de la société du service (v989) ; une dépense notée avant et seulement reliée reste dans son compte (v991) ; feeOf : les frais du paiement d'un client sortent du compte où est entré ce paiement, écrit par le relais (v1002) */ cur.k = 'e:' + x.id; var d = vrT(x.date ? new Date(x.date + 'T12:00:00').getTime() : ms(x.at), cur.c), n0 = mv.length, lab = (((window.SU_PURCH || {}).EXP || {})[x.cat] || x.cat || '') + (x.note ? ' · ' + x.note : '');
        push(d, accOf(x.mode), -(x.amount || 0), depN(lab) + (undo ? ' · annulée ensuite' : ''), 'depense');
        var m = mv[n0]; if (!undo || !m) return; var tc = +x.cancelAt || (x.updatedAt && ms(x.updatedAt)) || d; /* jour d'annulation inconnu (avant la v835) : à la date de la dépense, jamais « maintenant » (v981) */ tc = Math.max(tc, d);
        mv.push({ t: tc, acc: m.acc, amt: -m.amt, label: 'Dépense annulée' + (x.cancelReason ? ' (' + x.cancelReason + ')' : '') + ' · ' + lab, src: 'depense', acct: m.acct, by: x.cancelByName || x.cancelBy || '', c: tc, c0: 0, sid: '', k: m.k, of: m }); });
      r[6].forEach(function (m) {
        at(m); var t = ms(m.at), lab = (MOVE[m.type] || m.type) + (m.note ? ' · ' + m.note : '');
        if (m.type === 'retrait') push(t, m.acc, -m.amount, lab, 'main');
        else if (m.type === 'banque') { /* l'argent change d'endroit (v1035) : la même somme sort d'un côté et entre de l'autre, dans le même compte ; dep : le mouvement, pour le montrer une seule fois et l'annuler */
          var dl = depLab(m), n1 = mv.length; push(t, m.acc, -m.amount, dl, 'dep'); push(t, depTo(m), m.amount, dl, 'dep'); for (; n1 < mv.length; n1++) mv[n1].dep = m.id; }
        else if (m.type === 'transfert') { push(t, m.acc, -m.amount, lab + ' vers ' + NAME[m.to], 'main'); push(t, m.to, m.amount, lab + ' depuis ' + NAME[m.acc], 'main'); }
        /* Écart de comptage : il manque de l'argent (on retire) ou il y en a en trop (on ajoute). */
        else if (m.type === 'tva') { cur.acct = tvaAcct() || cur.acct; push(t, m.acc === 'banque' ? 'cbao' : m.acc, -m.amount, /* la TVA est à Saloum Univers Services Groupe : sa banque est la CBAO */ 'Versement au Trésor' + (m.month ? ' · TVA ' + m.month.slice(5) + '/' + m.month.slice(0, 4) : '') + (m.receipt ? ' · quittance ' + m.receipt : ''), 'tva'); }
        else if (m.type === 'ecart') push(t, m.acc, m.sens === 'moins' ? -Math.abs(m.amount) : m.sens === 'plus' ? Math.abs(m.amount) : m.amount, (m.sens === 'moins' ? 'Écart de comptage : il manquait de l\'argent' : m.sens === 'plus' ? 'Écart de comptage : il y avait de l\'argent en trop' : MOVE.ecart) + (m.note ? ' · ' + m.note : ''), 'ecart');
        else push(t, m.acc, m.amount, lab, 'main');
      });
      if (r[7]) window.SU_CORP.cash(r[7]).forEach(function (m) { if (m.mode === 'echange') { GOODS.push({ t: m.t, amt: m.amt, label: m.label, d: m.d || '' }); return; } /* vendu en échange (v1036) : pas de l'argent */ at(m); if (m.bank) cur.bk = m.bank; /* payé avec l'avance du client : l'argent reste dans la banque où il est (v1036) */ push(m.t, accOf(m.mode), m.amt, m.label, 'entreprise'); });
      if (r[8]) window.SU_PAY.cash(r[8]).forEach(function (m) { at(m); push(m.t, accOf(m.mode), m.amt, m.label, m.labor ? 'paie-mo' : 'paie'); });
      if (r[9]) window.SU_RESALE.cash(r[9]).forEach(function (m) { if (m.mode === 'echange') { GOODS.push({ t: m.t, amt: m.amt, label: m.label, d: m.d || '' }); return; } at(m); if (m.bank) cur.bk = m.bank; push(m.t, accOf(m.mode), m.amt, m.label, 'revente'); });
      /* Emprunts à la banque et prêts aux personnes (prets.js) : l'argent entre ou sort du compte choisi. */
      if (r[10]) window.SU_LOANS.cash(r[10]).forEach(function (m) { at(m); push(m.t, accOf(m.mode), m.amt, m.label, 'pret'); });
      /* Comptes de versement : « J'ai reçu de l'argent » (Ablaye) entre dans son compte ; « J'ai versé à Mandiaye » (agro) attend.
         Quand Mandiaye confirme, le virement se fait tout seul : l'argent sort du compte de la personne et va au bon compte
         (Saloum Agro pour un versement agro ; pour Ablaye, le paiement enregistré sur la facture le met dans le compte de la facture). Refusé : rien ne bouge. */
      (r[11] || []).forEach(function (x) {
        var h = hold(x.by), t0 = ms(x.at), amt = Math.round(+x.amount || 0), got = Math.round(+x.paidAmount || 0) || amt, mo = accOf(x.pay), c = x.client || {}; if (mo === 'chq') mo = !nx && t0 < CHQ0 ? 'bq' : 'cheque'; if (h && mo === 'bq') mo = bankOf(h.id);
        var ann = x.status === 'annule' && x.vers && x.wasOk; /* versement confirmé puis annulé (v976) : la trace reste, le jour de l'annulation rend le même montant */
        if (!h || !amt || t0 < h.since || (x.status !== 'ouvert' && x.status !== 'confirme' && !ann)) return;
        var t1 = +x.doneAt || t0, lab = x.vers ? 'Versement à Mandiaye' : 'Argent reçu de ' + (c.name || 'un client') + (x.saleNo ? ' · ' + x.saleNo : '');
        if (!x.vers) { cur = { by: x.byName || '', acct: h.id }; push(t0, mo, amt, lab + (x.status === 'ouvert' ? ' · en attente de Mandiaye' : ''), 'versement'); }
        if (x.status !== 'confirme' && !ann) return; if (ann) lab += ' · annulé ensuite';
        cur = { by: x.doneByName || '', acct: h.id, v: x.vers ? x.id : '' }; /* v : le versement, pour l'annuler depuis sa ligne (v977) */ var dest = h.agro ? (agroAcct() || 'acc-map') : saAcct();
        push(t1, mo, -got, lab + (x.vers ? ' · ' + vDet(x, mo) : '') + ' · virement automatique vers ' + (x.vers ? (SU_ACCT.name(dest) || (h.agro ? 'Saloum Agro' : 'le compte principal')) : 'le compte de la facture'), 'versement');
        if (x.vers) { cur = { by: x.doneByName || '', acct: dest }; push(t1, mo, got, 'Versement de ' + (x.byName || '') + (ann ? ' · annulé ensuite' : '') + ' · ' + vDet(x, mo) + ' · virement automatique depuis ' + h.name, 'versement'); if (h.atelier && !ann && !LIM && mv.length) { mv[mv.length - 1].w = 'v:' + x.id; VW.push({ x: 'v:' + x.id, a: h.id, co: 'SA', amt: got, t: t1 }); } }
        if (ann) { var t2 = +x.cancelAt || t1, wy = 'Versement annulé' + (x.cancelReason ? ' (' + x.cancelReason + ')' : '') + ' · '; cur = { by: x.cancelByName || '', acct: h.id }; push(t2, mo, got, wy + 'l\'argent revient de ' + (SU_ACCT.name(dest) || 'Saloum Agro'), 'versement'); cur = { by: x.cancelByName || '', acct: dest }; push(t2, mo, -got, wy + 'rendu à ' + (x.byName || ''), 'versement'); }
      });
      mv.sort(function (x, y) { return y.t - x.t; }); if (!T) return mv;
      /* Le nouveau départ : seulement ce qui a été enregistré après le comptage. of : une annulation suit la pièce qu'elle annule. Les comptes de versement gardent tout. */
      var D0 = Math.floor(T / 864e5) * 864e5, aft = function (m) { m = m.of || m; return m.t >= D0 && (m.r ? m.r > T : m.t > T); };
      return mv.filter(function (m) { return isHold(m.acct) || aft(m); });
  }

  /* Comptes de Saloum Agro pour le responsable agro (demande du propriétaire, 08/12/2026 : il voit tout l'agro et rien d'autre).
     Il ne peut pas lire toutes les données : une personne qui voit tout (gérant, propriétaires, comptable, chef d'entreprise) calcule les comptes agro
     exactement comme « Comptes de caisse » (même calcul, mêmes montants) et range le résultat dans agroView/ledger : solde et chaque mouvement
     de Saloum Agro, des comptes de versement agro et de l'ancien MAP. Rafraîchi à l'ouverture de Comptes de caisse, de la page Saloum Agro et du tableau de bord (au plus toutes les 20 minutes). */
  function agroSnap(mvIn, force) {
    var a = A(), db = a.db;
    if (!(a.S.owner || a.can(['comptable']))) return Promise.resolve(null);
    var last = 0; try { last = +localStorage.getItem('su_agro_snap') || 0; } catch (e) {}
    if (!force && !mvIn && Date.now() - last < 20 * 60e3) return Promise.resolve(null);
    try { localStorage.setItem('su_agro_snap', String(Date.now())); } catch (e) {}
    return Promise.all([mvIn ? Promise.resolve(mvIn) : load(), accounts(true), db.collection('accountFixes').get().then(function (q) { var l = []; q.forEach(function (d) { l.push(d.data()); }); return l; })]).then(function (r) {
      var mv = r[0] || [], fixes = r[2];
      var accs = AC.list.filter(function (c) { return AGRO_ACC.indexOf(c.id) >= 0; }).map(function (c) {
        var T = CUT(), nw = T && !c.holder, base = nw ? (c.restart ? +c.restart.bal || 0 : 0) : (+c.opening || 0) + (c.adjust && c.adjust.on ? (+c.adjust.amount || 0) : 0) + (c.startAdjust ? (+c.startAdjust.amount || 0) : 0);
        var M = mv.filter(function (m) { return m.acct === c.id; }).map(function (m) { var o = { t: m.t, amt: Math.round(m.amt), label: String(m.label || '').slice(0, 160), by: String(m.by || '').slice(0, 60), acc: m.acc || '', src: m.src || '' }; if (m.k) o.k = m.k; if (m.v) o.v = m.v; return o; });
        fixes.filter(function (f) { return f.accId === c.id && !(nw && !(+f.at > T)); }).forEach(function (f) { M.push({ t: +f.at || 0, amt: Math.round(+f.amount || 0), label: ((f.xfer ? 'Transfert' + (f.amount < 0 ? ' vers ' : ' depuis ') + (f.peerName || '') : 'Correction du solde') + (f.reason ? ' · ' + f.reason : '')).slice(0, 160), by: String(f.byName || '').slice(0, 60), acc: f.mode || '', src: 'fix' }); });
        if (base) M.push({ t: 0, amt: Math.round(base), label: 'Solde de départ', by: '', acc: '', src: 'base' });
        M.sort(function (x, y) { return y.t - x.t; });
        return { id: c.id, name: c.name || c.id, closed: !!c.closed, holder: !!c.holder, agro: !!c.agro, bal: Math.round(M.reduce(function (t, m) { return t + m.amt; }, 0)), moves: M.slice(0, 1500), cut: M.length > 1500 ? M[1499].t : 0, restart: c.restart ? { at: +c.restart.at || 0, bal: +c.restart.bal || 0 } : null };
      });
      /* Rangé en arrière-plan : la page n'attend pas l'enregistrement. */
      db.collection('agroView').doc('ledger').set({ at: Date.now(), by: a.S.email, byName: a.myName(), accs: accs, kv: 1 }).catch(function () {});
      return accs;
    }).catch(function () { return null; });
  }
  /* Comptes agro à jour pour le responsable agro (le propriétaire, 16/12/2026 : « pourquoi il ne prend pas en compte les dépenses enregistrées », v834) :
     agroView/ledger n'est recalculé que quand le gérant (ou un compte qui voit tout) ouvre le logiciel ; les dépenses notées par Elhadji à 16 h 27, 16 h 28
     et 17 h 05 manquaient au calcul de 16 h 23. Maintenant l'appareil du responsable agro ajoute tout de suite, avec le même calcul (load(lim)), ce qu'il peut lire
     et qui a été enregistré après ce calcul (c > at) : ventes, paiements et dépenses de l'agro. Le reste (achats payés, versements confirmés…) arrive au calcul suivant. */
  function agroLedger() {
    var a = A(), db = a.db;
    return db.collection('agroView').doc('ledger').get().then(function (d) {
      var D = d.exists ? d.data() : null; if (!D || !(D.accs || []).length || !D.at) return D;
      return Promise.all(AGRO_ACC.map(function (id) { return db.collection('accounts').doc(id).get().then(function (x) { return x.exists ? Object.assign({ id: x.id }, x.data()) : null; }, function () { return null; }); })).then(function (L) {
        /* Une fiche de compte illisible sur cet appareil : on prend ce que le dernier calcul en dit (nom, sous-compte, agro), pour que le calcul tout de suite marche quand même (v836). */
        L = AGRO_ACC.map(function (id, i) { return L[i] || D.accs.filter(function (c) { return c.id === id; }).map(function (c) { return { id: c.id, name: c.name, holder: c.holder || '', agro: !!c.agro, closed: !!c.closed, restart: c.restart || null }; })[0] || null; }).filter(Boolean); if (!L.length) return D;
        return load(L).then(function (mv) {
          var by = {}, n = 0; D.accs.forEach(function (c) { by[c.id] = c; });
          /* Tout se met à jour tout de suite (le propriétaire, 19/12/2026 : « après la modification, la mise à jour doit être appliquée partout où la modification
             les concerne », v892) : chaque mouvement du calcul porte la pièce d'où il vient (k : vente, paiement ou dépense). Pour chaque pièce que cet appareil peut
             lire, les lignes du dernier calcul sont remplacées par le même calcul refait ici : une pièce nouvelle, modifiée (montant, date, compte) ou annulée
             compte tout de suite, sans attendre le calcul suivant. Les pièces qu'il ne peut pas lire (achats, salaires, transferts…) gardent la ligne du dernier calcul. */
          if (D.kv && mv.keys) {
            var K = mv.keys, sig = function (m) { return m.k + '|' + Math.round(+m.amt || 0) + '|' + Math.floor(m.t / 864e5); }; /* même pièce, même montant, même jour : pas un mouvement nouveau, même si son heure ou son texte est mieux écrit (v1041) */
            D.accs.forEach(function (c) {
              var cut = +c.cut || 0, old = c.moves || [], dev = mv.filter(function (m) { return m.acct === c.id && m.k; }), ok = {}, was = {}, d = 0, keep = [];
              old.forEach(function (m) { if (m.k && K[m.k]) ok[m.k] = 1; }); dev.forEach(function (m) { ok[m.k] = 1; });
              /* Liste du dernier calcul coupée (plus de 1 500 lignes) : une pièce qui a une ligne plus ancienne que la coupure garde celle du calcul. */
              if (cut) dev.forEach(function (m) { if (m.t < cut) ok[m.k] = 0; });
              old.forEach(function (m) { if (m.k && ok[m.k]) { var s0 = sig(m); was[s0] = (was[s0] || 0) + 1; d -= Math.round(+m.amt || 0); } else keep.push(m); });
              dev.forEach(function (m) { if (!ok[m.k]) return; var v = Math.round(m.amt), o = { t: m.t, amt: v, label: String(m.label || '').slice(0, 160), by: String(m.by || '').slice(0, 60), acc: m.acc || '', src: m.src || '', k: m.k }, s1 = sig(o); if (was[s1]) was[s1]--; else { o.live = 1; n++; } keep.push(o); d += v; });
              c.moves = keep.sort(function (x, y) { return y.t - x.t; }); c.bal = Math.round((+c.bal || 0) + d);
            });
            D.live = n; return D;
          }
          mv.forEach(function (m) { var c = by[m.acct]; if (!c || !(m.c > D.at) || (m.c0 && m.c0 > D.at)) return; /* c0 : annulation d'une dépense notée après le calcul : ni la dépense ni son annulation ne comptent */ var v = Math.round(m.amt); (c.moves = c.moves || []).push({ t: m.t, amt: v, label: String(m.label || '').slice(0, 160), by: String(m.by || '').slice(0, 60), acc: m.acc || '', src: m.src || '', live: 1 }); c.bal = Math.round((+c.bal || 0) + v); n++; });
          if (n) D.accs.forEach(function (c) { (c.moves || []).sort(function (x, y) { return y.t - x.t; }); });
          D.live = n; return D;
        }, function () { return D; });
      });
    }, function () { return null; });
  }
  window.SU_ACCT.agroSnap = agroSnap; window.SU_ACCT.agroLedger = agroLedger; window.SU_ACCT.AGRO = AGRO_ACC;

  /* Comptes de caisse du responsable agro (demande du propriétaire, 12/12/2026 : « la même page que nous, sans distinction, seulement ce qui le concerne ») :
     même page, même décor ; seulement les comptes de Saloum Agro (Saloum Agro, Versements Saloum Agro et ses deux sous-comptes), lus dans agroView/ledger. */
  function agroCaisses() {
    var a = A(), esc = a.esc, MV = [], NM = {};
    a.shell('caisses', '<div class="stack"><div class="head"><div><h1>Comptes de caisse</h1><div class="muted">Les comptes de Saloum Agro. Chaque vente, paiement, dépense et versement va dans son compte, avec le nom de celui qui l\'a enregistré.</div></div></div>' +
      '<div id="cmOld"><div class="card"><div class="empty">Chargement…</div></div></div>' +
      '<div class="chips" id="cmP">' + [['jour', "Aujourd'hui"], ['7j', '7 jours'], ['mois', 'Ce mois'], ['tout', 'Tout']].map(function (p) { return '<button class="chip' + (per === p[0] ? ' on' : '') + '" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      '<div class="cm-ios" id="cmIO"></div><div class="card"><div class="card-h">Mouvements</div><div class="list" id="cmL"></div></div><div class="small muted" id="cmAt"></div></div>');
    var draw = function () {
      if (!document.getElementById('cmIO')) return;
      var now = new Date(), from = per === 'jour' ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : per === '7j' ? Date.now() - 7 * 864e5 : per === 'mois' ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : 0;
      var l = MV.filter(function (m) { return m.t >= from; }), inn = l.filter(function (m) { return m.amt > 0; }).reduce(function (t, m) { return t + m.amt; }, 0), out = l.filter(function (m) { return m.amt < 0; }).reduce(function (t, m) { return t - m.amt; }, 0);
      document.getElementById('cmIO').innerHTML = '<div class="cm-io in"><span>Entré</span><b>+ ' + a.fmt(inn) + ' F</b></div><div class="cm-io out"><span>Sorti</span><b>− ' + a.fmt(out) + ' F</b></div><div class="cm-io"><span>Reste sur la période</span><b>' + (inn - out < 0 ? '− ' : '+ ') + a.fmt(Math.abs(inn - out)) + ' F</b></div>';
      document.getElementById('cmL').innerHTML = l.length ? l.slice(0, 200).map(function (m) { return '<div class="item"><div class="grow"><span class="ellipsis" style="display:block">' + esc(m.label) + '</span><div class="small muted">' + esc(quand(m.t)) + (m.acc ? ' · ' + esc(NAME[m.acc] || m.acc) : '') + (NM[m.acct] ? ' · compte ' + esc(NM[m.acct]) : '') + (m.by ? ' · par ' + esc(String(m.by).split('@')[0]) : '') + '</div></div><b style="color:var(--' + (m.amt < 0 ? 'orange' : 'vert') + ')">' + (m.amt > 0 ? '+' : '−') + ' ' + a.fmt(Math.abs(m.amt)) + ' F</b></div>'; }).join('') : '<div class="empty">Aucun mouvement sur cette période.</div>';
    };
    document.getElementById('cmP').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; per = b.dataset.p; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    agroLedger().then(function (D) {
      var box = document.getElementById('cmOld'); if (!box) return;
      if (!D || !(D.accs || []).length) { box.innerHTML = '<div class="card"><div class="empty">Les comptes ne sont pas encore calculés : ils le seront à la prochaine ouverture du logiciel par Mandiaye.</div></div>'; return; }
      MV = []; D.accs.forEach(function (c) { NM[c.id] = c.name; (c.moves || []).forEach(function (m) { if (m.src !== 'base' && m.t) MV.push({ t: m.t, amt: m.amt, label: m.label, by: m.by, acc: m.acc, acct: c.id }); }); });
      MV.sort(function (x, y) { return y.t - x.t; });
      oldAccounts(box, null, D.accs); draw();
      var at = document.getElementById('cmAt'); if (at && D.at) at.textContent = 'Comptes calculés le ' + new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(D.at)) + (D.live ? ', plus ' + D.live + ' mouvement' + (D.live > 1 ? 's' : '') + ' enregistré' + (D.live > 1 ? 's' : '') + ' depuis, comptés tout de suite' : '') + '.';
    }).catch(function () { var box = document.getElementById('cmOld'); if (box) box.innerHTML = '<div class="card"><div class="empty">Lecture refusée.</div></div>'; });
  }
  window.SU_VIEWS.caisses = function () {
    var a = A(), esc = a.esc;
    if (a.agroOnly && a.agroOnly()) return agroCaisses();
    if (!a.can(['comptable'])) { a.shell('caisses', '<div class="card"><div class="empty">Réservé au gérant et au comptable.</div></div>'); return; }
    a.shell('caisses', '<div class="stack"><div class="head"><div><h1>Comptes de caisse</h1><div class="muted">Chaque vente, paiement et dépense va tout seul dans son compte, avec le nom de la personne qui l\'a noté. La TVA est à part.</div></div>' + (a.S.manager ? '<button class="btn" id="cmNew">' + 'Mettre ou retirer de l\'argent</button>' : '') + '</div>' +
      '<div id="cmOld"></div><div id="cmLn"></div>' +
      '<div class="at-sec">Où est l\'argent</div><div id="cmW"></div>' +
      '<div class="cm-grid cm-means" id="cmK"><div class="card"><div class="empty">Calcul…</div></div></div>' + (a.S.manager ? '<button type="button" class="btn full" id="cmDp" style="margin:10px 0 2px">Déplacer l\'argent</button>' : '') + '<div id="cmSp"></div><div id="cmE"></div>' +
      '<div class="chips" id="cmP">' + [['jour', "Aujourd'hui"], ['7j', '7 jours'], ['mois', 'Ce mois'], ['tout', 'Tout']].map(function (p) { return '<button class="chip' + (per === p[0] ? ' on' : '') + '" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      '<div class="cm-ios" id="cmIO"></div><div class="card"><div class="card-h">Mouvements</div><div class="list" id="cmL"></div></div></div>');
    /* Dettes à part (prets.js) : ce que nous devons à la banque et ce qu'on nous doit. Gérant et propriétaires seulement. */
    if (window.SU_LOANS && window.SU_LOANS.canSee()) window.SU_LOANS.load().then(function (D) {
      var box = document.getElementById('cmLn'); if (!box || !D) return; var t = { emprunt: 0, pret: 0 }, n = { emprunt: 0, pret: 0 };
      D.loans.forEach(function (l) { if (l.status === 'annule') return; var s = window.SU_LOANS.state(l, D.pays); if (s.left > 0) { t[l.kind] += s.left; n[l.kind]++; } });
      if (!n.emprunt && !n.pret) { box.innerHTML = '<div class="row" style="gap:8px;flex-wrap:wrap;margin:6px 0"><a class="chip" href="#/prets/emprunts">Emprunts (banque)</a><a class="chip" href="#/prets/prets">Prêts et avances</a></div>'; return; }
      box.innerHTML = '<div class="grid2f" style="margin:8px 0"><a class="card kpi" href="#/prets/emprunts" style="text-decoration:none;color:inherit"><div class="t">Nous devons à la banque</div><div class="v warn">' + a.fmt(t.emprunt) + ' F</div><div class="small muted">' + n.emprunt + ' emprunt(s) · pas compté dans la caisse ›</div></a>' +
        '<a class="card kpi" href="#/prets/prets" style="text-decoration:none;color:inherit"><div class="t">On nous doit (prêts et avances)</div><div class="v ok">' + a.fmt(t.pret) + ' F</div><div class="small muted">' + n.pret + ' personne(s) ›</div></a></div>';
    });
    var MV = [];
    var MLOOK = { especes: ['#e3efdc', '#24561c', '<path d="M3 7h18v10H3z"/><circle cx="12" cy="12" r="2.6"/><path d="M6 10v4M18 10v4"/>'], wave: ['#e6f6e4', '#2e7224', '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>'], om: ['#fae9e2', '#7d3115', '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>'], banque: ['#fbecea', '#a32a22', '<path d="M4 10l8-5 8 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>'], cbao: ['#eff9ee', '#3c8731', '<path d="M4 10l8-5 8 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>'], cheque: ['#e3efdc', '#24561c', '<path d="M3 7h18v10H3zM6 11h6M6 14h4"/><path d="M14.500 14.500c1-1.500 2-1.500 2.500 0s1.500 1 2-.5"/>'] };
    /* Une ligne d'aide sous chaque case : où regarder pour trouver le bon montant. */
    var SPH = { especes: 'Les billets et les pièces comptés à la main : caisses, coffre, tiroirs.', wave: 'Le solde affiché dans l\'application Wave de l\'entreprise.', om: 'Le solde affiché dans Orange Money de l\'entreprise.', banque: 'Le solde du compte BOA (Saloum Automobile) : dernier relevé ou application de la banque.', cbao: 'Le solde du compte CBAO (Saloum Univers Services Groupe) : dernier relevé ou application de la banque.' };
    var splitSheet = function (M, expect) {
      var F = function (v) { return (v < 0 ? '− ' : '') + a.fmt(Math.abs(Math.round(v))) + ' F'; };
      a.sheet('<h2>Répartir le solde de départ</h2><div class="note">À faire une seule fois, après avoir compté l\'argent réel. Écrivez combien il y a dans chaque endroit. Ensuite, ce ne sera plus modifiable.</div>' +
        ACC.map(function (c) { return '<label class="field"><span>' + c[1] + ' (F)</span><input class="input" data-sp="' + c[0] + '" type="number" inputmode="numeric" min="0" placeholder="0"><span class="small muted" style="display:block;margin-top:3px;font-weight:400;color:#6b7468">' + SPH[c[0]] + '</span></label>'; }).join('') +
        '<div class="card list"><div class="item"><span class="grow muted">Total dans le logiciel</span><b>' + F(expect) + '</b></div><div class="item"><span class="grow muted">Total que vous avez écrit</span><b id="spT">0 F</b></div><div class="item"><span class="grow"><b>Écart</b></span><b id="spD">—</b></div></div>' +
        '<div id="spWhy" hidden><div class="note" style="margin-top:8px">Le total compté n\'est pas celui du logiciel. Si vous enregistrez, le logiciel repartira du total compté : l\'écart sera ajouté ou retiré du compte ' + esc(M.name) + ', une seule fois, avec votre motif.</div><label class="field"><span>Motif de l\'écart *</span><input class="input" id="spR" maxlength="160" placeholder="ex. comptage réel du 2 décembre"></label></div>' +
        '<div class="card" id="spHint" style="margin-top:8px"><div class="card-h">Repère : l\'argent entré ces 30 derniers jours</div><div class="small muted" style="padding:0 14px 10px">Calcul en cours…</div></div>' +
        '<button class="btn full" id="spGo" style="margin-top:8px">Enregistrer la répartition</button><button class="btn ghost full" id="spNo" style="margin-top:8px">Fermer</button>',
        function (sh, close) {
          sh.querySelector('#spNo').onclick = close; var busy = false;
          var read = function () { var o = {}, t = 0; ACC.forEach(function (c) { var v = Math.max(0, Math.round(+sh.querySelector('[data-sp="' + c[0] + '"]').value || 0)); o[c[0]] = v; t += v; }); o.total = t; return o; };
          var show = function () { var o = read(), d = o.total - expect; sh.querySelector('#spT').textContent = F(o.total); sh.querySelector('#spD').textContent = d ? (d > 0 ? '+ ' : '− ') + a.fmt(Math.abs(d)) + ' F' : 'aucun, c\'est juste'; sh.querySelector('#spD').style.color = d ? '#c1502a' : '#24561c'; sh.querySelector('#spWhy').hidden = !d; };
          sh.querySelectorAll('[data-sp]').forEach(function (n) { n.oninput = show; }); show();
          /* Repère seulement : par où l'argent est entré ces 30 jours (ancien et nouveau logiciel). Ce n'est pas ce qu'il y a aujourd'hui : on écrit le comptage réel. */
          var hb = sh.querySelector('#spHint'), Dh = window.SU_DASH;
          if (hb && Dh && Dh.load && Dh.compute) Dh.load().then(function () {
            var t = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()), d0 = new Date(t + 'T12:00:00Z'); d0.setUTCDate(d0.getUTCDate() - 29);
            var o = Dh.compute(d0.toISOString().slice(0, 10), t), pm = o.pm || {}, ks = Object.keys(pm).filter(function (k) { return pm[k] > 0; }).sort(function (x, y) { return pm[y] - pm[x]; });
            hb.innerHTML = '<div class="card-h">Repère : l\'argent entré ces 30 derniers jours</div>' + '<div class="list">' + (ks.length ? ks.map(function (k) { return '<div class="item"><span class="grow">' + esc(k) + '</span><b>' + a.fmt(Math.round(pm[k])) + ' F</b></div>'; }).join('') : '<div class="item"><span class="muted">Rien sur cette période.</span></div>') + '</div>' +
              '<div class="small muted" style="padding:8px 14px 12px">Ce n\'est pas ce qu\'il y a aujourd\'hui : l\'argent a pu être déposé, retiré ou dépensé depuis. Écrivez plus haut ce que vous avez réellement compté.</div>';
          }).catch(function () { hb.remove(); });
          else if (hb) hb.remove();
          sh.querySelector('#spGo').onclick = function () {
            var o = read(), d = o.total - expect, why = sh.querySelector('#spR').value.trim();
            if (!o.total) return a.toast('Écrivez les montants comptés');
            if (d && why.length < 4) return a.toast('Écrivez le motif de l\'écart');
            if (busy) return; busy = true;
            var up = { startSplit: { especes: o.especes, wave: o.wave, om: o.om, banque: o.banque, cbao: o.cbao, total: o.total, expected: Math.round(expect), at: Date.now(), by: a.S.email, byName: a.myName() } };
            if (d) up.startAdjust = { amount: d, reason: why, at: Date.now(), by: a.S.email, byName: a.myName() };
            a.db.collection('accounts').doc(M.id).update(up).then(function () {
              a.log('argent', a.myName() + ' a réparti le solde de départ : espèces ' + a.fmt(o.especes) + ' F, Wave ' + a.fmt(o.wave) + ' F, Orange Money ' + a.fmt(o.om) + ' F, BOA ' + a.fmt(o.banque) + ' F, CBAO ' + a.fmt(o.cbao) + ' F' + (d ? ' · écart avec le logiciel ' + (d > 0 ? '+' : '−') + a.fmt(Math.abs(d)) + ' F (' + why + ')' : ''));
              close(); a.toast('Répartition enregistrée');
            }).catch(function (e) { busy = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    };
    var draw = function () {
      if (!document.getElementById('cmK')) return; /* on a déjà quitté la page */
      var nx = NX(), T = CUT(), bal = {}; accL().forEach(function (c) { bal[c[0]] = 0; }); partMv(MV).forEach(function (m) { if (nx && (isHold(m.acct) || isTva(m.acct))) return; /* argent encore chez une personne, et TVA (à part, dans sa propre case, v985) : pas dans « Où est l'argent » */ bal[m.acc] = (bal[m.acc] || 0) + m.amt; });
      if (nx && window.SU_ACCT.fromHold) { var fh = window.SU_ACCT.fromHold(); Object.keys(fh).forEach(function (k) { bal[k] = (bal[k] || 0) + fh[k]; }); }
      var M = window.SU_ACCT.mainDoc ? window.SU_ACCT.mainDoc() : null, SP = M && M.startSplit, boss = !!a.S.manager;
      var st = window.SU_ACCT.state ? window.SU_ACCT.state() : [], tot = st.reduce(function (t, c) { return t + c.bal; }, 0), expect = tot - MV.reduce(function (t, m) { return t + m.amt; }, 0);
      var wEl = document.getElementById('cmW'), sEl = document.getElementById('cmSp');
      if (wEl) wEl.innerHTML = M && !SP && Math.round(expect) ? '<div class="cm-warn">Le solde de départ (' + a.fmt(Math.round(expect)) + ' F) n\'est pas encore réparti entre les espèces, Wave, Orange Money et les deux banques (BOA, CBAO). Le gérant le répartit une seule fois, après avoir compté.</div>' : '';
      if (sEl) { sEl.innerHTML = M && !SP && boss && Math.round(expect) ? '<button type="button" class="btn full" id="cmSpB" style="margin:10px 0 2px">Répartir le solde de départ</button>' : (SP ? '<div class="small muted" style="margin:8px 2px 0">' + (nx ? 'Vrais soldes comptés le ' : 'Solde de départ réparti le ') + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short' }).format(new Date(SP.at))) + ' par ' + esc(SP.byName || String(SP.by || '').split('@')[0]) + '.' + '</div>' : '') + (M && SP && boss && !nx /* une fois fait, la touche disparaît (Cheikh, 25/12/2026, v988) */ ? '<button type="button" class="btn ghost full" id="cmRs" style="margin:10px 0 2px">Repartir des vrais soldes</button>' : ''); var sb = document.getElementById('cmSpB'); if (sb) sb.onclick = function () { splitSheet(M, expect); };
        var rs = document.getElementById('cmRs'); if (rs) rs.onclick = function () { var now = {}; accL().forEach(function (c) { now[c[0]] = Math.round((bal[c[0]] || 0) + (SP ? (+SP[c[0]] || 0) : 0)); }); window.SU_ACCT.restart(now); }; }
      window.SU_ACCT.chq = nx ? null : Math.round(bal.cheque || 0); /* chèques qui attendent, avant le nouveau départ (moveSheet) */
      document.getElementById('cmK').innerHTML = accL().map(function (c) {
        var L = MLOOK[c[0]], v = (bal[c[0]] || 0) + (SP ? (+SP[c[0]] || 0) : 0), wait = M && !SP && Math.round(expect);
        return '<button type="button" class="cm-ac cm-mean" data-pl="' + c[0] + '"><span class="cm-ic" style="background:' + L[0] + ';color:' + L[1] + '"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + L[2] + '</svg></span><span class="cm-tx"><b>' + c[1] + '</b><span class="small muted">' + [BKCO[c[0]] || '', wait ? (bal[c[0]] ? 'depuis le départ : ' + (bal[c[0]] < 0 ? '− ' : '+ ') + a.fmt(Math.abs(bal[c[0]])) + ' F' : '') : BKCO[c[0]] ? '' : c[0] === 'cheque' ? 'reçus, pas encore déposés' : 'en ce moment'].filter(Boolean).join(' · ') + '</span></span><span class="cm-am"><b class="' + (v < 0 ? 'neg' : '') + '">' + (wait ? 'à répartir' : (v < 0 ? '− ' : '') + a.fmt(Math.abs(v)) + ' F') + '</b><span class="cm-go" aria-hidden="true">›</span></span></button>';
      }).join('') + ((function () { var v = Math.round(partMv(MV).reduce(function (t, m) { return t + (m.acct === AVC.id ? m.amt : 0); }, 0)); return v ? '<div class="small muted" style="grid-column:1/-1">Dans ces cases, <b>' + a.fmt(v) + ' F</b> sont des avances de clients, pas encore sur une facture.</div>' : ''; })()) + (nx ? '<div class="small muted" style="grid-column:1/-1">La TVA n\'est pas dans ces cases : elle est à part, dans sa propre case. Le relevé de la banque peut donc montrer un peu plus, tant que la TVA n\'est pas versée au Trésor.</div>' : '') + (window.SU_TROC && window.SU_TROC.sees() ? '<div id="cmTr" style="grid-column:1/-1"></div>' : GOODS.length ? '<div class="card list" style="grid-column:1/-1"><div class="card-h">Biens reçus en échange <span class="small muted">' + a.fmt(GOODS.reduce(function (t, g) { return t + g.amt; }, 0)) + ' F · pas dans la caisse</span></div>' +
        GOODS.slice().sort(function (x, y) { return y.t - x.t; }).slice(0, 30).map(function (g) { return '<div class="item"><span class="grow">' + esc(g.d || 'Échange') + '<div class="small muted">' + esc(g.label) + ' · ' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short' }).format(new Date(g.t))) + '</div></span><b>' + a.fmt(g.amt) + ' F</b></div>'; }).join('') + '</div>' : '');
      if (window.SU_TROC) window.SU_TROC.card(document.getElementById('cmTr')); /* biens reçus en échange : à ranger, ou à rendre (v1037, js/troc.js) */
      /* Ce que montrent ces cases, gardé pour la fenêtre d'un endroit et « Déplacer l'argent » (v1035) : rien d'autre n'est recalculé ailleurs. */
      LIEU = { now: null, sp: SP || {}, at: SP ? +SP.at || 0 : 0, fh: nx && fh ? fh : {}, mv: partMv(MV).filter(function (m) { return !(nx && (isHold(m.acct) || isTva(m.acct))); }) }; if (SP) { LIEU.now = {}; accL().forEach(function (c) { LIEU.now[c[0]] = Math.round((bal[c[0]] || 0) + (+SP[c[0]] || 0)); }); }
      if (nx && SP) { var kp = {}; accL().forEach(function (c) { kp[c[0]] = Math.round((bal[c[0]] || 0) + (+SP[c[0]] || 0)); }); keepPlaces(kp); }
      var m0 = new Date(), mFrom = new Date(m0.getFullYear(), m0.getMonth(), 1).getTime(), ec = MV.filter(function (m) { return m.src === 'ecart' && m.t >= mFrom; }), ecM = ec.filter(function (m) { return m.amt < 0; }).reduce(function (t, m) { return t - m.amt; }, 0), ecP = ec.filter(function (m) { return m.amt > 0; }).reduce(function (t, m) { return t + m.amt; }, 0), eEl = document.getElementById('cmE');
      if (eEl) eEl.innerHTML = ec.length ? '<div class="cm-warn" style="margin:10px 0 0"><b>Écarts de comptage ce mois : ' + ec.length + (ec.length > 1 ? ' lignes' : ' ligne') + '</b><br>Argent qui manquait : ' + a.fmt(ecM) + ' F · Argent en trop : ' + a.fmt(ecP) + ' F. Le détail est dans les mouvements et dans le journal.</div>' : '<div class="small muted" style="margin:8px 2px 0">Aucun écart de comptage ce mois.</div>';
      var now = new Date(), from = per === 'jour' ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : per === '7j' ? Date.now() - 7 * 864e5 : per === 'mois' ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : 0;
      var l = MV.filter(function (m) { return m.t >= from && !(nx && !((m.r || m.t) > T)); }), inn = l.filter(function (m) { return m.amt > 0 && !m.dep; }).reduce(function (t, m) { return t + m.amt; }, 0), out = l.filter(function (m) { return m.amt < 0 && !m.dep; }).reduce(function (t, m) { return t - m.amt; }, 0); /* sans l'argent qui change seulement d'endroit (v1035) */
      l = l.filter(function (m) { return !m.dep || m.amt > 0; });
      document.getElementById('cmIO').innerHTML = '<div class="cm-io in"><span>Entré</span><b>+ ' + a.fmt(inn) + ' F</b></div><div class="cm-io out"><span>Sorti</span><b>− ' + a.fmt(out) + ' F</b></div><div class="cm-io"><span>Reste sur la période</span><b>' + (inn - out < 0 ? '− ' : '+ ') + a.fmt(Math.abs(inn - out)) + ' F</b></div>';
      document.getElementById('cmL').innerHTML = l.length ? l.slice(0, 200).map(function (m) { return '<div class="item"><div class="grow"><span class="ellipsis" style="display:block">' + esc(m.label) + '</span><div class="small muted">' + esc(quand(m.t)) + (m.dep ? '' : ' · ' + esc(NAME[m.acc] || m.acc)) + (m.acct && window.SU_ACCT.name(m.acct) ? ' · compte ' + esc(window.SU_ACCT.name(m.acct)) : '') + (m.by ? ' · par ' + esc(String(m.by).split('@')[0]) : '') + '</div></div>' + (m.dep ? '<b>' + a.fmt(m.amt) + ' F</b>' : '<b style="color:var(--' + (m.amt < 0 ? 'orange' : 'vert') + ')">' + (m.amt > 0 ? '+' : '−') + ' ' + a.fmt(Math.abs(m.amt)) + ' F</b>') + '</div>'; }).join('') : '<div class="empty">Aucun mouvement sur cette période.</div>';
    };
    var setMV = function () {};
    var reload = function () { return load().then(function (m) { MV = m; draw(); setMV(m); agroSnap(m); if (PLW) PLW(); }); };
    window.SU_ACCT.again = reload; /* tout relire (versement annulé depuis sa ligne, v977) */
    reload();
    setMV = oldAccounts(document.getElementById('cmOld'), function () { return MV; });
    window.SU_ACCT.onDraw = function () { if (document.getElementById('cmK')) draw(); };
    document.getElementById('cmP').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; per = b.dataset.p; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    /* Le gérant seul peut noter un apport, un retrait ou un dépôt en banque, avec un motif. */
    var nb = document.getElementById('cmNew'); if (nb) nb.onclick = function () { moveSheet(reload); };
    var dp = document.getElementById('cmDp'); if (dp) dp.onclick = function () { depSheet('', ''); };
    document.getElementById('cmK').onclick = function (e) { var b = e.target.closest('[data-pl]'); if (b) placeSheet(b.dataset.pl); };
  };

  /* Les comptes d'argent repris de l'ancien logiciel, avec leur solde tel qu'il était.
     Le gérant peut corriger un solde : chaque correction garde son motif, sa date et son auteur ; rien ne s'efface. */
  function oldAccounts(el, getMV, snap) {
    var a = A(), esc = a.esc, db = a.db, accs = [], fixes = [], MVs = (getMV && getMV()) || [], RAW = [], RMV = MVs, refix = function () { fixes = partFix(RAW); MVs = partMv(RMV); }, /* RAW, RMV : ce qui est écrit ; fixes, MVs : l'argent d'Ablaye partagé entre les sous-comptes */ boss = !!a.S.manager, F = function (v) { return (v < 0 ? '− ' : '') + a.fmt(Math.abs(Math.round(v))) + ' F'; };
    if (!el) return function () {};
    var LASTN = {};
    var moved = function (c) { return MVs.filter(function (m) { return m.acct === c.id; }).reduce(function (t, m) { return t + m.amt; }, 0); };
    var adj = function (c) { return c.adjust && c.adjust.on ? (+c.adjust.amount || 0) : 0; };
    /* Après le nouveau départ : le vrai solde compté + les transferts et les mouvements d'après (sauf les comptes de versement, qui gardent leur calcul). */
    var T0 = function () { return snap ? 0 : accs.reduce(function (t, c) { return Math.max(t, c.restart ? +c.restart.at || 0 : 0); }, 0); }, neuf = function (c) { return !!T0() && !c.holder; };
    var fxOf = function (c) { var t = neuf(c) ? T0() : 0; return fixes.filter(function (f) { return f.accId === c.id && !(t && !(+f.at > t)); }); };
    var bal = function (c) { if (neuf(c)) return (c.restart ? +c.restart.bal || 0 : 0) + fxOf(c).reduce(function (t, f) { return t + (+f.amount || 0); }, 0) + moved(c); return (+c.opening || 0) + adj(c) + (c.startAdjust ? (+c.startAdjust.amount || 0) : 0) + fixes.filter(function (f) { return f.accId === c.id; }).reduce(function (t, f) { return t + (+f.amount || 0); }, 0) + moved(c); };
    var draw = function () {
      if (!el.isConnected) return;
      if (!accs.length) { el.innerHTML = ''; return; }
      var tot = accs.reduce(function (t, c) { return t + bal(c); }, 0), op = accs.filter(function (c) { return !c.closed; }), cl = accs.filter(function (c) { return c.closed; });
      /* Chaque compte a son dessin et sa couleur ; la petite barre montre sa part dans l'argent total. */
      var svg = function (d) { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
      var LOOK = {
        main: ['#e3efdc', '#24561c', '#4f8a2b', svg('<path d="M4 13l1.8-5a2 2 0 0 1 1.9-1.3h8.6A2 2 0 0 1 18.2 8L20 13v4h-2.5M4 13v4h2.5M4 13h16"/><circle cx="7.8" cy="17" r="1.6"/><circle cx="16.2" cy="17" r="1.6"/>')],
        suns: ['#e6f6e4', '#2e7224', '#50c23f', svg('<path d="M5 20V6l7-2v16M12 9l7 2v9M3 20h18M8 9h1M8 12.5h1M8 16h1M15.5 13.5h1M15.5 16.5h1"/>')],
        agro: ['#f9dcdb', '#6e1512', '#d3322c', svg('<path d="M12 20v-8M12 12c0-3.5-2.5-6-6.5-6 0 4 2.5 6.5 6.5 6zM12 14c0-3 2.3-5.2 6-5.2 0 3.6-2.3 5.7-6 5.2z"/><path d="M6 20h12"/>')],
        labor: ['#fae9e2', '#7d3115', '#cf413c', svg('<path d="M14.5 6.5a4 4 0 0 0-5.2 5.2L4 17l3 3 5.3-5.3a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-.6-.6-2.4z"/>')],
        diag: ['#eff9ee', '#3c8731', '#7ed271', svg('<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2.5 19.5h19M7.5 12.5l2-3 2 4 1.5-2.500h3"/>')],
        tva: ['#fdeaea', '#9b1c1c', '#d0504a', svg('<path d="M4 20h16M5 10h14M6 10v7M10 10v7M14 10v7M18 10v7M12 3l8 4H4z"/>')],
        avc: ['#e6f6e4', '#24561c', '#46ad36', svg('<path d="M12 3v10M8.500 9.500L12 13l3.500-3.500"/><path d="M4 13v5.500A1.500 1.500 0 0 0 5.500 20h13a1.500 1.500 0 0 0 1.500-1.500V13"/><path d="M8 16.500h8"/>')],
        old: ['#eef0ec', '#565d52', '#9aa196', svg('<rect x="4" y="6" width="16" height="13" rx="1.5"/><path d="M4 10h16M9.5 14h5"/>')]
      };
      var lookOf = function (c) { return LOOK[c.closed ? 'old' : c.avc ? 'avc' : c.tva ? 'tva' : c.labor ? 'labor' : c.diag ? 'diag' : c.agro ? 'agro' : c.main ? 'main' : 'suns']; };
      var sum = accs.reduce(function (t, c) { return t + Math.max(0, bal(c)); }, 0);
      var card = function (c) {
        var v = bal(c), n = fxOf(c).filter(function (f) { return !f.xfer; }).length, L = lookOf(c), pc = sum > 0 ? Math.max(0, Math.min(100, Math.round(100 * Math.max(0, v) / sum))) : 0;
        var sub = c.closed ? 'fermé · repris à ' + F(+c.opening || 0) : c.avc ? 'reçu sans savoir pour quoi · pas encore à l\'entreprise' : c.tva ? 'à verser au Trésor · pas à l\'entreprise' : c.agro ? 'fruits, légumes et poissons' : c.labor ? 'travail des mécaniciens · rempli par les factures' : c.diag ? 'diagnostic et programmation · rempli par les factures' : c.main ? 'compte principal' : c.holder ? 'argent encaissé, pas encore reçu par Mandiaye' : 'au choix du gérant';
        return '<button type="button" class="cm-oa cm-ac" data-a="' + esc(c.id) + '" title="' + esc(c.full || c.name) + '"><span class="cm-ic" style="background:' + L[0] + ';color:' + L[1] + '">' + L[3] + '</span>' +
          '<span class="cm-tx"><b>' + esc(c.name) + '</b><span class="small muted">' + esc(sub) + (n ? ' · ' + n + ' correction' + (n > 1 ? 's' : '') : '') + '</span><span class="cm-bar"><i style="width:' + pc + '%;background:' + L[2] + '"></i></span></span>' +
          '<span class="cm-am"><b class="' + (v < 0 ? 'neg' : '') + '" data-n="' + Math.round(v) + '" data-k="' + esc(c.id) + '">' + F(v) + '</b><span class="cm-go" aria-hidden="true">›</span></span></button>';
      };
      /* Versements Saloum Agro (demande du propriétaire, 08/12/2026) : un seul compte affiché ; ses deux sous-comptes (Cheikh, Elhadji)
         ne se voient qu'en touchant ce compte. Les deux comptes restent dessous : rien ne change dans les soldes. */
      var grpIn = function (list) { var g = list.filter(isAgh), out = []; list.forEach(function (c) { if (isAgh(c)) return; out.push(card(c)); if (c.agro && g.length) out.push(gcard(g)); }); if (g.length && !list.some(function (c) { return c.agro; })) out.push(gcard(g)); return out; };
      var gc = function (k, nm, sm, v, L) { return '<button type="button" class="cm-oa cm-ac" data-grp="' + k + '"><span class="cm-ic" style="background:' + L[0] + ';color:' + L[1] + '">' + L[3] + '</span><span class="cm-tx"><b>' + esc(nm) + '</b><span class="small muted">' + esc(sm) + '</span><span class="cm-bar"><i style="width:' + (sum > 0 ? Math.max(0, Math.min(100, Math.round(100 * Math.max(0, v) / sum))) : 0) + '%;background:' + L[2] + '"></i></span></span>' +
          '<span class="cm-am"><b class="' + (v < 0 ? 'neg' : '') + '" data-n="' + Math.round(v) + '" data-k="grp-' + k + '">' + F(v) + '</b><span class="cm-go" aria-hidden="true">›</span></span></button>'; };
      var gcard = function (g) { return gc('agro', 'Versements Saloum Agro', 'pas encore reçu par Mandiaye · ' + g.length + '\u00a0sous\u2011comptes', g.reduce(function (t, c) { return t + bal(c); }, 0), LOOK.agro); };
      /* Comptes fermés à 0 F : on ne les montre plus du tout (leur histoire reste gardée dans la base, jamais effacée).
         Un compte fermé qui garde de l'argent reste visible, pour qu'aucun franc ne disparaisse de la vue. */
      /* Une seule case par société, comme « Versements Saloum Agro » (Cheikh, 25/12/2026 : « les sous-comptes doivent être comme celui de versements », v980) :
         ses sous-comptes ne se voient qu'en touchant la case. Les comptes restent dessous : rien ne change dans les soldes. */
      var famHTML = function (list) {
        var used = {}, one = function (k, L) { var f = famOf(k); if (!f) return ''; f.l.forEach(function (c) { used[c.id] = 1; }); return gc(k, f.name, f.sm + ' · ' + (f.l.length - 1) + '\u00a0sous\u2011compte' + (f.l.length > 2 ? 's' : ''), famTot(f.l), L); };
        var h = one('SUNUS', LOOK.suns) + one('SA', ['#fdeaea', '#a32a22', '#d3322c', LOOK.main[3]]), rest = list.filter(function (c) { return !used[c.id]; });
        return '<div class="cm-grid">' + h + grpIn(rest).join('') + '</div>'; };
      var Fx = function (v) { return F(v).replace(/ /g, '\u00a0'); }, chez = accs.filter(function (c) { return c.holder; }).reduce(function (t, c) { return t + bal(c); }, 0);
      var op = accs.filter(function (c) { return !c.closed; }), cl = accs.filter(function (c) { return c.closed && Math.round(bal(c)) !== 0; }), tvaBal = accs.filter(function (c) { return c.tva; }).reduce(function (t, c) { return t + bal(c); }, 0), avcBal = accs.filter(function (c) { return c.avc; }).reduce(function (t, c) { return t + bal(c); }, 0), tot = accs.reduce(function (t, c) { return t + bal(c); }, 0) - tvaBal - avcBal;
      el.innerHTML = '<div class="cm-hero"><div><div class="cm-hl">' + (snap ? 'Argent de Saloum Agro' : 'Argent de l\'entreprise') + '</div><div class="cm-ht" data-n="' + Math.round(tot) + '" data-k="total">' + F(tot) + '</div><div class="cm-hs">' + (op.length || accs.length) + ' compte' + ((op.length || accs.length) > 1 ? 's' : '') + (Math.round(tvaBal) ? ' · sans la TVA à verser (' + Fx(tvaBal) + ')' : '') + (Math.round(avcBal) ? ' · sans les avances des clients (' + Fx(avcBal) + ')' : '') + (T0() && Math.round(chez) ? ' · avec l\'argent encore chez l\'équipe (' + Fx(chez) + ')' : '') + '</div></div>' + (boss && accs.length > 1 ? '<button type="button" class="btn sm" id="cmXf">Transférer</button>' : '') + '</div>' +
        (!snap && famOf('SUNUS') && famOf('SA') ? famHTML(op) : '<div class="cm-grid">' + grpIn(op.length ? op : accs).join('') + '</div>') +
        (op.length && cl.length ? '<details style="margin-top:8px"' + (cl.some(function (c) { return Math.round(bal(c)); }) ? ' open' : '') + '><summary class="small muted" style="cursor:pointer;padding:6px 2px">Comptes fermés (' + cl.length + ') : leur histoire reste lisible</summary><div class="cm-grid" style="margin-top:6px">' + cl.map(card).join('') + '</div></details>' : '');
      if (window.SU_ACCT.onDraw) { try { window.SU_ACCT.onDraw(); } catch (e) {} }
      /* Les chiffres glissent vers leur nouvelle valeur au lieu de sauter. */
      el.querySelectorAll('[data-n]').forEach(function (n) {
        var k = n.dataset.k, to = +n.dataset.n, from = LASTN[k]; LASTN[k] = to;
        if (from == null || from === to || !window.requestAnimationFrame) return;
        var t0 = null, step = function (ts) { if (!n.isConnected) return; if (!t0) t0 = ts; var p = Math.min(1, (ts - t0) / 600), e = 1 - Math.pow(1 - p, 3); n.textContent = F(from + (to - from) * e); if (p < 1) requestAnimationFrame(step); };
        requestAnimationFrame(step);
      });
      var xb = el.querySelector('#cmXf'); if (xb) xb.onclick = function () { xferSheet(); };
      el.querySelectorAll('[data-grp]').forEach(function (b) { b.onclick = function () { grpSheet(b.dataset.grp); }; });
      el.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { fixSheet(accs.filter(function (c) { return c.id === b.dataset.a; })[0]); }; });
    };
    var AGH = Object.keys(window.SU_HOLDERS || {}).map(function (k) { return window.SU_HOLDERS[k]; }).filter(function (h) { return h && h.agro; }).map(function (h) { return h.acct; });
    var isAgh = function (c) { return AGH.indexOf(c.id) >= 0; };
    /* Les comptes d'une société : le sien d'abord, puis ses sous-comptes. Avant le nouveau départ, main d'œuvre et diagnostic portent encore les deux sociétés. */
    var famOf = function (co) {
      var op = accs.filter(function (c) { return !c.closed && !c.holder; }), by = function (f) { return op.filter(f)[0]; }, t = T0(), su = co === 'SUNUS';
      var hd = su ? by(function (c) { return t ? c.top : c.id === 'acc-suns'; }) : by(function (c) { return t ? c.sa : c.main; }); if (!hd) return null;
      return { name: su ? hd.name : 'Saloum Automobile', sm: (su && t ? 'compte principal · ' : '') + (su ? 'Banque CBAO' : 'Banque BOA'), l: [hd].concat([su && by(function (c) { return c.agro; }), by(function (c) { return c.labor && (c.co || 'SA') === co; }), by(function (c) { return c.diag && (c.co || 'SA') === co; })].filter(Boolean)) };
    };
    var famTot = function (l) { return l.reduce(function (t, c) { return t + bal(c); }, 0); }; /* jamais la TVA : elle a son propre compte et sa propre case, elle ne se mélange jamais avec l'argent de l'entreprise (Cheikh, 25/12/2026, v983) */
    var grpSheet = function (k) {
      var fam = k === 'SUNUS' || k === 'SA', g, mv, short = function (c) { if (fam) return c.agro ? 'Saloum Agro' : c.labor ? 'Main d\'œuvre' : c.diag ? 'Diagnostic' : 'Son propre argent'; return String(c.name || '').replace(/^Versements Agro · /, '').replace(/\bEl[\s-]+Hadji\b/i, 'Elhadji'); }; /* « Elhadji » en un seul mot */
      var two = function () { return T0() ? '' : ' · les deux sociétés'; }, sous = function (c) { return !fam ? 'sous-compte' : c.agro ? 'sous-compte · fruits, légumes et poissons' : c.labor ? 'sous-compte · travail des mécaniciens' + two() : c.diag ? 'sous-compte · diagnostic et programmation' + two() : k === 'SUNUS' && T0() ? 'pièces, services et tout ce qui est commun' : 'pièces et autres'; };
      var html = function () { var f = fam ? famOf(k) : null; g = fam ? (f ? f.l : []) : accs.filter(isAgh); mv = MVs.filter(function (m) { return g.some(function (c) { return c.id === m.acct; }); }).slice(0, 80);
        return '<div class="card list" style="margin-top:10px">' + g.map(function (c) { var v = bal(c); return '<button type="button" class="item" data-sub="' + esc(c.id) + '" style="width:100%;text-align:left"><span class="grow"><b>' + esc(short(c)) + '</b><div class="small muted">' + esc(sous(c)) + '</div></span><b' + (v < 0 ? ' style="color:#c1502a"' : '') + '>' + F(v) + '</b><span class="cm-go">›</span></button>'; }).join('') +
        '<div class="item"><b class="grow">Total</b><b>' + F(famTot(g)) + '</b></div></div>' +
        '<div class="at-sec">Derniers mouvements</div><div class="card list">' + (mv.length ? mv.map(function (m) { var c = g.filter(function (x) { return x.id === m.acct; })[0]; return '<div class="item"><span class="grow">' + esc(m.label) + '<div class="small muted">' + esc(quand(m.t)) + ' · ' + esc(c ? short(c) : '') + ' · ' + esc(NAME[m.acc] || m.acc) + '</div></span><b style="color:' + (m.amt < 0 ? '#c1502a' : 'var(--vert)') + '">' + (m.amt < 0 ? '− ' : '+ ') + a.fmt(Math.abs(Math.round(m.amt))) + ' F</b></div>'; }).join('') : '<div class="empty">Aucun mouvement.</div>') + '</div>'; };
      a.sheet('<h2>' + esc(fam ? (famOf(k) || {}).name || '' : 'Versements Saloum Agro') + '</h2><div class="muted small">' + (fam ? '' : 'L\'argent des ventes agro encore chez la personne, pas encore reçu par Mandiaye. ') + 'Touchez un sous-compte pour voir tout son détail.</div>' +
        '<div id="gsB"></div><button class="btn ghost full" id="gsC" style="margin-top:8px">Fermer</button>', function (sh, close) {
          var box = sh.querySelector('#gsB'), was = '', paint = function () { var h = html(); if (h !== was) { was = h; box.innerHTML = h; } }; paint(); if (a.onTop) a.onTop(sh, paint); /* revenue au-dessus : ses montants sont relus (v977) */
          sh.querySelector('#gsC').onclick = close;
          box.onclick = function (e) { var b = e.target.closest('[data-sub]'); if (!b) return; var c = accs.filter(function (x) { return x.id === b.dataset.sub; })[0]; fixSheet(c); }; /* par-dessus (règle du Retour, v954) : le Retour revient à cette fenêtre */
        });
    };
    /* Le détail d'un sous-compte : la touche pour annuler un versement est sur la ligne du versement (Cheikh, 25/12/2026, photo de cette fenêtre :
       « c'est ici qu'elle doit être, pas à la première », v977). Un versement que Mandiaye n'a pas encore confirmé n'a pas de ligne : il est montré en haut. */
    var fixSheet = function (c, y0) {
      if (!c) return; var cur = bal(c), nw = neuf(c), t0 = nw ? T0() : 0, d0 = nw ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date(t0)) : c.openingAt || '', mine = fxOf(c).slice().sort(function (x, y) { return (y.at || 0) - (x.at || 0); });
      a.sheet('<h2>' + esc(c.name) + '</h2><div class="muted small">' + (c.closed ? 'Compte fermé' : esc(c.full || 'Compte de l\'entreprise')) + (c.num ? ' · ' + esc(c.num) : '') + '</div><div id="fxW"></div>' + (c.tva && boss && !snap && window.SU_TVA && window.SU_TVA.pay ? '<button type="button" class="btn full" id="fxTv" style="margin-top:10px">Versement au Trésor</button>' : '') +
        '<div class="card list" style="margin-top:10px"><div class="item"><span class="grow muted">' + 'Solde de départ' + (d0 ? ' · ' + esc(d0.slice(8, 10) + '/' + d0.slice(5, 7) + '/' + d0.slice(0, 4)) : '') + '</span><span>' + F(nw ? (c.restart ? +c.restart.bal || 0 : 0) : +c.opening || 0) + '</span></div>' +
        mine.map(function (f) { var undone = f.xfer && fixes.some(function (g) { return g.cancelOf === f.xfer; }); return '<div class="item"><span class="grow">' + (f.xfer ? '<b>' + (f.cancelOf ? 'Transfert annulé' : 'Transfert') + (f.amount < 0 ? ' vers ' : ' depuis ') + esc(f.peerName || '') + (f.mode && NAME[f.mode] ? ' (' + NAME[f.mode] + ')' : '') + '</b> · ' : '') + esc(f.reason || '') + (false ? ' <button type="button" class="btn sm ghost danger" data-ux="' + esc(f.xfer) + '">Annuler</button>' : '') + (undone ? ' <span class="badge out">annulé</span>' : '') + '<div class="small muted">' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(f.at || 0))) + ' · ' + esc(f.byName || f.by || '') + '</div></span><b style="color:var(--' + (f.amount < 0 ? 'orange' : 'vert') + ')">' + (f.amount < 0 ? '− ' : '+ ') + a.fmt(Math.abs(f.amount)) + ' F</b></div>'; }).join('') +
        (c.startAdjust && !nw ? '<div class="item"><span class="grow">Écart au comptage de départ<div class="small muted">' + esc(c.startAdjust.reason || '') + ' · ' + esc(c.startAdjust.byName || '') + '</div></span><b>' + ((+c.startAdjust.amount || 0) < 0 ? '− ' : '+ ') + a.fmt(Math.abs(+c.startAdjust.amount || 0)) + ' F</b></div>' : '') +
        (c.adjust && !nw ? '<div class="item"><span class="grow">' + esc(c.adjust.reason || 'Paiements sans compte rangés') + '<div class="small muted">' + esc(c.adjust.detail || '') + (c.adjust.on ? '' : ' · retiré, ne compte plus') + '</div></span><b style="' + (c.adjust.on ? '' : 'text-decoration:line-through;opacity:.6') + '">' + ((+c.adjust.amount || 0) < 0 ? '− ' : '+ ') + a.fmt(Math.abs(+c.adjust.amount || 0)) + ' F</b>' + (false ? '<button type="button" class="btn sm ghost' + (c.adjust.on ? ' danger' : '') + '" id="fxAdj">' + (c.adjust.on ? 'Retirer' : 'Remettre') + '</button>' : '') + '</div>' : '') +
        MVs.filter(function (m) { return m.acct === c.id; }).slice(0, 60).map(function (m) { return '<div class="item"><span class="grow">' + esc(m.label) + '<div class="small muted">' + esc(quand(m.t)) + ' · ' + esc(NAME[m.acc] || m.acc) + (m.by ? ' · par ' + esc(String(m.by).split('@')[0]) : '') + '</div>' + (m.v && m.amt < 0 ? '<div data-vl="' + esc(m.v) + '"></div>' : '') + '</span><b style="color:var(--' + (m.amt < 0 ? 'orange' : 'vert') + ')">' + (m.amt > 0 ? '+ ' : '− ') + a.fmt(Math.abs(m.amt)) + ' F</b></div>'; }).join('') +
        (moved(c) ? '<div class="item"><span class="grow muted">Total des ventes, paiements et sorties</span><span>' + (moved(c) < 0 ? '− ' : '+ ') + a.fmt(Math.abs(moved(c))) + ' F</span></div>' : '') +
        '<div class="item"><b class="grow">Solde actuel</b><b style="font-size:18px' + (cur < 0 ? ';color:#c1502a' : '') + '">' + F(cur) + '</b></div></div>' +
        (false ? '<div class="at-sec">Corriger ce solde</div><div class="field"><span>Comment</span><div class="roles">' +
          [['fixe', 'Écrire le solde juste', 'Le logiciel calcule la différence'], ['plus', 'Ajouter une somme', 'Une entrée oubliée'], ['moins', 'Retirer une somme', 'Une sortie oubliée']].map(function (o, i) { return '<label class="choice"><input type="radio" name="fx" value="' + o[0] + '"' + (i === 0 ? ' checked' : '') + '><b>' + o[1] + '</b><span class="small muted" style="display:block">' + o[2] + '</span></label>'; }).join('') + '</div></div>' +
          '<label class="field"><span id="fxL">Solde juste (F), négatif possible</span><input class="input" id="fxA" type="number" inputmode="numeric"></label>' +
          '<label class="field"><span>Motif de la correction *</span><input class="input" id="fxR" maxlength="160" placeholder="ex. encaissements non notés en 2025"></label>' +
          '<div class="item"><span class="grow"><b>Nouveau solde</b></span><b id="fxN">—</b></div><button class="btn full" id="fxGo">Enregistrer la correction</button>' : '<div class="small muted" style="margin-top:8px">Un solde ne se corrige plus à la main : chaque entrée et chaque sortie d\'argent est enregistrée avec son auteur, sa date et son compte.</div>') +
        '<button class="btn ghost full" id="fxC" style="margin-top:8px">Fermer</button>',
        function (sh, close) {
          sh.querySelector('#fxC').onclick = close; if (y0) sh.scrollTop = y0;
          if (c.avc && window.SU_AVANCE) window.SU_AVANCE.who(sh.querySelector('#fxW')); /* à qui est cet argent (v1007) */
          var EC = window.SU_ECH; if (isAgh(c) && EC && EC.versIn) EC.versIn(sh, c.id, function (r) {
            if (!r || r.st !== 'annule' || !r.back || snap) return; /* l'argent est revenu : le compte et cette fenêtre se refont tout de suite, à la même hauteur */
            window.SU_ACCT.again().then(function () { if (!document.body.contains(sh)) return; var y = sh.scrollTop; close(); setTimeout(function () { fixSheet(accs.filter(function (x) { return x.id === c.id; })[0] || c, y); }, 260); });
          });
          /* La TVA payée se note d'ici aussi (v996), par-dessus ; une fois noté, le compte et cette fenêtre se refont à la même hauteur. */
          var tv = sh.querySelector('#fxTv'); if (tv) tv.onclick = function () { window.SU_TVA.pay('', function () { window.SU_ACCT.again().then(function () { if (!document.body.contains(sh)) return; var y = sh.scrollTop; close(); setTimeout(function () { fixSheet(accs.filter(function (x) { return x.id === c.id; })[0] || c, y); }, 260); }); }); };
          if (!boss) return;
          var aj = sh.querySelector('#fxAdj'); if (aj) aj.onclick = function () { var on = !c.adjust.on; aj.disabled = true; db.collection('accounts').doc(c.id).update({ 'adjust.on': on, 'adjust.changedAt': Date.now(), 'adjust.changedBy': a.S.email }).then(function () { a.log('argent', a.myName() + (on ? ' a remis' : ' a retiré') + ' le rangement des paiements sans compte sur le compte ' + c.name); close(); a.toast(on ? 'Rangement remis' : 'Rangement retiré'); }).catch(function (e) { aj.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
          sh.querySelectorAll('[data-ux]').forEach(function (b) { b.onclick = function () { close(); undoXfer(b.dataset.ux); }; });
          if (!sh.querySelector('#fxA')) return;
          var mode = function () { return sh.querySelector('input[name=fx]:checked').value; }, A$ = sh.querySelector('#fxA'), busy = false;
          var delta = function () { var v = Math.round(+A$.value || 0), m = mode(); if (A$.value === '') return null; return m === 'fixe' ? v - cur : m === 'plus' ? Math.abs(v) : -Math.abs(v); };
          var show = function () { var d = delta(); sh.querySelector('#fxL').textContent = mode() === 'fixe' ? 'Solde juste (F), négatif possible' : 'Somme (F)'; sh.querySelector('#fxN').textContent = d === null ? '—' : F(cur + d) + '  (' + (d < 0 ? '− ' : '+ ') + a.fmt(Math.abs(d)) + ' F)'; };
          A$.oninput = show; sh.querySelectorAll('input[name=fx]').forEach(function (r) { r.onchange = show; });
          sh.querySelector('#fxGo').onclick = function () {
            var d = delta(), why = sh.querySelector('#fxR').value.trim();
            if (d === null) return a.toast('Écrivez le montant'); if (!d) return a.toast('Le solde est déjà celui-là'); if (why.length < 4) return a.toast('Écrivez le motif de la correction');
            if (busy) return; busy = true;
            db.collection('accountFixes').add({ accId: c.id, accName: c.name, amount: d, before: cur, after: cur + d, reason: why, at: Date.now(), by: a.S.email, byName: a.myName() })
              .then(function () { a.log('argent', a.myName() + ' a corrigé le compte ' + c.name + ' : ' + F(cur) + ' → ' + F(cur + d) + ' (' + why + ')'); close(); a.toast('Correction enregistrée'); })
              .catch(function (e) { busy = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    };
    /* Transfert d'un compte à un autre (gérant seulement) : deux lignes liées, une sortie et une entrée. Rien ne s'efface : annuler ajoute les deux lignes inverses. */
    var writeXfer = function (from, to, amt, why, cancelOf, mode) {
      var b = db.batch(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6), now = Date.now(), base = { reason: why, at: now, by: a.S.email, byName: a.myName(), kind: 'transfert', xfer: id };
      if (mode) base.mode = mode; /* le moyen du transfert : espèces, Wave, Orange Money, BOA, CBAO (demande de Mandiaye, 07/12/2026) */
      if (cancelOf) base.cancelOf = cancelOf;
      b.set(db.collection('accountFixes').doc(), Object.assign({ accId: from.id, accName: from.name, peer: to.id, peerName: to.name, amount: -amt, before: bal(from), after: bal(from) - amt }, base));
      b.set(db.collection('accountFixes').doc(), Object.assign({ accId: to.id, accName: to.name, peer: from.id, peerName: from.name, amount: amt, before: bal(to), after: bal(to) + amt }, base));
      return b.commit();
    };
    window.SU_ACCT.mainDoc = function () { var tp = T0() ? accs.filter(function (c) { return c.top && c.restart; })[0] : null; if (tp) return Object.assign({}, tp, { startSplit: Object.assign({}, tp.restart.places || {}, { at: tp.restart.at, by: tp.restart.by, byName: tp.restart.byName }) }); return accs.filter(function (c) { return c.main && !c.closed; })[0] || null; };
    /* Un transfert entre un compte de versement et un compte de l'entreprise : l'argent quitte la personne (ou y retourne), donc « Où est l'argent » change. */
    window.SU_ACCT.fromHold = function () { var o = {}, t = T0(), H = {}; accs.forEach(function (c) { if (c.holder) H[c.id] = 1; }); if (t) fixes.forEach(function (f) { if (!(+f.at > t) || !f.xfer || H[f.accId] || !(H[f.peer] || isTva(f.peer)) || isTva(f.accId)) return; var k = NAME[f.mode] && f.mode !== 'virement' ? f.mode : 'especes'; o[k] = (o[k] || 0) + (+f.amount || 0); }); return o; };
    window.SU_ACCT.restart = function (now) { if (boss) restartSheet(accs, bal, now); };
    window.SU_ACCT.state = function () { return accs.map(function (c) { return { id: c.id, name: c.name, closed: !!c.closed, main: !!c.main, agro: !!c.agro, bal: Math.round(bal(c)) }; }); };
    window.SU_ACCT.xfer = function (fromId, toId, amt, why) { var f = accs.filter(function (c) { return c.id === fromId; })[0], t = accs.filter(function (c) { return c.id === toId; })[0]; if (!boss || !f || !t || !(amt > 0)) return Promise.reject(new Error('transfert')); return writeXfer(f, t, Math.round(amt), why); };
    var xferSheet = function () {
      var XL = accs.filter(function (c) { return !c.tva && !c.avc && (!c.closed || Math.round(bal(c))); }); /* le compte TVA ne sert qu'à la TVA (v983) */ if (XL.length < 2) return a.toast('Il faut au moins deux comptes');
      /* Rien n'est choisi d'avance (v987) : avant, les deux premiers comptes de la liste l'étaient. */ var opt = function () { return '<option value="">Choisir le compte</option>' + XL.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join(''); }, HA = window.SU_HOLDERS || {}, hOf = function (id) { var k = Object.keys(HA).filter(function (x) { return HA[x].acct === id; })[0]; return k ? { mail: k, h: HA[k] } : null; }, VO = [];
      db.collection('echanges').where('k', '==', 'argent').get().then(function (q) { q.forEach(function (d) { VO.push(d.data()); }); }).catch(function () {}); /* les versements signalés, pour ne pas compter deux fois le même argent */
      a.sheet('<h2>Transférer d\'un compte à un autre</h2><div class="small muted">L\'argent sort d\'un compte et entre dans l\'autre. Le total de l\'entreprise ne change pas.</div>' +
        '<label class="field"><span>Du compte</span><select class="input" id="xF">' + opt() + '</select></label><div class="note small" id="xH" hidden></div><label class="field"><span>Vers le compte</span><select class="input" id="xT">' + opt() + '</select></label>' +
        '<div class="field"><span>Moyen du transfert *</span><div class="seg" id="xM">' + accL().map(function (c) { return '<button type="button" data-m="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Montant (F) *</span><input class="input" id="xA" type="number" inputmode="numeric" min="0"></label><label class="field"><span>Raison *</span><input class="input" id="xR" maxlength="160" placeholder="ex. versement de la semaine"></label>' +
        '<div class="card list" id="xP"></div><button class="btn full" id="xGo" style="margin-top:10px">Enregistrer le transfert</button><button class="btn ghost full" id="xC" style="margin-top:8px">Fermer</button>',
        function (sh, close) {
          var $ = function (i) { return sh.querySelector('#' + i); }, busy = false, get = function (id) { return accs.filter(function (c) { return c.id === id; })[0]; };
          var show = function () { var f = get($('xF').value), t = get($('xT').value), m = Math.max(0, Math.round(+$('xA').value || 0)); $('xP').hidden = !f || !t; if (!f || !t) return;
            var ps = isAtel(f.id) && m ? partFix(RAW, { acct: f.id, peer: t.id, amt: m }).filter(function (x) { return get(x.id); }) : [], pt = ps.reduce(function (s, x) { return s + x.amt; }, 0);
            $('xP').innerHTML = [[f, -m], [t, m - pt]].concat(ps.map(function (x) { return [get(x.id), x.amt, x.k]; })).map(function (r) { return '<div class="item"><span class="grow">' + esc(r[0].name) + '<div class="small muted">' + (r[2] ? esc(r[2]) + ' : + ' + F(r[1]) + ' · ' : '') + 'avant : ' + F(bal(r[0])) + '</div></span><b>après : ' + F(bal(r[0]) + r[1]) + '</b></div>'; }).join(''); };
          /* L'argent des ventes de Cheikh et d'Elhadji va toujours à Saloum Agro : le compte est mis tout seul. Un versement déjà signalé se confirme, il ne se transfère pas en plus. */
          var wait = function (H) { return H ? VO.filter(function (v) { return v.vers && v.status === 'ouvert' && String(v.by || '').toLowerCase() === H.mail; }) : []; };
          $('xF').onchange = function () { var H = hOf(this.value), W = wait(H), g = agroAcct(); if (H && H.h.agro && g && get(g)) $('xT').value = g;
            $('xH').hidden = !H; if (H) $('xH').innerHTML = W.length ? '<b>Un versement attend déjà :</b> ' + W.map(function (v) { return a.fmt(v.amount) + ' F'; }).join(', ') + '. Touchez plutôt « Confirmer : j\'ai reçu l\'argent » dans Échanges : l\'argent passe tout seul dans le bon compte. Si vous le transférez ici aussi, il compte deux fois.' : (H.h.agro ? 'L\'argent de ses ventes va dans Saloum Agro. ' : '') + 'Le plus sûr : ' + esc(H.h.short || H.h.name || 'la personne') + ' note « J\'ai versé de l\'argent à Mandiaye », puis vous confirmez.'; show(); };
          $('xT').onchange = $('xA').oninput = show; show(); $('xC').onclick = close;
          $('xM').onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b) return; this.querySelectorAll('[data-m]').forEach(function (x) { x.classList.toggle('on', x === b); }); };
          var FE = window.SU_FRAIS(sh, { sel: '#xM', amt: function () { return Math.max(0, Math.round(+$('xA').value || 0)); }, act: 'commun', acct: function () { var f = get($('xF').value); return f && !f.tva ? f.id : ''; }, what: function () { return 'transfert ' + ((get($('xF').value) || {}).name || '') + ' → ' + ((get($('xT').value) || {}).name || ''); } }); /* frais de paiement (v1002) */
          $('xGo').onclick = function () {
            var f = get($('xF').value), t = get($('xT').value), m = Math.max(0, Math.round(+$('xA').value || 0)), why = $('xR').value.trim();
            var mb = sh.querySelector('#xM .on'), md = mb ? mb.dataset.m : '';
            if (!f) return a.toast('Choisissez le compte d\'où sort l\'argent'); if (!t) return a.toast('Choisissez le compte où va l\'argent'); if (f.id === t.id) return a.toast('Choisissez deux comptes différents'); if (!md) return a.toast('Choisissez le moyen : espèces, Wave, Orange Money ou banque'); if (!m) return a.toast('Écrivez le montant'); if (why.length < 4) return a.toast('Écrivez la raison');
            if (busy) return;
            /* Vérifiez avant d'enregistrer (v987). */
            var H = hOf(f.id), WN = [], old = RAW.filter(function (x) { return x.accId === f.id && x.peer === t.id && x.xfer && Math.round(+x.amount) === -m && Date.now() - (+x.at || 0) < 3 * 864e5 && !x.cancelOf && !RAW.some(function (y) { return y.cancelOf === x.xfer; }); })[0], VC = H ? VO.filter(function (v) { return v.vers && v.status === 'confirme' && String(v.by || '').toLowerCase() === H.mail && Math.round(+(v.paidAmount || v.amount)) === m && Date.now() - ms(v.doneAt || v.at) < 3 * 864e5; })[0] : null, dT = function (x) { return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(ms(x))); };
            if (wait(H).length) WN.push('<b>Un versement de ' + esc(f.name) + ' attend votre confirmation</b> (' + wait(H).map(function (v) { return a.fmt(v.amount) + ' F'; }).join(', ') + '). Confirmez-le dans Échanges au lieu de transférer : sinon le même argent compte deux fois.');
            if (VC) WN.push('<b>Déjà fait ?</b> Vous avez confirmé un versement de la même somme le ' + dT(VC.doneAt || VC.at) + ' : l\'argent est déjà passé tout seul.');
            if (old) WN.push('<b>Déjà fait ?</b> Le même transfert (' + F(m) + ', mêmes comptes) est noté le ' + dT(+old.at) + '.');
            if (H && H.h.agro && t.id !== agroAcct()) WN.push('<b>Mauvais compte ?</b> L\'argent des ventes de Saloum Agro va dans Saloum Agro, pas dans « ' + esc(t.name) + ' ».');
            if (m > Math.round(bal(f))) WN.push('<b>Pas assez d\'argent dans ce compte.</b> « ' + esc(f.name) + ' » a ' + F(bal(f)) + ' : il passerait à ' + F(bal(f) - m) + '.');
            if (window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: md, a: m }], noPlace: true, to: f.name + ' → ' + t.name, what: 'Transfert', warn: WN })) return;
            busy = true;
            writeXfer(f, t, m, why, '', md).then(function () { a.log('argent', a.myName() + ' a transféré ' + a.fmt(m) + ' F (' + NAME[md] + ') du compte ' + f.name + ' vers ' + t.name + ' (' + why + ')'); close(); a.toast('Transfert enregistré'); FE.save(); })
              .catch(function (e) { busy = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    };
    var undoXfer = function (xid) {
      var pair = RAW.filter(function (f) { return f.xfer === xid; }), out = pair.filter(function (f) { return f.amount < 0; })[0], inn = pair.filter(function (f) { return f.amount > 0; })[0];
      if (!out || !inn) return; var from = accs.filter(function (c) { return c.id === out.accId; })[0], to = accs.filter(function (c) { return c.id === inn.accId; })[0]; if (!from || !to) return;
      a.sheet('<h2>Annuler ce transfert ?</h2><div class="small muted">' + a.fmt(inn.amount) + ' F de ' + esc(from.name) + ' vers ' + esc(to.name) + '. L\'argent revient dans le premier compte. Le transfert et son annulation restent écrits.</div><label class="field"><span>Raison *</span><input class="input" id="uxR" maxlength="160"></label><button class="btn danger full" id="uxGo">Oui, annuler le transfert</button><button class="btn ghost full" id="uxNo" style="margin-top:8px">Non</button>',
        function (sh, close) {
          var busy = false; sh.querySelector('#uxNo').onclick = close;
          sh.querySelector('#uxGo').onclick = function () {
            var why = sh.querySelector('#uxR').value.trim(); if (why.length < 4) return a.toast('Écrivez la raison'); if (busy) return; busy = true;
            writeXfer(to, from, inn.amount, why, xid).then(function () { a.log('annulation', a.myName() + ' a annulé le transfert de ' + a.fmt(inn.amount) + ' F de ' + from.name + ' vers ' + to.name + ' (' + why + ')'); close(); a.toast('Transfert annulé'); })
              .catch(function (e) { busy = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
        });
    };
    /* Responsable agro : les comptes de Saloum Agro tels que calculés par le gérant (agroView/ledger), dessinés exactement pareil. */
    if (snap) {
      MVs = []; accs = snap.map(function (c, i) {
        var base = 0; (c.moves || []).forEach(function (m) { if (m.src === 'base') base += +m.amt || 0; else MVs.push({ t: m.t, amt: m.amt, label: m.label, by: m.by, acc: m.acc, src: m.src, v: m.v || '', acct: c.id }); });
        return { id: c.id, name: c.name, agro: !!c.agro, holder: !!c.holder, closed: !!c.closed, opening: base, order: i };
      });
      MVs.sort(function (x, y) { return y.t - x.t; }); draw(); return function () {};
    }
    a.sub(db.collection('accounts').onSnapshot(function (q) { accs = []; q.forEach(function (d) { accs.push(Object.assign({ id: d.id }, d.data())); }); accs.sort(function (x, y) { return (x.order || 0) - (y.order || 0); }); accs = withAvc(accs);
      /* Le nouveau départ vient d'être enregistré (ici ou sur un autre appareil) : tout le calcul est refait avec les nouveaux comptes. */
      var c0 = CUT(); AC.list = accs.slice(); AC.p = Promise.resolve(AC.list); if (CUT() !== c0 && window.SU_ACCT.again) window.SU_ACCT.again(); refix(); draw(); }, function () { el.innerHTML = ''; }));
    a.sub(db.collection('accountFixes').onSnapshot(function (q) { RAW = []; q.forEach(function (d) { RAW.push(d.data()); }); refix(); draw(); }, function () {}));
    return function (m) { RMV = m || []; refix(); draw(); };
  }

  /* Repartir des vrais soldes (Cheikh et Mandiaye, 25/12/2026, v979). Gérant seulement. On écrit l'argent compté à chaque endroit, puis on le partage entre les comptes ;
     les deux totaux doivent être les mêmes. « Avant et après » montre tout avant d'enregistrer. Les anciens soldes restent écrits (was) et le journal garde une ligne. */
  function restartSheet(accs, bal, now) {
    var a = A(), esc = a.esc, db = a.db, F = function (v) { return (v < 0 ? '− ' : '') + a.fmt(Math.abs(Math.round(v))) + ' F'; }, op = accs.filter(function (c) { return !c.closed; }), by = function (f) { return op.filter(f)[0]; };
    var su = by(function (c) { return c.id === 'acc-suns' || (c.suns && !c.labor && !c.diag); }), sa = by(function (c) { return c.sa; }) || by(function (c) { return c.main && !(su && c.id === su.id); }) || by(function (c) { return c.id === 'acc-sauto'; });
    var lab = function (k, co) { return by(function (c) { return c[k] && (c.co || 'SA') === co; }); };
    if (!su || !sa) return a.toast('Comptes introuvables : appelez Cheikh');
    var N1 = 'Saloum Univers Services Groupe', N2 = 'Saloum Automobile', L = [
      ['suns', N1, 'son propre argent', su, su.id, { top: true, co: 'SUNUS' }], ['agro', 'Saloum Agro', '', by(function (c) { return c.agro && !c.holder; }), 'acc-map', {}],
      ['mo1', 'Main d\'œuvre', N1, lab('labor', 'SUNUS'), 'acc-mo-suns', { labor: true, co: 'SUNUS', name: 'Main d\'œuvre · ' + N1, order: 41 }], ['di1', 'Diagnostic', N1, lab('diag', 'SUNUS'), 'acc-diag-suns', { diag: true, co: 'SUNUS', name: 'Diagnostic · ' + N1, order: 42 }],
      ['sa', N2, 'son propre argent', sa, sa.id, { sa: true, co: 'SA', name: N2 }], ['mo2', 'Main d\'œuvre', N2, lab('labor', 'SA'), 'acc-mo', { labor: true, co: 'SA', name: 'Main d\'œuvre · ' + N2 }], ['di2', 'Diagnostic', N2, lab('diag', 'SA'), 'acc-diag', { diag: true, co: 'SA', name: 'Diagnostic · ' + N2 }],
      ['tva', 'TVA', 'à part, à verser au Trésor : ce n\'est pas l\'argent de l\'entreprise', by(function (c) { return c.tva; }), 'acc-tva', {}]];
    var PL = ACC.concat([ACQ]), inp = function (k, n, sm) { return '<label class="field"><span>' + esc(n) + (sm ? '<small class="muted" style="display:block;font-weight:400">' + esc(sm) + '</small>' : '') + '</span><input class="input" data-r="' + k + '" type="number" inputmode="numeric" placeholder="0"></label>'; };
    a.sheet('<h2>Repartir des vrais soldes</h2><div class="note">Comptez d\'abord l\'argent partout. Les comptes repartiront de ces montants. Les comptes de versement (Cheikh, Elhadji, Abdoulaye) ne changent pas : ne comptez pas l\'argent qui est encore chez eux. La TVA est à part, à la fin : retirez-la des endroits.</div>' +
      '<div class="at-sec">1. Où est l\'argent</div>' + PL.map(function (c) { return inp('p-' + c[0], c[1], BKCO[c[0]] || (c[0] === 'cheque' ? 'reçus, pas encore déposés' : '')); }).join('') + '<div class="card list"><div class="item"><b class="grow">Total compté</b><b id="rsP">0 F</b></div></div>' +
      '<div class="at-sec">2. À quel compte est cet argent</div>' + L.filter(function (x) { return x[0] !== 'tva'; }).map(function (x) { return inp('c-' + x[0], x[1], x[2]); }).join('') +
      '<div class="card list"><div class="item"><span class="grow muted">Total des comptes</span><b id="rsC">0 F</b></div><div class="item"><b class="grow">Reste à partager</b><b id="rsD">0 F</b></div></div><div class="at-sec">3. La TVA, à part</div>' + inp('c-tva', 'TVA', 'à verser au Trésor : ce n\'est pas l\'argent de l\'entreprise') +
      '<button class="btn full" id="rsGo" style="margin-top:8px">Voir avant et après</button><button class="btn ghost full" id="rsNo" style="margin-top:8px">Fermer</button>', function (sh, close) {
        var v = function (k) { return Math.round(+sh.querySelector('[data-r="' + k + '"]').value || 0); }, tP = function () { return PL.reduce(function (t, c) { return t + v('p-' + c[0]); }, 0); }, tC = function () { return L.reduce(function (t, x) { return t + (x[0] === 'tva' ? 0 : v('c-' + x[0])); }, 0); };
        var show = function () { var d = tP() - tC(); sh.querySelector('#rsP').textContent = F(tP()); sh.querySelector('#rsC').textContent = F(tC()); var e = sh.querySelector('#rsD'); e.textContent = d ? F(d) : 'rien, c\'est juste'; e.style.color = d ? '#c1502a' : '#24561c'; };
        sh.querySelectorAll('[data-r]').forEach(function (n) { n.oninput = show; }); show(); sh.querySelector('#rsNo').onclick = close;
        sh.querySelector('#rsGo').onclick = function () {
          var t = tP(), d = t - tC(); if (!t) return a.toast('Écrivez l\'argent compté'); if (d) return a.toast(d > 0 ? 'Il reste ' + F(d) + ' à partager entre les comptes' : 'Les comptes dépassent l\'argent compté de ' + F(-d));
          var wasA = accs.filter(function (c) { return !c.holder && (Math.round(bal(c)) || !c.closed); }).map(function (c) { return { id: c.id, n: c.name || c.id, v: Math.round(bal(c)) }; });
          var line = function (n, b, f) { return '<div class="item"><span class="grow">' + esc(n) + '<div class="small muted">avant : ' + (b == null ? 'nouveau compte' : F(b)) + '</div></span><b>' + F(f) + '</b></div>'; };
          a.sheet('<h2>Avant et après</h2><div class="small muted">Rien n\'est encore enregistré. Vérifiez chaque ligne.</div><div class="at-sec">Où est l\'argent</div><div class="card list">' + PL.map(function (c) { return line(c[1], c[0] in now ? now[c[0]] : c[0] === 'cheque' ? 0 : null, v('p-' + c[0])); }).join('') + '<div class="item"><b class="grow">Total</b><b>' + F(t) + '</b></div></div>' +
            '<div class="at-sec">Les comptes</div><div class="card list">' + L.filter(function (x) { return x[0] !== 'tva'; }).map(function (x) { return line(x[1] + (x[2] && /^(mo|di)/.test(x[0]) ? ' · ' + x[2] : ''), x[3] ? bal(x[3]) : null, v('c-' + x[0])); }).join('') + '<div class="item"><b class="grow">Total</b><b>' + F(t) + '</b></div>' + '</div><div class="at-sec">La TVA, à part</div><div class="card list">' + L.filter(function (x) { return x[0] === 'tva'; }).map(function (x) { return line('TVA, à verser au Trésor', x[3] ? bal(x[3]) : null, v('c-tva')); }).join('') + '</div>' +
            '<div class="small muted" style="margin-top:8px">Les mouvements d\'avant ne se verront plus dans ces comptes. Les factures, les paiements et les dépenses restent, et le journal garde les anciens soldes.</div>' +
            '<button class="btn full" id="rvGo" style="margin-top:10px">Enregistrer les vrais soldes</button><button class="btn ghost full" id="rvNo" style="margin-top:8px">Revenir et corriger</button>', function (s2, close2) {
              var busy = false; s2.querySelector('#rvNo').onclick = close2;
              s2.querySelector('#rvGo').onclick = function () {
                if (busy) return; busy = true; var b = db.batch(), at = Date.now(), me = { at: at, by: a.S.email, byName: a.myName() }, places = { total: t }; PL.forEach(function (c) { places[c[0]] = v('p-' + c[0]); });
                L.forEach(function (x) {
                  var up = Object.assign({}, x[5], { restart: Object.assign({ bal: v('c-' + x[0]) }, me) }); if (x[0] === 'suns') { up.restart.places = places; up.restart.was = { places: now, accs: wasA }; }
                  if (x[3]) { if (x[3].restart) up.restartOld = (x[3].restartOld || []).concat([x[3].restart]).slice(-20); b.update(db.collection('accounts').doc(x[3].id), up); }
                  else b.set(db.collection('accounts').doc(x[4]), Object.assign({ name: x[1], closed: false, opening: 0, createdAt: at }, up));
                });
                b.commit().then(function () {
                  a.log('argent', a.myName() + ' est reparti des vrais soldes : ' + PL.map(function (c) { return c[1] + ' ' + F(places[c[0]]); }).join(', ') + ' · total ' + F(t) + ' · TVA à part ' + F(v('c-tva')) + ' · avant : ' + wasA.filter(function (x) { return x.v; }).map(function (x) { return x.n + ' ' + F(x.v); }).join(', '));
                  close2(); close(); a.toast('Vrais soldes enregistrés');
                }).catch(function (e) { busy = false; a.toast('Refusé (' + (e.code || 'erreur') + ') : rien n\'a changé'); });
              };
            });
        };
      });
  }

  /* ---------- Déplacer l'argent d'un endroit à l'autre (v1035) ----------
     Cheikh, 30/12/2026 : « on doit pouvoir retirer de Wave ou Orange Money comme dans leurs vrais systèmes : envoyer à la banque, envoyer au mobile money depuis la banque, retirer en espèces à la banque
     ou du mobile money, et les calculs doivent toujours être justes », puis « tous les comptes et espèces doivent pouvoir se transférer de l'un vers l'autre » (dessin montré avant).
     1) Un déplacement = cashMoves type 'banque' (le dépôt en banque d'avant, que la base accepte déjà), avec to = l'endroit d'arrivée ; la même somme sort de acc et entre dans to, dans le même compte :
        le total de l'entreprise et le solde de chaque société ne changent pas. bank reste écrit pour un appareil pas encore à jour.
     2) amount = la somme arrivée. Les frais sont une vraie dépense (fd-<id>, « Frais bancaires et mobile money ») qui sort de l'endroit de départ, écrite dans le même lot : tout ou rien.
     3) Jamais plus que ce qu'il y a (relu juste avant d'écrire). 4) Annuler = le mouvement inverse (undo) et les frais annulés, avec un motif : rien n'est effacé. */
  var DEP = [], LIEU = { now: null, sp: {}, at: 0, fh: {}, mv: [] }, PLW = null;
  function isBk(k) { return k === 'banque' || k === 'cbao'; }
  function depSh(k) { return k === 'banque' ? 'la BOA' : k === 'cbao' ? 'la CBAO' : k === 'especes' ? 'les espèces' : k === 'cheque' ? 'les chèques' : NAME[k]; }
  function depTo(m) { return m.to && NAME[m.to] && m.to !== 'virement' ? m.to : m.bank === 'cbao' ? 'cbao' : 'banque'; }
  function depFl(x, y) { return NAME[x] + ' → ' + NAME[y]; }
  function depLab(m) { var x = m.acc, y = depTo(m); return m.undo ? 'Déplacement annulé' + (m.txt ? ' (' + m.txt + ')' : '') + ' · ' + depFl(y, x) : depFl(x, y) + (m.to ? (m.txt ? ' · ' + m.txt : '') : m.note ? ' · ' + m.note : ''); }
  function depOff(id) { return DEP.filter(function (m) { return m.undo === id; })[0]; }
  /* Les mots de la touche, comme dans Wave, Orange Money ou à la banque. */
  function depWord(x, y) {
    if (y === 'especes') return isBk(x) ? 'Retirer en espèces à la banque' : 'Retirer en espèces';
    if (isBk(y)) return (x === 'especes' || x === 'cheque' ? 'Déposer à ' : 'Envoyer à ') + depSh(y);
    return (x === 'especes' ? 'Déposer sur ' : 'Envoyer vers ') + NAME[y];
  }
  function depDest(x) { return ACC.filter(function (c) { return c[0] !== x && (x !== 'cheque' || isBk(c[0])); }); } /* un chèque se dépose seulement à la banque */
  function depF(v) { return (v < 0 ? '− ' : '') + A().fmt(Math.abs(Math.round(v))) + ' F'; }
  function depAgain() { if (window.SU_VERIF && window.SU_VERIF.fresh) window.SU_VERIF.fresh(); return window.SU_ACCT.again ? window.SU_ACCT.again() : Promise.resolve(); }

  /* Un endroit (Wave, espèces, une banque…) : ce qu'il y a, ce qu'on peut faire avec, le calcul depuis le comptage et chaque mouvement. */
  function placeSheet(k) {
    var a = A(), esc = a.esc, boss = !!a.S.manager, n = 40, dt = function (t, h) { return new Intl.DateTimeFormat('fr-FR', h ? { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Dakar' } : { dateStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(t)); };
    var html = function () {
      var L = LIEU.mv.filter(function (m) { return m.acc === k; }).sort(function (x, y) { return y.t - x.t; }), inn = 0, out = 0, sp = Math.round(+LIEU.sp[k] || 0), fh = Math.round(+LIEU.fh[k] || 0), now = LIEU.now ? LIEU.now[k] : null;
      L.forEach(function (m) { if (m.amt > 0) inn += m.amt; else out -= m.amt; });
      return (now == null ? '<div class="note">Le solde de départ n\'est pas encore réparti : voici seulement les mouvements.</div>' : '<div class="dpl-n' + (now < 0 ? ' neg' : '') + '">' + depF(now) + '</div>') +
        (boss ? '<div class="at-sec">Que voulez-vous faire ?</div><div class="card list">' + depDest(k).map(function (c) { return '<button type="button" class="item dpl-b" data-noic data-to="' + c[0] + '"><b class="grow">' + esc(depWord(k, c[0])) + '</b><span class="cm-go">›</span></button>'; }).join('') + '</div>' : '') +
        (now == null ? '' : '<div class="at-sec">Le calcul</div><div class="card list"><div class="item"><span class="grow">' + (LIEU.at ? 'Compté le ' + dt(LIEU.at) : 'Au départ') + '</span><b>' + depF(sp) + '</b></div><div class="item"><span class="grow">Entré depuis</span><b>+ ' + a.fmt(Math.round(inn)) + ' F</b></div>' + (fh ? '<div class="item"><span class="grow">Transferts avec les comptes de versement</span><b>' + (fh < 0 ? '− ' : '+ ') + a.fmt(Math.abs(fh)) + ' F</b></div>' : '') + '<div class="item"><span class="grow">Sorti depuis</span><b>− ' + a.fmt(Math.round(out)) + ' F</b></div><div class="item"><b class="grow">Il y a aujourd\'hui</b><b>' + depF(now) + '</b></div></div>') +
        '<div class="at-sec">Mouvements (' + L.length + ')</div><div class="card list">' + (L.length ? L.slice(0, n).map(function (m) {
          var D = m.dep && DEP.filter(function (x) { return x.id === m.dep; })[0], off = D && !D.undo && depOff(D.id), can = boss && D && !D.undo && !off;
          return '<div class="item"><div class="grow">' + (off ? '<s>' + esc(m.label) + '</s> <span class="badge out">annulé</span>' : esc(m.label)) + '<div class="small muted">' + esc(quand(m.t)) + (m.by ? ' · par ' + esc(String(m.by).split('@')[0]) : '') + (D && +D.fee ? ' · frais ' + a.fmt(D.fee) + ' F, notés à part' : '') + (D && D.ref ? ' · N° ' + esc(D.ref) : '') + '</div>' +
            (D && (D.files || []).length && a.filesHTML ? a.filesHTML(D.files) : '') + (can ? '<button type="button" class="btn sm ghost danger" data-un="' + esc(D.id) + '" style="margin-top:6px">Annuler</button>' : '') + '</div><b style="color:var(--' + (m.amt < 0 ? 'orange' : 'vert') + ')">' + (m.amt < 0 ? '− ' : '+ ') + a.fmt(Math.abs(Math.round(m.amt))) + ' F</b></div>'; }).join('') : '<div class="empty">Aucun mouvement depuis le comptage.</div>') + '</div>' +
        (L.length > n ? '<button type="button" class="btn ghost full" id="plM" style="margin-top:8px">Afficher plus</button>' : '');
    };
    a.sheet('<h2>' + esc(NAME[k]) + '</h2><div class="muted small">' + esc(BKCO[k] || (k === 'cheque' ? 'Chèques reçus, pas encore déposés' : 'Argent de l\'entreprise')) + (NX() ? ' · sans la TVA mise de côté' : '') + '</div><div id="plB"></div><button class="btn ghost full" id="plC" style="margin-top:10px">Fermer</button>', function (sh, close) {
      var box = sh.querySelector('#plB'), was = '', paint = function () { var h = html(); if (h !== was) { was = h; box.innerHTML = h; } }; paint();
      PLW = function () { if (document.body.contains(sh)) paint(); else PLW = null; }; if (a.onTop) a.onTop(sh, paint);
      sh.querySelector('#plC').onclick = close;
      box.onclick = function (e) { var b = e.target.closest('[data-to]'), u = e.target.closest('[data-un]'); if (b) return depSheet(k, b.dataset.to); if (u) return depUndo(DEP.filter(function (x) { return x.id === u.dataset.un; })[0]); if (e.target.closest('#plM')) { n += 80; paint(); } };
    });
  }

  function depSheet(from, to) {
    var a = A(), esc = a.esc, st = { hand: false, rd: 0, msg: '', fok: 0, ref: '' }; if (!a.S.manager) return a.toast('Réservé au gérant');
    var here = function (k) { return LIEU.now ? LIEU.now[k] || 0 : null; }, norm = function (k) { return isBk(k) ? 'virement' : k; };
    a.sheet('<h2>Déplacer l\'argent</h2><div class="small muted">L\'argent change d\'endroit. Le total de l\'entreprise ne change pas : seuls les frais sont retirés.</div>' +
      '<label class="field"><span>D\'où sort l\'argent</span><select class="input" id="dF"><option value="">Choisir</option>' + accL().map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === from ? ' selected' : '') + '>' + esc(c[1]) + (here(c[0]) == null ? '' : ' · ' + depF(here(c[0]))) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>Que faites-vous</span><select class="input" id="dT"></select></label>' +
      '<label class="field"><span>Somme (F) *</span><input class="input" id="dM" type="number" inputmode="numeric" min="1"></label>' +
      '<div class="field"><span>Le reçu (facultatif) : la somme et les frais se remplissent tout seuls</span><div id="dA"></div></div><div class="small" id="dMsg" hidden></div>' +
      '<div id="dFx"><label class="field"><span id="dEl">Frais (F) *</span><input class="input" id="dE" type="number" inputmode="numeric" min="0" placeholder="0 s\'il n\'y en a pas"></label>' +
      '<div id="dFy" hidden><label class="field"><span>Ces frais sont</span><select class="input" id="dH"><option value="plus">en plus de la somme</option><option value="dans">retirés de la somme</option></select></label>' +
      '<label class="field"><span>Payés par le compte</span><select class="input" id="dC"></select></label></div></div>' +
      '<label class="field"><span>Remarque (facultatif)</span><input class="input" id="dN" maxlength="100"></label>' +
      '<div class="card list" id="dS" aria-live="polite"></div><button class="btn full" id="dGo" style="margin-top:10px">Enregistrer</button><button class="btn ghost full" id="dX" style="margin-top:8px">Fermer</button>', function (sh, close) {
      var $ = function (i) { return sh.querySelector('#' + i); }, num = function (i) { return Math.max(0, Math.round(+$(i).value || 0)); }, cAct = false, busy = false;
      var X = function () { return $('dF').value; }, Y = function () { return $('dT').value; };
      var calc = function () { var m = num('dM'), f = X() === 'cheque' ? 0 : num('dE'), d = $('dH').value === 'dans'; return { m: m, f: f, out: d ? m : m + f, inn: d ? m - f : m }; };
      /* Le compte qui paie les frais : une banque paie ses propres frais (BOA : Saloum Automobile, CBAO : Saloum Univers Services Groupe) ; sinon la société de la banque d'arrivée, sinon ce qui est commun. */
      var accs = function () { var x = X(); return openList().filter(function (c) { return !c.holder && !c.avc && !c.tva && (!isBk(x) || bankOf(c.id) === x); }); };
      var fillC = function () { var l = accs(), b = isBk(X()) ? X() : isBk(Y()) ? Y() : '', d = b === 'banque' ? saAcct() : mainAcct(), old = $('dC').value; if (cAct && l.some(function (c) { return c.id === old; })) d = old; $('dC').innerHTML = l.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === d ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join(''); };
      var fillT = function (v) { var x = X(); $('dT').innerHTML = '<option value="">Choisir</option>' + (x ? depDest(x).map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === v ? ' selected' : '') + '>' + esc(depWord(x, c[0])) + '</option>'; }).join('') : ''); };
      var show = function () {
        var x = X(), y = Y(), c = calc(), h = here(x), g = here(y), free = x === 'especes'; $('dFx').hidden = x === 'cheque'; $('dEl').textContent = free ? 'Frais (F), s\'il y en a' : 'Frais écrits sur le reçu (F) *'; $('dFy').hidden = !c.f;
        $('dMsg').hidden = !(st.msg || st.rd); $('dMsg').innerHTML = st.rd ? 'Lecture du reçu…' : st.msg; $('dS').hidden = !(x && y && c.m);
        if (!(x && y && c.m)) return; var bad = h != null && c.out > h, row = function (t, s2, v) { return '<div class="item"><span class="grow">' + t + (s2 ? '<div class="small muted">' + s2 + '</div>' : '') + '</span><b>' + v + '</b></div>'; };
        $('dS').innerHTML = row('Sort : ' + esc(NAME[x]), h == null ? '' : bad ? 'il y a ' + depF(h) : 'avant ' + depF(h) + ', après ' + depF(h - c.out), '− ' + a.fmt(c.out) + ' F') + row('Arrive : ' + esc(NAME[y]), g == null ? '' : bad ? '' : 'avant ' + depF(g) + ', après ' + depF(g + c.inn), '+ ' + a.fmt(Math.max(0, c.inn)) + ' F') + (x === 'cheque' ? '' : row('Frais', c.f ? 'notés tout seuls dans Dépenses' : '', a.fmt(c.f) + ' F')) +
          (bad ? '<div class="item"><span class="grow dpl-r">' + esc(noTxt(x, h)) + '</span></div>' : '') + (isBk(x) && isBk(y) ? '<div class="item"><span class="grow small muted">L\'argent reste à la même société. S\'il doit passer à l\'autre société, faites aussi « Transférer », en haut de la page.</span></div>' : '');
      };
      var noTxt = function (x, h) { return (x === 'cheque' ? (h > 0 ? 'Seulement ' + depF(h) + ' de chèques attendent.' : 'Aucun chèque n\'attend.') : 'Il n\'y a que ' + depF(h) + ' dans ' + depSh(x) + '.') + (x === 'cheque' ? '' : ' Il y a plus en vrai ? Une entrée n\'est pas encore notée' + (NX() ? ', ou c\'est l\'argent de la TVA, compté à part.' : '.')); };
      /* Le reçu : Wave, Orange Money ou la banque disent ce qui est parti, arrivé, et les frais. Une somme déjà écrite n'est jamais changée : si elle ne va pas avec le reçu, on le dit. */
      var give = function (r) {
        var z = function (v) { return Math.max(0, Math.round(+v || 0)); }, eq = function (p, q) { return Math.abs(p - q) <= 1; }, s = z(r.envoye), g = z(r.recu), f = z(r.frais), t = z(r.montant), m = num('dM'), fee = function (v) { if (!st.hand) $('dE').value = v; };
        if (!f && g && s > g) f = s - g; if (f && !g && s) g = s - f; if (f && !s && g) s = g + f; if (r.numero) st.ref = String(r.numero).slice(0, 60);
        if (!m && (g || s || t)) { $('dM').value = m = g || s || t; $('dH').value = 'plus'; fee(f); st.msg = 'Lu sur le reçu. Vérifiez la somme et les frais.'; }
        else if (m && (eq(m, g) || (!g && !s && eq(m, t)))) { $('dH').value = 'plus'; fee(f); st.msg = f ? 'Le reçu montre ' + depF(f) + ' de frais, en plus.' : 'Pas de frais écrits sur ce reçu.'; }
        else if (m && f && eq(m, s)) { $('dH').value = 'dans'; fee(f); st.msg = 'Le reçu montre ' + depF(f) + ' de frais, retirés de la somme.'; }
        else if (g || s || t || f) { fee(f); st.msg = '<b class="dpl-r">Vérifiez.</b> Le reçu montre ' + depF(g || s || t) + (f ? ' et ' + depF(f) + ' de frais' : '') + ' ; vous avez écrit ' + depF(m) + '.'; }
        else st.msg = 'Je n\'arrive pas à lire ce reçu : écrivez la somme et les frais.';
      };
      var AT = a.attach($('dA'), 'depenses', { b: 'Joindre le reçu', on: function () { setTimeout(look, 0); } }), seen = '';
      var look = function () {
        var f = AT.get().slice(-1)[0], C = window.SU_CLIENTS, k = X() === 'especes' || !X() ? Y() : X(); if (!f || f.u === seen || !C || !C.waCall || k === 'cheque') return; seen = f.u; var u = f.u; st.rd = 1; show();
        C.waCall('/wa/preuve', { action: 'lire', u: u, m: norm(k) === 'especes' || !k ? 'virement' : norm(k), name: a.myName() }).then(function (j) { if (seen !== u) return; st.rd = 0; if (j && j.r) give(j.r); else st.msg = 'Je n\'arrive pas à lire ce reçu : écrivez la somme et les frais.'; show(); }, function () { if (seen !== u) return; st.rd = 0; st.msg = 'Reçu gardé, mais pas lu (réseau) : écrivez la somme et les frais.'; show(); });
      };
      $('dF').onchange = function () { var y = Y(); fillT(y); fillC(); show(); }; $('dT').onchange = function () { fillC(); show(); }; $('dC').onchange = function () { cAct = true; };
      $('dM').oninput = $('dH').onchange = show; $('dE').oninput = function () { st.hand = true; show(); }; $('dX').onclick = close;
      fillT(to); fillC(); show();
      $('dGo').onclick = function () {
        var b = this, x = X(), y = Y(), c = calc(), txt = $('dN').value.replace(/\s+/g, ' ').trim(); if (busy) return;
        if (!x) return a.toast('Choisissez d\'où sort l\'argent'); if (!y) return a.toast('Choisissez ce que vous faites avec cet argent'); if (!c.m) return a.toast('Écrivez la somme');
        if (AT.busy()) return a.toast('Attendez la fin de l\'envoi du reçu'); if (st.rd) return a.toast('Attendez : le reçu est en train d\'être lu');
        if (x !== 'especes' && x !== 'cheque' && $('dE').value === '') { $('dE').focus(); return a.toast('Écrivez les frais, ou 0 s\'il n\'y en a pas'); }
        if (c.f && (c.inn <= 0 || c.f >= c.m)) return a.toast('Les frais ne peuvent pas dépasser la somme');
        if (c.f > Math.max(1000, c.m * 0.05) && st.fok !== c.f) { st.fok = c.f; return a.toast('Frais de ' + depF(c.f) + ' pour ' + depF(c.m) + ' : c\'est beaucoup. Si c\'est juste, touchez encore.'); }
        if (c.f && !$('dC').value) return a.toast('Choisissez le compte qui paie les frais');
        var h = here(x); if (h != null && c.out > h) return a.toast(noTxt(x, h));
        if (st.ref && DEP.some(function (m) { return m.ref === st.ref && !m.undo && !depOff(m.id); })) return a.toast('Ce reçu (N° ' + st.ref + ') est déjà noté');
        var old = DEP.filter(function (m) { return m.acc === x && depTo(m) === y && !m.undo && !depOff(m.id) && Math.round(+m.amount) === c.inn && Date.now() - ms(m.at) < 864e5; })[0], W = old ? ['<b>Déjà fait ?</b> Le même déplacement est noté le ' + new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(ms(old.at))) + '.'] : [];
        if (window.SU_VERIF && window.SU_VERIF.gate(b, { lines: [{ m: x, a: c.out, n: NAME[x] }], raw: true, noPlace: true, what: depWord(x, y), to: depFl(x, y), warn: W })) return;
        busy = true; b.disabled = true; b.textContent = 'Vérification…'; var stop = function (t) { busy = false; b.disabled = false; b.textContent = 'Enregistrer'; if (t) a.toast(t); };
        /* Ce qu'il y a vraiment est relu juste avant d'écrire : une vente ou une dépense a pu changer ailleurs. */
        Promise.race([placesNow().catch(function () { return null; }), new Promise(function (ok) { setTimeout(function () { ok(null); }, 8000); })]).then(function (P) {
          if (P && c.out > (P[x] || 0)) { depAgain(); return stop(noTxt(x, P[x] || 0)); }
          var col = a.db.collection('cashMoves'), ref = col.doc(), bt = a.db.batch(), md = norm(x), fc = c.f ? $('dC').value : '', bA = isBk(x) ? x : isBk(y) ? y : '', ac = fc || (bA === 'banque' ? saAcct() : mainAcct()), files = AT.get();
          bt.set(ref, { type: 'banque', acc: x, to: y, bank: y === 'cbao' ? 'cbao' : 'banque', amount: c.inn, fee: c.f, feeExp: c.f ? 'fd-' + ref.id : '', acct: ac, txt: txt, ref: st.ref, files: files, note: depFl(x, y) + (txt ? ' · ' + txt : ''), by: a.S.email, byName: a.myName(), at: a.TS() });
          if (c.f) { var ag = AC.list.some(function (q) { return q.id === fc && q.agro; }), nm = 'Frais ' + ({ wave: 'Wave', om: 'Orange Money', virement: 'de banque' }[md] || 'de dépôt');
            bt.set(a.db.collection('expenses').doc('fd-' + ref.id), { files: files, cat: 'banque', act: ag ? 'agro' : fc === mainAcct() && !bA ? 'commun' : bankOf(fc) === 'cbao' ? 'suns' : 'auto', amount: c.f, date: new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()), mode: md, note: (nm + ' · ' + depFl(x, y) + ' (' + a.fmt(c.inn) + ' F)').slice(0, 160), photo: '', acct: fc, status: 'ok', by: a.S.email, byName: a.myName(), at: a.TS() }); }
          return bt.commit().then(function () {
            a.log('argent', a.myName() + ' a déplacé ' + a.fmt(c.inn) + ' F : ' + depFl(x, y) + (c.f ? ', frais ' + a.fmt(c.f) + ' F' : '') + (txt ? ' (' + txt + ')' : '')); close(); a.toast('Enregistré : ' + depFl(x, y) + (c.f ? ' · frais notés dans Dépenses' : '')); return depAgain(); });
        }).catch(function (e) { stop('Refusé (' + ((e && e.code) || 'réseau') + ') : rien n\'est enregistré'); });
      };
    });
  }

  function depUndo(D) {
    var a = A(), esc = a.esc; if (!D || !a.S.manager) return; var x = D.acc, y = depTo(D);
    a.sheet('<h2>Annuler ce déplacement ?</h2><div class="card list"><div class="item"><span class="grow"><b>' + esc(depFl(x, y)) + '</b><div class="small muted">' + esc(new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(ms(D.at)))) + ' · ' + esc(D.byName || D.by || '') + (+D.fee ? ' · frais ' + a.fmt(D.fee) + ' F' : '') + '</div></span><b>' + a.fmt(D.amount) + ' F</b></div></div>' +
      '<div class="small muted">L\'argent revient d\'où il était parti' + (+D.fee ? ', et ses frais sont annulés aussi' : '') + '. La trace reste.</div><label class="field"><span>Motif *</span><input class="input" id="duR" maxlength="120" placeholder="ex. noté deux fois"></label><button class="btn danger full" id="duGo">Oui, annuler</button><button class="btn ghost full" id="duNo" style="margin-top:8px">Non</button>', function (sh, close) {
      sh.querySelector('#duNo').onclick = close;
      sh.querySelector('#duGo').onclick = function () {
        var b = this, why = sh.querySelector('#duR').value.replace(/\s+/g, ' ').trim(), db = a.db; if (why.length < 4) return a.toast('Écrivez le motif'); b.disabled = true;
        Promise.all([db.collection('cashMoves').where('undo', '==', D.id).get(), D.feeExp ? db.collection('expenses').doc(D.feeExp).get() : null]).then(function (r) {
          if (r[0].size) { close(); a.toast('Déjà annulé'); return depAgain(); }
          var bt = db.batch(), e = r[1] && r[1].exists ? r[1].data() : null;
          bt.set(db.collection('cashMoves').doc(), { type: 'banque', acc: y, to: x, bank: x === 'cbao' ? 'cbao' : 'banque', amount: Math.round(+D.amount), acct: D.acct || '', txt: why, undo: D.id, note: 'Annulation : ' + why, by: a.S.email, byName: a.myName(), at: a.TS() });
          if (e && e.status !== 'annulee') bt.update(db.collection('expenses').doc(D.feeExp), { status: 'annulee', cancelReason: 'Déplacement annulé : ' + why, cancelBy: a.S.email, cancelByName: a.myName(), cancelAt: Date.now() });
          return bt.commit().then(function () { a.log('annulation', a.myName() + ' a annulé le déplacement de ' + a.fmt(D.amount) + ' F : ' + depFl(x, y) + ' · motif : ' + why); close(); a.toast('Annulé : l\'argent est revenu'); return depAgain(); });
        }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + ((e && e.code) || 'réseau') + ')'); });
      };
    });
  }

  /* Apport du patron, retrait du patron, écart de comptage : gérant seulement, motif obligatoire, écrit au journal, jamais effacé. Le dépôt à la banque est dans « Déplacer l'argent » (v1035) ;
     rien n'est choisi d'avance (avant : le dépôt). */
  function moveSheet(done) {
    var a = A();
    var opt = function (l, n) { return l.map(function (c, i) { return '<label class="choice"><input type="radio" name="' + n + '" value="' + c[0] + '"' + (i === 0 && n !== 'mt' ? ' checked' : '') + '><span><b>' + c[1] + '</b>' + (c[2] ? '<br><span class="small muted">' + c[2] + '</span>' : '') + '</span></label>'; }).join(''); };
    a.sheet('<h2>Mettre ou retirer de l\'argent</h2><div class="note">Réservé au gérant. Chaque ligne est signée, datée et notée au journal. Elle ne peut pas être effacée.</div>' +
      '<button type="button" class="btn ghost full" id="mDp" style="margin:8px 0">Déplacer l\'argent d\'un endroit à l\'autre</button>' +
      '<div class="field"><span>Quoi</span><div class="roles">' + opt([['apport', 'Apport', 'Le patron met de l\'argent dans l\'entreprise.'], ['retrait', 'Retrait', 'Le patron prend de l\'argent dans l\'entreprise.']].concat(a.S.manager ? [['ecart', 'Écart de comptage', 'L\'argent compté n\'est pas celui du logiciel. Réservé au gérant.']] : []), 'mt') + '</div></div>' +
      '<div class="field" id="mSens" hidden><span>Qu\'avez-vous trouvé en comptant</span><div class="roles">' + opt([['moins', 'Il manque de l\'argent', 'Le logiciel retire ce montant.'], ['plus', 'Il y a de l\'argent en trop', 'Le logiciel ajoute ce montant.']], 'ms') + '</div></div>' +
      '<div class="field"><span id="mAl">D\'où sort l\'argent</span><div class="roles">' + opt(accL(), 'ma') + '</div></div>' +
      '<div data-acct></div>' +
      '<label class="field"><span>Montant (F) *</span><input class="input" id="mA" type="number" inputmode="numeric" min="1"></label>' +
      '<label class="field"><span>Motif *</span><input class="input" id="mN" maxlength="120" placeholder="ex. argent du patron pour la caisse"></label><button class="btn full" id="mGo">Enregistrer</button>',
      function (el, close) {
        var v = function (n) { return (el.querySelector('input[name=' + n + ']:checked') || {}).value || ''; };
        el.querySelector('#mDp').onclick = function () { depSheet('', ''); }; /* par-dessus (règle du Retour) */
        window.SU_ACCT.mount(el, '');
        var sync = function () { var t = v('mt'); el.querySelector('#mAl').textContent = t === 'ecart' ? 'À quel endroit' : t === 'apport' ? 'Où entre l\'argent' : 'D\'où sort l\'argent'; el.querySelector('#mSens').hidden = t !== 'ecart'; el.querySelector('#mN').placeholder = t === 'ecart' ? 'ex. comptage du soir, il manque un billet' : 'ex. argent du patron pour la caisse'; };
        el.querySelectorAll('input[name=mt]').forEach(function (r) { r.onchange = sync; }); sync();
        var FE = window.SU_FRAIS(el, { sel: 'ma', dir: function () { return v('mt') === 'apport' ? 'in' : 'out'; }, amt: function () { return Math.round(+el.querySelector('#mA').value || 0); }, off: function () { return v('mt') === 'ecart'; }, act: 'commun', acct: function () { return window.SU_ACCT.read(el); }, what: function () { return (MOVE[v('mt')] || v('mt')).toLowerCase() + ', ' + el.querySelector('#mN').value.trim(); } });
        el.querySelector('#mGo').onclick = function () {
          var t = v('mt'), amt = Math.round(+el.querySelector('#mA').value || 0), why = el.querySelector('#mN').value.trim().slice(0, 120);
          if (!t) return a.toast('Choisissez : apport, retrait' + (a.S.manager ? ' ou écart de comptage' : ''));
          if (!(amt > 0)) return a.toast('Écrivez le montant');
          if (why.length < 4) return a.toast('Écrivez le motif');
          if (t === 'retrait' && window.SU_VERIF && window.SU_VERIF.gate(this, { lines: [{ m: v('ma'), a: amt, n: NAME[v('ma')] }], raw: true, what: MOVE[t], to: '' })) return;
          var b = this; b.disabled = true; var sens = t === 'ecart' ? v('ms') : '';
          a.db.collection('cashMoves').add(Object.assign(sens ? { sens: sens } : {}, { type: t, acc: v('ma'), to: '', amount: amt, acct: window.SU_ACCT.read(el) || window.SU_ACCT.auto(''), note: why, by: a.S.email, byName: a.myName(), at: a.TS() }))
            .then(function () { a.log('argent', a.myName() + ' : ' + (sens === 'moins' ? 'écart de comptage, il manquait' : sens === 'plus' ? 'écart de comptage, il y avait en trop' : (MOVE[t] || t) + ' de') + ' ' + a.fmt(amt) + ' F (' + NAME[v('ma')] + (window.SU_ACCT.name(window.SU_ACCT.read(el)) ? ', compte ' + window.SU_ACCT.name(window.SU_ACCT.read(el)) : '') + ') · motif : ' + why); close(); a.toast('Enregistré'); FE.save(); done && done(); })
            .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }
})();
