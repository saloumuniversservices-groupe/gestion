/* Gestion SU — Paramètres (gérant et entreprise seulement) : entreprise, paiements, livraison, boutique.
   Tout est rangé dans Firestore : settings/company (factures) et settings/shop (boutique en ligne).
   Les clés secrètes des paiements automatiques ne sont jamais enregistrées ici : elles vont dans le relais Cloudflare. */
(function () {
  'use strict';
  window.SU_VIEWS = window.SU_VIEWS || {};
  function A() { return window.SU; }
  var tab = 'paiements';
  var DEF_SHOP = {
    wa: { bmw: '221779483690', agro: '221775929199', agro2: '221777281699', legumes: '221775929199', tilapia: '221775929199', transport: '221779483690', repair: '221775374030', repair2: '221779483690' },
    zones: [{ name: 'Retrait sur place', fee: 0 }, { name: 'Dakar', fee: 1000 }, { name: 'Banlieue (Pikine, Guédiawaye, Rufisque…)', fee: 1500 }, { name: 'Régions (prix confirmé par téléphone)', fee: 0 }],
    slots: ['Matin (9h – 13h)', 'Après-midi (15h – 19h)'], cutoff: 12, daysAhead: 4, closedDays: [0], minOrder: 0, notice: '',
    pay: { cod: { on: true }, wave: { on: true, mode: 'simple', link: '', number: '77 948 36 90' }, om: { on: false, mode: 'simple', code: '', number: '' }, card: { on: false, provider: 'PayTech' } }
  };
  var WA = [['bmw', 'Pièces auto'], ['repair', 'Atelier (réparation)'], ['repair2', 'Atelier (2e numéro)'], ['agro', 'Fruits'], ['agro2', 'Agro (2e numéro)'], ['legumes', 'Légumes'], ['tilapia', 'Poissons'], ['transport', 'Transport']];
  var DAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function merge(def, v) { var o = clone(def); Object.keys(v || {}).forEach(function (k) { o[k] = (v[k] && typeof v[k] === 'object' && !Array.isArray(v[k]) && def[k] && typeof def[k] === 'object' && !Array.isArray(def[k])) ? merge(def[k], v[k]) : v[k]; }); return o; }

  window.SU_VIEWS.parametres = function (arg) {
    var a = A(), esc = a.esc;
    if (!a.S.owner) { a.shell('parametres', '<div class="card"><div class="empty">Réservé au gérant et à l\'entreprise.</div></div>'); return; }
    if (arg) tab = arg;
    var T = [['entreprise', 'Entreprise'], ['paiements', 'Paiements'], ['livraison', 'Livraison'], ['boutique', 'Boutique'], ['options', 'Fonctions']];
    a.shell('parametres', '<div class="stack"><div class="head"><div><h1>Paramètres</h1><div class="muted">Réservé au gérant et à l\'entreprise. Les changements s\'appliquent tout de suite au logiciel et à la boutique.</div></div></div>' +
      '<div class="chips" id="pT">' + T.map(function (t) { return '<a class="chip' + (tab === t[0] ? ' on' : '') + '" href="#/parametres/' + t[0] + '" style="display:inline-flex;align-items:center;text-decoration:none;color:inherit">' + t[1] + '</a>'; }).join('') + '</div>' +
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
        var mode = function (k, m) { return '<div class="seg" data-seg="' + k + '"><button type="button" data-m="simple" class="' + (m !== 'auto' ? 'on' : '') + '">Simple</button><button type="button" data-m="auto" class="' + (m === 'auto' ? 'on' : '') + '">Automatique (API)</button></div>'; };
        var state = function (o, ready) { return !o.on ? '<span class="badge grey">Désactivé</span>' : o.mode === 'auto' ? '<span class="badge warn">Automatique : en attente des clés</span>' : ready ? '<span class="badge">Actif · mode simple</span>' : '<span class="badge warn">À compléter</span>'; };
        html = '<div class="note">' + a.I.shield + '<span><b>Mode simple</b> : le client paie à distance avec le lien ou le numéro, et tape lui-même le montant ; le vendeur vérifie puis confirme. <b>Mode automatique</b> : le montant est rempli tout seul et le paiement se confirme seul. Il demande les clés de votre compte marchand.</span></div>' +
          '<div class="card pm"><div class="pm-h"><span class="pm-l wave">Wave</span><div class="grow"><b>Wave</b><div>' + state(P.wave, P.wave.link || P.wave.number) + '</div></div>' + sw('wOn', P.wave.on) + '</div>' +
          '<div class="pm-b">' + '<div class="field"><span>Mode</span>' + mode('wave', P.wave.mode) + '</div>' + field('wLink', 'Lien de paiement Wave Business (facultatif)', P.wave.link, ' placeholder="https://pay.wave.com/m/…" inputmode="url"') + field('wNum', 'Numéro Wave affiché au client', P.wave.number, ' type="tel"') + '</div></div>' +
          '<div class="card pm"><div class="pm-h"><span class="pm-l om">OM</span><div class="grow"><b>Orange Money</b><div>' + state(P.om, P.om.code || P.om.number) + '</div></div>' + sw('oOn', P.om.on) + '</div>' +
          '<div class="pm-b">' + '<div class="field"><span>Mode</span>' + mode('om', P.om.mode) + '</div>' + '<div class="grid2f">' + field('oCode', 'Code marchand (Max It)', P.om.code) + field('oNum', 'Numéro Orange Money', P.om.number, ' type="tel"') + '</div></div></div>' +
          '<div class="card pm"><div class="pm-h"><span class="pm-l card">' + a.I.cash + '</span><div class="grow"><b>Carte bancaire</b><div>' + (P.card.on ? '<span class="badge warn">En attente du prestataire</span>' : '<span class="badge grey">Désactivé</span>') + '</div></div>' + sw('kOn', P.card.on) + '</div>' +
          '<div class="pm-b"><label class="field"><span>Prestataire</span><select class="input" id="kProv">' + ['PayTech', 'PayDunya', 'CinetPay'].map(function (p) { return '<option' + (P.card.provider === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') + '</select></label></div></div>' +
          '<div class="card pm"><div class="pm-h"><span class="pm-l cod">' + a.I.truck + '</span><div class="grow"><b>Paiement à la livraison</b><div class="small muted">Espèces, Wave ou Orange Money à la remise du colis.</div></div>' + sw('dOn', P.cod.on) + '</div></div>' +
          '<div class="card pad"><div class="card-h" style="padding:0 0 8px;border:0">Brancher le mode automatique</div><button type="button" class="btn ghost" id="keysHelp">' + a.I.lock + 'Comment entrer les clés en sécurité</button><div class="small muted" style="margin-top:6px">Les clés ne sont jamais enregistrées dans le logiciel ni sur la boutique.</div></div>';
      } else if (tab === 'livraison') {
        html = '<div class="card pad stack"><div class="field"><span>Zones et prix de livraison</span><div class="stack" id="zL" style="gap:8px">' + shop.zones.map(function (z, i) { return zoneRow(z, i); }).join('') + '</div><button type="button" class="btn ghost sm" id="zAdd" style="width:max-content">' + a.I.plus + 'Ajouter une zone</button></div>' +
          '<div class="field"><span>Créneaux proposés</span><div class="stack" id="sL" style="gap:8px">' + shop.slots.map(function (x, i) { return slotRow(x, i); }).join('') + '</div><button type="button" class="btn ghost sm" id="sAdd" style="width:max-content">' + a.I.plus + 'Ajouter un créneau</button></div>' +
          '<div class="grid2f">' + field('lCut', 'Heure limite pour livrer le jour même', shop.cutoff, ' type="number" min="0" max="23"') + field('lDays', 'Nombre de jours proposés', shop.daysAhead, ' type="number" min="1" max="14"') + '</div>' +
          field('lMin', 'Montant minimum de commande (F, 0 = aucun)', shop.minOrder, ' type="number" min="0"') +
          '<div class="field"><span>Jours sans livraison</span><div class="row" style="gap:6px;flex-wrap:wrap">' + DAYS.map(function (d, i) { return '<label class="chip' + (shop.closedDays.indexOf(i) >= 0 ? ' on' : '') + '" style="cursor:pointer"><input type="checkbox" data-cd="' + i + '"' + (shop.closedDays.indexOf(i) >= 0 ? ' checked' : '') + ' hidden>' + d + '</label>'; }).join('') + '</div></div></div>';
      } else if (tab === 'options') {
        var F = [['notify', 'Messages WhatsApp aux clients', 'Après chaque étape d\'une commande (confirmée, prête, livrée, payée), le logiciel prépare le message avec le lien de suivi.'],
          ['reorder', 'Liste « À commander »', 'Dans Achats : les produits à racheter, calculés d\'après les ventes des 30 derniers jours et le stock, avec la commande au fournisseur en un toucher.'],
          ['labels', 'Étiquettes QR', 'Dans Produits et stock : imprimer des étiquettes avec code QR ; on les scanne pour ouvrir la fiche ou vendre.'],
          ['quick', 'Actions rapides sur l\'accueil', 'Les boutons de l\'accueil adaptés à chaque rôle.'],
          ['voice', 'Micro et lecture à voix haute', 'Dicter les recherches et écouter les montants.']];
        html = '<div class="card list">' + F.map(function (f) { return '<div class="item" style="align-items:flex-start"><div class="grow"><b>' + f[1] + '</b><div class="small muted">' + f[2] + '</div></div>' + sw('op_' + f[0], opts[f[0]] !== false) + '</div>'; }).join('') + '</div>';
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
      if (tab === 'paiements' && P.wave.on && P.wave.mode === 'auto') {
        fetch('https://saloum-envoi.mbow72816.workers.dev/pay/wave/status?ref=verification').then(function (r) {
          var bd = el.querySelector('.pm .badge'); if (!bd) return;
          if (r.status === 503) { bd.className = 'badge warn'; bd.textContent = 'Automatique : clé Wave pas encore entrée'; }
          else if (r.ok) { bd.className = 'badge'; bd.textContent = 'Automatique : branché ✓'; }
          else { bd.className = 'badge warn'; bd.textContent = 'Automatique : Wave refuse la clé, vérifiez-la'; }
        }).catch(function () {});
      }
      $('pSave').onclick = function () {
        var b = this, out = {}, docShop = null, docComp = null;
        if (tab === 'entreprise') {
          var cts = []; el.querySelectorAll('[data-cn]').forEach(function (n) { var p = el.querySelector('[data-cp="' + n.dataset.cn + '"]'); if (n.value.trim() && p.value.trim()) cts.push([n.value.trim(), p.value.trim()]); });
          docComp = { name: $('cName').value.trim(), address: $('cAddr').value.trim(), rccm: $('cRccm').value.trim(), ninea: $('cNinea').value.trim(), manager: $('cMgr').value.trim(), phone: $('cPhone').value.trim(), contacts: cts.map(function (c) { return { n: c[0], p: c[1] }; }) };
        } else if (tab === 'paiements') {
          var seg = function (k) { var on = el.querySelector('[data-seg="' + k + '"] .on'); return on ? on.dataset.m : 'simple'; };
          var link = $('wLink').value.trim();
          if (link && !/^https:\/\/[^\s]+$/.test(link)) return a.toast('Le lien Wave doit commencer par https://');
          docShop = { pay: { cod: { on: $('dOn').checked }, wave: { on: $('wOn').checked, mode: seg('wave'), link: link, number: $('wNum').value.trim() }, om: { on: $('oOn').checked, mode: seg('om'), code: $('oCode').value.trim(), number: $('oNum').value.trim() }, card: { on: $('kOn').checked, provider: $('kProv').value } }, wave: $('wNum').value.trim() };
          if (!docShop.pay.cod.on && !docShop.pay.wave.on && !docShop.pay.om.on) return a.toast('Gardez au moins un moyen de paiement actif');
        } else if (tab === 'livraison') {
          var zones = []; el.querySelectorAll('[data-zn]').forEach(function (n) { var f = el.querySelector('[data-zf="' + n.dataset.zn + '"]'); if (n.value.trim()) zones.push({ name: n.value.trim().slice(0, 60), fee: Math.max(0, Math.round(+f.value || 0)) }); });
          var slots = []; el.querySelectorAll('[data-sl]').forEach(function (n) { if (n.value.trim()) slots.push(n.value.trim().slice(0, 40)); });
          if (!zones.length) return a.toast('Gardez au moins une zone'); if (!slots.length) return a.toast('Gardez au moins un créneau');
          var cd = []; el.querySelectorAll('[data-cd]').forEach(function (c) { if (c.checked) cd.push(+c.dataset.cd); });
          docShop = { zones: zones, slots: slots, cutoff: Math.min(23, Math.max(0, +$('lCut').value || 12)), daysAhead: Math.min(14, Math.max(1, +$('lDays').value || 4)), minOrder: Math.max(0, +$('lMin').value || 0), closedDays: cd };
        } else if (tab === 'options') {
        } else {
          var wa = {}; el.querySelectorAll('[data-wa]').forEach(function (i) { var d = i.value.replace(/\D/g, ''); if (d.length === 9) d = '221' + d; if (d) wa[i.dataset.wa] = d; });
          docShop = { notice: $('bNote').value.trim(), wa: Object.assign({}, shop.wa, wa) };
        }
        var docOpts = null;
        if (tab === 'options') { docOpts = {}; ['notify', 'reorder', 'labels', 'quick', 'voice'].forEach(function (k) { docOpts[k] = $('op_' + k).checked; }); }
        b.disabled = true; b.textContent = 'Enregistrement…';
        var jobs = [];
        if (docOpts) jobs.push(a.db.collection('settings').doc('options').set(Object.assign(docOpts, { updatedAt: Date.now(), updatedBy: a.S.email }), { merge: true }));
        if (docShop) jobs.push(a.db.collection('settings').doc('shop').set(Object.assign(docShop, { updatedAt: Date.now(), updatedBy: a.S.email }), { merge: true }));
        if (docComp) jobs.push(a.db.collection('settings').doc('company').set(Object.assign(docComp, { updatedAt: Date.now(), updatedBy: a.S.email }), { merge: true }));
        Promise.all(jobs).then(function () {
          a.log('equipe', a.myName() + ' a modifié les paramètres (' + (T.filter(function (t) { return t[0] === tab; })[0] || [0, tab])[1] + ')');
          b.disabled = false; b.textContent = 'Enregistrer'; a.toast('Paramètres enregistrés');
          if (docComp) Object.assign(window.SU_COMPANY, docComp, { contacts: docComp.contacts.map(function (c) { return [c.n, c.p]; }) });
        }).catch(function (e) { b.disabled = false; b.textContent = 'Enregistrer'; a.toast('Refusé (' + (e.code || 'erreur') + ')'); });
      };
    }
    function zoneRow(z, i) { return '<div class="grid2f zone"><input class="input" data-zn="' + i + '" placeholder="Nom de la zone" value="' + esc(z.name) + '"><div class="row" style="gap:6px"><input class="input" data-zf="' + i + '" type="number" min="0" inputmode="numeric" placeholder="Prix (F)" value="' + (z.fee || 0) + '"><button type="button" class="icon-btn" data-del aria-label="Retirer la zone">' + a.I.close + '</button></div></div>'; }
    function slotRow(x, i) { return '<div class="row" style="gap:6px"><input class="input" data-sl="' + i + '" placeholder="ex. Matin (9h – 13h)" value="' + esc(x) + '"><button type="button" class="icon-btn" data-del aria-label="Retirer le créneau">' + a.I.close + '</button></div>'; }
    function prettyWa(d) { d = String(d || ''); if (d.indexOf('221') === 0 && d.length === 12) d = d.slice(3); return d.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4'); }
    function keysHelp() {
      a.sheet('<h2>Entrer les clés en sécurité</h2>' +
        '<div class="note">' + a.I.lock + '<span>Les clés sont comme le code secret de votre compte marchand. Elles ne doivent jamais être envoyées par WhatsApp ni écrites dans le logiciel.</span></div>' +
        '<ol class="steps-ol"><li>Ouvrez votre compte <b>Wave Business</b> (ou Max It pour Orange Money) et créez une <b>clé API</b>.</li>' +
        '<li>Sur l\'ordinateur, ouvrez Cloudflare : <b>Workers et Pages › saloum-envoi › Paramètres › Variables et secrets</b>.</li>' +
        '<li>Ajoutez un <b>secret</b> (pas une simple variable) nommé <code>WAVE_API_KEY</code>, collez la clé Wave, puis Déployer. Si Wave vous donne aussi un « signing secret », ajoutez-le sous le nom <code>WAVE_SIGNING_SECRET</code>.</li>' +
        '<li>Revenez ici, passez Wave en <b>Automatique</b> et enregistrez. L\'état passe à « Branché » tout seul.</li>' +
        '<li>Orange Money et la carte bancaire : leur branchement automatique sera ajouté quand les comptes marchands seront ouverts.</li></ol>' +
        '<button class="btn full" id="kOk">J\'ai compris</button>', function (el, close) { el.querySelector('#kOk').onclick = close; });
    }
  };
})();
