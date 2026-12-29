/* Gestion SU — Paramètres (gérant et entreprise seulement) : entreprise, paiements, livraison, boutique.
   Tout est rangé dans Firestore : settings/company (factures) et settings/shop (boutique en ligne).
   Les clés secrètes des paiements automatiques ne sont jamais enregistrées ici : elles vont dans le relais Cloudflare. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var tab = 'paiements';
  var DEF_SHOP = {
    wa: { bmw: '221779483690', agro: '221775929199', agro2: '221777281699', legumes: '221775929199', cereales: '221775929199', tilapia: '221775929199', transport: '221779483690', repair: '221775374030', repair2: '221779483690' },
    zones: [{ name: 'Retrait sur place', fee: 0 }, { name: 'Dakar', fee: 1000 }, { name: 'Banlieue (Pikine, Guédiawaye, Rufisque…)', fee: 1500 }, { name: 'Régions (prix confirmé par téléphone)', fee: 0 }],
    slots: ['Matin (9h – 13h)', 'Après-midi (15h – 19h)'], cutoff: 12, daysAhead: 4, closedDays: [0], minOrder: 0, notice: '',
    pay: { cod: { on: false }, wave: { on: true, mode: 'simple', link: '', number: '77 948 36 90' }, om: { on: true, mode: 'simple', code: '', number: '', link: '' }, card: { on: false, provider: 'PayTech' }, notifyWa: '77 948 36 90' }
  };
  var WA = [['bmw', 'Pièces auto'], ['repair', 'Atelier (réparation)'], ['repair2', 'Atelier (2e numéro)'], ['agro', 'Fruits'], ['agro2', 'Agro (2e numéro)'], ['legumes', 'Légumes'], ['cereales', 'Céréales'], ['tilapia', 'Poissons'], ['transport', 'Transport']];
  var DAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function merge(def, v) { var o = clone(def); Object.keys(v || {}).forEach(function (k) { o[k] = (v[k] && typeof v[k] === 'object' && !Array.isArray(v[k]) && def[k] && typeof def[k] === 'object' && !Array.isArray(def[k])) ? merge(def[k], v[k]) : v[k]; }); return o; }

  window.SU_VIEWS.parametres = function (arg) {
    var a = A(), esc = a.esc;
    if (!a.S.owner) { a.shell('parametres', '<div class="card"><div class="empty">Réservé au gérant et à l\'entreprise.</div></div>'); return; }
    if (arg) tab = arg;
    var T = [['entreprise', 'Entreprise'], ['paiements', 'Paiements'], ['livraison', 'Livraison'], ['boutique', 'Boutique'], ['rappels', 'Rappels WhatsApp'], ['options', 'Fonctions']];
    a.shell('parametres', '<div class="stack"><div class="head"><div><h1>Paramètres</h1><div class="muted">Réservé au gérant et à l\'entreprise. Les changements s\'appliquent tout de suite au logiciel et à la boutique.</div></div></div>' +
      '<div class="chips" id="pT">' + T.map(function (t) { return '<a class="chip' + (tab === t[0] ? ' on' : '') + '" href="#/parametres/' + t[0] + '" style="display:inline-flex;align-items:center;text-decoration:none">' + t[1] + '</a>'; }).join('') + '</div>' +
      '<div id="pBody"><div class="card"><div class="empty">Chargement…</div></div></div></div>');
    Promise.all([a.db.collection('settings').doc('shop').get(), a.db.collection('settings').doc('company').get(), a.db.collection('settings').doc('options').get()]).then(function (r) {
      var opts = Object.assign({ notify: true, reorder: true, labels: true, quick: true, voice: true }, r[2].exists ? r[2].data() : {});
      var shop = merge(DEF_SHOP, r[0].exists ? r[0].data() : {});
      if (!r[0].exists || !(r[0].data().pay)) { var old = r[0].exists ? r[0].data().wave : ''; if (old) shop.pay.wave.number = old; }
      var C = window.SU_COMPANY || {};
      var comp = merge({ name: C.name || '', address: C.address || '', phone: C.phone || '', rccm: C.rccm || '', ninea: C.ninea || '', manager: C.manager || '', contacts: C.contacts || [] }, r[1].exists ? r[1].data() : {});
      comp.contacts = (comp.contacts || []).map(function (c) { return Array.isArray(c) ? c : [c.n, c.p]; });
      draw(shop, comp, opts);
    }).catch(function (e) { document.getElementById('pBody').innerHTML = '<div class="card"><div class="empty">Lecture refusée (' + esc(e.code || 'erreur') + ').</div></div>'; });

    function field(id, label, val, extra) { return '<label class="field"><span>' + label + '</span><input class="input" id="' + id + '" value="' + esc(val == null ? '' : val) + '"' + (extra || '') + '></label>'; }
    function sw(id, on) { return '<label class="sw"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span></span></label>'; }

    function draw(shop, comp, opts) {
      var el = document.getElementById('pBody'); if (!el) return;
      var P = shop.pay, html = '';
      if (tab === 'entreprise') {
        var cs = (comp.contacts || []).concat([['', ''], ['', '']]).slice(0, Math.max(2, (comp.contacts || []).length));
        html = '<div class="card pad stack">' + field('cName', 'Nom de l\'entreprise', comp.name) + field('cAddr', 'Adresse', comp.address) +
          '<div class="grid2f">' + field('cRccm', 'RCCM', comp.rccm) + field('cNinea', 'NINEA', comp.ninea) + '</div>' +
          '<div class="grid2f">' + field('cMgr', 'Gérant', comp.manager) + field('cPhone', 'Téléphone atelier', comp.phone, ' type="tel"') + '</div>' +
          '<div class="field"><span>Contacts imprimés sur les factures</span><div class="stack" id="cCts" style="gap:8px">' + cs.map(function (c, i) { return '<div class="grid2f"><input class="input" data-cn="' + i + '" placeholder="Nom" value="' + esc(c[0] || '') + '"><input class="input" data-cp="' + i + '" type="tel" placeholder="Téléphone" value="' + esc(c[1] || '') + '"></div>'; }).join('') + '</div></div></div>';
      } else if (tab === 'paiements') {
        var state = function (o, ready) { return !o.on ? '<span class="badge grey">Désactivé</span>' : o.mode === 'auto' ? '<span class="badge warn">Automatique : vérification…</span>' : ready ? '<span class="badge">Actif · transfert simple</span>' : '<span class="badge warn">À compléter</span>'; };
        var mode = function (k, m, soon) { return '<div class="field"><span>Mode</span><div class="seg" data-seg="' + k + '"><button type="button" data-m="simple" class="' + (m !== 'auto' ? 'on' : '') + '">Transfert simple</button><button type="button" data-m="auto" class="' + (m === 'auto' ? 'on' : '') + '"' + (soon ? ' disabled title="Bientôt"' : '') + '>Automatique' + (soon ? ' (bientôt)' : '') + '</button></div><div class="small muted">' + (soon ? 'Avec un compte marchand Max it, le client confirmera seulement avec son code. Sera branché quand Orange donnera les clés.' : 'Automatique : avec Wave Business, Wave s\'ouvre avec le montant rempli, le client confirme avec son code, et le paiement est vérifié tout seul.') + '</div></div>'; };
        html = '<div class="note">' + a.I.shield + '<span>Paiement par <b>transfert simple</b>. Le client voit le montant et votre numéro, choisit <b>Wave</b> ou <b>Orange Money</b> et vous envoie l\'argent. Ensuite il appuie sur « J\'ai payé » : vous recevez les détails sur WhatsApp, et la commande est déjà dans le logiciel.</span></div>' +
          '<div class="card pm"><div class="pm-h"><span class="pm-l wave">Wave</span><div class="grow"><b>Wave</b><div>' + state(P.wave, P.wave.number) + '</div></div>' + sw('wOn', P.wave.on) + '</div>' +
          '<div class="pm-b">' + mode('wave', P.wave.mode) + field('wNum', 'Numéro Wave qui reçoit les transferts', P.wave.number, ' type="tel"') + '</div></div>' +
          '<div class="card pm"><div class="pm-h"><span class="pm-l om">OM</span><div class="grow"><b>Orange Money</b><div>' + state(P.om, P.om.number) + '</div></div>' + sw('oOn', P.om.on) + '</div>' +
          '<div class="pm-b">' + field('oNum', 'Numéro Orange Money qui reçoit les transferts', P.om.number, ' type="tel"') + '</div></div>' +
          '<div class="card pad">' + field('nWa', 'WhatsApp qui reçoit les paiements', P.notifyWa || '77 948 36 90', ' type="tel"') + '<div class="small muted">Chaque client qui a payé envoie ici son numéro de commande, le montant et le moyen utilisé.</div></div>' +
          '<div class="card pad"><div class="card-h" style="padding:0 0 8px;border:0">Paiement automatique Wave</div><button type="button" class="btn ghost" id="keysHelp">' + a.I.lock + 'Comment le brancher</button><div class="small muted" style="margin-top:6px">La clé n\'est jamais enregistrée dans le logiciel ni sur la boutique.</div></div>';
      } else if (tab === 'livraison') {
        html = '<div class="card pad stack"><div class="field"><span>Zones et prix de livraison</span><div class="stack" id="zL" style="gap:8px">' + shop.zones.map(function (z, i) { return zoneRow(z, i); }).join('') + '</div><button type="button" class="btn ghost sm" id="zAdd" style="width:max-content">' + 'Ajouter une zone</button></div>' +
          '<div class="field"><span>Créneaux proposés</span><div class="stack" id="sL" style="gap:8px">' + shop.slots.map(function (x, i) { return slotRow(x, i); }).join('') + '</div><button type="button" class="btn ghost sm" id="sAdd" style="width:max-content">' + 'Ajouter un créneau</button></div>' +
          '<div class="grid2f">' + field('lCut', 'Heure limite pour livrer le jour même', shop.cutoff, ' type="number" min="0" max="23"') + field('lDays', 'Nombre de jours proposés', shop.daysAhead, ' type="number" min="1" max="14"') + '</div>' +
          field('lMin', 'Montant minimum de commande (F, 0 = aucun)', shop.minOrder, ' type="number" min="0"') +
          '<div class="field"><span>Jours sans livraison</span><div class="row" data-liste="multi" style="gap:6px;flex-wrap:wrap">' + DAYS.map(function (d, i) { return '<label class="chip' + (shop.closedDays.indexOf(i) >= 0 ? ' on' : '') + '" style="cursor:pointer"><input type="checkbox" data-cd="' + i + '"' + (shop.closedDays.indexOf(i) >= 0 ? ' checked' : '') + ' hidden>' + d + '</label>'; }).join('') + '</div></div></div>';
      } else if (tab === 'options') {
        var F = [['notify', 'Messages WhatsApp aux clients', 'Après chaque étape d\'une commande (confirmée, prête, livrée, payée), le logiciel prépare le message avec le lien de suivi.'],
          ['reorder', 'Liste « À commander »', 'Dans Achats : les produits à racheter, calculés d\'après les ventes des 30 derniers jours et le stock, avec la commande au fournisseur en un toucher.'],
          ['labels', 'Étiquettes QR', 'Dans Produits : imprimer des étiquettes avec code QR ; on les scanne pour ouvrir la fiche ou vendre.'],
          ['quick', 'Actions rapides sur l\'accueil', 'Les boutons de l\'accueil adaptés à chaque rôle.'],
          ['voice', 'Micro et lecture à voix haute', 'Dicter les recherches et écouter les montants.']];
        html = '<div class="card list">' + F.map(function (f) { return '<div class="item" style="align-items:flex-start"><div class="grow"><b>' + f[1] + '</b><div class="small muted">' + f[2] + '</div></div>' + sw('op_' + f[0], opts[f[0]] !== false) + '</div>'; }).join('') + '</div>' +
          '<div class="card pad">' + field('op_cap', 'Voitures reçues en même temps à l\'atelier (rendez-vous à la même heure)', opts.rdvCap || 0, ' type="number" min="0" max="50" inputmode="numeric"') + '<div class="small muted">0 = pas de limite. Si vous écrivez par exemple 3, le logiciel prévient seulement quand un 4e rendez-vous est pris à la même heure ; on peut quand même confirmer.</div></div>';
      } else if (tab === 'rappels') {
        var W = Object.assign({ on: false, days: [1, 2, 3, 4, 5, 6], dates: [], hour: 10, scope: 'j10', lateDays: 10, skip: 3, maxWeek: 2, phoneId: '', reply: 'Mandiaye MBOW 77 948 36 90 ou Abdoulaye MBOW 77 537 40 30' }, opts.wa || {});
        html = '<div class="note">' + a.I.shield + '<span>Le logiciel calcule tout seul ce que chaque client doit, puis envoie ce message court depuis le <b>numéro des rappels</b>. Chaque envoi est noté dans la fiche du client et dans le Journal. Les habitudes de paiement ne sont jamais envoyées.</span></div>' +
          '<div class="card pad"><div class="small muted" style="margin-bottom:4px">Message envoyé (modèle validé par Meta)</div><div class="note" style="display:block;white-space:pre-line">Bonjour <b>Nom du client</b>,\nPetit rappel amical : il reste <b>montant</b> F à régler sur votre compte chez nous. Votre paiement nous aide à continuer à bien vous servir.\nPour toute question : <b>' + esc(W.reply) + '</b>.\nMerci pour votre confiance.\n<span class="muted">Saloum Univers Services Groupe</span></div></div>' +
          '<div class="card list"><div class="item"><div class="grow"><b>Relevé de compte en PDF : toujours joint</b><div class="small muted">Avec chaque rappel, le client reçoit toujours son relevé : chaque facture, ce qui est payé et ce qui reste (un relevé par société). Le message de rendez-vous, lui, part toujours seul.</div></div>' + sw('waPdf', true).replace('<input ', '<input disabled ') + '</div><div class="item"><div class="grow"><b>Envoi automatique</b><div class="small muted" id="waHow">Les jours, les dates et l\'heure choisis.</div></div>' + sw('waOn', W.on) + '</div><div class="item" style="display:block"><div id="waAuto" class="small muted">Lecture de l\'état de l\'envoi automatique…</div></div></div>' +
          '<div class="card pad stack"><div class="field"><span>Jours d\'envoi</span><div class="row" data-liste="multi" style="gap:6px;flex-wrap:wrap">' + DAYS.map(function (d, i) { var on = (W.days || []).indexOf(i) >= 0; return '<label class="chip' + (on ? ' on' : '') + '" style="cursor:pointer"><input type="checkbox" data-wd="' + i + '"' + (on ? ' checked' : '') + ' hidden>' + d + '</label>'; }).join('') + '</div></div>' +
          '<div class="field"><span>Dates du mois (en plus des jours, si vous voulez)</span><div class="row" data-liste="multi" style="gap:6px;flex-wrap:wrap">' + Array.apply(null, Array(28)).map(function (_, i) { var n = i + 1, on = (W.dates || []).indexOf(n) >= 0; return '<label class="chip' + (on ? ' on' : '') + '" style="cursor:pointer;min-width:38px;justify-content:center"><input type="checkbox" data-wm="' + n + '"' + (on ? ' checked' : '') + ' hidden>' + n + '</label>'; }).join('') + '</div><div class="small muted">Exemple : cochez 5 et 20 pour envoyer le 5 et le 20 de chaque mois.</div></div>' +
          '<div class="grid2f">' + field('waHour', 'À partir de (heure)', W.hour, ' type="number" min="6" max="21" inputmode="numeric"') +
          '<label class="field"><span>Au plus 2 rappels par client sur 7 jours, et entre deux rappels au moins</span><select class="input" id="waSkip">' + [[3, '3 jours'], [7, '7 jours'], [14, '14 jours'], [30, '30 jours']].map(function (o) { return '<option value="' + o[0] + '"' + (+W.skip === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>' +
          '<div class="field"><span>Clients concernés</span><div class="seg" data-seg="waScope"><button type="button" data-m="j10" class="' + (W.scope !== 'tous' && W.scope !== 'retard' ? 'on' : '') + '">En retard (+10 jours)</button><button type="button" data-m="retard" class="' + (W.scope === 'retard' ? 'on' : '') + '">+30 jours</button><button type="button" data-m="tous" class="' + (W.scope === 'tous' ? 'on' : '') + '">Tous ceux qui doivent</button></div></div></div>' +
          '<div class="card pad stack">' + field('waReply', 'Qui appeler : noms et numéros écrits dans les messages aux clients', W.reply, ' type="text" maxlength="80"') +
          field('waPid', 'Identifiant du numéro d\'envoi chez Meta (Phone number ID)', W.phoneId, ' inputmode="numeric" placeholder="ex. 1419529554582452"') +
          '<div class="small muted">Pour changer de numéro d\'envoi : ajoutez d\'abord le nouveau numéro chez Meta (code par SMS), puis collez ici son identifiant.</div>' +
          '<div class="row" style="gap:8px;flex-wrap:wrap"><span id="waSt" class="badge grey">Vérification du branchement…</span></div>' +
          '<div class="grid2f">' + field('waTest', 'Envoyer un test au numéro', '', ' type="tel" placeholder="ex. 77 728 16 99"') + '<div class="field"><span>&nbsp;</span><button type="button" class="btn ghost" id="waTestB">Envoyer un test</button></div></div></div>';
      } else {
        html = '<div class="card pad stack"><label class="field"><span>Message affiché en haut de la boutique (facultatif)</span><textarea class="input" id="bNote" rows="3" maxlength="300" style="height:auto;padding:10px 12px" placeholder="ex. Fermé le vendredi 6 décembre">' + esc(shop.notice || '') + '</textarea></label>' +
          '<div class="field"><span>Numéros WhatsApp de la boutique</span><div class="grid2f">' + WA.map(function (w) { return '<label class="field"><span class="small muted">' + w[1] + '</span><input class="input" data-wa="' + w[0] + '" type="tel" value="' + esc(prettyWa(shop.wa[w[0]])) + '"></label>'; }).join('') + '</div></div></div>';
      }
      el.innerHTML = html + '<div class="row" style="justify-content:flex-end"><button class="btn" id="pSave">Enregistrer</button></div>';
      var $ = function (id) { return document.getElementById(id); };
      el.querySelectorAll('[data-seg]').forEach(function (g) { g.onclick = function (e) { var b = e.target.closest('[data-m]'); if (!b) return; g.querySelectorAll('[data-m]').forEach(function (x) { x.classList.toggle('on', x === b); }); }; });
      el.querySelectorAll('[data-cd]').forEach(function (c) { c.onchange = function () { c.parentNode.classList.toggle('on', c.checked); }; });
      if ($('zAdd')) $('zAdd').onclick = function () { $('zL').insertAdjacentHTML('beforeend', zoneRow({ name: '', fee: 0 }, $('zL').children.length)); };
      if ($('sAdd')) $('sAdd').onclick = function () { $('sL').insertAdjacentHTML('beforeend', slotRow('', $('sL').children.length)); };
      el.onclick = function (e) { var x = e.target.closest('[data-del]'); if (x) x.closest('.grid2f,.row').remove(); };
      if ($('keysHelp')) $('keysHelp').onclick = keysHelp;
      el.querySelectorAll('[data-wd]').forEach(function (c) { c.onchange = function () { c.parentNode.classList.toggle('on', c.checked); }; });
      el.querySelectorAll('[data-wm]').forEach(function (c) { c.onchange = function () { c.parentNode.classList.toggle('on', c.checked); }; });
      /* État de l'envoi automatique fait par le relais, à l'heure dite, même logiciel fermé. */
      if ($('waAuto') && window.SU_CLIENTS) {
        var dt = function (ms) { return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Dakar' }).format(new Date(ms)); };
        var showAuto = function () {
          window.SU_CLIENTS.waCall('/wa/auto/status').then(function (r) {
            if (!$('waAuto')) return; var st = r.state || {}, h = '';
            el.dataset.waServer = r.key ? '1' : '';
            if ($('waHow')) $('waHow').textContent = r.key ? 'Les jours, les dates et l\'heure choisis. L\'envoi part tout seul, même si le logiciel est fermé.' : 'Les jours, les dates et l\'heure choisis. Pour l\'instant, l\'envoi part quand le gérant ouvre le logiciel ce jour-là.';
            h += r.key ? '<span class="badge">Envoi sans ouvrir le logiciel : prêt</span>' : '<span class="badge warn">Clé Google pas encore installée</span> <span>Tant qu\'elle manque, l\'envoi part seulement quand le gérant ouvre le logiciel.</span>';
            if (st.startedAt) h += '<div style="margin-top:6px">Dernier envoi : ' + esc(dt(st.startedAt)) + (st.manual ? ' (lancé à la main)' : '') + ' · ' + (st.ok || 0) + ' message(s)' + (st.pdf ? ' · ' + st.pdf + ' relevé(s) PDF' : '') + (st.fail ? ' · ' + st.fail + ' échec(s)' : '') + (st.pdfFail ? ' · ' + st.pdfFail + ' relevé(s) non partis' : '') + (st.finished ? '' : ' · en cours, reste ' + (st.left || 0)) + '</div>';
            if (st.error) h += '<div style="margin-top:4px;color:#a8261d">Dernier problème : ' + esc(st.error) + (st.errorAt ? ' (' + esc(dt(st.errorAt)) + ')' : '') + '</div>';
            if ((st.verify || []).length) h += '<div style="margin-top:6px"><b>Pas parti après 3 essais, à vérifier :</b><br>' + st.verify.slice(0, 15).map(function (x) { return '<a href="#/clients/' + esc(x.key) + '">' + esc(x.name) + '</a> · ' + a.fmt(x.due) + ' F · ' + esc(x.why || ''); }).join('<br>') + '</div>';
            else if ((st.errs || []).length) h += '<div style="margin-top:4px">' + st.errs.slice(0, 5).map(function (x) { return esc(x); }).join('<br>') + '</div>';
            if (st.stopped) h += '<div style="margin-top:4px;color:#a8261d">WhatsApp a bloqué les envois : la suite est arrêtée pour ne rien envoyer de travers.</div>';
            if (r.key && a.S.owner) h += '<div style="margin-top:8px" class="row"><button type="button" class="btn sm ghost" id="waList">Voir qui sera relancé</button><button type="button" class="btn sm ghost" id="waNow">Envoyer maintenant</button></div><div id="waQ"></div>';
            $('waAuto').innerHTML = h;
            /* La liste exacte calculée par le relais, avant tout envoi : Mandiaye la vérifie. */
            if ($('waList')) $('waList').onclick = function () {
              var b = this; b.disabled = true; b.textContent = 'Calcul…';
              window.SU_CLIENTS.waCall('/wa/auto/preview', {}).then(function (x) {
                b.disabled = false; b.textContent = 'Voir qui sera relancé'; var L = x.list || [], tot = L.reduce(function (t, c) { return t + c.due; }, 0);
                $('waQ').innerHTML = '<div class="small muted" style="margin-top:8px">Factures de plus de 10 jours, 2 rappels au plus par semaine, sans les clients en vérification ni ceux en exception.</div>' +
                  '<div class="tot-box"><div class="tot-list">' + L.map(function (c) { return '<div class="tot-row"><a href="#/clients/' + esc(c.key) + '">' + esc(c.name) + '</a><span class="muted">' + c.late + ' j · ' + ((c.log || []).length ? (c.log || []).filter(function (t) { return Date.now() - t < 7 * 864e5; }).length + ' rappel(s) cette semaine' : 'jamais relancé') + ' · <a href="javascript:void 0" data-rel="' + esc(c.key) + '">voir son relevé</a></span><b>' + a.fmt(c.due) + ' F</b></div>'; }).join('') + '</div>' +
                  totBar('Total à relancer', L.length + ' client(s)', tot) + '</div>';
                /* Le relevé PDF exact que le relais enverra avec le rappel (rien n'est envoyé ici). */
                $('waQ').onclick = function (e) {
                  var l = e.target.closest('[data-rel]'); if (!l) return; var t0 = l.textContent; l.textContent = 'préparation…';
                  window.SU_CLIENTS.waRaw('/wa/auto/releve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: l.dataset.rel }) })
                    .then(function (r) { if (!r.ok) throw r; return r.blob(); })
                    .then(function (b) { l.textContent = t0; window.open(URL.createObjectURL(b), '_blank') || (window.SU_DOCS && window.SU_DOCS.saveBlob(b, 'Releve-' + l.dataset.rel + '.pdf')); })
                    .catch(function () { l.textContent = t0; a.toast('Relevé illisible pour le moment'); });
                };
              }).catch(function (e) { b.disabled = false; b.textContent = 'Voir qui sera relancé'; a.toast('Liste illisible : ' + ((e && e.error) || 'erreur')); });
            };
            if ($('waNow')) $('waNow').onclick = function () {
              var b = this; b.disabled = true; b.textContent = 'Envoi…';
              window.SU_CLIENTS.waCall('/wa/auto/run', {}).then(function (x) { var s2 = x.state || {}; a.toast('Rappels envoyés : ' + (s2.ok || 0) + (s2.fail ? ', ' + s2.fail + ' échec(s)' : '') + (s2.finished ? '' : ' · la suite part dans quelques minutes')); showAuto(); })
                .catch(function (e) { b.disabled = false; b.textContent = 'Envoyer maintenant'; a.toast('Non envoyé : ' + ((e && e.error) || 'erreur')); });
            };
          }).catch(function () { if ($('waAuto')) $('waAuto').textContent = 'État de l\'envoi automatique illisible pour le moment.'; });
        };
        showAuto();
      }
      /* Le total, toujours en bas de la liste (même en descendant), avec son icône, souligné et décoré. */
      var totBar = function (label, n, amt, cls) { return '<div class="tot-bar' + (cls ? ' ' + cls : '') + '"><span class="tot-logo"><img src="img/logo-su.png" alt="Saloum Univers Services Groupe"></span><span class="grow"><span class="tot-l">' + label + '</span><span class="tot-n">' + n + '</span></span><b class="tot-v">' + a.fmt(amt) + ' F</b></div>'; };
      /* Clients qui ont contesté après un rappel : plus aucune relance tant que Mandiaye n'a pas vérifié. */
      if (tab === 'rappels' && $('waAuto')) {
        $('waAuto').closest('.card').insertAdjacentHTML('afterend', '<div class="card pad" id="waStop"><b>Clients en vérification</b><div class="small muted">Ils ont contesté après un rappel. Le logiciel ne les relance plus jusqu\'à ce que vous repreniez leurs relances.</div><div id="waStopL" class="small" style="margin-top:6px">Lecture…</div></div>');
        $('waStop').insertAdjacentHTML('afterend', '<div class="card pad" id="waExc"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><div><b>Exceptions de relance</b><div class="small muted">Un client fidèle qui promet de payer à une date : pas de relance jusque-là, ou un rythme plus lent. À la date dite, les relances reprennent toutes seules.</div></div>' + (window.SU_CLIENTS.relCan() ? '<button type="button" class="btn sm" id="waExAdd">Ajouter une exception</button>' : '') + '</div><div id="waExF"></div><div id="waExL" class="small" style="margin-top:6px">Lecture…</div></div>');
        var allCl = null, exList = function () {
          a.db.collection('clients').get().then(function (q) {
            allCl = q.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
            var L = allCl.filter(function (c) { return +c.relanceUntil > Date.now() || +c.relanceEvery; });
            if (!$('waExL')) return;
            $('waExL').innerHTML = L.length ? L.map(function (c) { return '<div class="row" style="justify-content:space-between;gap:8px;margin-bottom:6px"><span><a href="#/clients/' + esc(c.id) + '"><b>' + esc(c.name || c.id) + '</b></a> · ' + esc(window.SU_CLIENTS.relExceptText(c)) + (c.relanceNote ? '<br><span class="muted">' + esc(c.relanceNote) + '</span>' : '') + '</span>' + (window.SU_CLIENTS.relCan() ? '<button type="button" class="btn sm ghost" data-ex="' + esc(c.id) + '">Changer</button>' : '') + '</div>'; }).join('') : 'Aucune exception pour le moment.';
          }).catch(function () { if ($('waExL')) $('waExL').textContent = 'Liste illisible pour le moment.'; });
        };
        exList();
        /* Factures sans numéro WhatsApp (ancien logiciel) : les seules que le relais ne peut pas relancer. Mandiaye ajoute le numéro sur la fiche. */
        $('waExc').insertAdjacentHTML('afterend', '<div class="card pad" id="waNoNum"><b>Clients sans numéro WhatsApp</b><div class="small muted">Ces clients n\'ont pas de téléphone : impossible de les relancer. Ouvrez la fiche › Modifier › écrivez le numéro : le client entre tout de suite dans les relances.</div><div id="waNoL" class="small" style="margin-top:6px">Lecture…</div></div>');
        Promise.all([window.SU_CLIENTS.debts(), a.db.collection('clients').get()]).then(function (r) {
          var cm = {}; r[1].forEach(function (d) { cm[d.id] = d.data(); }); var by = {};
          var wN = {}, wAmt = 0, wF = 0;
          r[0].sales.forEach(function (s) { if (s.status === 'annulee' || !(s.left > 0)) return; var k = s.clientKey || window.SU_CLIENTS.keyOf(s.client && s.client.phone) || ''; k = window.SU_CLIENTS.mainOf(cm, k);
            /* Avec numéro : un téléphone sur la facture, ou un numéro WhatsApp ajouté sur la fiche. */
            var wk = !(/^ancien-/.test(k) || k.length < 11) ? k : window.SU_CLIENTS.keyOf((cm[k] || {}).waPhone);
            if (/^\d{11,}$/.test(wk)) { wN[wk] = 1; wAmt += s.left; wF++; return; } var g = by[k] = by[k] || { name: (cm[k] || {}).name || (s.client && s.client.name) || 'Client', due: 0, n: 0 }; g.due += s.left; g.n++; });
          var L = Object.keys(by).map(function (k) { return Object.assign({ key: k }, by[k]); }).sort(function (x, y) { return y.due - x.due; }), tot = L.reduce(function (t, g) { return t + g.due; }, 0);
          if (!$('waNoL')) return;
          var sum = '<div class="tot-sum">' + totBar('Total avec numéro', Object.keys(wN).length + ' client(s) · ' + wF + ' facture(s)', wAmt) + (L.length ? '' : totBar('Total sans numéro', '0 client', 0, 'warn')) + totBar('Total de toutes les créances', (Object.keys(wN).length + L.length) + ' client(s)', wAmt + tot, 'grand') + '</div>';
          $('waNoL').innerHTML = (!L.length ? 'Tous les clients qui doivent ont un numéro. ✓' : '<div class="tot-box"><div class="tot-list">' + L.map(function (g) { return '<div class="tot-row"><a href="#/clients/' + encodeURIComponent(g.key) + '">' + esc(g.name) + '</a><span class="muted">' + g.n + ' facture(s)</span><b>' + a.fmt(g.due) + ' F</b></div>'; }).join('') + '</div>' +
            totBar('Total sans numéro', L.length + ' client(s) · ' + L.reduce(function (t, g) { return t + g.n; }, 0) + ' facture(s)', tot, 'warn') + '</div>') + sum;
        }).catch(function () { if ($('waNoL')) $('waNoL').textContent = 'Liste illisible pour le moment.'; });
        $('waExc').onclick = function (e) {
          var b = e.target.closest('[data-ex]'); if (b && allCl) { var c = allCl.filter(function (x) { return x.id === b.dataset.ex; })[0]; if (c) window.SU_CLIENTS.relExcept(c.id, c.name || c.id, c, exList); return; }
          if (e.target.id === 'waExAdd') {
            $('waExF').innerHTML = '<input class="input" id="waExQ" placeholder="Nom ou téléphone du client" style="margin-top:8px"><div id="waExR" class="small" style="margin-top:4px"></div>';
            var q = $('waExQ'); q.focus();
            q.oninput = function () {
              var t = q.value.trim().toLowerCase(), d = t.replace(/\D/g, ''); if (t.length < 2 || !allCl) { $('waExR').innerHTML = ''; return; }
              $('waExR').innerHTML = allCl.filter(function (c) { return String(c.name || '').toLowerCase().indexOf(t) >= 0 || (d.length >= 4 && c.id.indexOf(d) >= 0); }).slice(0, 8)
                .map(function (c) { return '<div><a href="javascript:void 0" data-pick="' + esc(c.id) + '">' + esc(c.name || c.id) + '</a> <span class="muted">· ' + esc(window.SU_CLIENTS.prettyPhone ? window.SU_CLIENTS.prettyPhone(c.id) : c.id) + '</span></div>'; }).join('') || 'Aucun client trouvé.';
            };
          }
          var pk = e.target.closest('[data-pick]'); if (pk && allCl) { var c2 = allCl.filter(function (x) { return x.id === pk.dataset.pick; })[0]; if (c2) window.SU_CLIENTS.relExcept(c2.id, c2.name || c2.id, c2, function () { $('waExF').innerHTML = ''; exList(); }); }
        };
        a.db.collection('clients').where('relanceStop', '==', true).get().then(function (q) {
          if (!$('waStopL')) return;
          $('waStopL').innerHTML = q.empty ? 'Aucun pour le moment.' : q.docs.map(function (d) { var c = d.data(); return '<div style="margin-bottom:6px"><a href="#/clients/' + esc(d.id) + '"><b>' + esc(c.name || d.id) + '</b></a> · ' + esc(c.contestSummary || 'contestation') + '<br><span class="muted">« ' + esc(String(c.contestText || '').slice(0, 160)) + ' »</span></div>'; }).join('');
        }).catch(function () { if ($('waStopL')) $('waStopL').textContent = 'Liste illisible pour le moment.'; });
      }
      if (tab === 'rappels' && window.SU_CLIENTS && window.SU_CLIENTS.waCall) {
        window.SU_CLIENTS.waCall('/wa/status').then(function (j) { var b = $('waSt'); if (!b) return; b.className = j.ready ? 'badge' : 'badge warn'; b.textContent = j.ready ? 'Relais WhatsApp branché ✓' : 'Clé WhatsApp pas encore entrée dans le relais'; })
          .catch(function (e) { var b = $('waSt'); if (b) { b.className = 'badge warn'; b.textContent = e.status === 404 ? 'Relais à mettre à jour' : 'Relais injoignable'; } });
        $('waTestB').onclick = function () {
          var d = $('waTest').value.replace(/\D/g, ''); if (d.length === 9) d = '221' + d;
          if (!/^221\d{9}$/.test(d)) return a.toast('Entrez un numéro sénégalais');
          var pid = $('waPid').value.replace(/\D/g, ''); if (!pid) return a.toast('Entrez l\'identifiant du numéro d\'envoi');
          var b = this; b.disabled = true; b.textContent = 'Envoi…';
          window.SU_CLIENTS.waCall('/wa/send', { phoneId: pid, to: d, name: a.myName() || 'Test', amount: 1000, reply: $('waReply').value.trim() || 'Mandiaye MBOW 77 948 36 90 ou Abdoulaye MBOW 77 537 40 30' })
            .then(function () { a.toast('Test envoyé : regardez WhatsApp'); }).catch(function (e) { a.toast('Échec : ' + (e.error || 'erreur')); })
            .then(function () { b.disabled = false; b.textContent = 'Envoyer un test'; });
        };
      }
      if (tab === 'paiements' && P.wave.on && P.wave.mode === 'auto') {
        fetch('https://saloum-envoi.mbow72816.workers.dev/pay/wave/status?ref=verification').then(function (r) {
          var bd = el.querySelector('.pm .badge'); if (!bd) return;
          if (r.status === 503) { bd.className = 'badge warn'; bd.textContent = 'Automatique : clé Wave pas encore entrée (le site utilise le transfert simple)'; }
          else if (r.ok) { bd.className = 'badge'; bd.textContent = 'Automatique : branché ✓'; }
          else { bd.className = 'badge warn'; bd.textContent = 'Automatique : Wave refuse la clé (le site utilise le transfert simple)'; }
        }).catch(function () {});
      }
      $('pSave').onclick = function () {
        var b = this, out = {}, docShop = null, docComp = null;
        if (tab === 'entreprise') {
          var cts = []; el.querySelectorAll('[data-cn]').forEach(function (n) { var p = el.querySelector('[data-cp="' + n.dataset.cn + '"]'); if (n.value.trim() && p.value.trim()) cts.push([n.value.trim(), p.value.trim()]); });
          docComp = { name: $('cName').value.trim(), address: $('cAddr').value.trim(), rccm: $('cRccm').value.trim(), ninea: $('cNinea').value.trim(), manager: $('cMgr').value.trim(), phone: $('cPhone').value.trim(), contacts: cts.map(function (c) { return { n: c[0], p: c[1] }; }) };
        } else if (tab === 'paiements') {
          if ($('wOn').checked && $('wNum').value.replace(/\D/g, '').length < 9) return a.toast('Entrez le numéro Wave');
          if ($('oOn').checked && $('oNum').value.replace(/\D/g, '').length < 9) return a.toast('Entrez le numéro Orange Money');
          docShop = { pay: { cod: { on: false }, card: { on: false }, wave: { on: $('wOn').checked, mode: (el.querySelector('[data-seg="wave"] .on') || {}).dataset ? el.querySelector('[data-seg="wave"] .on').dataset.m : 'simple', link: '', number: $('wNum').value.trim() }, om: { on: $('oOn').checked, mode: 'simple', code: '', number: $('oNum').value.trim(), link: '' }, notifyWa: $('nWa').value.trim() }, wave: $('wNum').value.trim() };
          if (!docShop.pay.wave.on && !docShop.pay.om.on) return a.toast('Gardez Wave ou Orange Money actif');
          if ($('nWa').value.replace(/\D/g, '').length < 9) return a.toast('Entrez le numéro WhatsApp qui reçoit les paiements');
        } else if (tab === 'livraison') {
          var zones = []; el.querySelectorAll('[data-zn]').forEach(function (n) { var f = el.querySelector('[data-zf="' + n.dataset.zn + '"]'); if (n.value.trim()) zones.push({ name: n.value.trim().slice(0, 60), fee: Math.max(0, Math.round(+f.value || 0)) }); });
          var slots = []; el.querySelectorAll('[data-sl]').forEach(function (n) { if (n.value.trim()) slots.push(n.value.trim().slice(0, 40)); });
          if (!zones.length) return a.toast('Gardez au moins une zone'); if (!slots.length) return a.toast('Gardez au moins un créneau');
          var cd = []; el.querySelectorAll('[data-cd]').forEach(function (c) { if (c.checked) cd.push(+c.dataset.cd); });
          docShop = { zones: zones, slots: slots, cutoff: Math.min(23, Math.max(0, +$('lCut').value || 12)), daysAhead: Math.min(14, Math.max(1, +$('lDays').value || 4)), minOrder: Math.max(0, +$('lMin').value || 0), closedDays: cd };
        } else if (tab === 'options') {
        } else if (tab === 'rappels') {
          var days = []; el.querySelectorAll('[data-wd]').forEach(function (c) { if (c.checked) days.push(+c.dataset.wd); });
          var pid = $('waPid').value.replace(/\D/g, '');
          if ($('waOn').checked && !pid) return a.toast('Entrez l\'identifiant du numéro d\'envoi');
          var dates = []; el.querySelectorAll('[data-wm]').forEach(function (c) { if (c.checked) dates.push(+c.dataset.wm); });
          if ($('waOn').checked && !days.length && !dates.length) return a.toast('Choisissez au moins un jour ou une date');
          if ($('waReply').value.replace(/\D/g, '').length < 9) return a.toast('Entrez le numéro que les clients peuvent appeler');
          var sc = el.querySelector('[data-seg="waScope"] .on');
          var docWa = { wa: Object.assign({}, opts.wa || {}, { on: $('waOn').checked, days: days, dates: dates, server: el.dataset.waServer === '1', hour: Math.min(21, Math.max(6, Math.round(+$('waHour').value || 10))), skip: +$('waSkip').value || 3, maxWeek: 2, pdf: $('waPdf').checked, lateDays: 10, scope: sc ? sc.dataset.m : 'j10', phoneId: pid, reply: $('waReply').value.trim() }) };
        } else {
          var wa = {}; el.querySelectorAll('[data-wa]').forEach(function (i) { var d = i.value.replace(/\D/g, ''); if (d.length === 9) d = '221' + d; if (d) wa[i.dataset.wa] = d; });
          docShop = { notice: $('bNote').value.trim(), wa: Object.assign({}, shop.wa, wa) };
        }
        var docOpts = null;
        if (tab === 'rappels') docOpts = docWa;
        if (tab === 'options') { docOpts = {}; ['notify', 'reorder', 'labels', 'quick', 'voice'].forEach(function (k) { docOpts[k] = $('op_' + k).checked; }); docOpts.rdvCap = Math.max(0, Math.min(50, Math.round(+$('op_cap').value || 0))); }
        b.disabled = true; b.textContent = 'Enregistrement…';
        var jobs = [];
        if (docOpts) jobs.push(a.db.collection('settings').doc('options').set(Object.assign(docOpts, { updatedAt: Date.now(), updatedBy: a.S.email }), { merge: true }));
        if (docShop) jobs.push(a.db.collection('settings').doc('shop').set(Object.assign(docShop, { updatedAt: Date.now(), updatedBy: a.S.tag }), { merge: true }));
        if (docComp) jobs.push(a.db.collection('settings').doc('company').set(Object.assign(docComp, { updatedAt: Date.now(), updatedBy: a.S.tag }), { merge: true }));
        Promise.all(jobs).then(function () {
          a.log('equipe', a.myName() + ' a modifié les paramètres (' + (T.filter(function (t) { return t[0] === tab; })[0] || [0, tab])[1] + ')');
          b.disabled = false; b.textContent = 'Enregistrer'; a.toast('Paramètres enregistrés');
          if (docComp) Object.assign(window.SU_COMPANY, docComp, { contacts: docComp.contacts.map(function (c) { return [c.n, c.p]; }) });
        }).catch(function (e) { b.disabled = false; b.textContent = 'Enregistrer'; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    }
    function zoneRow(z, i) { return '<div class="grid2f zone"><input class="input" data-zn="' + i + '" placeholder="Nom de la zone" value="' + esc(z.name) + '"><div class="row" style="gap:6px"><input class="input" data-zf="' + i + '" type="number" min="0" inputmode="numeric" placeholder="Prix (F)" value="' + (z.fee || 0) + '"><button type="button" class="icon-btn btn-retirer" data-del aria-label="Retirer la zone">Retirer</button></div></div>'; }
    function slotRow(x, i) { return '<div class="row" style="gap:6px"><input class="input" data-sl="' + i + '" placeholder="ex. Matin (9h – 13h)" value="' + esc(x) + '"><button type="button" class="icon-btn btn-retirer" data-del aria-label="Retirer le créneau">Retirer</button></div>'; }
    function prettyWa(d) { d = String(d || ''); if (d.indexOf('221') === 0 && d.length === 12) d = d.slice(3); return d.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4'); }
    function keysHelp() {
      a.sheet('<h2>Entrer les clés en sécurité</h2>' +
        '<div class="note">' + a.I.lock + '<span>Les clés sont comme le code secret de votre compte marchand. Elles ne doivent jamais être envoyées par WhatsApp ni écrites dans le logiciel.</span></div>' +
        '<ol class="steps-ol"><li>Ouvrez votre compte <b>Wave Business</b> (ou Max It pour Orange Money) et créez une <b>clé API</b>.</li>' +
        '<li>Sur l\'ordinateur, ouvrez Cloudflare : <b>Workers et Pages › saloum-envoi › Paramètres › Variables et secrets</b>.</li>' +
        '<li>Ajoutez un <b>secret</b> (pas une simple variable) nommé <code>WAVE_API_KEY</code>, collez la clé Wave, puis Déployer. Si Wave vous donne aussi un « signing secret », ajoutez-le sous le nom <code>WAVE_SIGNING_SECRET</code>.</li>' +
        '<li>Revenez ici, passez Wave en <b>Automatique</b> et enregistrez. L\'état passe à « Branché » tout seul.</li>' +
        '<li>Tant que la clé n\'est pas branchée, la boutique continue avec le transfert simple : rien ne casse.</li>' +
        '<li>Orange Money : le mode automatique sera ajouté quand le compte marchand Max it sera ouvert.</li></ol>' +
        '<button class="btn full" id="kOk">J\'ai compris</button>', function (el, close) { el.querySelector('#kOk').onclick = close; });
    }
  };
})();
