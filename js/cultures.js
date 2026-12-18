/* Gestion SU — module Suivi des cultures (demande du propriétaire, 09/12/2026, au champ en préparant une pépinière d'oignons :
   « oui, avec plusieurs paramètres et techniques de culture, fruits comme légumes »).
   Une seule collection `cultures` : les champs (kind 'champ') et les cultures (kind 'culture').
   Chaque culture part d'une fiche technique (CROPS, d'après le rapport « Techniques de culture Saloum Agro » : « vérifié » = chiffre sourcé,
   « à valider » = à confirmer par l'ANCAR ou l'ISRA) : les étapes se datent toutes seules depuis le semis ou le repiquage et sont gardées
   dans la culture (`plan` : [{ k, d, t }]) pour que le relais envoie les rappels WhatsApp du jour à Cheikh et Elhadji (cultTick()).
   Travaux (engrais, traitement, main-d'œuvre…) avec leur coût, récoltes reliées à « Notre production » (entrée de stock), bilan.
   Dépenses payées (le propriétaire, 17-18/12/2026 : semences, engrais et traitements ont chacun leur catégorie de dépense et « parlent directement » avec le suivi
   des cultures) : une dépense reliée à une culture (expenses.culture = id) compte dans les dépenses de cette culture ; « + Dépense payée » ouvre « Nouvelle dépense »
   déjà remplie. Le coût de la semence écrit dans la fiche ne compte plus quand une dépense « Semences » est reliée (jamais deux fois). */
(function () {
  'use strict';
  var A = function () { return window.SU; };
  window.SU_VIEWS = window.SU_VIEWS || {};
  function day(d) { return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Africa/Dakar' }).format(d || new Date()); }
  function add(d, n) { var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function diff(a, b) { return Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5); }
  function fr(d) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1].slice(2) : ''; } /* jj/mm/aa (demande du propriétaire, 09/12/2026) */
  /* Fiches techniques. mode : pep = pépinière puis repiquage ; dir = semis direct ; plant = plantation (boutures, plants, arbres).
     Étapes : [jours, texte, depuis ('s' semis, 'r' repiquage ou plantation), sûr (true = vérifié)]. cyc = jours du repiquage (ou semis) à la récolte. */
  var X = true, V = false;
  var CROPS = {
    oignon: { l: 'Oignon', f: 'Légume', mode: 'pep', pep: 42, cyc: 125, vars: ['Violet de Galmi', 'Noflaye', 'Orient F1', 'Gandiol', 'Red Creole'], u: 'kg', rdt: '17 à 24 t/ha au Sénégal (vérifié)', q: ['Catégorie I', 'Catégorie II'],
      seed: '4 à 5 kg de graines par hectare repiqué (à valider)', steps: [[0, 'Semis en pépinière, couvrir de paille', 's', X], [8, 'Levée : enlever la paille', 's', V], [15, 'Désherber la pépinière', 's', V], [35, 'Moins arroser pour rendre les plants forts', 's', V], [42, 'Repiquage (plants de la taille d\'un crayon)', 's', V],
        [0, 'Engrais de fond : NPK 25 g/m²', 'r', X], [15, 'Urée 20 g/m² (pas plus : l\'oignon se garde mal)', 'r', X], [30, 'Sarcler, surveiller les thrips', 'r', X], [100, 'Arrêter l\'arrosage (l\'oignon se garde mieux)', 'r', V], [125, 'Récolte, puis sécher 10 jours à l\'ombre', 'r', X]],
      note: 'Vendre avant mai : importation arrêtée du 16/01 au 31/08/2026, les prix baissent à partir de février. Pertes en hangar : environ 20 % en 3 mois. Pas de qualité « Extra » pour l\'oignon.' },
    tomate: { l: 'Tomate', f: 'Légume', mode: 'pep', pep: 28, cyc: 90, vars: ['Xina', 'Rossol', 'Heinz 1370', 'Floradade', 'Calypso', 'TOM L4'], u: 'kg', rdt: '9 à 13 t/ha au Sénégal (vérifié)', q: ['Extra', 'Catégorie I', 'Catégorie II'], seed: '250 à 300 g par hectare (vérifié, guide Bénin)',
      steps: [[0, 'Semis en pépinière', 's', V], [28, 'Repiquage', 's', V], [0, 'Engrais de fond (NPK)', 'r', X], [15, 'Urée', 'r', X], [20, 'Tuteurer, surveiller Tuta absoluta', 'r', V], [70, 'Début de la récolte', 'r', V]], note: '' },
    chou: { l: 'Chou', f: 'Légume', mode: 'pep', pep: 30, cyc: 90, vars: [], u: 'kg', rdt: '10 à 15 t/ha (vérifié)', q: ['Extra', 'Catégorie I', 'Catégorie II'], seed: '300 à 400 g par hectare (vérifié, guide Bénin)',
      steps: [[0, 'Semis en pépinière', 's', V], [30, 'Repiquage', 's', V], [0, 'Engrais de fond (NPK)', 'r', X], [15, 'Urée', 'r', X], [30, 'Surveiller les chenilles', 'r', V], [90, 'Récolte', 'r', V]], note: 'Rendement plus faible en hivernage.' },
    piment: { l: 'Piment', f: 'Légume', mode: 'pep', pep: 40, cyc: 100, vars: [], u: 'kg', rdt: 'à valider', q: ['Catégorie I', 'Catégorie II'], seed: 'à valider',
      steps: [[0, 'Semis en pépinière', 's', V], [40, 'Repiquage', 's', V], [0, 'Engrais de fond (NPK)', 'r', V], [20, 'Urée', 'r', V], [80, 'Début de la récolte', 'r', V]], note: 'Valeurs à faire valider par l\'ANCAR ou l\'ISRA.' },
    aubergine: { l: 'Aubergine / jaxatu', f: 'Légume', mode: 'pep', pep: 35, cyc: 110, vars: [], u: 'kg', rdt: 'à valider', q: ['Catégorie I', 'Catégorie II'], seed: '200 à 300 g par hectare (vérifié, guide Bénin)',
      steps: [[0, 'Semis en pépinière', 's', V], [35, 'Repiquage', 's', V], [0, 'Engrais de fond (NPK)', 'r', V], [20, 'Urée', 'r', V], [80, 'Début de la récolte', 'r', V]], note: '' },
    poivron: { l: 'Poivron', f: 'Légume', mode: 'pep', pep: 40, cyc: 100, vars: [], u: 'kg', rdt: 'à valider', q: ['Catégorie I', 'Catégorie II'], seed: '300 à 350 g par hectare (vérifié, guide Bénin)',
      steps: [[0, 'Semis en pépinière', 's', V], [40, 'Repiquage', 's', V], [0, 'Engrais de fond (NPK)', 'r', V], [80, 'Début de la récolte', 'r', V]], note: '' },
    laitue: { l: 'Laitue', f: 'Légume', mode: 'pep', pep: 21, cyc: 45, vars: [], u: 'kg', rdt: 'à valider', q: ['Catégorie I', 'Catégorie II'], seed: '600 à 700 g par hectare (vérifié, guide Bénin)',
      steps: [[0, 'Semis en pépinière', 's', V], [21, 'Repiquage', 's', V], [45, 'Récolte', 'r', V]], note: '' },
    pdt: { l: 'Pomme de terre', f: 'Légume', mode: 'plant', cyc: 95, vars: ['Spunta', 'Sahel'], u: 'kg', rdt: '15 à 30 t/ha (vérifié)', q: ['Catégorie I', 'Catégorie II'], seed: 'tubercules de semence (quantité à valider)',
      steps: [[0, 'Plantation (octobre à début novembre)', 'r', X], [30, 'Buttage et urée', 'r', V], [80, 'Arrêter l\'arrosage', 'r', V], [95, 'Récolte', 'r', V]], note: '2e cycle possible en mars-avril.' },
    carotte: { l: 'Carotte', f: 'Légume', mode: 'dir', cyc: 95, vars: [], u: 'kg', rdt: 'à valider', q: ['Catégorie I', 'Catégorie II'], seed: 'à valider',
      steps: [[0, 'Semis direct', 's', V], [25, 'Éclaircir et désherber', 's', V], [95, 'Récolte', 's', V]], note: '' },
    gombo: { l: 'Gombo', f: 'Légume', mode: 'dir', cyc: 60, vars: [], u: 'kg', rdt: 'à valider', q: ['Catégorie I', 'Catégorie II'], seed: 'à valider',
      steps: [[0, 'Semis direct', 's', V], [20, 'Sarcler', 's', V], [60, 'Début de la récolte', 's', V]], note: '' },
    pasteque: { l: 'Pastèque', f: 'Légume', mode: 'dir', cyc: 85, vars: [], u: 'kg', rdt: 'à valider', q: ['Catégorie I', 'Catégorie II'], seed: 'à valider',
      steps: [[0, 'Semis direct', 's', V], [25, 'Sarcler', 's', V], [85, 'Récolte', 's', V]], note: '' },
    arachide: { l: 'Arachide', f: 'Plein champ', mode: 'dir', cyc: 90, vars: ['28-206 (85-90 j)', '55-437 (90 j)', '73-33 (110 j)', 'Fleur 11 (90 j)'], u: 'kg', rdt: '28-206 : 2 à 3 t/ha possibles (vérifié)', q: [], seed: '50 à 70 kg de graines décortiquées par hectare (vérifié)',
      steps: [[0, 'Semis après une pluie de 20 mm (40-60 × 10-20 cm)', 's', X], [12, 'Engrais NPK 6-20-10 (dose à valider)', 's', X], [20, 'Sarcler', 's', V], [40, 'Ne PAS sarcler (les gousses se forment)', 's', X], [90, 'Récolte quand 70 à 80 % des gousses sont mûres', 's', X], [100, 'Sécher jusqu\'à 6-10 % d\'humidité, sur bâche', 's', X]],
      note: 'Aflatoxine : sécher sur bâche, bien stocker, contrôler le stock toutes les 2 à 4 semaines. Changez la date de récolte selon la variété (90, 110 ou 125 jours).' },
    manioc: { l: 'Manioc', f: 'Plein champ', mode: 'plant', cyc: 365, vars: ['Soya', 'Wallet Parydiey', 'Kombo', 'Terrasse'], u: 'kg', rdt: '< 5 t/ha sans arrosage, jusqu\'à 28 t/ha au goutte-à-goutte (vérifié, Nigeria)', q: [], seed: 'boutures de 20 cm, 5 à 7 nœuds (vérifié)',
      steps: [[0, 'Plantation des boutures (saines : la mosaïque passe par les boutures)', 'r', X], [30, 'Sarcler', 'r', V], [60, 'Sarcler', 'r', V], [300, 'Début de la récolte possible (10 à 14 mois)', 'r', X]], note: 'Cultivé en hivernage.' },
    mil: { l: 'Mil', f: 'Plein champ', mode: 'dir', cyc: 92, vars: ['3/4HK'], u: 'kg', rdt: 'à valider', q: [], seed: 'à valider', steps: [[0, 'Semis', 's', V], [20, 'Sarcler', 's', V], [92, 'Récolte', 's', X]], note: '' },
    mais: { l: 'Maïs', f: 'Plein champ', mode: 'dir', cyc: 92, vars: ['Pool 16 DT'], u: 'kg', rdt: 'à valider', q: [], seed: 'à valider', steps: [[0, 'Semis', 's', V], [15, 'Engrais', 's', V], [30, 'Urée et buttage', 's', V], [92, 'Récolte', 's', X]], note: '' },
    niebe: { l: 'Niébé', f: 'Plein champ', mode: 'dir', cyc: 80, vars: ['58-57'], u: 'kg', rdt: 'à valider', q: [], seed: 'à valider', steps: [[0, 'Semis', 's', V], [20, 'Sarcler', 's', V], [80, 'Récolte', 's', X]], note: '' },
    papaye: { l: 'Papaye', f: 'Fruit', mode: 'pep', pep: 45, cyc: 270, vars: ['Solo', 'Formosa / Red Lady', 'Golden'], u: 'kg', rdt: 'à valider', q: ['Extra', 'Catégorie I', 'Catégorie II'], seed: 'à valider',
      steps: [[0, 'Semis en pots / pépinière', 's', V], [45, 'Plantation au champ (trou + fumier)', 's', V], [30, 'Enlever les pieds mâles en trop', 'r', V], [270, 'Début de la récolte', 'r', V]], note: 'Presque tout est à valider (ANCAR, ISRA, fiche COLEACP). Surveiller la cochenille du papayer.' },
    mangue: { l: 'Mangue', f: 'Fruit', mode: 'arbre', vars: ['Kent', 'Keitt', 'Boucodiekhal'], u: 'kg', rdt: '5 à 30 t/ha selon l\'entretien (vérifié)', q: ['Extra', 'Catégorie I', 'Catégorie II'], seed: '10 × 10 m, 100 arbres par hectare (vérifié)',
      mois: [[3, 'Poser les pièges à mouches des fruits avant les pluies'], [5, 'Récolte des Kent avant les mouches des fruits (mai)'], [6, 'Ramasser et détruire les fruits tombés'], [8, 'Récolte des Keitt (jusqu\'en octobre)']], note: 'Pertes après récolte 30 à 45 %. Calibres Codex : A 200-350 g, B 351-550 g, C 551-800 g.' },
    agrumes: { l: 'Agrumes (clémentine, orange)', f: 'Fruit', mode: 'arbre', vars: ['Clémentine', 'Valencia'], u: 'kg', rdt: 'à valider', q: ['Extra', 'Catégorie I', 'Catégorie II'], seed: 'plants greffés certifiés (à valider)',
      mois: [[2, 'Arroser régulièrement en saison sèche'], [6, 'Surveiller la pourriture du collet (Phytophthora) avec les pluies']], note: 'Presque tout est à valider (ANCAR, ISRA).' },
    citron: { l: 'Citron', f: 'Fruit', mode: 'arbre', vars: ['Citron vert'], u: 'kg', rdt: 'à valider', q: ['Extra', 'Catégorie I', 'Catégorie II'], seed: 'plants greffés certifiés (à valider)', mois: [[2, 'Arroser régulièrement en saison sèche']], note: 'À valider (ANCAR, ISRA).' },
    anacarde: { l: 'Anacarde (cajou)', f: 'Fruit', mode: 'arbre', vars: [], u: 'kg', rdt: '1,5 à 2,4 kg de noix par arbre au Sénégal (vérifié)', q: [], seed: '70 arbres par hectare (vérifié)',
      mois: [[1, 'Nettoyer sous les arbres avant la chute des noix'], [2, 'Ramasser les noix tombées, sécher'], [10, 'Choisir les noix de semence (plus de 8 g)']], note: 'Pépinière de 45 à 75 jours (vérifié).' },
    autre: { l: 'Autre culture', f: 'Autre', mode: 'dir', cyc: 90, vars: [], u: 'kg', rdt: '', q: ['Extra', 'Catégorie I', 'Catégorie II'], seed: '', steps: [[0, 'Semis ou plantation', 's', V], [90, 'Récolte', 's', V]], note: '' }
  };
  /* Cultures et variétés ajoutées par l'équipe (demande du propriétaire, 09/12/2026 : « on doit pouvoir ajouter d'autres cultures et d'autres variétés ») :
     un seul document `cultures/ref` (kind 'ref') : crops.<clé> = fiche préparée par l'assistant (relais /wa/culture, mode « fiche »), vars.<culture> = variétés en plus. */
  var BASEV = {}; Object.keys(CROPS).forEach(function (k) { BASEV[k] = CROPS[k].vars.slice(); });
  function applyRef(R) {
    R = R || {}; var C = R.crops || {}, Vx = R.vars || {};
    Object.keys(C).forEach(function (k) { if (BASEV[k] && !C[k].own) return; var F = C[k] || {}; CROPS[k] = { l: F.l || k, f: F.f || 'Autre', mode: F.mode || 'dir', pep: +F.pep || 30, cyc: +F.cyc || 90, vars: (F.vars || []).slice(), u: F.u || 'kg', rdt: F.rdt || '', q: F.q && F.q.length ? F.q : ['Extra', 'Catégorie I', 'Catégorie II'], seed: F.seed || '',
      steps: (F.steps || []).map(function (x) { return [+x.j || 0, String(x.t || ''), x.r ? 'r' : 's', x.ok === true]; }), mois: (F.mois || []).map(function (x) { return [+x.m || 1, String(x.t || '')]; }), note: F.note || '', own: true }; if (!CROPS[k].steps.length) CROPS[k].steps = CROPS.autre.steps; BASEV[k] = CROPS[k].vars.slice(); });
    Object.keys(CROPS).forEach(function (k) { var b = BASEV[k] || [], x = Vx[k] || []; CROPS[k].vars = b.concat(x.filter(function (v) { return b.indexOf(v) < 0; })); });
  }
  function keyOf(n) { return 'x-' + String(n).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); }
  /* Liste qui s'ouvre à l'intérieur de la fenêtre, juste sous la case (demande du propriétaire, 09/12/2026 : « la liste doit s'ouvrir à l'intérieur de la case ») :
     on touche la case ou ▾, la liste s'ouvre dessous ; on écrit pour chercher ; « + Ajouter « … » » quand le nom n'existe pas. o : { input, items(), pick(v, l), add(texte) }. */
  function combo(root, o) {
    var esc = A().esc, inp = o.input, box = document.createElement('div'); box.className = 'cbx-list'; box.hidden = true; inp.parentNode.appendChild(box);
    var arr = document.createElement('button'); arr.type = 'button'; arr.className = 'cbx-arr'; arr.setAttribute('aria-label', 'Ouvrir la liste'); arr.textContent = '▾'; inp.parentNode.classList.add('cbx'); inp.parentNode.insertBefore(arr, box);
    var typed = false, L = [];
    var draw = function () {
      var q = typed ? inp.value.trim().toLowerCase() : '', it = o.items(), cur = (o.cur ? o.cur() : inp.value.trim()).toLowerCase();
      L = it.filter(function (x) { return !q || (x.l + ' ' + (x.s || '')).toLowerCase().indexOf(q) >= 0; });
      var ex = it.some(function (x) { return x.l.toLowerCase() === inp.value.trim().toLowerCase(); }), t = inp.value.trim();
      box.innerHTML = L.map(function (x, i) { return '<div class="cbx-o' + (x.l.toLowerCase() === cur || x.v === cur ? ' on' : '') + '" data-i="' + i + '">' + esc(x.l) + (x.s ? '<small>' + esc(x.s) + '</small>' : '') + '</div>'; }).join('') +
        (o.add ? (typed && t.length >= 2 && !ex ? '<div class="cbx-o cbx-add" data-add="1">+ Ajouter « ' + esc(t) + ' »</div>' : '<div class="cbx-o cbx-hint">✎ ' + esc(o.hint || 'Pour en ajouter un autre, écrivez son nom dans la case') + '</div>') : '') ||
        '<div class="cbx-o cbx-hint">Rien dans la liste</div>';
    };
    var show = function () { draw(); box.hidden = false; arr.textContent = '▴'; };
    var hide = function () { box.hidden = true; arr.textContent = '▾'; typed = false; };
    inp.addEventListener('focus', show); inp.addEventListener('click', show);
    inp.addEventListener('input', function () { typed = true; show(); if (o.typing) o.typing(); });
    arr.onclick = function () { if (box.hidden) show(); else hide(); };
    box.onmousedown = function (e) { e.preventDefault(); };
    box.onclick = function (e) { var r = e.target.closest('[data-i],[data-add]'); if (!r) return; if (r.dataset.add) { var t = inp.value.trim(); hide(); o.add(t); return; } var x = L[+r.dataset.i]; inp.value = x.l; hide(); o.pick(x.v, x.l); };
    root.addEventListener('click', function (e) { if (!box.hidden && !inp.parentNode.contains(e.target)) hide(); });
    return { draw: draw, hide: hide };
  }
  var WORK = ['Engrais', 'Traitement', 'Arrosage', 'Sarclage', 'Main-d\'œuvre', 'Semence', 'Transport', 'Autre'];
  var WATER = { pluie: 'Pluie (hivernage)', arrosage: 'Arrosage', goutte: 'Goutte-à-goutte' };
  /* Le plan daté d'une culture : chaque étape avec son jour. Les arbres : les rappels du mois, de cette année et de la suivante. */
  function plan(c) {
    var T = CROPS[c.crop] || CROPS.autre, out = [], s = c.sow || day(), r = c.rep || (T.mode === 'pep' ? add(s, T.pep || 30) : s), shift = c.cyc && T.cyc ? c.cyc - T.cyc : 0;
    if (T.mode === 'arbre') { var y = +day().slice(0, 4); [y, y + 1].forEach(function (yy) { (T.mois || []).forEach(function (m, i) { var d = yy + '-' + ('0' + m[0]).slice(-2) + '-01'; if (d >= day().slice(0, 7) + '-01') out.push({ k: 'm' + yy + '-' + i, d: d, t: m[1] }); }); }); return out.sort(function (x, y) { return x.d < y.d ? -1 : 1; }); }
    (T.steps || []).forEach(function (st, i) { var base = st[2] === 'r' ? r : s, n = st[0] + (/[Rr]écolte|Sécher|Arrêter/.test(st[1]) ? shift : 0);
      out.push({ k: 'e' + i, d: add(base, n), t: st[1], ok: st[3] }); });
    return out.sort(function (x, y) { return x.d < y.d ? -1 : 1; });
  }
  function canW() { var a = A(), S = a.S || {}; return S.owner || S.manager || S.agroRw || a.can(['agro', 'comptable']); }

  window.SU_VIEWS.cultures = function () {
    var a = A(), esc = a.esc, ed = canW(), all = [], prods = [], EXPS = [];
    a.shell('cultures', '<div class="stack"><div class="head"><div><h1>Suivi des cultures</h1><div class="muted">Du semis à la vente : chaque champ, chaque culture, les travaux, les rappels et le bénéfice.</div></div>' +
      (ed ? '<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="cuN">+ Nouvelle culture</button><button class="btn ghost" id="cuC">+ Nouveau champ</button></div>' : '') + '</div>' +
      '<div class="card"><div class="card-h"><span>À faire</span></div><div class="list" id="cuT"><div class="empty">Chargement…</div></div></div>' +
      '<div class="chips" id="cuF"><button type="button" class="chip on" data-f="cours">En cours</button><button type="button" class="chip" data-f="fin">Terminées</button></div>' +
      '<div class="card"><div class="card-h"><span>Cultures</span></div><div class="list" id="cuL"></div></div>' +
      '<div class="card"><div class="card-h"><span>Champs</span></div><div class="list" id="cuP"></div></div></div>');
    var flt = 'cours';
    var champs = function () { return all.filter(function (x) { return x.kind === 'champ'; }); };
    var cults = function () { return all.filter(function (x) { return x.kind === 'culture'; }); };
    var chName = function (id) { var c = champs().filter(function (x) { return x.id === id; })[0]; return c ? c.name : ''; };
    var paid = function (c) { return EXPS.filter(function (x) { return x.culture === c.id; }); };
    var cost = function (c) { var P = paid(c); return (P.some(function (x) { return x.cat === 'semences'; }) ? 0 : (+c.seedCost || 0)) + (c.works || []).reduce(function (t, w) { return t + (+w.cost || 0); }, 0) + P.reduce(function (t, x) { return t + (+x.amount || 0); }, 0); };
    var EXL = function (k) { return (((window.SU_PURCH || {}).EXP || {})[k]) || k || 'Dépense'; };
    var cName = function (c) { return [(CROPS[c.crop] || {}).l || c.cropL, c.variety].filter(Boolean).join(' · ') + (chName(c.champ) ? ' (' + chName(c.champ) + ')' : ''); };
    /* « + Dépense payée » : la vraie dépense (l'argent sort du compte), reliée à la culture. */
    var payExp = function (c, o) { if (!window.SU_PURCH) return a.toast('Ouvrez une fois la page Dépenses, puis réessayez'); window.SU_PURCH.expense(Object.assign({ agro: true, cat: 'engrais', culture: { id: c.id, name: cName(c) } }, o || {})); };
    var harv = function (c) { return (c.harvests || []).reduce(function (t, h) { return t + (+h.q || 0); }, 0); };
    var draw = function () {
      var t = day(), todo = [];
      cults().filter(function (c) { return c.status !== 'fin'; }).forEach(function (c) { (c.plan || []).forEach(function (p) { if (!(c.done || {})[p.k] && diff(p.d, t) <= 14) todo.push({ c: c, p: p }); }); });
      todo.sort(function (x, y) { return x.p.d < y.p.d ? -1 : 1; });
      document.getElementById('cuT').innerHTML = todo.length ? todo.slice(0, 40).map(function (x, i) { var n = diff(x.p.d, t);
        return '<div class="item"><div class="grow"><b>' + esc(x.p.t) + '</b><div class="small muted">' + esc((CROPS[x.c.crop] || {}).l || '') + (x.c.variety ? ' ' + esc(x.c.variety) : '') + (chName(x.c.champ) ? ' · ' + esc(chName(x.c.champ)) : '') + ' · ' + fr(x.p.d) +
          ' <b style="color:' + (n < 0 ? 'var(--rouge)' : 'var(--vert)') + '">' + (n < 0 ? 'en retard de ' + (-n) + ' j' : n === 0 ? 'aujourd\'hui' : 'dans ' + n + ' j') + '</b>' + (x.p.ok === false ? ' · à valider' : '') + '</div></div>' +
          (ed ? '<button class="btn sm" data-done="' + i + '">Fait</button>' : '') + '</div>'; }).join('') : '<div class="empty">Rien à faire dans les 14 prochains jours.</div>';
      [].forEach.call(document.querySelectorAll('#cuT [data-done]'), function (b) { b.onclick = function () { var x = todo[+b.dataset.done]; mark(x.c, x.p.k, true); }; });
      var L = cults().filter(function (c) { return flt === 'fin' ? c.status === 'fin' : c.status !== 'fin'; }).sort(function (x, y) { return (y.sow || '') < (x.sow || '') ? -1 : 1; });
      document.getElementById('cuL').innerHTML = L.length ? L.map(function (c) { var T = CROPS[c.crop] || CROPS.autre, pl = c.plan || [], last = pl[pl.length - 1], nx = pl.filter(function (p) { return !(c.done || {})[p.k]; })[0];
        var pc = T.mode === 'arbre' || !last ? 0 : Math.max(0, Math.min(100, Math.round(diff(t, c.sow) / Math.max(1, diff(last.d, c.sow)) * 100)));
        return '<button type="button" class="item" data-c="' + esc(c.id) + '"><div class="grow"><b>' + esc(T.l) + (c.variety ? ' · ' + esc(c.variety) : '') + '</b><div class="small muted">' + esc([chName(c.champ), c.area ? a.fmt(c.area) + ' m²' : '', T.mode === 'arbre' ? 'plantée le ' + fr(c.sow) : 'semée le ' + fr(c.sow)].filter(Boolean).join(' · ')) +
          (nx ? '<br>Prochaine étape : ' + esc(nx.t) + ' (' + fr(nx.d) + ')' : '') + '</div>' + (pc ? '<div style="height:5px;background:#e6efe6;border-radius:4px;margin-top:6px"><div style="height:5px;width:' + pc + '%;background:var(--vert);border-radius:4px"></div></div>' : '') + '</div><span class="badge">' + (cost(c) ? a.fmt(cost(c)) + ' F' : 'Voir') + '</span></button>'; }).join('') : '<div class="empty">' + (flt === 'fin' ? 'Aucune culture terminée.' : 'Aucune culture en cours. Touchez « + Nouvelle culture ».') + '</div>';
      [].forEach.call(document.querySelectorAll('#cuL [data-c]'), function (b) { b.onclick = function () { open(b.dataset.c); }; });
      document.getElementById('cuP').innerHTML = champs().length ? champs().map(function (c) { var n = cults().filter(function (x) { return x.champ === c.id && x.status !== 'fin'; }).length;
        return '<button type="button" class="item" data-p="' + esc(c.id) + '"><div class="grow"><b>' + esc(c.name) + '</b><div class="small muted">' + esc([c.place, c.ha ? String(c.ha).replace('.', ',') + ' ha' : '', WATER[c.water] || '', c.soil].filter(Boolean).join(' · ')) + '</div></div><span class="badge">' + n + ' culture' + (n > 1 ? 's' : '') + '</span></button>'; }).join('') : '<div class="empty">Aucun champ. Touchez « + Nouveau champ ».</div>';
      [].forEach.call(document.querySelectorAll('#cuP [data-p]'), function (b) { b.onclick = function () { if (ed) champSheet(champs().filter(function (x) { return x.id === b.dataset.p; })[0]); }; });
    };
    var col = function () { return a.db.collection('cultures'); };
    a.sub(col().onSnapshot(function (q) { all = []; q.forEach(function (d) { if (d.id === 'ref') return applyRef(d.data()); all.push(Object.assign({ id: d.id }, d.data())); }); draw(); }, function (e) {
      document.getElementById('cuT').innerHTML = '<div class="empty">La base refuse encore cette page (' + esc(e.code || 'erreur') + ') : les règles de la base doivent être mises à jour.</div>'; }));
    if (window.SU_STOCK) window.SU_STOCK.watchProducts(function (l) { if (l) prods = l.filter(function (p) { return p.own || (window.SU_IS_AGRO && SU_IS_AGRO(p.cat)); }); });
    /* Les dépenses reliées aux cultures : toujours Saloum Agro (seule lecture permise à l'équipe agro). */
    a.sub(a.db.collection('expenses').where('act', '==', 'agro').onSnapshot(function (q) { EXPS = []; q.forEach(function (d) { var x = d.data(); if (x.culture && x.status !== 'annulee') { x.id = d.id; EXPS.push(x); } }); draw(); }, function () {}));
    document.getElementById('cuF').onclick = function (e) { var b = e.target.closest('[data-f]'); if (!b) return; flt = b.dataset.f; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); draw(); };
    if (ed) { document.getElementById('cuN').onclick = function () { if (!champs().length) return champSheet(null, function () { cultSheet(null); }); cultSheet(null); }; document.getElementById('cuC').onclick = function () { champSheet(null); }; }

    function save(id, d) { d.updatedAt = Date.now(); d.updatedBy = a.S.email; return id ? col().doc(id).update(d) : col().add(Object.assign({ createdAt: Date.now(), by: a.S.email, byName: a.myName() }, d)); }
    function mark(c, k, on) { var u = {}; u['done.' + k] = on ? { at: Date.now(), by: a.myName() } : firebase.firestore.FieldValue.delete(); save(c.id, u).then(function () { a.toast(on ? 'Noté comme fait' : 'Remis à faire'); }).catch(function (e) { a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); }

    function champSheet(c, then) {
      c = c || {};
      a.sheet('<h2>' + (c.id ? 'Modifier le champ' : 'Nouveau champ') + '</h2>' +
        '<label class="field"><span>Nom du champ *</span><input class="input" id="fN" maxlength="60" placeholder="Champ de Ngayen Daour 1" value="' + esc(c.name || '') + '"></label>' +
        '<div class="grid2f"><label class="field"><span>Lieu</span><input class="input" id="fL" maxlength="60" value="' + esc(c.place || 'Ngayen Daour') + '"></label>' +
        '<label class="field"><span>Surface (hectares)</span><input class="input" id="fH" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.ha || '') + '"></label></div>' +
        '<div class="field"><span>Eau</span><div class="chips" id="fW" style="flex-wrap:wrap">' + Object.keys(WATER).map(function (k) { return '<button type="button" class="chip' + ((c.water || 'arrosage') === k ? ' on' : '') + '" data-w="' + k + '">' + WATER[k] + '</button>'; }).join('') + '</div></div>' +
        '<label class="field"><span>Sol (facultatif)</span><input class="input" id="fS" maxlength="60" placeholder="Sableux, argileux…" value="' + esc(c.soil || '') + '"></label>' +
        '<label class="field"><span>Remarque</span><input class="input" id="fR" maxlength="200" value="' + esc(c.note || '') + '"></label>' +
        '<button class="btn full" id="fGo">Enregistrer</button>', function (el, close) {
          var w = c.water || 'arrosage', $ = function (i) { return el.querySelector('#' + i); };
          $('fW').onclick = function (e) { var b = e.target.closest('[data-w]'); if (!b) return; w = b.dataset.w; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); };
          $('fGo').onclick = function () { var n = $('fN').value.trim(), b = this; if (n.length < 2) return a.toast('Écrivez le nom du champ');
            b.disabled = true; save(c.id, { kind: 'champ', name: n, place: $('fL').value.trim(), ha: +String($('fH').value).replace(',', '.') || 0, water: w, soil: $('fS').value.trim(), note: $('fR').value.trim() })
              .then(function () { close(); a.toast('Champ enregistré'); if (then) setTimeout(then, 300); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }

    function cultSheet(c) {
      c = c || {}; var crop = c.crop || 'oignon';
      a.sheet('<h2>' + (c.id ? 'Modifier la culture' : 'Nouvelle culture') + '</h2>' +
        '<div class="field"><span>Culture *</span><div><input class="input" id="kCt" maxlength="60" autocomplete="off" data-nogarde value="' + esc((CROPS[crop] || CROPS.autre).l) + '"></div><input type="hidden" id="kC" value="' + esc(crop) + '"><div class="small muted" id="kCw" hidden></div></div>' +
        '<div class="grid2f"><div class="field"><span>Variété</span><div><input class="input" id="kV" maxlength="60" placeholder="Touchez pour choisir" autocomplete="off" value="' + esc(c.variety || '') + '"></div></div>' +
        '<label class="field"><span>Champ *</span><select class="input" id="kP">' + champs().map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === c.champ ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="grid2f"><label class="field"><span id="kSl">Date du semis *</span><input class="input" id="kS" type="date" value="' + esc(c.sow || day()) + '"></label>' +
        '<label class="field" id="kRw"><span>Date du repiquage (si déjà faite)</span><input class="input" id="kR" type="date" value="' + esc(c.rep || '') + '"></label></div>' +
        '<label class="field" id="kPw"><span>Surface de la pépinière (m²)</span><input class="input" id="kPa" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.pepArea || '') + '" placeholder="ex. 50"></label>' +
        '<div class="grid2f"><label class="field"><span id="kAl">Surface de la culture (m²)</span><input class="input" id="kA" type="number" inputmode="decimal" min="0" step="any" value="' + esc(c.area || '') + '" placeholder="ex. 300"></label>' +
        '<label class="field"><span>Nombre de planches ou d\'arbres</span><input class="input" id="kN" type="number" inputmode="numeric" min="0" value="' + esc(c.units || '') + '"></label></div>' +
        '<div class="grid2f"><label class="field"><span>Semence ou plants (quantité)</span><input class="input" id="kQ" maxlength="40" value="' + esc(c.seed || '') + '" placeholder="ex. 2 kg"></label>' +
        '<label class="field"><span>Coût de la semence (F), si pas noté dans Dépenses</span><input class="input" id="kK" type="number" inputmode="numeric" min="0" value="' + esc(c.seedCost || '') + '"></label></div>' +
        '<label class="field"><span>Produit vendu (Notre production, facultatif)</span><select class="input" id="kL"><option value="">— aucun —</option>' + prods.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === c.pid ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label>' +
        '<div class="note" id="kI"></div><button class="btn full" id="kGo">Enregistrer</button>', function (el, close) {
          var $ = function (i) { return el.querySelector('#' + i); };
          var info = function () { var T = CROPS[$('kC').value] || CROPS.autre;
            $('kRw').hidden = T.mode !== 'pep'; $('kPw').hidden = T.mode !== 'pep'; $('kAl').textContent = T.mode === 'pep' ? 'Surface repiquée, au champ (m²)' : 'Surface de la culture (m²)'; $('kSl').textContent = T.mode === 'pep' ? 'Date du semis en pépinière *' : T.mode === 'dir' ? 'Date du semis *' : 'Date de plantation *';
            $('kI').innerHTML = '<b>Fiche technique · ' + esc(T.l) + '</b><br>' + esc([T.seed ? 'Semence : ' + T.seed : '', T.mode === 'pep' ? 'Pépinière : environ ' + T.pep + ' jours' : '', T.cyc ? 'Récolte : environ ' + T.cyc + ' jours après ' + (T.mode === 'pep' ? 'le repiquage' : T.mode === 'dir' ? 'le semis' : 'la plantation') : '', T.rdt ? 'Rendement : ' + T.rdt : '', T.q.length ? 'Qualités : ' + T.q.join(', ') : ''].filter(Boolean).join(' · ')) + (T.note ? '<br>' + esc(T.note) : '') + '<br><span class="small muted">Les étapes et les rappels se calculent tout seuls. « À valider » = à confirmer par l\'ANCAR ou l\'ISRA.</span>'; };
          var FAM = { 'Légume': 'légume', 'Plein champ': 'plein champ', 'Fruit': 'fruit', 'Autre': '' };
          combo(el, { input: $('kCt'), hint: 'Pour une autre culture, écrivez son nom dans la case', cur: function () { return $('kC').value; },
            items: function () { return Object.keys(CROPS).map(function (k) { return { v: k, l: CROPS[k].l, s: (FAM[CROPS[k].f] || '') + (CROPS[k].own ? ' · ajoutée' : '') }; }); },
            pick: function (k) { if ($('kC').value !== k) $('kV').value = ''; $('kC').value = k; info(); },
            add: function (t) { newCrop(t, function (k) { $('kC').value = k; $('kCt').value = CROPS[k].l; $('kV').value = ''; info(); }, $('kCw')); } });
          combo(el, { input: $('kV'), hint: 'Pour une autre variété, écrivez son nom dans la case',
            items: function () { return ((CROPS[$('kC').value] || CROPS.autre).vars || []).map(function (v) { return { v: v, l: v }; }); },
            pick: function () {},
            add: function (t) { var k = $('kC').value, u = {}; $('kV').value = t; u['vars.' + k] = firebase.firestore.FieldValue.arrayUnion(t);
              col().doc('ref').set({ kind: 'ref' }, { merge: true }).then(function () { return col().doc('ref').update(u); }).then(function () { a.toast('Variété « ' + t + ' » ajoutée pour toujours'); }).catch(function (e) { a.toast('Variété gardée pour cette culture seulement (' + (e.code || 'erreur') + ')'); }); } });
          info();
          $('kGo').onclick = function () { var b = this, d = { kind: 'culture', crop: $('kC').value, variety: $('kV').value.trim(), champ: $('kP').value, sow: $('kS').value, rep: $('kRw').hidden ? '' : $('kR').value, area: +String($('kA').value).replace(',', '.') || 0, pepArea: $('kPw').hidden ? 0 : +String($('kPa').value).replace(',', '.') || 0, units: +$('kN').value || 0, seed: $('kQ').value.trim(), seedCost: Math.round(+$('kK').value || 0), pid: $('kL').value };
            if (!d.champ) return a.toast('Choisissez le champ'); if (!d.sow) return a.toast('Écrivez la date');
            /* Arachide : le cycle de la variété (90, 110 ou 125 jours) décale la récolte. */
            var m = d.variety.match(/(\d{2,3})\s*j/); if (m) d.cyc = +m[1]; else if (/73-33/.test(d.variety)) d.cyc = 110;
            if (!c.id) d.status = 'cours'; d.plan = plan(d); d.cropL = (CROPS[d.crop] || CROPS.autre).l; d.champName = chName(d.champ); /* lus par le relais pour les rappels WhatsApp */ b.disabled = true;
            save(c.id, d).then(function (ref) { close(); a.toast('Culture enregistrée. L\'assistant calcule les pieds, l\'espacement et chaque étape…'); a.log('agro', a.myName() + ' a noté la culture ' + (CROPS[d.crop] || {}).l + (d.variety ? ' ' + d.variety : ''));
              aiPlan(Object.assign({}, c, d, { id: c.id || (ref && ref.id) })); })
              .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }

    /* Nouvelle culture : l'assistant prépare sa fiche technique (étapes, intrants, doses) ; sans réponse, une fiche simple (semis puis récolte à 90 jours) à compléter. */
    function newCrop(t, done, w) {
      var k = keyOf(t); if (CROPS[k]) return done(k);
      w.hidden = false; w.innerHTML = '⏳ L\'assistant prépare la fiche technique de « ' + esc(t) + ' » (étapes, engrais, traitements)… jusqu\'à 2 minutes.';
      var keep = function (F) { var u = {}; u['crops.' + k] = F; return col().doc('ref').set({ kind: 'ref' }, { merge: true }).then(function () { return col().doc('ref').update(u); }).then(function () { var R = {}; R.crops = {}; R.crops[k] = F; applyRef(R); done(k); }); };
      var basic = { l: t, f: 'Autre', mode: 'dir', cyc: 90, vars: [], steps: [{ j: 0, t: 'Semis ou plantation', r: false, ok: false }, { j: 90, t: 'Récolte', r: false, ok: false }], note: 'Fiche simple : demandez conseil à l\'assistant dans la culture.', own: true, by: a.myName(), at: Date.now() };
      window.SU_CLIENTS.waCall('/wa/culture', { mode: 'fiche', nom: t }).then(function (j) { var r = j && j.r; if (!r || !r.etapes) throw 0;
        return keep({ l: t, f: r.famille || 'Autre', mode: r.mode || 'dir', pep: +r.pepiniere || 30, cyc: +r.cycle || 90, vars: (r.varietes || []).slice(0, 12), seed: r.semence || '', rdt: r.rendement || '', u: r.unite || 'kg', q: r.qualites || [], note: r.note || '',
          steps: (r.etapes || []).slice(0, 25).map(function (x) { return { j: +x.jour || 0, t: String(x.texte || '').slice(0, 160), r: x.depuis === 'r', ok: !!x.sur }; }), mois: (r.mois || []).slice(0, 12).map(function (x) { return { m: +x.mois || 1, t: String(x.texte || '').slice(0, 160) }; }), own: true, ai: true, by: a.myName(), at: Date.now() })
          .then(function () { w.innerHTML = '✅ Fiche technique de « ' + esc(t) + ' » préparée par l\'assistant et gardée pour toujours.'; }); })
        .catch(function () { return keep(basic).then(function () { w.innerHTML = 'Culture « ' + esc(t) + ' » ajoutée avec une fiche simple (l\'assistant n\'a pas répondu).'; }).catch(function (e) { w.innerHTML = 'Refusé (' + esc(e.code || 'erreur') + ')'; }); });
    }
    /* L'agronome (demande du propriétaire, 09/12/2026 : « une fois enregistrée, l'assistant doit nous dire exactement combien de pieds nous allons avoir, l'espacement,
       et nous rappeler chaque étape et ce que nous devons faire, comme un vrai agronome ») : relais /wa/culture mode « plan » → `ai` (pieds, espacement, semence, intrants)
       et `plan` refait avec ses étapes détaillées (`x` = quoi faire et la dose pour cette surface), lues aussi par les rappels WhatsApp. */
    function ctxOf(c) { var T = CROPS[c.crop] || CROPS.autre, ch = champs().filter(function (x) { return x.id === c.champ; })[0] || {};
      return { cropL: T.l, mode: T.mode, variety: c.variety || '', champName: ch.name || '', place: ch.place || '', ha: ch.ha || '', water: WATER[ch.water] || '', soil: ch.soil || '', area: c.area || 0, pepArea: c.pepArea || 0, units: c.units || 0, seed: c.seed || '', sow: c.sow || '', rep: c.rep || '',
        faites: (c.plan || []).filter(function (p) { return (c.done || {})[p.k]; }).map(function (p) { return p.t; }).join(' ; '), travaux: (c.works || []).map(function (w) { return [w.d, w.t, w.x].filter(Boolean).join(' '); }).join(' ; ') }; }
    function aiPlan(c, btn) {
      if (!c || !c.id) return; var T = CROPS[c.crop] || CROPS.autre;
      return window.SU_CLIENTS.waCall('/wa/culture', { mode: 'plan', c: ctxOf(c) }).then(function (j) { var r = j && j.r; if (!r || !r.etapes || !r.etapes.length) throw 0;
        var s0 = c.sow || day(), r0 = c.rep || (T.mode === 'pep' ? add(s0, +r.pepiniere_jours || T.pep || 30) : s0), old = c.done || {};
        var pl = r.etapes.slice(0, 40).map(function (x, i) { return { k: 'a' + i, d: add(x.depuis === 'r' ? r0 : s0, +x.jour || 0), t: String(x.titre || '').slice(0, 120), x: String(x.detail || '').slice(0, 600), ok: !!x.sur }; })
          .filter(function (x) { return x.t; }).sort(function (x, y) { return x.d < y.d ? -1 : 1; });
        var ai = { pieds: +r.pieds || 0, piedsTxt: String(r.pieds_detail || '').slice(0, 300), esp: String(r.espacement || '').slice(0, 300), pep: String(r.pepiniere || '').slice(0, 400), semence: String(r.semence || '').slice(0, 300),
          intrants: (r.intrants || []).slice(0, 15).map(function (x) { return { n: String(x.nom || '').slice(0, 80), q: String(x.quantite || '').slice(0, 120), w: String(x.quand || '').slice(0, 160) }; }), recolte: String(r.recolte || '').slice(0, 300), conseil: String(r.conseil || '').slice(0, 800), at: Date.now() };
        var u = { ai: ai, plan: pl }; Object.keys(old).forEach(function (k) { if (!/^a\d/.test(k)) u['done.' + k] = firebase.firestore.FieldValue.delete(); });
        return save(c.id, u).then(function () { a.toast('L\'assistant a préparé le plan : ' + (ai.pieds ? a.fmt(ai.pieds) + ' pieds, ' : '') + pl.length + ' étapes'); }); })
        .catch(function () { if (btn) btn.disabled = false; a.toast('L\'assistant n\'a pas pu calculer le plan pour l\'instant : touchez « Calcul de l\'assistant » dans la culture.'); });
    }
    var QS = ['Engrais et urée : quoi, combien, quand ?', 'Traitements contre les ravageurs et maladies', 'Arrosage', 'Récolte et qualité Extra', 'Conservation après la récolte'];
    function ask(c, el) {
      var $ = function (i) { return el.querySelector('#' + i); };
      $('oQ').onclick = function (e) { var b = e.target.closest('[data-q]'); if (b) { $('oQt').value = QS[+b.dataset.q]; $('oQt').focus(); } };
      $('oAsk').onclick = function () { var q = $('oQt').value.trim(), b = this; if (q.length < 3) return a.toast('Écrivez votre question');
        var ctx = ctxOf(c);
        b.disabled = true; $('oAns').innerHTML = '<div class="note">⏳ L\'assistant réfléchit et vérifie (jusqu\'à 1 minute)…</div>';
        window.SU_CLIENTS.waCall('/wa/culture', { mode: 'conseil', c: ctx, q: q }).then(function (j) { b.disabled = false; if (!j || !j.r) throw 0;
          $('oAns').innerHTML = '<div class="note" style="white-space:pre-wrap">' + esc(j.r) + '</div>'; $('oQt').value = '';
          save(c.id, { advice: firebase.firestore.FieldValue.arrayUnion({ q: q, r: String(j.r).slice(0, 4000), at: Date.now(), by: a.myName() }) }).catch(function () {}); })
          .catch(function (e) { b.disabled = false; $('oAns').innerHTML = '<div class="note">L\'assistant n\'a pas pu répondre (' + esc((e && (e.error || e.status)) || 'pas de réponse') + '). Réessayez dans un instant.</div>'; });
      };
    }
    function open(id) {
      var c = cults().filter(function (x) { return x.id === id; })[0]; if (!c) return; var T = CROPS[c.crop] || CROPS.autre, t = day(), h = harv(c), co = cost(c), p = prods.filter(function (x) { return x.id === c.pid; })[0], val = p ? Math.round(h * (+p.price || 0)) : 0;
      a.sheet('<h2>' + esc(T.l) + (c.variety ? ' · ' + esc(c.variety) : '') + '</h2><div class="muted small">' + esc([chName(c.champ), c.area ? a.fmt(c.area) + ' m²' : '', 'depuis le ' + fr(c.sow)].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="grid2f" style="margin:10px 0"><div class="kpi"><div class="muted small">Dépensé</div><b>' + a.fmt(co) + ' F</b></div><div class="kpi"><div class="muted small">Récolté</div><b>' + a.fmt(h) + ' ' + esc(T.u) + '</b>' + (p ? '<div class="small muted">≈ ' + a.fmt(val) + ' F au prix de vente</div>' : '') + '</div></div>' +
        (p ? '<div class="note">Bénéfice estimé : <b>' + a.fmt(val - co) + ' F</b> (valeur de la récolte au prix de vente − dépenses de cette culture : travaux, semences, engrais et traitements payés)</div>' : '') +
        (c.ai ? '<div class="card"><div class="card-h"><span>Calcul de l\'assistant agronome</span></div><div style="padding:10px 12px">' +
          (c.ai.pieds ? '<div class="kpi" style="margin-bottom:8px"><div class="muted small">Nombre de pieds attendus</div><b>' + a.fmt(c.ai.pieds) + ' pieds</b>' + (c.ai.piedsTxt ? '<div class="small muted">' + esc(c.ai.piedsTxt) + '</div>' : '') + '</div>' : '') +
          [['Espacement', c.ai.esp], ['Pépinière', c.ai.pep], ['Semence', c.ai.semence], ['Récolte attendue', c.ai.recolte]].filter(function (x) { return x[1]; }).map(function (x) { return '<div style="margin:6px 0"><b>' + x[0] + ' :</b> ' + esc(x[1]) + '</div>'; }).join('') +
          ((c.ai.intrants || []).length ? '<div style="margin-top:8px"><b>Intrants pour cette surface :</b>' + c.ai.intrants.map(function (x) { return '<div class="small" style="margin:4px 0">• <b>' + esc(x.n) + '</b> : ' + esc(x.q) + (x.w ? ' · ' + esc(x.w) : '') + '</div>'; }).join('') + '</div>' : '') +
          (c.ai.conseil ? '<div class="note small" style="margin-top:8px;white-space:pre-wrap">' + esc(c.ai.conseil) + '</div>' : '') +
          '<div class="small muted">Calculé le ' + new Date(c.ai.at).toLocaleDateString('fr-FR') + '</div></div></div>' : '') +
        (ed ? '<button class="btn ghost full" id="oAi" style="margin:6px 0">' + (c.ai ? 'Refaire le calcul de l\'assistant' : 'Calcul de l\'assistant : pieds, espacement, étapes') + '</button>' : '') +
        '<div class="card"><div class="card-h"><span>Étapes</span></div><div class="list">' + (c.plan || []).map(function (s) { var dn = (c.done || {})[s.k], n = diff(s.d, t);
          return '<div class="item"><div class="grow">' + (dn ? '✅ ' : n < 0 ? '⚠️ ' : '⏳ ') + esc(s.t) + (s.x ? '<div class="small" style="margin-top:3px">' + esc(s.x) + '</div>' : '') + '<div class="small muted">' + fr(s.d) + (dn ? ' · fait par ' + esc(dn.by || '') : '') + (s.ok === false ? ' · à valider' : '') + '</div></div>' + (ed ? '<button class="btn sm ghost" data-k="' + esc(s.k) + '">' + (dn ? 'Annuler' : 'Fait') + '</button>' : '') + '</div>'; }).join('') + '</div></div>' +
        '<div class="card"><div class="card-h"><span>Travaux et dépenses</span></div><div class="list">' + (function () {
          var P = paid(c), L = (c.works || []).map(function (w) { return { d: w.d || '', h: '<div class="item"><div class="grow"><b>' + esc(w.t) + '</b>' + (w.x ? ' · ' + esc(w.x) : '') + '<div class="small muted">' + fr(w.d) + ' · ' + esc(w.by || '') + '</div></div><b>' + (w.cost ? a.fmt(w.cost) + ' F' : '') + '</b></div>' }; })
            .concat(P.map(function (x) { return { d: x.date || '', h: '<div class="item"><div class="grow"><b>💰 ' + esc(EXL(x.cat)) + '</b>' + (x.note ? ' · ' + esc(x.note) : '') + '<div class="small muted">' + fr(x.date) + ' · ' + esc(x.byName || '') + ' · payé, noté dans Dépenses</div></div><b>' + a.fmt(x.amount) + ' F</b></div>' }; }));
          if (c.seedCost && !P.some(function (x) { return x.cat === 'semences'; })) L.push({ d: c.sow || '', h: '<div class="item"><div class="grow"><b>Semence</b>' + (c.seed ? ' · ' + esc(c.seed) : '') + '<div class="small muted">coût écrit dans la fiche de la culture</div></div><b>' + a.fmt(c.seedCost) + ' F</b></div>' });
          L.sort(function (x, y) { return x.d < y.d ? 1 : -1; });
          return L.length ? L.map(function (x) { return x.h; }).join('') : '<div class="empty">Aucun travail ni dépense notés.</div>'; })() + '</div></div>' +
        '<div class="card"><div class="card-h"><span>Récoltes</span></div><div class="list">' + ((c.harvests || []).length ? c.harvests.map(function (r) { return '<div class="item"><div class="grow">' + fr(r.d) + (r.qual ? ' · ' + esc(r.qual) : '') + '</div><b>' + a.fmt(r.q) + ' ' + esc(T.u) + '</b></div>'; }).join('') : '<div class="empty">Pas encore de récolte.</div>') + '</div></div>' +
        (T.note ? '<div class="note small">' + esc(T.note) + '</div>' : '') +
        '<div class="card"><div class="card-h"><span>Conseils de l\'assistant : techniques et intrants</span></div><div style="padding:10px 12px">' +
          '<div class="chips" id="oQ" style="flex-wrap:wrap">' + QS.map(function (q, i) { return '<button type="button" class="chip" data-q="' + i + '">' + esc(q) + '</button>'; }).join('') + '</div>' +
          '<textarea class="input" id="oQt" rows="2" maxlength="600" style="margin-top:8px" placeholder="Votre question : urée, NPK, traitement, conservation…"></textarea>' +
          '<button class="btn full" id="oAsk" style="margin-top:8px">Demander à l\'assistant</button><div id="oAns"></div>' +
          ((c.advice || []).length ? '<div class="list" style="margin-top:8px">' + c.advice.slice().reverse().map(function (v) { return '<div class="item"><div class="grow"><b>' + esc(v.q) + '</b><div class="small" style="white-space:pre-wrap">' + esc(v.r) + '</div><div class="small muted">' + new Date(v.at).toLocaleDateString('fr-FR') + ' · ' + esc(v.by || '') + '</div></div></div>'; }).join('') + '</div>' : '') +
        '</div></div>' +
        (ed ? '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="oP">+ Dépense payée (semences, engrais, traitement)</button><button class="btn" id="oW">+ Travail</button><button class="btn" id="oH">+ Récolte</button><button class="btn ghost" id="oE">Modifier</button><button class="btn ghost" id="oF">' + (c.status === 'fin' ? 'Remettre en cours' : 'Terminer la culture') + '</button></div>' : ''), function (el, close) {
          [].forEach.call(el.querySelectorAll('[data-k]'), function (b) { b.onclick = function () { mark(c, b.dataset.k, !(c.done || {})[b.dataset.k]); close(); }; });
          ask(c, el);
          if (!ed) return;
          el.querySelector('#oAi').onclick = function () { var b = this; b.disabled = true; b.textContent = '⏳ L\'assistant calcule… (jusqu\'à 2 minutes)'; aiPlan(c, b).then(function () { close(); }); };
          el.querySelector('#oE').onclick = function () { close(); setTimeout(function () { cultSheet(c); }, 250); };
          el.querySelector('#oF').onclick = function () { save(c.id, { status: c.status === 'fin' ? 'cours' : 'fin' }).then(function () { close(); a.toast('Enregistré'); }); };
          el.querySelector('#oW').onclick = function () { close(); setTimeout(function () { workSheet(c); }, 250); };
          el.querySelector('#oP').onclick = function () { close(); setTimeout(function () { payExp(c); }, 250); };
          el.querySelector('#oH').onclick = function () { close(); setTimeout(function () { harvSheet(c); }, 250); };
        });
    }
    function workSheet(c) {
      a.sheet('<h2>Travail ou dépense</h2><div class="chips" id="wT" style="flex-wrap:wrap">' + WORK.map(function (w, i) { return '<button type="button" class="chip' + (i ? '' : ' on') + '" data-t="' + esc(w) + '">' + esc(w) + '</button>'; }).join('') + '</div>' +
        '<label class="field"><span>Détail</span><input class="input" id="wX" maxlength="120" placeholder="ex. urée 50 kg, 3 journaliers…"></label>' +
        '<div class="grid2f"><label class="field"><span>Jour</span><input class="input" id="wD" type="date" value="' + day() + '"></label><label class="field"><span>Coût (F)</span><input class="input" id="wC" type="number" inputmode="numeric" min="0"></label></div>' +
        '<div class="small muted" id="wNt"></div><button class="btn full" id="wGo">Enregistrer</button>', function (el, close) {
          /* Engrais, traitement, semence avec un coût : c'est une vraie dépense (l'argent sort du compte) : « Nouvelle dépense » s'ouvre déjà remplie et reliée à la culture. */
          var PAYK = { 'Engrais': 'engrais', 'Traitement': 'traitements', 'Semence': 'semences' }, ty = WORK[0], nt = function () { el.querySelector('#wNt').textContent = PAYK[ty] ? 'Avec un coût, c\'est noté dans Dépenses (catégorie « ' + EXL(PAYK[ty]) + ' », reliée à cette culture) : l\'argent sort du compte et compte une seule fois.' : 'Si l\'argent est déjà noté dans Dépenses (Saloum Agro), mettez 0 ici pour ne pas le compter deux fois.'; }; nt();
          el.querySelector('#wT').onclick = function (e) { var b = e.target.closest('[data-t]'); if (!b) return; ty = b.dataset.t; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); nt(); };
          el.querySelector('#wGo').onclick = function () { var b = this, w = { t: ty, x: el.querySelector('#wX').value.trim(), d: el.querySelector('#wD').value || day(), cost: Math.round(+el.querySelector('#wC').value || 0), by: a.myName() };
            if (PAYK[ty] && w.cost > 0) { close(); return setTimeout(function () { payExp(c, { cat: PAYK[ty], amount: w.cost, note: [ty, w.x].filter(Boolean).join(' : '), date: w.d }); }, 250); }
            b.disabled = true;
            save(c.id, { works: firebase.firestore.FieldValue.arrayUnion(w) }).then(function () { close(); a.toast('Travail noté'); }).catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || 'erreur') + ')'); }); };
        });
    }
    function harvSheet(c) {
      var T = CROPS[c.crop] || CROPS.autre, p = prods.filter(function (x) { return x.id === c.pid; })[0], S = window.SU_STOCK, SITES = (S && S.SITES || []).filter(function (x) { return x && x !== 'Tous les lieux'; });
      a.sheet('<h2>Récolte</h2><div class="muted small">' + esc(T.l) + (p ? ' · le stock de « ' + esc(p.name) + ' » monte aussi (Notre production)' : ' · reliez un produit (Modifier) pour que le stock monte') + '</div>' +
        '<div class="grid2f"><label class="field"><span>Jour</span><input class="input" id="hD" type="date" value="' + day() + '" max="' + day() + '"></label><label class="field"><span>Quantité (' + esc(p ? S.unitOf(p) : T.u) + ')</span><input class="input" id="hQ" type="number" inputmode="decimal" min="0" step="any"></label></div>' +
        (T.q.length ? '<div class="field"><span>Qualité</span><div class="chips" id="hK">' + T.q.map(function (k) { return '<button type="button" class="chip" data-k="' + k + '">' + k + '</button>'; }).join('') + '</div></div>' : '') +
        (p && SITES.length > 1 ? '<label class="field"><span>Rangée où ?</span><select class="input" id="hS">' + SITES.map(function (x) { return '<option' + (/ngayen/i.test(x) ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></label>' : '') +
        '<button class="btn full" id="hGo">Enregistrer la récolte</button>', function (el, close) {
          var qual = '', $ = function (i) { return el.querySelector('#' + i); };
          if ($('hK')) $('hK').onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; qual = qual === b.dataset.k ? '' : b.dataset.k; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x.dataset.k === qual); }); };
          $('hGo').onclick = function () { var q = parseFloat(String($('hQ').value).replace(',', '.')), dk = $('hD').value || day(), b = this; if (!(q > 0)) return a.toast('Écrivez la quantité');
            b.disabled = true; var r = { d: dk, q: q, qual: qual, by: a.myName() };
            var stock = p ? S.applyMove(p.id, $('hS') ? $('hS').value : (SITES[0] || 'Principal'), 'entree', q, 'Production (récolte, pêche)' + (qual ? ' · ' + qual : '') + (chName(c.champ) ? ' · ' + chName(c.champ) : ''), 'recolte:' + dk) : Promise.resolve();
            stock.then(function () { return save(c.id, { harvests: firebase.firestore.FieldValue.arrayUnion(r) }); }).then(function () { close(); a.toast('Récolte enregistrée'); })
              .catch(function (e) { b.disabled = false; a.toast('Refusé (' + (e.code || e.message || 'erreur') + ')'); }); };
        });
    }
  };
  window.SU_CULTURES = { CROPS: CROPS, plan: plan };
})();
