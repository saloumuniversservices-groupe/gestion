/* Gestion SU — module Notre production (demande du propriétaire, 06/12/2026).
   Fruits, légumes et poissons que l'entreprise produit elle-même (papayes, mangues, clémentines, oignons extra…).
   Ils ne s'achètent pas : pas de fournisseur ni de prix d'achat, jamais dans « À commander » (champ `own` du produit).
   « Nouvelle récolte » fait monter le stock (mouvement « Production (récolte, pêche) »), « Perte » le fait baisser (pourri, abîmé, donné).
   Ils se vendent comme les autres produits ; la vente est faite par Saloum Univers Services Groupe, sans TVA (règle de la caisse pour l'agro).
   « Stockage » (demande du propriétaire, 15/12/2026, v817) : ce qui est récolté mais pas encore prêt à vendre reste à part, hors du stock en vente,
   jusqu'à « Mettre en vente » (collection `cultures`, kind 'stockage').
   Les chiffres de la page : récolté, perdu, vendu, frais de production (dépenses notées « Saloum Agro ») et bénéfice = ventes − frais. */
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
    a.shell('production', '<div class="stack"><div class="head"><div><h1>Notre production</h1><div class="muted">Fruits, légumes, céréales, plants de pépinière et poissons que nous produisons nous-mêmes. Vendus par Saloum Univers Services Groupe, sans TVA. L\'argent va toujours dans le compte Saloum Agro. Champs en récolte continue : chaque vente note toute seule la récolte du jour (ce qui manquait en stock) ; « Nouvelle récolte » sert pour une récolte pesée.</div></div>' +
      (can ? '<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="prR">Nouvelle récolte</button><button class="btn ghost" id="prW">Mettre en stockage</button><button class="btn ghost" id="prN">Nouveau produit de notre production</button></div>' : '') + '</div>' +
      '<div class="chips" id="prP">' + Object.keys(PER).map(function (k) { return '<button type="button" class="chip' + (k === per ? ' on' : '') + '" data-p="' + k + '">' + PER[k] + '</button>'; }).join('') + '</div>' +
      '<div class="grid4" id="prK"></div>' +
      '<div class="card"><button type="button" class="card-h pr-hvh" id="prTh" style="width:100%;background:none;border:0;border-bottom:1px solid var(--trait2);cursor:pointer;text-align:left;font:inherit"><span>Les récoltes</span><span class="small muted" id="prTn"></span></button><div class="list" id="prT"><div class="empty">Chargement…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Stockage : récolté, pas encore prêt à vendre</span></div><div class="list" id="prS"><div class="empty">Chargement…</div></div></div>' +
      '' + ((window.SU_VENDEUSES || []).length ? '<div class="card"><div class="card-h"><span>Vendeuses de la maison</span><span class="small muted">10 % de leurs ventes de papaya, pour elles deux</span></div><div class="list" id="prV"><div class="empty">Chargement…</div></div></div>' : '') + '<div class="card"><div class="card-h"><span>Nos produits</span></div><div class="list" id="prL"><div class="empty">Chargement…</div></div></div>' +
      '<div class="card"><div class="card-h"><span>Dernières récoltes et pertes</span></div><div class="list" id="prH"><div class="empty">Chargement…</div></div></div></div>');
    var list = [], moves0 = [], moves = [], sales = [], exps = null, store = null, serr = '', mvOK = false, LT = null, hvO = false, HVN = {}, slOK = false, exOK = false;
    /* Le logiciel ne « clignote » plus (le propriétaire, 19/12/2026 : « le logiciel arrête de rafraîchir ») : chaque changement d'un produit, d'une vente ou du stockage, n'importe où dans l'entreprise,
       redessinait toute la page (photos rechargées, page qui saute). Maintenant une case n'est réécrite que si ce qu'elle montre a vraiment changé (put), et plusieurs changements rapprochés ne font qu'un dessin (draw attend 150 ms). */
    var put = function (id, h) { var e = document.getElementById(id); if (e && e.__h !== h) { e.__h = h; e.innerHTML = h; } }, OUT = {};
    ['prS', 'prT', 'prK', 'prL', 'prH', 'prV'].forEach(function (id) { Object.defineProperty(OUT, id, { set: function (h) { put(id, h); } }); });
    var r3 = function (n) { return Math.round((+n || 0) * 1000) / 1000; }, frD = function (k) { return String(k || '').split('-').reverse().join('/'); };
    /* Stockage : ce qui n'est pas passé en vente compte aussi comme récolté (le jour de la récolte), et ce qui s'y est perdu comme perte.
       Ce qui est mis en vente est déjà un vrai mouvement « Production » : rien n'est compté deux fois. */
    var stMoves = function () {
      var o = []; (store || []).forEach(function (x) {
        var out = 0; (x.outs || []).forEach(function (m) { if (m.k !== 'perte') out += +m.q || 0; else o.push({ productId: x.pid, name: x.name, site: x.site, type: 'sortie', delta: -r3(m.q), reason: LOSS + ' · ' + (m.why || '') + ' · au stockage', at: m.at, byName: m.by }); });
        var q = r3((+x.q || 0) - out); if (q > 0) o.push({ productId: x.pid, name: x.name, site: x.site, type: 'entree', delta: q, reason: PROD + ' · en stockage' + (x.qual ? ' · ' + x.qual : '') + (x.champ ? ' · ' + x.champ : ''), doc: 'recolte:' + x.day, at: x.at, byName: x.byName });
      }); return o;
    };
    var mine = function () { return list.filter(function (p) { return p.own || SU_IS_AGRO(p.cat); }); };
    var dT = 0, draw = function () { clearTimeout(dT); dT = setTimeout(draw0, 150); };
    var draw0 = function () {
      if (!document.getElementById('prT')) return; /* page déjà quittée */
      var L = mine(), s0 = start(), ids = {}, kept = {}; L.forEach(function (p) { ids[p.id] = p; }); moves = moves0.concat(stMoves()); var MF = (S.harvFix ? S.harvFix(moves0) : moves0).concat(stMoves()); /* récoltes : une sortie « erreur » annule la récolte notée avant elle (v917) */
      var W = (store || []).filter(function (x) { return x.left > 0; }).sort(function (x, y) { return (x.ready || '9').localeCompare(y.ready || '9') || String(x.day).localeCompare(String(y.day)); });
      W.forEach(function (x) { kept[x.pid] = r3((kept[x.pid] || 0) + x.left); });
      OUT.prS = store === null ? '<div class="empty">' + (serr || 'Chargement…') + '</div>' : W.length ? W.map(function (x) {
        var p = ids[x.pid] || { unit: x.unit }, t = day(), ok = x.ready && x.ready <= t, n = Math.round((new Date(t) - new Date(x.day)) / 864e5);
        return '<div class="item" style="flex-wrap:wrap"><div class="grow"><b>' + esc(x.name || '') + '</b> · ' + a.qty(x.left) + ' ' + esc(S.unitN(p, x.left)) + S.kgTxt(p, x.left) + ' <span class="badge ' + (ok ? '' : 'grey') + '">' + (ok ? 'Prêt à vendre' : 'Pas encore prêt') + '</span>' +
          '<div class="small muted">Récolté le ' + frD(x.day) + (n > 0 ? ' (' + n + ' jour' + (n > 1 ? 's' : '') + ')' : '') + (x.ready ? ' · prêt vers le ' + frD(x.ready) : '') + ' · ' + esc([x.site, x.place, x.champ, x.qual].filter(Boolean).join(' · ')) + (x.left < x.q ? ' · au départ ' + a.qty(x.q) : '') + (x.note ? ' · ' + esc(x.note) : '') + '</div></div>' +
          (can ? '<button class="btn sm" data-v="' + esc(x.id) + '">Mettre en vente</button><button class="btn sm ghost" data-x="' + esc(x.id) + '">Perte</button>' : '') + '</div>';
      }).join('') : '<div class="empty">Rien en stockage. ' + (can ? 'Touchez « Mettre en stockage » pour garder une récolte qui n\'est pas encore prête à vendre.' : '') + '</div>';
      document.querySelectorAll('#prS [data-v],#prS [data-x]').forEach(function (b) { b.onclick = function () { var x = W.filter(function (y) { return y.id === (b.dataset.v || b.dataset.x); })[0]; if (x) outSheet(x, b.dataset.v ? 'vente' : 'perte', ids[x.pid] || { unit: x.unit }); }; });
      /* Récolté depuis le début (19/12/2026) : chaque culture, ses champs, et ce qui est en stock aujourd'hui. */
      /* Le détail des récoltes et des chargements s'affiche seulement ici (le propriétaire, 19/12/2026 : « ces détails peuvent s'afficher seulement dans Notre production », v913) :
         récolté depuis le début par champ, en stock, sur les chargements en cours, vendu par les chargements, et « Remettre le stock juste » s'il reste des chargements d'avant. */
      var HV = S.harvOf(moves0, store), lt = function (id) { return (LT && LT[id]) || {}; }; HVN = HV;
      var hl = L.filter(function (p) { return (HV[p.id] && HV[p.id].q > 0) || lt(p.id).road || lt(p.id).sold; }).sort(function (x, y) { return ((HV[y.id] || {}).q || 0) - ((HV[x.id] || {}).q || 0); });
      var hvU = function (p, n) { return a.fmt(Math.round((+n || 0) * 1000) / 1000) + ' ' + S.unitN(p, n) + S.kgTxt(p, n); }, hvL = !mvOK || (store === null && !serr);
      put('prTn', hvL ? '' : hl.length ? (hvO ? 'Cacher ⌃' : hl.length + ' culture' + (hl.length > 1 ? 's' : '') + ' · Voir ›') : '');
      OUT.prT = hvL ? '<div class="empty">Chargement…</div>' : !hl.length ? '<div class="empty">Aucune récolte notée pour le moment.</div>' : !hvO ? '' : hl.map(function (p) {
        var t = lt(p.id), r = HV[p.id] || {};
        return '<div class="item" data-hv="' + esc(p.id) + '" style="cursor:pointer"><div class="grow"><b>' + esc(p.name) + '</b><div class="small muted">Récolté depuis le début : ' + hvU(p, r.q) + ' · en stock : ' + hvU(p, S.qtyAt(p, 'Tous les lieux') || 0) + (t.road ? ' · sur les chargements : ' + hvU(p, t.road) : '') + '</div></div><span class="muted" style="font-size:20px">›</span></div>';
      }).join('');
      document.getElementById('prTh').onclick = function () { hvO = !hvO; draw0(); };
      document.querySelectorAll('#prT [data-hv]').forEach(function (b) { b.onclick = function () { hvSheet(b.dataset.hv); }; });
      var inP = function (m) { return dayOf(m) >= s0; };
      var got = {}, lost = {}, sold = {}, money = 0;
      MF.forEach(function (m) { if (!ids[m.productId] || !inP(m)) return; if (String(m.reason || '').indexOf('Production') === 0 && m.delta > 0) got[m.productId] = (got[m.productId] || 0) + m.delta; if (m.type === 'sortie' && String(m.reason || '').indexOf(LOSS) === 0) lost[m.productId] = (lost[m.productId] || 0) - m.delta; });
      sales.forEach(function (x) { if (x.status === 'annulee' || String(x.day || '') < s0) return; money += +x.total || 0; (x.items || []).forEach(function (it) { if (ids[it.pid]) sold[it.pid] = (sold[it.pid] || 0) + (+it.qty || 0); }); });
      var fr = exps ? exps.filter(function (e) { return e.status !== 'annulee' && String(e.date || '') >= s0; }).reduce(function (t, e) { return t + (+e.amount || 0); }, 0) : null;
      var kpi = function (t, v, s) { return '<div class="card kpi"><div class="t">' + t + '</div><div class="v">' + v + '</div>' + (s ? '<div class="small muted">' + s + '</div>' : '') + '</div>'; };
      /* Les 4 cases attendent que tout soit lu (le propriétaire, 19/12/2026, vidéo : « pourquoi il affiche cette carte 4 t avant qu'il affiche normalement », v928) :
         avant, « Récolté » montrait d'abord seulement le maïs du stockage (4 t), puis 21 t quand les récoltes arrivaient, et « Frais » et « Bénéfice » venaient après.
         Maintenant les mêmes 4 cases, à la même place, disent « … » jusqu'à ce que les ventes, les dépenses, les récoltes et le stockage soient tous lus. */
      var KR = slOK && exOK && mvOK && (store !== null || !!serr);
      if (!KR) {
        OUT.prK = ['Ventes', 'Frais de production', 'Bénéfice', 'Récolté'].map(function (t) { return kpi(t, '…', 'Chargement…'); }).join('');
        document.querySelectorAll('#prK .kpi').forEach(function (k) { k.onclick = function () {}; });
      } else
      OUT.prK = kpi('Ventes', a.fmt(money) + ' F', 'fruits, légumes, céréales, poissons') +
        (fr === null ? '' : kpi('Frais de production', a.fmt(fr) + ' F', 'dépenses Saloum Agro') + kpi('Bénéfice', a.fmt(money - fr) + ' F', 'ventes − frais')) +
        (function () { /* Le poids récolté, en kilos ou en tonnes (les produits comptés autrement sont dits à part). */
          var kg = 0, other = 0; Object.keys(got).forEach(function (id) { var u = (ids[id] || {}).unit; if (u === 'kg') kg += got[id]; else if (u === 'tonne') kg += got[id] * 1000; else if (S.sacKg(ids[id])) kg += got[id] * S.sacKg(ids[id]); else other++; });
          return kpi('Récolté', kg >= 1000 ? a.qty(Math.round(kg / 10) / 100) + ' t' : a.fmt(Math.round(kg)) + ' kg', PER[per].toLowerCase() + (other ? ' · + ' + other + ' produit' + (other > 1 ? 's comptés' : ' compté') + ' autrement' : ''));
        })();
      /* Chaque case du haut a son propre détail (le propriétaire, 19/12/2026, photo : « Récolté » ouvrait le détail général, qui montrait seulement le maïs du stockage, v915). */
      var SL = sales.filter(function (x) { return x.status !== 'annulee' && String(x.day || '') >= s0; }), EL = exps ? exps.filter(function (e) { return e.status !== 'annulee' && String(e.date || '') >= s0; }) : [];
      if (KR) document.querySelectorAll('#prK .kpi').forEach(function (k) {
        var t = (k.querySelector('.t') || {}).textContent || '';
        k.onclick = t === 'Ventes' ? function () { kVentes(SL, money); } : t === 'Frais de production' ? function () { if (window.SU_PURCH && window.SU_PURCH.expShow) window.SU_PURCH.expShow('Frais de production · ' + PER[per].toLowerCase(), EL); } : t === 'Bénéfice' ? function () { kBenef(money, fr || 0, SL.length, EL, SL); } : t === 'Récolté' ? function () { kRecolte(L, ids, MF.filter(function (m) { return ids[m.productId] && inP(m) && String(m.reason || '').indexOf('Production') === 0 && m.delta > 0; })); } : k.onclick;
      });
      /* Vendeuses de la maison (le propriétaire, 19/12/2026 : 10 % de leurs ventes de papaya, « seulement sur leurs ventes ») : pour la période, les ventes où l'on a dit
         « vendu par … » (sales.vendeuse) et leur commission, qu'elles ont gardée sur l'argent (dépense « Commission vendeur »). Une ligne touchée montre ses ventes. */
      var VL = window.SU_VENDEUSES || [], VS = function (v) { return SL.filter(function (x) { return x.vendeuse && x.vendeuse.id === v.id; }); };
      if (VL.length) OUT.prV = VL.map(function (v) {
        var E = VS(v), c = E.reduce(function (t, x) { return t + (+x.vendeuse.com || 0); }, 0), bs = E.reduce(function (t, x) { return t + (+x.vendeuse.base || 0); }, 0);
        return '<div class="item" data-vd="' + esc(v.id) + '" style="cursor:pointer"><div class="grow"><b>' + esc(v.name) + '</b><div class="small muted">' + (E.length ? E.length + ' vente' + (E.length > 1 ? 's' : '') + ' · papaya vendue ' + a.fmt(bs) + ' F · ' + PER[per].toLowerCase() : 'Pas de vente notée à leur nom · ' + PER[per].toLowerCase()) + '</div></div><div style="text-align:right"><b>' + a.fmt(c) + ' F</b><div class="small muted">commission</div></div><span class="muted" style="font-size:20px">›</span></div>';
      }).join('');
      document.querySelectorAll('#prV [data-vd]').forEach(function (b) { b.onclick = function () {
        var v = VL.filter(function (x) { return x.id === b.dataset.vd; })[0]; if (!v) return; var E = VS(v).sort(function (x, y) { return String(y.day || '').localeCompare(String(x.day || '')) || msOf(y.at) - msOf(x.at); }), c = E.reduce(function (t, x) { return t + (+x.vendeuse.com || 0); }, 0);
        a.sheet(kTop(v.name + ' · commission', a.fmt(c) + ' F', v.rate + ' % de la papaya qu\'elles ont vendue (' + esc(v.full || v.name) + ', quelle que soit celle qui a vendu), gardée sur l\'argent de leurs ventes') + '<div class="list">' + (E.length ? E.map(function (x) {
          return '<div class="item" data-vs="' + esc(x.id) + '" style="cursor:pointer"><div class="grow"><b>' + esc(x.no || '') + '</b> · ' + frD(x.day) + '<div class="small muted">' + esc(((x.client || {}).name) || 'Client au comptoir') + ' · facture ' + a.fmt(x.total) + ' F · papaya ' + a.fmt(x.vendeuse.base) + ' F</div></div><b>' + a.fmt(x.vendeuse.com) + ' F</b></div>';
        }).join('') : '<div class="empty">Aucune vente notée à leur nom pour cette période. À la caisse, « Vendu par » › « Awa et Fatima » ; sur WhatsApp, écrivez « vendu par Awa » ou « vendu par Fatima ».</div>') + '</div>', function (el) {
          el.onclick = function (e) { var r = e.target.closest('[data-vs]'); if (!r) return; var s = E.filter(function (x) { return x.id === r.dataset.vs; })[0]; if (s && window.SU_FIND && window.SU_FIND.saleSheet) window.SU_FIND.saleSheet(s); };
        });
      }; });
      OUT.prL = L.length ? L.map(function (p) {
        var q = S.qtyAt(p, 'Tous les lieux') || 0, u = function (n) { return a.fmt(Math.round(n * 100) / 100) + ' ' + S.unitN(p, n) + S.kgTxt(p, n); };
        return '<div class="item" style="flex-wrap:wrap">' + S.thumb(p) + '<div class="grow"><b>' + esc(p.name) + '</b> <span class="small muted">' + a.fmt(p.price || 0) + ' F / ' + esc(S.unitOf(p)) + '</span>' +
          '<div class="small muted">En stock : <b>' + u(q) + '</b>' + (kept[p.id] ? ' · en stockage ' + u(kept[p.id]) : '') + (got[p.id] ? ' · récolté ' + u(got[p.id]) : '') + (sold[p.id] ? ' · vendu ' + u(sold[p.id]) : '') + (lost[p.id] ? ' · perdu ' + u(lost[p.id]) : '') + '</div></div>' +
          (can ? '<button class="btn sm" data-r="' + esc(p.id) + '">Récolte</button><button class="btn sm ghost" data-l="' + esc(p.id) + '">Perte</button><button class="btn sm ghost" data-e="' + esc(p.id) + '">Modifier</button>' : '') + '</div>';
      }).join('') : '<div class="empty">Aucun produit de notre production. ' + (can ? 'Touchez « Nouveau produit de notre production » : papayes, mangues, clémentines, oignons extra, plants de pépinière…' : '') + '</div>';
      var H = moves.filter(function (m) { return ids[m.productId] && (String(m.reason || '').indexOf('Production') === 0 || (m.type === 'sortie' && String(m.reason || '').indexOf(LOSS) === 0)); }).sort(function (x, y) { return dayOf(y).localeCompare(dayOf(x)) || msOf(y.at) - msOf(x.at); }).slice(0, 60);
      /* Récoltes par jour : un titre par jour, avec le total récolté de chaque produit ce jour-là. */
      var lastD = '', tot = {}; H.forEach(function (m) { if (m.delta > 0) { var k = dayOf(m) + '|' + m.productId; tot[k] = (tot[k] || 0) + m.delta; } });
      OUT.prH = H.length ? H.map(function (m) {
        var p = ids[m.productId], d = new Date(msOf(m.at)), plus = m.delta > 0, dk = dayOf(m), head = '';
        if (dk !== lastD) { lastD = dk; var sums = Object.keys(tot).filter(function (k) { return k.indexOf(dk + '|') === 0; }).map(function (k) { var pp = ids[k.split('|')[1]]; return pp ? esc(pp.name) + ' ' + a.fmt(Math.round(tot[k] * 1000) / 1000) + ' ' + esc(S.unitN(pp, tot[k])) + S.kgTxt(pp, tot[k]) : ''; }).filter(Boolean).join(' · ');
          head = '<div class="card-h" style="background:var(--vert-clair, #eef8f1)"><b>' + esc(a.cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(dk + 'T12:00:00Z')))) + '</b>' + (sums ? '<span class="small">Récolté : ' + sums + '</span>' : '') + '</div>'; }
        return head + '<div class="item"><span class="badge ' + (plus ? '' : 'grey') + '">' + (plus ? 'Récolte' : 'Perte') + '</span><div class="grow"><b>' + esc(m.name || (p && p.name) || '') + '</b> · ' + (plus ? '+' : '') + a.fmt(m.delta) + ' ' + esc(p ? S.unitN(p, m.delta) : '') + (p ? S.kgTxt(p, m.delta) : '') +
          '<div class="small muted">' + esc(new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(d)) + ' · ' + esc(m.site || '') + ' · ' + esc(String(m.reason || '').replace(/^[^·]*·?\s*/, '') || (plus ? 'récolte' : 'perte')) + ' · ' + esc(m.byName || '') + '</div></div></div>';
      }).join('') : '<div class="empty">Aucune récolte notée pour le moment.</div>';
      document.querySelectorAll('#prL [data-r]').forEach(function (b) { b.onclick = function () { harvest(ids[b.dataset.r]); }; });
      document.querySelectorAll('#prL [data-l]').forEach(function (b) { b.onclick = function () { loss(ids[b.dataset.l]); }; });
      document.querySelectorAll('#prL [data-e]').forEach(function (b) { b.onclick = function () { var p = ids[b.dataset.e]; S.editSheet(p.own ? p : Object.assign({}, p, { own: true })); }; });
    };
    /* Le détail d'une culture, dans une fenêtre (le propriétaire, 19/12/2026 : « une carte qui s'appelle Les récoltes ; une fois touchée, elle affiche les lignes ; chaque ligne touchée donne ses détails », v914). */
    var hvSheet = function (pid) {
      var p = mine().filter(function (x) { return x.id === pid; })[0]; if (!p) return;
      var t = (LT && LT[pid]) || {};
      a.sheet('<h2>' + esc(p.name) + '</h2><div class="muted small">Récoltes, stock et chargements</div><div class="list">' +
        S.harvBlock(p, HVN[pid], [['En stock aujourd\'hui', S.qtyAt(p, 'Tous les lieux') || 0], t.road ? ['Sur les chargements en cours (pas encore vendus)', t.road] : null, t.sold ? ['Vendu par les chargements', t.sold] : null]) +
        (t.old && can && window.SU_LOTSYNC ? '<div class="item"><button type="button" class="btn sm ghost" id="hvS">Remettre le stock juste (magasin et vendeurs)</button></div>' : '') + '</div>', function (el, close) {
        var b = el.querySelector('#hvS'); if (b) b.onclick = function () { close(); window.SU_LOTSYNC(pid); };
      });
    };
    var kTop = function (t, v, sub) { return '<h2>' + esc(t) + '</h2><div class="small muted" style="margin:-6px 0 8px">' + esc(PER[per]) + '</div><div class="card kpi"><div class="t">' + esc(t) + '</div><div class="v">' + v + '</div>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div>'; };
    /* Ventes de la période : chaque facture, la plus récente en haut ; toucher une facture l'ouvre. */
    var kVentes = function (SL, money) {
      var L2 = SL.slice().sort(function (x, y) { return String(y.day || '').localeCompare(String(x.day || '')) || (msOf(y.at) - msOf(x.at)); });
      a.sheet(kTop('Ventes', a.fmt(money) + ' F', L2.length + ' facture' + (L2.length > 1 ? 's' : '')) + (L2.length ? '<div class="card list" style="margin-top:10px">' + L2.map(function (x) {
        return '<div class="item" data-s="' + esc(x.id) + '" style="cursor:pointer"><div class="grow"><b>' + esc(x.no || 'Facture') + '</b> · ' + esc(frD(x.day)) + '<div class="small muted">' + esc(x.clientName || 'Client au comptoir') + ' · ' + esc((x.items || []).map(function (it) { return a.qty(+it.qty || 0) + ' ' + (it.name || ''); }).join(', ')) + '</div></div><b>' + a.fmt(+x.total || 0) + ' F</b></div>';
      }).join('') + '</div>' : '<div class="note" style="margin-top:10px">Aucune vente sur cette période.</div>'), function (el) {
        el.onclick = function (e) { var t = e.target.closest('[data-s]'); if (!t) return; var x = SL.filter(function (y) { return y.id === t.dataset.s; })[0]; if (x && window.SU_FIND && window.SU_FIND.saleSheet) window.SU_FIND.saleSheet(x); };
      });
    };
    /* Bénéfice : ventes − frais, avec les frais par catégorie. */
    var kBenef = function (money, fr, n, EL, SL0) {
      var by = {}; EL.forEach(function (e) { var c = e.cat || 'Autres'; by[c] = (by[c] || 0) + (+e.amount || 0); });
      a.sheet(kTop('Bénéfice', a.fmt(money - fr) + ' F', 'ventes − frais de production') + '<div class="card list" style="margin-top:10px">' +
        '<div class="item" data-fv="1" style="cursor:pointer"><div class="grow">Ventes (' + n + ' facture' + (n > 1 ? 's' : '') + ')</div><b>' + a.fmt(money) + ' F</b><span class="muted">›</span></div>' +
        Object.keys(by).sort(function (x, y) { return by[y] - by[x]; }).map(function (c) { return '<div class="item" data-fc="' + esc(c) + '" style="cursor:pointer"><div class="grow small">Frais : ' + esc(c) + '</div><span>− ' + a.fmt(by[c]) + ' F</span><span class="muted">›</span></div>'; }).join('') +
        '<div class="item"><div class="grow">Total des frais</div><span>− ' + a.fmt(fr) + ' F</span></div>' +
        '<div class="item"><div class="grow"><b>Bénéfice</b><div class="small muted">' + a.fmt(money) + ' − ' + a.fmt(fr) + '</div></div><b style="color:var(' + (money - fr < 0 ? '--rouge' : '--vert') + ')">' + a.fmt(money - fr) + ' F</b></div></div>', function (el) {
        el.onclick = function (e) { var t = e.target.closest('[data-fc],[data-fv]'); if (!t) return; if (t.dataset.fv) return kVentes(SL0, money); var c = t.dataset.fc; if (window.SU_PURCH && window.SU_PURCH.expShow) window.SU_PURCH.expShow('Frais : ' + c + ' · ' + PER[per].toLowerCase(), EL.filter(function (x) { return (x.cat || 'Autres') === c; })); };
      });
    };
    /* Récolté : une ligne par culture ; toucher une culture montre ses récoltes de la période (le propriétaire, 19/12/2026 : « on doit toucher une ligne pour voir ses détails, pas afficher tout d'un coup », v916). */
    var kRecolte = function (L, ids, M) {
      var tot = {}, nb = {}, kg = 0; M.forEach(function (m) { tot[m.productId] = (tot[m.productId] || 0) + m.delta; nb[m.productId] = (nb[m.productId] || 0) + 1; });
      var u = function (p, n) { return a.fmt(Math.round(n * 1000) / 1000) + ' ' + S.unitN(p, n) + S.kgTxt(p, n); };
      var kgOf = function (p, n) { return p.unit === 'kg' ? n : p.unit === 'tonne' ? n * 1000 : S.sacKg(p) ? n * S.sacKg(p) : 0; };
      Object.keys(tot).forEach(function (id) { kg += kgOf(ids[id] || {}, tot[id]); });
      var why = function (m) { var r = String(m.reason || '').split(' · ').slice(1).filter(function (w) { return !/^\d/.test(w); }); return r.join(' · '); };
      var one = function (id) {
        var p = ids[id] || {}, M2 = M.filter(function (m) { return m.productId === id; }).sort(function (x, y) { return dayOf(y).localeCompare(dayOf(x)) || (msOf(y.at) - msOf(x.at)); });
        a.sheet(kTop(p.name || 'Culture', u(p, tot[id] || 0), M2.length + ' récolte' + (M2.length > 1 ? 's' : '') + ' notée' + (M2.length > 1 ? 's' : '')) +
          (kgOf(p, 1) ? '' : '<div class="note" style="margin-top:10px">Le poids d\'un sac n\'est pas écrit sur la fiche : ces sacs ne comptent pas dans les tonnes.</div>') +
          '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Chaque récolte</span></div>' + M2.map(function (m) { return '<div class="item"><div class="grow">' + esc(frD(dayOf(m))) + '<div class="small muted">' + esc(why(m) || 'sans précision') + (m.site ? ' · ' + esc(m.site) : '') + (m.byName ? ' · noté par ' + esc(m.byName) : '') + '</div></div><b>' + u(p, m.delta) + '</b></div>'; }).join('') + '</div>', function () {});
      };
      a.sheet(kTop('Récolté', kg >= 1000 ? a.qty(Math.round(kg / 10) / 100) + ' t' : a.fmt(Math.round(kg)) + ' kg', Object.keys(tot).length + ' culture' + (Object.keys(tot).length > 1 ? 's' : '')) +
        (M.length ? '<div class="card list" style="margin-top:10px"><div class="card-h"><span>Par culture</span><span class="small muted">touchez une culture</span></div>' + Object.keys(tot).sort(function (x, y) { return kgOf(ids[y] || {}, tot[y]) - kgOf(ids[x] || {}, tot[x]); }).map(function (id) { var p = ids[id] || {}; return '<div class="item" data-rc="' + esc(id) + '" style="cursor:pointer"><div class="grow"><b>' + esc(p.name || '') + '</b><div class="small muted">' + nb[id] + ' récolte' + (nb[id] > 1 ? 's' : '') + (kgOf(p, tot[id]) ? '' : ' · poids d\'un sac pas écrit : pas compté dans les tonnes') + '</div></div><b>' + u(p, tot[id]) + '</b><span class="muted">›</span></div>'; }).join('') + '</div>'
          : '<div class="note" style="margin-top:10px">Aucune récolte notée sur cette période.</div>'), function (el) {
        el.onclick = function (e) { var t = e.target.closest('[data-rc]'); if (t) one(t.dataset.rc); };
      });
    };
    var loadMoves = function () {
      var ids = mine().map(function (p) { return p.id; }), out = [], ch = [];
      for (var i = 0; i < ids.length; i += 10) ch.push(ids.slice(i, i + 10));
      Promise.all(ch.map(function (c) { return a.db.collection('stockMoves').where('productId', 'in', c).get().then(function (q) { q.forEach(function (d) { out.push(d.data()); }); }).catch(function () {}); }))
        .then(function () { moves0 = out; mvOK = true; draw(); });
    };
    S.watchProducts(function (l) { if (!l) return; var had = mine().map(function (p) { return p.id + ':' + p.qty; }).join(); list = l; if (mine().map(function (p) { return p.id + ':' + p.qty; }).join() !== had) loadMoves(); draw(); });
    a.sub(a.db.collection('sales').where('act', '==', 'agro').onSnapshot(function (q) { sales = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; sales.push(x); }); slOK = true; draw(); }, function () { slOK = true; draw(); }));
    if (S.lotsMap) S.lotsMap(function (m) { LT = m || {}; draw(); });
    a.db.collection('expenses').where('act', '==', 'agro').get().then(function (q) { exps = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; exps.push(x); }); exOK = true; draw(); }).catch(function () { exps = null; exOK = true; draw(); });
    a.sub(a.db.collection('cultures').where('kind', '==', 'stockage').onSnapshot(function (q) { store = []; q.forEach(function (d) { var x = d.data(); x.id = d.id; store.push(x); }); draw(); }, function (e) { serr = 'Le stockage ne peut pas être lu (' + esc(e.code || 'erreur') + ').'; draw(); }));
    document.getElementById('prP').onclick = function (e) { var b = e.target.closest('[data-p]'); if (!b) return; per = b.dataset.p; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); draw(); };
    var n = document.getElementById('prN'); if (n) n.onclick = function () { S.addSheet({ own: true }); };
    var r = document.getElementById('prR'); if (r) r.onclick = function () { harvest(null); };
    var w = document.getElementById('prW'); if (w) w.onclick = function () { harvest(null, true); };

    /* Nouvelle récolte : le produit, la quantité, le lieu où elle est rangée et le champ d'où elle vient. Le stock monte, ce n'est pas un achat. */
    /* Sortir du stockage : en vente (le stock monte, avec le vrai jour de la récolte) ou perte. Le reste du stockage est relu juste avant : jamais plus que ce qu'il y a. */
    function takeOut(x, o) {
      var ref = a.db.collection('cultures').doc(x.id);
      return a.db.runTransaction(function (tx) { return tx.get(ref).then(function (d) {
        var v = d.exists ? d.data() : null, left = v ? r3(v.left - o.q) : -1; if (left < 0) throw new Error('NEG');
        tx.update(ref, { left: left, status: left > 0 ? 'attente' : 'fini', outs: (v.outs || []).concat([o]) });
      }); });
    }
    function putBack(x, o) {
      var ref = a.db.collection('cultures').doc(x.id);
      return a.db.runTransaction(function (tx) { return tx.get(ref).then(function (d) { var v = d.data(); tx.update(ref, { left: r3(v.left + o.q), status: 'attente', outs: (v.outs || []).filter(function (m) { return m.id !== o.id; }) }); }); });
    }
    function outSheet(x, k, p) {
      var sale = k === 'vente', why = 'Pourri ou abîmé', SITES = (S.SITES || []).filter(function (s) { return s && s !== 'Tous les lieux'; }); if (x.site && SITES.indexOf(x.site) < 0) SITES.unshift(x.site);
      a.sheet('<h2>' + (sale ? 'Mettre en vente' : 'Perte au stockage') + '</h2><div class="muted small">' + esc(x.name) + ' · en stockage : ' + a.qty(x.left) + ' ' + esc(S.unitN(p, x.left)) + '</div>' +
        (sale ? '' : '<div class="chips" data-liste="1" id="oW">' + ['Pourri ou abîmé', 'Donné', 'Mangé (personnel, famille)', 'Volé', 'Autre', 'Erreur de saisie'].map(function (w) { return '<button type="button" class="chip' + (w === why ? ' on' : '') + '" data-w="' + w + '">' + w + '</button>'; }).join('') + '</div>') +
        '<label class="field"><span>Quantité (' + esc(S.unitOf(p)) + ')</span><input class="input" id="oQ" type="number" inputmode="decimal" min="0" step="any" value="' + (sale ? x.left : '') + '"></label>' +
        (sale && SITES.length > 1 ? '<label class="field"><span>Vendu depuis</span><select class="input" id="oS">' + SITES.map(function (s) { return '<option' + (s === x.site ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>' : '') +
        '<div id="oE" class="small" style="color:var(--rouge)" hidden></div><button class="btn full" id="oGo">' + (sale ? 'Mettre en vente' : 'Enregistrer la perte') + '</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, bad = function (t) { $('oE').textContent = t; $('oE').hidden = false; };
          if (!sale) $('oW').onclick = function (e) { var b = e.target.closest('[data-w]'); if (!b) return; why = b.dataset.w; [].forEach.call(this.children, function (c) { c.classList.toggle('on', c === b); }); };
          $('oGo').onclick = function () {
            var q = r3(String($('oQ').value).replace(',', '.')), b = this, site = $('oS') ? $('oS').value : x.site;
            if (!(q > 0)) return bad('Écrivez la quantité.'); if (q > x.left) return bad('Il n\'y a que ' + a.qty(x.left) + ' ' + S.unitN(p, x.left) + ' en stockage.');
            var o = { id: Date.now().toString(36), k: sale ? 'vente' : why === 'Erreur de saisie' ? 'erreur' : 'perte', q: q, at: Date.now(), by: a.myName(), site: site || '' }; if (!sale) o.why = why;
            b.disabled = true;
            takeOut(x, o).then(function () {
              if (!sale) { a.log('stock', a.myName() + ' : stockage −' + a.qty(q) + ' « ' + x.name + ' » (' + why + ')'); return; }
              return S.applyMove(x.pid, site, 'entree', q, PROD + (x.qual ? ' · ' + x.qual : '') + (x.champ ? ' · ' + x.champ : '') + ' · sorti du stockage', 'recolte:' + x.day).catch(function (e) { return putBack(x, o).then(function () { throw e; }); });
            }).then(function (r) { close(); a.toast(sale ? 'En vente : ' + a.qty(q) + ' ' + S.unitN(p, q) + '. En stock : ' + a.qty(r.after) : 'Enregistré'); if (sale) loadMoves(); })
              .catch(function (e) { b.disabled = false; bad(e && e.message === 'NEG' ? 'Il n\'y a plus autant en stockage.' : 'Refusé (' + (e.code || e.message || 'erreur') + ').'); });
          };
        });
    }
    function harvest(p0, st0) {
      var L = mine(); if (!L.length) return a.toast('Ajoutez d\'abord un produit de notre production');
      var SITES = (S.SITES || []).filter(function (x) { return x && x !== 'Tous les lieux'; });
      var keep = !!st0; /* true : en stockage, pas encore en vente */
      a.sheet('<h2>Nouvelle récolte</h2>' +
        '<div class="field"><span>Prête à vendre ?</span><div class="chips" data-liste="1" id="hW"><button type="button" class="chip' + (keep ? '' : ' on') + '" data-w="0">Oui, en vente</button><button type="button" class="chip' + (keep ? ' on' : '') + '" data-w="1">Pas encore, en stockage</button></div></div>' +
        '<label class="field"><span>Produit</span><select class="input" id="hP">' + L.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p0 && p0.id === p.id ? ' selected' : '') + '>' + esc(p.name) + ' (' + esc(S.unitOf(p)) + ')</option>'; }).join('') + '</select></label>' +
        '<label class="field"><span>Jour de la récolte</span><input class="input" id="hD" type="date" value="' + day() + '" max="' + day() + '"></label>' +
        '<div class="grid2f"><label class="field"><span>Quantité récoltée</span><input class="input" id="hQ" type="number" inputmode="decimal" min="0" step="any"></label>' +
        '<label class="field"><span>En</span><select class="input" id="hU"></select></label></div><div class="small muted" id="hQi"></div>' +
        '<div class="field"><span>Qualité (facultatif)</span><div class="chips" data-liste="opt" id="hK">' + QUAL.map(function (k) { return '<button type="button" class="chip" data-k="' + k + '">' + k + '</button>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Champ ou parcelle (facultatif)</span><input class="input" id="hC" maxlength="60" list="hCL" placeholder="Ngayen Daour…"><datalist id="hCL">' + champs().map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></label>' +
        (SITES.length > 1 ? '<label class="field"><span>Rangée où ?</span><select class="input" id="hS">' + SITES.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') +
        '<div id="hX"' + (keep ? '' : ' hidden') + '><label class="field"><span>Endroit (facultatif)</span><input class="input" id="hPl" maxlength="60" placeholder="Hangar, chambre, magasin…"></label>' +
        '<label class="field"><span>Prêt vers le (facultatif)</span><input class="input" id="hRd" type="date" min="' + day() + '"></label>' +
        '<label class="field"><span>Remarque (facultatif)</span><input class="input" id="hNo" maxlength="120" placeholder="À mûrir, à sécher, à trier…"></label></div>' +
        '<div id="hE" class="small" style="color:var(--rouge)" hidden></div><button class="btn full" id="hGo">Enregistrer la récolte</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); }, pOf = function () { return L.filter(function (p) { return p.id === $('hP').value; })[0]; };
          /* Les unités proposées : celle du produit, et tonnes ou kilos quand le produit se compte au poids. */
          /* Produit compté au sac dont on connaît le poids (`sacKg`) : la récolte se note aussi en kilos ou en tonnes, le logiciel compte les sacs (15/12/2026). */
          var cv = function (p) { var k = S.sacKg(p); return k ? { sac: 1, kg: 1 / k, tonne: 1000 / k } : (CONV[p.unit] || {}); };
          var ul = function (p, u) { return u === 'sac' && S.sacKg(p) ? 'sacs de ' + a.qty(S.sacKg(p)) + ' kg' : (ULAB[u] || (window.SU_UNITS || {})[u] || u); };
          var calc = function () { var p = pOf(), u = $('hU').value, q0 = parseFloat(String($('hQ').value).replace(',', '.')) || 0, q = Math.round(q0 * (cv(p)[u] || 1) * 1000) / 1000; $('hQi').textContent = !(q0 > 0) ? '' : u !== p.unit ? '= ' + a.qty(q) + ' ' + S.unitN(p, q) + (S.sacKg(p) ? ' de ' + a.qty(S.sacKg(p)) + ' kg' : '') : S.kgTxt(p, q) ? '=' + S.kgTxt(p, q).replace(/[()]/g, '') : ''; };
          var lab = function () { var p = pOf(), c = cv(p), us = Object.keys(c).length ? Object.keys(c) : [p.unit || 'piece']; $('hU').innerHTML = us.map(function (u) { return '<option value="' + u + '"' + (u === p.unit ? ' selected' : '') + '>' + esc(ul(p, u)) + '</option>'; }).join(''); calc(); }; lab(); $('hP').onchange = lab; $('hU').onchange = calc; $('hQ').oninput = calc;
          var goT = function () { $('hGo').textContent = keep ? 'Mettre en stockage' : 'Enregistrer la récolte'; }; goT();
          $('hW').onclick = function (e) { var b = e.target.closest('[data-w]'); if (!b) return; keep = b.dataset.w === '1'; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); $('hX').hidden = !keep; goT(); };
          var qual = ''; $('hK').onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; qual = qual === b.dataset.k ? '' : b.dataset.k; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x.dataset.k === qual); }); };
          $('hGo').onclick = function () {
            var p = pOf(), q0 = parseFloat(String($('hQ').value).replace(',', '.')), u = $('hU').value, c = $('hC').value.trim(), site = $('hS') ? $('hS').value : (SITES[0] || 'Principal'), b = this, dk = $('hD').value || day();
            if (!(q0 > 0)) { $('hE').textContent = 'Écrivez la quantité récoltée.'; $('hE').hidden = false; return; }
            if (dk > day()) { $('hE').textContent = 'Le jour de la récolte ne peut pas être demain.'; $('hE').hidden = false; return; }
            var q = Math.round(q0 * (cv(p)[u] || 1) * 1000) / 1000, txt = a.qty(q0) + ' ' + ul(p, u) + (u !== p.unit ? ' = ' + a.qty(q) + ' ' + S.unitN(p, q) : S.kgTxt(p, q));
            if (keep) {
              /* En stockage : le stock en vente ne bouge pas. La même récolte notée deux fois est signalée. */
              if (b.dataset.ok !== p.id + dk + q && (store || []).some(function (x) { return x.pid === p.id && x.day === dk && +x.q === q; })) { b.dataset.ok = p.id + dk + q; $('hE').textContent = 'La même récolte (même produit, même jour, même quantité) est déjà en stockage. Touchez encore pour l\'ajouter quand même.'; $('hE').hidden = false; return; }
              b.disabled = true;
              a.db.collection('cultures').add({ kind: 'stockage', status: 'attente', pid: p.id, name: String(p.name || '').slice(0, 120), unit: p.unit || '', q: q, left: q, qual: qual, champ: c, site: site, place: $('hPl').value.trim(), day: dk, ready: $('hRd').value || '', note: $('hNo').value.trim(), outs: [], by: a.S.tag || '', byName: a.myName(), at: Date.now() }).then(function () {
                a.log('stock', a.myName() + ' a mis en stockage ' + a.qty(q) + ' ' + S.unitN(p, q) + ' « ' + p.name + ' » (' + site + ')'); keepChamp(c); close(); a.toast('En stockage : ' + txt + '. Pas encore en vente.');
              }).catch(function (e) { b.disabled = false; $('hE').textContent = 'Refusé (' + (e.code || e.message || 'erreur') + ').'; $('hE').hidden = false; });
              return;
            }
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
        '<div class="chips" data-liste="1" id="lW">' + ['Pourri ou abîmé', 'Donné', 'Mangé (personnel, famille)', 'Volé', 'Autre'].map(function (w) { return '<button type="button" class="chip' + (w === why ? ' on' : '') + '" data-w="' + w + '">' + w + '</button>'; }).join('') + '</div>' +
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
