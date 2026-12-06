/* Gestion SU — module Notre production (demande du propriétaire, 06/12/2026).
   Fruits, légumes et poissons que l'entreprise produit elle-même (papayes, mangues, clémentines, oignons extra…).
   Ils ne s'achètent pas : pas de fournisseur ni de prix d'achat, jamais dans « À commander » (champ `own` du produit).
   « Nouvelle récolte » fait monter le stock (mouvement « Production (récolte, pêche) »), « Perte » le fait baisser (pourri, abîmé, donné).
   Ils se vendent comme les autres produits ; la vente est faite par Saloum Univers Services Groupe, sans TVA (règle de la caisse pour l'agro).
   Les chiffres de la page : récolté, perdu, vendu, frais de production (dépenses notées « Saloum Univers Services Groupe », code agro) et bénéfice = ventes − frais. */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  window.SU_VIEWS = window.SU_VIEWS || {};
  var PER = { mois: 'Ce mois', annee: 'Cette année' }, per = 'mois';
  var PROD = 'Production (récolte, pêche)', LOSS = 'Casse ou perte';
  function day(d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d || new Date()); }
  function start() { var t = day(); return per === 'annee' ? t.slice(0, 4) + '-01-01' : t.slice(0, 7) + '-01'; }
  function fieldsKey() { return 'su_champs_' + ((A().S || {}).email || ''); }
  function champs() { try { return JSON.parse(localStorage.getItem(fieldsKey()) || '[]') || []; } catch (e) { return []; } }
  function keepChamp(c) { if (!c) return; var l = champs().filter(function (x) { return x !== c; }); l.unshift(c); try { localStorage.setItem(fieldsKey(), JSON.stringify(l.slice(0, 20))); } catch (e) {} }
  /* Le jour de la récolte (on peut noter une récolte d'un jour passé) : gardé dans le mouvement (« recolte:AAAA-MM-JJ »), sinon le jour de l'enregistrement. */
  function dayOf(m) { var d = String(m.doc || ''); return /^recolte:\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(8) : day(new Date(msOf(m.at))); }
  /* Tonnes, kilos et sacs : 1 tonne = 1 000 kg ; au Sénégal l'oignon se compte surtout en sacs de 25 kg (aussi 50 kg).
     La récolte est convertie dans l'unité du produit. */
  var CONV = { kg: { kg: 1, tonne: 1000, sac25: 25, sac50: 50 }, tonne: { tonne: 1, kg: 0.001, sac25: 0.025, sac50: 0.05 } };
  var ULAB = { kg: 'kg', tonne: 'tonnes', sac25: 'sacs de 25 kg', sac50: 'sacs de 50 kg' };
  /* Les catégories de qualité des normes des fruits et légumes (mangues, agrumes, oignons) : Extra, catégorie I, catégorie II. */
  var QUAL = ['Extra', 'Catégorie I', 'Catégorie II'];
  function msOf(t) { return t && t.toMillis ? t.toMillis() : typeof t === 'number' ? t : t && t.seconds ? t.seconds * 1000 : 0; }

  window.SU_VIEWS.production = function () {
    var a = A(), esc = a.esc, S = window.SU_STOCK, can = a.S.owner || a.can(['agro', 'comptable']);
    a.shell('production', '<div class="stack"><div class="head"><div><h1>Notre production</h1><div class="muted">Fruits, légumes et poissons que nous produisons nous-mêmes. Vendus par Saloum Univers Services Groupe, sans TVA. L\'argent va toujours dans le compte Saloum Agro. Champs en récolte continue : chaque vente note toute seule la récolte du jour (ce qui manquait en stock) ; « Nouvelle récolte » sert pour une récolte pesée.</div></div>' +
      (can ? '<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="prR">Nouvelle récolte</button><button class="btn ghost" id="prN">Nouveau produit de notre production</button></div>' : '') + '</div>' +
      '<div class="chips" id="prP">' + Object.keys(PER).map(function (k) { return '<button type="button" class="chip' + (k === per ? ' on' : '') + '" data-p="' + k + '">' + PER[k] + '</button>'; }).join('') + '</div>' +
      '<div class="grid4" id="prK"></div>' +
      '<div class="card"><div class="card-h"><span>Nos produits</span></div><div class="list" id="prL"><div class="empty">Chargement…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Dernières récoltes et pertes</span></div><div class="list" id="prH"><div class="empty">Chargement…</div></div></div></div>');
    var list = [], moves = [], sales = [], exps = null;
    var mine = function () { return list.filter(function (p) { return p.own || SU_IS_AGRO(p.cat); }); };
    var draw = function () {
      var L = mine(), s0 = start(), ids = {}; L.forEach(function (p) { ids[p.id] = p; });
      var inP = function (m) { return dayOf(m) >= s0; };
      var got = {}, lost = {}, sold = {}, money = 0;
      moves.forEach(function (m) { if (!ids[m.productId] || !inP(m)) return; if (String(m.reason || '').indexOf('Production') === 0 && m.delta > 0) got[m.productId] = (got[m.productId] || 0) + m.delta; if (m.type === 'sortie' && String(m.reason || '').indexOf(LOSS) === 0) lost[m.productId] = (lost[m.productId] || 0) - m.delta; });
      sales.forEach(function (x) { if (x.status === 'annulee' || String(x.day || '') < s0) return; money += +x.total || 0; (x.items || []).forEach(function (it) { if (ids[it.pid]) sold[it.pid] = (sold[it.pid] || 0) + (+it.qty || 0); }); });
      var fr = exps ? exps.filter(function (e) { return e.status !== 'annulee' && String(e.date || '') >= s0; }).reduce(function (t, e) { return t + (+e.amount || 0); }, 0) : null;
      var kpi = function (t, v, s) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v">' + v + '</div>' + (s ? '<div class="small muted">' + s + '</div>' : '') + '</div>'; };
      document.getElementById('prK').innerHTML = kpi('Ventes', a.fmt(money) + ' F', 'fruits, légumes, poissons') +
        (fr === null ? '' : kpi('Frais de production', a.fmt(fr) + ' F', 'dépenses Saloum Univers Services Groupe') + kpi('Bénéfice', a.fmt(money - fr) + ' F', 'ventes − frais')) +
        (function () { /* Le poids récolté, en kilos ou en tonnes (les produits comptés autrement sont dits à part). */
          var kg = 0, other = 0; Object.keys(got).forEach(function (id) { var u = (ids[id] || {}).unit; if (u === 'kg') kg += got[id]; else if (u === 'tonne') kg += got[id] * 1000; else other++; });
          return kpi('Récolté', kg >= 1000 ? a.fmt(Math.round(kg / 10) / 100) + ' t' : a.fmt(Math.round(kg)) + ' kg', PER[per].toLowerCase() + (other ? ' · + ' + other + ' produit' + (other > 1 ? 's' : '') + ' comptés autrement' : ''));
        })();
      document.getElementById('prL').innerHTML = L.length ? L.map(function (p) {
        var q = S.qtyAt(p, 'Tous les lieux') || 0, u = function (n) { return a.fmt(Math.round(n * 100) / 100) + ' ' + S.unitN(p, n); };
        return '<div class="item" style="flex-wrap:wrap">' + S.thumb(p) + '<div class="grow"><b>' + esc(p.name) + '</b> <span class="small muted">' + a.fmt(p.price || 0) + ' F / ' + esc(S.unitOf(p)) + '</span>' +
          '<div class="small muted">En stock : <b>' + u(q) + '</b>' + (got[p.id] ? ' · récolté ' + u(got[p.id]) : '') + (sold[p.id] ? ' · vendu ' + u(sold[p.id]) : '') + (lost[p.id] ? ' · perdu ' + u(lost[p.id]) : '') + '</div></div>' +
          (can ? '<button class="btn sm" data-r="' + esc(p.id) + '">Récolte</button><button class="btn sm ghost" data-l="' + esc(p.id) + '">Perte</button><button class="btn sm ghost" data-e="' + esc(p.id) + '">Modifier</button>' : '') + '</div>';
      }).join('') : '<div class="empty">Aucun produit de notre production. ' + (can ? 'Touchez « Nouveau produit de notre production » : papayes, mangues, clémentines, oignons extra…' : '') + '</div>';
      var H = moves.filter(function (m) { return ids[m.productId] && (String(m.reason || '').indexOf('Production') === 0 || (m.type === 'sortie' && String(m.reason || '').indexOf(LOSS) === 0)); }).sort(function (x, y) { return dayOf(y).localeCompare(dayOf(x)) || msOf(y.at) - msOf(x.at); }).slice(0, 60);
      /* Récoltes par jour : un titre par jour, avec le total récolté de chaque produit ce jour-là. */
      var lastD = '', tot = {}; H.forEach(function (m) { if (m.delta > 0) { var k = dayOf(m) + '|' + m.productId; tot[k] = (tot[k] || 0) + m.delta; } });
      document.getElementById('prH').innerHTML = H.length ? H.map(function (m) {
        var p = ids[m.productId], d = new Date(msOf(m.at)), plus = m.delta > 0, dk = dayOf(m), head = '';
        if (dk !== lastD) { lastD = dk; var sums = Object.keys(tot).filter(function (k) { return k.indexOf(dk + '|') === 0; }).map(function (k) { var pp = ids[k.split('|')[1]]; return pp ? esc(pp.name) + ' ' + a.fmt(Math.round(tot[k] * 1000) / 1000) + ' ' + esc(S.unitN(pp, tot[k])) : ''; }).filter(Boolean).join(' · ');
          head = '<div class="card-h" style="background:var(--vert-clair, #eef8f1)"><b>' + esc(a.cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(dk + 'T12:00:00Z')))) + '</b>' + (sums ? '<span class="small">Récolté : ' + sums + '</span>' : '') + '</div>'; }
        return head + '<div class="item"><span class="badge ' + (plus ? '' : 'grey') + '">' + (plus ? 'Récolte' : 'Perte') + '</span><div class="grow"><b>' + esc(m.name || (p && p.name) || '') + '</b> · ' + (plus ? '+' : '') + a.fmt(m.delta) + ' ' + esc(p ? S.unitN(p, m.delta) : '') +
          '<div class="small muted">' + esc(new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(d)) + ' · ' + esc(m.site || '') + ' · ' + esc(String(m.reason || '').replace(/^[^·]*·?\s*/, '') || (plus ? 'récolte' : 'perte')) + ' · ' + esc(m.byName || '') + '</div></div></div>';
      }).join('') : '<div class="empty">Aucune récolte notée pour le moment.</div>';
      document.querySelectorAll('#prL [data-r]').forEach(function (b) { b.onclick = function () { harvest(ids[b.dataset.r]); }; });
      document.querySelectorAll('#prL [data-l]').forEach(function (b) { b.onclick = function () { loss(ids[b.dataset.l]); }; });
      document.querySelectorAll('#prL [data-e]').forEach(function (b) { b.onclick = function () { var p = ids[b.dataset.e]; S.editSheet(p.own ? p : Object.assign({}, p, { own: true })); }; });
    };
    var loadMoves = function () {
      var ids = mine().map(function (p) { return p.id; }), out = [], ch = [];
      for (var i = 0; i < ids.length; i += 10) ch.push(ids.slice(i, i + 10));
      Promise.all(ch.map(function (c) { return a.db.collection('stockMoves').where('productId', 'in', c).get().then(function (q) { q.forEach(function (d) { out.push(d.data()); }); }).catch(function () {}); }))
        .then(function () { moves = out; draw(); });
    };
    S.watchProducts(function (l) { if (!l) return; var had = mine().map(function (p) { return p.id + ':' + p.qty; }).join(); list = l; if (mine().map(function (p) { return p.id + ':' + p.qty; }).join() !== had) loadMoves(); draw(); });
    a.sub(a.db.collection('sales').where('act', '==', 'agro').onSnapshot(function (q) { sales = []; q.forEach(function (d) { sales.push(d.data()); }); draw(); }, function () {}));
    a.db.collection('expenses').where('act', '==', 'agro').get().then(function (q) { exps = []; q.forEach(function (d) { exps.push(d.data()); }); draw(); }).catch(function () { exps = null; });
    document.getElementById('prP').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; per = b.dataset.p; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('prN'); if (n) n.onclick = function () { S.addSheet({ own: true }); };
    var r = document.getElementById('prR'); if (r) r.onclick = function () { harvest(null); };

    /* Nouvelle récolte : le produit, la quantité, le lieu où elle est rangée et le champ d'où elle vient. Le stock monte, ce n'est pas un achat. */
    function harvest(p0) {
      var L = mine(); if (!L.length) return a.toast('Ajoutez d\'abord un produit de notre production');
      var SITES = (S.SITES || []).filter(function (x) { return x && x !== 'Tous les lieux'; });
      a.sheet('<h2>Nouvelle récolte</h2>' +
        '<label class="field"><span>Produit</span><select class="input" id="hP">' + L.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p0 && p0.id === p.id ? ' selected' : '') + '>' + esc(p.name) + ' (' + esc(S.unitOf(p)) + ')</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>Jour de la récolte</span><input class="input" id="hD" type="date" value="' + day() + '" max="' + day() + '"></label>' +
        '<div class="grid2f"><label class="field"><span>Quantité récoltée</span><input class="input" id="hQ" type="number" inputmode="decimal" min="0" step="any"></label>' +
        '<label class="field"><span>En</span><select class="input" id="hU"></select></label></div>' +
        '<div class="field"><span>Qualité (facultatif)</span><div class="chips" id="hK">' + QUAL.map(function (k) { return '<button type="button" class="chip" data-k="' + k + '">' + k + '</button>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Champ ou parcelle (facultatif)</span><input class="input" id="hC" maxlength="60" list="hCL" placeholder="Ngayen Daour…"><datalist id="hCL">' + champs().map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></label>' +
        (SITES.length > 1 ? '<label class="field"><span>Rangée où ?</span><select class="input" id="hS">' + SITES.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') +
        '<div id="hE" class="small" style="color:var(--rouge)" hidden></div><button class="btn full" id="hGo">Enregistrer la récolte</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, pOf = function () { return L.filter(function (p) { return p.id === $('hP').value; })[0]; };
          /* Les unités proposées : celle du produit, et tonnes ou kilos quand le produit se compte au poids. */
          var lab = function () { var p = pOf(), c = CONV[p.unit] || {}, us = Object.keys(c).length ? Object.keys(c) : [p.unit || 'piece']; $('hU').innerHTML = us.map(function (u) { return '<option value="' + u + '"' + (u === p.unit ? ' selected' : '') + '>' + esc(ULAB[u] || (window.SU_UNITS || {})[u] || u) + '</option>'; }).join(''); }; lab(); $('hP').onchange = lab;
          var qual = ''; $('hK').onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; qual = qual === b.dataset.k ? '' : b.dataset.k; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x.dataset.k === qual); }); };
          $('hGo').onclick = function () {
            var p = pOf(), q0 = parseFloat(String($('hQ').value).replace(',', '.')), u = $('hU').value, c = $('hC').value.trim(), site = $('hS') ? $('hS').value : (SITES[0] || 'Principal'), b = this, dk = $('hD').value || day();
            if (!(q0 > 0)) { $('hE').textContent = 'Écrivez la quantité récoltée.'; $('hE').hidden = false; return; }
            if (dk > day()) { $('hE').textContent = 'Le jour de la récolte ne peut pas être demain.'; $('hE').hidden = false; return; }
            var q = Math.round(q0 * ((CONV[p.unit] || {})[u] || 1) * 1000) / 1000, txt = a.fmt(q0) + ' ' + (ULAB[u] || (window.SU_UNITS || {})[u] || u) + (u !== p.unit ? ' = ' + a.fmt(q) + ' ' + S.unitOf(p) : '');
            b.disabled = true;
            S.applyMove(p.id, site, 'entree', q, PROD + (qual ? ' · ' + qual : '') + (c ? ' · ' + c : '') + (u !== p.unit ? ' · ' + txt : ''), 'recolte:' + dk).then(function (r) {
              keepChamp(c); close(); a.toast('Récolte du ' + dk.split('-').reverse().join('/') + ' enregistrée (' + txt + '). En stock : ' + a.fmt(r.after) + ' ' + S.unitN(p, r.after)); loadMoves();
            }).catch(function (e) { b.disabled = false; $('hE').textContent = 'Refusé (' + (e.code || e.message || 'erreur') + ').'; $('hE').hidden = false; });
          };
        });
    }
    /* Perte : pourri, abîmé, donné. Le stock baisse, avec la raison. */
    function loss(p) {
      var SITES = (S.SITES || []).filter(function (x) { return x && x !== 'Tous les lieux' && S.qtyAt(p, x) > 0; });
      if (!SITES.length) return a.toast('Ce produit n\'a pas de stock');
      var why = 'Pourri ou abîmé';
      a.sheet('<h2>Perte</h2><div class="muted small">' + esc(p.name) + '</div>' +
        '<div class="chips" id="lW">' + ['Pourri ou abîmé', 'Donné', 'Mangé (personnel, famille)', 'Volé', 'Autre'].map(function (w) { return '<button type="button" class="chip' + (w === why ? ' on' : '') + '" data-w="' + w + '">' + w + '</button>'; }).join('') + '</div>' +
        (SITES.length > 1 ? '<label class="field"><span>Lieu</span><select class="input" id="lS">' + SITES.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') +
        '<label class="field"><span>Quantité perdue (' + esc(S.unitOf(p)) + ')</span><input class="input" id="lQ" type="number" inputmode="decimal" min="0" step="any"></label>' +
        '<div id="lE" class="small" style="color:var(--rouge)" hidden></div><button class="btn full" id="lGo">Enregistrer la perte</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          $('lW').onclick = function (e) { var b = e.target.closest('[data-w]'); if (!b) return; why = b.dataset.w; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); };
          $('lGo').onclick = function () {
            var q = parseFloat(String($('lQ').value).replace(',', '.')), site = $('lS') ? $('lS').value : SITES[0], b = this;
            if (!(q > 0)) { $('lE').textContent = 'Écrivez la quantité perdue.'; $('lE').hidden = false; return; }
            b.disabled = true;
            S.applyMove(p.id, site, 'sortie', q, LOSS + ' · ' + why).then(function () { close(); a.toast('Perte enregistrée'); loadMoves(); })
              .catch(function (e) { b.disabled = false; $('lE').textContent = e && e.message === 'NEG' ? 'Il n\'y a pas autant en stock.' : 'Refusé (' + (e.code || e.message || 'erreur') + ').'; $('lE').hidden = false; });
          };
        });
    }
  };
})();
