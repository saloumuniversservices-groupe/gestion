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
    a.shell('prive', '<div class="stack"><div class="head"><div><h1>' + (RO ? 'Robinets d\'eau' : 'Mon espace privé') + '</h1><div class="muted">' + (RO ? '👁 Lecture seule : vous voyez les robinets, les relevés et les paiements, sans rien changer.' : '🔒 Vous seul voyez cette page. Personne d\'autre : ni le gérant, ni l\'équipe.') + '</div></div>' +
      (RO ? '' : '<button class="btn" id="pvN">+ Ajouter</button>') + '</div>' +
      (RO || TABS.length < 2 ? '<div id="pvT" hidden></div>' : '<div class="chips" id="pvT">' + TABS.map(function (t) { return '<button type="button" class="chip' + (t[0] === tab ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>') +
      '<input class="input" id="pvQ" placeholder="Chercher…" autocomplete="off">' +
      '<div id="pvK"></div><div class="card"><div class="list" id="pvL"><div class="empty">Chargement…</div></div></div></div>');
    var col = function () { return a.db.collection('prive'); };
    /* Règle du Retour (v954) : une fenêtre ouverte depuis une autre fenêtre s'ouvre par-dessus (on ne ferme plus la première pour ouvrir la suivante) :
       le Retour ramène à la fenêtre d'avant, à la même hauteur. La fenêtre du dessous se redessine sur place dès que ses chiffres changent :
       live(fenêtre, redessiner), appelé à chaque lecture de la base (liveRun). */
    var LV = [], live = function (el, f) { LV.push({ el: el, f: f }); };
    var liveRun = function () { LV = LV.filter(function (w) { return document.body.contains(w.el); }); LV.forEach(function (w) { try { w.f(); } catch (e) {} }); };
    var mine = function () { return all.filter(function (x) { return x.t === tab && x.k !== 'robinet' && x.k !== 'reglage' && (!q || JSON.stringify([x.title, x.text, x.mode]).toLowerCase().indexOf(q) >= 0); }); };
    var draw = function () {
      /* Reçus du même jour dans l'ordre de ses fiches (demande du propriétaire, 10/12/2026 : « Omar Ndiaye en tête, Aly Diop en bas ») : n° du robinet, puis ordre d'enregistrement. */
      var L = mine().sort(function (x, y) { if ((x.d || '') !== (y.d || '')) return (y.d || '') > (x.d || '') ? 1 : -1; if (x.k === 'releve' && y.k === 'releve') return ordR(x, y); return (y.at || 0) - (x.at || 0); }), k = document.getElementById('pvK');
      if (true) { var tin = 0, tout = 0; all.filter(function (x) { return x.t === tab && (x.k === 'in' || x.k === 'out' || (x.k === 'panne' && x.amount)); }).forEach(function (x) { if (x.k === 'in') tin += +x.amount || 0; else tout += +x.amount || 0; });
        k.innerHTML = '<div class="grid2f"><div class="kpi"><div class="muted small">Entrées</div><b>' + a.fmt(tin) + ' F</b></div><div class="kpi"><div class="muted small">Sorties</div><b>' + a.fmt(tout) + ' F</b></div></div>' +
          '<div class="note">Reste en caisse : <b>' + a.fmt(tin - tout) + ' F</b></div>';
        /* Console Wi-Fi Ngayen Daour dans Mon espace privé (demande du propriétaire, 10/12/2026 : « c'est ce même technique et apparence que je veux dans mon espace privé ») :
           la même page que l'application (natif.html, servie par Cloudflare sur ngayen.…), ouverte ici dans un cadre ; « Ouvrir en grand » l'ouvre seule. */
        if (tab === 'wifi') k.innerHTML += '<div class="card" style="padding:0;overflow:hidden"><div class="row" style="justify-content:space-between;align-items:center;padding:8px 10px;gap:8px;flex-wrap:wrap">' +
          '<b>Console Wi-Fi Ngayen Daour</b><a class="btn" href="https://vente.saloumuniversservices-groupe.com" target="_blank" rel="noopener">Ouvrir en grand</a></div>' +
          '<iframe src="https://vente.saloumuniversservices-groupe.com" title="Console Wi-Fi" style="width:100%;height:80vh;border:0;display:block;background:#fff" allow="clipboard-write"></iframe>' +
          '<div class="small muted" style="padding:6px 10px">Si la console ne s\'affiche pas ici, touchez « Ouvrir en grand » et connectez-vous une fois : ensuite elle s\'affichera aussi ici.</div></div>';
        if (tab === 'eau') { var due = robs().reduce(function (t, r) { return t + acct(r).rest; }, 0);
          k.innerHTML += (due ? '<div class="note">Reçus d\'eau pas encore payés : <b>' + a.fmt(due) + ' F</b></div>' : '') +
            (RO ? '<div class="row" style="gap:8px;flex-wrap:wrap;margin:6px 0"><button class="btn" id="eRob">Robinets et comptes (' + robs().length + ')</button></div>' :
            '<div class="row" style="gap:8px;flex-wrap:wrap;margin:6px 0"><button class="btn" id="eRel">Faire le relevé</button><button class="btn ghost" id="eNew">+ Nouveau client</button><button class="btn ghost" id="eRob">Robinets et comptes (' + robs().length + ')</button><button class="btn ghost" id="eReg">Prix de l\'eau</button><button class="btn ghost" id="eMsg">Messages des clients</button></div>');
          document.getElementById('eRob').onclick = robList; if (!RO) { document.getElementById('eMsg').onclick = msgSheet; document.getElementById('eRel').onclick = relSheet; document.getElementById('eNew').onclick = function () { robSheet(null); }; document.getElementById('eReg').onclick = regSheet; } } }
      document.getElementById('pvL').innerHTML = L.length ? L.map(function (x) {
        var KL = { releve: x.k === 'releve' ? relSt(x).t : '' }; KINDS.forEach(function (k) { KL[k[0]] = k[1]; }); if (x.k === 'releve') return '<button type="button" class="item" data-id="' + esc(x.id) + '"><div class="grow"><b>' + esc(x.name || '') + (x.first ? '' : ' · ' + a.fmt(x.amount) + ' FCFA') + '</b><div class="small">' + (x.first ? 'Relevé : ' + esc(String(x.cur)) + ' ' + esc(x.unit || 'm³') : esc(String(x.conso)) + ' ' + esc(x.unit || 'm³') + ' (' + esc(String(x.prev)) + ' → ' + esc(String(x.cur)) + ')') + '</div><div class="small muted">' + fr(x.d) + ' · ' + KL.releve + (x.sent ? ' · reçu envoyé' : '') + (x.wa ? ' · par WhatsApp' : '') + '</div></div></button>'; var sub =[esc(KL[x.k] || ''), x.amount ? (x.k === 'in' ? '+ ' : '− ') + a.fmt(x.amount) + ' F' + (x.mode ? ' · ' + esc(x.mode) : '') : ''].filter(Boolean).join(' · ');
        return '<button type="button" class="item" data-id="' + esc(x.id) + '"><div class="grow"><b>' + esc(x.title || x.what || '(sans titre)') + '</b>' +
          (x.text ? '<div class="small" style="white-space:pre-wrap">' + esc(String(x.text).slice(0, 220)) + '</div>' : '') +
          '<div class="small muted">' + [fr(x.d), sub].filter(Boolean).join(' · ') + ((x.files || []).length ? ' · 📎 ' + x.files.length : '') + '</div></div></button>';
      }).join('') : '<div class="empty">' + (RO ? 'Rien pour l\'instant.' : 'Rien pour l\'instant. Touchez « + Ajouter ».') + '</div>';
      [].forEach.call(document.querySelectorAll('#pvL [data-id]'), function (b) { b.onclick = function () { var x = all.filter(function (z) { return z.id === b.dataset.id; })[0]; if (x && x.k === 'releve') relOpen(x); else if (!RO) edit(x); }; });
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
    var calc = function (prev, cur) { var R = reg(), c = Math.max(0, Math.round((cur - prev) * 1000) / 1000); return { conso: c, amount: Math.round(c * (+R.prix || 0) + (+R.fixe || 0)) }; };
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
    var relSt = function (x) { if (x.first) return { t: 'Premier relevé : non facturé' }; if (x.hist) return { t: 'Repris des fiches d\'avant', paid: 0, rest: +x.amount || 0 };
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
            if (x) d.rel = x.id;
            col().add(d).then(function () { return x && x.hist ? col().doc(x.id).update({ hist: false }) : null; })
              .then(function () { close(); a.toast('Paiement noté : ' + a.fmt(v) + ' F'); setTimeout(function () { payTell(r, v, d.mode, d.d, d.by); askPrint(r, d); }, 800); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
    /* Consommation anormale : plus de 3 fois la moyenne de ses relevés d'avant (ex. 283 m³ quand les autres font 10 à 30). */
    var odd = function (r, conso) { var L = rels(r).filter(function (x) { return +x.conso > 0; }).slice(0, 6); if (!L.length) return conso > 100; var m = L.reduce(function (s, x) { return s + (+x.conso || 0); }, 0) / L.length; return conso > Math.max(3 * m, m + 30); };
    function regSheet() {
      var R = reg();
      a.sheet('<h2>Prix de l\'eau</h2><div class="small muted">🔒 Vous seul le verrez. Chaque reçu se calcule avec ces règles.</div>' +
        '<label class="field"><span>Nom sur le reçu</span><input class="input" id="gN" maxlength="80" value="' + esc(R.nom) + '"></label>' +
        '<div class="grid2f"><label class="field"><span>Tarif unitaire (FCFA)</span><input class="input" id="gP" type="number" inputmode="decimal" min="0" step="any" value="' + esc(R.prix) + '"></label>' +
        '<label class="field"><span>Unité du compteur</span><select class="input" id="gU">' + ['m³', 'litre'].map(function (u) { return '<option' + (u === R.unit ? ' selected' : '') + '>' + u + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="grid2f"><label class="field"><span>Payer avant le (jour de chaque mois)</span><input class="input" id="gD" type="number" inputmode="numeric" min="0" value="' + esc(R.delai) + '"></label>' +
        '<label class="field"><span>Frais fixes par reçu (F, facultatif)</span><input class="input" id="gF" type="number" inputmode="numeric" min="0" value="' + esc(R.fixe || '') + '"></label></div>' +
        '<label class="field"><span>Numéro à appeler (sur le message WhatsApp)</span><input class="input" id="gC" type="tel" maxlength="40" placeholder="ex. 77 000 00 00" value="' + esc(R.tel || '') + '"></label>' +
        '<button class="btn full" id="gGo">Enregistrer</button>', function (el, close) {
          el.querySelector('#gGo').onclick = function () { var d = { owner: PRIVE_OWNER, t: 'eau', k: 'reglage', nom: el.querySelector('#gN').value.trim(), prix: +String(el.querySelector('#gP').value).replace(',', '.') || 0, unit: el.querySelector('#gU').value, delai: Math.round(+el.querySelector('#gD').value || 0), fixe: Math.round(+el.querySelector('#gF').value || 0), tel: el.querySelector('#gC').value.trim(), at: Date.now() };
            if (!(d.prix > 0)) return a.toast('Écrivez le tarif'); (R.id ? col().doc(R.id).set(d) : col().add(d)).then(function () { close(); a.toast('Règles enregistrées'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
    /* Messages des clients de l'eau sur le 76 260 07 92 (demande du propriétaire, 12/12/2026 : « personne, je réponds moi-même », « seulement dans Mon espace privé ») :
       le relais les garde à part (`eau-log/`, jamais dans Messages ni chez l'assistant) ; ici Cheikh les lit et répond (dans les 24 heures après le message du client, règle de WhatsApp). */
    function msgSheet() {
      var nm = function (n) { var r = robs().filter(function (x) { return [x.phone, x.phone2].some(function (p) { return p && nz(p) === n; }); })[0]; return r ? (nz(r.phone2) === n && r.name2 ? r.name2 + ' (' + r.name + ')' : r.name) : ''; };
      var hm = function (t) { return t ? new Date(t * 1000).toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; };
      a.sheet('<h2>Messages des clients</h2><div class="small muted">🔒 Numéro de l\'eau 76 260 07 92. Vous seul les voyez.</div><div class="list" id="emL" style="margin-top:8px"><div class="empty">Chargement…</div></div>', function (el) {
        var EV = [], conv = null;
        /* *mot* de WhatsApp écrit en gras, comme dans WhatsApp (v1042). */
        var wt = function (t) { return esc(t).replace(/(^|[\s(])\*(\S(?:[^*\n]*\S)?)\*(?=$|[\s).,:;!?])/g, '$1<b>$2</b>'); };
        var grp = function () { var G = {}; EV.forEach(function (e) { var n = e.k === 'out' ? e.to : e.from; if (!n) return; (G[n] = G[n] || { n: n, L: [], name: '' }).L.push(e); if (e.name) G[n].name = e.name; }); return G; };
        var load = function () { return window.SU_CLIENTS.waCall('/wa/eau/log').then(function (r) { EV = (r && r.ev) || []; paint(); if (conv) conv(); }).catch(function () { if (!EV.length) el.querySelector('#emL').innerHTML = '<div class="empty">Impossible de lire les messages. Réessayez.</div>'; }); };
        var paint = function () { var box = el.querySelector('#emL'), G = grp(), C = Object.keys(G).map(function (n) { return G[n]; }).sort(function (x, y) { return (y.L[y.L.length - 1].t || 0) - (x.L[x.L.length - 1].t || 0); });
          box.innerHTML = C.length ? C.map(function (c) { var l = c.L[c.L.length - 1]; return '<button type="button" class="item" data-n="' + esc(c.n) + '"><div class="grow" style="min-width:0;overflow-wrap:anywhere"><b>' + esc(nm(c.n) || c.name || '+' + c.n) + '</b><div class="small">' + (l.k === 'out' ? (l.by === 'assistant' ? '🤖 Assistant : ' : 'Vous : ') : '') + wt(String(l.text || '[' + (l.type || 'message') + ']').slice(0, 90)) + '</div><div class="small muted">+' + esc(c.n) + ' · ' + hm(l.t) + '</div></div></button>'; }).join('') : '<div class="empty">Aucun message pour l\'instant.</div>';
          [].forEach.call(box.querySelectorAll('[data-n]'), function (b) { b.onclick = function () { talk(b.dataset.n); }; }); };
        /* La discussion s'ouvre par-dessus la liste (règle du Retour, v1042) : flèche, « Fermer », touche du téléphone et « Tous les clients » reviennent à la liste, à la même hauteur.
           Avant, le Retour fermait les deux d'un coup. Un lien très long reste dans sa case (overflow-wrap), il ne sort plus de l'écran. */
        var talk = function (cur) { var c0 = grp()[cur] || {};
          a.sheet('<h2>' + esc(nm(cur) || c0.name || '+' + cur) + '</h2><div class="small muted">+' + esc(cur) + '</div><button type="button" class="btn ghost" id="emB" style="margin-top:8px">← Tous les clients</button><div id="emC" style="margin-top:8px"></div>', function (sh, close) {
            var draw = function () {
              var c = grp()[cur] || { L: [] }, lastIn = c.L.filter(function (e) { return e.k !== 'out'; }).pop(), open = lastIn && (Date.now() / 1000 - lastIn.t) < 23.5 * 3600, y = sh.scrollTop;
              sh.querySelector('#emC').innerHTML = c.L.map(function (e) { var me = e.k === 'out'; return '<div style="margin:4px 0;display:flex;justify-content:' + (me ? 'flex-end' : 'flex-start') + '"><div style="max-width:85%;min-width:0;box-sizing:border-box;padding:6px 10px;border-radius:10px;background:' + (me ? 'var(--vert-pale, #e8f5e9)' : '#f2f2f2') + '">' + (e.by === 'assistant' ? '<div class="small muted">🤖 Assistant</div>' : '') + '<div style="white-space:pre-wrap;overflow-wrap:anywhere">' + wt(e.text || '[' + (e.type || 'message') + ']') + '</div><div class="small muted" style="overflow-wrap:anywhere">' + hm(e.t) + (e.fail ? ' · ⚠ non envoyé : ' + esc(e.fail) : '') + '</div></div></div>'; }).join('') +
                (open ? '<textarea class="input" id="emT" rows="3" placeholder="Votre réponse…" style="margin-top:8px"></textarea><button class="btn full" id="emS" style="margin-top:6px">Envoyer</button>' : '<div class="note" style="margin-top:8px">WhatsApp ne permet de répondre que dans les 24 heures après le dernier message du client. Appelez-le, ou attendez qu\'il écrive de nouveau.</div>');
              sh.scrollTop = y;
              var s = sh.querySelector('#emS'); if (s) s.onclick = function () { var T = sh.querySelector('#emT'), t = T.value.trim(); if (!t) return; s.disabled = true;
                window.SU_CLIENTS.waCall('/wa/eau/reply', { to: cur, text: t }).then(function () { a.toast('Envoyé'); T.value = ''; s.disabled = false; return load(); }).catch(function (e) { s.disabled = false; a.toast('Non envoyé : ' + ((e && e.error) || 'refusé')); }); }; };
            sh.querySelector('#emB').onclick = function () { close(); };
            conv = function () { if (document.body.contains(sh)) draw(); else conv = null; }; draw();
          }); };
        load();
      });
    }
    function robList() {
      var tot = function () { var T = { f: 0, p: 0 }; robs().forEach(function (r) { var c = acct(r); T.f += c.f; T.p += c.p; }); return robs().length + ' robinets · facturé ' + a.fmt(T.f) + ' F · payé ' + a.fmt(T.p) + ' F · <b>reste ' + a.fmt(T.f - T.p) + ' F</b>'; };
      a.sheet('<h2>Robinets et comptes des clients</h2><div class="small muted" id="rbT">' + tot() + '</div><input class="input" id="rbQ" placeholder="Chercher un client…" style="margin-top:8px">' + (RO ? '<div style="height:8px"></div>' : '<button class="btn full" id="rbN" style="margin:8px 0">+ Nouveau client</button>') + '<div class="list" id="rbL"></div>', function (el, close) {
          var paint = function () { var q = el.querySelector('#rbQ').value.trim().toLowerCase(); el.querySelector('#rbL').innerHTML = robs().filter(function (r) { return !q || String(r.name).toLowerCase().indexOf(q) >= 0; }).map(function (r) { var l = lastOf(r), c = acct(r);
            return '<button type="button" class="item" data-r="' + esc(r.id) + '"><div class="grow"><b>' + rangTag(r) + esc(r.name) + '</b><div class="small muted">' + esc([r.num ? 'Robinet ' + r.num : '', r.phone ? '📱 ' + r.phone : 'pas de numéro'].filter(Boolean).join(' · ')) + ' · dernier relevé : ' + (l ? esc(String(l.v)) + ' ' + esc(reg().unit) + (l.d ? ' (' + fr(l.d) + ')' : '') : 'aucun') + '</div></div><span class="badge">' + (c.rest > 0 ? 'doit ' + a.fmt(c.rest) + ' F' : 'à jour') + '</span></button>'; }).join('') || '<div class="empty">Aucun robinet.</div>';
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
    function robSheet(r) {
      if (RO) return robView(r);
      r = r || {}; var c = r.id ? acct(r) : null, L = r.id ? rels(r) : [];
      var accH = function () { return c ? '<div class="grid2f"><div class="kpi"><div class="muted small">Facturé</div><b>' + a.fmt(c.f) + ' F</b></div><div class="kpi"><div class="muted small">Payé</div><b>' + a.fmt(c.p) + ' F</b></div></div>' +
        '<div class="note">' + (c.rest ? 'Reste à payer : <b>' + a.fmt(c.rest) + ' F</b>' : c.avance ? 'Tout est payé · avance : <b>' + a.fmt(c.avance) + ' F</b>' : 'Tout est payé ✅') + '</div>' : ''; };
      var lsH = function () { return (L.length ? '<div class="card"><div class="card-h"><span>Ses relevés</span></div><div class="list">' + L.map(function (x) { return '<div class="item"><div class="grow">' + fr(x.d) + ' · ' + (x.first ? 'premier relevé : ' + esc(String(x.cur)) + ' (non facturé)' : esc(String(x.prev)) + ' → ' + esc(String(x.cur)) + ' = ' + esc(String(x.conso)) + ' ' + esc(x.unit || 'm³')) + '<div class="small muted">' + esc(relSt(x).t) + '</div></div><b>' + (x.first ? '' : a.fmt(x.amount) + ' F') + '</b></div>'; }).join('') + '</div></div>' : '') +
        (c && c.pays.length ? '<div class="card"><div class="card-h"><span>Ses paiements</span></div><div class="list">' + c.pays.map(function (y) { return '<div class="item"><div class="grow">' + fr(y.d) + ' · ' + esc(y.mode || '') + (y.by ? ' · ' + esc(y.by) : '') + '</div><b>' + a.fmt(y.amount) + ' F</b><button class="btn ghost sm" data-pp="' + esc(y.id || '') + '">Imprimer</button></div>'; }).join('') + '</div></div>' : ''); };
      a.sheet('<h2>' + (r.id ? esc(r.name) : 'Nouveau client (robinet)') + '</h2>' +
        (c ? '<div id="rAc">' + accH() + '</div><button class="btn full" id="rPay" style="margin-bottom:8px">Le client a payé</button>' : '') +
        '<div class="grid2f"><label class="field"><span>Nom du client *</span><input class="input" id="rN" maxlength="80" value="' + esc(r.name || '') + '"></label>' +
        '<label class="field"><span>Rang dans la liste (1 = en tête)</span><input class="input" id="rR" type="number" inputmode="numeric" min="1" step="1" value="' + (r.id ? robs().map(function (x) { return x.id; }).indexOf(r.id) + 1 : robs().length + 1) + '"></label></div>' +
        '<div class="small muted" style="margin:-4px 0 8px">Mettez-le où vous voulez : ceux qui sont à ce rang et après descendent d\'une place.</div>' +
        '<div class="grid2f"><label class="field"><span>Téléphone WhatsApp (pour le reçu)</span><input class="input" id="rP" data-ctcname="rN" type="tel" inputmode="tel" maxlength="20" value="' + esc(r.phone || '') + '"></label>' +
        '<label class="field"><span>Numéro du robinet ou du compteur</span><input class="input" id="rM" maxlength="30" value="' + esc(r.num || '') + '"></label></div>' +
        '<div class="grid2f"><label class="field"><span>2e numéro WhatsApp (facultatif)</span><input class="input" id="rP2" data-ctcname="rN2" type="tel" inputmode="tel" maxlength="20" value="' + esc(r.phone2 || '') + '"></label>' +
        '<label class="field"><span>Nom de cette personne (ex. son fils)</span><input class="input" id="rN2" maxlength="80" value="' + esc(r.name2 || '') + '"></label></div>' +
        '<div class="small muted" style="margin:-4px 0 8px">Le reçu part aux deux numéros. Sans numéro, il part sur votre WhatsApp.</div>' +
        '<div class="grid2f"><label class="field"><span>Lieu (quartier, maison…)</span><input class="input" id="rL" maxlength="80" value="' + esc(r.place || '') + '"></label>' +
        '<label class="field"><span>Index de départ (0 si compteur neuf)</span><input class="input" id="rI" type="number" inputmode="decimal" min="0" step="any" value="' + esc(r.idx0 != null ? r.idx0 : '') + '"></label></div>' +
        '<button class="btn full" id="rGo">Enregistrer</button><div id="rLs">' + lsH() + '</div>' +
        (r.id ? '<button class="btn ghost full" id="rOff" style="margin-top:8px">Ce robinet n\'est plus utilisé</button>' : ''), function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          /* Contacts du téléphone (demande du propriétaire, 10/12/2026 : « le téléphone doit proposer la liste des contacts au lieu de copier-coller ») :
             le sélecteur de contacts de Chrome Android ; le numéro et le nom choisis remplissent les cases. */
          var pick = function (tel, nm) { if (!(navigator.contacts && navigator.contacts.select)) return /iPhone|iPad|iPod/i.test(navigator.userAgent) && window.SU_CTCHELP ? window.SU_CTCHELP() : a.toast('Ce téléphone ne permet pas d\'ouvrir les contacts ici : écrivez le numéro');
            navigator.contacts.select(['name', 'tel'], { multiple: false }).then(function (L) { var c = L && L[0]; if (!c) return; var t = (c.tel || [])[0] || '', n = (c.name || [])[0] || '';
              if (!t) return a.toast('Ce contact n\'a pas de numéro'); $(tel).value = String(t).replace(/[^\d+]/g, ''); if (nm && n && !$(nm).value.trim()) $(nm).value = n; a.toast('Numéro ajouté : ' + t); }).catch(function () {}); };
          if ($('rPay')) $('rPay').onclick = function () { paySheet(r); }; /* par-dessus : le Retour revient à cette fiche, avec ce qu'on y a écrit */
          var wireP = function () { [].forEach.call(el.querySelectorAll('[data-pp]'), function (bt) { bt.onclick = function () { var y = (c.pays || []).filter(function (z) { return z.id === bt.dataset.pp; })[0]; if (y) payPrint(r, y); }; }); }; wireP();
          /* Un paiement noté par-dessus : le compte et les listes se refont sur place ; les cases écrites ne sont pas touchées. */
          if (r.id) live(el, function () { if (!$('rAc') || !$('rLs')) return; c = acct(r); L = rels(r); var y = el.scrollTop; $('rAc').innerHTML = accH(); $('rLs').innerHTML = lsH(); wireP(); el.scrollTop = y; });
          $('rGo').onclick = function () { var iv = String($('rI').value).trim(), d = Object.assign({}, r, { owner: PRIVE_OWNER, t: 'eau', k: 'robinet', name: $('rN').value.trim(), phone: $('rP').value.replace(/[^\d+]/g, ''), phone2: $('rP2').value.replace(/[^\d+]/g, ''), name2: $('rN2').value.trim(), num: $('rM').value.trim(), place: $('rL').value.trim(), idx0: iv === '' ? null : +iv.replace(',', '.'), at: r.at || Date.now() }); delete d.id;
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
    var relDoc = function (r, cur, dk, per, start) { var R = reg(), l = lastOf(r) || (start != null ? { v: +start || 0, d: '' } : null), base = { owner: PRIVE_OWNER, t: 'eau', k: 'releve', rid: r.id, name: r.name, phone: r.phone || '', num: r.num || '', cur: cur, unit: R.unit, d: dk, period: per, at: Date.now() };
      if (!l) return Object.assign(base, { first: true, prev: null, conso: 0, amount: 0, paid: true });
      var x = calc(l.v, cur); return Object.assign(base, { prev: l.v, dPrev: l.d || '', conso: x.conso, prix: +R.prix, fixe: +R.fixe || 0, amount: x.amount, delai: +R.delai || 0, due: dueOf(dk, R.delai), paid: false }); };
    function relSheet() {
      var R = reg(), L = robs();
      if (!L.length) return robSheet(null);
      var mo = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' }).format(new Date());
      a.sheet('<h2>Relevé des compteurs</h2><div class="small muted">Écrivez le nouveau relevé de chaque robinet : la consommation et le montant se calculent tout seuls (tarif ' + a.fmt(R.prix) + ' FCFA / ' + esc(R.unit) + ', à payer avant le ' + esc(String(R.delai)) + ' de chaque mois). Laissez vide un robinet pas relevé : rien n\'est facturé.</div>' +
        '<div class="grid2f"><label class="field"><span>Date du relevé</span><input class="input" id="lD" type="date" value="' + day() + '"></label><label class="field"><span>Période</span><input class="input" id="lM" maxlength="40" value="' + esc(mo.charAt(0).toUpperCase() + mo.slice(1)) + '"></label></div>' +
        '<div class="list">' + L.map(function (r, i) { var l = lastOf(r); return '<div class="item" style="flex-wrap:wrap"><div class="grow"><b>' + esc(r.name) + '</b><div class="small muted">' + (l ? 'ancien relevé : <b>' + esc(String(l.v)) + ' ' + esc(R.unit) + '</b>' + (l.d ? ' (' + fr(l.d) + ')' : '') : 'ancien relevé : <b>0 ' + esc(R.unit) + '</b> (premier relevé)') + (r.phone ? '' : ' · pas de numéro') + '</div><div class="small" id="lC' + i + '"></div></div>' +
          '<input class="input" data-i="' + i + '" type="number" inputmode="decimal" min="0" step="any" placeholder="Nouveau relevé" style="max-width:150px"></div>'; }).join('') + '</div>' +
        '<div class="note" id="lT">Total : 0 F</div><label class="row" style="gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="lS" checked> Envoyer le reçu par WhatsApp à chaque client</label>' +
        '<button class="btn full" id="lGo">Enregistrer et envoyer les reçus</button>', function (el, close) {
          var vals = {}, olds = {}, upd = function () { var tot = 0; L.forEach(function (r, i) { var v = vals[i], c = el.querySelector('#lC' + i); if (v == null) { c.innerHTML = ''; return; } var l = lastOf(r) || { v: olds[i] || 0 }; if (v < l.v) { c.innerHTML = '<b style="color:var(--rouge)">Le nouveau relevé est plus petit que l\'ancien</b>'; return; } var x = calc(l.v, v); tot += x.amount; c.innerHTML = 'Consommation : <b>' + x.conso + ' ' + esc(R.unit) + '</b> · Montant : <b>' + a.fmt(x.amount) + ' FCFA</b>' + (odd(r, x.conso) ? ' <b style="color:var(--rouge)">⚠ beaucoup plus que d\'habitude : vérifiez</b>' : ''); }); el.querySelector('#lT').innerHTML = 'Total : <b>' + a.fmt(tot) + ' FCFA</b>'; };
          [].forEach.call(el.querySelectorAll('[data-i]'), function (inp) { inp.oninput = function () { var v = String(this.value).replace(',', '.'); if (v === '') delete vals[this.dataset.i]; else vals[this.dataset.i] = +v; upd(); }; });
          el.querySelector('#lGo').onclick = function () {
            var b = this, per = el.querySelector('#lM').value.trim(), dk = el.querySelector('#lD').value || day(), send = el.querySelector('#lS').checked, todo = [];
            L.forEach(function (r, i) { var v = vals[i]; if (v == null) return; var l = lastOf(r) || { v: olds[i] || 0 }; if (v < l.v) return; todo.push(relDoc(r, v, dk, per, 0)); });
            if (!todo.length) return a.toast('Écrivez au moins un nouveau relevé');
            b.disabled = true; b.textContent = '⏳ Enregistrement…'; var ok = 0, sent = 0, miss = [];
            var next = function (i) { if (i >= todo.length) { close(); a.toast(ok + ' relevé(s) enregistré(s)' + (send ? ', ' + sent + ' reçu(s) envoyé(s)' : '') + (miss.length ? '. Pas envoyé : ' + miss.join(', ') : '')); return; }
              var D = todo[i]; col().add(D).then(function (ref) { ok++; D.id = ref.id; if (!send || D.first) return;
                return sendBill(D).then(function () { sent++; return col().doc(ref.id).update({ sent: Date.now() }); }).catch(function () { miss.push(D.name); }); })
                .catch(function (e) { miss.push(D.name + ' (' + (e.code || 'erreur') + ')'); }).then(function () { next(i + 1); }); };
            next(0);
          };
        });
    }
    var pdfLib = null;
    function jsPDF() { if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF); if (pdfLib) return pdfLib; pdfLib = new Promise(function (ok, ko) { var sc = document.createElement('script'); sc.src = 'js/vendor/jspdf.umd.min.js?v=4.2.1'; sc.onload = function () { ok(window.jspdf.jsPDF); }; sc.onerror = function () { pdfLib = null; ko(); }; document.head.appendChild(sc); }); return pdfLib; }
    /* Le reçu, comme les fiches de novembre 2026 : REÇU — Relevé du …, puis une ligne par information. */
    function billPdf(x) {
      var R = reg(), T = function (v) { return String(v == null ? '' : v).replace(/[  ]/g, ' '); }, F = function (n) { return T(a.fmt(Math.round(n || 0))) + ' FCFA'; }, U = (x.unit || 'm³') === 'm³' ? 'm3' : x.unit, D = function (d) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
      /* Ticket de 80 mm, noir et blanc, comme les fiches de novembre et les tickets du Wi-Fi (demande du propriétaire, 10/12/2026) : imprimable sur l'imprimante thermique. */
      var rows = [['Client', T(x.name)]];
      /* Pas de numéro (rang ou robinet) sur le reçu (demande du propriétaire, 10/12/2026). */
      if (x.first) rows.push(['Ancien relevé', 'Non disponible'], ['Nouveau relevé - ' + D(x.d), T(x.cur) + ' ' + U], ['MONTANT À PAYER', 'Non facturé']);
      else rows.push(['Ancien relevé' + (x.dPrev ? ' - ' + D(x.dPrev) : ''), T(x.prev) + ' ' + U], ['Nouveau relevé - ' + D(x.d), T(x.cur) + ' ' + U], ['Consommation', T(x.conso) + ' ' + U], ['Tarif unitaire', F(x.prix) + ' / ' + U]);
      if (!x.first && x.fixe) rows.push(['Frais fixes', F(x.fixe)]);
      if (!x.first) rows.push(['MONTANT À PAYER', F(x.amount)], ['Délai de paiement', 'le ' + T(x.delai) + ' de chaque mois'], ['Date limite de paiement', D(x.due)]);
      return ticket('REÇU D\'EAU', 'Relevé du ' + D(x.d), T(R.nom || NOM), rows);
    }
    /* Ticket de 80 mm (page de 72 mm, la largeur que la tête imprime), noir et blanc, décoré en noir.
       Lisible et net une fois imprimé (demande du propriétaire, 10/12/2026) : grandes lettres, chiffres en gras, traits épais ;
       si le nom et le chiffre ne tiennent pas sur une ligne, le chiffre passe à la ligne suivante (jamais coupé ni serré). */
    function ticket(title, sub1, sub2, rows) {
      return jsPDF().then(function (J) {
        var m = new J({ unit: 'mm', format: [72, 200] }), wid = function (t, st, sz) { m.setFont('helvetica', st); m.setFontSize(sz); return m.getTextWidth(String(t)); };
        var subL = (function () { m.setFont('helvetica', 'normal'); m.setFontSize(10); return m.splitTextToSize(String(sub2 || ''), 64); })();
        var L = rows.map(function (rw) { var big = /^MONTANT|^PAY/.test(rw[0]), ls = big ? 12.5 : 10.5, lv = big ? 12.5 : 11.5, v = String(rw[1]);
          var fit = wid(rw[0], big ? 'bold' : 'normal', ls) + wid(v, 'bold', lv) + 4 <= (big ? 61 : 65);
          var vl = fit ? [v] : (function () { m.setFont('helvetica', 'bold'); m.setFontSize(lv); return m.splitTextToSize(v, big ? 61 : 65); })();
          return { l: rw[0], v: vl, big: big, fit: fit, ls: ls, lv: lv, h: big ? (fit ? 13 : 13 + 6 * vl.length) : (fit ? 8 : 8 + 5.6 * vl.length) }; });
        var H = 31 + subL.length * 4.8 + L.reduce(function (t, r) { return t + r.h; }, 0) + 16, doc = new J({ unit: 'mm', format: [72, H] }), y;
        var wave = function (y0) { doc.setLineWidth(0.7); for (var x0 = 4; x0 < 68; x0 += 4) { doc.line(x0, y0, x0 + 2, y0 - 1.4); doc.line(x0 + 2, y0 - 1.4, x0 + 4, y0); } };
        var dash = function (y0) { doc.setLineWidth(0.45); for (var x0 = 3.5; x0 < 68.5; x0 += 3) doc.line(x0, y0, Math.min(68.5, x0 + 1.8), y0); };
        doc.setDrawColor(0); doc.setFillColor(0); doc.setTextColor(0); doc.setLineWidth(0.7); doc.roundedRect(1, 1.5, 70, H - 3, 3, 3, 'S');
        doc.roundedRect(3, 4, 66, 11, 2, 2, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(title, 36, 11.8, { align: 'center' });
        doc.setTextColor(0); y = 21.5; doc.setFontSize(11.5); doc.text(sub1, 36, y, { align: 'center' }); y += 5;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10); subL.forEach(function (t) { doc.text(t, 36, y, { align: 'center' }); y += 4.8; });
        y += 0; wave(y); y += 8;
        L.forEach(function (r) {
          if (r.big) { doc.setLineWidth(1); doc.roundedRect(2.5, y - 6, 67, r.h - 3, 1.8, 1.8, 'S'); doc.setFont('helvetica', 'bold'); doc.setFontSize(r.ls); doc.text(r.l, 5, y);
            doc.setFontSize(r.lv); if (r.fit) doc.text(r.v[0], 67, y, { align: 'right' }); else r.v.forEach(function (t, i) { doc.text(t, 67, y + 6 * (i + 1), { align: 'right' }); }); }
          else { doc.setFont('helvetica', 'normal'); doc.setFontSize(r.ls); doc.text(r.l, 3.5, y); doc.setFont('helvetica', 'bold'); doc.setFontSize(r.lv);
            if (r.fit) doc.text(r.v[0], 68.5, y, { align: 'right' }); else r.v.forEach(function (t, i) { doc.text(t, 68.5, y + 5.6 * (i + 1), { align: 'right' }); });
            dash(y + r.h - 5.2); }
          y += r.h; });
        y -= 2; wave(y); y += 7.5; doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text('Jërëjëf !', 36, y, { align: 'center' });
        return doc.output('blob');
      });
    }
    /* À qui envoyer : les numéros du client (jusqu'à 2, chacun avec son nom : le père et le fils…) ; sans numéro, chez Cheikh (demande du propriétaire, 10/12/2026). */
    var ME_WA = '221777281699';
    var nz = function (v) { return String(v || '').replace(/\D/g, '').replace(/^00/, '').replace(/^(\d{9})$/, '221$1'); };
    var dests = function (x) { var r = robOf(x.rid) || x, T = [[nz(r.phone), r.name || x.name], [nz(r.phone2), r.name2 || r.name || x.name]].filter(function (t) { return /^\d{10,15}$/.test(t[0]); });
      if (T.length > 1 && T[0][0] === T[1][0]) T.pop(); return T.length ? T : [[ME_WA, 'Cheikh', true]]; };
    /* Numéro WhatsApp de l'eau (demande du propriétaire, 12/12/2026 : « relier le 76 260 07 92 avec les robinets ») : les reçus partent de `wa.eauPhoneId`
       (réglages) ; s'il n'est pas encore prêt ou si Meta refuse, ils partent du numéro de l'entreprise comme avant. */
    var waSend = function (to, nm, title, file, blob) { var W = ((window.SU_OPTS || {}).wa || {}), R = reg(); if (!W.phoneId && !W.eauPhoneId) return Promise.reject({ error: 'WhatsApp' });
      var one = function (pid) { var q = 'phoneId=' + encodeURIComponent(pid) + '&to=' + to + '&kind=doc&priv=1&name=' + encodeURIComponent(nm || '') + '&title=' + encodeURIComponent(title) + '&contact=' + encodeURIComponent(R.tel || '') + '&file=' + encodeURIComponent(file);
        return window.SU_CLIENTS.waRaw('/wa/notify?' + q, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: blob }).then(function (r) { if (!r.ok) throw { error: 'refusé' }; return r; }); };
      if (!W.eauPhoneId || W.eauPhoneId === W.phoneId) return one(W.phoneId);
      return one(W.eauPhoneId).catch(function (e) { if (!W.phoneId) throw e; return one(W.phoneId); }); };
    /* Envoie le reçu à tous les numéros ; rend la liste des noms qui l'ont reçu. */
    function sendBill(x) {
      return billPdf(x).then(function (blob) { var got = [];
        return Promise.all(dests(x).map(function (t) { var title = (t[2] ? 'reçu d\'eau de ' + x.name + ' (pas de numéro) du ' : 'reçu d\'eau du ') + fr(x.d) + ' : ' + a.fmt(x.amount) + ' FCFA à payer avant le ' + fr(x.due);
          return waSend(t[0], t[1], title, 'recu-eau-' + (x.d || ''), blob).then(function () { got.push(t[1]); }).catch(function () {}); })).then(function () { if (!got.length) throw { error: 'refusé' }; return got; }); });
    }
    /* Avis de paiement (ticket noir et blanc comme le reçu) : quand l'un paie, tous les numéros du client sont prévenus (demande du propriétaire, 10/12/2026). */
    function payPdf(r, v, mode, d, by, rest) {
      var T = function (z) { return String(z == null ? '' : z).replace(/[  ]/g, ' '); }, F = function (n) { return T(a.fmt(Math.round(n || 0))) + ' FCFA'; };
      var rows = [['Client', T(r.name)], ['Payé par', T(by || r.name)], ['Date', fr(d)], ['Moyen', T(mode)], ['MONTANT REÇU', F(v)], [rest > 0 ? 'Reste à payer' : 'Compte', rest > 0 ? F(rest) : 'Tout est payé']];
      return ticket('PAIEMENT REÇU', 'Eau · ' + fr(d), T(reg().nom || NOM), rows);
    }
    /* Imprimer depuis le logiciel (demande du propriétaire, 10/12/2026) : sur téléphone, le ticket part vers l'application de l'imprimante
       thermique (Partager › RawBT, imprimante Bluetooth…) ou vers Imprimer ; sur ordinateur, la fenêtre d'impression s'ouvre. */
    function printTicket(blob, name) {
      var f = null; try { f = new File([blob], (name || 'ticket') + '.pdf', { type: 'application/pdf' }); } catch (e) {}
      if (/Android|iPhone|iPad/i.test(navigator.userAgent) && f && navigator.canShare && navigator.canShare({ files: [f] })) {
        navigator.share({ files: [f], title: 'Imprimer le ticket' }).catch(function () {}); a.toast('Choisissez votre imprimante (ou Imprimer)'); return; }
      if (window.SU_FIND && SU_FIND.printPdf) SU_FIND.printPdf(blob, (name || 'ticket') + '.pdf'); else window.open(URL.createObjectURL(blob), '_blank');
    }
    /* Ticket d'un paiement déjà noté : ce qui restait juste après ce paiement. */
    function payPrint(r, y) {
      var c = acct(r), k = function (z) { return (z.d || '') + String(z.at || 0); }, done = c.pays.filter(function (z) { return k(z) <= k(y); }).reduce(function (t, z) { return t + (+z.amount || 0); }, 0);
      if (!c.pays.some(function (z) { return z.at === y.at && +z.amount === +y.amount; })) done += +y.amount || 0;
      var bills = rels(r).filter(function (x) { return !x.first && (x.d || '') <= (y.d || ''); }).reduce(function (t, x) { return t + (x.paidBefore ? 0 : Math.round(+x.amount || 0)); }, 0);
      payPdf(r, +y.amount || 0, y.mode || '', y.d || day(), y.by || r.name, Math.max(0, bills - done)).then(function (bl) { printTicket(bl, 'paiement-eau-' + (y.d || '')); });
    }
    function askPrint(r, d) {
      a.sheet('<h2>Paiement noté</h2><p class="muted">' + esc(r.name) + ' · ' + a.fmt(d.amount) + ' F</p><div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="apP">Imprimer le ticket</button><button class="btn ghost" id="apN">Plus tard</button></div>',
        function (el, close) { el.querySelector('#apN').onclick = close; el.querySelector('#apP').onclick = function () { close(); payPrint(r, d); }; });
    }
    function payTell(r, v, mode, d, by) {
      var rest = acct(r).rest, x = { rid: r.id, name: r.name };
      return payPdf(r, v, mode, d, by, rest).then(function (blob) { return Promise.all(dests(x).map(function (t) {
        var title = (t[2] ? 'paiement de ' + r.name + ' : ' : 'paiement reçu : ') + a.fmt(v) + ' FCFA' + (by && by !== t[1] ? ' (payé par ' + by + ')' : '') + (rest > 0 ? ', reste ' + a.fmt(rest) + ' FCFA' : ', tout est payé');
        return waSend(t[0], t[1], title, 'paiement-eau-' + d, blob).catch(function () {}); })); });
    }
    function relOpen(x) {
      var html = function () { return '<h2>Reçu d\'eau · ' + esc(x.name) + '</h2><div class="small muted">Relevé du ' + fr(x.d) + (x.period ? ' · ' + esc(x.period) : '') + (x.wa ? ' · reçu par WhatsApp' : '') + '</div>' +
        '<div class="list">' + (x.first ? [['Nouveau relevé', x.cur + ' ' + (x.unit || 'm³')], ['Montant', 'Non facturé (premier relevé)']] : [['Ancien relevé' + (x.dPrev ? ' (' + fr(x.dPrev) + ')' : ''), x.prev + ' ' + (x.unit || 'm³')], ['Nouveau relevé', x.cur + ' ' + (x.unit || 'm³')], ['Consommation', x.conso + ' ' + (x.unit || 'm³')], ['Tarif unitaire', a.fmt(x.prix) + ' FCFA'], x.fixe ? ['Frais fixes', a.fmt(x.fixe) + ' FCFA'] : null, ['Montant à payer', a.fmt(x.amount) + ' FCFA'], x.due ? ['Date limite', fr(x.due)] : null]).filter(Boolean).map(function (r) { return '<div class="item"><div class="grow">' + r[0] + '</div><b>' + esc(String(r[1])) + '</b></div>'; }).join('') + '</div>' +
        (x.first ? '' : (function () { var st = relSt(x); return '<div class="grid2f"><div class="kpi"><div class="muted small">Déjà payé</div><b>' + a.fmt(st.paid || 0) + ' F</b></div><div class="kpi"><div class="muted small">Reste à payer</div><b>' + a.fmt(st.rest || 0) + ' F</b></div></div>' +
          '<div class="note">' + (x.hist ? 'Relevé repris des fiches d\'avant : touchez « Le client a payé » s\'il a payé (même une partie).' : st.t + (st.rest && x.due && x.due < day() ? ' · <b style="color:var(--rouge)">date limite dépassée</b>' : '')) + (x.sent ? ' · reçu envoyé sur WhatsApp' : '') + '</div>' +
          (st.rest > 0 && !RO ? '<button class="btn full" id="oPay">Le client a payé</button>' : ''); })()) +
        /* Numéros du client, à ajouter ou changer d'ici (demande du propriétaire, 10/12/2026 : « comment ajouter les numéros de téléphone ? ») */
        (function () { var r = robOf(x.rid) || {}, n = [r.phone ? esc(r.name || x.name) + ' : ' + esc(r.phone) : '', r.phone2 ? esc(r.name2 || r.name || '') + ' : ' + esc(r.phone2) : ''].filter(Boolean);
          if (RO) return n.length ? '<div class="note" style="margin-top:8px">📱 ' + n.join('<br>📱 ') + '</div>' : '';
          return '<div class="note" style="margin-top:8px">📱 ' + (n.length ? n.join('<br>📱 ') : 'Pas encore de numéro : le reçu part sur votre WhatsApp.') + '</div><button class="btn full" id="oTel" style="margin-top:6px">' + (n.length ? 'Changer les numéros de téléphone' : '+ Ajouter les numéros de téléphone') + '</button>'; })() +
        '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="oPrt">Imprimer le reçu</button><button class="btn ghost" id="oPdf">Voir le reçu</button>' + (!x.first && !RO ? '<button class="btn ghost" id="oSend">' + (x.sent ? 'Renvoyer' : 'Envoyer') + ' sur WhatsApp</button>' : '') + (RO ? '' : '<button class="btn ghost" id="oDel">Retirer</button>') + '</div>'; };
      a.sheet(html(), function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          var wire = function () {
          if ($('oPay')) $('oPay').onclick = function () { var r = robOf(x.rid); if (!r) return a.toast('Robinet introuvable'); paySheet(r, x); }; /* par-dessus : le Retour revient à ce reçu */
          if ($('oTel')) $('oTel').onclick = function () { var r = robOf(x.rid); if (!r) return a.toast('Robinet introuvable'); robSheet(r); setTimeout(function () { var F = document.querySelectorAll('#rP'), f = F[F.length - 1]; if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } }, 350); };
          if ($('oPrt')) $('oPrt').onclick = function () { billPdf(x).then(function (bl) { printTicket(bl, 'recu-eau-' + (x.d || '')); }); };
          $('oPdf').onclick = function () { billPdf(x).then(function (bl) { if (window.SU_FIND && SU_FIND.viewPdf) SU_FIND.viewPdf(bl, 'recu-eau'); else window.open(URL.createObjectURL(bl), '_blank'); }); };
          if ($('oSend')) $('oSend').onclick = function () { var b = this; b.disabled = true; sendBill(x).then(function (got) { col().doc(x.id).update({ sent: Date.now() }); a.toast('Reçu envoyé à ' + got.join(' et ')); close(); }).catch(function () { b.disabled = false; a.toast('Non envoyé (numéro ou WhatsApp)'); }); };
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
      a.sheet('<h2>' + (x.id ? 'Modifier' : 'Ajouter') + ' · ' + esc((TABS.filter(function (z) { return z[0] === t; })[0] || [])[1] || '') + '</h2><div class="small muted">🔒 Vous seul le verrez.</div>' +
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
            b.disabled = true;
            (x.id ? col().doc(x.id).set(d) : col().add(d)).then(function () { close(); a.toast('Enregistré dans votre espace privé'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
          };
          if ($('eDel')) $('eDel').onclick = function () { var b = this; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Touchez encore pour retirer'; return; }
            col().doc(x.id).delete().then(function () { close(); a.toast('Retiré'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
  };
})();
