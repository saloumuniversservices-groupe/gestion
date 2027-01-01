/* Gestion SU — module Mon espace privé (demande du propriétaire Cheikh Tidjane MBOW, 09/12/2026 : « je veux des rubriques pour moi seulement,
   personne d'autre ne doit les voir »). Visible seulement pour son compte (PRIVE_OWNER) : ni le gérant, ni les propriétaires, ni l'équipe.
   Une seule collection `prive`, que les règles de la base n'ouvrent qu'à ce compte. Deux rubriques (il l'a précisé : « c'est pour la gestion des robinets d'eau, et Wi-Fi Ngayen Daour ») : chacune a ses entrées d'argent, ses dépenses, ses pannes ou réparations et ses notes, avec le reste en caisse.
   Les fichiers joints vont dans R2 (`pieces/prive/`), jamais publics, ouverts seulement dans le logiciel. */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  window.SU_VIEWS = window.SU_VIEWS || {};
  var PRIVE_OWNER = 'mbow72816@gmail.com';
  /* Robinets d'eau en lecture seule pour Elhadji MBOW (demande du propriétaire, 12/12/2026 : « il peut voir aussi côté robinet », choix « voir seulement ») :
     il ne voit que la rubrique Robinets d'eau (jamais le Wi-Fi), sans rien changer ni envoyer. La règle de la base ne lui ouvre que les fiches t == 'eau'. */
  var EAU_VIEW = ['elhadjihabibou775929199@gmail.com'];
  var me = function () { var S = (A() || {}).S || {}; return String(S.email || '').toLowerCase(); };
  window.SU_PRIVE = { ok: function () { return me() === PRIVE_OWNER; }, eau: function () { return EAU_VIEW.indexOf(me()) >= 0; } };
  /* Rubrique Wi-Fi retirée de Mon espace privé (demande du propriétaire, 12/12/2026 : « cette page à côté de robinet, est-ce qu'on peut la retirer ») :
     le Wi-Fi se gère dans « Tickets Wi-Fi » (#/wifi, console complète comprise). Rien n'est effacé : ses entrées d'argent (t == 'wifi') restent dans la base. */
  var TABS = [['eau', 'Robinets d\'eau']];
  var KINDS = [['in', 'Entrée d\'argent'], ['out', 'Dépense'], ['panne', 'Panne ou réparation'], ['note', 'Note']];
  function day() { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(new Date()); }
  function fr(d) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1].slice(2) : ''; }

  window.SU_VIEWS.prive = function (arg) {
    var a = A(), esc = a.esc;
    var RO = !window.SU_PRIVE.ok() && window.SU_PRIVE.eau();
    if (!window.SU_PRIVE.ok() && !RO) { a.shell('prive', '<div class="empty">Cette page n\'existe pas.</div>'); return; }
    var tab = RO ? 'eau' : TABS.some(function (t) { return t[0] === arg; }) ? arg : 'eau', all = [], q = '';
    /* La mise en page est dans js/eaupage.js (31/12/2026 : « organiser cette page pour qu'elle soit plus propre », v1054) ; ici les données et les fenêtres. */
    a.shell('prive', window.SU_EAUPAGE.shell(RO, RO || TABS.length < 2 ? '<div id="pvT" hidden></div>' : '<div class="chips" id="pvT">' + TABS.map(function (t) { return '<button type="button" class="chip' + (t[0] === tab ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>'));
    var col = function () { return a.db.collection('prive'); };
    /* Règle du Retour (v954) : une fenêtre ouverte depuis une autre fenêtre s'ouvre par-dessus (on ne ferme plus la première pour ouvrir la suivante) :
       le Retour ramène à la fenêtre d'avant, à la même hauteur. La fenêtre du dessous se redessine sur place dès que ses chiffres changent :
       live(fenêtre, redessiner), appelé à chaque lecture de la base (liveRun). */
    var LV = [], live = function (el, f) { LV.push({ el: el, f: f }); };
    var liveRun = function () { LV = LV.filter(function (w) { return document.body.contains(w.el); }); LV.forEach(function (w) { try { w.f(); } catch (e) {} }); };
    /* Recherche : le nom du client sur ses reçus aussi (v1054 ; avant, seulement les titres et les textes : un nom ne trouvait pas ses reçus), la date et le moyen ; sans accents. */
    var nrm = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
    var mine = function () { var W = nrm(q).split(/\s+/).filter(Boolean); return all.filter(function (x) { if (x.t !== tab || x.k === 'robinet' || x.k === 'reglage') return false; var s = nrm([x.name, x.title, x.text, x.mode, x.by, x.period, fr(x.d)].join(' ')); return W.every(function (w) { return s.indexOf(w) >= 0; }); }); };
    /* La caisse : ce qui est entré et sorti, le plus récent en haut. */
    var cashL = function () { return all.filter(function (x) { return x.t === tab && (x.k === 'in' || x.k === 'out' || (x.k === 'panne' && x.amount)); }).sort(function (x, y) { return (y.d || '') !== (x.d || '') ? ((y.d || '') > (x.d || '') ? 1 : -1) : (y.at || 0) - (x.at || 0); }); };
    var openId = function (id) { var x = all.filter(function (z) { return z.id === id; })[0]; if (!x) return; if (x.k === 'releve') relOpen(x); else if (!RO) edit(x); };
    var draw = function () {
      /* Reçus du même jour dans l'ordre de ses fiches (demande du propriétaire, 10/12/2026 : « Omar Ndiaye en tête, Aly Diop en bas ») : n° du robinet, puis ordre d'enregistrement. */
      var L = mine().sort(function (x, y) { if ((x.d || '') !== (y.d || '')) return (y.d || '') > (x.d || '') ? 1 : -1; if (x.k === 'releve' && y.k === 'releve') return ordR(x, y); return (y.at || 0) - (x.at || 0); });
      var C = cashL(), tin = 0, tout = 0; C.forEach(function (x) { if (x.k === 'in') tin += +x.amount || 0; else tout += +x.amount || 0; });
      var due = 0, qui = 0; robs().forEach(function (r) { var c = acct(r).rest; if (c > 0) { due += c; qui++; } });
      window.SU_EAUPAGE.draw({ RO: RO, L: L, q: q, tin: tin, tout: tout, due: due, qui: qui, nb: robs().length, prix: reg().prix, unit: reg().unit, day: day(), fr: fr, st: relSt, kinds: KINDS, live: live, cash: cashL, open: openId,
        nPrt: RO ? 0 : toPrint().length, nSnd: RO ? 0 : unsent().length, add: function (k) { edit({ t: tab, d: day(), k: k }); },
        act: { epDue: function () { robList(true); }, eRob: function () { robList(); }, eRel: relSheet, eMsg: msgSheet, eNew: function () { robSheet(null); }, eReg: regSheet,
          ePrt: function () { window.SU_RELEVE.sendAll(relO(), toPrint()); }, eSnd: function () { window.SU_RELEVE.sendAll(relO(), unsent()); } } });
    };
    /* ---- Robinets d'eau : relevé des compteurs, calcul et reçu envoyé au client (demandes du 09/12/2026 : « faire le relevé à partir du logiciel,
       tout se calcule automatiquement, envoie la facture aux clients » ; « le relevé doit se calculer comme ceci et respecter les mêmes règles » :
       fiches de novembre 2026 = REÇU — Relevé du …, ancien relevé (date) et nouveau relevé en m³, consommation, tarif 175 FCFA / m³, montant,
       à payer avant le 15 de chaque mois, date limite ; sans ancien relevé : « Non facturé » ; sans nouveau relevé : rien n'est facturé). ---- */
    /* Ordre des fiches : n° du robinet (1, 2, 3…), puis ordre d'enregistrement ; les robinets sans numéro à la fin. */
    /* Rang choisi par le propriétaire (demande du 10/12/2026 : « mettre qui on veut où on veut ; un client mis au n° 2, Ibrahima Ndiaye prend le n° 3, ainsi de suite ») :
       champ `rang` du robinet ; sans rang, le n° du robinet. Un reçu suit le rang de son robinet. */
    var numOf = function (x) { var R = x.k === 'releve' ? (robOf(x.rid) || x) : x; if (+R.rang > 0) return +R.rang; var n = parseInt(String(R.num || ''), 10); return isNaN(n) ? 1e9 : n; };
    var ordR = function (x, y) { return (numOf(x) - numOf(y)) || ((x.at || 0) - (y.at || 0)) || String(x.name).localeCompare(String(y.name)); };
    var rangTag = function (x) { var n = numOf(x); return n < 1e9 ? n + '. ' : ''; };
    /* Met le robinet `id` au rang `n` et renumérote tous les autres 1, 2, 3… sans trou ni doublon. */
    var setRang = function (id, n) { var L = robs().filter(function (x) { return x.id !== id; }), me = { id: id }; n = Math.max(1, Math.min(L.length + 1, Math.round(+n) || L.length + 1)); L.splice(n - 1, 0, me);
      var B = a.db.batch(), k = 0; L.forEach(function (x, i) { if (x.id === id || +x.rang !== i + 1) { B.update(col().doc(x.id), { rang: i + 1 }); k++; } }); return k ? B.commit() : Promise.resolve(); };
    var robs = function () { return all.filter(function (x) { return x.t === 'eau' && x.k === 'robinet' && !x.off; }).sort(ordR); };
    /* Phrase sous le titre du reçu (demande du propriétaire, 10/12/2026), à la place de « Service de distribution d'eau ». */
    var NOM = 'Ndox moye thiosanou doundou gou sel';
    var reg = function () { var R = all.filter(function (x) { return x.t === 'eau' && x.k === 'reglage'; })[0] || {}; R = Object.assign({ prix: 175, delai: 15, unit: 'm³', nom: NOM, fixe: 0 }, R); if (!R.nom || /^Service de distribution d/.test(R.nom)) R.nom = NOM; return R; };
    var rels = function (r) { return all.filter(function (x) { return x.k === 'releve' && x.rid === r.id; }).sort(function (x, y) { return (y.d || '') + (y.at || 0) > (x.d || '') + (x.at || 0) ? 1 : -1; }); };
    /* Dernier index connu : le dernier relevé, sinon l'index de départ (vide = premier relevé, non facturé). */
    var lastOf = function (r) { var L = rels(r); if (L.length) return { v: +L[0].cur, d: L[0].d }; return r.idx0 != null && r.idx0 !== '' ? { v: +r.idx0, d: r.d0 || '' } : null; };
    /* prix : celui de ce client s'il en a un à part (`prix` de son robinet, ex. il arrose son jardin ; Cheikh, 31/12/2026, v1048), sinon le prix normal. */
    var calc = function (prev, cur, prix) { var R = reg(), c = Math.max(0, Math.round((cur - prev) * 1000) / 1000); return { conso: c, amount: Math.round(c * (+prix > 0 ? +prix : +R.prix || 0) + (+R.fixe || 0)) }; };
    /* Date limite : le jour n de chaque mois (le 15) ; relevé fait ce jour-là ou après → le n du mois suivant (demande du propriétaire, 09/12/2026). */
    var dueOf = function (d, n) { n = Math.min(28, Math.max(1, +n || 15)); var y = +d.slice(0, 4), m = +d.slice(5, 7); if (+d.slice(8, 10) >= n) { m++; if (m > 12) { m = 1; y++; } } return y + '-' + (m < 10 ? '0' : '') + m + '-' + (n < 10 ? '0' : '') + n; };
    var addDays = function (d, n) { var x = new Date((d || day()) + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    /* Compte exact de chaque client (demande du propriétaire, 10/12/2026 : « les clients peuvent donner 1 000 F, puis 400 F, encore 750 F ; chaque client avec sa façon de payer ») :
       chaque paiement est une entrée (k: 'in', rid = le robinet) ; tout ce que le client a donné paie ses reçus du plus ancien au plus récent ; ce qui dépasse est une avance. */
    var robOf = function (id) { return all.filter(function (x) { return x.k === 'robinet' && x.id === id; })[0]; };
    var pays = function (r) { var ids = {}; rels(r).forEach(function (x) { ids[x.id] = 1; }); return all.filter(function (x) { return x.t === 'eau' && x.k === 'in' && (x.rid === r.id || (x.rel && ids[x.rel])); }).sort(function (x, y) { return (y.d || '') + (y.at || 0) > (x.d || '') + (x.at || 0) ? 1 : -1; }); };
    var acct = function (r) {
      var L = rels(r).filter(function (x) { return !x.first && !x.hist && (+x.amount || 0) > 0; }).reverse(), P = pays(r), p = P.reduce(function (t, x) { return t + Math.round(+x.amount || 0); }, 0), left = p, f = 0, map = {};
      /* « Déjà payé avant » (paidBefore) : payé avant le logiciel, compté payé sans entrer dans la caisse. */
      L.forEach(function (x) { var m = Math.round(+x.amount || 0); f += m; if (x.paidBefore) { p += m; map[x.id] = { paid: m, rest: 0, before: true }; return; } var g = Math.min(m, left); left -= g; map[x.id] = { paid: g, rest: m - g }; });
      return { f: f, p: p, rest: Math.max(0, f - p), avance: Math.max(0, p - f), map: map, pays: P };
    };
    /* Où en est un reçu : payé, payé en partie (combien, reste combien) ou pas payé. */
    var relSt = function (x) { if (x.first) return { t: 'Premier relevé : non facturé' }; if (!(+x.amount > 0)) return { t: 'Rien à payer', paid: 0, rest: 0 }; /* rien consommé (v1047) */ if (x.hist) return { t: 'Repris des fiches d\'avant', paid: 0, rest: +x.amount || 0 };
      var r = robOf(x.rid), m = r && acct(r).map[x.id]; if (!m) return { t: x.paid ? 'Reçu payé ✅' : 'Reçu à payer', paid: x.paid ? +x.amount : 0, rest: x.paid ? 0 : +x.amount || 0 };
      return { paid: m.paid, rest: m.rest, t: m.before ? 'Payé avant ✅' : !m.rest ? 'Reçu payé ✅' : m.paid ? 'Payé ' + a.fmt(m.paid) + ' F · reste ' + a.fmt(m.rest) + ' F' : 'Reçu à payer' + (x.due ? ' avant le ' + fr(x.due) : '') }; };
    /* Noter ce que le client donne (n'importe quel montant, autant de fois qu'il veut). */
    function paySheet(r, x) {
      var c = acct(r), st = x ? relSt(x) : null, def = x ? (x.hist ? +x.amount || 0 : st.rest) : c.rest;
      a.sheet('<h2>' + esc(r.name) + ' a payé</h2><div class="small muted">Il doit en tout : <b>' + a.fmt(c.rest + (x && x.hist ? +x.amount || 0 : 0)) + ' F</b>' + (c.avance ? ' · avance déjà donnée : ' + a.fmt(c.avance) + ' F' : '') + '</div>' +
        '<div class="grid2f"><label class="field"><span>Montant reçu (F) *</span><input class="input" id="yA" type="number" inputmode="numeric" min="1" step="1" value="' + (def > 0 ? def : '') + '"></label>' +
        '<label class="field"><span>Moyen de paiement</span><select class="input" id="yM">' + ['Espèces', 'Wave', 'Orange Money', 'Autre'].map(function (m) { return '<option>' + m + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="grid2f"><label class="field"><span>Date</span><input class="input" id="yD" type="date" value="' + day() + '"></label>' +
        '<label class="field"><span>Payé par</span><select class="input" id="yB">' + [r.name, r.name2].filter(Boolean).concat(['Autre personne']).map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('') + '</select></label></div><div class="note" id="yN"></div>' +
        '<button class="btn full" id="yGo">Enregistrer le paiement</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, owe = c.rest + (x && x.hist ? +x.amount || 0 : 0);
          var note = function () { var v = Math.round(+$('yA').value || 0); $('yN').innerHTML = v > 0 ? (v >= owe ? (v > owe ? 'Tout est payé, avance de <b>' + a.fmt(v - owe) + ' F</b> pour le prochain reçu.' : 'Tout est payé.') : 'Il restera à payer : <b>' + a.fmt(owe - v) + ' F</b>.') : ''; };
          $('yA').oninput = note; note();
          $('yGo').onclick = function () { var v = Math.round(+$('yA').value || 0), b = this; if (v <= 0) return a.toast('Écrivez le montant reçu');
            b.disabled = true; var d = { owner: PRIVE_OWNER, t: 'eau', k: 'in', title: 'Eau · ' + r.name, amount: v, mode: $('yM').value, d: $('yD').value || day(), at: Date.now(), rid: r.id, by: $('yB').value };
            if (x) d.rel = x.id; d.recu = 'attente'; /* son reçu doit partir */
            /* Pas de réseau : le paiement est gardé dans le téléphone, on ne reste pas bloqué ; il s'enregistre quand le réseau revient, puis le relais envoie le reçu. */
            var tard = false, tm = setTimeout(function () { tard = true; close(); a.toast('Pas de réseau : le paiement est gardé dans le téléphone. Il s\'enregistre et le reçu part tout seul dès que le réseau revient.'); }, 9000);
            col().add(d).then(function (ref) { clearTimeout(tm); if (ref && ref.id) d.id = ref.id; return x && x.hist ? col().doc(x.id).update({ hist: false }) : null; })
              .then(function () { if (tard) return; close(); a.toast('Paiement noté : ' + a.fmt(v) + ' F'); setTimeout(function () { payDone(r, d); }, 500); }).catch(function (e) { clearTimeout(tm); b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
    /* Consommation anormale : plus de 3 fois la moyenne de ses relevés d'avant (ex. 283 m³ quand les autres font 10 à 30). */
    var odd = function (r, conso) { var L = rels(r).filter(function (x) { return +x.conso > 0; }).slice(0, 6); if (!L.length) return conso > 100; var m = L.reduce(function (s, x) { return s + (+x.conso || 0); }, 0) / L.length; return conso > Math.max(3 * m, m + 30); };
    function regSheet() {
      var R = reg();
      a.sheet('<h2>Prix de l\'eau</h2><div class="small muted">Chaque reçu se calcule avec ces règles.</div>' +
        '<label class="field"><span>Nom sur le reçu</span><input class="input" id="gN" maxlength="80" value="' + esc(R.nom) + '"></label>' +
        '<div class="grid2f"><label class="field"><span>Tarif unitaire (FCFA)</span><input class="input" id="gP" type="number" inputmode="decimal" min="0" step="any" value="' + esc(R.prix) + '"></label>' +
        '<label class="field"><span>Unité du compteur</span><select class="input" id="gU">' + ['m³', 'litre'].map(function (u) { return '<option' + (u === R.unit ? ' selected' : '') + '>' + u + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="grid2f"><label class="field"><span>Payer avant le (jour de chaque mois)</span><input class="input" id="gD" type="number" inputmode="numeric" min="0" value="' + esc(R.delai) + '"></label>' +
        '<label class="field"><span>Frais fixes par reçu (F, facultatif)</span><input class="input" id="gF" type="number" inputmode="numeric" min="0" value="' + esc(R.fixe || '') + '"></label></div>' +
        '<label class="field"><span>Numéro à appeler (sur le message WhatsApp)</span><input class="input" id="gC" type="tel" maxlength="40" placeholder="vide = 77 728 16 99" value="' + esc(R.tel || '') + '"></label>' +
        '<button class="btn full" id="gGo">Enregistrer</button>', function (el, close) {
          el.querySelector('#gGo').onclick = function () { var d = { owner: PRIVE_OWNER, t: 'eau', k: 'reglage', nom: el.querySelector('#gN').value.trim(), prix: +String(el.querySelector('#gP').value).replace(',', '.') || 0, unit: el.querySelector('#gU').value, delai: Math.round(+el.querySelector('#gD').value || 0), fixe: Math.round(+el.querySelector('#gF').value || 0), tel: el.querySelector('#gC').value.trim(), at: Date.now() };
            if (!(d.prix > 0)) return a.toast('Écrivez le tarif'); (R.id ? col().doc(R.id).set(d) : col().add(d)).then(function () { close(); a.toast('Règles enregistrées'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
    /* Messages des clients de l'eau sur le 76 260 07 92 (demande du propriétaire, 12/12/2026 : « personne, je réponds moi-même », « seulement dans Mon espace privé ») :
       le relais les garde à part (`eau-log/`, jamais dans Messages ni chez l'assistant) ; ici Cheikh les lit et répond (dans les 24 heures après le message du client, règle de WhatsApp). */
    function msgSheet() {
      var nm = function (n) { var r = robs().filter(function (x) { return [x.phone, x.phone2].some(function (p) { return p && nz(p) === n; }); })[0]; return r ? (nz(r.phone2) === n && r.name2 ? r.name2 + ' (' + r.name + ')' : r.name) : ''; };
      /* Même apparence et mêmes gestes que la rubrique Messages (demande du 30/12/2026, v1043) : js/eaumsg.js dessine, ici on donne les clients et leur compte. */
      window.SU_EAUMSG.open({
        people: function () { var L = []; robs().forEach(function (r) { [r.phone, r.phone2].forEach(function (p) { var k = p && nz(p); if (k) L.push({ k: k, n: nm(k) || r.name, due: acct(r).rest, id: r.id }); }); }); return L; },
        fiche: function (id) { var r = robOf(id); if (r) robSheet(r); },
        recus: recusDe, envoyer: recuVers
      });
    }
    /* Partager un reçu sans sortir de la discussion (Cheikh, 31/12/2026, capture d'une discussion : « à partir d'ici je dois pouvoir partager le reçu sans sortir d'ici », v1053) :
       les reçus et les paiements de ce numéro, le plus récent en haut (js/eaumsg.js les montre), puis l'envoi à ce seul numéro.
       libre = ce client a écrit depuis moins de 24 heures : la photo part tout de suite, sans attendre l'accord de Meta. */
    function recusDe(k) {
      var R = robs().filter(function (r) { return [r.phone, r.phone2].some(function (p) { return p && nz(p) === k; }); }), L = [];
      R.forEach(function (r) { var qui = R.length > 1 ? r.name : '';
        rels(r).forEach(function (x) { if (!x.first && +x.amount > 0) L.push({ id: x.id, t: 'Reçu du ' + fr(x.d), m: x.amount, s: relSt(x).t.replace(/^Reçu (.)/, '$1'), deja: !!x.sent, qui: qui, o: (x.d || '') + (x.at || 0) }); });
        pays(r).forEach(function (y) { L.push({ id: y.id, t: 'Paiement du ' + fr(y.d), m: y.amount, s: y.mode || '', qui: qui, o: (y.d || '') + (y.at || 0) }); }); });
      return L.sort(function (x, y) { return y.o > x.o ? 1 : -1; });
    }
    function recuVers(k, id, libre) {
      var x = all.filter(function (z) { return z.id === id; })[0], p = !!x && x.k === 'in', r = x && robOf(x.rid || (all.filter(function (z) { return z.id === x.rel; })[0] || {}).rid); if (!r) return Promise.reject({ error: 'reçu introuvable' });
      var nm = nz(r.phone) !== k && r.name2 ? r.name2 : r.name, tk = p ? payT(r, x) : billT(x);
      return tkPdf(tk).then(function (blob) { return waSend(k, nm, p ? payTtl(r, x) : billTtl(x), (p ? 'paiement-eau-' : 'recu-eau-') + (x.d || ''), blob, tk, '&disc=1' + (libre ? '&libre=1' : '')); }).then(function (q) { return q.json(); })
        .then(function (j) { if (!p) col().doc(x.id).update({ sent: Date.now() }).catch(function () {}); return { media: j.media || '', text: j.text || '' }; });
    }
    /* doit = seulement ceux qui doivent (« Les clients vous doivent » touché, v1054). */
    function robList(doit) {
      var tot = function () { var T = { f: 0, p: 0 }; if (doit) { var D = robs().map(function (r) { return acct(r).rest; }).filter(function (v) { return v > 0; }); return D.length ? D.length + (D.length > 1 ? ' clients doivent' : ' client doit') + ' en tout <b>' + a.fmt(D.reduce(function (t, v) { return t + v; }, 0)) + ' F</b>' : 'Tout est payé ✅'; }
        robs().forEach(function (r) { var c = acct(r); T.f += c.f; T.p += c.p; }); return robs().length + ' robinets · facturé ' + a.fmt(T.f) + ' F · payé ' + a.fmt(T.p) + ' F · <b>reste ' + a.fmt(T.f - T.p) + ' F</b>'; };
      a.sheet('<h2>' + (doit ? 'Clients qui doivent' : 'Robinets et comptes des clients') + '</h2><div class="small muted" id="rbT">' + tot() + '</div><input class="input" id="rbQ" type="search" placeholder="Chercher un client…" autocomplete="off" style="margin-top:8px">' + (RO || doit ? '<div style="height:8px"></div>' : '<button class="btn full" id="rbN" style="margin:8px 0">+ Nouveau client</button>') + '<div class="list" id="rbL"></div>', function (el, close) {
          var paint = function () { var q = el.querySelector('#rbQ').value.trim().toLowerCase(); el.querySelector('#rbL').innerHTML = robs().filter(function (r) { return (!doit || acct(r).rest > 0) && (!q || nrm(r.name).indexOf(nrm(q)) >= 0); }).map(function (r) { var l = lastOf(r), c = acct(r);
            return '<button type="button" class="item" data-r="' + esc(r.id) + '"><div class="grow"><b>' + rangTag(r) + esc(r.name) + '</b><div class="small muted">' + esc([r.num ? 'Robinet ' + r.num : '', r.phone ? '📱 ' + r.phone : 'pas de numéro', +r.prix > 0 ? 'son prix : ' + a.fmt(r.prix) + ' F' : ''].filter(Boolean).join(' · ')) + ' · dernier relevé : ' + (l ? esc(String(l.v)) + ' ' + esc(reg().unit) + (l.d ? ' (' + fr(l.d) + ')' : '') : 'aucun') + '</div></div><span class="badge">' + (c.rest > 0 ? 'doit ' + a.fmt(c.rest) + ' F' : 'à jour') + '</span></button>'; }).join('') || '<div class="empty">' + (doit && !q ? 'Personne ne doit rien.' : 'Aucun client trouvé.') + '</div>';
            [].forEach.call(el.querySelectorAll('[data-r]'), function (b) { b.onclick = function () { robSheet(robs().filter(function (r) { return r.id === b.dataset.r; })[0]); }; }); }; /* par-dessus : le Retour revient à cette liste */
          el.querySelector('#rbQ').oninput = paint; paint();
          if (el.querySelector('#rbN')) el.querySelector('#rbN').onclick = function () { robSheet(null); };
          live(el, function () { var y = el.scrollTop; el.querySelector('#rbT').innerHTML = tot(); paint(); el.scrollTop = y; });
        });
    }
    /* Fiche d'un client en lecture seule (Elhadji) : son compte, ses relevés et ses paiements, rien à changer. */
    function robView(r) {
      if (!r || !r.id) return; var c = acct(r), L = rels(r);
      a.sheet('<h2>' + esc(r.name) + '</h2><div class="small muted">' + esc([r.place, r.phone ? '📱 ' + r.phone : '', r.phone2 ? '📱 ' + r.phone2 + (r.name2 ? ' (' + r.name2 + ')' : '') : ''].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="grid2f"><div class="kpi"><div class="muted small">Facturé</div><b>' + a.fmt(c.f) + ' F</b></div><div class="kpi"><div class="muted small">Payé</div><b>' + a.fmt(c.p) + ' F</b></div></div>' +
        '<div class="note">' + (c.rest ? 'Reste à payer : <b>' + a.fmt(c.rest) + ' F</b>' : c.avance ? 'Tout est payé · avance : <b>' + a.fmt(c.avance) + ' F</b>' : 'Tout est payé ✅') + '</div>' +
        (L.length ? '<div class="card"><div class="card-h"><span>Ses relevés</span></div><div class="list">' + L.map(function (x) { return '<button type="button" class="item" data-rv="' + esc(x.id) + '"><div class="grow">' + fr(x.d) + ' · ' + (x.first ? 'premier relevé : ' + esc(String(x.cur)) : esc(String(x.prev)) + ' → ' + esc(String(x.cur)) + ' = ' + esc(String(x.conso)) + ' ' + esc(x.unit || 'm³')) + '<div class="small muted">' + esc(relSt(x).t) + '</div></div><b>' + (x.first ? '' : a.fmt(x.amount) + ' F') + '</b></button>'; }).join('') + '</div></div>' : '') +
        (c.pays.length ? '<div class="card"><div class="card-h"><span>Ses paiements</span></div><div class="list">' + c.pays.map(function (y) { return '<div class="item"><div class="grow">' + fr(y.d) + ' · ' + esc(y.mode || '') + (y.by ? ' · ' + esc(y.by) : '') + '</div><b>' + a.fmt(y.amount) + ' F</b></div>'; }).join('') + '</div></div>' : ''), function (el, close) {
          [].forEach.call(el.querySelectorAll('[data-rv]'), function (b) { b.onclick = function () { var x = L.filter(function (z) { return z.id === b.dataset.rv; })[0]; if (!x) return; relOpen(x); }; });
        });
    }
    /* Où est le reçu d'un paiement (champ `recu`, v1073). */
    var RECU = { attente: 'reçu pas encore parti : il part tout seul', parti: '✅ reçu envoyé au client', moi: '✅ reçu envoyé sur votre WhatsApp', non: 'reçu pas envoyé : « Voir le reçu », puis WhatsApp' };
    function robSheet(r) {
      if (RO) return robView(r);
      r = r || {}; var c = r.id ? acct(r) : null, L = r.id ? rels(r) : [];
      var accH = function () { return c ? '<div class="grid2f"><div class="kpi"><div class="muted small">Facturé</div><b>' + a.fmt(c.f) + ' F</b></div><div class="kpi"><div class="muted small">Payé</div><b>' + a.fmt(c.p) + ' F</b></div></div>' +
        '<div class="note">' + (c.rest ? 'Reste à payer : <b>' + a.fmt(c.rest) + ' F</b>' : c.avance ? 'Tout est payé · avance : <b>' + a.fmt(c.avance) + ' F</b>' : 'Tout est payé ✅') + '</div>' : ''; };
      var lsH = function () { return (L.length ? '<div class="card"><div class="card-h"><span>Ses relevés</span></div><div class="list">' + L.map(function (x) { return '<div class="item"><div class="grow">' + fr(x.d) + ' · ' + (x.first ? 'premier relevé : ' + esc(String(x.cur)) + ' (non facturé)' : esc(String(x.prev)) + ' → ' + esc(String(x.cur)) + ' = ' + esc(String(x.conso)) + ' ' + esc(x.unit || 'm³')) + '<div class="small muted">' + esc(relSt(x).t) + '</div></div><b>' + (x.first ? '' : a.fmt(x.amount) + ' F') + '</b></div>'; }).join('') + '</div></div>' : '') +
        (c && c.pays.length ? '<div class="card"><div class="card-h"><span>Ses paiements</span></div><div class="list">' + c.pays.map(function (y) { return '<div class="item"><div class="grow">' + fr(y.d) + ' · ' + esc(y.mode || '') + (y.by ? ' · ' + esc(y.by) : '') + (RECU[y.recu] ? '<div class="small muted">' + RECU[y.recu] + '</div>' : '') + '</div><b>' + a.fmt(y.amount) + ' F</b><button class="btn ghost sm" data-pv="' + esc(y.id || '') + '">Voir le reçu</button><button class="btn ghost sm" data-pp="' + esc(y.id || '') + '">Imprimer</button></div>'; }).join('') + '</div></div>' : ''); };
      a.sheet('<h2>' + (r.id ? esc(r.name) : 'Nouveau client (robinet)') + '</h2>' +
        (c ? '<div id="rAc">' + accH() + '</div><button class="btn full" id="rPay" style="margin-bottom:8px">Le client a payé</button>' : '') +
        '<div class="grid2f"><label class="field"><span>Nom du client *</span><input class="input" id="rN" maxlength="80" value="' + esc(r.name || '') + '"></label>' +
        '<label class="field"><span>Rang dans la liste (1 = en tête)</span><input class="input" id="rR" type="number" inputmode="numeric" min="1" step="1" value="' + (r.id ? robs().map(function (x) { return x.id; }).indexOf(r.id) + 1 : robs().length + 1) + '"></label></div>' +
        '<div class="small muted" style="margin:-4px 0 8px">Mettez-le où vous voulez : ceux qui sont à ce rang et après descendent d\'une place.<br>Deux clients du même nom ? Ajoutez 2, 3… à la fin du nom : ce chiffre ne s\'écrit pas sur le reçu.</div>' +
        '<div class="grid2f"><label class="field"><span>Téléphone WhatsApp (pour le reçu)</span><input class="input" id="rP" data-ctcname="rN" type="tel" inputmode="tel" maxlength="20" value="' + esc(r.phone || '') + '"></label>' +
        '<label class="field"><span>Numéro du robinet ou du compteur</span><input class="input" id="rM" maxlength="30" value="' + esc(r.num || '') + '"></label></div>' +
        '<div class="grid2f"><label class="field"><span>2e numéro WhatsApp (facultatif)</span><input class="input" id="rP2" data-ctcname="rN2" type="tel" inputmode="tel" maxlength="20" value="' + esc(r.phone2 || '') + '"></label>' +
        '<label class="field"><span>Nom de cette personne (ex. son fils)</span><input class="input" id="rN2" maxlength="80" value="' + esc(r.name2 || '') + '"></label></div>' +
        '<div class="small muted" style="margin:-4px 0 8px">Le reçu part aux deux numéros. Sans numéro : vous imprimez le reçu du relevé, et celui d\'un paiement arrive sur votre WhatsApp.</div>' +
        '<div class="grid2f"><label class="field"><span>Lieu (quartier, maison…)</span><input class="input" id="rL" maxlength="80" value="' + esc(r.place || '') + '"></label>' +
        '<label class="field"><span>Index de départ (0 si compteur neuf)</span><input class="input" id="rI" type="number" inputmode="decimal" min="0" step="any" value="' + esc(r.idx0 != null ? r.idx0 : '') + '"></label></div>' +
        '<label class="field"><span>Prix du ' + esc(reg().unit) + ' pour ce client (F), ex. il arrose son jardin</span><input class="input" id="rX" type="number" inputmode="decimal" min="0" step="any" placeholder="vide = prix normal, ' + esc(reg().prix) + ' F" value="' + esc(+r.prix > 0 ? r.prix : '') + '"></label>' +
        '<button class="btn full" id="rGo">Enregistrer</button><div id="rLs">' + lsH() + '</div>' +
        (r.id ? '<button class="btn ghost full" id="rOff" style="margin-top:8px">Ce robinet n\'est plus utilisé</button>' : ''), function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          /* Contacts du téléphone (demande du propriétaire, 10/12/2026 : « le téléphone doit proposer la liste des contacts au lieu de copier-coller ») :
             le sélecteur de contacts de Chrome Android ; le numéro et le nom choisis remplissent les cases. */
          var pick = function (tel, nm) { if (!(navigator.contacts && navigator.contacts.select)) return /iPhone|iPad|iPod/i.test(navigator.userAgent) && window.SU_CTCHELP ? window.SU_CTCHELP() : a.toast('Ce téléphone ne permet pas d\'ouvrir les contacts ici : écrivez le numéro');
            navigator.contacts.select(['name', 'tel'], { multiple: false }).then(function (L) { var c = L && L[0]; if (!c) return; var t = (c.tel || [])[0] || '', n = (c.name || [])[0] || '';
              if (!t) return a.toast('Ce contact n\'a pas de numéro'); $(tel).value = String(t).replace(/[^\d+]/g, ''); if (nm && n && !$(nm).value.trim()) $(nm).value = n; a.toast('Numéro ajouté : ' + t); }).catch(function () {}); };
          if ($('rPay')) $('rPay').onclick = function () { paySheet(r); }; /* par-dessus : le Retour revient à cette fiche, avec ce qu'on y a écrit */
          var wireP = function () { [].forEach.call(el.querySelectorAll('[data-pp],[data-pv]'), function (bt) { bt.onclick = function () { var y = (c.pays || []).filter(function (z) { return z.id === (bt.dataset.pp || bt.dataset.pv); })[0]; if (y) (bt.dataset.pp ? payPrint : payView)(r, y); }; }); }; wireP();
          /* Un paiement noté par-dessus : le compte et les listes se refont sur place ; les cases écrites ne sont pas touchées. */
          if (r.id) live(el, function () { if (!$('rAc') || !$('rLs')) return; c = acct(r); L = rels(r); var y = el.scrollTop; $('rAc').innerHTML = accH(); $('rLs').innerHTML = lsH(); wireP(); el.scrollTop = y; });
          $('rGo').onclick = function () { var iv = String($('rI').value).trim(), xv = +String($('rX').value).replace(',', '.'), d = Object.assign({}, r, { prix: xv > 0 && xv !== +reg().prix ? xv : null, owner: PRIVE_OWNER, t: 'eau', k: 'robinet', name: $('rN').value.trim(), phone: $('rP').value.replace(/[^\d+]/g, ''), phone2: $('rP2').value.replace(/[^\d+]/g, ''), name2: $('rN2').value.trim(), num: $('rM').value.trim(), place: $('rL').value.trim(), idx0: iv === '' ? null : +iv.replace(',', '.'), at: r.at || Date.now() }); delete d.id;
            if (d.name.length < 2) return a.toast('Écrivez le nom du client');
            var same = robs().filter(function (x) { return x.id !== r.id && ((d.num && x.num === d.num) || x.name.toLowerCase() === d.name.toLowerCase()); })[0];
            if (same && this.dataset.sure !== '1') { this.dataset.sure = '1'; return a.toast('« ' + same.name + ' » existe déjà : touchez encore pour enregistrer quand même'); }
            var ref = r.id ? col().doc(r.id) : col().doc(), rg = +$('rR').value || robs().length + 1;
            ref.set(d).then(function () { return setRang(ref.id, rg); }).then(function () { close(); a.toast('Robinet enregistré · rang ' + rg); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
          if ($('rOff')) $('rOff').onclick = function () { col().doc(r.id).update({ off: true }).then(function () { close(); a.toast('Retiré de la liste'); }); };
        });
    }
    /* Fait le relevé d'un robinet (aussi utilisé pour un relevé reçu sur WhatsApp, côté relais). */
    /* Premier relevé d'un client : facturé aussi (demande du propriétaire, 10/12/2026 : « ça doit être facturé parce que c'est une consommation ») :
       l'ancien chiffre est l'index de départ, sinon celui écrit dans « Faire le relevé » (0 pour un compteur neuf). */
    var relDoc = function (r, cur, dk, per, start, prix) { var R = reg(), px = +prix > 0 ? +prix : +r.prix > 0 ? +r.prix : +R.prix, l = lastOf(r) || (start != null ? { v: +start || 0, d: '' } : null), base = { owner: PRIVE_OWNER, t: 'eau', k: 'releve', rid: r.id, name: r.name, phone: r.phone || '', num: r.num || '', cur: cur, unit: R.unit, d: dk, period: per, at: Date.now() };
      if (!l) return Object.assign(base, { first: true, prev: null, conso: 0, amount: 0, paid: true });
      var x = calc(l.v, cur, px); return Object.assign(base, { prev: l.v, dPrev: l.d || '', conso: x.conso, prix: px, fixe: +R.fixe || 0, amount: x.amount, delai: +R.delai || 0, due: dueOf(dk, R.delai), paid: false }); };
    /* « Faire le relevé » (js/releve.js, refait le 31/12/2026, v1047) : les chiffres écrits restent gardés, tous les relevés s'enregistrent d'un seul coup, puis les reçus partent
       un par un. Ici : les clients, les calculs (inchangés), l'écriture et l'envoi. */
    function relO() {
      return { robs: robs(), reg: reg(), last: lastOf, calc: calc, odd: odd, fr: fr, day: day, make: function (r, v, d, per, px) { return relDoc(r, v, d, per, 0, px); },
        setPrix: function (r, v) { return col().doc(r.id).update({ prix: v || null }); },
        save: function (D) { var B = a.db.batch(); D.forEach(function (x) { var ref = col().doc(); B.set(ref, Object.assign({}, x)); x.id = ref.id; }); return B.commit(); },
        tel: function (x) { return dests(x).length > 0; }, print: printBills, /* client sans numéro : son reçu s'imprime (v1052) */
        send: sendBill, sent: function (x) { col().doc(x.id).update({ sent: Date.now() }).catch(function () {}); }, end: function () { if (document.getElementById('pvK')) draw(); } };
    }
    function relSheet() { if (!robs().length) return robSheet(null); window.SU_RELEVE.open(relO()); }
    /* Reçus jamais partis (pas d'Internet, téléphone éteint pendant l'envoi) : relevés des 45 derniers jours qui restent à payer. */
    function todo45() { var lim = addDays(day(), -45); return all.filter(function (x) { return x.t === 'eau' && x.k === 'releve' && !x.first && !x.hist && !x.paidBefore && +x.amount > 0 && (x.d || '') >= lim && !window.SU_RELEVE.busy(x.id) && robOf(x.rid) && relSt(x).rest > 0; }).sort(ordR); }
    function unsent() { return todo45().filter(function (x) { return !x.sent && dests(x).length; }); }
    /* Reçus à imprimer : clients sans numéro, pas encore imprimés (Cheikh, 31/12/2026 : « je ne veux plus recevoir les relevés sur mon numéro », v1052). */
    function toPrint() { return todo45().filter(function (x) { return !x.printed && !dests(x).length; }); }
    var pdfLib = null;
    function jsPDF() { if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF); if (pdfLib) return pdfLib; pdfLib = new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/jspdf.umd.min.js?v=4.2.1'; sc.onload = function () { ok(window.jspdf.jsPDF); }; sc.onerror = function () { pdfLib = null; ko(); }; document.head.appendChild(sc); }); return pdfLib; }
    /* Le reçu, comme les fiches de novembre 2026 : REÇU — Relevé du …, puis une ligne par information. */
    var tkPdf = function (t) { return ticket([].concat(t)); }; /* un ticket, ou plusieurs l'un après l'autre (une page chacun) */
    function billPdf(x) { return tkPdf([].concat(x).map(billT)); }
    /* « Client Essai 2 » : le chiffre distingue deux clients dans la liste, il ne s'écrit ni sur le reçu ni dans le message au client (Cheikh, 31/12/2026, v1055 ; js/releve.js). */
    var nomR = window.SU_RELEVE.nom;
    var billName = function (x) { return 'recu-eau-' + nomR(x.name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-') + '-' + (x.d || '') + '.pdf'; };
    /* Imprimer un ou plusieurs reçus ; l'impression ouverte, ils sont notés « imprimé » (ils quittent la liste des reçus à imprimer). */
    function printBills(L) { L = [].concat(L); return billPdf(L).then(function (bl) { return window.SU_FIND.printPdf(bl, L.length > 1 ? 'recus-eau-' + day() + '.pdf' : billName(L[0])); }).then(function (ok) { if (ok) printed(L); return ok; }); }
    function printed(L) { if (RO) return; L.forEach(function (x) { if (x.id) col().doc(x.id).update({ printed: Date.now() }).catch(function () {}); }); }
    /* Les lignes du reçu : le même contenu pour le ticket à imprimer (PDF) et pour la photo envoyée sur WhatsApp (dessinée par le relais, v1048). */
    function billT(x) {
      var R = reg(), T = function (v) { return String(v == null ? '' : v).replace(/[  ]/g, ' '); }, F = function (n) { return T(a.fmt(Math.round(n || 0))) + ' FCFA'; }, U = (x.unit || 'm³') === 'm³' ? 'm3' : x.unit, D = function (d) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
      /* Ticket de 80 mm, noir et blanc, comme les fiches de novembre et les tickets du Wi-Fi (demande du propriétaire, 10/12/2026) : imprimable sur l'imprimante thermique. */
      var rows = [['Client', T(nomR(x.name))]];
      /* Pas de numéro (rang ou robinet) sur le reçu (demande du propriétaire, 10/12/2026). */
      if (x.first) rows.push(['Ancien relevé', 'Non disponible'], ['Nouveau relevé - ' + D(x.d), T(x.cur) + ' ' + U], ['MONTANT À PAYER', 'Non facturé']);
      else rows.push(['Ancien relevé' + (x.dPrev ? ' - ' + D(x.dPrev) : ''), T(x.prev) + ' ' + U], ['Nouveau relevé - ' + D(x.d), T(x.cur) + ' ' + U], ['Consommation', T(x.conso) + ' ' + U], ['Tarif unitaire', F(x.prix) + ' / ' + U]);
      if (!x.first && x.fixe) rows.push(['Frais fixes', F(x.fixe)]);
      /* Plus de ligne « Délai de paiement : le 15 de chaque mois » (Cheikh, 01/01/2027 : « n'a rien à faire ici », v1056) : la date limite suffit ; pareil dans eauPdf() du relais. */
      /* Déjà payé, en tout ou en partie : le reçu le dit, et ne demande plus toute la somme (v1073). */
      if (!x.first) rows = rows.concat([['MONTANT À PAYER', F(x.amount)]], window.SU_RELEVE.suite(relSt(x), x, F, D));
      return { title: 'REÇU D\'EAU', sub1: 'Relevé du ' + D(x.d), sub2: T(R.nom || NOM), rows: rows };
    }
    /* Ticket de 80 mm (page de 72 mm, la largeur que la tête imprime), noir et blanc, décoré en noir.
       Lisible et net une fois imprimé (demande du propriétaire, 10/12/2026) : grandes lettres, chiffres en gras, traits épais ;
       si le nom et le chiffre ne tiennent pas sur une ligne, le chiffre passe à la ligne suivante (jamais coupé ni serré). */
    function ticket(TK) {
      return jsPDF().then(function (J) {
        var m = new J({ unit: 'mm', format: [72, 200] }), doc = null, wid = function (t, st, sz) { m.setFont('helvetica', st); m.setFontSize(sz); return m.getTextWidth(String(t)); };
        TK.forEach(function (tk) { var title = tk.title, sub1 = tk.sub1, sub2 = tk.sub2, rows = tk.rows;
        var subL = (function () { m.setFont('helvetica', 'normal'); m.setFontSize(10); return m.splitTextToSize(String(sub2 || ''), 64); })();
        var L = rows.map(function (rw) { if (rw[2] === 'n') { var z = 13; while (z > 7 && wid(rw[0], 'bold', z) > 62) z -= 0.25; return { l: rw[0], n: true, z: z, h: 12 }; } /* la bande noire : « RESTE À PAYER … », « TOUT EST PAYÉ » (v1073) */
          var big = /^MONTANT|^PAY/.test(rw[0]), gros = /^PAY/.test(rw[0]), ls = gros ? 14 : big ? 12.5 : 10.5, lv = gros ? 15 : big ? 12.5 : 11.5, v = String(rw[1]);
          var fit = wid(rw[0], big ? 'bold' : 'normal', ls) + wid(v, 'bold', lv) + 4 <= (big ? 61 : 65);
          var vl = fit ? [v] : (function () { m.setFont('helvetica', 'bold'); m.setFontSize(lv); return m.splitTextToSize(v, big ? 61 : 65); })();
          return { l: rw[0], v: vl, big: big, fit: fit, ls: ls, lv: lv, h: big ? (fit ? 13 : 13 + 6 * vl.length) : (fit ? 8 : 8 + 5.6 * vl.length) }; });
        var H = 31 + subL.length * 4.8 + L.reduce(function (t, r) { return t + r.h; }, 0) + 16, y; if (doc) doc.addPage([72, H]); else doc = new J({ unit: 'mm', format: [72, H] });
        var wave = function (y0) { doc.setLineWidth(0.7); for (var x0 = 4; x0 < 68; x0 += 4) { doc.line(x0, y0, x0 + 2, y0 - 1.4); doc.line(x0 + 2, y0 - 1.4, x0 + 4, y0); } };
        var dash = function (y0) { doc.setLineWidth(0.45); for (var x0 = 3.5; x0 < 68.5; x0 += 3) doc.line(x0, y0, Math.min(68.5, x0 + 1.8), y0); };
        doc.setDrawColor(0); doc.setFillColor(0); doc.setTextColor(0); doc.setLineWidth(0.7); doc.roundedRect(1, 1.5, 70, H - 3, 3, 3, 'S');
        doc.roundedRect(3, 4, 66, 11, 2, 2, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(title, 36, 11.8, { align: 'center' });
        doc.setTextColor(0); y = 21.5; doc.setFontSize(11.5); doc.text(sub1, 36, y, { align: 'center' }); y += 5;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10); subL.forEach(function (t) { doc.text(t, 36, y, { align: 'center' }); y += 4.8; });
        y += 0; wave(y); y += 8;
        L.forEach(function (r, ri) {
          var c = r.big && r.fit ? 0.8 : 0, o = ri && !L[ri - 1].big ? 1 : 0; /* c : au milieu du cadre ; o : la bande ne touche pas la ligne du dessus */
          if (r.n) { doc.roundedRect(2.5, y + o - 5.5, 67, 9.5, 1.8, 1.8, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(r.z); doc.text(r.l, 36, y + o + 0.9, { align: 'center' }); doc.setTextColor(0); y += r.h; return; }
          if (r.big) { y += 1.5; /* le cadre ne touche plus la ligne du dessus (v1073) */ doc.setLineWidth(1); doc.roundedRect(2.5, y - 6, 67, r.h - 3, 1.8, 1.8, 'S'); doc.setFont('helvetica', 'bold'); doc.setFontSize(r.ls); doc.text(r.l, 5, y + c);
            doc.setFontSize(r.lv); if (r.fit) doc.text(r.v[0], 67, y + c, { align: 'right' }); else r.v.forEach(function (t, i) { doc.text(t, 67, y + 6 * (i + 1), { align: 'right' }); }); }
          else { doc.setFont('helvetica', 'normal'); doc.setFontSize(r.ls); doc.text(r.l, 3.5, y); doc.setFont('helvetica', 'bold'); doc.setFontSize(r.lv);
            if (r.fit) doc.text(r.v[0], 68.5, y, { align: 'right' }); else r.v.forEach(function (t, i) { doc.text(t, 68.5, y + 5.6 * (i + 1), { align: 'right' }); });
            var nx = L[ri + 1]; if (nx && !nx.big && !nx.n) dash(y + r.h - 5.2); } /* pas de trait juste avant un cadre, une bande ou la vague : ils se mélangeaient (comme sur la photo) */
          y += r.h - (r.big ? 1.5 : 0); });
        y -= 2; wave(y); y += 7.5; doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text('Jërëjëf !', 36, y, { align: 'center' });
        });
        return doc.output('blob');
      });
    }
    /* À qui envoyer : les numéros du client (jusqu'à 2, chacun avec son nom : le père et le fils…) ; sans numéro, personne : le reçu s'imprime
       (Cheikh, 31/12/2026 : « je ne veux plus recevoir les relevés sur mon numéro », v1052 ; avant, il partait sur son WhatsApp). */
    var nz = function (v) { return String(v || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1'); };
    var dests = function (x) { var r = robOf(x.rid) || x, T = [[nz(r.phone), r.name || x.name], [nz(r.phone2), r.name2 || r.name || x.name]].filter(function (t) { return /^\d{10,15}$/.test(t[0]); });
      if (T.length > 1 && T[0][0] === T[1][0]) T.pop(); return T; };
    /* Numéro WhatsApp de l'eau (demande du propriétaire, 12/12/2026 : « relier le 76 260 07 92 avec les robinets ») : les reçus partent de `wa.eauPhoneId`
       (réglages) ; s'il n'est pas encore prêt ou si Meta refuse, ils partent du numéro de l'entreprise comme avant. */
    /* photo = les lignes du ticket : le relais l'envoie en PHOTO, comme le ticket Wi-Fi (Cheikh, 31/12/2026, v1048) ; s'il ne peut pas encore, il envoie le PDF (blob). */
    var waSend = function (to, nm, title, file, blob, photo, plus) { var W = ((window.SU_OPTS || {}).wa || {}), R = reg(); if (!W.phoneId && !W.eauPhoneId) return Promise.reject({ error: 'WhatsApp' });
      var post = function (pid, ph) { var q = 'phoneId=' + encodeURIComponent(pid) + '&to=' + to + '&kind=doc&priv=1&name=' + encodeURIComponent(nomR(nm)) + '&title=' + encodeURIComponent(title) + '&contact=' + encodeURIComponent(R.tel || '') + '&file=' + encodeURIComponent(file) + (ph ? '&photo=' + encodeURIComponent(JSON.stringify(ph)) : '') + (plus || '');
        return window.SU_CLIENTS.waRaw('/wa/notify?' + q, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: blob }).then(function (r) { if (!r.ok) throw { error: 'refusé', http: r.status }; return r; }); };
      /* Le relais a répondu par une erreur : une 2e fois sans la photo. Pas de réponse du tout : pas de 2e envoi ici (le client l'a peut-être déjà reçu). */
      var one = function (pid) { return photo ? post(pid, photo).catch(function (e) { if (!e || !e.http) throw e; return post(pid); }) : post(pid); };
      if (plus) return one(W.eauPhoneId || W.phoneId); /* depuis la discussion : seulement le numéro de l'eau */
      if (!W.eauPhoneId || W.eauPhoneId === W.phoneId) return one(W.phoneId);
      return one(W.eauPhoneId).catch(function (e) { if (!W.phoneId) throw e; return one(W.phoneId); }); };
    /* Ce que dit le message du reçu ; un reçu déjà payé ne dit plus « à payer avant le … » (v1053). */
    function billTtl(x) { var m = relSt(x); return 'reçu d\'eau du ' + fr(x.d) + ' : ' + a.fmt(x.amount) + ' FCFA' + (m.rest > 0 || x.hist ? (m.paid > 0 ? ', déjà payé ' + a.fmt(m.paid) + ' FCFA, reste ' + a.fmt(m.rest) + ' FCFA' : '') + ' à payer avant le ' + fr(x.due) : ', tout est payé'); }
    /* Envoie le reçu à tous les numéros ; rend la liste des noms qui l'ont reçu. */
    function sendBill(x) {
      if (!dests(x).length) return Promise.reject({ error: 'numero' });
      var tk = billT(x); return tkPdf(tk).then(function (blob) { var got = [];
        return Promise.all(dests(x).map(function (t) { var title = billTtl(x);
          return waSend(t[0], t[1], title, 'recu-eau-' + (x.d || ''), blob, tk).then(function () { got.push(t[1]); }).catch(function () {}); })).then(function () { if (!got.length) throw { error: 'refusé' }; return got; }); });
    }
    /* Avis de paiement (ticket noir et blanc comme le reçu) : quand l'un paie, tous les numéros du client sont prévenus (demande du propriétaire, 10/12/2026). */
    /* Revu le 01/01/2027 (« les reçus après les paiements d'eau, il faut le revoir », v1073) : ce qu'il devait, ce qu'il a payé, ce qui reste (ou son avance). Les règles et les lignes : etat(), paie()
       et dit() de js/releve.js, les mêmes dans le relais. y = le paiement noté ({ amount, mode, d, at, by, rel }). */
    var payF = function (n) { return String(a.fmt(Math.round(n || 0))).replace(/[\u00a0\u202f]/g, ' ') + ' FCFA'; }, payD = function (d) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
    function payE(r, y) { return window.SU_RELEVE.etat(rels(r), pays(r), y); }
    function payO(r, y) { return { nom: nomR(r.name), par: nomR(y.by || r.name), mode: y.mode || '', v: Math.round(+y.amount || 0), d: y.d || day() }; }
    function payPdf(r, y) { return tkPdf(payT(r, y)); }
    function payT(r, y) { var o = payO(r, y); return { title: 'PAIEMENT REÇU', sub1: 'Le ' + payD(o.d), sub2: String(reg().nom || NOM), rows: window.SU_RELEVE.paie(payE(r, y), o, payF, payD) }; }
    /* Imprimer depuis le logiciel (demande du propriétaire, 10/12/2026) : la fenêtre d'impression s'ouvre tout de suite, sur téléphone comme sur ordinateur (js/imprimer.js, v1052) ;
       une imprimante qui a sa propre application : « Voir le reçu », puis « Partager ». */
    function printTicket(blob, name) { return window.SU_FIND.printPdf(blob, (name || 'ticket') + '.pdf'); }
    /* Reçu d'un paiement déjà noté : ce qu'il devait juste avant et ce qui restait juste après ce paiement. */
    function payPrint(r, y) {
      return payPdf(r, y).then(function (bl) { return printTicket(bl, 'paiement-eau-' + (y.d || '')); }).catch(function () { a.toast('Reçu impossible pour le moment, réessayez'); });
    }
    /* Le reçu ouvert, avec ses touches : Imprimer, WhatsApp (renvoyé au client), Partager en photo. */
    function payView(r, y) {
      payPdf(r, y).then(function (bl) { window.SU_FIND.viewPdf(bl, 'paiement-eau-' + (y.d || '') + '.pdf', '', '', null, { title: 'Paiement reçu · ' + r.name, photo: true,
        wa: !RO ? function () { return payTell(r, y).then(function (got) { a.toast(got.length ? 'Reçu envoyé à ' + got.join(' et ') : 'Non envoyé (numéro ou WhatsApp)'); return !!got.length; }); } : null }); })
        .catch(function () { a.toast('Reçu impossible pour le moment, réessayez'); });
    }
    /* Paiement noté : ce qui reste, et où en est le reçu (v1073 ; avant, rien ne disait s'il était parti ou pas).
       « Le reçu doit partir chez le client automatiquement une fois payé. Si le client n'a pas de WhatsApp, il part directement sur mon numéro » (Cheikh, 01/01/2027) : il part d'ici tout de suite ;
       pas de réseau ou envoi raté, le paiement garde `recu: 'attente'` et le relais l'envoie tout seul dans les minutes qui suivent (eauPayTick). */
    function payDone(r, y) {
      var e = payE(r, y), tel = dests({ rid: r.id, name: r.name }).length > 0;
      a.sheet('<h2>Paiement noté</h2><p>' + esc(r.name) + ' · <b>' + a.fmt(y.amount) + ' F</b><br>' + (e.reste > 0 ? 'Il reste à payer : <b>' + a.fmt(e.reste) + ' F</b>' : e.avance > 0 ? 'Tout est payé, avance de <b>' + a.fmt(e.avance) + ' F</b>' : 'Tout est payé ✅') + '</p>' +
        '<div class="note" id="apS">' + (tel ? 'Le reçu part sur son WhatsApp…' : 'Pas de numéro WhatsApp : le reçu part sur le vôtre…') + '</div>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="apP">Imprimer le reçu</button><button class="btn ghost" id="apV">Voir le reçu</button></div>', function (el) {
          var $ = function (i) { return el.querySelector('#' + i); };
          payTell(r, y).catch(function () { return []; }).then(function (got) { if (!$('apS')) return;
            $('apS').textContent = !got.length ? 'Le reçu n\'est pas parti (réseau ou WhatsApp) : il repart tout seul dans quelques minutes.' : tel ? '✅ Reçu envoyé sur WhatsApp à ' + got.join(' et ') + '.' : '✅ Reçu envoyé sur votre WhatsApp (ce client n\'a pas de numéro).'; });
          $('apP').onclick = function () { payPrint(r, y); }; $('apV').onclick = function () { payView(r, y); };
        });
    }
    function payTtl(r, y) { return window.SU_RELEVE.dit(payE(r, y), payO(r, y), payF, payD); }
    /* Envoie le reçu à tous ses numéros (sans numéro : sur le WhatsApp de Cheikh) ; rend les noms de ceux qui l'ont reçu, et le note sur le paiement. */
    var MOI = '221777281699';
    function payTell(r, y) {
      var tk = payT(r, y), got = [], T = dests({ rid: r.id, name: r.name }), chez = !T.length, ttl = payTtl(r, y);
      if (chez) { T = [[MOI, 'Cheikh']]; ttl = r.name + ' (pas de numéro WhatsApp), ' + ttl.replace('il vous reste', 'il lui reste'); }
      return tkPdf(tk).then(function (blob) { return Promise.all(T.map(function (t) {
        return waSend(t[0], t[1], ttl, 'paiement-eau-' + (y.d || ''), blob, tk).then(function () { got.push(t[1]); }).catch(function () {}); })); }).then(function () {
        if (got.length && y.id) col().doc(y.id).update({ recu: chez ? 'moi' : 'parti', sent: Date.now() }).catch(function () {}); return got; });
    }
    function relOpen(x) {
      var html = function () { return '<h2>Reçu d\'eau · ' + esc(x.name) + '</h2><div class="small muted">Relevé du ' + fr(x.d) + (x.period ? ' · ' + esc(x.period) : '') + (x.wa ? ' · reçu par WhatsApp' : '') + '</div>' +
        '<div class="list">' + (x.first ? [['Nouveau relevé', x.cur + ' ' + (x.unit || 'm³')], ['Montant', 'Non facturé (premier relevé)']] : [['Ancien relevé' + (x.dPrev ? ' (' + fr(x.dPrev) + ')' : ''), x.prev + ' ' + (x.unit || 'm³')], ['Nouveau relevé', x.cur + ' ' + (x.unit || 'm³')], ['Consommation', x.conso + ' ' + (x.unit || 'm³')], ['Tarif unitaire', a.fmt(x.prix) + ' FCFA'], x.fixe ? ['Frais fixes', a.fmt(x.fixe) + ' FCFA'] : null, ['Montant à payer', a.fmt(x.amount) + ' FCFA'], x.due ? ['Date limite', fr(x.due)] : null]).filter(Boolean).map(function (r) { return '<div class="item"><div class="grow">' + r[0] + '</div><b>' + esc(String(r[1])) + '</b></div>'; }).join('') + '</div>' +
        (x.first ? '' : (function () { var st = relSt(x); return '<div class="grid2f"><div class="kpi"><div class="muted small">Déjà payé</div><b>' + a.fmt(st.paid || 0) + ' F</b></div><div class="kpi"><div class="muted small">Reste à payer</div><b>' + a.fmt(st.rest || 0) + ' F</b></div></div>' +
          '<div class="note">' + (x.hist ? 'Relevé repris des fiches d\'avant : touchez « Le client a payé » s\'il a payé (même une partie).' : st.t + (st.rest && x.due && x.due < day() ? ' · <b style="color:var(--rouge)">date limite dépassée</b>' : '')) + (x.sent ? ' · reçu envoyé sur WhatsApp' : '') + (x.printed ? ' · reçu imprimé' : '') + '</div>' +
          (st.rest > 0 && !RO ? '<button class="btn full" id="oPay">Le client a payé</button>' : ''); })()) +
        /* Numéros du client, à ajouter ou changer d'ici (demande du propriétaire, 10/12/2026 : « comment ajouter les numéros de téléphone ? ») */
        (function () { var r = robOf(x.rid) || {}, n = [r.phone ? esc(r.name || x.name) + ' : ' + esc(r.phone) : '', r.phone2 ? esc(r.name2 || r.name || '') + ' : ' + esc(r.phone2) : ''].filter(Boolean);
          if (RO) return n.length ? '<div class="note" style="margin-top:8px">📱 ' + n.join('<br>📱 ') + '</div>' : '';
          return '<div class="note" style="margin-top:8px">📱 ' + (n.length ? n.join('<br>📱 ') : 'Pas de numéro : imprimez son reçu.') + '</div><button class="btn full" id="oTel" style="margin-top:6px">' + (n.length ? 'Changer les numéros de téléphone' : '+ Ajouter les numéros de téléphone') + '</button>'; })() +
        '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="oPrt">Imprimer le reçu</button><button class="btn ghost" id="oPdf">Voir le reçu</button>' + (!x.first && !RO && dests(x).length ? '<button class="btn ghost" id="oSend">' + (x.sent ? 'Renvoyer' : 'Envoyer') + ' sur WhatsApp</button>' : '') + (RO ? '' : '<button class="btn ghost" id="oDel">Retirer</button>') + '</div>'; };
      a.sheet(html(), function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          var wire = function () {
          if ($('oPay')) $('oPay').onclick = function () { var r = robOf(x.rid); if (!r) return a.toast('Robinet introuvable'); paySheet(r, x); }; /* par-dessus : le Retour revient à ce reçu */
          if ($('oTel')) $('oTel').onclick = function () { var r = robOf(x.rid); if (!r) return a.toast('Robinet introuvable'); robSheet(r); setTimeout(function () { var F = document.querySelectorAll('#rP'), f = F[F.length - 1]; if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } }, 350); };
          var sendNow = function () { return sendBill(x).then(function (got) { col().doc(x.id).update({ sent: Date.now() }); a.toast('Reçu envoyé à ' + got.join(' et ')); return true; }, function () { a.toast('Non envoyé (numéro ou WhatsApp)'); return false; }); };
          var ko = function () { a.toast('Reçu impossible pour le moment, réessayez'); };
          if ($('oPrt')) $('oPrt').onclick = function () { var b = this; b.disabled = true; printBills(x).catch(ko).then(function () { b.disabled = false; }); };
          /* Les 4 touches du reçu ouvert (Cheikh, 31/12/2026, v1052) : « WhatsApp » envoie au client ; sans numéro, on choisit la personne ; « Partager » donne le reçu en photo. */
          $('oPdf').onclick = function () { billPdf(x).then(function (bl) { window.SU_FIND.viewPdf(bl, billName(x), '', '', null, { title: 'Reçu d\'eau · ' + x.name, photo: true, wa: !x.first && !RO && dests(x).length ? sendNow : null, printed: function () { printed([x]); },
            note: 'Imprimante qui a sa propre application (Bluetooth) : touchez « Partager », puis cette application.' }); }).catch(ko); };
          if ($('oSend')) $('oSend').onclick = function () { var b = this; b.disabled = true; sendNow().then(function (ok) { b.disabled = false; if (ok) close(); }); };
          if ($('oDel')) $('oDel').onclick = function () { var b = this; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Touchez encore pour retirer'; return; } col().doc(x.id).delete().then(function () { close(); a.toast('Retiré'); }); };
          }; wire();
          /* Un paiement noté ou un numéro changé par-dessus : le reçu se refait sur place, à la même hauteur (seulement si quelque chose a changé). */
          var sig = function () { return JSON.stringify([x, relSt(x), robOf(x.rid) || 0]); }, shown = sig();
          live(el, function () { var nx = all.filter(function (z) { return z.id === x.id; })[0]; if (!nx) return; x = nx; var sg = sig(); if (sg === shown) return; shown = sg;
            var y = el.scrollTop, head = el.querySelector(':scope>.sheet-head'), tmp = document.createElement('div'); tmp.innerHTML = html();
            var h2 = tmp.querySelector('h2'), hh = head && head.querySelector('h2'); if (h2 && hh) { hh.innerHTML = h2.innerHTML; h2.parentNode.removeChild(h2); }
            [].slice.call(el.children).forEach(function (n) { if (n !== head && !(n.classList && n.classList.contains('sheet-x'))) el.removeChild(n); });
            while (tmp.firstChild) el.appendChild(tmp.firstChild);
            wire(); el.scrollTop = y; });
        });
    }
    /* Reprise des fiches de novembre 2026 (préparées le 09/12/2026 dans `cultures/eau-import`, seul endroit que le compte de l'entreprise pouvait écrire) :
       à la 1re ouverture de cette page, chaque client devient un robinet avec son relevé de novembre (hist : pas compté comme impayé), puis le document est effacé. */
    if (!RO) a.db.collection('cultures').doc('eau-import').get().then(function (g) {
      var D = g.exists && g.data(); if (!D || !(D.rows || []).length) return; var B = a.db.batch(), n = 0, now = Date.now();
      D.rows.forEach(function (x, i) { var rr = col().doc(); B.set(rr, { owner: PRIVE_OWNER, t: 'eau', k: 'robinet', name: x.name, phone: '', num: String(x.no || ''), place: '', idx0: null, at: now + i }); n++;
        if (x.new == null) return; var rl = col().doc();
        if (x.old == null) B.set(rl, { owner: PRIVE_OWNER, t: 'eau', k: 'releve', rid: rr.id, name: x.name, phone: '', num: String(x.no || ''), first: true, prev: null, cur: x.new, conso: 0, amount: 0, paid: true, unit: 'm³', d: D.d, period: D.period, at: now + i });
        else { var c = x.new - x.old; B.set(rl, { owner: PRIVE_OWNER, t: 'eau', k: 'releve', rid: rr.id, name: x.name, phone: '', num: String(x.no || ''), prev: x.old, dPrev: D.dPrev, cur: x.new, conso: c, prix: D.prix, fixe: 0, amount: c * D.prix, delai: D.delai, due: D.due, unit: 'm³', d: D.d, period: D.period, paid: true, paidBefore: true, hist: false, at: now + i }); } });
      B.delete(a.db.collection('cultures').doc('eau-import'));
      return B.commit().then(function () { a.toast(n + ' clients repris avec leurs relevés de novembre'); });
    }).catch(function () {});
    /* Relevés de novembre 2026 repris des fiches : tous payés (dit par le propriétaire le 10/12/2026 : « ils sont tous payés ce mois, aucune créance pour l'instant »). */
    /* Noms corrigés par le propriétaire (10/12/2026) : « Maudou Tambidou » → « Modou Tambidou », « Maudou Ndiaye » → « Modou Khayri Ndiaye » (robinet et ses relevés). */
    var RENAME = { 'Maudou Tambidou': 'Modou Tambidou', 'Maudou Ndiaye': 'Modou Khayri Ndiaye', 'Maudou Tounkara': 'Modou Tounkara' };
    var fixNames = function () { var H = all.filter(function (x) { return x.t === 'eau' && (x.k === 'robinet' || x.k === 'releve') && RENAME[x.name]; }); if (!H.length) return; var B = a.db.batch(); H.forEach(function (x) { B.update(col().doc(x.id), { name: RENAME[x.name] }); }); B.commit().catch(function () {}); };
    var fixHist = function () { var H = all.filter(function (x) { return x.t === 'eau' && x.k === 'releve' && x.hist; }); if (!H.length) return; var B = a.db.batch(); H.forEach(function (x) { B.update(col().doc(x.id), { hist: false, paid: true, paidBefore: true }); }); B.commit().catch(function () {}); };
    /* Lecture seule : seulement les fiches de l'eau (la règle de la base ne lui ouvre que celles-là), et aucune correction écrite. */
    a.sub((RO ? col().where('t', '==', 'eau') : col()).onSnapshot(function (s) { all = []; s.forEach(function (d) { all.push(Object.assign({ id: d.id }, d.data())); }); if (!RO) { fixHist(); fixNames(); } draw(); liveRun(); },
      function (e) { document.getElementById('pvL').innerHTML = '<div class="empty">La base refuse encore cette page (' + esc(e.code || 'erreur') + ').</div>'; }));
    document.getElementById('pvT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; tab = b.dataset.t; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); history.replaceState(null, '', '#/prive/' + tab); draw(); };
    document.getElementById('pvQ').oninput = function () { q = this.value.trim().toLowerCase(); draw(); };
    if (!RO) document.getElementById('pvN').onclick = function () { edit(null); };

    function edit(x) {
      x = x || { t: tab, d: day(), k: 'in' }; var t = x.t, kd = x.k || 'note';
      a.sheet('<h2>' + (x.id ? 'Modifier' : 'Ajouter') + ' · ' + esc((TABS.filter(function (z) { return z[0] === t; })[0] || [])[1] || '') + '</h2>' +
        '<div class="chips" id="eK" style="flex-wrap:wrap">' + KINDS.map(function (k) { return '<button type="button" class="chip' + (k[0] === kd ? ' on' : '') + '" data-v="' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div>' +
        '<label class="field"><span id="eTl">Quoi</span><input class="input" id="eT" maxlength="120" value="' + esc(x.title || '') + '"></label>' +
        '<div class="grid2f" id="eMw"><label class="field"><span>Montant (F)</span><input class="input" id="eA" type="number" inputmode="numeric" min="0" value="' + esc(x.amount || '') + '"></label>' +
        '<label class="field"><span>Moyen</span><select class="input" id="eM">' + ['Espèces', 'Wave', 'Orange Money', 'Banque CBAO', 'Autre'].map(function (m) { return '<option' + (m === x.mode ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></label></div>' +
        '<label class="field"><span>Détail (facultatif)</span><textarea class="input" id="eX" rows="3" maxlength="5000">' + esc(x.text || '') + '</textarea></label>' +
        '<label class="field"><span>Date</span><input class="input" id="eW" type="date" value="' + esc(x.d || day()) + '"></label>' +
        (a.filesHTML(x.files) ? '<div class="field"><span>Fichiers déjà joints</span>' + a.filesHTML(x.files) + '</div>' : '') + '<div id="eF"></div>' +
        '<button class="btn full" id="eGo">Enregistrer</button>' + (x.id ? '<button class="btn ghost full" id="eDel" style="margin-top:8px">Retirer de mon espace</button>' : ''), function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, att = a.attach($('eF'), 'prive');
          var show = function () { $('eMw').hidden = kd === 'note'; $('eTl').textContent = { in: 'D\'où vient l\'argent (ex. vente de tickets, abonnement)', out: 'Pour quoi (ex. tuyau, facture Sénélec)', panne: 'Quelle panne ou réparation', note: 'Titre' }[kd]; };
          $('eK').onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; kd = b.dataset.v; [].forEach.call(this.children, function (c) { c.classList.toggle('on', c === b); }); show(); }; show();
          $('eGo').onclick = function () {
            if (att.busy && att.busy()) return a.toast('Attendez la fin de l\'envoi du fichier');
            var d = { owner: PRIVE_OWNER, t: t, k: kd, title: $('eT').value.trim(), text: $('eX').value.trim(), d: $('eW').value || day(), at: x.at || Date.now(), upd: Date.now() }, b = this;
            if (kd !== 'note') { d.amount = Math.round(+$('eA').value || 0); d.mode = $('eM').value; if ((kd === 'in' || kd === 'out') && !(d.amount > 0)) return a.toast('Écrivez le montant'); }
            d.files = (x.files || []).concat(att.get ? att.get() : []);
            if (!d.title && !d.text && !d.files.length && !d.amount) return a.toast('Écrivez quelque chose');
            /* Un paiement de client modifié ici garde son client et son reçu (rid, rel, by ; v1054 : avant, il les perdait et le client « devait » de nouveau cette somme). */
            if (x.id) ['rid', 'rel', 'by', 'wa', 'recu', 'recuN', 'sent'].forEach(function (z) { if (x[z] != null && (kd === 'in' || z === 'wa')) d[z] = x[z]; });
            b.disabled = true;
            (x.id ? col().doc(x.id).set(d) : col().add(d)).then(function () { close(); a.toast('Enregistré dans votre espace privé'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
          if ($('eDel')) $('eDel').onclick = function () { var b = this; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Touchez encore pour retirer'; return; }
            col().doc(x.id).delete().then(function () { close(); a.toast('Retiré'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
  };
})();
