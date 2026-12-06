/* Gestion SU — module Notre production (demande du propriétaire, 06/12/2026).
   Fruits, légumes et poissons que l'entreprise produit elle-même (papayes, mangues, clémentines, oignons extra…).
   Ils ne s'achètent pas : pas de fournisseur ni de prix d'achat, jamais dans « À commander » (champ `own` du produit).
   « Nouvelle récolte » fait monter le stock (mouvement « Production (récolte, pêche) »), « Perte » le fait baisser (pourri, abîmé, donné).
   Ils se vendent comme les autres produits ; la vente est faite par Saloum Univers Services Groupe, sans TVA (règle de la caisse pour l'agro).
   Les chiffres de la page : récolté, perdu, vendu, frais de production (dépenses notées « Agro ») et bénéfice = ventes − frais. */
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
  function msOf(t) { return t && t.toMillis ? t.toMillis() : typeof t === 'number' ? t : t && t.seconds ? t.seconds * 1000 : 0; }

  window.SU_VIEWS.production = function () {
    var a = A(), esc = a.esc, S = window.SU_STOCK, can = a.S.owner || a.can(['agro', 'comptable']);
    a.shell('production', '<div class="stack"><div class="head"><div><h1>Notre production</h1><div class="muted">Fruits, légumes et poissons que nous produisons nous-mêmes. Vendus par Saloum Univers Services Groupe, sans TVA. L\'argent va toujours dans le compte Saloum Agro.</div></div>' +
      (can ? '<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="prR">Nouvelle récolte</button><button class="btn ghost" id="prN">Nouveau produit de notre production</button></div>' : '') + '</div>' +
      '<div class="chips" id="prP">' + Object.keys(PER).map(function (k) { return '<button type="button" class="chip' + (k === per ? ' on' : '') + '" data-p="' + k + '">' + PER[k] + '</button>'; }).join('') + '</div>' +
      '<div class="grid4" id="prK"></div>' +
      '<div class="card"><div class="card-h"><span>Nos produits</span></div><div class="list" id="prL"><div class="empty">Chargement…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Dernières récoltes et pertes</span></div><div class="list" id="prH"><div class="empty">Chargement…</div></div></div></div>');
    var list = [], moves = [], sales = [], exps = null;
    var mine = function () { return list.filter(function (p) { return p.own || SU_IS_AGRO(p.cat); }); };
    var draw = function () {
      var L = mine(), s0 = start(), ids = {}; L.forEach(function (p) { ids[p.id] = p; });
      var inP = function (m) { return day(new Date(msOf(m.at))) >= s0; };
      var got = {}, lost = {}, sold = {}, money = 0;
      moves.forEach(function (m) { if (!ids[m.productId] || !inP(m)) return; if (String(m.reason || '').indexOf('Production') === 0 && m.delta > 0) got[m.productId] = (got[m.productId] || 0) + m.delta; if (m.type === 'sortie' && String(m.reason || '').indexOf(LOSS) === 0) lost[m.productId] = (lost[m.productId] || 0) - m.delta; });
      sales.forEach(function (x) { if (x.status === 'annulee' || String(x.day || '') < s0) return; money += +x.total || 0; (x.items || []).forEach(function (it) { if (ids[it.pid]) sold[it.pid] = (sold[it.pid] || 0) + (+it.qty || 0); }); });
      var fr = exps ? exps.filter(function (e) { return e.status !== 'annulee' && String(e.date || '') >= s0; }).reduce(function (t, e) { return t + (+e.amount || 0); }, 0) : null;
      var kpi = function (t, v, s) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v">' + v + '</div>' + (s ? '<div class="small muted">' + s + '</div>' : '') + '</div>'; };
      document.getElementById('prK').innerHTML = kpi('Ventes', a.fmt(money) + ' F', 'fruits, légumes, poissons') +
        (fr === null ? '' : kpi('Frais de production', a.fmt(fr) + ' F', 'dépenses « Agro »') + kpi('Bénéfice', a.fmt(money - fr) + ' F', 'ventes − frais')) +
        kpi('Récoltes', Object.keys(got).length + ' produit' + (Object.keys(got).length > 1 ? 's' : ''), PER[per].toLowerCase());
      document.getElementById('prL').innerHTML = L.length ? L.map(function (p) {
        var q = S.qtyAt(p, 'Tous les lieux') || 0, u = function (n) { return a.fmt(Math.round(n * 100) / 100) + ' ' + S.unitN(p, n); };
        return '<div class="item" style="flex-wrap:wrap">' + S.thumb(p) + '<div class="grow"><b>' + esc(p.name) + '</b> <span class="small muted">' + a.fmt(p.price || 0) + ' F / ' + esc(S.unitOf(p)) + '</span>' +
          '<div class="small muted">En stock : <b>' + u(q) + '</b>' + (got[p.id] ? ' · récolté ' + u(got[p.id]) : '') + (sold[p.id] ? ' · vendu ' + u(sold[p.id]) : '') + (lost[p.id] ? ' · perdu ' + u(lost[p.id]) : '') + '</div></div>' +
          (can ? '<button class="btn sm" data-r="' + esc(p.id) + '">Récolte</button><button class="btn sm ghost" data-l="' + esc(p.id) + '">Perte</button><button class="btn sm ghost" data-e="' + esc(p.id) + '">Modifier</button>' : '') + '</div>';
      }).join('') : '<div class="empty">Aucun produit de notre production. ' + (can ? 'Touchez « Nouveau produit de notre production » : papayes, mangues, clémentines, oignons extra…' : '') + '</div>';
      var H = moves.filter(function (m) { return ids[m.productId] && (String(m.reason || '').indexOf('Production') === 0 || (m.type === 'sortie' && String(m.reason || '').indexOf(LOSS) === 0)); }).sort(function (x, y) { return msOf(y.at) - msOf(x.at); }).slice(0, 30);
      document.getElementById('prH').innerHTML = H.length ? H.map(function (m) {
        var p = ids[m.productId], d = new Date(msOf(m.at)), plus = m.delta > 0;
        return '<div class="item"><span class="badge ' + (plus ? '' : 'grey') + '">' + (plus ? 'Récolte' : 'Perte') + '</span><div class="grow"><b>' + esc(m.name || (p && p.name) || '') + '</b> · ' + (plus ? '+' : '') + a.fmt(m.delta) + ' ' + esc(p ? S.unitN(p, m.delta) : '') +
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
        '<label class="field"><span id="hU">Quantité récoltée</span><input class="input" id="hQ" type="number" inputmode="decimal" min="0" step="any"></label>' +
        '<label class="field"><span>Champ ou parcelle (facultatif)</span><input class="input" id="hC" maxlength="60" list="hCL" placeholder="Ngayen Daour…"><datalist id="hCL">' + champs().map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></label>' +
        (SITES.length > 1 ? '<label class="field"><span>Rangée où ?</span><select class="input" id="hS">' + SITES.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') +
        '<div id="hE" class="small" style="color:var(--rouge)" hidden></div><button class="btn full" id="hGo">Enregistrer la récolte</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, pOf = function () { return L.filter(function (p) { return p.id === $('hP').value; })[0]; };
          var lab = function () { $('hU').textContent = 'Quantité récoltée (' + S.unitOf(pOf()) + ')'; }; lab(); $('hP').onchange = lab;
          $('hGo').onclick = function () {
            var p = pOf(), q = parseFloat(String($('hQ').value).replace(',', '.')), c = $('hC').value.trim(), site = $('hS') ? $('hS').value : (SITES[0] || 'Principal'), b = this;
            if (!(q > 0)) { $('hE').textContent = 'Écrivez la quantité récoltée.'; $('hE').hidden = false; return; }
            b.disabled = true;
            S.applyMove(p.id, site, 'entree', q, PROD + (c ? ' · ' + c : '')).then(function (r) {
              keepChamp(c); close(); a.toast('Récolte enregistrée : ' + a.fmt(r.after) + ' ' + S.unitN(p, r.after) + ' en stock'); loadMoves();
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
        '<div class="chips" id="lW">' + ['Pourri ou abîmé', 'Donné', 'Autre'].map(function (w) { return '<button type="button" class="chip' + (w === why ? ' on' : '') + '" data-w="' + w + '">' + w + '</button>'; }).join('') + '</div>' +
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
