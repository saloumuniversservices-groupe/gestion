/* Gestion SU — Devis : préparer un prix pour le client, l'envoyer en PDF sur WhatsApp, puis le transformer en vente d'un geste.
   Les totaux se calculent tout seuls. Les anciens devis de l'ancien logiciel sont gardés pour l'historique. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var st = { f: 'ouverts', q: '' }, PRO = ''; /* PRO : devis fait par « Facture proforma », à montrer tout de suite */
  var ST = { attente: ['En attente', 'warn'], accepte: ['Accepté', ''], vendu: ['Transformé en vente', ''], refuse: ['Refusé', 'grey'], ancien: ['À trier', 'warn'], nonexec: ['Non exécuté', 'grey'], annule: ['Annulé', 'grey'] };
  /* Un devis ne reste pas en attente sans fin : après sa durée de validité il est « dépassé » et il faut décider.
     Les devis repris de l'ancien logiciel sont « à trier » : exécuté (transformé en vente, avec sa facture) ou classé non exécuté. Rien n'est effacé. */
  function isOpen(d) { return d.status === 'attente' || d.status === 'accepte'; }
  function startOf(d) { var a = A(), t = d.keptAt || d.oldAt || ((a.toDate(d.at) || new Date()).getTime()); return t; }
  function isLate(d) { return d.kind !== 'cmd' && isOpen(d) && Date.now() - startOf(d) > (d.validDays || 15) * 864e5; }
  function boss() { var a = A(); return !!a.S.owner || a.can(['patron']); }
  /* Cette vente est-elle bien celle de ce devis ? Au moins un article en commun, et le même client (ou au moins la moitié des articles du devis).
     Mandiaye, 22/12/2026 (v958) : le devis D2026-00034 était « Transformé en vente » avec la facture d'un autre client. */
  function fits(d, s) {
    var k = function (i) { return i.pid || String(i.name || '').trim().toLowerCase(); }, V = ((s && s.items) || []).map(k), Q = ((d && d.items) || []).map(k), n = Q.filter(function (x) { return V.indexOf(x) >= 0; }).length;
    if (!n) return false;
    var nm = function (c) { return String((c && c.name) || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean).sort().join(' '); };
    var tel = function (c) { return String((c && c.phone) || '').replace(/\D/g, '').slice(-9); }, c1 = d.client, c2 = s.client;
    var same = (d.clientKey && d.clientKey === s.clientKey) || (tel(c1).length === 9 && tel(c1) === tel(c2)) || (nm(c1) && nm(c1) === nm(c2));
    return !!same || n * 2 >= Q.length;
  }
  window.SU_QUOTES = { isLate: isLate, isOpen: isOpen, fits: fits };
  function totalOf(items) { return (items || []).reduce(function (t, i) { return t + Math.round((i.qty || 0) * (i.price || 0)); }, 0); }
  function canMake() { return A().can(['vendeur', 'magasinier', 'agro', 'atelier', 'comptable']); }

  window.SU_VIEWS.devis = function (arg) {
    if (/^commandes(\/|$)/.test(String(arg || '')) && window.SU_CCLI) return window.SU_CCLI.view(String(arg).slice(10)); /* Ventes › Commandes clients (js/pourclient.js, v1030) */
    /* « Nouveau devis » du menu : la liste s'affiche et la fiche du nouveau devis s'ouvre tout de suite. */
    var neuf = arg === 'nouveau' || arg === 'reparation' || arg === 'proforma', nk = arg === 'reparation' ? 'rep' : arg === 'proforma' ? 'pro' : ''; if (neuf) arg = null;
    if (arg) return viewOne(arg);
    var a = A(), esc = a.esc, dpf = null;
    a.shell('devis', '<div class="stack"><div class="head"><div><h1>Devis</h1><div class="muted" id="dvCount">Chargement…</div></div></div>' + (canMake() ? '<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="dvNew">Nouveau devis</button><button class="btn" id="dvRep">Devis réparation</button></div>' : '') +
      '<label class="search">' + a.I.search + '<input id="dvQ" type="search" placeholder="Client, numéro, véhicule" value="' + esc(st.q) + '"></label>' +
      '<div class="chips" id="dvF">' + [['ouverts', 'En attente'], ['tri', 'À trier'], ['late', 'Dépassés'], ['vendus', 'Transformés'], ['classes', 'Classés'], ['tous', 'Tous']].map(function (c) { return '<button class="chip' + (st.f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<div class="grid4" id="dvK"></div><div class="card list" id="dvL"><div class="empty">Chargement…</div></div></div>');
    var all = [];
    var draw = function () {
      var el = document.getElementById('dvL'); if (!el) return;
      var q = st.q.trim().toLowerCase(), QR = window.SU_FIND && window.SU_FIND.qDate ? window.SU_FIND.qDate(q) : null; if (QR) q = '';
      var l = all.filter(function (d) {
        if (st.f === 'ouverts' && !isOpen(d)) return false;
        if (st.f === 'vendus' && d.status !== 'vendu') return false;
        if (st.f === 'tri' && d.status !== 'ancien') return false;
        if (st.f === 'late' && !isLate(d)) return false;
        if (st.f === 'classes' && !(d.status === 'nonexec' || d.status === 'refuse' || d.status === 'annule')) return false;
        if (st.f === 'tous' && (d.status === 'nonexec')) return false;
        var cl = d.client || {};
        if (!(!window.SU_FIND || !window.SU_FIND.dateOk || window.SU_FIND.dateOk('devis', d.oldAt || d.at || d.createdAt, QR))) return false;
        return !q || (dpf ? dpf.hay({ cli: [cl.name, cl.phone].join(' '), no: d.no, veh: d.vehicle }) : [d.no, cl.name, cl.phone, d.vehicle].join(' ')).toLowerCase().indexOf(q) >= 0;
      });
      var open = all.filter(isOpen), sold = all.filter(function (d) { return d.status === 'vendu'; });
      document.getElementById('dvCount').textContent = all.length + ' devis';
      document.getElementById('dvK').innerHTML = '<div class="card kpi"><div class="t">En attente</div><div class="v">' + a.fmt(open.reduce(function (t, d) { return t + d.total; }, 0)) + ' F</div><div class="small muted">' + open.length + ' devis</div></div>' +
        (function () { var tri = all.filter(function (d) { return d.status === 'ancien'; }), late = all.filter(isLate); return (tri.length ? '<div class="card kpi"><div class="t">À trier</div><div class="v warn">' + tri.length + '</div><div class="small muted">exécuté ou non exécuté ?</div></div>' : '') + (late.length ? '<div class="card kpi"><div class="t">Dépassés</div><div class="v warn">' + late.length + '</div><div class="small muted">à vendre, prolonger ou classer</div></div>' : ''); })() +
        '<div class="card kpi"><div class="t">Transformés en vente</div><div class="v ok">' + a.fmt(sold.reduce(function (t, d) { return t + d.total; }, 0)) + ' F</div><div class="small muted">' + sold.length + ' devis</div></div>';
      var fd = function (t) { return t ? esc(new Intl.DateTimeFormat('fr-FR').format(t)) : ''; };
      if (st.f === 'tri') {
        var old3 = l.filter(function (d) { return !d.match && Date.now() - startOf(d) > 90 * 864e5; });
        el.innerHTML = (boss() && old3.length ? '<div class="item" style="background:rgba(31,90,34,.05)"><span class="grow small">' + old3.length + ' devis ont plus de 3 mois et aucune facture trouvée.</span><button class="btn sm" id="dvBulk">Les classer non exécutés</button></div>' : '') +
          (l.length ? l.slice(0, 400).map(function (d) {
            var t = d.oldAt ? new Date(d.oldAt) : a.toDate(d.at), m = d.match;
            return '<div class="item" style="flex-wrap:wrap;gap:8px"><a class="grow" href="#/devis/' + encodeURIComponent(d.id) + '" style="min-width:200px"><b>' + esc(d.no) + '</b> · ' + esc((d.client && d.client.name) || 'Client') + '<div class="small muted">' + fd(t) + ' · ' + a.fmt(d.total) + ' F · ' + (d.items || []).length + ' article(s)</div>' +
              (m ? '<div class="small" style="color:#1f5a22">Facture trouvée : <b>' + esc(m.sale) + '</b> · ' + a.fmt(m.total) + ' F · ' + esc(m.date || '') + ' · ' + m.ov + ' % des articles</div>' : '<div class="small muted">Aucune facture trouvée pour ce client.</div>') + '</a>' +
              (canMake() ? '<span class="row" style="gap:6px;flex-wrap:wrap">' + (m ? '<button class="btn sm" data-ty="' + esc(d.id) + '">C\'est cette facture</button><button class="btn sm ghost" data-tn="' + esc(d.id) + '">Ce n\'est pas elle</button>' : '<button class="btn sm ghost" data-tk="' + esc(d.id) + '">Garder en attente</button>') + '<button class="btn sm ghost danger" data-tc="' + esc(d.id) + '">Non exécuté</button></span>' : '') + '</div>';
          }).join('') : '<div class="empty">Plus aucun devis à trier.</div>');
        var get = function (id) { return all.filter(function (x) { return x.id === id; })[0]; }, up = function (d, data, msg) { data.updatedAt = Date.now(); data.updatedBy = a.S.email; return a.db.collection('quotes').doc(d.id).update(data).then(function () { a.toast(msg); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        var del = firebase.firestore.FieldValue.delete();
        el.querySelectorAll('[data-ty]').forEach(function (b) { b.onclick = function () { var d = get(b.dataset.ty); b.disabled = true; up(d, { status: 'vendu', saleNo: d.match.sale, sortedBy: a.myName(), sortedAt: Date.now() }, 'Transformé en vente : ' + d.match.sale).then(function () { a.log('ventes', a.myName() + ' a rattaché le devis ' + d.no + ' à la facture ' + d.match.sale); }); }; });
        el.querySelectorAll('[data-tn]').forEach(function (b) { b.onclick = function () { b.disabled = true; up(get(b.dataset.tn), { match: del, noMatch: true }, 'Facture écartée'); }; });
        el.querySelectorAll('[data-tk]').forEach(function (b) { b.onclick = function () { var d = get(b.dataset.tk); b.disabled = true; up(d, { status: 'attente', keptAt: Date.now() }, 'Gardé en attente pour ' + (d.validDays || 15) + ' jours'); }; });
        el.querySelectorAll('[data-tc]').forEach(function (b) { b.onclick = function () { var d = get(b.dataset.tc); b.disabled = true; up(d, { status: 'nonexec', sortedBy: a.myName(), sortedAt: Date.now() }, 'Classé non exécuté').then(function () { a.log('ventes', a.myName() + ' a classé non exécuté le devis ' + d.no); }); }; });
        var bk = el.querySelector('#dvBulk'); if (bk) bk.onclick = function () {
          a.sheet('<h2>Classer ' + old3.length + ' devis non exécutés ?</h2><div class="small muted">Ce sont les devis de plus de 3 mois sans aucune facture trouvée. Ils sortent de la liste mais restent gardés dans « Classés » : on peut les remettre en attente.</div><button class="btn full" id="bkGo" style="margin-top:10px">Oui, les classer</button><button class="btn ghost full" id="bkNo" style="margin-top:8px">Non</button>', function (sh, close) {
            sh.querySelector('#bkNo').onclick = close;
            sh.querySelector('#bkGo').onclick = function () { this.disabled = true; var b = a.db.batch(), now = Date.now(); old3.slice(0, 450).forEach(function (d) { b.update(a.db.collection('quotes').doc(d.id), { status: 'nonexec', sortedBy: a.myName(), sortedAt: now, updatedAt: now, updatedBy: a.S.email }); }); b.commit().then(function () { a.log('ventes', a.myName() + ' a classé non exécutés ' + old3.length + ' devis de plus de 3 mois'); close(); a.toast(old3.length + ' devis classés'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
          });
        };
        return;
      }
      el.innerHTML = l.length ? l.slice(0, 600).map(function (d) {
        var s = isLate(d) ? ['Dépassé', 'out'] : (ST[d.status] || ST.attente), t = d.oldAt ? new Date(d.oldAt) : a.toDate(d.at);
        return '<a class="item" href="#/devis/' + encodeURIComponent(d.id) + '"><div class="grow"><b>' + esc(d.no) + '</b> · ' + esc((d.client && d.client.name) || 'Client') + '<div class="small muted">' + (t ? esc(new Intl.DateTimeFormat('fr-FR').format(t)) : '') + ' · ' + a.fmt(d.total) + ' F</div></div><span class="badge ' + s[1] + '">' + s[0] + '</span></a>';
      }).join('') : '<div class="empty">Aucun devis pour ce choix.</div>';
    };
    document.getElementById('dvQ').oninput = function (e) { st.q = e.target.value; draw(); };
    /* Petit filtre avant d'écrire : client, numéro ou véhicule. */
    if (window.SU_FIND && window.SU_FIND.dateFilter) window.SU_FIND.dateFilter('dvQ', 'devis', function () { draw(); });
    dpf = window.SU_FIND ? window.SU_FIND.pageFilter('dvQ', 'devis', [['tout', 'Tout'], ['cli', 'Client', 'Nom ou téléphone du client'], ['no', 'Numéro', 'Numéro du devis'], ['veh', 'Véhicule', 'Véhicule (modèle, matricule)']], function () { draw(); }) : null;
    document.getElementById('dvF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; st.f = b.dataset.f; this.querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var nb = document.getElementById('dvNew'); if (nb) nb.onclick = function () { editSheet(null); };
    var nr = document.getElementById('dvRep'); if (nr) nr.onclick = function () { editSheet(null, 'rep'); };
    if (neuf && canMake()) { try { history.replaceState(null, '', '#/devis'); } catch (e) {} editSheet(null, nk); }
    a.sub(a.live('quotes').onSnapshot(function (q) { all = []; q.forEach(function (d) { var x = d.data(); if (x.kind === 'cmd') return; /* commande pour un client : sa propre page */ x.id = d.id; all.push(x); }); all.sort(function (x, y) { return ((y.oldAt || (a.toDate(y.at) || new Date()).getTime()) - (x.oldAt || (a.toDate(x.at) || new Date()).getTime())); }); draw(); }, function () { document.getElementById('dvL').innerHTML = '<div class="empty">Lecture refusée.</div>'; }));
  };

  /* Créer ou modifier un devis : produits du catalogue (pièces et services) et lignes libres. */
  /* kind 'rep' : devis de réparation, au même format que l'atelier (véhicule, panne, travaux, délai, conditions, signatures),
     sans passer par la réception ni le diagnostic : ex. un client appelle Abdoulaye ou Mandiaye, explique sa panne et demande un devis. */
  /* Un devis se fait même si la pièce est en rupture (demande du propriétaire, 17/12/2026) : la ligne dit seulement « à commander » ; la vente attendra qu'elle soit en stock. */
  function stkShort(p, n) { var S = window.SU_STOCK, a = A(); if (!p || !S || p.unit === 'service' || p.own) return ''; var q = S.qtyAt(p, 'Tous les lieux'); if (q === null || q >= (+n || 0)) return ''; return '<div class="at-short small">📦 À commander : ' + (q > 0 ? 'seulement ' + a.qty(q) + ' en stock' : 'en rupture') + '</div>'; }
  function editSheet(d, kind) {
    /* kind 'pro' (Ventes › Facture proforma, 15/12/2026) : la même fiche ; enregistrée comme un devis, puis la proforma s'ouvre.
       Un compte qui ne peut pas enregistrer de devis (lecture + agro) fait quand même sa proforma en PDF, sans rien enregistrer. */
    var pro = !d && kind === 'pro', proRo = pro && A().S.ro && !A().S.atRw;
    var rep = kind === 'rep' || !!(d && d.kind === 'rep'), RP = (d && d.repair) || {};
    var a = A(), esc = a.esc, lines = d ? JSON.parse(JSON.stringify(d.items || [])) : [], products = [];
    var FE = window.SU_FACTEDIT, TR = !!(d && FE && FE.can()), CD = !TR && !!(a.S.owner || a.S.manager), /* remise aussi sur un nouveau devis (12/12/2026) */ needWhy = TR && (!isOpen(d) || !!d.legacy);
    var dayOf = function (x) { var t = x.oldAt ? new Date(x.oldAt) : a.toDate(x.at); return t ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(t) : ''; };
    var disc = function () { var e = document.getElementById('vRm'); return e ? Math.max(0, Math.round(+e.value || 0)) : Math.round(+(d && d.discount) || 0); };
    a.sheet('<h2>' + (d ? 'Modifier ' + esc(d.no) : rep ? 'Devis réparation' : pro ? 'Nouvelle facture proforma' : 'Nouveau devis') + '</h2>' +
      (pro ? '<div class="small muted">Pour un devis déjà fait : ouvrez-le, puis touchez « Facture proforma ».' + (proRo ? ' Elle est gardée dans le logiciel comme un devis (numéro D…), à retrouver dans le menu Devis.' : '') + '</div>' : '') +
      /* Comme une réparation à l'atelier : 1. le client (connu, ou « Nouveau client »), puis son véhicule ; 2. les pièces et la main-d'œuvre. */
      '<div class="field"><span><b>1. Le client *</b></span><div id="vPick"></div></div>' +
      '<div id="vRest"' + (d ? '' : ' hidden') + '>' +
      (rep ? '<div class="small" style="margin:6px 0"><b>2. La panne et les travaux</b></div>' +
        '<label class="field"><span>Panne expliquée par le client *</span><textarea class="input" id="vPan" rows="2" maxlength="400" placeholder="Ce que le client a dit (au téléphone ou sur place)">' + esc(RP.complaint || '') + '</textarea></label>' +
        '<label class="field"><span>Travaux à effectuer *</span><textarea class="input" id="vW" rows="3" maxlength="600" placeholder="Ce que l\'atelier va faire">' + esc(RP.work || '') + '</textarea></label>' +
        '<label class="field"><span>Délai : sortie prévue le</span><input class="input" id="vDl" type="date" value="' + esc(RP.delay || '') + '"></label>' +
        '<label class="choice"><input type="checkbox" id="vDx"' + (RP.diagDue ? ' checked' : '') + '><span>Le diagnostic reste dû même si le client refuse le devis</span></label>' : '') +
      '<div class="small" style="margin:6px 0"><b>' + (rep ? '3' : '2') + '. Pièces et main-d\'œuvre</b></div>' +
      '<div class="field"><span>Société *</span><div class="seg co-seg" id="vCo">' + ['SA', 'SUNUS'].map(function (k) { return '<button type="button" data-co="' + k + '" class="' + ((d && d.company || (proRo ? 'SUNUS' : 'SA')) === k ? 'on' : '') + '">' + (k === 'SA' ? 'Saloum Automobile<br><small>sans TVA</small>' : 'Saloum Univers Services Groupe<br><small>TVA 18 %</small>') + '</button>'; }).join('') + '</div></div>' +
      '<label class="search">' + a.I.search + '<input id="vQ" type="search" autocomplete="off" placeholder="Ajouter une pièce ou un service"></label>' + (a.sortBar ? a.sortBar('pieces') : '') + '<div class="list card" id="vR" hidden></div>' +
      '<button type="button" class="btn ghost sm" id="vFree" style="width:max-content">' + 'Ajouter main d\'œuvre ou diagnostic</button>' +
      '<div class="card list" id="vL"></div><div class="card kpi" style="text-align:center"><div class="t">' + (pro ? 'Total de la proforma' : 'Total du devis') + '</div><div class="v" id="vT">0 F</div><div class="small muted" id="vTx"></div></div>' +
      '<label class="field"><span>Valable (jours)</span><input class="input" id="vD" type="number" min="1" max="90" value="' + (d && d.validDays || 40) + '"></label>' +
      /* Gérant ou personne de confiance : un devis (ancien ou nouveau, quel que soit son état) se modifie entièrement, avec la date, la remise et un motif gardé. */
      (CD ? '<label class="field"><span>Remise (F)</span><input class="input" id="vRm" type="number" inputmode="numeric" min="0" value="' + Math.round(+(d && d.discount) || 0) + '"></label>' : '') +
      (TR ? '<div class="grid2f"><label class="field"><span>Date du devis</span><input class="input" id="vDt" type="date" value="' + esc(dayOf(d)) + '"></label><label class="field"><span>Remise (F)</span><input class="input" id="vRm" type="number" inputmode="numeric" min="0" value="' + Math.round(+d.discount || 0) + '"></label></div>' +
        '<label class="field"><span>Pourquoi cette modification ?' + (needWhy ? ' *' : '') + '</span><input class="input" id="vWhy" maxlength="200" placeholder="ex. erreur de prix, mauvais client…"></label>' : '') +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost sm" id="vSee" title="Voir en PDF (A4), sans rien enregistrer"' + (proRo ? ' hidden' : '') + '>Voir en PDF</button></div>' +
      '<button class="btn full" id="vGo">' + (pro ? 'Faire la facture proforma' : 'Enregistrer le devis') + '</button></div>',
      function (el, close) {
        var $ = function (id) { return el.querySelector('#' + id); }, co = (d && d.company) || (proRo ? 'SUNUS' : 'SA');
        /* Fruits, légumes, poissons : sans TVA, comme à la caisse. */
        var tx = function (L) { var X = window.SU_DOCS.coTax(co, totalOf(L) - disc()), P = L.filter(function (l) { return l.pid; }); if ((pro || (d && d.sub && d.sub.rate === 0)) && X.rate && P.length && window.SU_IS_AGRO && P.every(function (l) { return window.SU_IS_AGRO(l.cat); })) { X.rate = 0; X.tva = 0; X.ttc = X.ht; } return X; };
        var dc = d && d.client || {}, PK = window.SU_PICK.mount($('vPick'), { vehicle: rep ? 'required' : proRo ? 'none' : 'optional', phone: true, init: dc.name || dc.phone ? { name: dc.name, phone: dc.phone, plate: String(d.vehicle || '').split(' · ').pop(), key: d.clientKey } : null, onChange: function (g) { if (g.picked) $('vRest').hidden = false; } });
        /* TVA sur le devis (demande du propriétaire, 09/12/2026) : le total montre toujours le HT, la TVA et le TTC de la société choisie. */
        var showT = function () { var X = tx(lines); $('vT').textContent = a.fmt(X.ttc) + ' F'; $('vTx').innerHTML = (disc() ? 'Articles ' + a.fmt(totalOf(lines)) + ' F · remise − ' + a.fmt(disc()) + ' F · ' : '') + (X.rate ? 'Total HT ' + a.fmt(X.ht) + ' F · TVA ' + X.rate + ' % ' + a.fmt(X.tva) + ' F · <b>TTC ' + a.fmt(X.ttc) + ' F</b>' : co === 'SA' ? 'Sans TVA (Saloum Automobile)' : 'Sans TVA (produits Saloum Agro)'); };
        $('vCo').onclick = function (e) { var b = e.target.closest('[data-co]'); if (!b) return; co = b.dataset.co; this.querySelectorAll('[data-co]').forEach(function (x) { x.classList.toggle('on', x === b); }); showT(); };
        var drawL = function () {
          $('vL').innerHTML = lines.length ? lines.map(function (l, i) {
            var pp = l.pid && products.filter(function (x) { return x.id === l.pid; })[0];
            return '<div class="item ln-row">' + (pp && window.SU_STOCK.thumb ? window.SU_STOCK.thumb(pp, 34) : '') + '<span class="grow">' + esc(l.name) + (l.ref ? '<div class="small muted">' + esc(l.ref) + '</div>' : '') + (l.unit !== 'service' && window.SU_STOCK && window.SU_STOCK.placeLine ? window.SU_STOCK.placeLine(l) : '') + stkShort(pp, l.qty) + '</span>' +
              '<input class="input" style="width:64px" type="number" min="0" step="1" data-q="' + i + '" value="' + l.qty + '" aria-label="Quantité">' +
              '<input class="input" style="width:110px" type="number" min="0" data-p="' + i + '" value="' + l.price + '" aria-label="Prix">' +
              '<b style="min-width:90px;text-align:right">' + a.fmt(Math.round(l.qty * l.price)) + ' F</b><button type="button" class="icon-btn btn-retirer" data-x="' + i + '" aria-label="Retirer">Retirer</button><div style="flex-basis:100%">' + a.warBtn(l.warranty, 'data-wa="' + i + '"') + '</div></div>';
          }).join('') : '<div class="empty">Ajoutez des pièces ou des services.</div>';
          showT();
        };
        drawL(); if ($('vRm')) $('vRm').oninput = drawL;
        $('vL').oninput = function (e) { var q = e.target.dataset.q, p = e.target.dataset.p; if (q != null) lines[+q].qty = Math.max(0, +e.target.value || 0); if (p != null) lines[+p].price = Math.max(0, +e.target.value || 0); showT(); };
        $('vL').onchange = drawL;
        $('vL').onclick = function (e) { var x = e.target.closest('[data-x]'); if (x) { lines.splice(+x.dataset.x, 1); drawL(); return; } var w = e.target.closest('[data-wa]'); if (w) { var l = lines[+w.dataset.wa]; a.warSheet(l.warranty || '', function (v) { l.warranty = v; drawL(); }); } };
        window.SU_STOCK.watchProducts(function (l) { products = l || []; });
        if (window.SU_STOCK && window.SU_STOCK.addBtn) window.SU_STOCK.addBtn($('vQ'));
        $('vQ').oninput = function () {
          var q = $('vQ').value.trim().toLowerCase(), r = $('vR'); if (q.length < 2) { r.hidden = true; return; }
          var m = window.SU_CHERCHE(products, q), pt = window.SU_CHERCHE.part(r, q, m, 20, function () { $('vQ').oninput(); }); /* le plus conforme d'abord, ruptures comprises (v1004) */
          r.hidden = false; r.innerHTML = m.length ? pt.l.map(function (p) { return window.SU_STOCK.pickRow(p, 'data-add="' + esc(p.id) + '"'); }).join('') + pt.h : '<div class="empty">Aucun produit pour « ' + esc($('vQ').value.trim()) + ' ».</div>';
        };
        el.addEventListener('su-sort', function (e) { if (e.detail.key === 'pieces' && $('vQ').value.trim().length >= 2) $('vQ').oninput.call($('vQ')); });
        $('vR').onclick = function (e) {
          var b = e.target.closest('[data-add]'); if (!b) return; var p = products.filter(function (x) { return x.id === b.dataset.add; })[0]; if (!p) return;
          if (a.used) a.used('pieces', p.id);
          var nl = { pid: p.id, name: p.name, ref: p.ref || '', unit: p.unit || 'piece', qty: 1, price: p.promo || p.price || 0, cat: p.cat || 'bmw', kind: p.unit === 'service' ? 'mo' : 'piece', warranty: p.warranty || '' }; lines.push(nl);
          $('vQ').value = ''; $('vR').hidden = true; drawL();
          /* Client garagiste : sa remise habituelle sur la pièce, comme à la caisse (12/12/2026). */
          var C0 = window.SU_CLIENTS, g0 = PK.get() || {}, k0 = g0.client ? (g0.client.key || g0.client.phone) : ''; if (C0 && C0.remPrice && k0) C0.remPrice(k0, p, nl.price).then(function (x) { if (x.price < nl.price && lines.indexOf(nl) >= 0) { var b0 = nl.price; nl.price = x.price; drawL(); C0.remToast(x, nl.name, b0); } else if (x.ask) C0.remToast(x); });
        };
        $('vFree').onclick = function () { a.askText('Ligne libre', 'Ex. Main d\'œuvre : remplacement plaquettes').then(function (n) { if (!n) return; lines.push({ pid: '', name: n.slice(0, 120), ref: '', unit: 'service', qty: 1, price: 0, cat: 'bmw', kind: /diag/i.test(n) ? 'diag' : 'mo' }); drawL(); }); };
        /* Voir le devis en PDF A4 avant de l'enregistrer : rien n'est enregistré ; on ferme l'aperçu et le devis est resté tel qu'on l'a laissé. */
        $('vSee').onclick = function () {
          var L = lines.filter(function (l) { return l.qty > 0; }); if (!L.length) return a.toast('Ajoutez au moins une ligne');
          var g = PK.get(), cl = g.client || {}, ve = g.vehicle, X = tx(L);
          var q = { company: co, sub: { ht: X.ht, tva: X.tva, rate: X.rate }, client: { name: cl.name || '', phone: cl.phone || '' }, vehicle: ve ? [ve.brand, ve.model, ve.plate].filter(Boolean).join(' · ') : '', items: L, total: X.ttc, discount: disc(), validDays: Math.max(1, +$('vD').value || 15), no: (d && d.no) || 'APERÇU', at: null };
          if (rep) { q.kind = 'rep'; q.repair = { complaint: $('vPan').value.trim(), work: $('vW').value.trim(), delay: $('vDl').value || '', diagDue: $('vDx').checked }; q.veh = ve ? { plate: ve.plate || '', brand: ve.brand || '', model: ve.model || '', vin: ve.vin || '', fuel: ve.fuel || '' } : null; }
          window.SU_FIND.viewPdf(function () { return pro ? window.SU_DOCS.proforma(q) : window.SU_DOCS.quote(q); }, pro ? 'Apercu-proforma.pdf' : 'Apercu-devis.pdf', '', '');
        };
        $('vGo').onclick = function () {
          var b = this; lines = lines.filter(function (l) { return l.qty > 0; });
          var why = $('vWhy') ? $('vWhy').value.trim() : ''; if (needWhy && why.length < 3) return a.toast('Écrivez pourquoi vous modifiez ce devis');
          var ck = PK.check({ client: true, phone: !(d && d.legacy) }); if (ck) return a.toast(ck === 'Écrivez le téléphone du client.' ? 'Écrivez le téléphone du client : on travaille par téléphone et WhatsApp.' : ck);
          var g = PK.get(), cl = g.client, ve = g.vehicle;
          var pan = rep ? $('vPan').value.trim() : '', work = rep ? $('vW').value.trim() : '';
          if (rep && pan.length < 3) return a.toast('Écrivez la panne expliquée par le client');
          if (rep && work.length < 3) return a.toast('Écrivez les travaux à effectuer');
          if (!lines.length) return a.toast('Ajoutez au moins une ligne');
          var z = lines.filter(function (l) { return !(l.price > 0); }); if (z.length) return a.toast('Écrivez le prix de : ' + z[0].name);
          /* Prix minimum (prix en gros, sinon plus que le prix d'achat) : seul Mandiaye descend plus bas. Les lignes déjà au même prix ne sont pas revues. */
          var px0 = (d && d.items) || []; if (window.SU_STOCK.pxGate && window.SU_STOCK.pxGate(b, lines.filter(function (l) { return !px0.some(function (o) { return o.pid === l.pid && Math.round(+o.price) === Math.round(+l.price); }); }))) return;
          var X = tx(lines);
          var data = { company: co, sub: { ht: X.ht, tva: X.tva, rate: X.rate }, client: { name: cl.name.slice(0, 80), phone: cl.phone.slice(0, 25) }, vehicle: ve ? [ve.brand, ve.model, ve.plate].filter(Boolean).join(' · ').slice(0, 80) : '', items: lines, total: X.ttc, validDays: Math.max(1, +$('vD').value || 15), updatedAt: Date.now(), updatedBy: a.S.email };
          if (TR || CD || proRo || (d && d.discount)) data.discount = disc();
          if (TR) {
            var nd = $('vDt').value; if (nd && nd !== dayOf(d)) { if (d.oldAt || d.legacy) data.oldAt = new Date(nd + 'T12:00:00Z').getTime(); else data.at = firebase.firestore.Timestamp.fromDate(new Date(nd + 'T12:00:00Z')); }
            data.editedAt = Date.now(); data.editedBy = a.S.email;
            data.edits = firebase.firestore.FieldValue.arrayUnion({ at: Date.now(), by: a.S.email, byName: a.myName(), why: why || 'Modification', before: { total: Math.round(+d.total || 0), client: (d.client && d.client.name) || '', n: (d.items || []).length, day: dayOf(d) } });
          }
          if (rep) { data.kind = 'rep'; data.repair = { complaint: pan.slice(0, 400), work: work.slice(0, 600), delay: $('vDl').value || '', diagDue: $('vDx').checked }; data.veh = { plate: ve.plate || '', brand: ve.brand || '', model: ve.model || '', vin: ve.vin || '', fuel: ve.fuel || '' }; }
          var ck = /^\d{11,15}-[ep]$/.test(cl.key || '') ? cl.key : window.SU_CLIENTS ? window.SU_CLIENTS.keyOf(data.client.phone) : ''; if (ck.length >= 11) data.clientKey = ck;
          /* Jamais de doublon : un devis pour ce client, avec le même total, fait ces 3 derniers jours ? */
          if (!d && a.dupGate(b, function () { var tot = Math.round(+data.total || totalOf(lines) - disc() || 0); return a.db.collection('quotes').where('client.name', '==', data.client.name).get().then(function (q) { var l = []; q.forEach(function (z) { var y = z.data(), t = a.toDate(y.at); if (y.status !== 'annule' && Math.abs(Math.round(+y.total || 0) - tot) <= 1 && t && Date.now() - t.getTime() < 3 * 864e5) l.push('Devis ' + (y.no || '') + ' · ' + a.fmt(y.total || 0) + ' F · ' + ((y.client || {}).name || '') + ' (' + t.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' }) + ')'); }); return l; }); }, 'Ce devis')) return;
          b.disabled = true;
          /* Compte en lecture (Cheikh) : la proforma est gardée dans le logiciel par le relais, comme un devis D… (demande du propriétaire, 19/12/2026, v931).
             Si le relais refuse (autre compte, pas de réseau), elle s'ouvre quand même en PDF, sans être gardée, comme avant. */
          if (proRo) return (window.SU_CLIENTS && window.SU_CLIENTS.waCall ? window.SU_CLIENTS.waCall('/wa/devis/proforma', { data: data }) : Promise.reject()).then(function (r) { if (!r || !r.ok || !r.id) throw r || {}; a.toast('Proforma ' + r.no + ' gardée dans le logiciel'); close(); PRO = r.id; location.hash = '#/devis/' + r.id; }).catch(function () {
            b.disabled = false; data.no = 'PF-' + new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(/\D/g, '').replace(/^(\d{6})/, '$1-'); a.toast('Pas gardée dans le logiciel : la proforma s\'ouvre quand même'); showPro(data); });
          var p = PK.save().then(function () { return d ? a.db.collection('quotes').doc(d.id).update(data).then(function () { if (TR) a.log('vente', a.myName() + ' a modifié le devis ' + d.no + ' : ' + a.fmt(Math.round(+d.total || 0)) + ' F → ' + a.fmt(data.total) + ' F' + (why ? ' · ' + why : '')); return d.id; }) :
            window.SU_NEXTNO('D', 'devis-' + new Date().getFullYear()).then(function (no) { return a.db.collection('quotes').add(Object.assign(data, { no: no, status: 'attente', by: a.S.email, byName: a.myName(), at: a.TS() })).then(function (r) { a.log('devis', a.myName() + ' a fait le devis ' + no + ' · ' + a.fmt(data.total) + ' F'); return r.id; }); }); });
          p.then(function (id) { if (d && ck.length >= 11 && data.client.name && data.client.name !== ((d.client || {}).name || '') && window.SU_CLIENTS.spread) window.SU_CLIENTS.spread(ck, data.client.name, ''); close(); if (pro) PRO = id; location.hash = '#/devis/' + id; }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
        };
      });
  }

  /* La facture proforma dans la visionneuse : télécharger, imprimer, WhatsApp, partager. */
  function showPro(d) {
    var a = A(), pm = 'Bonjour ' + ((d.client && d.client.name) || '') + ', voici votre facture proforma ' + d.no + ' : ' + a.fmt(d.total) + ' F. Elle est valable ' + (d.validDays || 15) + ' jours.\n' + ((window.SU_COMPANY || {}).name || 'Saloum Univers Services Groupe');
    window.SU_FIND.viewPdf(function () { return window.SU_DOCS.proforma(d); }, 'Facture-proforma-' + d.no + '.pdf', pm, d.client && d.client.phone);
  }
  /* Devis « Transformé en vente » : on retrouve sa vente (Mandiaye, 22/12/2026, v958 : « les devis transformés en vente ne peuvent plus être convertis, même si la vente n'est pas validée »).
     Vente retrouvée : « Voir la vente ». Vente annulée, introuvable, ou d'un autre client : on le dit, et « Remettre en attente » rend la touche « Transformer en vente (caisse) ». */
  function saleOf(d, box, qup) {
    var a = A(), esc = a.esc, C = a.db.collection('sales');
    var show = function (s, bad) {
      if (!box.isConnected) return;
      box.innerHTML = (bad ? '<div class="note warn">' + bad + ' Ce devis n\'a donc pas été vendu.</div>' : '') +
        (s && window.SU_FIND && window.SU_FIND.saleSheet ? '<button class="btn ghost full" id="dSv" style="margin-top:8px">Voir la vente ' + esc(s.no || '') + '</button>' : '') +
        (bad && canMake() ? '<button class="btn full" id="dRe" style="margin-top:8px">Remettre en attente</button>' : '');
      var v = box.querySelector('#dSv'), r = box.querySelector('#dRe');
      if (v) v.onclick = function () { window.SU_FIND.saleSheet(s); };
      if (r) r.onclick = function () {
        a.ask('Remettre le devis ' + d.no + ' en attente ? Vous pourrez de nouveau le transformer en vente.', 'Oui, remettre en attente').then(function (ok) {
          if (!ok) return; var del = firebase.firestore.FieldValue.delete();
          qup({ status: 'attente', saleNo: del, saleId: del, keptAt: Date.now(), backAt: Date.now(), backWhy: ('Vente ' + (d.saleNo || '') + ' : pas celle de ce devis').slice(0, 160) }, 'Devis remis en attente');
          a.log('ventes', a.myName() + ' a remis en attente le devis ' + d.no + ' (il était relié à la vente ' + (d.saleNo || '?') + ')');
        });
      };
    };
    var judge = function (x) {
      var s = x.data(); s.id = x.id;
      if (s.status === 'annulee') return show(s, 'La vente ' + esc(s.no || '') + ' a été annulée' + (s.cancelReason ? ' (' + esc(s.cancelReason) + ')' : '') + '.');
      show(s, fits(d, s) ? '' : 'La vente ' + esc(s.no || '') + ' est une autre vente : ' + esc((s.client && s.client.name) || 'sans client') + ', ' + a.fmt(Math.round(+s.total || 0)) + ' F, avec d\'autres articles.');
    };
    /* Sans réseau, on ne dit pas « n'existe pas » : la vente est peut-être seulement absente de cet appareil. */
    var none = function (cache) { if (!cache) show(null, 'La vente ' + esc(d.saleNo || '') + ' n\'existe pas dans le logiciel.'); };
    var byNo = function () { if (!d.saleNo) return none(!navigator.onLine); return C.where('no', '==', d.saleNo).limit(1).get().then(function (q) { if (q.empty) none(q.metadata.fromCache); else judge(q.docs[0]); }); };
    (d.saleId ? C.doc(d.saleId).get().then(function (x) { if (x.exists) return judge(x); if (!x.metadata.fromCache) return byNo(); }) : Promise.resolve().then(byNo)).catch(function () {}); /* lecture refusée (vente d'un collègue) : la page reste comme avant */
  }
  function viewOne(id) {
    var a = A(), esc = a.esc;
    a.shell('devis', '<div class="stack" id="dv"><div class="card"><div class="empty">Chargement…</div></div></div>');
    a.sub(a.db.collection('quotes').doc(id).onSnapshot(function (x) {
      var el = document.getElementById('dv'); if (!el) return;
      if (!x.exists) { el.innerHTML = '<a href="#/devis" class="small">‹ Devis</a><div class="card"><div class="empty">Devis introuvable.</div></div>'; return; }
      /* Voir le devis dans le logiciel, et avis d'Ablaye (demande du propriétaire, 09/12/2026) : PT = l'autre (Ablaye pour Mandiaye, Mandiaye pour Ablaye). */
      var PT = window.SU_FIND && window.SU_FIND.pairTo ? window.SU_FIND.pairTo() : null;
      if (x.data().kind === 'cmd') { location.replace('#/devis/commandes/' + encodeURIComponent(id)); return; }
      var d = x.data(); d.id = x.id; var canX = canMake() && d.status !== 'annule' && d.status !== 'vendu'; /* 5e touche « Annuler » (13/12/2026) */ var s = isLate(d) ? ['Dépassé', 'out'] : (ST[d.status] || ST.attente), t = d.oldAt ? new Date(d.oldAt) : a.toDate(d.at), open = isOpen(d);
      el.innerHTML = '<a href="#/devis" class="small">‹ Devis</a><div class="head"><div><h1 style="font-size:22px">' + esc(d.no) + '</h1><div class="muted small">' + esc((d.client && d.client.name) || 'Client') + (d.client && d.client.phone ? ' · ' + esc(d.client.phone) : '') + (d.vehicle ? ' · ' + esc(d.vehicle) : '') + (t ? ' · ' + esc(new Intl.DateTimeFormat('fr-FR').format(t)) : '') + '</div></div><span class="badge ' + s[1] + '">' + s[0] + '</span></div>' +
        (d.kind === 'rep' && d.repair ? '<div class="card"><div class="small muted">Devis réparation</div><div><b>Panne :</b> ' + esc(d.repair.complaint || '') + '</div><div><b>Travaux :</b> ' + esc(d.repair.work || '') + '</div>' + (d.repair.delay ? '<div class="small">Sortie prévue le ' + esc(d.repair.delay.split('-').reverse().join('/')) + '</div>' : '') + '</div>' : '') +
        '<div class="card list">' + ((d.items || []).length ? d.items.map(function (i) { return '<div class="item"><span class="grow">' + esc(i.name) + ' × ' + a.qty(i.qty) + (i.warranty ? '<div class="small muted">Garantie : ' + esc(i.warranty) + '</div>' : '') + '</span><span class="muted">' + a.fmt(i.price) + ' F</span><b>' + a.fmt(Math.round(i.qty * i.price)) + ' F</b></div>'; }).join('') : '<div class="item muted">Aucun article sur ce devis.</div>') + (d.discount > 0 ? '<div class="item"><span class="grow muted">Remise</span><span>− ' + a.fmt(d.discount) + ' F</span></div>' : '') +
        (function () { var X = window.SU_DOCS.coTax(d.company || 'SA', d.sub && d.sub.ht != null ? d.sub.ht : d.total); if (d.sub && d.sub.rate === 0) { X.rate = 0; X.ttc = X.ht; } return X.rate ? '<div class="item"><span class="grow">Total HT</span><span>' + a.fmt(X.ht) + ' F</span></div><div class="item"><span class="grow">TVA ' + X.rate + ' %</span><span>' + a.fmt(X.tva) + ' F</span></div><div class="item"><b class="grow">Total TTC</b><b>' + a.fmt(X.ttc) + ' F</b></div>' : '<div class="item"><b class="grow">Total</b><b>' + a.fmt(X.ttc) + ' F</b><span class="small muted" style="margin-left:6px">sans TVA</span></div>'; })() + '</div>' +
        (d.saleNo ? '<div class="note">Transformé en vente : ' + esc(d.saleNo) + '</div>' : '') + (d.status === 'vendu' && !d.legacy ? '<div id="dSale"></div>' : '') +
        (d.status === 'annule' ? '<div class="note warn">Devis annulé' + (d.cancelReason ? ' : ' + esc(d.cancelReason) : '') + '</div>' : '') +
        ((d.items || []).length && window.SU_FIND ? '<div id="dDoc">' + window.SU_FIND.docBar(['pdf', 'print', 'wa', 'share'], canX) + '</div>' : (d.items || []).length ? '<button class="btn full wa" id="dPdf">Envoyer le devis en PDF</button>' : '') +
        ((d.items || []).length ? '<button class="btn ghost full" id="dDl">Télécharger le PDF</button>' : '') +
        /* Facture proforma (demande du propriétaire, 15/12/2026) : le même devis avec ce titre, rien de plus n'est enregistré. */
        ((d.items || []).length && d.status !== 'annule' && window.SU_FIND ? '<button class="btn ghost full" id="dPro">Facture proforma</button>' : '') +
        (PT && (d.items || []).length ? '<button class="btn ghost full" id="dAvis">Demander l\'avis de ' + esc(PT.short) + ' (dans le logiciel et sur WhatsApp)</button>' : '') +
        (PT && window.SU_ECH && window.SU_ECH.chat ? '<div id="dChat"></div>' : '') +
        (open && canMake() && (d.items || []).some(function (i) { return i.pid; }) && a.can(['vendeur', 'magasinier', 'agro']) ? '<button class="btn full" id="dSell">Transformer en vente (comptoir)</button>' : '') +
        (open && canMake() ? '<div class="row" style="gap:8px"><button class="btn ghost grow" id="dEd">Modifier</button><button class="btn ghost grow" id="dNo">Refusé par le client</button></div>' : '') +
        (!open && window.SU_FACTEDIT && window.SU_FACTEDIT.can() ? '<button class="btn ghost full" id="dEd">Modifier le devis</button>' : '') +
        ((d.edits || []).length ? '<div class="small muted">Modifié ' + d.edits.length + ' fois · dernière : ' + esc(d.edits[d.edits.length - 1].byName || '') + ' (' + esc(d.edits[d.edits.length - 1].why || '') + ')</div>' : '') +
        (isLate(d) && canMake() ? '<div class="note small">Ce devis a dépassé ses ' + (d.validDays || 15) + ' jours. Décidez : le vendre, le prolonger ou le classer.</div><button class="btn ghost full" id="dKeep">Prolonger de ' + (d.validDays || 15) + ' jours</button>' : '') +
        ((open || d.status === 'ancien') && canMake() ? '<button class="btn ghost danger full" id="dCls">Classer non exécuté</button>' : '') +
        ((d.status === 'nonexec' || d.status === 'refuse' || d.status === 'annule') && canMake() ? '<button class="btn ghost full" id="dBack">Remettre en attente</button>' : '') +
        (d.status === 'vendu' && d.legacy && canMake() ? '<button class="btn ghost full" id="dUn">Ce n\'était pas cette facture : remettre à trier</button>' : '') +
        (d.sortedBy ? '<div class="small muted">Trié par ' + esc(d.sortedBy) + '</div>' : '');
      var on = function (k, f) { var b = el.querySelector('#' + k); if (b) b.onclick = f; };
      var qref = a.db.collection('quotes').doc(d.id), qup = function (data, msg) { data.updatedAt = Date.now(); data.updatedBy = a.S.email; qref.update(data).then(function () { a.toast(msg); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
      on('dKeep', function () { qup({ keptAt: Date.now() }, 'Devis prolongé'); });
      on('dCls', function () { qup({ status: 'nonexec', sortedBy: a.myName(), sortedAt: Date.now() }, 'Classé non exécuté'); a.log('ventes', a.myName() + ' a classé non exécuté le devis ' + d.no); });
      on('dUn', function () { var del = firebase.firestore.FieldValue.delete(); qup({ status: 'ancien', saleNo: del, match: del, noMatch: true, sortedBy: del, sortedAt: del }, 'Remis à trier'); a.log('ventes', a.myName() + ' a détaché le devis ' + d.no + ' de la facture ' + (d.saleNo || '')); });
      on('dBack', function () { qup({ status: 'attente', keptAt: Date.now() }, 'Remis en attente'); });
      if (el.querySelector('#dSale')) saleOf(d, el.querySelector('#dSale'), qup);
      on('dPdf', function () {
        var D = window.SU_DOCS; if (!D) return a.toast('Mettez le logiciel à jour');
        var msg = 'Bonjour ' + ((d.client && d.client.name) || '') + ', voici votre devis ' + d.no + ' : ' + a.fmt(d.total) + ' F. Il est valable ' + (d.validDays || 15) + ' jours.\n' + ((window.SU_COMPANY || {}).name || 'Saloum Univers Services Groupe');
        var b = this; D.busy(b, function () { return D.quote(d).then(function (blob) { return D.share(blob, 'Devis-' + d.no + '.pdf', msg, d.client && d.client.phone); }); });
      });
      var dmsg = 'Bonjour ' + ((d.client && d.client.name) || '') + ', voici votre devis ' + d.no + ' : ' + a.fmt(d.total) + ' F. Il est valable ' + (d.validDays || 15) + ' jours.\n' + ((window.SU_COMPANY || {}).name || 'Saloum Univers Services Groupe');
      var dInfo = 'Devis ' + d.no + ' · ' + ((d.client && d.client.name) || 'client') + (d.vehicle ? ' · ' + d.vehicle : '') + ' · ' + (d.items || []).length + ' ligne(s) · total ' + a.fmt(d.total) + ' F';
      if (el.querySelector('#dDoc')) window.SU_FIND.bindDocBar(el.querySelector('#dDoc'), function () { return window.SU_DOCS.quote(d); }, 'Devis-' + d.no + '.pdf', dmsg, d.client && d.client.phone, function () {
        /* Annuler le devis : motif obligatoire, rien n'est effacé ; « Remettre en attente » le rouvre (demande du propriétaire, 13/12/2026). */
        a.sheet('<h2>Annuler le devis ' + esc(d.no) + '</h2><p class="muted" style="margin:0">' + a.fmt(d.total) + ' F · le devis reste dans la liste « Classés ».</p><label class="field"><span>Motif (obligatoire)</span><input class="input" id="qxW" maxlength="120" placeholder="Erreur, client ne veut plus, devis refait…"></label><button class="btn danger full" id="qxGo">Annuler le devis</button>', function (e2, close2) {
          e2.querySelector('#qxGo').onclick = function () { var why = e2.querySelector('#qxW').value.trim(); if (why.length < 3) { e2.querySelector('#qxW').focus(); return a.toast('Écrivez le motif : sans motif, le devis n\'est pas annulé'); }
            this.disabled = true; qup({ status: 'annule', cancelReason: why, cancelBy: a.S.email, cancelAt: Date.now() }, 'Devis annulé'); a.log('ventes', a.myName() + ' a annulé le devis ' + d.no + ' : ' + why); close2(); };
        });
      });
      var ch = el.querySelector('#dChat'); if (ch) window.SU_ECH.chat(ch, 'devis:' + d.id, '/#/devis/' + d.id, 'Avis de ' + PT.short + ' et observations');
      on('dDl', function () { var b = this; window.SU_DOCS.busy(b, function () { return window.SU_DOCS.quote(d).then(function (blob) { window.SU_DOCS.saveBlob(blob, 'Devis-' + d.no + '.pdf'); a.toast('PDF enregistré'); }); }); });
      on('dPro', function () { showPro(d); });
      if (PRO === d.id) { PRO = ''; showPro(d); }
      on('dAvis', function () {
        var b = this; b.disabled = true;
        window.SU_ECH.post({ k: 'msg', t: 'devis:' + d.id, text: a.myName() + ' demande l\'avis de ' + PT.short + ' sur le ' + dInfo + '. Écrivez vos observations ici.' }).then(function () {
          if (window.SU_PUSH) window.SU_PUSH.send('ech', 'Avis demandé : devis ' + d.no, dInfo, '/#/devis/' + d.id);
          return window.SU_DOCS.quote(d).then(function (pdf) { return window.SU_FIND.pairSend(pdf, 'Devis-' + d.no + '.pdf', '', PT, (dInfo + ' · avis demandé par ' + a.myName() + ' : ouvrez-le dans le logiciel et écrivez vos observations sous le devis').slice(0, 680)); }).catch(function () {});
        }).then(function () { b.disabled = false; a.toast('Envoyé à ' + PT.short); }, function (e) { b.disabled = false; a.toast('Refusé (' + (e && e.code || 'erreur') + ')'); });
      });
      on('dEd', function () { editSheet(d, d.kind); });
      on('dNo', function () { a.ask('Marquer ce devis comme refusé ?', 'Oui, refusé', true).then(function (ok) { if (!ok) return; a.db.collection('quotes').doc(d.id).update({ status: 'refuse', updatedAt: Date.now(), updatedBy: a.S.email }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }); });
      on('dSell', function () {
        var pieces = d.items; /* pièces et lignes libres (main d'œuvre, diagnostic) : tout le devis passe à la caisse */
        try { sessionStorage.setItem('su_cart', JSON.stringify(pieces.map(function (i) { return { pid: i.pid || '', name: i.name, ref: i.ref || '', unit: i.pid ? (i.unit || 'piece') : 'service', qty: i.qty, price: i.price, cat: i.cat || 'bmw', kind: i.pid ? '' : (i.kind || 'mo'), warranty: i.warranty || '' }; }))); sessionStorage.setItem('su_cartClient', JSON.stringify(Object.assign({}, d.client || {}, d.clientKey ? { key: d.clientKey } : {}, d.vehicle ? { plate: String(d.vehicle).split(' · ').pop() } : {}) /* sa voiture suit à la caisse (v1009) */)); sessionStorage.setItem('su_cartQuote', d.id); sessionStorage.setItem('su_cartCo', d.company || 'SA'); sessionStorage.setItem('su_cartDisc', String(Math.max(0, Math.round(+d.discount || 0)))); /* la remise du devis passe à la facture (12/12/2026) */ } catch (e) {}
        location.hash = '#/caisse';
      });
    }, function () { var el = document.getElementById('dv'); if (el) el.innerHTML = '<div class="card"><div class="empty">Lecture refusée.</div></div>'; }));
  }
  window.SU_DEVIS = { totalOf: totalOf };
})();
